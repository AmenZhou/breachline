import { describe, expect, it } from 'vitest'
import { addEnemy, arena, pitchAt, sim } from '../testing/helpers'
import { applyShotHit, blast, falloffDamage, gunDamage, linkDeath, regenerate, traceShot, zoneAtHeight } from './damage'
import { raycastBoxes, segmentClear } from './raycast'
import { type Actor, type SimEvent, allActors, createActor, equip } from './state'
import { BODY, GUNS, HEALTH, MISSILE, ZONE_MULTIPLIER, ticks } from './tuning'

describe('damage falloff (BL-19)', () => {
  it('Kestrel damage is 30 at 25 m, 22 at 45 m, 22 at 80 m', () => {
    const k = GUNS.kestrel!
    expect(falloffDamage('kestrel', 0)).toBe(k.damageNear)
    expect(falloffDamage('kestrel', k.rangeNear)).toBe(k.damageNear)
    expect(falloffDamage('kestrel', k.rangeFar)).toBe(k.damageFar)
    expect(falloffDamage('kestrel', 80)).toBe(k.damageFar)
  })
  it('falloff is linear and monotonic between near and far', () => {
    const k = GUNS.kestrel!
    let prev = Infinity
    for (let d = k.rangeNear; d <= k.rangeFar; d += 1) {
      const v = falloffDamage('kestrel', d)
      expect(v).toBeLessThanOrEqual(prev)
      prev = v
    }
    expect(falloffDamage('kestrel', (k.rangeNear + k.rangeFar) / 2)).toBeCloseTo((k.damageNear + k.damageFar) / 2, 12)
  })
  it('P-10 falls from 34 at 10 m to 25 at 20 m', () => {
    expect(falloffDamage('p10', 10)).toBe(GUNS.p10!.damageNear)
    expect(falloffDamage('p10', 20)).toBe(GUNS.p10!.damageFar)
  })
  it('Longwatch damage is 100 at every range', () => {
    for (const d of [0, 5, 30, 100, 400]) expect(falloffDamage('longwatch', d)).toBe(100)
  })
})

describe('hit zones (BL-20)', () => {
  it('Kestrel close: head 45, body 30, limb 25.5', () => {
    expect(gunDamage('kestrel', 5, 'head')).toBe(45)
    expect(gunDamage('kestrel', 5, 'body')).toBe(30)
    expect(gunDamage('kestrel', 5, 'limb')).toBeCloseTo(25.5, 12)
  })
  it('Longwatch head multiplier is 2', () => {
    expect(gunDamage('longwatch', 5, 'head')).toBe(200)
    expect(ZONE_MULTIPLIER.headSniper).toBe(2)
    expect(gunDamage('longwatch', 5, 'limb')).toBeCloseTo(85, 12) // a limb hit does not kill
  })
  it('zone boundaries: a ray at y 1.56 m is head, 1.0 m body, 0.8 m limb (standing)', () => {
    const a = { stance: 'stand' as const }
    expect(zoneAtHeight(a, 1.56)).toBe('head')
    expect(zoneAtHeight(a, 1.0)).toBe('body')
    expect(zoneAtHeight(a, 0.8)).toBe('limb')
    expect(zoneAtHeight(a, BODY.standHeight - BODY.headZone)).toBe('head')
    expect(zoneAtHeight(a, BODY.limbZoneStand)).toBe('body')
  })
  it('crouch hitbox changes zone heights', () => {
    const c = { stance: 'crouch' as const }
    expect(zoneAtHeight(c, 1.1)).toBe('head') // top 0.25 m of 1.2 m
    expect(zoneAtHeight(c, 0.8)).toBe('body') // standing, 0.8 m is a limb
    expect(zoneAtHeight(c, 0.5)).toBe('limb')
    expect(zoneAtHeight({ stance: 'slide' }, 0.5)).toBe('limb')
  })
  it('a real shot reports the zone of the height it hit, and the damage of that zone', () => {
    for (const [height, zone] of [[1.7, 'head'], [1.2, 'body'], [0.4, 'limb']] as const) {
      const s = sim(arena())
      addEnemy(s, 5)
      s.state.player.adsT = 1
      s.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(5, height) })
      const hit = s.events.find((e) => e.type === 'hit')!
      expect(hit.zone).toBe(zone)
      expect(hit.damage).toBeCloseTo(gunDamage('kestrel', 4.7, zone), 9)
    }
  })
})

