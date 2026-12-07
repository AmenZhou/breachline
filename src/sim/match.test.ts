import { describe, expect, it } from 'vitest'
import { longshore } from '../map/longshore'
import { saltworks } from '../map/saltworks'
import type { MapData, Vec3 } from '../map/map'
import { guardSpot } from './bots'
import { addBot, addEnemy, addGuard, arena, botWorld, mask, pitchAt, sim } from '../testing/helpers'
import { blast } from './damage'
import { checkMatchEnd, chooseSpawn, respawn } from './match'
import { actorName, bodyAlpha, fallProgress } from './selectors'
import { type SimEvent, type SimState, allActors, createActor, emptyFrame, equip, teamSize } from './state'
import { step } from './step'
import { BOT, DEATH, GUNS, HEALTH, MATCH, ticks } from './tuning'

/** Kills an actor on the current tick the way damage does, leaving a few kills to check they are kept. */
function kill(w: { state: { tick: number } }, a: { alive: boolean; hp: number; deathTick: number; deaths: number }): void {
  a.alive = false
  a.hp = 0
  a.deathTick = w.state.tick
  a.deaths += 1
}

describe('respawn (BL-31, BL-43)', () => {
  it('a dead bot respawns after the respawn delay, on an own-team spawn, with full health and ammo', () => {
    const w = botWorld(arena(), { bots: false })
    const bot = addBot(w, 'B', [20, 0, 80], 0)
    w.state.player.pos = [90, 0, 90]
    bot.kills = 3
    bot.mag = 4
    w.tick(10)
    kill(w, bot)
    const diedAt = w.state.tick
    w.tick(ticks(MATCH.respawn) - 2)
    expect(bot.alive).toBe(false)
    let n = ticks(MATCH.respawn) - 2
    while (!bot.alive && n < 400) {
      w.tick(1)
      n++
    }
    expect(Math.abs(w.state.tick - diedAt - ticks(MATCH.respawn))).toBeLessThanOrEqual(1)
    expect(bot.hp).toBe(HEALTH.max)
    expect(bot.mag).toBe(GUNS.kestrel!.mag)
    expect(bot.pos).toEqual([50, 0, 10]) // the only team B spawn of the test arena
    expect(bot.kills).toBe(3)
    expect(bot.deaths).toBe(1)
    expect(w.events.some((e) => e.type === 'spawn' && e.actorId === bot.id)).toBe(true)
  })
  it('the player also respawns after 3 s (temporary M2 rule)', () => {
    const w = botWorld(arena(), { bots: false })
    w.tick(5)
    kill(w, w.state.player)
    w.tick(ticks(MATCH.respawn) + 1)
    expect(w.state.player.alive).toBe(true)
    expect(w.state.player.hp).toBe(HEALTH.max)
    expect(w.state.player.pos).toEqual([50, 0, 50])
  })
  it('the player keeps instant refill after a respawn (BL-16): an emptied magazine refills in the same tick', () => {
    const w = botWorld(arena(), { bots: false })
    w.tick(5)
    kill(w, w.state.player)
    w.tick(ticks(MATCH.respawn) + 1)
    expect(w.state.player.alive).toBe(true)
    expect(w.state.player.instantRefill).toBe(true)
    w.state.player.mag = 1
    const p = w.state.player
    step(w.state, { [p.id]: { ...emptyFrame(p.id, p.yaw), buttons: mask('fire') } }, w.map)
    expect(p.mag).toBe(GUNS.kestrel!.mag)
    expect(w.state.player.reloading).toBe(false)
  })
  it('after a respawn the human has the same three guns, slot 1 in hand, full magazines (BL-90)', () => {
    const w = botWorld(arena(), { bots: false })
    const p = w.state.player
    equip(p, 'longwatch', 'p10', 'wren')
    step(w.state, { [p.id]: { ...emptyFrame(p.id, p.yaw), buttons: mask('weapon3') } }, w.map)
    expect(p.slot).toBe(2)
    p.mags = [1, 2, 3]
    w.tick(5)
    kill(w, p)
    w.tick(ticks(MATCH.respawn) + 1)
    expect(p.alive).toBe(true)
    expect(p.loadout).toEqual({ primary: 'longwatch', primary2: 'wren', secondary: 'p10' })
    expect([p.slot, p.weapon, p.mag, p.mags[1], p.mags[2]]).toEqual([0, 'longwatch', GUNS.longwatch!.mag, GUNS.wren!.mag, GUNS.p10!.mag])
  })
  it('the player keeps the Extended mag across a respawn (BL-16): magazine and instant refill stay at 45', () => {
    const w = botWorld(arena(), { bots: false })
    const p = w.state.player
    p.attachment = 'extmag'
    w.tick(5)
    kill(w, p)
    w.tick(ticks(MATCH.respawn) + 1)
    expect(p.alive).toBe(true)
    expect(p.attachment).toBe('extmag')
    expect(p.mag).toBe(45)
    p.mag = 1
    step(w.state, { [p.id]: { ...emptyFrame(p.id, p.yaw), buttons: mask('fire') } }, w.map)
    expect(p.mag).toBe(45)
  })
  it('a bot killed in a real match comes back: every kill is followed by a spawn of that bot', { timeout: 30_000 }, () => {
    const w = botWorld(saltworks, { seed: 3 })
    w.tick(60 * 90)
    const kills = w.events.filter((e) => e.type === 'kill')
    expect(kills.length).toBeGreaterThan(0)
    for (const k of kills) {
      if (k.tick + ticks(MATCH.respawn) + 2 > w.state.tick) continue
      expect(w.events.some((e) => e.type === 'spawn' && e.actorId === k.targetId && e.tick - k.tick >= ticks(MATCH.respawn) - 1 && e.tick - k.tick <= ticks(MATCH.respawn) + 1), `kill at ${k.tick}`).toBe(true)
    }
    expect(allActors(w.state).filter((a) => a.alive).length).toBeGreaterThan(6)
  })
  it('a respawned player takes no damage from an enemy who fires at him from the first tick, for 181 ticks, and is hurt after that (BL-44)', () => {
    const w = botWorld(arena(), { bots: false })
    const p = w.state.player
    kill(w, p)
    w.tick(ticks(MATCH.respawn)) // the player comes back at tick 180 on [50, 0, 50]
    expect(p.alive).toBe(true)
    const foe = addBot(w, 'B', [50, 0, 40], Math.PI, 101) // 10 m away, sees him at once
    for (let i = 0; i < ticks(MATCH.spawnProtect); i++) {
      w.tick()
      expect([p.hp, p.alive], `tick ${w.state.tick}`).toEqual([HEALTH.max, true])
    }
    expect(foe.mag).toBeLessThan(GUNS.kestrel!.mag) // he really fired into the shield
    w.tick(60)
    expect(p.hp).toBeLessThan(HEALTH.max) // the shield is over
  })
  it('no actor that respawned dies from a bullet or blast in the 180 ticks after its spawn event', { timeout: 30_000 }, () => {
    let afterRespawn = 0
    for (const seed of [1, 2, 3]) {
      const w = botWorld(saltworks, { seed })
      w.tick(60 * 120)
      const kills = w.events.filter((e) => e.type === 'kill')
      const spawns = w.events.filter((e) => e.type === 'spawn')
      expect(kills.length).toBeGreaterThan(0)
      expect(spawns.length).toBeGreaterThan(0) // the match-start spawns have no event, so these are respawns
      for (const k of kills) {
        const last = spawns.filter((p) => p.actorId === k.targetId && p.tick <= k.tick).at(-1)
        if (last) afterRespawn += 1
        if (last) expect(k.tick - last.tick, `seed ${seed}, actor ${k.targetId} died at ${k.tick}`).toBeGreaterThan(ticks(MATCH.spawnProtect))
      }
    }
    expect(afterRespawn).toBeGreaterThan(0) // deaths after a respawn really happened, so the check above looked at something
  })
  it('respawn at tick +180, not before', () => {
    const w = botWorld(arena(), { bots: false })
    w.tick(5)
    kill(w, w.state.player)
    const diedAt = w.state.tick
    w.tick(ticks(MATCH.respawn) - 1)
    expect(w.state.tick - diedAt).toBe(179)
    expect(w.state.player.alive).toBe(false)
    w.tick(1)
    expect(w.state.tick - diedAt).toBe(180)
    expect(w.state.player.alive).toBe(true)
  })
  it('no respawn after the match ended', () => {
    const w = botWorld(arena(), { bots: false })
    w.tick(5)
    kill(w, w.state.player)
    w.state.timeLeft = 1
    w.tick(1)
    expect(w.state.phase).toBe('ended')
    const tick = w.state.tick
    w.tick(ticks(MATCH.respawn) * 3)
    expect(w.state.tick).toBe(tick)
    expect(w.state.player.alive).toBe(false)
    expect(w.events.some((e) => e.type === 'spawn')).toBe(false)
  })
  it('a respawn draws no random number from either stream', () => {
    const w = botWorld(saltworks, { seed: 5 })
    const gunRng = w.state.rng
    const brainRng = w.brains.rng
    const bot = w.state.bots[0]!
    for (const o of allActors(w.state)) if (o !== bot) o.pos = [40, 0, 30]
    kill(w, bot)
    const events: Parameters<typeof respawn>[3] = []
    respawn(w.state, bot, saltworks, events)
    expect(saltworks.spawns.filter((p) => p.team === 'A').map((p) => p.pos)).toContainEqual(bot.pos)
    expect(w.state.rng).toBe(gunRng)
    expect(w.brains.rng).toBe(brainRng)
  })
})

