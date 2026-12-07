import { describe, expect, it } from 'vitest'
import { addEnemy, arena, mask, pitchAt, sim } from '../testing/helpers'
import { EVENT_LOG_CAP, equip } from './state'
import { step } from './step'
import { GUNS } from './tuning'

const keys = (e: object): string[] => Object.keys(e).sort()

describe('M1 events (BL-R4, BL-25, BL-27)', () => {
  it('one tick with a firing player returns a shot event; a lethal hit returns hit and kill', () => {
    const s = sim(arena())
    expect(step(s.state, { 1: { id: 1, seq: 1, buttons: mask('fire'), moveX: 0, moveZ: 0, yaw: 0, pitch: 0 } }, s.map).map((e) => e.type)).toEqual(['shot'])
    const k = sim(arena())
    const foe = addEnemy(k, 5)
    foe.hp = 10
    k.state.player.adsT = 1
    k.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(5, 1.2) })
    expect(k.events.map((e) => e.type)).toEqual(['shot', 'hit', 'kill'])
  })
  it('a shot event is emitted once per shot', () => {
    const s = sim(arena())
    s.tick(60, { buttons: ['fire'] })
    expect(s.events.filter((e) => e.type === 'shot').length).toBe(12)
    expect(s.state.player.mag).toBe(GUNS.kestrel!.mag - 12)
  })
  it('every event has type and tick, and exactly the fields of its C6 row', () => {
    const s = sim(arena([{ min: [20, 0, 20], max: [80, 20, 21] }]))
    addEnemy(s, 5)
    s.state.player.adsT = 1
    s.state.player.mag = 29
    s.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(5, 1.2) }) // a shot and a hit on the enemy
    s.tick(10, { buttons: ['ads', 'fire'], pitch: 0.2 }) // shots into the wall: hits on a box
    s.tick(1, { buttons: ['reload'] })
    const rows: Record<string, string[]> = {
      shot: ['actorId', 'pos', 'suppressed', 'tick', 'type', 'weapon'],
      reload: ['actorId', 'done', 'tick', 'type', 'weapon'],
      kill: ['actorId', 'targetId', 'tick', 'type', 'weapon', 'zone'],
    }
    const seen = new Set<string>()
    for (const e of s.events) {
      expect(typeof e.tick).toBe('number')
      if (e.type === 'hit') {
        const onBox = e.targetId === undefined
        seen.add(onBox ? 'hit-box' : 'hit-actor')
        expect(keys(e)).toEqual(onBox ? ['actorId', 'normal', 'pos', 'tick', 'type', 'weapon'] : ['actorId', 'damage', 'normal', 'pos', 'targetId', 'tick', 'type', 'weapon', 'zone'])
      } else {
        seen.add(e.type)
        expect(keys(e), e.type).toEqual(rows[e.type])
      }
    }
    expect([...seen].sort()).toEqual(['hit-actor', 'hit-box', 'reload', 'shot'])
  })
  it('a kill event carries actorId, targetId, weapon and zone', () => {
    const s = sim(arena())
    addEnemy(s, 5).hp = 10
    s.state.player.adsT = 1
    s.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(5, 1.2) })
    const kill = s.events.find((e) => e.type === 'kill')!
    expect(keys(kill)).toEqual(['actorId', 'targetId', 'tick', 'type', 'weapon', 'zone'])
    expect(kill).toMatchObject({ actorId: 1, targetId: 2, weapon: 'kestrel', zone: 'body' })
  })
  it('the suppressed flag of a shot follows the attachment and lastShot fields follow the shot', () => {
    const s = sim(arena())
    s.state.player.attachment = 'suppressor'
    s.tick(1, { buttons: ['fire'] })
    expect(s.events.find((e) => e.type === 'shot')!.suppressed).toBe(true)
    expect(s.state.player.lastShotTick).toBe(s.state.tick)
    expect(s.state.player.lastShotSuppressed).toBe(true)
  })
})

describe('M3 events (BL-R4, BL-42, BL-43)', () => {
  it('a spawn event follows a death by the respawn delay and carries the spawn point', () => {
    const s = sim(arena())
    s.state.player.alive = false
    s.state.player.deathTick = s.state.tick
    s.tick(179)
    expect(s.events.filter((e) => e.type === 'spawn')).toEqual([])
    s.tick(1)
    expect(s.events.filter((e) => e.type === 'spawn')).toEqual([{ type: 'spawn', tick: 180, actorId: 1, pos: [50, 0, 50] }])
  })
  it('match_end carries winner and scores, and the match ends in the same tick as the deciding kill', () => {
    const s = sim(arena())
    s.state.score = { A: 49, B: 3 }
    addEnemy(s, 5).hp = 10
    s.state.player.adsT = 1
    s.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(5, 1.2) })
    const end = s.events.find((e) => e.type === 'match_end')!
    expect(keys(end)).toEqual(['scores', 'tick', 'type', 'winner'])
    expect(end).toMatchObject({ tick: s.state.tick, winner: 'A', scores: { A: 50, B: 3 } })
    expect(s.state.phase).toBe('ended')
  })
  it('after match_end the step does nothing: no events, no tick', () => {
    const s = sim(arena())
    s.state.score = { A: 50, B: 0 }
    s.tick(1)
    const tick = s.state.tick
    expect(step(s.state, {}, s.map)).toEqual([])
    expect(s.state.tick).toBe(tick)
  })
})

describe('events (BL-R4)', () => {
  it('step returns the tick events as an array, empty while nothing fires', () => {
    const s = sim(arena())
    expect(step(s.state, {}, s.map)).toEqual([])
  })
  it('state.events is a debug log capped at 256 events', () => {
    const s = sim(arena())
    s.state.events = Array.from({ length: EVENT_LOG_CAP + 10 }, (_, i) => ({ type: 'spawn' as const, tick: i, actorId: 1 }))
    step(s.state, {}, s.map)
    expect(s.state.events.length).toBe(EVENT_LOG_CAP)
    expect(s.state.events[0]!.tick).toBe(10) // the oldest are dropped
  })
})

describe('missile events (BL-84, C6)', () => {
  it('a missile blast emits one explosion event (weapon petrel) and one hit per damaged actor', () => {
    const s = sim(arena())
    equip(s.state.player, 'petrel', 'p10')
    s.state.player.adsT = 1
    const foes = [addEnemy(s, 20, 2), addEnemy(s, 20.6, 3), addEnemy(s, 21.2, 4), addEnemy(s, 45, 5)] // three together, one far away
    s.tick(1, { buttons: ['ads', 'fire'] })
    s.tick(60, { buttons: ['ads'] })
    const ev = s.events
    expect(ev.filter((e) => e.type === 'explosion')).toHaveLength(1)
    expect(ev.find((e) => e.type === 'explosion')).toMatchObject({ actorId: 1, weapon: 'petrel' })
    const hits = ev.filter((e) => e.type === 'hit')
    expect(hits.map((e) => e.targetId).sort()).toEqual([2, 3, 4])
    expect(hits.every((e) => e.weapon === 'petrel' && e.zone === undefined && typeof e.damage === 'number')).toBe(true)
    expect(foes[3]!.hp).toBe(100)
    expect(ev.filter((e) => e.type === 'kill').every((e) => e.weapon === 'petrel' && e.zone === undefined)).toBe(true)
  })
})