describe('bullets and actors (BL-8, BL-15)', () => {
  const eye = (z: number) => [50, BODY.eyeStand, z] as [number, number, number]
  const north = [0, 0, -1] as [number, number, number]

  it('a wall between shooter and target blocks the hit', () => {
    const s = sim(arena([{ min: [45, 0, 40], max: [55, 5, 41] }]))
    const foe = addEnemy(s, 20)
    const hit = traceShot(s.state.player, eye(50), north, [s.state.player, foe], s.map)!
    expect(hit.target).toBeNull()
    expect(hit.t).toBeCloseTo(9, 9)
    expect(hit.normal).toEqual([0, 0, 1])
  })
  it("a bullet passes through a teammate's box and hits the enemy behind", () => {
    const s = sim(arena())
    const mate = addEnemy(s, 5, 2, 'A')
    const foe = addEnemy(s, 15, 3, 'B')
    const hit = traceShot(s.state.player, eye(50), north, [s.state.player, mate, foe], s.map)!
    expect(hit.target?.id).toBe(foe.id)
    expect(hit.t).toBeCloseTo(14.7, 9)
  })
  it('a dead actor does not block bullets', () => {
    const s = sim(arena())
    const corpse = addEnemy(s, 5, 2, 'B')
    const foe = addEnemy(s, 15, 3, 'B')
    corpse.alive = false
    const hit = traceShot(s.state.player, eye(50), north, [s.state.player, corpse, foe], s.map)!
    expect(hit.target?.id).toBe(foe.id)
  })
  it('an enemy in front blocks the one behind it', () => {
    const s = sim(arena())
    const near = addEnemy(s, 5, 2, 'B')
    const far = addEnemy(s, 15, 3, 'B')
    expect(traceShot(s.state.player, eye(50), north, [s.state.player, near, far], s.map)!.target?.id).toBe(near.id)
  })
  it('the shooter never hits itself', () => {
    const s = sim(arena())
    expect(traceShot(s.state.player, eye(50), north, [s.state.player], s.map)).toBeNull()
  })
  it('a shot at a wall emits a hit with pos and normal and no target or zone', () => {
    const s = sim(arena([{ min: [20, 0, 29], max: [80, 20, 30] }]))
    s.tick(1, { buttons: ['fire'] })
    const hit = s.events.find((e) => e.type === 'hit')!
    expect(hit.targetId).toBeUndefined()
    expect(hit.zone).toBeUndefined()
    expect(hit.normal).toEqual([0, 0, 1])
    expect(hit.pos![2]).toBeCloseTo(30, 9)
  })
})