describe('Team Deathmatch (BL-42)', () => {
  it('6 players per team at start', () => {
    const w = botWorld(saltworks)
    const all = allActors(w.state)
    expect(teamSize(saltworks)).toBe(6)
    expect(all.filter((a) => a.team === 'A')).toHaveLength(teamSize(saltworks))
    expect(all.filter((a) => a.team === 'B')).toHaveLength(teamSize(saltworks))
    expect(w.state.player.team).toBe('A')
  })
  /** The player shoots a 10 HP enemy 5 m ahead on the next tick. */
  const lethalShot = (score: { A: number; B: number }) => {
    const s = sim(arena())
    addEnemy(s, 5).hp = 10
    s.state.score = { ...score }
    s.state.player.adsT = 1
    s.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(5, 1.2) })
    return s
  }
  it('display names follow C9 and equal the bots\' brain names', () => {
    const w = botWorld(saltworks)
    expect(actorName(w.state, w.state.player.id)).toBe('You')
    for (const b of w.state.bots) expect(actorName(w.state, b.id)).toBe(w.brains.bots[b.id]!.name)
  })
  it('50th kill ends the match with that team winning', () => {
    const s = lethalShot({ A: MATCH.tdmKills - 1, B: 20 })
    expect(s.state.score).toEqual({ A: MATCH.tdmKills, B: 20 })
    expect(s.state.phase).toBe('ended')
    expect(s.events.map((e) => e.type)).toEqual(['shot', 'hit', 'kill', 'match_end'])
    expect(s.events.at(-1)).toMatchObject({ winner: 'A', scores: { A: 50, B: 20 } })
  })
  it('the 49th kill does not end the match', () => {
    const s = lethalShot({ A: MATCH.tdmKills - 2, B: 0 })
    expect(s.state.phase).toBe('live')
    expect(s.events.some((e) => e.type === 'match_end')).toBe(false)
  })
  it('team B reaching 50 wins for B', () => {
    const s = sim(arena())
    s.state.score = { A: 10, B: MATCH.tdmKills }
    s.tick(1)
    expect(s.events.at(-1)).toMatchObject({ type: 'match_end', winner: 'B' })
  })
  it('at tick 36000 (10:00) the team with more kills wins', () => {
    const s = sim(arena())
    s.state.score = { A: 3, B: 5 }
    s.state.tick = ticks(MATCH.duration) - 1
    s.state.timeLeft = 1
    s.tick(1)
    expect(s.state.tick).toBe(36000)
    expect(s.state.phase).toBe('ended')
    expect(s.events.at(-1)).toMatchObject({ type: 'match_end', winner: 'B', scores: { A: 3, B: 5 } })
  })
  it('the timer counts down from 36000 and the match is still live one tick before the end', () => {
    const s = sim(arena())
    expect(s.state.timeLeft).toBe(ticks(MATCH.duration))
    s.state.timeLeft = 2
    s.tick(1)
    expect(s.state.phase).toBe('live')
    s.tick(1)
    expect(s.state.phase).toBe('ended')
  })
  it('a tie at 10:00 is a draw, also at 0 to 0', () => {
    for (const score of [{ A: 7, B: 7 }, { A: 0, B: 0 }]) {
      const s = sim(arena())
      s.state.score = { ...score }
      s.state.timeLeft = 1
      s.tick(1)
      expect(s.events.at(-1)).toMatchObject({ type: 'match_end', winner: 'draw', scores: score })
    }
  })
  it('two kills in one tick that put both teams at 50 go to the higher score', () => {
    const s = sim(arena())
    s.state.score = { A: 51, B: 50 }
    const events: Parameters<typeof checkMatchEnd>[1] = []
    checkMatchEnd(s.state, events)
    expect(events[0]).toMatchObject({ winner: 'A' })
  })
  it('an ended match is not ended twice', () => {
    const s = sim(arena())
    s.state.score = { A: 50, B: 0 }
    s.tick(1)
    s.tick(5)
    expect(s.events.filter((e) => e.type === 'match_end')).toHaveLength(1)
  })
  it('a full seeded match of bots to the end gives a result, and the same seed gives the same one', { timeout: 30_000 }, () => {
    const run = () => {
      const w = botWorld(saltworks, { seed: 4, difficulty: 'veteran' })
      w.state.timeLeft = 60 * 60 // one minute is enough to reach the time rule
      for (let i = 0; i < 60 * 61 && w.state.phase === 'live'; i++) w.tick(1)
      return w.events.find((e) => e.type === 'match_end')
    }
    const end = run()
    expect(end).toBeDefined()
    expect(end).toEqual(run())
  })
})

