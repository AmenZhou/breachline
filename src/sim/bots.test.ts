import { describe, expect, it } from 'vitest'
import type { MapData, Vec3 } from '../map/map'
import { longshore } from '../map/longshore'
import { saltworks } from '../map/saltworks'
import { addBot, addGuard, arena, botWorld, bury } from '../testing/helpers'
import { aimErrorRad, brain, canSee, createBotBrains, guardSpot, hearShot, nearestCover, newBrain, spawnBots, thinkAll } from './bots'
import { yawVectors } from './movement'
import { type Nav, astar, navOf, pathLength, snap } from './nav'
import { segmentClear } from './raycast'
import { floorOf } from './selectors'
import { type SimEvent, allActors, buttonMask, createActor, createState, emptyFrame, equip } from './state'
import { step } from './step'
import { BOT, DT, GUNS, HEALTH, guardReach, ticks } from './tuning'

const rad = (deg: number) => (deg * Math.PI) / 180
const fire = buttonMask('fire')
const ads = buttonMask('ads')
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const flat = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2])

/** A world with the player (team A, id 1) at (50, 0, 50) and one enemy bot (id 100) at the given spot. */
function duel(opts: { botAt?: Vec3; botYaw?: number; map?: MapData; difficulty?: 'recruit' | 'regular' | 'veteran'; seed?: number } = {}) {
  const w = botWorld(opts.map ?? arena(), { bots: false, difficulty: opts.difficulty, seed: opts.seed })
  const bot = addBot(w, 'B', opts.botAt ?? [50, 0, 40], opts.botYaw ?? Math.PI)
  return { w, bot, brain: w.brains.bots[100]! }
}

// A map where cover C1 is 4.2 m away across a wall but 48 m by path, and cover C2 is 15 m away on an open path.
function coverMap(): MapData {
  const m = arena([{ min: [52, 0, 30], max: [53, 5, 70] }])
  m.waypoints = [
    { id: 0, pos: [49, 0, 50] },
    { id: 1, pos: [35, 0, 50] },
    { id: 2, pos: [54.2, 0, 50] },
    { id: 3, pos: [50, 0, 28] },
    { id: 4, pos: [54.2, 0, 28] },
  ]
  m.edges = [[0, 3], [3, 4], [4, 2], [0, 1]]
  m.coverPoints = [{ pos: [54.2, 0, 50] }, { pos: [35, 0, 50] }]
  return m
}

describe('eleven bots (BL-31)', () => {
  it('a started match has 11 bots, 5 on the player team and 6 on the enemy team', () => {
    const w = botWorld(saltworks)
    expect(w.state.bots).toHaveLength(11)
    expect(w.state.bots.filter((b) => b.team === 'A')).toHaveLength(5)
    expect(w.state.bots.filter((b) => b.team === 'B')).toHaveLength(6)
  })
  it('bot names and loadouts follow C9', () => {
    const w = botWorld(saltworks, { seed: 4 })
    const names = w.state.bots.map((b) => w.brains.bots[b.id]!.name)
    expect(names).toEqual(['Meridian-2', 'Meridian-3', 'Meridian-4', 'Meridian-5', 'Meridian-6', 'Ashfall-1', 'Ashfall-2', 'Ashfall-3', 'Ashfall-4', 'Ashfall-5', 'Ashfall-6'])
    for (const b of w.state.bots) {
      expect(b.loadout?.secondary).toBe('p10')
      expect(b.loadout?.primary2).toBeNull() // two guns, no slot 2 (BL-90)
      expect(b.slot).toBe(0)
      expect(b.attachment).toBeNull()
      expect(b.grenades).toBe(0)
      expect(b.rewards).toEqual([])
      expect(b.mag).toBe(GUNS[b.weapon!]!.mag)
    }
  })
  it("each bot's primary is one of the implemented hitscan guns", () => {
    for (let seed = 1; seed <= 5; seed++) {
      for (const b of botWorld(saltworks, { seed }).state.bots) {
        expect(BOT.primaries).toContain(b.loadout!.primary)
        expect(GUNS[b.loadout!.primary]!.missile).toBeUndefined()
      }
    }
  })
  it('across seeds the bots use harrier, gannet and wren and never petrel', () => {
    const used = new Set<string>()
    for (let seed = 1; seed <= 40; seed++) for (const b of botWorld(saltworks, { seed }).state.bots) used.add(b.loadout!.primary)
    for (const gun of ['harrier', 'gannet', 'wren']) expect(used, gun).toContain(gun)
    expect(used).not.toContain('petrel')
    expect(BOT.primaries).not.toContain('petrel')
  })
  it('no bot picks the Hailstone as its primary, over 200 seeds (BL-89)', () => {
    const used = new Set<string>()
    for (let seed = 1; seed <= 200; seed++) for (const b of botWorld(saltworks, { seed }).state.bots) used.add(b.loadout!.primary)
    expect(used).not.toContain('hailstone')
    expect(BOT.primaries).not.toContain('hailstone')
  })
  it('ids are unique numbers and the bots stand on distinct own-team spawns', () => {
    const w = botWorld(saltworks)
    const ids = allActors(w.state).map((a) => a.id)
    expect(new Set(ids).size).toBe(12)
    for (const team of ['A', 'B'] as const) {
      const spots = allActors(w.state).filter((a) => a.team === team).map((a) => a.pos.join())
      expect(new Set(spots).size).toBe(spots.length)
    }
  })
  it('11 bots run 60 s of sim steps with no exception, staying inside the map and finite', { timeout: 30_000 }, () => {
    const w = botWorld(saltworks, { seed: 3 })
    w.tick(60 * 60)
    for (const a of allActors(w.state)) {
      expect(a.pos.every(Number.isFinite)).toBe(true)
      expect(a.pos[0]).toBeGreaterThanOrEqual(0)
      expect(a.pos[0]).toBeLessThanOrEqual(80)
      expect(a.pos[2]).toBeGreaterThanOrEqual(0)
      expect(a.pos[2]).toBeLessThanOrEqual(60)
    }
    expect(w.events.some((e) => e.type === 'shot')).toBe(true)
  })
  it('bots roam: after 20 s most bots have moved far from their spawn', () => {
    const w = botWorld(saltworks, { seed: 2 })
    const start = w.state.bots.map((b) => [...b.pos] as Vec3)
    w.tick(20 * 60)
    const moved = w.state.bots.filter((b, i) => flat(b.pos, start[i]!) > 5)
    expect(moved.length).toBeGreaterThanOrEqual(8)
  })
})

describe('bot state machine (BL-32)', () => {
  it('ROAM → ENGAGE on sight', () => {
    const d = duel()
    expect(d.brain.state).toBe('ROAM')
    d.w.tick(1)
    expect(d.brain.state).toBe('ENGAGE')
    expect(d.brain.target).toBe(1)
  })
  it('ENGAGE → SEEK after the lose-sight grace; SEEK → ROAM after 5.0 s', () => {
    const d = duel()
    d.w.tick(1)
    expect(d.brain.state).toBe('ENGAGE')
    d.w.state.player.pos = [50, 0, 10] // behind the bot: out of sight, alive
    d.w.tick(BOT.loseSightTicks + 1)
    expect(d.brain.state).toBe('SEEK')
    let n = 1
    while (d.brain.state === 'SEEK' && n < 1000) {
      d.w.tick(1)
      n++
    }
    expect(d.brain.state).toBe('ROAM')
    expect(Math.abs(n - ticks(BOT.seekTime))).toBeLessThanOrEqual(2)
  })
  it('ENGAGE holds at tick 179 after sight is lost and goes to SEEK at tick 180; during the grace it keeps its target, aims at lastKnown, does not fire and draws no random number (BL-32)', () => {
    const d = duel()
    d.w.map.coverPoints = [{ pos: [50, 0, 36] }] // cover in range, so ENGAGE walks and never strafes (a strafe draws)
    d.w.tick(1)
    expect(d.brain.state).toBe('ENGAGE')
    d.w.state.player.pos = [50, 0, 10] // behind the bot: out of sight, alive
    const rng = d.w.brains.rng
    const lastKnown = d.brain.lastKnown
    d.brain.fireUntil = 1e9 // a burst under way must stop
    d.w.tick(BOT.loseSightTicks - 1) // sightless brain steps L .. L + 178
    d.w.tick(1) // step L + 179
    expect(d.brain.state).toBe('ENGAGE')
    expect(d.brain.target).toBe(1)
    expect(d.brain.lastKnown).toEqual(lastKnown)
    expect(d.w.brains.rng).toBe(rng)
    expect(d.w.recorded.slice(-BOT.loseSightTicks).every((f) => (f[100]!.buttons & fire) === 0)).toBe(true)
    d.w.tick(1) // step L + 180
    expect(d.brain.state).toBe('SEEK')
  })
  it('sight regained during the grace continues ENGAGE with the same target and engageStart (BL-32)', () => {
    const d = duel()
    d.w.tick(1)
    const start = d.brain.engageStart
    d.w.state.player.pos = [50, 0, 10]
    d.w.tick(100)
    expect(d.brain.state).toBe('ENGAGE')
    d.w.state.player.pos = [50, 0, 50]
    d.w.tick(1)
    expect(d.brain.state).toBe('ENGAGE')
    expect(d.brain.lostAt).toBe(-1)
    expect(d.brain.target).toBe(1)
    expect(d.brain.engageStart).toBe(start)
    d.w.state.player.pos = [50, 0, 10]
    d.w.tick(BOT.loseSightTicks - 1) // the grace starts again from zero
    expect(d.brain.state).toBe('ENGAGE')
  })
  it("the target's death ends the grace at once (BL-32)", () => {
    const d = duel()
    d.w.tick(1)
    d.w.state.player.pos = [50, 0, 10]
    d.w.tick(10)
    expect(d.brain.state).toBe('ENGAGE')
    bury(d.w.state.player)
    d.w.tick(1)
    expect(d.brain.state).toBe('SEEK')
  })
  it('two enemy bots on a grazing sight line each reach their cover point instead of cycling ENGAGE and SEEK (BL-32)', () => {
    // the robot's Longshore s22 positions: they see each other at 64 m along a line that grazes a wall corner by 1.7 cm
    const w = botWorld(longshore, { bots: false })
    bury(w.state.player)
    const p3: Vec3 = [9.82, 0, 17.41]
    const p12: Vec3 = [72.24, 0, 3.0]
    const yawTo = (from: Vec3, to: Vec3) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]))
    const a = addBot(w, 'A', p3, yawTo(p3, p12), 3)
    const b = addBot(w, 'B', p12, yawTo(p12, p3), 12)
    let [closestA, closestB] = [Infinity, Infinity] // they hold the cover for the grace, then go on to SEEK: the closest approach counts
    for (let i = 0; i < 300; i++) {
      w.tick(1)
      closestA = Math.min(closestA, flat(a.pos, [10.6, 0, 21]))
      closestB = Math.min(closestB, flat(b.pos, [76.6, 0, 7]))
    }
    expect(closestA).toBeLessThan(1)
    expect(closestB).toBeLessThan(1)
  })
  it('SEEK → ENGAGE when the enemy is seen again', () => {
    const d = duel()
    d.w.tick(1)
    d.w.state.player.pos = [50, 0, 10]
    d.w.tick(BOT.loseSightTicks + 1)
    expect(d.brain.state).toBe('SEEK')
    d.w.state.player.pos = [50, 0, 60]
    d.w.tick(2)
    expect(d.brain.state).toBe('ENGAGE')
  })
  it('HP 34 → RETREAT, HP 35 does not', () => {
    const lo = duel({ botAt: [50, 0, 20] })
    lo.bot.hp = 34
    bury(lo.w.state.player)
    lo.w.tick(1)
    expect(lo.brain.state).toBe('RETREAT')
    const hi = duel({ botAt: [50, 0, 20] })
    hi.bot.hp = 35
    bury(hi.w.state.player)
    hi.w.tick(1)
    expect(hi.brain.state).toBe('ROAM')
  })
  it('HP 34 in ROAM, SEEK or ENGAGE also goes to RETREAT', () => {
    for (const from of ['ROAM', 'SEEK', 'ENGAGE'] as const) {
      const d = duel()
      d.brain.state = from
      if (from === 'ENGAGE') d.brain.target = 1
      d.bot.hp = 34
      d.w.tick(1)
      expect(d.brain.state, from).toBe('RETREAT')
    }
  })
  it('ENGAGE picks the nearest visible enemy', () => {
    const d = duel({ botAt: [50, 0, 50 + 0] })
    d.w.state.player.pos = [50, 0, 30] // 20 m ahead
    addBot(d.w, 'A', [50, 0, 38], 0, 101) // 12 m ahead: nearer
    d.bot.pos = [50, 0, 50]
    d.bot.yaw = 0
    d.w.tick(1)
    expect(d.brain.target).toBe(101)
  })
  it('ENGAGE moves to a cover point within 8 m and crouches in it', () => {
    const m = arena()
    m.coverPoints = [{ pos: [50, 0, 44] }]
    const d = duel({ map: m, botAt: [50, 0, 50], botYaw: 0 })
    d.w.state.player.pos = [50, 0, 20]
    d.w.state.player.hp = 1e9
    d.w.tick(120)
    expect(d.brain.state).toBe('ENGAGE')
    expect(flat(d.bot.pos, [50, 0, 44])).toBeLessThanOrEqual(BOT.coverRadius)
    expect(d.bot.stance).toBe('crouch')
  })
  it('ENGAGE strafes when no cover point is near: the sideways position changes over time', () => {
    const d = duel({ botAt: [50, 0, 50], botYaw: 0 })
    d.w.state.player.pos = [50, 0, 20]
    d.w.state.player.hp = 1e9
    const xs = new Set<number>()
    for (let i = 0; i < 6; i++) {
      d.w.tick(30)
      xs.add(Math.round(d.bot.pos[0]))
    }
    expect(xs.size).toBeGreaterThan(2)
  })
  it('BotBrains survives a JSON round trip and is not part of the sim world state', () => {
    const w = botWorld(saltworks, { seed: 6 })
    w.tick(600)
    expect(JSON.parse(JSON.stringify(w.brains))).toEqual(w.brains)
    expect(Object.values(w.brains.bots).every((b) => Number.isInteger(b.lostAt))).toBe(true) // BL-32 grace field, -1 or a tick
    expect('brains' in w.state).toBe(false)
    expect('state' in w.state.bots[0]!).toBe(false)
    expect(typeof w.brains.rng).toBe('number')
  })
  it('cover points and actors snap to the nearest waypoint with clear line of sight', () => {
    const m = coverMap()
    expect(snap(m, [51.95, 0, 50])).toBe(0) // waypoint 2 is nearer (2.25 m) but behind the wall
    expect(snap(m, [54.2, 0, 50])).toBe(2)
    expect(snap(m, [35.5, 0, 50])).toBe(1)
  })
})