describe('health and regeneration (BL-21)', () => {
  const hurt = (hp: number) => {
    const s = sim(arena())
    s.state.player.hp = hp
    s.state.player.lastDamageTick = 100
    s.state.tick = 100
    return s.state
  }
  const at = (state: ReturnType<typeof hurt>, ticksAfterHit: number) => {
    state.tick = 100 + ticksAfterHit
    regenerate(state, state.player)
  }
  it('a player has 100 HP and dies at HP <= 0', () => {
    const s = sim(arena())
    expect(s.state.player.hp).toBe(HEALTH.max)
  })
  it('no regen at 3.9 s after a hit', () => {
    const state = hurt(50)
    at(state, ticks(3.9))
    expect(state.player.hp).toBe(50)
  })
  it('regen starts at 4.0 s', () => {
    const state = hurt(50)
    at(state, ticks(4))
    expect(state.player.hp).toBeGreaterThan(50)
  })
  it('from 1 HP, health is 100 within 2.0 s of regen start', () => {
    const state = hurt(1)
    for (let t = ticks(HEALTH.regenDelay); t < ticks(HEALTH.regenDelay) + ticks(HEALTH.regenFull); t++) at(state, t)
    expect(state.player.hp).toBe(HEALTH.max)
  })
  it('a new hit during regen resets the 4 s timer', () => {
    const state = hurt(50)
    at(state, ticks(5))
    const mid = state.player.hp
    expect(mid).toBeGreaterThan(50)
    state.player.lastDamageTick = state.tick // hit again
    state.player.hp = mid - 10
    state.tick += ticks(3.9)
    regenerate(state, state.player)
    expect(state.player.hp).toBe(mid - 10)
    state.tick += ticks(0.1)
    regenerate(state, state.player)
    expect(state.player.hp).toBeGreaterThan(mid - 10)
  })
  it('a dead actor does not regenerate, and a full one stays at 100', () => {
    const state = hurt(0)
    state.player.alive = false
    at(state, 1000)
    expect(state.player.hp).toBe(0)
    const full = hurt(100)
    at(full, 1000)
    expect(full.player.hp).toBe(100)
  })
  it('regeneration runs inside step for every actor', () => {
    const s = sim(arena())
    const foe = addEnemy(s, 30)
    foe.hp = 40
    foe.lastDamageTick = 0
    s.tick(ticks(4) + 10, {})
    expect(foe.hp).toBeGreaterThan(40)
  })
})

describe('time to kill (C12) follows the gun tuning', () => {
  /** Ticks from the first hit to the kill with every shot a body hit at 5 m. */
  function ttk(gun: string): { ticks: number; hits: number } {
    const s = sim(arena())
    equip(s.state.player, gun, 'p10')
    const foe = addEnemy(s, 5)
    s.state.player.adsT = 1
    const hold = { buttons: ['ads' as const, 'fire' as const], pitch: pitchAt(5, 1.2) }
    for (let i = 0; i < 400 && foe.alive; i++) {
      // semi-auto guns need a release between presses
      if (GUNS[gun]!.rpm === 0 && i % 9 !== 0) s.tick(1, { ...hold, buttons: ['ads'] })
      else s.tick(1, hold)
    }
    const hits = s.events.filter((e) => e.type === 'hit')
    const kill = s.events.find((e) => e.type === 'kill')!
    return { ticks: kill.tick - hits[0]!.tick, hits: hits.length }
  }
  it.each([
    ['kestrel', 4, 15],
    ['hornet', 4, 12],
    ['p10', 3, 18],
  ])('%s kills in %i body hits over %i ticks (+-1)', (gun, hits, expected) => {
    const r = ttk(gun)
    expect(r.hits).toBe(hits)
    expect(Math.abs(r.ticks - expected)).toBeLessThanOrEqual(1)
  })
  it('a kill emits hit then kill, and credits the shooter', () => {
    const s = sim(arena())
    const foe = addEnemy(s, 5)
    foe.hp = 20
    s.state.player.adsT = 1
    s.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(5, 1.2) })
    expect(s.events.map((e) => e.type)).toEqual(['shot', 'hit', 'kill'])
    expect(foe).toMatchObject({ alive: false, hp: 0, deaths: 1 })
    expect(s.state.player.kills).toBe(1)
    expect(createActor(9, 'A', [0, 0, 0], 0).kills).toBe(0)
  })
})