/** A 100 m test map whose team A spawns are the given points, plus one team B spawn. */
function spawnMap(a: Vec3[], boxes: { min: Vec3; max: Vec3 }[] = []): MapData {
  const m = arena(boxes)
  m.spawns = [...a.map((pos) => ({ team: 'A' as const, pos, yaw: 0 })), { team: 'B', pos: [90, 0, 90], yaw: 0 }]
  return m
}

/** A match with the player dead (about to respawn) and living enemies at the given places. */
function spawnWorld(map: MapData, enemies: Vec3[], mates: Vec3[] = []): { state: SimState; map: MapData } {
  const w = botWorld(map, { bots: false })
  w.state.player.alive = false
  enemies.forEach((pos, i) => w.state.bots.push(createActor(10 + i, 'B', pos, 0)))
  mates.forEach((pos, i) => w.state.bots.push(createActor(30 + i, 'A', pos, 0)))
  return { state: w.state, map }
}

describe('spawn rule (BL-44)', () => {
  const pick = (w: { state: SimState; map: MapData }) => chooseSpawn(w.state, w.state.player, w.map)
  const S0: Vec3 = [10, 0, 10]
  const S1: Vec3 = [30, 0, 10]

  it('a spawn whose spawn box overlaps a living actor is excluded', () => {
    expect(pick(spawnWorld(spawnMap([S0, S1]), [], [[10.4, 0, 10]]))).toBe(1)
    // 0.7 m apart the boxes (0.6 m wide) do not overlap
    expect(pick(spawnWorld(spawnMap([S0, S1]), [], [[10.7, 0, 10]]))).toBe(0)
  })
  it('a dead actor does not occupy a spawn', () => {
    const w = spawnWorld(spawnMap([S0, S1]), [], [[10, 0, 10]])
    w.state.bots[0]!.alive = false
    expect(pick(w)).toBe(0)
  })
  it('when every spawn is occupied the choice still falls on one of them', () => {
    expect(pick(spawnWorld(spawnMap([S0, S1]), [], [[10, 0, 10], [30, 0, 10]]))).toBe(0)
  })
  it('a full tie is broken by the lowest spawn index', () => {
    // one enemy exactly as far from both spawns, seeing both
    expect(pick(spawnWorld(spawnMap([S0, S1]), [[20, 0, 50]]))).toBe(0)
    expect(pick(spawnWorld(spawnMap([S0, S1]), []))).toBe(0)
  })
  it('picks the spawn seen by fewest enemies', () => {
    // E1 and E2 both see S0; a wall hides S1 from E2. S0 is the farther spawn from nobody: S1 is nearer to E2 (25 m) than S0 is to E1 (40 m).
    const map = spawnMap([S0, S1], [{ min: [26, 0, 20], max: [35, 5, 22] }])
    expect(pick(spawnWorld(map, [[10, 0, 50], [30, 0, 35]]))).toBe(1)
  })
  it('tie: picks the spawn farther from the nearest enemy', () => {
    // one enemy sees both; S1 is farther from it although S0 has the lower index
    expect(pick(spawnWorld(spawnMap([S0, S1]), [[5, 0, 50]]))).toBe(1)
  })
  it('never spawns within 15 m of a visible enemy when a legal spawn exists', () => {
    const far: Vec3 = [60, 0, 10]
    expect(pick(spawnWorld(spawnMap([S0, far]), [[10, 0, 20]]))).toBe(1)
  })
  it('an enemy within 15 m behind a wall does not make a spawn illegal', () => {
    const map = spawnMap([S0, [60, 0, 10]], [{ min: [5, 0, 14], max: [15, 5, 15] }])
    // E is 10 m from S0 but cannot see it; S0 is seen by nobody and wins on the fewest-seen rule
    expect(pick(spawnWorld(map, [[10, 0, 20]]))).toBe(0)
  })
  it('the 15 m filter is applied before the fewest-seen rule', () => {
    // S0 is seen only by E (10 m away); S1 is seen by E and F. Fewest-seen alone would pick S0.
    const far: Vec3 = [60, 0, 10]
    const map = spawnMap([S0, far], [{ min: [30, 0, 28], max: [40, 5, 34] }])
    expect(pick(spawnWorld(map, [[10, 0, 20], [60, 0, 50]]))).toBe(1)
  })
  it('fallback: when every spawn has a visible enemy within 15 m, takes the spawn whose nearest visible enemy is farthest', () => {
    const far: Vec3 = [60, 0, 10]
    expect(pick(spawnWorld(spawnMap([S0, far]), [[10, 0, 15], [60, 0, 22]]))).toBe(1)
    expect(pick(spawnWorld(spawnMap([S0, far]), [[10, 0, 22], [60, 0, 15]]))).toBe(0)
  })
  it('only own-team spawns are used', () => {
    const w = spawnWorld(spawnMap([S0]), [])
    expect(pick(w)).toBe(0)
    const b = createActor(99, 'B', [0, 0, 0], 0)
    b.alive = false
    w.state.bots.push(b)
    expect(chooseSpawn(w.state, b, w.map)).toBe(1)
  })
  it('respawn puts the actor on the chosen spawn and emits spawn with that position', () => {
    const w = spawnWorld(spawnMap([S0, S1]), [[5, 0, 50]])
    const events: Parameters<typeof respawn>[3] = []
    respawn(w.state, w.state.player, w.map, events)
    expect(w.state.player.pos).toEqual(S1)
    expect(events).toEqual([{ type: 'spawn', tick: w.state.tick, actorId: 1, pos: S1 }])
  })
})