describe('Control rules (BL-32, C9)', () => {
  function control(owners: Record<'A' | 'B' | 'C', 'A' | 'B' | null>) {
    const m = arena()
    m.waypoints = [
      { id: 0, pos: [50, 0, 50] },
      { id: 1, pos: [20, 0, 50] },
      { id: 2, pos: [50, 0, 15] },
      { id: 3, pos: [50, 0, 90] },
    ]
    m.edges = [[0, 1], [0, 2], [0, 3]]
    m.capturePoints = [
      { id: 'A', pos: [20, 0, 50], radius: 4 },
      { id: 'B', pos: [50, 0, 15], radius: 4 },
      { id: 'C', pos: [50, 0, 90], radius: 4 },
    ]
    const d = duel({ map: m, botAt: [50, 0, 50], botYaw: 0 })
    d.w.state.mode = 'control'
    bury(d.w.state.player)
    d.w.state.points = (['A', 'B', 'C'] as const).map((id) => ({ id, owner: owners[id], capturingTeam: null, progress: 0, contested: false }))
    return d
  }
  it('ROAM in Control targets the nearest point the team does not own', () => {
    const d = control({ A: 'B', B: 'A', C: null })
    d.w.tick(1)
    expect(d.brain.goalPoint).toBe('B') // A is owned; B (35 m) is nearer than C (40 m)
  })
  it('with all three points owned, ROAM goes to the nearest owned point and holds within its radius', () => {
    const d = control({ A: 'B', B: 'B', C: 'B' })
    d.w.tick(1)
    expect(d.brain.goalPoint).toBe('A')
    d.w.tick(600)
    expect(flat(d.bot.pos, [20, 0, 50])).toBeLessThanOrEqual(4)
    d.w.tick(120)
    expect(flat(d.bot.pos, [20, 0, 50])).toBeLessThanOrEqual(4)
    expect(d.brain.goalPoint).toBe('A')
  })
  it('a capturing bot stays inside the radius until captured or until it engages', () => {
    const d = control({ A: 'B', B: 'A', C: null })
    d.w.tick(600)
    expect(d.brain.goalPoint).toBe('B')
    expect(flat(d.bot.pos, [50, 0, 15])).toBeLessThanOrEqual(4)
    d.w.tick(120)
    expect(flat(d.bot.pos, [50, 0, 15])).toBeLessThanOrEqual(4)
    d.w.state.points.find((p) => p.id === 'B')!.owner = 'B' // captured: the bot moves on to the next point
    d.w.tick(1)
    expect(d.brain.goalPoint).toBe('C')
  })
})

describe('navigation (BL-33)', () => {
  const nav: Nav = {
    pos: [[0, 0, 0], [10, 0, 0], [20, 0, 0], [0, 0, 30], [20, 0, 30], [99, 0, 99]],
    adj: [[1, 3], [0, 2], [1, 4], [0, 4], [3, 2], []],
  }
  it('A* returns the shortest path on a known graph', () => {
    expect(astar(nav, 0, 2)).toEqual([0, 1, 2])
    expect(astar(nav, 3, 1)).toEqual([3, 0, 1]) // 40 m; the way round through 4 and 2 is 60 m
    expect(astar(nav, 2, 2)).toEqual([2])
  })
  it('A* returns no path when the goal is unreachable, and the bot stays put', () => {
    expect(astar(nav, 0, 5)).toBeNull()
    const m = arena()
    m.waypoints = [{ id: 0, pos: [50, 0, 50] }, { id: 1, pos: [20, 0, 20] }]
    m.edges = []
    const d = duel({ map: m, botAt: [50, 0, 50], botYaw: 0 })
    bury(d.w.state.player)
    d.w.tick(120)
    expect(d.bot.pos).toEqual([50, 0, 50])
  })
  it('a bot follows the waypoint graph around a wall to its goal', () => {
    const m = coverMap()
    const d = duel({ map: m, botAt: [50, 0, 50], botYaw: 0 })
    bury(d.w.state.player)
    d.brain.state = 'RETREAT'
    d.bot.hp = 10
    d.bot.lastDamageTick = 1e9 // no regeneration during the test
    d.brain.cover = [54.2, 0, 50]
    d.w.tick(60 * 15)
    expect(flat(d.bot.pos, [54.2, 0, 50])).toBeLessThanOrEqual(BOT.coverRadius)
  })
})

describe('unstick sidestep (BL-33, C9)', () => {
  // A 40 x 12 x 40 m map, a corridor 6 m wide (x -3 to 3) with a waypoint every 5 m on x = 0, z -15 to 15, each joined to the next.
  function corridor(): MapData {
    const m = arena([{ min: [-3.5, 0, -20], max: [-3, 12, 20] }, { min: [3, 0, -20], max: [3.5, 12, 20] }])
    m.bounds = { min: [-20, 0, -20], max: [20, 12, 20] }
    m.spawns = [{ team: 'A', pos: [0, 0, 18], yaw: 0 }, { team: 'B', pos: [0, 0, -18], yaw: Math.PI }]
    m.waypoints = [-15, -10, -5, 0, 5, 10, 15].map((z, id) => ({ id, pos: [0, 0, z] }))
    m.edges = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]
    return m
  }
  function corridorWorld() {
    const w = botWorld(corridor(), { bots: false })
    bury(w.state.player)
    return w
  }

  it('two bots walking head on along one waypoint line pass each other within 5 s', () => {
    const w = corridorWorld()
    const a = addBot(w, 'A', [0, 0, -5], 0, 100)
    const b = addBot(w, 'A', [0, 0, 5], Math.PI, 101)
    w.brains.bots[100]!.roam = [0, 0, 15]
    w.brains.bots[101]!.roam = [0, 0, -15]
    let passed = false
    for (let i = 0; i < 300 && !passed; i++) {
      w.tick()
      passed = a.pos[2] > 5 && b.pos[2] < -5
    }
    expect(passed).toBe(true)
  })

  it('a bot behind a standing bot reaches its waypoint', () => {
    const w = corridorWorld()
    const walker = addBot(w, 'A', [0, 0, -5], 0, 100)
    const stander = addBot(w, 'A', [0, 0, 0], 0, 101)
    w.brains.bots[100]!.roam = [0, 0, 15]
    for (let i = 0; i < 600 && flat(walker.pos, [0, 0, 15]) > BOT.arriveDist; i++) {
      // only the walker thinks; the standing bot gets the empty frame (its dir stays null)
      const pid = w.state.player.id
      const frames = { [pid]: { ...emptyFrame(pid, 0), seq: i }, [101]: emptyFrame(101, 0), [100]: brain(w.state, w.brains, 100, w.map) }
      step(w.state, frames, w.map)
    }
    expect(flat(walker.pos, [0, 0, 15])).toBeLessThanOrEqual(BOT.arriveDist)
    expect(stander.pos).toEqual([0, 0, 0])
  })

  it('a bot that cannot move for 21 ticks turns its walk direction a quarter turn to the right for 30 ticks (a walk direction equal to the forward direction (0, -1) becomes (1, 0)) and draws nothing from the bot RNG', () => {
    const w = botWorld(arena(), { bots: false })
    bury(w.state.player)
    const bot = addBot(w, 'A', [50, 0, 50], 0, 100) // yaw 0 faces -z, so the goal straight ahead makes dir (0, -1)
    w.brains.bots[100]!.roam = [50, 0, -1000]
    const rng = w.brains.rng
    // the world direction a frame asks for
    const worldDir = (f: { moveX: number; moveZ: number; yaw: number }): [number, number] => {
      const { forward, right } = yawVectors(f.yaw)
      return [f.moveX * right[0] + f.moveZ * forward[0], f.moveX * right[1] + f.moveZ * forward[1]]
    }
    let last: [number, number] = [0, 0]
    for (let call = 1; call <= 21; call++) {
      last = worldDir(brain(w.state, w.brains, 100, w.map))
      w.state.tick++
    }
    expect(last[0]).toBeCloseTo(0, 5)
    expect(last[1]).toBeCloseTo(-1, 5) // calls 1 to 21: straight on, still 20 at most
    // call 22: still is 21 > BOT.stuckTicks; from here the bot moves a little each call so it is not stuck again
    for (let call = 22; call <= 51; call++) {
      last = worldDir(brain(w.state, w.brains, 100, w.map))
      expect(last[0]).toBeCloseTo(1, 5)
      expect(last[1]).toBeCloseTo(0, 5)
      w.state.tick++
      bot.pos[2] -= 0.05
    }
    expect(w.brains.bots[100]!.sidestepUntil).toBe(21 + BOT.sidestepTicks) // the 22nd call ran at tick 21
    last = worldDir(brain(w.state, w.brains, 100, w.map)) // call 52: the 30 ticks are over
    expect(last[0]).toBeCloseTo(0, 5)
    expect(last[1]).toBeCloseTo(-1, 5)
    expect(w.brains.rng).toBe(rng)
  })

  it('the right turn is (dx, dz) to (-dz, dx): at yaw 90 degrees (-1, 0) becomes (0, -1)', () => {
    const w = botWorld(arena(), { bots: false })
    bury(w.state.player)
    const bot = addBot(w, 'A', [50, 0, 50], Math.PI / 2, 100) // yaw 90 degrees faces -x
    const br = w.brains.bots[100]!
    br.sidestepUntil = 1000
    br.roam = [-1000, 0, 50] // dir (-1, 0)
    let f = brain(w.state, w.brains, 100, w.map)
    const { forward, right } = yawVectors(f.yaw)
    // the world direction asked for is (0, -1): the right of the facing direction at yaw 90 degrees
    expect(f.moveX * right[0] + f.moveZ * forward[0]).toBeCloseTo(0, 1)
    expect(f.moveX * right[1] + f.moveZ * forward[1]).toBeLessThan(-0.9)
    br.roam = [50, 0, 50] // arrived: dir null, sidestep still running
    bot.pos = [50, 0, 50]
    f = brain(w.state, w.brains, 100, w.map)
    expect([f.moveX, f.moveZ]).toEqual([0, 0])
  })

  it('the sidestep leaves a null walk direction alone and rotates the ENGAGE strafe vector', () => {
    // in cover (a cover point under the bot) dir is null: the sidestep does nothing
    const m = arena()
    m.coverPoints = [{ pos: [50, 0, 40] }]
    const c = duel({ botAt: [50, 0, 40], botYaw: Math.PI, map: m })
    c.brain.sidestepUntil = 1e9
    const g = brain(c.w.state, c.w.brains, 100, c.w.map)
    expect(c.brain.state).toBe('ENGAGE')
    expect([g.moveX, g.moveZ]).toEqual([0, 0])
    // no cover: the held strafe vector is turned, and the bot still looks at its target
    const d = duel({ botAt: [50, 0, 40], botYaw: Math.PI }) // enemy 10 m north of the player, facing it; no cover on the arena
    d.brain.strafe = 1
    d.brain.strafeUntil = 1e9 // the strafe is held
    d.brain.sidestepUntil = 1e9
    d.w.state.player.hp = 1e9
    const f = brain(d.w.state, d.w.brains, 100, d.w.map)
    expect(d.brain.state).toBe('ENGAGE')
    // facing +z the bot's right is (-1, 0); strafe +1 gives dir (-1, 0), turned to (0, -1): away from the target at z = 50
    const { forward, right } = yawVectors(f.yaw)
    const dz = f.moveX * right[1] + f.moveZ * forward[1]
    expect(dz).toBeLessThan(-0.9)
  })

  it('BotBrains with sidestepUntil survives a JSON round trip', () => {
    const w = botWorld(saltworks, { seed: 3 })
    w.tick(60)
    w.brains.bots[w.state.bots[0]!.id]!.sidestepUntil = 123
    expect(JSON.parse(JSON.stringify(w.brains))).toEqual(w.brains)
    expect(newBrain('x', [0, 0, 0]).sidestepUntil).toBe(0)
  })
})

describe('sight (BL-34)', () => {
  const at = (deg: number): { bot: ReturnType<typeof createActor>; enemy: ReturnType<typeof createActor> } => {
    const bot = createActor(2, 'B', [50, 0, 50], 0)
    const t = rad(deg)
    return { bot, enemy: createActor(3, 'A', [50 - 20 * Math.sin(t), 0, 50 - 20 * Math.cos(t)], 0) }
  }
  it('enemy at 54° from the facing direction is seen; at 56° is not', () => {
    const m = arena()
    expect(canSee(at(54).bot, at(54).enemy, m)).toBe(true)
    expect(canSee(at(-54).bot, at(-54).enemy, m)).toBe(true)
    expect(canSee(at(56).bot, at(56).enemy, m)).toBe(false)
    expect(canSee(at(180).bot, at(180).enemy, m)).toBe(false)
  })
  it('the view cone ignores pitch', () => {
    const { bot, enemy } = at(10)
    bot.pitch = 1.4
    expect(canSee(bot, enemy, arena())).toBe(true)
  })
  it('enemy behind a wall is not seen', () => {
    const { bot, enemy } = at(0)
    expect(canSee(bot, enemy, arena())).toBe(true)
    expect(canSee(bot, enemy, arena([{ min: [40, 0, 44], max: [60, 5, 45] }]))).toBe(false)
  })
})