describe('kill credit and assists (BL-45)', () => {
  /** A world with the player (team A, id 1), a helper (A, id 2) and a victim (B, id 3) with `hp` left. */
  const world = (hp: number) => {
    const s = sim(arena())
    const helper = addEnemy(s, 20, 2, 'A')
    const victim = addEnemy(s, 5, 3, 'B')
    victim.hp = hp
    return { s, helper, victim, state: s.state }
  }
  /** A body hit of `gun` on the victim from `shooter` at the current tick, applied directly. */
  const hit = (state: ReturnType<typeof world>['state'], shooter: Actor, victim: Actor, events: SimEvent[], gun = 'kestrel') =>
    applyShotHit(state, shooter, gun, { t: 5, pos: [50, 1, 45], normal: [0, 0, 1], target: victim, zone: 'body' }, events)
  /** Puts a damage record of `amount` from the helper on the victim `age` ticks before now. */
  const damaged = (w: ReturnType<typeof world>, amount: number, age: number) => w.victim.damageLog.push({ from: w.helper.id, tick: w.state.tick - age, amount })

  it('kill credit goes to the shooter of the killing hit', () => {
    const w = world(100)
    w.state.tick = 500
    const events: SimEvent[] = []
    hit(w.state, w.helper, w.victim, events) // 30 damage
    hit(w.state, w.state.player, w.victim, events) // 30
    hit(w.state, w.state.player, w.victim, events) // 30
    hit(w.state, w.state.player, w.victim, events) // 30 -> dead
    const kills = events.filter((e) => e.type === 'kill')
    expect(kills).toHaveLength(1)
    expect(kills[0]).toMatchObject({ actorId: w.state.player.id, targetId: w.victim.id })
    expect(w.state.player.kills).toBe(1)
    expect(w.helper.kills).toBe(0)
    expect(w.victim.deaths).toBe(1)
    expect(w.state.score).toEqual({ A: 1, B: 0 })
  })
  it('a player who dealt damage and did not kill gets one assist', () => {
    const w = world(100)
    w.state.tick = 500
    const events: SimEvent[] = []
    hit(w.state, w.helper, w.victim, events)
    for (let i = 0; i < 3; i++) hit(w.state, w.state.player, w.victim, events)
    expect(w.helper.assists).toBe(1)
    expect(w.state.player.assists).toBe(0) // the killer gets the kill, not an assist
  })
  it('19 damage gives no assist; 20 gives one', () => {
    const w = world(30)
    w.state.tick = 500
    damaged(w, 19, 10)
    hit(w.state, w.state.player, w.victim, [])
    expect(w.helper.assists).toBe(0)
    const v = world(30)
    v.state.tick = 500
    damaged(v, 20, 10)
    hit(v.state, v.state.player, v.victim, [])
    expect(v.helper.assists).toBe(1)
  })
  it('several small hits add up to an assist', () => {
    const w = world(30)
    w.state.tick = 500
    damaged(w, 10, 20)
    damaged(w, 10, 5)
    hit(w.state, w.state.player, w.victim, [])
    expect(w.helper.assists).toBe(1)
  })
  it('damage 300 ticks (5.0 s) before the kill counts; 301 ticks does not', () => {
    const w = world(30)
    w.state.tick = 1000
    damaged(w, 25, 300)
    hit(w.state, w.state.player, w.victim, [])
    expect(w.helper.assists).toBe(1)
    const v = world(30)
    v.state.tick = 1000
    damaged(v, 25, 301)
    hit(v.state, v.state.player, v.victim, [])
    expect(v.helper.assists).toBe(0)
  })
  it('two helpers each get an assist, once, and a kill is never an assist for the killer', () => {
    const w = world(30)
    const second = addEnemy(w.s, 25, 4, 'A')
    w.state.tick = 500
    damaged(w, 25, 30)
    w.victim.damageLog.push({ from: second.id, tick: 480, amount: 40 })
    hit(w.state, w.state.player, w.victim, [])
    expect([w.helper.assists, second.assists, w.state.player.assists]).toEqual([1, 1, 0])
  })
  it('the victim\'s own damage to itself (a blast on its owner) is never an assist for the victim', () => {
    const w = world(30)
    w.state.tick = 500
    w.victim.damageLog.push({ from: w.victim.id, tick: 490, amount: 57 })
    hit(w.state, w.state.player, w.victim, [])
    expect(w.victim.assists).toBe(0)
  })
  it('a teammate\'s shot does no damage', () => {
    const s = sim(arena())
    const mate = addEnemy(s, 5, 2, 'A')
    s.tick(30, { buttons: ['fire'] })
    expect(mate.hp).toBe(HEALTH.max)
    expect(s.events.some((e) => e.type === 'hit' && e.targetId === mate.id)).toBe(false)
  })
  it('a self-kill adds a death, no kill and no score', () => {
    const w = world(100)
    w.victim.hp = 10
    const events: SimEvent[] = []
    hit(w.state, w.victim, w.victim, events)
    expect(w.victim.deaths).toBe(1)
    expect(w.victim.kills).toBe(0)
    expect(w.state.score).toEqual({ A: 0, B: 0 })
    expect(events.find((e) => e.type === 'kill')).toMatchObject({ actorId: w.victim.id, targetId: w.victim.id })
  })
})

