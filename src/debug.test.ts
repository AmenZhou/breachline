import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDebugApi, installDebug } from './debug'
import { createGame, DEFAULT_START, type Game } from './game'
import { MAPS } from './map'
import { saltworks } from './map/saltworks'
import { MOVE, ticks } from './sim/tuning'

afterEach(() => vi.unstubAllEnvs())

function liveGame(): { game: Game; api: ReturnType<typeof createDebugApi> } {
  const game = createGame(saltworks)
  const api = createDebugApi(game)
  api.start(DEFAULT_START)
  api.setRealtime(false)
  return { game, api }
}
type View = { tick: number; phase: string; player: { pos: number[]; vel: number[] } & Record<string, unknown> } & Record<string, unknown>

describe('window.__game (BL-12, C7)', () => {
  it('state() output survives JSON.stringify/parse unchanged', () => {
    const { api } = liveGame()
    api.step(30)
    const s = api.state()
    expect(JSON.parse(JSON.stringify(s))).toEqual(s)
  })
  it('state() has every field of C7', () => {
    const s = liveGame().api.state() as View
    for (const k of ['tick', 'phase', 'mode', 'difficulty', 'seed', 'rng', 'score', 'timeLeft', 'player', 'bots', 'brains', 'projectiles', 'drones', 'echoUntilTick', 'points', 'events']) {
      expect(s, k).toHaveProperty(k)
    }
    for (const k of ['id', 'pos', 'vel', 'yaw', 'pitch', 'aimYaw', 'aimPitch', 'hp', 'alive', 'weapon', 'attachment', 'mag', 'stance', 'sprinting', 'ads', 'recoil', 'streak', 'rewards', 'grenades', 'kills', 'deaths', 'assists', 'lastShotTick', 'lastShotSuppressed']) {
      expect(s.player, `player.${k}`).toHaveProperty(k)
    }
  })
  it('state() has mapId', () => {
    expect((liveGame().api.state() as View).mapId).toBe('saltworks')
    const game = createGame(MAPS.longshore)
    const api = createDebugApi(game)
    api.start(DEFAULT_START)
    expect((api.state() as View).mapId).toBe('longshore')
  })
  it('state() holds the full sim state with empty or default values for later features', () => {
    const s = liveGame().api.state() as View
    expect(s.player.weapon).toBe('kestrel') // M1: the player starts with the Kestrel in hand
    expect(s.player.attachment).toBeNull()
    expect(s.player.recoil).toEqual({ yaw: 0, pitch: 0 })
    expect(s.projectiles).toEqual([])
    expect(s.drones).toEqual([])
    expect(s.echoUntilTick).toEqual({ A: 0, B: 0 })
    expect(s.points).toEqual([])
    expect(typeof (s.brains as { rng: number }).rng).toBe('number')
  })
  it('state().bots.length is 11 after match start: 5 friendly, 6 enemy, each with its read-only brain state (BL-31, C7)', () => {
    const { api } = liveGame()
    api.step(10)
    const s = api.state() as View & { bots: { id: number; team: string; state: string }[]; brains: { bots: Record<number, { state: string }> } }
    expect(s.bots).toHaveLength(11)
    expect(s.bots.filter((b) => b.team === 'A')).toHaveLength(5)
    for (const b of s.bots) expect(b.state).toBe(s.brains.bots[b.id]!.state)
    expect(new Set(s.bots.map((b) => b.state)).size).toBeGreaterThan(0)
  })
  it('two matches started with the same seed and no input are identical, bots included', () => {
    const run = () => {
      const { api } = liveGame()
      api.step(300)
      return api.state()
    }
    expect(run()).toEqual(run())
  })
  it('step(60) returns 60 and advances tick by exactly 60 while live', () => {
    const { api } = liveGame()
    expect(api.step(60)).toBe(60)
    expect((api.state() as View).tick).toBe(60)
  })
  it('step(60) returns 0 and leaves tick unchanged while paused', () => {
    const { api } = liveGame()
    api.step(5)
    api.pause()
    expect(api.step(60)).toBe(0)
    expect((api.state() as View).tick).toBe(5)
  })
  it('act() changes the player after the next tick; omitted fields keep their value; buttons merge and stay held', () => {
    const { api } = liveGame()
    api.act({ moveZ: 1 })
    api.step(60)
    const first = (api.state() as View).player.pos[2]!
    expect(first).toBeLessThan(55) // the A spawn is at z = 55
    api.act({ buttons: { sprintToggle: true } }) // moveZ is kept
    api.step(1)
    api.act({ buttons: { sprintToggle: false } })
    api.step(30)
    const s = (api.state() as View).player
    expect(s.sprinting).toBe(true)
    expect(Math.hypot(s.vel[0]!, s.vel[2]!)).toBeCloseTo(MOVE.sprint, 6)
    expect(s.pos[2]!).toBeLessThan(first)
  })
  it('W at yaw 0 moves the player toward -z (the C7 smoke check)', () => {
    const { api } = liveGame()
    api.act({ moveZ: 1 })
    const before = (api.state() as View).player.pos[2]!
    api.step(60)
    expect((api.state() as View).player.pos[2]!).toBeLessThan(before)
  })
  it('start() gives phase live with no pointer lock; pause() gives paused and resume() gives live', () => {
    const game = createGame(saltworks)
    const api = createDebugApi(game)
    expect((api.state() as View).phase).toBe('menu')
    api.start({ mode: 'control', difficulty: 'veteran', seed: 7 })
    expect((api.state() as View).phase).toBe('live')
    expect((api.state() as View).mode).toBe('control')
    api.pause()
    expect((api.state() as View).phase).toBe('paused')
    api.resume()
    expect((api.state() as View).phase).toBe('live')
  })
  it('act({buttons: {fire: true}}) and step(30) drop the magazine and log shot events in state().events', () => {
    const { api } = liveGame()
    api.act({ buttons: { fire: true } })
    api.step(30)
    const s = api.state() as View & { events: { type: string }[] }
    expect(s.player.mag as number).toBeLessThan(30)
    expect(s.events.filter((e) => e.type === 'shot' && (e as { actorId?: number }).actorId === 1).length).toBe(6)
  })
  it('player.weapon changes after act({buttons: {weapon3: true}}) and step(1) (BL-24, BL-90)', () => {
    const { api } = liveGame()
    api.act({ buttons: { weapon3: true } })
    api.step(1)
    expect((api.state() as View).player.weapon).toBe('p10')
  })
  it('the events of the ticks wait in game.pending until takeEvents hands them out, and a new match clears them', async () => {
    const { game, api } = liveGame()
    const { takeEvents } = await import('./game')
    api.act({ buttons: { fire: true } })
    api.step(10)
    const events = takeEvents(game)
    expect(events.filter((e) => e.type === 'shot' && e.actorId === 1).length).toBe(2)
    expect(takeEvents(game)).toEqual([])
    api.step(10)
    api.start(DEFAULT_START)
    expect(game.pending).toEqual([])
  })
  it('the stubs unlockAll and grantReward exist (filled in M4)', () => {
    const { api } = liveGame()
    expect(() => (api.unlockAll(), api.grantReward('echo'))).not.toThrow()
  })
  it('setRealtime(false) stops the frame loop from advancing the sim', async () => {
    const { game } = liveGame()
    const { runFrame } = await import('./game')
    expect(runFrame(game, ticks(1) * 16667)).toBe(0)
    game.realtime = true
    expect(runFrame(game, 16667)).toBe(1)
  })
  it('runFrame hands the ADS zoom to the keyboard, so the aimed look is slower (BL-78)', async () => {
    const { game } = liveGame()
    const { runFrame } = await import('./game')
    runFrame(game, 16667)
    expect(game.keyboard.zoom).toBe(1)
    game.state.player.ads = true
    game.state.player.adsT = 1
    runFrame(game, 16667)
    expect(game.keyboard.zoom).toBeGreaterThan(1)
  })
})

describe('dev-only hook', () => {
  it('__game is installed when import.meta.env.DEV is true and absent when it is false', () => {
    const game = createGame(saltworks)
    vi.stubEnv('DEV', true)
    const dev = {} as Window
    installDebug(game, dev)
    expect(dev.__game).toBeDefined()
    vi.stubEnv('DEV', false)
    const prod = {} as Window
    installDebug(game, prod)
    expect(prod.__game).toBeUndefined()
  })
})