describe('hearing (BL-35)', () => {
  const shotAt = (distance: number, over: Partial<SimEvent> = {}): SimEvent => ({ type: 'shot', tick: 1, actorId: 1, pos: [50, 1.65, 50 - distance], weapon: 'kestrel', suppressed: false, ...over })
  function ears() {
    const w = botWorld(arena(), { bots: false })
    const bot = addBot(w, 'B', [50, 0, 50], 0, 100)
    addBot(w, 'B', [50, 0, 80], 0, 101) // a teammate
    w.state.player.pos = [10, 0, 10]
    return { w, bot }
  }
  it('a shot at 39 m is heard; at 41 m is not', () => {
    const { w, bot } = ears()
    expect(hearShot(w.state, bot, [shotAt(39)])).not.toBeNull()
    expect(hearShot(w.state, bot, [shotAt(41)])).toBeNull()
  })
  it("a suppressed shot at 5 m is not heard; a teammate's shot at 5 m is not heard", () => {
    const { w, bot } = ears()
    expect(hearShot(w.state, bot, [shotAt(5, { suppressed: true })])).toBeNull()
    expect(hearShot(w.state, bot, [shotAt(5, { actorId: 101 })])).toBeNull()
    expect(hearShot(w.state, bot, [shotAt(5)])).not.toBeNull()
  })
  it("a drone's shot is heard through its owner's team", () => {
    const { w, bot } = ears()
    expect(hearShot(w.state, bot, [shotAt(5, { actorId: 900, ownerId: 1, weapon: 'wasp' })])).not.toBeNull()
  })
  it('on hearing a shot a bot in ROAM goes to SEEK at the shot position', () => {
    const { w, bot } = ears()
    const b = w.brains.bots[100]!
    bury(w.state.player)
    brain(w.state, w.brains, bot.id, w.map, [shotAt(30)])
    expect(b.state).toBe('SEEK')
    expect(b.lastKnown).toEqual([50, 1.65, 20])
  })
})

describe('aim model (BL-36, BL-37)', () => {
  it('aim error at 3 s of tracking < aim error at 0 s; it shrinks to 30% over 1.5 s', () => {
    for (const d of ['recruit', 'regular', 'veteran'] as const) {
      expect(aimErrorRad(d, ticks(3))).toBeLessThan(aimErrorRad(d, 0))
      expect(aimErrorRad(d, ticks(1.5))).toBeCloseTo(aimErrorRad(d, 0) * BOT.aimShrinkTo, 9)
      expect(aimErrorRad(d, ticks(3))).toBeCloseTo(aimErrorRad(d, 0) * BOT.aimShrinkTo, 9)
    }
  })
  it('starting aim errors are 6/3.5/1.5°', () => {
    expect(aimErrorRad('recruit', 0)).toBeCloseTo(rad(6), 9)
    expect(aimErrorRad('regular', 0)).toBeCloseTo(rad(3.5), 9)
    expect(aimErrorRad('veteran', 0)).toBeCloseTo(rad(1.5), 9)
  })
  it('Recruit/Regular/Veteran reaction times are 600/350/200 ms: first shot that many ticks after first sight', () => {
    for (const d of ['recruit', 'regular', 'veteran'] as const) {
      const run = duel({ difficulty: d })
      run.w.state.player.hp = 1e9
      run.w.tick(90)
      const first = run.w.recorded.findIndex((f) => (f[100]!.buttons & fire) !== 0)
      expect(Math.abs(first - ticks(BOT.difficulty[d].reaction)), d).toBeLessThanOrEqual(1)
    }
  })
  it('the first shot after sighting is never at 0° error', () => {
    for (const d of ['recruit', 'regular', 'veteran'] as const) {
      const run = duel({ difficulty: d })
      run.w.state.player.hp = 1e9
      let off = -1
      for (let i = 0; i < 90 && off < 0; i++) {
        run.w.tick(1)
        if (run.w.events.some((e) => e.type === 'shot')) {
          const eye: Vec3 = [run.bot.pos[0], 1.65, run.bot.pos[2]]
          const aimYaw = Math.atan2(-(50 - eye[0]), -(50 - eye[2]))
          const aimPitch = Math.atan2(0.9 - eye[1], flat(eye, [50, 0, 50]))
          off = Math.hypot(wrap(run.bot.yaw - aimYaw), run.bot.pitch - aimPitch)
        }
      }
      expect(off, d).toBeGreaterThan(rad(0.1))
    }
  })
  it('bot yaw change per tick is below the difficulty turn-rate limit', () => {
    for (const d of ['recruit', 'regular', 'veteran'] as const) {
      const w = botWorld(saltworks, { seed: 5, difficulty: d })
      const limit = rad(BOT.difficulty[d].turnRateDeg) * DT + 1e-9
      const prev = new Map(w.state.bots.map((b) => [b.id, { yaw: b.yaw, alive: true }]))
      let worst = 0
      for (let t = 0; t < 900; t++) {
        w.tick(1)
        for (const b of w.state.bots) {
          const p = prev.get(b.id)!
          if (b.alive && p.alive) worst = Math.max(worst, Math.abs(wrap(b.yaw - p.yaw)))
          p.yaw = b.yaw
          p.alive = b.alive
        }
      }
      expect(worst, d).toBeLessThanOrEqual(limit)
    }
  })
  it('tracking speed Recruit < Regular < Veteran: turn after 10 ticks toward a target 50° off', () => {
    const turned = (['recruit', 'regular', 'veteran'] as const).map((d) => {
      const run = duel({ difficulty: d, botAt: [50, 0, 50], botYaw: 0 })
      run.w.state.player.pos = [50 - 20 * Math.sin(rad(50)), 0, 50 - 20 * Math.cos(rad(50))]
      run.w.state.player.hp = 1e9
      run.w.tick(10)
      return Math.abs(run.bot.yaw)
    })
    expect(turned[0]).toBeLessThan(turned[1]!)
    expect(turned[1]).toBeLessThan(turned[2]!)
    expect(turned[0]).toBeLessThanOrEqual(rad(BOT.difficulty.recruit.turnRateDeg) * 10 * DT + 1e-9)
  })
})

describe('retreat (BL-38)', () => {
  it('RETREAT targets the nearest cover point by path length', () => {
    const m = coverMap()
    // straight-line nearest is C1 (3.2 m) behind the wall; by path C2 (15 m) is nearer
    expect(nearestCover(m, [50, 0, 50])).toEqual([35, 0, 50])
  })
  it('RETREAT → ROAM when HP is full', () => {
    const d = duel({ map: coverMap(), botAt: [50, 0, 50], botYaw: 0 })
    bury(d.w.state.player)
    d.bot.hp = 20
    d.w.tick(1)
    expect(d.brain.state).toBe('RETREAT')
    expect(d.brain.cover).toEqual([35, 0, 50])
    d.bot.hp = HEALTH.max - 1
    d.w.tick(1)
    expect(d.brain.state).toBe('RETREAT')
    d.bot.hp = HEALTH.max
    d.w.tick(1)
    expect(d.brain.state).toBe('ROAM')
  })
  it('a bot standing on a cover point keeps it when he drops to RETREAT: he is not a teammate holding it (BL-38, C9)', () => {
    const d = duel({ map: coverMap(), botAt: [35, 0, 50], botYaw: 0 })
    bury(d.w.state.player)
    d.bot.hp = 20
    d.w.tick(1)
    expect(d.brain.state).toBe('RETREAT')
    expect(d.brain.cover).toEqual([35, 0, 50])
  })
  it('a retreating bot walks to its cover point and crouches there', () => {
    const d = duel({ map: coverMap(), botAt: [50, 0, 50], botYaw: 0 })
    bury(d.w.state.player)
    d.bot.hp = 20
    d.bot.lastDamageTick = 1e9 // no regeneration during the test
    d.w.tick(60 * 8)
    expect(flat(d.bot.pos, [35, 0, 50])).toBeLessThanOrEqual(BOT.coverRadius)
    expect(d.bot.stance).toBe('crouch')
  })
})

describe('held cover is skipped (BL-38, C9)', () => {
  /** An ENGAGE bot (B, id 100) at (50,0,50) facing the player at 30 m; cover 4 m ahead (z 46) and 6 m to the side (x 56). */
  function held() {
    const m = arena()
    m.coverPoints = [{ pos: [50, 0, 46] }, { pos: [56, 0, 50] }]
    const d = duel({ map: m, botAt: [50, 0, 50], botYaw: 0 })
    d.w.state.player.pos = [50, 0, 20]
    d.w.state.player.hp = 1e9
    return { ...d, map: m }
  }
  it('a second bot picks the next nearest cover point when a teammate holds the nearest', () => {
    const d = held()
    addBot(d.w, 'B', [50, 0, 46], 0, 101) // a teammate in the nearest point
    d.w.tick(120)
    expect(flat(d.bot.pos, [56, 0, 50])).toBeLessThanOrEqual(BOT.coverRadius)
    // RETREAT: the nearest cover by path, minus the held point
    const m = coverMap()
    expect(nearestCover(m, [50, 0, 50], (p) => p[0] === 35)).toEqual([54.2, 0, 50])
  })
  it('with every cover point held, a bot has no cover and behaves as with no cover', () => {
    const d = held()
    d.map.coverPoints = [{ pos: [50, 0, 46] }]
    addBot(d.w, 'B', [50, 0, 46], 0, 101)
    const xs = new Set<number>()
    for (let i = 0; i < 6; i++) {
      d.w.tick(30)
      xs.add(Math.round(d.bot.pos[0]))
    }
    expect(xs.size).toBeGreaterThan(2) // strafes
    expect(nearestCover(coverMap(), [50, 0, 50], () => true)).toBeNull()
  })
  it('the cover skip rule ignores enemies and dead teammates', () => {
    const dead = held()
    addBot(dead.w, 'B', [50, 0, 46], 0, 101).alive = false
    dead.w.tick(60)
    expect(dead.bot.pos[2]).toBeLessThan(48.5) // walks to the nearest point (z 46)
    const enemy = held()
    addBot(enemy.w, 'A', [50, 0, 46], 0, 102)
    enemy.w.tick(60)
    expect(enemy.bot.pos[2]).toBeLessThan(48.5)
  })
  it('the cover skip rule draws no random number', () => {
    const a = held()
    addBot(a.w, 'B', [50, 0, 46], 0, 101) // holds the nearest point
    const b = held()
    b.map.coverPoints = [{ pos: [53, 0, 50] }] // the same teammate, but the only point is free
    addBot(b.w, 'B', [50, 0, 46], 0, 101)
    a.w.tick(1)
    b.w.tick(1)
    expect(a.w.brains.rng).toBe(b.w.brains.rng)
  })
})

describe('bots act like people (BL-39)', () => {
  /** A bot in ENGAGE against a standing target at 20 m (the target is kept alive and still); returns the hit rate of its first 200 shots. */
  function hitRate(difficulty: 'recruit' | 'regular' | 'veteran', seed: number): number {
    const run = duel({ difficulty, seed, botAt: [50, 0, 30], botYaw: Math.PI })
    let shots = 0
    let hits = 0
    for (let t = 0; t < 60 * 120 && shots < 200; t++) {
      run.w.state.player.hp = 100
      run.w.tick(1)
      for (const e of run.w.events.splice(0)) {
        if (e.type === 'shot' && e.actorId === 100 && shots < 200) shots++
        if (e.type === 'hit' && e.actorId === 100 && e.targetId === 1 && shots <= 200) hits++
      }
    }
    expect(shots).toBe(200)
    return hits / shots
  }
  it('over 200 seeded shots at a standing target at 20 m, aimed at its body centre, Regular hit rate is between 5% and 95%', () => {
    for (const seed of [1, 2, 3]) {
      const rate = hitRate('regular', seed)
      expect(rate, `seed ${seed}`).toBeGreaterThan(0.05)
      expect(rate, `seed ${seed}`).toBeLessThan(0.95)
    }
  })
  it('Recruit misses more than Veteran over 200 seeded shots in the same setup', () => {
    let recruit = 0
    let veteran = 0
    for (const seed of [1, 2, 3, 4]) {
      recruit += hitRate('recruit', seed)
      veteran += hitRate('veteran', seed)
    }
    expect(recruit).toBeLessThan(veteran)
  })
  it('a bot aims down sights beyond 10 m and fires from the hip at 10 m or less', () => {
    const adsAt = (distance: number): boolean => {
      const run = duel({ botAt: [50, 0, 50 - distance], botYaw: Math.PI })
      run.w.state.player.hp = 1e9
      run.w.tick(40)
      return run.w.recorded.slice(-1)[0]![100]!.buttons === (run.w.recorded.slice(-1)[0]![100]!.buttons | ads)
    }
    expect(adsAt(20)).toBe(true)
    expect(adsAt(6)).toBe(false)
  })
  it('bots never shoot without line of sight', () => {
    const w = botWorld(saltworks, { seed: 8 })
    let firing = 0
    let heard: SimEvent[] = []
    for (let t = 0; t < 60 * 60; t++) {
      const frames = thinkAll(w.state, w.brains, w.map, heard)
      for (const bot of w.state.bots) {
        if (!bot.alive || (frames[bot.id]!.buttons & fire) === 0) continue
        firing++
        const sees = allActors(w.state).some((e) => e.alive && e.team !== bot.team && segmentClear(w.map.boxes, [bot.pos[0], bot.pos[1] + 1.65, bot.pos[2]], [e.pos[0], e.pos[1] + 0.9, e.pos[2]], 'sight'))
        expect(sees, `bot ${bot.id} at tick ${w.state.tick}`).toBe(true)
      }
      heard = step(w.state, { ...frames, 1: { ...w.state.player.input, seq: t } }, w.map)
    }
    expect(firing).toBeGreaterThan(0)
  })
})

describe('bots use InputFrame (BL-R7)', () => {
  it('bots.ts returns an InputFrame for each bot', () => {
    const w = botWorld(saltworks)
    const frames = thinkAll(w.state, w.brains, w.map)
    expect(Object.keys(frames).map(Number).sort((a, b) => a - b)).toEqual(w.state.bots.map((b) => b.id))
    for (const [id, f] of Object.entries(frames)) {
      expect(f.id).toBe(Number(id))
      expect([f.seq, f.buttons, f.moveX, f.moveZ, f.yaw, f.pitch].every(Number.isFinite)).toBe(true)
    }
    expect(thinkAll(w.state, w.brains, w.map)[2]!.seq).toBe(frames[2]!.seq + 1)
  })
  it('feeding a recorded bot InputFrame stream to the sim gives a sim world state (BotBrains excluded) deep-equal to the live bot run', () => {
    const player = (t: number) => ({ id: 1, seq: t, buttons: t % 50 < 25 ? fire : 0, moveX: Math.sin(t / 30), moveZ: 1, yaw: Math.sin(t / 200) * 3, pitch: 0 })
    const live = botWorld(saltworks, { seed: 11, player })
    live.tick(1800)
    expect(live.events.some((e) => e.type === 'shot' && e.actorId !== 1)).toBe(true)
    const replay = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 11 })
    spawnBots(replay, createBotBrains(11), saltworks)
    for (const frames of live.recorded) step(replay, frames, saltworks)
    expect(replay).toEqual(live.state)
  })
  it('JSON.parse(JSON.stringify(state)) deep-equals state after 600 ticks of a full match with bots', () => {
    const w = botWorld(saltworks, { seed: 9 })
    w.tick(600)
    expect(JSON.parse(JSON.stringify(w.state))).toEqual(w.state)
  })
})