describe('input held while dead', () => {
  it('a dead player does not move or shoot', () => {
    const w = botWorld(arena(), { bots: false, player: (tick) => ({ id: 1, seq: tick, buttons: mask('fire'), moveX: 0, moveZ: 1, yaw: 0, pitch: 0 }) })
    kill(w, w.state.player)
    const before = [...w.state.player.pos]
    w.tick(30)
    expect(w.state.player.pos).toEqual(before)
    expect(w.events.some((e) => e.type === 'shot')).toBe(false)
  })
})

describe('death presentation, no gore (BL-40)', () => {
  it('a dead body is removed 2.0 s after death', () => {
    const w = botWorld(arena(), { bots: false })
    const bot = addBot(w, 'B', [20, 0, 80], 0)
    w.state.player.pos = [90, 0, 90]
    expect(bodyAlpha(w.state, bot.id)).toBe(1)
    kill(w, bot)
    expect(bodyAlpha(w.state, bot.id)).toBe(1)
    w.tick(ticks(DEATH.body) - 1)
    expect(bodyAlpha(w.state, bot.id)).toBeGreaterThan(0)
    w.tick(1)
    expect(bodyAlpha(w.state, bot.id)).toBe(0)
  })
  it('the body stays fully visible until the last 0.5 s, then fades', () => {
    const w = botWorld(arena(), { bots: false })
    const bot = addBot(w, 'B', [20, 0, 80], 0)
    w.state.player.pos = [90, 0, 90]
    kill(w, bot)
    w.tick(ticks(DEATH.body - DEATH.fade))
    expect(bodyAlpha(w.state, bot.id)).toBe(1)
    w.tick(ticks(DEATH.fade) / 2)
    expect(bodyAlpha(w.state, bot.id)).toBeCloseTo(0.5, 1)
  })
  it('the body falls over within the fall time', () => {
    const w = botWorld(arena(), { bots: false })
    const bot = addBot(w, 'B', [20, 0, 80], 0)
    w.state.player.pos = [90, 0, 90]
    expect(fallProgress(w.state, bot.id)).toBe(0)
    kill(w, bot)
    w.tick(ticks(DEATH.fall) / 2)
    expect(fallProgress(w.state, bot.id)).toBeGreaterThan(0)
    expect(fallProgress(w.state, bot.id)).toBeLessThan(1)
    w.tick(ticks(DEATH.fall))
    expect(fallProgress(w.state, bot.id)).toBe(1)
  })
})

