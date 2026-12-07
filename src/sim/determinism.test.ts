import { afterEach, describe, expect, it, vi } from 'vitest'
import { longshore } from '../map/longshore'
import { saltworks } from '../map/saltworks'
import { botWorld } from '../testing/helpers'
import { thinkAll } from './bots'
import { floorOf } from './selectors'
import { buttonMask, createActor, createState, equip, type SimEvent, type SimState } from './state'
import { step } from './step'

/**
 * 1800 ticks of a scripted match with shooting: sprint, jump, crouch, fire bursts, ADS, reloads and three weapon switches (slot 1 to 2 to 3 to 1, so `slot` and `mags` are replayed),
 * against three test enemies in front of the spawn. The same seed and the same InputFrames must give the same state and events.
 */
function run(seed: number, primary = 'kestrel'): { state: SimState; events: SimEvent[] } {
  const s = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed })
  equip(s.player, primary, 'p10', 'hornet')
  const spawn = s.player.pos
  for (let i = 0; i < 3; i++) s.bots.push(createActor(2 + i, 'B', [spawn[0] + (i - 1) * 0.8, spawn[1], spawn[2] - 9], 0))
  const events: SimEvent[] = []
  for (let t = 0; t < 1800; t++) {
    let buttons = t === 3 ? buttonMask('sprintToggle') : t % 211 === 0 ? buttonMask('jump') : t % 300 === 150 ? buttonMask('crouch') : 0
    if (t % 120 < 50) buttons |= buttonMask('fire')
    if (t % 200 < 90) buttons |= buttonMask('ads')
    if (t % 400 === 399) buttons |= buttonMask('reload')
    if (t >= 700 && t < 705) buttons |= buttonMask('weapon2') // slot 2, then slot 3, then back to slot 1 (BL-90)
    if (t >= 800 && t < 805) buttons |= buttonMask('weapon3')
    if (t >= 900 && t < 905) buttons |= buttonMask('weapon1')
    const moving = t < 20 || t % 500 > 450
    events.push(...step(s, { 1: { id: 1, seq: t, buttons, moveX: moving ? Math.sin(t / 50) : 0, moveZ: moving ? 1 : 0, yaw: 0.15 * Math.sin(t / 90), pitch: -0.05 } }, saltworks))
  }
  return { state: s, events }
}

afterEach(() => vi.useRealTimers())

describe('determinism (BL-R2, BL-R3)', () => {
  it('same seed and same inputs twice give equal states after 1800 ticks', () => {
    expect(run(7)).toEqual(run(7))
  })
  it('the script really shoots: shots, hits, a kill, reloads, and the gun RNG moves', () => {
    const { state, events } = run(7)
    const types = new Set(events.map((e) => e.type))
    for (const t of ['shot', 'hit', 'kill', 'reload']) expect(types.has(t as SimEvent['type']), t).toBe(true)
    expect(state.rng).not.toBe(7)
  })
  it('the same seed and inputs with Petrel shots give equal states after 1800 ticks', () => {
    const a = run(7, 'petrel')
    expect(a).toEqual(run(7, 'petrel'))
    expect(a.events.filter((e) => e.type === 'explosion' && e.weapon === 'petrel').length).toBeGreaterThan(0) // the script really launches missiles
  })
  it('two runs of a match with the Breaker-12 give the same sim world state', () => {
    const a = run(7, 'breaker12')
    expect(a).toEqual(run(7, 'breaker12'))
    expect(a.events.filter((e) => e.type === 'hit' && e.weapon === 'breaker12').length).toBeGreaterThan(8) // the script really fires pellets
  })
  it('a different seed gives a different state', () => {
    expect(run(7).state).not.toEqual(run(8).state)
    expect(run(7).events).not.toEqual(run(8).events)
  })
  it('bot decisions do not change the gun-spread stream', () => {
    const w = botWorld(saltworks, { seed: 7 })
    const gun0 = w.state.rng
    const brain0 = w.brains.rng
    const before = structuredClone(w.state)
    thinkAll(w.state, w.brains, w.map) // thinking reads the world and changes only the brains
    expect(w.state).toEqual(before)
    expect(w.brains.rng).not.toBe(brain0)
    let heard: SimEvent[] = []
    for (let t = 0; t < 900; t++) {
      const frames = thinkAll(w.state, w.brains, w.map, heard)
      for (const f of Object.values(frames)) f.buttons &= ~buttonMask('fire') // the bots decide, but nobody pulls a trigger
      frames[1] = { ...w.state.player.input, seq: t }
      heard = step(w.state, frames, w.map)
    }
    expect(w.state.rng).toBe(gun0)
  })
  it('a match with a bodyguard replays identically', { timeout: 30_000 }, () => {
    const play = () => {
      const w = botWorld(saltworks, { seed: 11, bodyguard: { primary: 'harrier', secondary: 'p10' }, player: (t) => ({ id: 1, seq: t, buttons: t % 90 < 30 ? buttonMask('fire') : 0, moveX: Math.sin(t / 40), moveZ: 1, yaw: 0.3 * Math.sin(t / 70), pitch: 0 }) })
      w.tick(3600)
      return { state: w.state, events: w.events, brains: w.brains }
    }
    const a = play()
    expect(play()).toEqual(a)
    expect(a.state.bots[0]!.guardOf).toBe(1)
    expect(a.state.bots[0]!.deaths + a.state.player.deaths).toBeGreaterThan(0) // the match really fights
  })
  it('a Longshore match replays identically', () => {
    const play = () => {
      const w = botWorld(longshore, { seed: 5, player: (t) => ({ id: 1, seq: t, buttons: t % 90 < 30 ? buttonMask('fire') : 0, moveX: Math.sin(t / 40), moveZ: 1, yaw: 0.3 * Math.sin(t / 70), pitch: 0 }) })
      // the upstairs bots start on upper-floor cover points, so a window hold (BL-94) is part of the replay
      const upper = longshore.coverPoints.filter((c) => floorOf(c.pos[1]) >= 2)
      w.state.bots.filter((b) => w.brains.bots[b.id]!.role === 'upstairs').forEach((b, i) => {
        b.pos = [...upper[i * 5]!.pos]
        w.brains.bots[b.id]!.lastPos = [...b.pos]
      })
      w.tick(1800)
      return { state: w.state, events: w.events, brains: w.brains }
    }
    const a = play()
    expect(play()).toEqual(a)
    expect(a.state.bots.length).toBeGreaterThan(0)
    expect(a.events.some((e) => e.type === 'shot')).toBe(true) // the match really fights
    expect(Object.values(a.brains.bots).some((b) => b.holdAt !== null), 'a window hold was replayed').toBe(true)
  }, 30000) // two 8 v 8 runs of 1 800 ticks: about 5 s on a laptop, over vitest's default 5 s
  it('the result does not change when the test clock is faked to a different time', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    const a = run(7)
    vi.setSystemTime(new Date('2041-06-06T12:34:56Z'))
    expect(run(7)).toEqual(a)
  })
})