describe('performance (BL-41)', () => {
  it('a sim step with 12 actors, bot brains included, averages 2 ms or less', () => {
    const w = botWorld(saltworks, { seed: 21 })
    w.tick(120) // warm up
    const n = 600
    const start = performance.now()
    w.tick(n)
    const avg = (performance.now() - start) / n
    console.log(`BL-41 measured: ${avg.toFixed(3)} ms per tick (12 actors, bot brains included)`)
    expect(avg).toBeLessThanOrEqual(2)
  })
})

describe('glass (BL-86)', () => {
  const pane = (material: string) => ({ min: [48, 1, 40] as Vec3, max: [52, 2.4, 41] as Vec3, material })
  const beside = { min: [44, 0, 40] as Vec3, max: [48, 5, 41] as Vec3, material: 'concrete' }
  const seer = () => createActor(100, 'B', [50, 0, 50], 0) // faces north (-z)
  it('a bot sees an enemy through a glass pane and does not see one behind the wall beside it', () => {
    const map = arena([pane('glass'), beside])
    const through = createActor(1, 'A', [50, 0, 30], 0)
    const behindWall = createActor(2, 'A', [45.5, 0, 30], 0)
    expect(canSee(seer(), through, map)).toBe(true)
    expect(canSee(seer(), behindWall, map)).toBe(false)
    expect(canSee(seer(), through, arena([pane('concrete'), beside]))).toBe(false) // the same pane in concrete blocks
  })
  it("a bot's A* snap and spawn-to-waypoint checks use the solid ray: a waypoint seen only through glass is not snapped to", () => {
    const m = arena([{ min: [40, 0, 44], max: [60, 5, 45], material: 'glass' }])
    m.waypoints = [{ id: 0, pos: [50, 0, 70] }, { id: 1, pos: [50, 0, 40] }]
    m.edges = [[0, 1]]
    expect(snap(m, [50, 0, 50])).toBe(0) // waypoint 1 is nearer (10 m) but behind the glass
    expect(segmentClear(m.boxes, [50, 0.5, 50], [50, 0.5, 40], 'sight')).toBe(true) // sight would have seen it
  })
  it.todo('hearing is the same through glass and through a wall once hearShot looks at the map (BL-86)')
  it('hearShot goes by distance only: a glass box and a concrete box between shot and bot change nothing', () => {
    const heard = (material: string) => {
      const w = botWorld(arena([{ min: [40, 0, 44], max: [60, 5, 45], material }]), { bots: false })
      const bot = addBot(w, 'B', [50, 0, 50], 0, 100)
      w.state.player.pos = [10, 0, 10]
      const shot = (d: number): SimEvent => ({ type: 'shot', tick: 1, actorId: 1, pos: [50, 1.65, 50 - d], weapon: 'kestrel', suppressed: false })
      return [hearShot(w.state, bot, [shot(39)]) !== null, hearShot(w.state, bot, [shot(41)]) !== null]
    }
    expect(heard('glass')).toEqual([true, false])
    expect(heard('concrete')).toEqual(heard('glass'))
  })
})

describe('bodyguard (BL-91)', () => {
  const walk = (moveZ: number) => (tick: number) => ({ id: 1, seq: tick, buttons: 0, moveX: 0, moveZ, yaw: 0, pitch: 0 })

  it('the bodyguard walks to within 5 m of the player and stays within 12 m while the player walks across the map', () => {
    let moving = 1
    const w = botWorld(arena(), { bots: false, player: (t) => walk(moving)(t) })
    const guard = addGuard(w, [47, 0, 54]) // a spawn beside the player's; at the same walking speed a bot that starts far behind never closes the gap
    let worst = 0
    for (let i = 0; i < 300; i++) {
      w.tick()
      if (i >= 60) worst = Math.max(worst, flat(guard.pos, w.state.player.pos))
    }
    expect(w.state.player.pos[2]).toBeLessThan(40) // the player really walked across
    expect(worst).toBeLessThan(12)
    moving = 0
    w.tick(180)
    expect(flat(guard.pos, w.state.player.pos)).toBeLessThan(5)
    expect(w.brains.bots[100]!.state).toBe('GUARD')
  })
  it('the bodyguard fights an enemy that is visible within his reach and returns when he is beyond the leash', () => {
    const w = botWorld(arena(), { bots: false })
    const guard = addGuard(w, [50, 0, 56]) // 6 m behind the player, who faces north
    addBot(w, 'B', [50, 0, 40], Math.PI, 101) // 10 m in front of the player: inside the fight range
    brain(w.state, w.brains, 100, w.map)
    expect(w.brains.bots[100]!.state).toBe('ENGAGE')

    const far = botWorld(arena(), { bots: false })
    const away = addGuard(far, [50, 0, 70]) // 20 m from the player: beyond the leash, the enemy is in view
    addBot(far, 'B', [50, 0, 40], Math.PI, 101)
    brain(far.state, far.brains, 100, far.map)
    expect(far.brains.bots[100]!.state).toBe('GUARD')
    const z0 = away.pos[2]
    far.tick(60)
    expect(away.pos[2]).toBeLessThan(z0 - 1) // heading back toward the player

    const wide = botWorld(arena(), { bots: false })
    const p10 = addGuard(wide, [50, 0, 56])
    equip(p10, 'p10', 'p10') // reach 20 m
    addBot(wide, 'B', [50, 0, 30], Math.PI, 101) // 20 m from the player and 26 m from the guard, in his view: beyond a P-10's reach
    brain(wide.state, wide.brains, 100, wide.map)
    expect(wide.brains.bots[100]!.state).toBe('GUARD')

    const kestrel = botWorld(arena(), { bots: false })
    addGuard(kestrel, [50, 0, 56]) // the same enemy with a Kestrel (reach 45)
    addBot(kestrel, 'B', [50, 0, 30], Math.PI, 101)
    brain(kestrel.state, kestrel.brains, 100, kestrel.map)
    expect(kestrel.brains.bots[100]!.state).toBe('ENGAGE')
    expect(guard.guardOf).toBe(1)
  })
  it('the bodyguard sprints when he is more than 8 m from his guard spot, stops within 3 m of it, and does not sprint for 1 s after taking damage', () => {
    const w = botWorld(arena(), { bots: false })
    const guard = addGuard(w, [50, 0, 85]) // 35 m behind a standing player
    guard.lastDamageTick = -100 // not hurt recently
    w.tick(10)
    expect(guard.sprinting).toBe(true)
    w.tick(300)
    expect(guard.sprinting).toBe(false)
    expect(flat(guard.pos, w.brains.bots[100]!.roam!)).toBeLessThan(3)

    const hurt = botWorld(arena(), { bots: false })
    const h = addGuard(hurt, [46, 0, 61]) // inside the leash, 10 m from his spot
    h.lastDamageTick = 5
    hurt.tick(30) // still inside the 60 ticks after the hit
    expect(h.sprinting).toBe(false)

    const beyond = botWorld(arena(), { bots: false })
    const b = addGuard(beyond, [50, 0, 85]) // beyond the leash: the pause does not apply (BL-101)
    b.lastDamageTick = 5
    beyond.tick(30)
    expect(b.sprinting).toBe(true)
  })
  it('after a re-plan a bot does not walk back to a waypoint behind it (BL-33)', () => {
    const w = botWorld(longshore, { bots: false })
    w.state.player.pos = [14.5, 0, 76]
    const g = addGuard(w, [13.86, 0, 63.3], 0, 2) // on the lane; the nearest waypoint (z about 60.75) is behind him, the goal lies south (+z), where the player is
    const b = w.brains.bots[2]!
    b.dest = [100, 0, 20] // an old goal far away: the new spot is a re-plan
    brain(w.state, w.brains, 2, longshore)
    const nav = navOf(longshore)
    expect(b.path.length).toBeGreaterThan(1)
    expect(nav.pos[b.path[0]!]![2], 'first waypoint is ahead of the guard, not behind him').toBeGreaterThan(g.pos[2] - 1)
  })
  it('a re-plan keeps a first node that lies behind the bot when a wall blocks the straight line to the second node (BL-33, a hairpin)', () => {
    // bot at (50, 50); node 0 at (50, 53) is behind him on the leg to node 1 at (56, 48) (dot product -15); the wall between him and node 1
    // blocks the straight line, so the walk must still go through node 0. Without the wall the node is dropped, as in the lane test.
    const replan = (wall: boolean) => {
      const map = arena(wall ? [{ min: [52, 0, 44], max: [53, 20, 52] }] : [])
      map.waypoints = [{ id: 0, pos: [50, 0, 53] }, { id: 1, pos: [56, 0, 48] }]
      map.edges = [[0, 1]]
      const w = botWorld(map, { bots: false })
      bury(w.state.player)
      addBot(w, 'A', [50, 0, 50], 0, 100)
      const b = w.brains.bots[100]!
      b.roam = [56, 0, 48]
      b.dest = null
      brain(w.state, w.brains, 100, map)
      return b.path
    }
    expect(replan(false), 'no wall: the node behind him is dropped').toEqual([1])
    expect(replan(true), 'wall in the line to node 1: the node is kept').toEqual([0, 1])
  })
  it('the guard spot is a waypoint the player can see: on Longshore a player at (14.9, 0, 65.4) with yaw 0 beside the building gets a spot outside it (BL-91, BL-94)', () => {
    const w = botWorld(longshore, { bots: false })
    w.state.player.pos = [14.9, 0, 65.4]
    w.state.player.yaw = 0
    const spot = guardSpot(longshore, w.state.player)
    const nav = navOf(longshore)
    expect([388, 389]).not.toContain(nav.pos.findIndex((p) => p[0] === spot[0] && p[1] === spot[1] && p[2] === spot[2]))
    const chest: Vec3 = [14.9, 0.9, 65.4]
    expect(segmentClear(longshore.boxes, chest, [spot[0], spot[1] + 0.9, spot[2]])).toBe(true)
  })
  it('the guard spot falls back to the level waypoints when the player sees none: a nearer waypoint on another floor is not chosen (BL-91, BL-94)', () => {
    // The player at (50, 0, 50) has a wall to the south; the only waypoint on his level (L) is behind it. A waypoint 3 m up (U) is nearer the raw spot and in clear sight.
    const m = arena([{ min: [0, 0, 60], max: [100, 20, 61] }])
    m.waypoints = [{ id: 1, pos: [50, 0, 70] }, { id: 2, pos: [52, 3, 54] }]
    const w = botWorld(m, { bots: false })
    const spot = guardSpot(m, w.state.player)
    expect(spot).toEqual([50, 0, 70])
  })
  it('the guard spot is 2 m to the right and 3 m behind the player facing, for yaw 0 and yaw 90 degrees (BL-91, C9)', () => {
    for (const yaw of [0, Math.PI / 2]) {
      const w = botWorld(arena(), { bots: false })
      w.state.player.yaw = yaw
      const spot = guardSpot(w.map, w.state.player)
      const { forward, right } = yawVectors(yaw)
      const off: [number, number] = [spot[0] - w.state.player.pos[0], spot[2] - w.state.player.pos[2]]
      expect(off[0] * right[0] + off[1] * right[1], `right at yaw ${yaw}`).toBeCloseTo(BOT.guardSide, 9)
      expect(off[0] * forward[0] + off[1] * forward[1], `forward at yaw ${yaw}`).toBeCloseTo(-BOT.guardBack, 9)
    }
  })
  it('a walking bodyguard ends on the right side of the player facing west, not the left (BL-91, C9)', () => {
    const w = botWorld(arena(), { bots: false, player: (t) => ({ id: 1, seq: t, buttons: 0, moveX: 0, moveZ: 0, yaw: Math.PI / 2, pitch: 0 }) })
    const guard = addGuard(w, [50, 0, 56]) // on the player's left (yaw 90: left is +z)
    guard.lastDamageTick = -100
    w.tick(300)
    const { forward, right } = yawVectors(Math.PI / 2)
    const off: [number, number] = [guard.pos[0] - w.state.player.pos[0], guard.pos[2] - w.state.player.pos[2]]
    expect(off[0] * right[0] + off[1] * right[1]).toBeGreaterThan(0.4) // spot is +2 right; he stops within 1.5 m of it
    expect(off[0] * forward[0] + off[1] * forward[1]).toBeLessThan(-1.4)
  })
  it('the bodyguard stops sprinting at 3 m from his spot: still sprinting at 3.5 m, the toggle press at 2.9 m (BL-91)', () => {
    const toggle = buttonMask('sprintToggle')
    const press = (z: number) => {
      const w = botWorld(arena(), { bots: false })
      const guard = addGuard(w, [52, 0, z]) // the spot is (52, 53) for a player at (50, 50) facing north
      guard.lastDamageTick = -100
      guard.sprinting = true
      return (brain(w.state, w.brains, 100, w.map).buttons & toggle) !== 0
    }
    expect(press(56.5)).toBe(false)
    expect(press(55.9)).toBe(true)
  })
  it('the bodyguard sprints when he is farther than the leash from the player even though his guard spot is within 8 m of him (BL-91)', () => {
    const map = { ...arena(), waypoints: [{ id: 0, pos: [50, 0, 60] as Vec3 }] } // the guard spot snaps to this waypoint, 3 m from the guard
    const w = botWorld(map, { bots: false })
    const guard = addGuard(w, [50, 0, 63]) // 13 m from the standing player
    guard.lastDamageTick = -100
    w.tick(10)
    expect(flat(guard.pos, w.brains.bots[100]!.roam!)).toBeLessThan(8)
    expect(guard.sprinting).toBe(true)
  })
  it('a bodyguard who starts 40 m behind a player who walks at 4.5 m/s is within 12 m of him within 18 s', () => {
    const w = botWorld(arena(), { bots: false, player: (t) => ({ id: 1, seq: t, buttons: 0, moveX: 0, moveZ: 1, yaw: (-3 * Math.PI) / 4, pitch: 0 }) })
    w.state.player.pos = [30, 0, 30]
    const guard = addGuard(w, [2, 0, 2])
    expect(flat(guard.pos, w.state.player.pos)).toBeGreaterThan(39)
    let within = -1
    for (let i = 0; i < 18 * 60 && within < 0; i++) {
      w.tick()
      if (flat(guard.pos, w.state.player.pos) <= 12) within = i
    }
    expect(within).toBeGreaterThanOrEqual(0)
  })
  it('while the player is dead the bodyguard waits where he is', () => {
    const w = botWorld(arena(), { bots: false })
    const guard = addGuard(w, [50, 0, 56])
    bury(w.state.player)
    const at = [...guard.pos]
    w.tick(60)
    expect(guard.pos).toEqual(at)
  })
  it('following draws no random number: spawning a bodyguard draws as many bot random numbers as spawning a roaming bot, and a GUARD tick draws none', () => {
    const spawned = (bodyguard: { primary: string; secondary: string } | null) => {
      const w = botWorld(saltworks, { seed: 9, bodyguard })
      return w.brains.rng
    }
    expect(spawned({ primary: 'hailstone', secondary: 'p10' })).toBe(spawned(null))
    const w = botWorld(arena(), { bots: false })
    addGuard(w, [44, 0, 62])
    const rng = w.brains.rng
    w.tick(300)
    expect(w.brains.rng).toBe(rng)
  })
})