describe('spawn rule through glass (BL-44, BL-86)', () => {
  it('the spawn rule counts an enemy who sees a spawn through glass as seeing it', () => {
    const S0: Vec3 = [10, 0, 10]
    const S1: Vec3 = [30, 0, 10]
    const pickWith = (material: string) => {
      const map = spawnMap([S0, S1])
      map.boxes.push({ min: [26, 0, 20], max: [35, 5, 22], material })
      const w = spawnWorld(map, [[10, 0, 50], [30, 0, 35]])
      return chooseSpawn(w.state, w.state.player, map)
    }
    expect(pickWith('concrete')).toBe(1) // a wall hides S1 from the second enemy: S1 is seen by fewer
    expect(pickWith('glass')).toBe(0) // glass hides nothing: both spawns are seen by both, the tie goes to the farther spawn
  })
})

describe('spawn shield (BL-43, BL-44)', () => {
  /** The B spawn is moved 5 m north of the player; the B enemy dies at tick 0 and respawns at R = 180. Stops at tick `at - 1`. */
  const R = ticks(MATCH.respawn)
  const shieldWorld = (at: number) => {
    const map = arena()
    map.spawns[1]!.pos = [50, 0, 45]
    const s = sim(map)
    const foe = addEnemy(s, 5)
    kill(s, foe)
    s.tick(at - 1)
    s.state.player.adsT = 1
    return { s, foe }
  }
  const SHOT = { buttons: ['ads', 'fire'] as ('ads' | 'fire')[], pitch: pitchAt(5, 1.2) }

  it('an actor respawned at tick R is unharmed by a bullet and by a Petrel blast at R and at R + 180 and takes damage at R + 181', () => {
    for (const [k, harmed] of [[0, false], [180, false], [181, true]] as const) {
      const bullet = shieldWorld(R + k)
      bullet.s.tick(1, SHOT)
      expect(bullet.s.events.find((e) => e.type === 'spawn')?.tick).toBe(R)
      expect(bullet.s.state.tick).toBe(R + k)
      expect(bullet.foe.hp < 100).toBe(harmed)
      expect(bullet.s.events.some((e) => e.type === 'hit' && e.targetId === bullet.foe.id)).toBe(harmed)

      const missile = shieldWorld(R + k)
      missile.s.tick(1)
      const events: SimEvent[] = []
      blast(missile.s.state, missile.s.state.player, [50, 0.9, 45], { weapon: 'petrel', damage: GUNS.petrel!.damageNear, radius: GUNS.petrel!.rangeFar }, allActors(missile.s.state), missile.s.map, events)
      expect(missile.foe.hp < 100).toBe(harmed)
    }
  })
  it('a bullet passes through a protected actor and damages the enemy behind it', () => {
    const s = sim(arena())
    const near = addEnemy(s, 5, 2)
    const far = addEnemy(s, 10, 3)
    near.protectedUntil = 100
    s.state.player.adsT = 1
    s.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(8, 1.2) })
    expect(near.hp).toBe(100)
    expect(far.hp).toBeLessThan(100)
    expect(s.events.filter((e) => e.type === 'hit').map((e) => e.targetId)).toEqual([far.id])
  })
  it('protection does not end when the protected actor fires', () => {
    const s = sim(arena())
    const foe = addEnemy(s, 5)
    equip(foe, 'kestrel', 'p10')
    foe.protectedUntil = 100
    const frame = { ...emptyFrame(foe.id, foe.yaw), buttons: mask('fire') }
    for (let i = 0; i < 20; i++) {
      s.events.push(...step(s.state, { [s.state.player.id]: emptyFrame(s.state.player.id, 0), [foe.id]: frame }, s.map))
    }
    expect(s.events.some((e) => e.type === 'shot' && e.actorId === foe.id)).toBe(true)
    expect(foe.protectedUntil).toBe(100)
    s.state.player.adsT = 1
    s.tick(1, SHOT)
    expect(foe.hp).toBe(100)
  })
  it('an actor created at match start has protectedUntil 0 and takes damage', () => {
    const w = botWorld(saltworks, { seed: 1 })
    for (const a of allActors(w.state)) expect(a.protectedUntil).toBe(0)
    const s = sim(arena())
    const foe = addEnemy(s, 5)
    expect(foe.protectedUntil).toBe(0)
    s.state.player.adsT = 1
    s.tick(1, SHOT)
    expect(foe.hp).toBeLessThan(100)
  })
})