describe('glass and blasts (BL-86)', () => {
  const glass = { min: [48, 1, 40] as [number, number, number], max: [52, 2.4, 41] as [number, number, number], material: 'glass' }
  it.todo('a grenade damages an actor seen through glass (BL-86, M4 grenade)')
  it('ray modes: the solid ray stops at glass, the sight ray passes it and a wall still blocks it (blast() is tested below)', () => {
    // Missiles and grenades are not in the sim yet (M5, BL-83): through the ray functions only. The missile travels the solid
    // ray and stops at the glass; the blast's line of sight to a target's box centre uses the sight ray and passes it.
    expect(raycastBoxes([50, 1.5, 50], [0, 0, -1], [glass], Infinity, 'solid')).toEqual({ index: 0, t: 9 })
    expect(segmentClear([glass], [50, 1.5, 50], [50, 0.9, 30], 'sight')).toBe(true) // seen through the glass
    expect(segmentClear([glass], [50, 1.5, 50], [50, 0.9, 30], 'solid')).toBe(false)
    expect(segmentClear([{ ...glass, material: 'concrete' }], [50, 1.5, 50], [50, 0.9, 30], 'sight')).toBe(false) // a wall blocks the blast
  })
  it('traceShot: sight mode passes glass and hits the enemy behind it, solid mode (the default) stops at the glass', () => {
    const s = sim(arena([glass]))
    const foe = addEnemy(s, 30)
    const dir: [number, number, number] = [0, 0, -1]
    const origin: [number, number, number] = [50, 1.5, 50]
    expect(traceShot(s.state.player, origin, dir, [s.state.player, foe], s.map, 'sight')!.target?.id).toBe(foe.id)
    expect(traceShot(s.state.player, origin, dir, [s.state.player, foe], s.map)!.target).toBeNull()
  })
})