describe('RETREAT cover and the bodyguard brain (BL-33, BL-38, BL-91)', () => {
  const press = (f: { buttons: number }, name: Parameters<typeof buttonMask>[0]) => (f.buttons & buttonMask(name)) !== 0
  const worldDir = (f: { moveX: number; moveZ: number; yaw: number }): [number, number] => {
    const { forward, right } = yawVectors(f.yaw)
    return [f.moveX * right[0] + f.moveZ * forward[0], f.moveX * right[1] + f.moveZ * forward[1]]
  }

  /** A hurt enemy-team bot (id 100) at (50,0,50) with cover P1 (50,0,46) 4 m away and P2 (56,0,50) 6 m away, all joined by waypoints. */
  function retreatWorld() {
    const m = arena()
    m.waypoints = [{ id: 0, pos: [50, 0, 50] }, { id: 1, pos: [50, 0, 46] }, { id: 2, pos: [56, 0, 50] }]
    m.edges = [[0, 1], [0, 2]]
    m.coverPoints = [{ pos: [50, 0, 46] }, { pos: [56, 0, 50] }]
    const w = botWorld(m, { bots: false })
    bury(w.state.player)
    const bot = addBot(w, 'B', [50, 0, 50], 0, 100)
    bot.hp = 20
    return { w, bot, br: w.brains.bots[100]! }
  }

  it('a RETREAT bot whose cover a teammate holds takes the next nearest point; with every point held he has no cover and crouches (BL-38)', () => {
    const r = retreatWorld()
    addBot(r.w, 'B', [50, 0, 46], 0, 101) // holds P1
    r.br.state = 'RETREAT'
    r.br.cover = [50, 0, 46] // his old cover, taken first by the teammate
    brain(r.w.state, r.w.brains, 100, r.w.map)
    expect(r.br.cover).toEqual([56, 0, 50])

    const all = retreatWorld()
    addBot(all.w, 'B', [50, 0, 46], 0, 101)
    addBot(all.w, 'B', [56, 0, 50], 0, 102)
    all.br.state = 'RETREAT'
    all.br.cover = [50, 0, 46]
    const f = brain(all.w.state, all.w.brains, 100, all.w.map)
    expect(all.br.cover).toBeNull()
    expect(press(f, 'crouch')).toBe(true)
    expect([f.moveX, f.moveZ]).toEqual([0, 0])
  })
  it('on dropping to RETREAT beside a cover point a teammate also stands on, the bot picks the next nearest point (BL-38)', () => {
    const r = retreatWorld()
    r.bot.pos = [50, 0, 45.5] // 0.5 m from P1: inside its radius
    addBot(r.w, 'B', [50, 0, 46.5], 0, 101) // the teammate holds P1
    brain(r.w.state, r.w.brains, 100, r.w.map)
    expect(r.br.state).toBe('RETREAT')
    expect(r.br.cover).toEqual([56, 0, 50])
  })

  /** A bodyguard (id 100) for the player at (50,0,50) facing north; his guard spot is (52,0,53); not hurt recently. */
  function guardWorld(at: Vec3) {
    const w = botWorld(arena(), { bots: false })
    const guard = addGuard(w, at)
    guard.lastDamageTick = -100
    return { w, guard, br: w.brains.bots[100]!, call: () => brain(w.state, w.brains, 100, w.map) }
  }

  it('after a respawn the bodyguard is in GUARD, draws no bot random number, and never enters ROAM or SEEK across 300 ticks with enemy shots heard (BL-91)', () => {
    const g = guardWorld([52, 0, 53])
    addBot(g.w, 'B', [50, 0, 2], Math.PI, 101) // an enemy far from the player and beyond the Kestrel's reach (51 m)
    g.br.state = 'ENGAGE'
    g.guard.alive = false
    g.call()
    expect(g.br.state).toBe('GUARD')
    g.guard.alive = true
    const shot: SimEvent = { type: 'shot', tick: 0, actorId: 101, pos: [50, 0, 52], weapon: 'kestrel', suppressed: false }
    const rng = g.w.brains.rng
    for (let i = 0; i < 300; i++) {
      g.w.state.tick++
      brain(g.w.state, g.w.brains, 100, g.w.map, [shot])
      expect(g.br.state, `tick ${i}`).toBe('GUARD')
    }
    expect(g.w.brains.rng).toBe(rng)
  })
  it('the bodyguard in ENGAGE steps only to a cover point within the leash of the player (BL-91)', () => {
    const run = (cover: Vec3) => {
      const g = guardWorld([50, 0, 58]) // 8 m behind the player, inside the leash
      g.w.map.coverPoints = [{ pos: cover }]
      addBot(g.w, 'B', [50, 0, 45], Math.PI, 101) // in view and 5 m from the player
      const f = g.call()
      expect(g.br.state).toBe('ENGAGE')
      return worldDir(f)
    }
    expect(run([56, 0, 58])[0]).toBeGreaterThan(0.9) // 10 m from the player: used
    expect(Math.abs(run([50, 0, 65])[1])).toBeLessThan(0.1) // 15 m from the player, though 7 m from him: skipped, he strafes
  })
  it('the bodyguard does not press reload while he wants to sprint, and does when he is at his spot (BL-91)', () => {
    const far = guardWorld([52, 0, 85])
    far.guard.mag = 1
    const f = far.call()
    expect(press(f, 'sprintToggle')).toBe(true)
    expect(press(f, 'reload')).toBe(false)
    const near = guardWorld([52, 0, 53])
    near.guard.mag = 1
    expect(press(near.call(), 'reload')).toBe(true)
  })
  it('the bodyguard re-plans his guard spot after 30 ticks: not at 29, yes at 30 (BL-91)', () => {
    const g = guardWorld([52, 0, 53])
    g.call()
    const first = [...g.br.roam!]
    g.w.state.player.pos = [50, 0, 40]
    g.w.state.tick = BOT.guardReplan - 1
    g.call()
    expect(g.br.roam).toEqual(first)
    g.w.state.tick = BOT.guardReplan
    g.call()
    expect(g.br.roam).not.toEqual(first)
  })
  it('the catch-up sprint starts only farther than 8 m from the spot: not at 7.5 or 8.0, yes at 8.5 (BL-91)', () => {
    const toggles = (extra: number) => press(guardWorld([52, 0, 53 + extra]).call(), 'sprintToggle')
    expect(toggles(7.5)).toBe(false)
    expect(toggles(BOT.guardSprintDist)).toBe(false)
    expect(toggles(8.5)).toBe(true)
  })
  it('the catch-up sprint distance is flat: 7.5 m flat and 3 m higher (8.08 m in 3D) starts no sprint (BL-91, BL-94)', () => {
    expect(press(guardWorld([52, 3, 53 + 7.5]).call(), 'sprintToggle')).toBe(false)
  })
  it('the sprint stops at 3 m from the spot: at exactly 3.0 m he keeps sprinting, no toggle (BL-91)', () => {
    const g = guardWorld([52, 0, 53 + BOT.guardSprintStop])
    g.guard.sprinting = true
    expect(press(g.call(), 'sprintToggle')).toBe(false)
  })
  it('no catch-up sprint within 1 s of damage: 59 ticks after the hit he does not start, 60 ticks after he does (BL-91)', () => {
    const starts = (since: number) => {
      const g = guardWorld([46, 0, 61]) // 11.7 m from the player (inside the leash), 10 m from his spot
      g.w.state.tick = 100
      g.guard.lastDamageTick = 100 - since
      return press(g.call(), 'sprintToggle')
    }
    expect(starts(59)).toBe(false)
    expect(starts(60)).toBe(true)
  })
  it('beyond 12 m from the player the bodyguard starts the catch-up sprint even within 1 s of being hit; within 12 m the 1 s pause still holds', () => {
    const starts = (at: Vec3) => {
      const g = guardWorld(at)
      g.w.state.tick = 100
      g.guard.lastDamageTick = 99 // hit one tick ago
      return press(g.call(), 'sprintToggle')
    }
    expect(starts([52, 0, 85])).toBe(true) // 35 m from the player
    expect(starts([50, 0, 62.1])).toBe(true) // 12.1 m
    expect(starts([46, 0, 61])).toBe(false) // 11.7 m: the pause holds
  })
  it('a second unstick re-arms the sidestep: a bot still stuck 21 ticks after the first is turned until 30 ticks after the second (BL-33)', () => {
    const w = botWorld(arena(), { bots: false })
    bury(w.state.player)
    addBot(w, 'A', [50, 0, 50], 0, 100) // never moves: the world is not stepped
    w.brains.bots[100]!.roam = [50, 0, -1000]
    let last: [number, number] = [0, 0]
    for (let tick = 0; tick <= 60; tick++) {
      w.state.tick = tick
      last = worldDir(brain(w.state, w.brains, 100, w.map))
    }
    // the first unstick is at tick 21 (turned to 51), the second at tick 42 (turned to 72): tick 60 is still turned
    expect(w.brains.bots[100]!.sidestepUntil).toBe(42 + BOT.sidestepTicks)
    expect(last[0]).toBeCloseTo(1, 5)
    expect(last[1]).toBeCloseTo(0, 5)
  })
})