describe('bodyguard respawn (BL-91, BL-43, BL-44)', () => {
  it('after the player and the bodyguard die together both respawn after 3 s, the player at his spawn and the guard beside him, each shielded, with the picked guns', () => {
    const w = botWorld(saltworks, { seed: 3, bodyguard: { primary: 'hailstone', secondary: 'p10' } })
    const guard = w.state.bots[0]!
    expect(guard.guardOf).toBe(1)
    w.tick(30)
    const diedAt = w.state.tick
    kill(w, w.state.player) // both go down in one tick (the link rule itself is tested in damage.test.ts and below)
    kill(w, guard)
    w.tick(ticks(MATCH.respawn) - 1)
    expect(w.state.player.alive || guard.alive).toBe(false) // not before 3 s
    w.tick(1)
    expect(w.state.tick - diedAt).toBe(ticks(MATCH.respawn))
    expect([w.state.player.alive, guard.alive]).toEqual([true, true])
    const spawns = w.events.filter((e) => e.type === 'spawn' && e.tick === w.state.tick)
    expect(spawns.map((e) => e.actorId).sort()).toEqual([1, guard.id])
    const [p, g] = [w.state.player.pos, guard.pos]
    expect(p).not.toEqual(g)
    expect(saltworks.spawns.some((s) => s.team === 'A' && s.pos[0] === p[0] && s.pos[2] === p[2])).toBe(true)
    expect(Math.hypot(g[0] - p[0], g[2] - p[2])).toBeLessThanOrEqual(5) // the player is processed first, so he is alive: the guard comes back beside him
    for (const a of [w.state.player, guard]) expect(a.protectedUntil).toBe(w.state.tick + ticks(MATCH.spawnProtect) + 1)
    expect(guard.loadout).toEqual({ primary: 'hailstone', primary2: null, secondary: 'p10' })
    expect([guard.guardOf, guard.weapon, guard.mag]).toEqual([1, 'hailstone', GUNS.hailstone!.mag])
  })
  const flat = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[2] - b[2])
  const dead = (w: ReturnType<typeof botWorld>) => {
    const guard = addGuard(w, [10, 0, 10])
    kill(w, guard)
    return guard
  }
  it('the bodyguard respawns 3 to 5 m from the living player', () => {
    const map = arena()
    const w = botWorld(map, { bots: false })
    const guard = dead(w)
    respawn(w.state, guard, map, [])
    expect(flat(guard.pos, w.state.player.pos)).toBeGreaterThanOrEqual(3)
    expect(flat(guard.pos, w.state.player.pos)).toBeLessThanOrEqual(5)
    expect(guard.alive).toBe(true)
  })
  it('on the real map a waypoint 3 to 5 m from the player is found whatever way he faces', () => {
    const w = botWorld(saltworks, { bots: false })
    const guard = dead(w)
    for (let k = 0; k < 8; k++) {
      w.state.player.pos = [45.32, 0.19, 38.95]
      w.state.player.yaw = (k * Math.PI) / 4
      guard.alive = false
      respawn(w.state, guard, saltworks, [])
      const d = flat(guard.pos, w.state.player.pos)
      expect(d).toBeGreaterThanOrEqual(3)
      expect(d).toBeLessThanOrEqual(5)
      expect(saltworks.waypoints.some((wp) => wp.pos[0] === guard.pos[0] && wp.pos[2] === guard.pos[2])).toBe(true) // the ring search found a waypoint, not the raw spot
    }
  })
  it('a bodyguard respawn never lands outside the map bounds: a player at the south wall facing north gets a spot inside (BL-91, C8)', () => {
    const w = botWorld(saltworks, { bots: false })
    const guard = dead(w)
    w.state.player.pos = [30, 0, 58.5]
    w.state.player.yaw = 0 // facing north: the first candidate, 3 m behind and 2 m right, lies at z 61.5
    const events: SimEvent[] = []
    respawn(w.state, guard, saltworks, events)
    const { min, max } = saltworks.bounds
    const spawn = events.find((e) => e.type === 'spawn')!.pos!
    expect(spawn[0]).toBeGreaterThanOrEqual(min[0])
    expect(spawn[0]).toBeLessThanOrEqual(max[0])
    expect(spawn[2]).toBeGreaterThanOrEqual(min[2])
    expect(spawn[2]).toBeLessThanOrEqual(max[2])
    expect(guard.pos[2]).toBeLessThanOrEqual(max[2] - 0.3)
  })
  it('the bodyguard respawns at the team spawn when the player is dead', () => {
    const map = arena()
    const w = botWorld(map, { bots: false })
    const guard = dead(w)
    kill(w, w.state.player)
    respawn(w.state, guard, map, [])
    expect(guard.pos).toEqual([50, 0, 50])
  })
  it('the bodyguard respawns at the team spawn when an enemy can see the guard spot', () => {
    const map = arena()
    const w = botWorld(map, { bots: false })
    const guard = dead(w)
    addBot(w, 'B', [50, 0, 40], Math.PI, 101) // 10 m from the player, in the open
    respawn(w.state, guard, map, [])
    expect(guard.pos).toEqual([50, 0, 50])
  })
  it('a bodyguard respawn draws no random number', () => {
    const map = arena()
    const w = botWorld(map, { bots: false })
    const guard = dead(w)
    const before = JSON.stringify(w.state.rng)
    respawn(w.state, guard, map, [])
    expect(JSON.stringify(w.state.rng)).toBe(before)
  })
  // ring empty: the only waypoint is far from the player (50, 50, facing north: the raw guard spot is [52, 0, 53])
  const emptyRing = (boxes: { min: Vec3; max: Vec3 }[] = []): MapData => ({ ...arena(boxes), waypoints: [{ id: 0, pos: [20, 0, 20] }] })
  const wall = (x: number, z: number) => ({ min: [x - 0.5, 0, z - 0.5] as Vec3, max: [x + 0.5, 3, z + 0.5] as Vec3 })
  const respawnOn = (map: MapData): Vec3 => {
    const w = botWorld(map, { bots: false })
    const guard = dead(w)
    const before = JSON.stringify(w.state.rng)
    respawn(w.state, guard, map, [])
    expect(JSON.stringify(w.state.rng)).toBe(before)
    return guard.pos
  }
  it('with no waypoint in the ring the bodyguard respawns at the raw guard spot', () => {
    expect(respawnOn(emptyRing())).toEqual([52, 0, 53])
  })
  it('when the raw guard spot is inside a box the bodyguard respawns at the first walkable spot to the right, left, behind or in front', () => {
    const right = respawnOn(emptyRing([wall(52, 53)]))
    expect(right[0]).toBeCloseTo(50 + Math.hypot(3, 2))
    expect(right[2]).toBeCloseTo(50)
    const left = respawnOn(emptyRing([wall(52, 53), wall(50 + Math.hypot(3, 2), 50)]))
    expect(left[0]).toBeCloseTo(50 - Math.hypot(3, 2))
    const behind = respawnOn(emptyRing([wall(52, 53), wall(50 + Math.hypot(3, 2), 50), wall(50 - Math.hypot(3, 2), 50)]))
    expect(behind[0]).toBeCloseTo(50)
    expect(behind[2]).toBeCloseTo(50 + Math.hypot(3, 2))
    const front = respawnOn(emptyRing([wall(52, 53), wall(50 + Math.hypot(3, 2), 50), wall(50 - Math.hypot(3, 2), 50), wall(50, 50 + Math.hypot(3, 2))]))
    expect(front[2]).toBeCloseTo(50 - Math.hypot(3, 2))
  })
  it('a guard spot whose box overlaps a living actor is skipped, as chooseSpawn does (BL-44, BL-91)', () => {
    const map = emptyRing()
    const w = botWorld(map, { bots: false })
    const guard = dead(w)
    addBot(w, 'A', [52, 0, 53], 0, 102) // a friendly bot stands on the raw guard spot
    respawn(w.state, guard, map, [])
    expect(guard.pos[0]).toBeCloseTo(50 + Math.hypot(3, 2)) // the next spot: to the player's right
    expect(guard.pos[2]).toBeCloseTo(50)
  })
  it('when no guard spot is walkable the bodyguard respawns at the team spawn', () => {
    expect(respawnOn(emptyRing([{ min: [44, 0, 44], max: [56, 3, 56] }]))).toEqual([50, 0, 50])
  })
  it('a link death inside the step: the player dies to a bullet and the bodyguard falls the same tick, then both come back', () => {
    const w = botWorld(arena(), { bots: false })
    const guard = addGuard(w, [52, 0, 53], Math.PI) // on his guard spot, facing away from the enemy
    const foe = addBot(w, 'B', [50, 0, 40], Math.PI, 101)
    w.state.player.hp = 1
    // the enemy fires at the idle player until he drops (a few seconds at most)
    let n = 0
    while (w.state.player.alive && n++ < 600) w.tick(1)
    expect(w.state.player.alive).toBe(false)
    expect(foe.kills).toBe(1)
    const link = w.events.find((e) => e.weapon === 'link')
    expect(link).toMatchObject({ type: 'kill', tick: w.state.player.deathTick, targetId: guard.id })
    expect(link!.actorId).toBeUndefined()
    expect([guard.alive, guard.deathTick]).toEqual([false, w.state.player.deathTick])
  })
})