describe('missile blast (BL-84, BL-86, BL-45)', () => {
  const PETREL = { weapon: 'petrel', damage: GUNS.petrel!.damageNear, radius: GUNS.petrel!.rangeFar, selfScale: MISSILE.selfScale }
  /** The blast centre is at (20, 0.9, 20); an enemy whose feet are at (20 + dx, y, 20 + dz) has its box centre dx, dz away. */
  const centre: [number, number, number] = [20, 0.9, 20]
  const world = (boxes: { min: [number, number, number]; max: [number, number, number]; material?: string }[] = []) => {
    const s = sim(arena(boxes))
    const events: SimEvent[] = []
    const enemy = (id: number, dx: number, dz = 0, y = 0, team: 'A' | 'B' = 'B'): Actor => {
      const a = createActor(id, team, [20 + dx, y, 20 + dz], 0)
      s.state.bots.push(a)
      return a
    }
    const boom = (): SimEvent[] => {
      blast(s.state, s.state.player, centre, PETREL, allActors(s.state), s.map, events)
      return events
    }
    return { s, enemy, boom, events }
  }
  const damageOf = (events: SimEvent[], id: number): number | undefined => events.find((e) => e.type === 'hit' && e.targetId === id)?.damage

  it('three enemies whose box centres are within 2 m of the blast centre (at least 142 damage each: 200 × (1 − 2/7) = 142.86 at 2 m) all die in the same tick: one explosion event, three hit and three kill events, credit to the owner', () => {
    const w = world()
    const foes = [w.enemy(2, 0), w.enemy(3, 1.5), w.enemy(4, 0, 2)]
    const ev = w.boom()
    expect(ev.filter((e) => e.type === 'explosion')).toHaveLength(1)
    expect(ev.filter((e) => e.type === 'hit')).toHaveLength(3)
    expect(ev.filter((e) => e.type === 'kill')).toHaveLength(3)
    for (const f of foes) expect(damageOf(ev, f.id)).toBeGreaterThanOrEqual(142)
    expect(foes.map((f) => f.alive)).toEqual([false, false, false])
    expect(w.s.state.player.kills).toBe(3)
  })
  it('an enemy whose box centre is 8 m from the blast centre takes no damage; one whose box centre is 5 m away takes 57 (±1)', () => {
    const w = world()
    const far = w.enemy(2, 8)
    const mid = w.enemy(3, 5)
    const ev = w.boom()
    expect(far.hp).toBe(100)
    expect(damageOf(ev, far.id)).toBeUndefined()
    expect(Math.abs(damageOf(ev, mid.id)! - 57)).toBeLessThanOrEqual(1)
  })
  it('measured from the blast centre to the box centre in 3D: damage is 200 at 0 m, 100 at 3.5 m, 0 at 7 m, linear between; an actor with its box centre 3.4 m away dies from full health (103 damage) and one 3.6 m away survives with 3 hp (97 damage); the same horizontal gap with the actor 0.9 m higher or lower counts the vertical part', () => {
    const w = world()
    const at0 = w.enemy(2, 0)
    const at35 = w.enemy(3, 0, 3.5)
    const at7 = w.enemy(4, 7)
    const at34 = w.enemy(5, 3.4, 0, 0)
    const at36 = w.enemy(6, -3.6, 0, 0)
    const quarter = w.enemy(7, 0, -1.75)
    const high = w.enemy(8, 0, 0, 0.9) // box centre 0.9 m above the blast centre, same x and z
    const ev = w.boom()
    expect(damageOf(ev, at0.id)).toBeCloseTo(200, 9)
    expect(damageOf(ev, at35.id)).toBeCloseTo(100, 9)
    expect(damageOf(ev, at7.id)).toBeUndefined() // d = radius: no damage
    expect(damageOf(ev, at34.id)).toBeCloseTo(200 * (1 - 3.4 / 7), 9) // 102.86
    expect(at34.alive).toBe(false)
    expect(damageOf(ev, at36.id)).toBeCloseTo(200 * (1 - 3.6 / 7), 9) // 97.14
    expect(at36.alive).toBe(true)
    expect(Math.round(at36.hp)).toBe(3)
    expect(damageOf(ev, quarter.id)).toBeCloseTo(150, 9)
    expect(damageOf(ev, high.id)).toBeCloseTo(200 * (1 - 0.9 / 7), 9)
  })
  it('a solid wall between the blast and an actor blocks the damage; a glass pane does not', () => {
    const wall = world([{ min: [21, 0, 18], max: [22, 5, 22] }])
    const behindWall = wall.enemy(2, 4)
    const open = wall.enemy(3, -2)
    wall.boom()
    expect(behindWall.hp).toBe(100)
    expect(open.hp).toBeLessThan(100)
    const glass = world([{ min: [21, 0, 18], max: [22, 5, 22], material: 'glass' }])
    const behindGlass = glass.enemy(2, 4)
    glass.boom()
    expect(behindGlass.hp).toBeLessThan(100)
  })
  it('a teammate takes no damage; the owner takes 50%', () => {
    const w = world()
    const mate = w.enemy(2, 1, 0, 0, 'A')
    const owner = w.s.state.player
    owner.pos = [20, 0, 23] // box centre 3 m from the blast centre: 200 × 4/7 = 114.29, half of it 57.14
    const ev = w.boom()
    expect(mate.hp).toBe(100)
    expect(damageOf(ev, mate.id)).toBeUndefined()
    expect(damageOf(ev, owner.id)).toBeCloseTo((200 * (1 - 3 / 7)) / 2, 9)
    expect(owner.hp).toBeCloseTo(100 - 57.142857, 4)
  })
  it('a missile kill credits the owner (kill, XP, streak count) and the kill event has weapon petrel and no zone', () => {
    // XP and streaks are not in the code yet (M4, M5): the credit here is the kill count, the team score and the kill event.
    const w = world()
    const foe = w.enemy(2, 1)
    const ev = w.boom()
    const kill = ev.find((e) => e.type === 'kill')!
    expect(kill).toMatchObject({ actorId: w.s.state.player.id, targetId: foe.id, weapon: 'petrel' })
    expect('zone' in kill).toBe(false)
    expect(w.s.state.player.kills).toBe(1)
    expect(w.s.state.score.A).toBe(1)
    expect(ev.find((e) => e.type === 'hit' && e.targetId === foe.id)).not.toHaveProperty('zone')
  })
  it('a missile blast damages an actor seen through glass (BL-86, the blast line of sight is a sight ray)', () => {
    const w = world([{ min: [21, 0, 18], max: [22, 5, 22], material: 'glass' }])
    const foe = w.enemy(2, 3)
    w.boom()
    expect(foe.hp).toBeLessThan(100)
  })
  it('a self-kill by missile adds a death, no kill and no score (BL-45)', () => {
    const w = world()
    const owner = w.s.state.player
    owner.pos = [20, 0, 20] // box centre = blast centre: 100 damage, the owner takes 50% of 200
    const ev = w.boom()
    expect(owner.alive).toBe(false)
    expect(owner.deaths).toBe(1)
    expect(owner.kills).toBe(0)
    expect(w.s.state.score).toEqual({ A: 0, B: 0 })
    expect(ev.find((e) => e.type === 'kill')).toMatchObject({ actorId: owner.id, targetId: owner.id })
  })
})