describe('bots on several floors (BL-94)', () => {
  const crouch = buttonMask('crouch')
  /** A world with the buried player, one team-B bot (id 100) at `at` facing north, and the cover points of the map. */
  function floorWorld(cover: Vec3[], at: Vec3 = [50, 0, 50]) {
    const map = arena()
    map.coverPoints = cover.map((pos) => ({ pos }))
    const w = botWorld(map, { bots: false })
    bury(w.state.player)
    addBot(w, 'B', at, 0, 100)
    return w
  }

  it('spawnBots gives 7 + 8 bots on Longshore and 5 + 6 on Saltworks with distinct spawns', () => {
    for (const [map, mine, theirs] of [[longshore, 7, 8], [saltworks, 5, 6]] as const) {
      const w = botWorld(map)
      expect(w.state.bots.filter((b) => b.team === 'A')).toHaveLength(mine)
      expect(w.state.bots.filter((b) => b.team === 'B')).toHaveLength(theirs)
      for (const team of ['A', 'B'] as const) {
        const spots = allActors(w.state).filter((a) => a.team === team).map((a) => a.pos.join())
        expect(new Set(spots).size, `${map.id} team ${team}`).toBe(spots.length)
      }
    }
    const big = botWorld(longshore)
    const names = big.state.bots.map((b) => big.brains.bots[b.id]!.name)
    expect(names).toEqual([...[2, 3, 4, 5, 6, 7, 8].map((n) => `Meridian-${n}`), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Ashfall-${n}`)])
  })
  it('on Longshore a bot placed on floor 1 whose goal is on floor 3 of the same building reaches floorOf 3 within 3 600 ticks (60 s)', () => {
    const threeFloors = longshore.buildings!.filter((b) => b.floors === 3)
    expect(threeFloors.length).toBeGreaterThanOrEqual(2)
    for (const bld of threeFloors) {
      const inside = (p: Vec3) => p[0] > bld.x0 && p[0] < bld.x1 && p[2] > bld.z0 && p[2] < bld.z1
      const start = longshore.waypoints.find((wp) => inside(wp.pos) && wp.pos[1] < 0.1)!.pos
      const goal = longshore.waypoints.filter((wp) => inside(wp.pos) && floorOf(wp.pos[1]) === 3).at(-1)!.pos
      const w = botWorld(longshore, { bots: false })
      bury(w.state.player)
      const bot = addBot(w, 'A', [...start], 0, 100)
      w.brains.bots[100]!.roam = [...goal] // ROAM clears it only on arrival
      let reached = -1
      for (let t = 0; t < 3600 && reached < 0; t++) {
        w.tick()
        if (floorOf(bot.pos[1]) === 3) reached = t
      }
      expect(reached, `building ${bld.id}`).toBeGreaterThanOrEqual(0)
    }
  })
  it('a bot on the ground floor does not pick a cover point on the floor above', () => {
    const w = floorWorld([[50, 3.4, 46]]) // 4 m away flat, 5.3 m in 3D: inside the 8 m range, on another level
    addBot(w, 'A', [50, 0, 40], Math.PI, 101)
    brain(w.state, w.brains, 100, w.map)
    expect(w.brains.bots[100]!.state).toBe('ENGAGE')
    expect(w.brains.bots[100]!.dest).toBeNull() // no cover goal: it strafes

    const same = floorWorld([[50, 3.4, 46], [50, 0, 56]]) // the farther point is on the bot's own level
    addBot(same, 'A', [50, 0, 40], Math.PI, 101)
    brain(same.state, same.brains, 100, same.map)
    expect(same.brains.bots[100]!.dest).toEqual([50, 0, 56])
  })
  it('a bot on the ground floor under an upper-floor cover point is not in cover', () => {
    const under = floorWorld([[50, 3.4, 50.3]])
    addBot(under, 'A', [50, 0, 40], Math.PI, 101)
    expect(brain(under.state, under.brains, 100, under.map).buttons & crouch).toBe(0)
    const beside = floorWorld([[50, 0, 50.3]])
    addBot(beside, 'A', [50, 0, 40], Math.PI, 101)
    expect(brain(beside.state, beside.brains, 100, beside.map).buttons & crouch).toBe(crouch)
  })
  it('a bot directly under its waypoint on another floor has not arrived', () => {
    const map = arena()
    map.waypoints = [{ id: 0, pos: [50, 3.4, 50] }, { id: 1, pos: [50, 0, 50] }]
    map.edges = [[0, 1]]
    const w = botWorld(map, { bots: false })
    bury(w.state.player)
    const bot = addBot(w, 'A', [50, 0, 50], 0, 100)
    const b = w.brains.bots[100]!
    b.roam = [50, 3.4, 50]
    brain(w.state, w.brains, 100, w.map)
    expect(b.path).toEqual([0]) // flat distance 0, but 3.4 m below the waypoint: still on its way
    bot.pos = [50, 3.0, 50] // 0.4 m below: the same level
    brain(w.state, w.brains, 100, w.map)
    expect(b.path).toEqual([])
  })
  it('the nearest enemy is by 3D distance', () => {
    const w = botWorld(arena(), { bots: false })
    bury(w.state.player)
    addBot(w, 'B', [50, 0, 50], 0, 100)
    addBot(w, 'A', [50, 8, 47], Math.PI, 101) // 3 m away flat, 8.5 m in 3D
    addBot(w, 'A', [50, 0, 44], Math.PI, 102) // 6 m away, the same level
    brain(w.state, w.brains, 100, w.map)
    expect(w.brains.bots[100]!.state).toBe('ENGAGE')
    expect(w.brains.bots[100]!.target).toBe(102)
  })
  it('a shot one floor above within 40 m is heard', () => {
    const w = botWorld(arena(), { bots: false })
    const bot = addBot(w, 'B', [50, 0, 50], 0, 100)
    w.state.player.pos = [10, 0, 10]
    const shot = (flatD: number, up: number): SimEvent => ({ type: 'shot', tick: 1, actorId: 1, pos: [50, up, 50 - flatD], weapon: 'kestrel', suppressed: false })
    expect(hearShot(w.state, bot, [shot(39, 3.4)])).not.toBeNull() // 39.15 m in 3D
    expect(hearShot(w.state, bot, [shot(39.9, 3.4)])).toBeNull() // 40.05 m in 3D, though only 39.9 m flat
  })
  it('on Longshore the bodyguard follows the player to the 3rd floor', () => {
    const bld = longshore.buildings!.find((b) => b.floors === 3)!
    const inside = (p: Vec3) => p[0] > bld.x0 && p[0] < bld.x1 && p[2] > bld.z0 && p[2] < bld.z1
    const start = longshore.waypoints.find((wp) => inside(wp.pos) && wp.pos[1] < 0.1)!.pos
    const top = longshore.waypoints.filter((wp) => inside(wp.pos) && floorOf(wp.pos[1]) === 3).at(-1)!.pos
    const w = botWorld(longshore, { bots: false })
    w.state.player.pos = [...top]
    const guard = addGuard(w, [...start])
    let reached = -1
    for (let t = 0; t < 3600 && reached < 0; t++) {
      w.tick()
      if (floorOf(guard.pos[1]) === 3) reached = t
    }
    expect(reached).toBeGreaterThanOrEqual(0)
    w.tick(300)
    expect(floorOf(guard.pos[1])).toBe(3)
    expect(Math.hypot(...([0, 1, 2].map((i) => guard.pos[i]! - w.state.player.pos[i]!) as Vec3))).toBeLessThan(BOT.guardLeash)
  })
  it('a bot on an upper floor shoots at an enemy on the ground floor in line of sight and not through the slab', () => {
    const slab = { min: [30, 3.2, 30] as Vec3, max: [70, 3.4, 51] as Vec3 } // a floor over z 30..51, its edge at z 51
    const shots = (enemyAt: Vec3, botYaw: number) => {
      const w = botWorld(arena([slab]), { bots: false, difficulty: 'veteran' })
      bury(w.state.player)
      const bot = addBot(w, 'B', [50, 3.4, 50.5], botYaw, 100)
      addBot(w, 'A', enemyAt, botYaw, 101) // faces the same way as the bot, so it looks away from it and never answers
      w.tick(1)
      const state = w.brains.bots[100]!.state // before the enemy can be shot dead
      let pitch = 0
      for (let i = 0; i < 89 && !w.events.some((e) => e.type === 'shot' && e.actorId === 100); i++) w.tick()
      pitch = bot.pitch // at its first shot
      w.tick(1)
      return { shots: w.events.filter((e) => e.type === 'shot' && e.actorId === 100).length, pitch, state }
    }
    const open = shots([50, 0, 56], Math.PI) // past the edge of the slab: the line runs above it
    expect(open.state).toBe('ENGAGE')
    expect(open.shots).toBeGreaterThan(0)
    expect(open.pitch).toBeLessThan(-0.3) // aimed down at the enemy
    const under = shots([50, 0, 45], 0) // under the slab: the line crosses it
    expect(under.state).toBe('ROAM')
    expect(under.shots).toBe(0)
  })
  // wall-clock test: the best of three 200-tick batches counts (BL-92), so a busy moment of a loaded machine does not fail it; no retry; N is never raised without the owner
  it('perf: the whole bot think of an 8 v 8 Longshore match stays under 4 ms per tick', { timeout: 60_000 }, () => {
    const w = botWorld(longshore, { seed: 1 })
    const idle = emptyFrame(w.state.player.id, w.state.player.yaw)
    let heard: SimEvent[] = []
    const batch = 200 // three batches of 200 ticks after 120 warm-up ticks; the best mean counts, so one busy moment of a loaded machine does not fail it
    const think = [0, 0, 0]
    for (let i = 0; i < 120 + 3 * batch; i++) {
      const t0 = performance.now()
      const frames = thinkAll(w.state, w.brains, w.map, heard)
      if (i >= 120) think[Math.floor((i - 120) / batch)]! += performance.now() - t0
      frames[w.state.player.id] = { ...idle, seq: w.state.tick }
      heard = step(w.state, frames, w.map)
    }
    const means = think.map((t) => t / batch)
    const mean = Math.min(...means)
    console.log(`BL-92 measured: ${means.map((m) => m.toFixed(3)).join(', ')} ms per tick for the whole bot think (15 bots, Longshore), three batches`)
    expect(mean).toBeLessThan(4) // N = 3 x the measured 1.25 ms (seed 1, 2026-12-06), rounded up; never raised without the owner (BL-92)
  })
})

describe('upstairs roles (BL-94)', () => {
  const upstairsIds = (w: ReturnType<typeof botWorld>, team: 'A' | 'B') => w.state.bots.filter((b) => b.team === team && w.brains.bots[b.id]!.role === 'upstairs').map((b) => b.id)
  const highest = (w: ReturnType<typeof botWorld>, team: 'A' | 'B') => w.state.bots.filter((b) => b.team === team && b.guardOf === null).map((b) => b.id).sort((p, q) => q - p).slice(0, 2).sort((p, q) => p - q)

  it('on Longshore the two highest-id bots of each team have the upstairs role and pick roam goals on floors 2 and 3', () => {
    for (const bodyguard of [null, { primary: 'kestrel', secondary: 'p10' }]) {
      const w = botWorld(longshore, { bodyguard })
      for (const team of ['A', 'B'] as const) {
        expect(upstairsIds(w, team), `team ${team}, bodyguard ${bodyguard !== null}`).toEqual(highest(w, team))
        expect(upstairsIds(w, team)).toHaveLength(2)
      }
      expect(w.state.bots.filter((b) => b.guardOf !== null).every((b) => w.brains.bots[b.id]!.role === null)).toBe(true)
      expect(w.state.bots.filter((b) => w.brains.bots[b.id]!.role === 'upstairs')).toHaveLength(4)
      // a roam pick: a cover point on floor 2 or 3 every time
      const up = w.state.bots.find((b) => w.brains.bots[b.id]!.role === 'upstairs')!
      const b = w.brains.bots[up.id]!
      for (let i = 0; i < 40; i++) {
        b.roam = null
        brain(w.state, w.brains, up.id, w.map)
        expect([2, 3]).toContain(floorOf(b.roam![1]))
        expect(longshore.coverPoints.some((c) => c.pos.join() === b.roam!.join())).toBe(true)
      }
    }
  })
  it('on Saltworks no bot has the upstairs role', () => {
    const w = botWorld(saltworks, { bodyguard: { primary: 'kestrel', secondary: 'p10' } })
    expect(w.state.bots.some((b) => w.brains.bots[b.id]!.role !== null)).toBe(false)
  })
  it('an upstairs bot seeks the upper-floor cover point nearest the last known enemy', () => {
    const w = botWorld(longshore, { bots: false })
    bury(w.state.player)
    addBot(w, 'B', [...longshore.spawns.find((s) => s.team === 'B')!.pos], 0, 100)
    const b = w.brains.bots[100]!
    b.role = 'upstairs'
    b.state = 'SEEK'
    b.lastKnown = [0, 0, 0]
    b.seekUntil = 1e9
    const upper = longshore.coverPoints.map((c) => c.pos).filter((p) => floorOf(p[1]) >= 2)
    const d3 = (p: Vec3) => Math.hypot(p[0] - b.lastKnown![0], p[1] - b.lastKnown![1], p[2] - b.lastKnown![2])
    const nearest = upper.reduce((p, q) => (d3(q) < d3(p) ? q : p))
    brain(w.state, w.brains, 100, w.map)
    expect(b.dest).toEqual(nearest)
    b.role = null // a plain bot walks to the enemy position itself
    b.dest = null
    brain(w.state, w.brains, 100, w.map)
    expect(b.dest).toEqual([0, 0, 0])
  })

  /** An upstairs bot standing on an upper-floor cover point `p`, and the point `q` of another upper cover point it sees across a clear sight line. */
  function holder() {
    const upper = longshore.coverPoints.map((c) => c.pos).filter((p) => floorOf(p[1]) >= 2)
    for (const p of upper) {
      for (const q of upper) {
        if (p === q || Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 30) continue
        const w = botWorld(longshore, { bots: false })
        bury(w.state.player)
        const bot = addBot(w, 'B', [...p], 0, 100)
        const enemy = addBot(w, 'A', [...q], 0, 101)
        bot.yaw = Math.atan2(-(q[0] - p[0]), -(q[2] - p[2]))
        if (!canSee(bot, enemy, w.map)) continue
        w.brains.bots[100]!.role = 'upstairs'
        return { w, bot, enemy, p }
      }
    }
    throw new Error('no pair of upper-floor cover points that see each other')
  }
  it('an upstairs bot that reaches an upper-floor cover point holds it for 20 s while an enemy is in view', () => {
    const { w, p } = holder()
    const b = w.brains.bots[100]!
    const t0 = w.state.tick
    for (let i = 0; i < ticks(BOT.upstairsHold) - 1; i++) {
      w.state.tick = t0 + i
      const f = brain(w.state, w.brains, 100, w.map)
      expect(b.state).toBe('ENGAGE')
      expect([f.moveX, f.moveZ]).toEqual([0, 0]) // fights in place, no move to other cover
      expect(b.holdAt).toEqual(p)
    }
    expect(b.holdUntil).toBe(t0 + ticks(BOT.upstairsHold))
  })
  /** `holder()` with the bot told to walk on from the point it stands on to another upper-floor goal `g` (ROAM, nothing held). */
  function onTheWay() {
    const h = holder()
    const b = h.w.brains.bots[100]!
    b.holdAt = [...h.p] // no hold at the point it starts on
    const upper = longshore.coverPoints.map((c) => c.pos).filter((q) => floorOf(q[1]) >= 2)
    for (const g of upper) {
      if (Math.hypot(g[0] - h.p[0], g[1] - h.p[1], g[2] - h.p[2]) < 5 || g.join() === h.p.join()) continue
      b.roam = [...g]
      b.dest = null
      b.blocked = false
      const f = brain(h.w.state, h.w.brains, 100, h.w.map)
      if (!b.blocked) return { ...h, b, g, f }
    }
    throw new Error('no reachable upper-floor goal')
  }
  it('an upstairs bot that sees an enemy on the way keeps moving to its upper-floor goal and fires', () => {
    const { w, bot, b, g, f } = onTheWay()
    expect(b.state).toBe('ENGAGE')
    expect(b.roam).toEqual(g) // the goal is kept; no ground cover is chosen
    expect(b.dest).toEqual(g)
    expect(Math.hypot(f.moveX, f.moveZ)).toBeGreaterThan(0.5) // walking while it fights
    let fired = false
    for (let i = 0; i < 300 && !fired; i++) {
      w.state.tick++
      const frame = brain(w.state, w.brains, 100, w.map)
      expect(b.state).toBe('ENGAGE')
      expect(b.dest).toEqual(g)
      bot.yaw = frame.yaw // the sim would turn it
      bot.pitch = frame.pitch
      fired = (frame.buttons & fire) !== 0
    }
    expect(fired).toBe(true)
  })
  it('an upstairs bot with low health still retreats to cover on its own level', () => {
    const { w, bot, b } = onTheWay()
    bot.hp = 20
    w.state.tick++
    brain(w.state, w.brains, 100, w.map)
    expect(b.state).toBe('RETREAT')
    expect(b.roam).toBeNull()
    expect(b.cover).not.toBeNull()
    expect(Math.abs(b.cover![1] - bot.pos[1])).toBeLessThan(1)
  })
  it('an upstairs bot that is not holding retreats to cover on its own level even where a cover on another floor is nearer by path (BL-94)', () => {
    const upper = longshore.coverPoints.map((c) => c.pos).filter((p) => floorOf(p[1]) >= 2)
    const spot = longshore.waypoints.map((wp) => wp.pos).find((p) => {
      if (floorOf(p[1]) < 2 || upper.some((c) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) <= BOT.coverRadius)) return false // not on a hold point
      const c = nearestCover(longshore, p)
      const own = nearestCover(longshore, p, (q) => Math.abs(q[1] - p[1]) >= 1)
      return c !== null && Math.abs(c[1] - p[1]) >= 1 && own !== null
    })
    expect(spot, 'a waypoint upstairs whose shortest-path cover is on another floor and that has a cover on its own floor').toBeDefined()
    const w = botWorld(longshore, { bots: false })
    bury(w.state.player)
    const bot = addBot(w, 'B', [...spot!], 0, 100)
    const b = w.brains.bots[100]!
    b.role = 'upstairs'
    bot.hp = 20
    w.state.tick++
    brain(w.state, w.brains, 100, w.map)
    expect(b.state).toBe('RETREAT')
    expect(b.cover).not.toBeNull()
    expect(Math.abs(b.cover![1] - bot.pos[1])).toBeLessThan(1)
  })
  it('an upstairs bot holding a window reloads a half-empty magazine (BL-94)', () => {
    const { w, bot } = holder()
    w.state.bots = w.state.bots.filter((o) => o.id === 100) // no enemy: ROAM holding
    bot.mag = 4
    w.state.tick = 10 // reload is asked on even ticks
    const f = brain(w.state, w.brains, 100, w.map)
    expect(w.brains.bots[100]!.holdUntil).toBeGreaterThan(10) // holding
    expect(f.buttons & buttonMask('reload')).not.toBe(0)
  })
  it('a hold ends when the bot dies', () => {
    const { w, bot } = holder()
    const b = w.brains.bots[100]!
    brain(w.state, w.brains, 100, w.map)
    expect(b.holdUntil).toBeGreaterThan(0)
    bot.alive = false
    brain(w.state, w.brains, 100, w.map)
    expect(b.holdUntil).toBe(0)
    expect(b.holdAt).toBeNull()
  })
  it('a hold ends when the bot is more than 1 m from the held point', () => {
    const { w, bot } = holder()
    const b = w.brains.bots[100]!
    brain(w.state, w.brains, 100, w.map)
    expect(b.holdUntil).toBeGreaterThan(0)
    bot.pos = [bot.pos[0] + 1.5, bot.pos[1], bot.pos[2]]
    w.state.tick++
    brain(w.state, w.brains, 100, w.map)
    expect(b.holdUntil).toBe(0)
  })
  it('a holder in SEEK stays put, faces out, and goes back to ROAM after seekUntil while still holding', () => {
    const { w } = holder()
    w.state.bots = w.state.bots.filter((o) => o.id === 100) // no enemy
    const b = w.brains.bots[100]!
    w.state.tick = 10
    brain(w.state, w.brains, 100, w.map) // ROAM: the hold starts
    const until = b.holdUntil
    b.state = 'SEEK'
    b.lastKnown = [0, 0, 0]
    b.seekUntil = 20
    w.state.tick = 15
    const f = brain(w.state, w.brains, 100, w.map)
    expect(b.state).toBe('SEEK')
    expect([f.moveX, f.moveZ]).toEqual([0, 0])
    w.state.tick = 20
    brain(w.state, w.brains, 100, w.map)
    expect(b.state).toBe('ROAM')
    expect(b.holdUntil).toBe(until)
  })
  it('a holder in SEEK reloads a half-empty magazine (BL-94)', () => {
    const { w, bot } = holder()
    w.state.bots = w.state.bots.filter((o) => o.id === 100) // no enemy
    const b = w.brains.bots[100]!
    w.state.tick = 10
    brain(w.state, w.brains, 100, w.map) // ROAM: the hold starts
    b.state = 'SEEK'
    b.lastKnown = [0, 0, 0]
    b.seekUntil = 40
    bot.mag = 4
    w.state.tick = 16 // reload is asked on even ticks
    const f = brain(w.state, w.brains, 100, w.map)
    expect(b.state).toBe('SEEK')
    expect(f.buttons & buttonMask('reload')).not.toBe(0)
  })
  it('the ROAM pick after a hold never returns the point just held (BL-94)', () => {
    const { w, p } = holder()
    w.state.bots = w.state.bots.filter((o) => o.id === 100) // no enemy: ROAM
    const b = w.brains.bots[100]!
    w.state.tick = 10
    brain(w.state, w.brains, 100, w.map) // the hold starts
    const spent = b.holdUntil
    for (let i = 0; i < 200; i++) { // 18 upper points: without the rule p comes up about 11 times in 200 picks
      w.state.tick = spent + i
      b.roam = null
      b.dest = null
      brain(w.state, w.brains, 100, w.map)
      expect(b.roam).not.toBeNull()
      expect(b.roam).not.toEqual(p)
    }
  })
  it('the upper-floor goal survives ENGAGE to SEEK to ENGAGE: no oscillation, the bot keeps walking to it', () => {
    const { w, b, g } = onTheWay()
    const enemies = [...w.state.bots]
    for (let round = 0; round < 3; round++) {
      w.state.bots = enemies
      w.state.tick++
      const f = brain(w.state, w.brains, 100, w.map)
      expect(b.state).toBe('ENGAGE')
      expect(b.roam).toEqual(g)
      expect(Math.hypot(f.moveX, f.moveZ)).toBeGreaterThan(0.5)
      w.state.bots = enemies.filter((o) => o.id === 100) // the enemy is lost
      w.state.tick++
      brain(w.state, w.brains, 100, w.map)
      expect(b.state).toBe('SEEK')
      expect(b.roam).toEqual(g)
    }
  })
  it('when the hold ends while it still fights at the point, the bot gets the next upper-floor goal (never the held point) and walks to it', () => {
    const { w, p } = holder()
    const b = w.brains.bots[100]!
    w.state.tick = 10
    brain(w.state, w.brains, 100, w.map)
    expect(b.holdAt).toEqual(p)
    w.state.tick = b.holdUntil
    const f = brain(w.state, w.brains, 100, w.map)
    expect(b.state).toBe('ENGAGE')
    expect(floorOf(b.roam![1])).toBeGreaterThanOrEqual(2)
    expect(b.roam).not.toEqual(p)
    expect(b.holdUntil).toBe(10 + ticks(BOT.upstairsHold)) // no new hold at the spent point
    expect(Math.hypot(f.moveX, f.moveZ)).toBeGreaterThan(0.5)
  })
  it('after the 20 s hold the upstairs bot picks a new upper-floor cover point', () => {
    const { w, p } = holder()
    const b = w.brains.bots[100]!
    w.state.bots = w.state.bots.filter((o) => o.id === 100) // no enemy: ROAM
    w.state.tick = 10
    brain(w.state, w.brains, 100, w.map)
    expect(b.holdUntil).toBe(10 + ticks(BOT.upstairsHold))
    brain(w.state, w.brains, 100, w.map) // still holding: no roam goal yet
    expect(b.roam).toBeNull()
    w.state.tick = b.holdUntil
    brain(w.state, w.brains, 100, w.map)
    expect(b.holdUntil).toBe(10 + ticks(BOT.upstairsHold)) // no new hold at the point just held
    expect(floorOf(b.roam![1])).toBeGreaterThanOrEqual(2)
    expect(b.roam).not.toEqual(p)
  })
})

describe('nearestCover speed (BL-33, BL-39)', () => {
  /** The search before the Dijkstra: a snap and an A* for each cover point. */
  function perPointAstar(map: MapData, from: Vec3, skip?: (p: Vec3) => boolean): Vec3 | null {
    const nav = navOf(map)
    const start = snap(map, from)
    let best: Vec3 | null = null
    let bestLen = Infinity
    for (const c of map.coverPoints) {
      if (skip?.(c.pos)) continue
      const path = astar(nav, start, snap(map, c.pos))
      if (!path) continue
      const len = pathLength(nav, path)
      if (len < bestLen) [best, bestLen] = [c.pos, len]
    }
    return best
  }
  const spots = (map: MapData): Vec3[] => [...map.spawns.map((s) => s.pos), ...map.waypoints.filter((_, i) => i % 40 === 0).map((w) => w.pos), ...map.coverPoints.slice(0, 3).map((c) => c.pos)]

  it('nearestCover returns the same cover as the per-point A* search on both maps', () => {
    for (const map of [longshore, saltworks]) {
      for (const from of spots(map)) {
        expect(nearestCover(map, from), `${map.id} ${from.join()}`).toEqual(perPointAstar(map, from))
        const skipHalf = (p: Vec3) => (p[0] + p[2]) % 2 > 1 // drops about half of the points
        expect(nearestCover(map, from, skipHalf), `${map.id} ${from.join()} with skip`).toEqual(perPointAstar(map, from, skipHalf))
      }
    }
  }, 120_000)
  it('one nearestCover call on Longshore takes under 5 ms', () => {
    nearestCover(longshore, longshore.spawns[0]!.pos) // the first call fills the snap cache
    const n = 10
    const means = [0, 1, 2].map(() => {
      const t0 = performance.now()
      for (let i = 0; i < n; i++) nearestCover(longshore, longshore.spawns[i % longshore.spawns.length]!.pos)
      return (performance.now() - t0) / n
    })
    expect(Math.min(...means)).toBeLessThan(5) // the best of three runs: one busy moment on a loaded machine does not fail it
  })
})

describe('bodyguard: reach, threat, watch, leash (BL-101)', () => {
  const yawTo = (from: Vec3, to: Vec3) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]))

  /** The player is at (50,0,50) facing north and standing; the bodyguard (id 100, Kestrel) is at `at`, not hurt recently; his guard spot is (52,0,53). */
  function world(at: Vec3, opts: { yaw?: number; weapon?: string; map?: MapData } = {}) {
    const w = botWorld(opts.map ?? arena(), { bots: false })
    const guard = addGuard(w, at, opts.yaw ?? 0)
    guard.lastDamageTick = -100
    if (opts.weapon) equip(guard, opts.weapon, 'p10')
    const br = w.brains.bots[100]!
    return {
      w, guard, br,
      call: () => brain(w.state, w.brains, 100, w.map),
      /** Runs n ticks with only the bodyguard thinking (the other actors keep their input). */
      go: (n: number) => { for (let i = 0; i < n; i++) step(w.state, { 100: brain(w.state, w.brains, 100, w.map) }, w.map) },
      hit: (from: number, tick = w.state.tick) => w.state.player.damageLog.push({ from, tick, amount: 10 }),
    }
  }
  /** Turn of the bodyguard's next frame: positive to the left (the enemy at the west), negative to the right. */
  const turn = (g: ReturnType<typeof world>) => g.call().yaw - g.guard.yaw
  /** A threat world with a P-10 guard AT his spot and an out-of-reach shooter (id 101) 30 m to the west: a threat only turns him (positive); the back-watch turns him negative. */
  function lookWorld() {
    const g = world([52, 0, 53], { weapon: 'p10' })
    g.w.state.tick = 100
    addBot(g.w, 'B', [22, 0, 53], 0, 101)
    g.call() // plans the guard spot
    return g
  }

  it('reach, exact cases: with the Hornet (reach 25) an enemy 25.0 m from the guard in his view is fought and one at 25.1 m is not; an enemy 30 m from the guard is fought with the Kestrel (45) and not with the Hornet', () => {
    const state = (weapon: string, d: number) => {
      const g = world([50, 0, 56], { weapon })
      addBot(g.w, 'B', [50, 0, 56 - d], Math.PI, 101)
      g.call()
      return g.br.state
    }
    expect(state('hornet', 25)).toBe('ENGAGE')
    expect(state('hornet', 25.1)).toBe('GUARD')
    expect(state('kestrel', 30)).toBe('ENGAGE')
    expect(state('hornet', 30)).toBe('GUARD')
  })
  it('guardReach is 80 for rangeFar 0, else rangeFar clamped to 20..80, 20 for no gun: Longwatch 80, Hailstone 80, Harrier 60, Kestrel 45, P-10 20, Breaker-12 20', () => {
    expect([guardReach('longwatch'), guardReach('hailstone'), guardReach('harrier'), guardReach('kestrel'), guardReach('p10'), guardReach('breaker12')]).toEqual([80, 80, 60, 45, 20, 20])
    expect([guardReach('hornet'), guardReach('petrel'), guardReach(null), guardReach('no-such-gun')]).toEqual([25, 20, 20, 20])
  })
  it('an enemy in view but beyond the guard\'s reach is not fought', () => {
    const g = world([50, 0, 56])
    addBot(g.w, 'B', [50, 0, 6], Math.PI, 101) // 50 m from the guard, Kestrel reach 45
    g.call()
    expect(g.br.state).toBe('GUARD')
  })
  it('reach is 3D: an enemy 20 m away horizontally and 20 m above (28.3 m) is out of reach for a P-10 and inside it for a Kestrel', () => {
    const state = (weapon: string) => {
      const g = world([50, 0, 56], { weapon })
      addBot(g.w, 'B', [50, 20, 36], Math.PI, 101)
      g.call()
      return g.br.state
    }
    expect(state('p10')).toBe('GUARD')
    expect(state('kestrel')).toBe('ENGAGE')
  })
  it('reach is not capped below 80: a Longwatch guard fights an enemy in view 70 m away', () => {
    const g = world([50, 0, 92], { weapon: 'longwatch' })
    g.w.state.player.pos = [50, 0, 90] // the guard stays within the leash
    addBot(g.w, 'B', [50, 0, 22], Math.PI, 101)
    g.call()
    expect(g.br.state).toBe('ENGAGE')
  })
  it('with the player dead the guard\'s reach is his gun\'s range from himself', () => {
    const state = (weapon: string, d: number) => {
      const g = world([50, 0, 56], { weapon })
      bury(g.w.state.player)
      addBot(g.w, 'B', [50, 0, 56 - d], Math.PI, 101)
      g.call()
      return g.br.state
    }
    expect(state('kestrel', 40)).toBe('ENGAGE') // 46 m from the dead player, inside the leash rule of "from himself"
    expect(state('kestrel', 50)).toBe('GUARD')
    expect(state('p10', 25)).toBe('GUARD')
    expect(state('p10', 19)).toBe('ENGAGE')
  })
  it('no fight when the guard is 13 m from the player, whatever the reach', () => {
    const far = world([50, 0, 63])
    addBot(far.w, 'B', [50, 0, 48], Math.PI, 101) // 15 m from the guard, in view
    const f = far.call()
    expect(far.br.state).toBe('GUARD')
    expect(f.moveZ).toBeGreaterThan(0) // walks toward the player (north)
    const near = world([50, 0, 61]) // 11 m from the player
    addBot(near.w, 'B', [50, 0, 46], Math.PI, 101)
    near.call()
    expect(near.br.state).toBe('ENGAGE')
  })
  it('in ENGAGE the bodyguard\'s cover is within the leash of the player and he returns to GUARD at 13 m', () => {
    const g = world([50, 0, 58])
    g.w.map.coverPoints = [{ pos: [50, 0, 65] }] // 7 m from him, 15 m from the player
    addBot(g.w, 'B', [50, 0, 30], Math.PI, 101)
    const f = g.call()
    expect(g.br.state).toBe('ENGAGE')
    expect(f.moveZ).toBeLessThan(0.1) // not walking south to the far cover: he strafes (sideways or still)
    expect(Math.abs(f.moveX)).toBeGreaterThan(0.9)
    g.guard.pos = [50, 0, 63] // 13 m: the fight set is empty, he returns at once (no grace beyond the leash)
    g.call()
    expect(g.br.state).toBe('GUARD')
  })
  it('a bodyguard beyond the leash goes to GUARD at once, without the lose-sight grace; within the leash the grace applies', () => {
    const beyond = world([50, 0, 56])
    addBot(beyond.w, 'B', [50, 0, 30], Math.PI, 101)
    beyond.call()
    expect(beyond.br.state).toBe('ENGAGE')
    beyond.w.state.player.pos = [50, 0, 80] // 24 m from the guard: beyond the leash
    beyond.call()
    expect(beyond.br.state).toBe('GUARD')
    const within = world([50, 0, 56])
    const enemy = addBot(within.w, 'B', [50, 0, 30], Math.PI, 101)
    within.call()
    expect(within.br.state).toBe('ENGAGE')
    enemy.pos = [50, 0, 0] // 56 m: beyond his gun's reach, so he loses the target while still next to the player
    within.call()
    expect(within.br.state).toBe('ENGAGE') // grace runs
    within.w.state.tick += BOT.loseSightTicks - 1
    within.call()
    expect(within.br.state).toBe('ENGAGE')
    within.w.state.tick += 1
    within.call()
    expect(within.br.state).toBe('GUARD')
  })
  it('after a hit on the player from behind the bodyguard faces the shooter within 60 ticks and is in ENGAGE with him as target', () => {
    const run = (difficulty: 'regular' | 'recruit', limit: number) => {
      const w = botWorld(arena(), { bots: false, difficulty })
      const guard = addGuard(w, [50, 0, 56], Math.PI) // faces south, 180 degrees off
      guard.lastDamageTick = -100
      addBot(w, 'B', [50, 0, 31], 0, 101) // 25 m north in a clear line
      w.state.tick = 100
      w.state.player.damageLog.push({ from: 101, tick: 100, amount: 10 })
      let first = -1
      for (let i = 1; i <= limit && first < 0; i++) {
        step(w.state, { 100: brain(w.state, w.brains, 100, w.map) }, w.map)
        if (w.brains.bots[100]!.state === 'ENGAGE' && w.brains.bots[100]!.target === 101) first = i
      }
      return { first, yawErr: Math.abs(wrap(yawTo(guard.pos, [50, 0, 31]) - guard.yaw)) }
    }
    const regular = run('regular', 60)
    expect(regular.first).toBeGreaterThan(0)
    expect(regular.yawErr).toBeLessThan(rad(55))
    const recruit = run('recruit', 130)
    expect(recruit.first).toBeGreaterThan(0)
    expect(recruit.yawErr).toBeLessThan(rad(55))
  })
  it('a hit from a shooter outside the view cone: he turns toward him, then fights; a shooter beyond his reach: he turns and does not fight', () => {
    const west = (weapon: string, x: number) => {
      const g = world([50, 0, 56], { weapon })
      addBot(g.w, 'B', [x, 0, 56], Math.PI / 2, 101)
      g.w.state.tick = 100
      g.hit(101)
      g.go(1)
      expect(g.br.state, 'not yet in view').toBe('GUARD')
      let engaged = false // he may kill the shooter within the 120 ticks, so the fight is noted when it starts
      for (let i = 0; i < 120; i++) {
        g.go(1)
        engaged ||= g.br.state === 'ENGAGE' && g.br.target === 101
      }
      return { ...g, engaged }
    }
    expect(west('kestrel', 20).engaged).toBe(true) // 30 m, inside the Kestrel's 45 m
    const far = west('p10', 20) // 30 m, beyond the P-10's 20 m
    expect(far.engaged).toBe(false)
    expect(Math.abs(wrap(yawTo(far.guard.pos, [20, 0, 56]) - far.guard.yaw))).toBeLessThan(rad(3))
  })
  it('the threat lasts 4 s: 239 ticks after the hit it is a threat and at 240 it has ended, and a dead shooter ends it at once', () => {
    const at = (age: number, dead = false) => {
      const g = lookWorld()
      g.hit(101, 100)
      g.w.state.tick = 100 + age
      if (dead) g.w.state.bots.find((b) => b.id === 101)!.alive = false
      return turn(g)
    }
    expect(at(239)).toBeGreaterThan(0)
    expect(at(240)).toBeLessThan(0) // the back-watch again
    expect(at(10, true)).toBeLessThan(0)
  })
  it('the shooter of the player is picked over a nearer enemy while he is in view', () => {
    const target = (shooter: number | null) => {
      const g = world([50, 0, 56])
      addBot(g.w, 'B', [50, 0, 40], Math.PI, 101) // nearer
      addBot(g.w, 'B', [56, 0, 30], Math.PI, 102) // the shooter, farther, in view
      g.w.state.tick = 100
      if (shooter) g.hit(shooter)
      g.call()
      return g.br.target
    }
    expect(target(null)).toBe(101)
    expect(target(102)).toBe(102)
  })
  it('self-damage and damage from a dead shooter give no threat; a shooter who died and respawned after the entry\'s tick gives none', () => {
    const turned = (setup: (g: ReturnType<typeof lookWorld>) => void) => {
      const g = lookWorld()
      g.w.state.tick = 150
      setup(g)
      return turn(g)
    }
    expect(turned((g) => g.hit(101, 100))).toBeGreaterThan(0) // the control: a threat
    expect(turned((g) => g.hit(1, 100))).toBeLessThan(0) // the player's own damage
    expect(turned((g) => { addBot(g.w, 'A', [22, 0, 53], 0, 103); g.hit(103, 100) })).toBeLessThan(0) // a team-mate
    expect(turned((g) => { g.w.state.bots.find((b) => b.id === 101)!.alive = false; g.hit(101, 100) })).toBeLessThan(0)
    expect(turned((g) => { g.w.state.bots.find((b) => b.id === 101)!.deathTick = 120; g.hit(101, 100) })).toBeLessThan(0) // died and came back after the entry
    expect(turned((g) => { g.w.state.bots.find((b) => b.id === 101)!.deathTick = 80; g.hit(101, 100) })).toBeGreaterThan(0) // died before the entry: still a shooter
  })
  it('a newer hit replaces the threat, and an older entry does not revive a threat when the newest one is gone: the newest shooter dead (or the newest entry self-damage) and an older shooter alive and within 4 s gives no threat', () => {
    const target = (setup: (g: ReturnType<typeof world>) => void) => {
      const g = world([50, 0, 56])
      addBot(g.w, 'B', [56, 0, 30], Math.PI, 101) // the older shooter, far
      addBot(g.w, 'B', [44, 0, 38], Math.PI, 102) // the newer shooter, middle
      addBot(g.w, 'B', [50, 0, 44], Math.PI, 103) // nearest, never a shooter
      g.w.state.tick = 160
      setup(g)
      g.call()
      return g.br.target
    }
    expect(target((g) => { g.hit(101, 100); g.hit(102, 150) })).toBe(102)
    expect(target((g) => { g.hit(101, 150); g.hit(102, 150) })).toBe(102) // a tie on the tick: the last entry
    expect(target((g) => { g.hit(101, 100); g.hit(102, 150); g.w.state.bots.find((b) => b.id === 102)!.alive = false })).toBe(103)
    expect(target((g) => { g.hit(101, 100); g.hit(1, 150) })).toBe(103)
  })
  it('no turn on the shooter when the guard is beyond the leash, when he is sprinting, or when the player is dead', () => {
    const turned = (at: Vec3, setup: (g: ReturnType<typeof world>) => void = () => {}) => {
      const g = world(at, { weapon: 'p10' })
      addBot(g.w, 'B', [at[0] - 30, 0, at[2]], 0, 101) // west, beyond the P-10's reach: a look only
      g.w.state.tick = 100
      g.hit(101, 100)
      setup(g)
      return turn(g)
    }
    expect(turned([50, 0, 56])).toBeGreaterThan(0) // the control
    expect(turned([50, 0, 64])).toBeLessThanOrEqual(0) // 14 m from the player
    expect(turned([44, 0, 59])).toBeLessThan(0) // 8 m+ from his spot inside the leash: sprinting, he looks along his walk
    expect(turned([50, 0, 56], (g) => bury(g.w.state.player))).toBe(0) // the player dead: he keeps his yaw
  })
  it('no turn on the shooter when the guard is 14 m from the player even if he does not sprint (hit within 1 s)', () => {
    // Beyond the leash he always wants to sprint, so "not sprinting" is the state of a bot that sprinted to his old spot (he is within 3 m of it, kept 30 ticks) while the player moved 14 m away.
    const g = lookWorld()
    g.hit(101, 100)
    expect(turn(g)).toBeGreaterThan(0) // the control: within the leash the threat turns him
    g.guard.lastDamageTick = 100
    g.guard.sprinting = true
    g.w.state.player.pos = [50, 0, 39] // 14.1 m from the guard at (52,0,53)
    expect(turn(g)).toBe(0)
  })
  it('not at his guard spot (beyond `BOT.holdDist`) means no back-watch, and a player speed of exactly 0.5 m/s is not "still"', () => {
    const away = world([58, 0, 55]) // 6.3 m from his spot, no sprint
    expect(turn(away)).toBeGreaterThan(0) // walks west: his walk direction, not the watch (which is negative)
    const still = (speed: number) => {
      const g = world([52, 0, 53])
      g.call()
      g.w.state.player.vel = [speed, 0, 0]
      return turn(g)
    }
    expect(still(0.49)).toBeLessThan(0)
    expect(still(0.5)).toBe(0)
  })
  it('the leash boundary: standing on the 12 m boundary for 120 ticks with the same enemy in view, the reaction time is paid once (`target` and `engageStart` are kept across the GUARD flips of the 12.5 m ticks; beyond the leash he goes to GUARD at once, BL-32 grace does not apply)', () => {
    const g = world([50, 0, 62])
    addBot(g.w, 'B', [50, 0, 30], Math.PI, 101)
    const starts = new Set<number>()
    const states = new Set<string>()
    for (let i = 0; i < 120; i++) {
      g.w.state.tick++
      g.guard.pos = [50, 0, i % 2 === 0 ? 61.5 : 62.5] // 11.5 m and 12.5 m from the player
      brain(g.w.state, g.w.brains, 100, g.w.map)
      states.add(g.br.state)
      expect(g.br.target, `tick ${i}`).toBe(101)
      starts.add(g.br.engageStart)
    }
    expect([...states].sort()).toEqual(['ENGAGE', 'GUARD'])
    expect(starts.size).toBe(1)
  })
  it('where the player stops, the bodyguard at his guard spot looks at the back angle: the player at yaw 0 and still, the guard on his right at his spot, no enemy: after 120 ticks the guard\'s yaw is -135 degrees (within 5 degrees); on the left +135', () => {
    const right = world([52, 0, 53])
    right.go(120)
    expect(Math.abs(wrap(right.guard.yaw + rad(135)))).toBeLessThan(rad(5))
    const map = { ...arena(), waypoints: [{ id: 0, pos: [48, 0, 53] as Vec3 }] } // his spot snaps to the player's left
    const left = world([48, 0, 53], { map })
    left.go(120)
    expect(Math.abs(wrap(left.guard.yaw - rad(135)))).toBeLessThan(rad(5))
  })
  it('while the player walks, the bodyguard does not take the back angle: with the player moving at 4.5 m/s he faces his movement direction (or keeps his yaw), not the back angle; while sprinting he looks along his walk direction', () => {
    const walking = world([52, 0, 53])
    walking.call()
    walking.w.state.player.vel = [0, 0, -4.5]
    expect(turn(walking)).toBe(0) // at his spot: keeps his yaw
    const moving = world([58, 0, 55])
    moving.w.state.player.vel = [0, 0, -4.5]
    expect(turn(moving)).toBeGreaterThan(0) // walks toward his spot (west): turns left
    const sprint = world([44, 0, 59], { yaw: yawTo([44, 0, 59], [52, 0, 53]) }) // already looking along his walk to the spot
    expect(Math.abs(turn(sprint))).toBeLessThan(1e-9) // the back angle would turn him right
  })
  it('with the player dead he keeps his yaw and does not watch the back', () => {
    const g = world([52, 0, 53])
    bury(g.w.state.player)
    g.go(120)
    expect(g.guard.yaw).toBe(0)
  })
  it('GUARD with the new rules (reach, threat, back-watch) draws no random number: the bot RNG state is equal before and after a GUARD tick with a threat and a back angle; the draw count of ENGAGE per tick is the same as for a normal bot', () => {
    const g = lookWorld()
    g.hit(101, 100)
    const rng = g.w.brains.rng
    g.call() // a threat look
    g.w.state.bots.find((b) => b.id === 101)!.alive = false
    g.call() // the back angle
    expect(g.w.brains.rng).toBe(rng)

    const drawn = (guardian: boolean) => {
      const w = botWorld(arena(), { bots: false })
      const bot = guardian ? addGuard(w, [50, 0, 56]) : addBot(w, 'A', [50, 0, 56], 0, 100)
      bot.lastDamageTick = -100
      addBot(w, 'B', [50, 0, 30], Math.PI, 101)
      for (let i = 0; i < 60; i++) step(w.state, { 100: brain(w.state, w.brains, 100, w.map) }, w.map)
      return w.brains.rng
    }
    expect(drawn(true)).toBe(drawn(false))
  })
  it('the bodyguard\'s brain has no new field: the JSON round trip and the key list of a fresh guard brain equal those of a ROAM bot', () => {
    const g = lookWorld()
    g.hit(101, 100)
    g.go(30)
    const fresh = newBrain('x', [0, 0, 0])
    expect(Object.keys(g.br).sort()).toEqual(Object.keys(fresh).sort())
    expect(Object.keys(newBrain('y', [0, 0, 0], 'GUARD')).sort()).toEqual(Object.keys(fresh).sort())
    expect(JSON.parse(JSON.stringify(g.br))).toEqual(g.br)
  })
})