describe('respawn on floors (BL-91, BL-94)', () => {
  const T = 3.4
  const slab = (x0: number, z0: number, x1: number, z1: number) => ({ min: [x0, T - 0.2, z0] as Vec3, max: [x1, T, z1] as Vec3 })
  /** A dead bodyguard far away, a living player at (50, y, 50) facing north. */
  function guardWorld(map: MapData, playerY: number) {
    const w = botWorld(map, { bots: false })
    w.state.player.pos = [50, playerY, 50]
    const guard = addGuard(w, [10, 0, 10])
    guard.alive = false
    return { w, guard }
  }

  it('a respawn spot next to a stairwell opening is not chosen over the hole', () => {
    // a floor over x 30..70, z 30..70 with a hole x 51.5..54, z 52..56; the raw guard spot (52, 53) is over the hole
    const map = arena([slab(30, 30, 70, 52), slab(30, 56, 70, 70), slab(30, 52, 51.5, 56), slab(54, 52, 70, 56)])
    const { w, guard } = guardWorld(map, T)
    respawn(w.state, guard, map, [])
    expect(guard.pos[0]).toBeCloseTo(50 + Math.hypot(BOT.guardBack, BOT.guardSide), 6) // the spot at the player's right, the next one tried
    expect(guard.pos[1]).toBeCloseTo(T, 6)
    expect(guard.pos[2]).toBeCloseTo(50, 6)
  })
  it("the bodyguard's guard spot and respawn use the same vertical band: a waypoint 1.5 m above the player is not chosen", () => {
    const map = arena()
    map.waypoints = [{ id: 0, pos: [52, 1.5, 53] }, { id: 1, pos: [49, 0, 54.5] }] // 0 is on the raw guard spot but 1.5 m above him
    const { w, guard } = guardWorld(map, 0)
    expect(guardSpot(map, w.state.player, [3, 5])).toEqual([49, 0, 54.5])
    expect(guardSpot(map, w.state.player)).toEqual([49, 0, 54.5])
    respawn(w.state, guard, map, [])
    expect(guard.pos).toEqual([49, 0, 54.5])
  })
  it('with no waypoint on the guard spot level, the nearest waypoint by 3D distance is used', () => {
    const map = arena()
    map.waypoints = [{ id: 0, pos: [60, 3.4, 60] }, { id: 1, pos: [52, 3.4, 53] }]
    const { w } = guardWorld(map, 0)
    expect(guardSpot(map, w.state.player)).toEqual([52, 3.4, 53])
  })
  it('a 6 000 tick Longshore match (seed 1, TDM, regular; not a full match) has kills on both teams', () => {
    const w = botWorld(longshore, { seed: 1 })
    w.tick(6000)
    const team = (id: number) => allActors(w.state).find((a) => a.id === id)!.team
    const killers = new Set(w.events.filter((e) => e.type === 'kill' && e.actorId !== undefined).map((e) => team(e.actorId!)))
    expect([...killers].sort()).toEqual(['A', 'B'])
  }, 60000)
})