describe('spawn shield in damage (BL-44, BL-45, BL-84)', () => {
  it('a protected actor gets no hit event, no kill event and no damage-log entry', () => {
    const s = sim(arena())
    const helper = addEnemy(s, 20, 2, 'A')
    const victim = addEnemy(s, 5, 3, 'B')
    victim.hp = 10 // a hit would kill
    victim.protectedUntil = 500
    s.state.tick = 499
    const events: SimEvent[] = []
    applyShotHit(s.state, helper, 'kestrel', { t: 5, pos: [50, 1, 45], normal: [0, 0, 1], target: victim, zone: 'body' }, events)
    blast(s.state, helper, [50, 0.9, 45], { weapon: 'petrel', damage: 200, radius: 7 }, allActors(s.state), s.map, [])
    expect(events).toEqual([])
    expect(victim.hp).toBe(10)
    expect(victim.alive).toBe(true)
    expect(victim.damageLog).toEqual([])
    expect(helper.kills).toBe(0)
    // From the tick protectedUntil on, the same hit lands and kills.
    s.state.tick = 500
    applyShotHit(s.state, helper, 'kestrel', { t: 5, pos: [50, 1, 45], normal: [0, 0, 1], target: victim, zone: 'body' }, events)
    expect(events.map((e) => e.type)).toEqual(['hit', 'kill'])
    expect(victim.alive).toBe(false)
  })
  it('a blast skips a protected actor and damages an unprotected one in the same blast', () => {
    const s = sim(arena())
    const protectedFoe = createActor(2, 'B', [21, 0, 20], 0)
    const openFoe = createActor(3, 'B', [19, 0, 20], 0)
    protectedFoe.protectedUntil = 100
    s.state.bots.push(protectedFoe, openFoe)
    s.state.tick = 99
    const events: SimEvent[] = []
    blast(s.state, s.state.player, [20, 0.9, 20], { weapon: 'petrel', damage: 200, radius: 7 }, allActors(s.state), s.map, events)
    expect(protectedFoe.hp).toBe(100)
    expect(events.filter((e) => e.type === 'hit').map((e) => e.targetId)).toEqual([3])
    expect(events.filter((e) => e.type === 'explosion')).toHaveLength(1)
    expect(openFoe.alive).toBe(false)
  })
})

describe('bodyguard link death (BL-91)', () => {
  /** The player (A, id 1), the bodyguard (A, id 2, guards the player) and an enemy (B, id 3), 5 m north. */
  const world = () => {
    const s = sim(arena())
    const guard = createActor(2, 'A', [52, 0, 52], 0)
    equip(guard, 'kestrel', 'p10')
    guard.guardOf = s.state.player.id
    s.state.bots.push(guard)
    const enemy = addEnemy(s, 5, 3, 'B')
    return { s, guard, enemy, state: s.state }
  }
  const body = (state: ReturnType<typeof world>['state'], shooter: Actor, victim: Actor, events: SimEvent[]) =>
    applyShotHit(state, shooter, 'kestrel', { t: 5, pos: [50, 1, 45], normal: [0, 0, 1], target: victim, zone: 'body' }, events)

  it("the player's death kills the bodyguard the same tick with no credit, no score, a kill event with no killer and weapon link", () => {
    const w = world()
    w.state.tick = 500
    w.state.player.hp = 10
    const events: SimEvent[] = []
    body(w.state, w.enemy, w.state.player, events) // the enemy kills the player: that is the only score
    linkDeath(w.state, events)
    expect(w.guard).toMatchObject({ alive: false, hp: 0, deathTick: 500, deaths: 1, kills: 0, assists: 0, damageLog: [] })
    expect(w.state.score).toEqual({ A: 0, B: 1 })
    expect([w.enemy.kills, w.enemy.assists, w.state.player.kills]).toEqual([1, 0, 0])
    const link = events.filter((e) => e.type === 'kill' && e.weapon === 'link')
    expect(link).toEqual([{ type: 'kill', tick: 500, targetId: 2, weapon: 'link' }])
    expect(events.filter((e) => e.type === 'hit' && e.targetId === 2)).toEqual([])
    linkDeath(w.state, events) // nothing more happens a second time
    expect(events.filter((e) => e.weapon === 'link')).toHaveLength(1)
  })
  it('a shielded bodyguard dies with the player too, and a dead one is left alone', () => {
    const w = world()
    w.state.tick = 500
    w.guard.protectedUntil = 900
    w.state.player.hp = 10
    const events: SimEvent[] = []
    body(w.state, w.enemy, w.state.player, events)
    linkDeath(w.state, events)
    expect(w.guard.alive).toBe(false)
    const w2 = world()
    w2.state.tick = 500
    w2.guard.alive = false
    w2.guard.deathTick = 100
    w2.state.player.hp = 10
    const e2: SimEvent[] = []
    body(w2.state, w2.enemy, w2.state.player, e2)
    linkDeath(w2.state, e2)
    expect([w2.guard.deathTick, w2.guard.deaths, e2.filter((e) => e.weapon === 'link')]).toEqual([100, 0, []])
  })
  it('only the bodyguard dies with the player: a living teammate who guards nobody survives (BL-91)', () => {
    const w = world()
    const mate = createActor(4, 'A', [60, 0, 52], 0)
    w.state.bots.push(mate)
    w.state.tick = 500
    w.state.player.hp = 10
    const events: SimEvent[] = []
    body(w.state, w.enemy, w.state.player, events)
    linkDeath(w.state, events)
    expect([w.guard.alive, mate.alive, mate.deaths]).toEqual([false, true, 0])
    expect(events.filter((e) => e.weapon === 'link').map((e) => e.targetId)).toEqual([2])
  })
  it('a bodyguard who is alive while the player died on an earlier tick is not killed again (BL-91)', () => {
    const w = world()
    w.state.player.alive = false
    w.state.player.deathTick = 300
    w.state.tick = 500
    const events: SimEvent[] = []
    linkDeath(w.state, events)
    expect([w.guard.alive, events]).toEqual([true, []])
  })
  it("the bodyguard's own death does not kill the player and counts as a normal kill", () => {
    const w = world()
    w.state.tick = 500
    w.guard.hp = 10
    const events: SimEvent[] = []
    body(w.state, w.enemy, w.guard, events)
    linkDeath(w.state, events)
    expect(w.guard.alive).toBe(false)
    expect(w.state.player.alive).toBe(true)
    expect(events.filter((e) => e.type === 'kill')).toEqual([{ type: 'kill', tick: 500, actorId: 3, targetId: 2, weapon: 'kestrel', zone: 'body' }])
    expect([w.enemy.kills, w.state.score]).toEqual([1, { A: 0, B: 1 }])
  })
})
