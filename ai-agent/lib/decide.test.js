import { describe, expect, it } from 'vitest'
import { decide, nearestVisibleEnemy, newMemory } from './decide.js'
import { bfsPath, buildNav, nearestWaypoint, segmentClear } from './geom.js'
import { floorOf, loadMap } from './maps.js'

const wall = { min: [-5, 0, -22], max: [5, 5, -20] }
const map = (boxes = []) => ({
  boxes,
  waypoints: [
    { id: 1, pos: [0, 0, 0] },
    { id: 2, pos: [0, 0, -10] },
    { id: 3, pos: [0, 0, -30] },
    { id: 4, pos: [30, 0, 0] },
  ],
  edges: [[1, 2], [2, 3], [1, 4]],
})
const player = (over = {}) => ({ id: 1, team: 'A', pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, hp: 100, alive: true, weapon: 'kestrel', mag: 30, stance: 'stand', sprinting: false, ads: false, ...over })
const bot = (id, pos, over = {}) => ({ id, team: 'B', pos, alive: true, hp: 100, state: 'ROAM', ...over })
const view = (p, bots) => ({ player: p, bots })
const aimTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]))

describe('geometry', () => {
  it('segmentClear is blocked by a box between the points and clear around it', () => {
    expect(segmentClear([wall], [0, 1, -10], [0, 1, -30])).toBe(false)
    expect(segmentClear([wall], [20, 1, -10], [20, 1, -30])).toBe(true)
    expect(segmentClear([wall], [0, 6, -10], [0, 6, -30])).toBe(true) // over the top
    expect(segmentClear([], [0, 0, 0], [1, 1, 1])).toBe(true)
  })
  it('bfsPath gives the fewest hops, [] when unreachable and one node for from = to', () => {
    const nav = buildNav(map())
    expect(bfsPath(nav, 1, 3)).toEqual([1, 2, 3])
    expect(bfsPath(nav, 4, 3)).toEqual([4, 1, 2, 3])
    expect(bfsPath(nav, 1, 1)).toEqual([1])
    const split = buildNav({ ...map(), edges: [[1, 2]] })
    expect(bfsPath(split, 1, 3)).toEqual([])
  })
  it('nearestWaypoint prefers one in line of sight', () => {
    const nav = buildNav(map([{ min: [-1, 0, -3], max: [1, 5, -2] }]))
    expect(nearestWaypoint(nav, [0, 0, -5])).toBe(2) // 5 m away and clear
    expect(nearestWaypoint(buildNav(map()), [0, 0, -4])).toBe(1)
  })
  it('nearestWaypoint skips a waypoint on another level', () => {
    const upstairs = buildNav({ boxes: [], waypoints: [{ id: 1, pos: [0, 3.4, 0] }, { id: 2, pos: [0, 0, -8] }], edges: [[1, 2]] })
    expect(nearestWaypoint(upstairs, [0, 0, -1])).toBe(2) // waypoint 1 is 1 m away flat but a floor up
    expect(nearestWaypoint(upstairs, [0, 3.4, -1])).toBe(1)
    expect(nearestWaypoint(upstairs, [0, 0.9, -1])).toBe(2) // 0.9 m is still the same level
    const lone = buildNav({ boxes: [], waypoints: [{ id: 1, pos: [0, 3.4, 0] }, { id: 2, pos: [0, 6.8, -2] }], edges: [] })
    expect(nearestWaypoint(lone, [0, 0, -1])).toBe(1) // nothing on the level: the nearest by 3D distance
  })
})

describe('nearestVisibleEnemy', () => {
  it('returns the nearest enemy in line of sight within range and ignores teammates, the dead and walled-off enemies', () => {
    const p = player()
    const bots = [bot(2, [0, 0, -40]), bot(3, [0, 0, -15], { team: 'A' }), bot(4, [0, 0, -12], { alive: false }), bot(5, [0, 0, -30])]
    expect(nearestVisibleEnemy(p, bots, [])?.bot.id).toBe(5)
    expect(nearestVisibleEnemy(p, bots, [wall])?.bot.id).toBeUndefined() // 30 m and 40 m are behind the wall
    expect(nearestVisibleEnemy(p, [bot(6, [0, 0, -90])], [])).toBeNull() // out of range
  })
})

describe('decide with an enemy in sight', () => {
  const nav = buildNav(map())
  it('aims at the enemy within a few degrees', () => {
    const want = aimTo([0, 1.65, 0], [10, 1.1, -20])
    const { input } = decide(view(player({ yaw: want }), [bot(2, [10, 0, -20])]), newMemory(1), nav)
    expect(Math.abs(input.yaw - want)).toBeLessThan(3 * (Math.PI / 180))
    expect(input.pitch).toBeLessThan(0.05)
  })
  it('turns at a limited rate: a target 90 degrees away takes several decisions, and no shot until it is on target', () => {
    const mem = newMemory(1)
    const foe = bot(2, [-30, 0, 0]) // due west: yaw +90 degrees
    let yaw = 0
    const fired = []
    for (let i = 0; i < 12; i++) {
      const { input } = decide(view(player({ yaw }), [foe]), mem, nav)
      expect(Math.abs(input.yaw - yaw)).toBeLessThanOrEqual(25 * (Math.PI / 180) + 1e-9)
      yaw = input.yaw
      fired.push(input.buttons.fire)
    }
    expect(Math.abs(yaw - Math.PI / 2)).toBeLessThan(5 * (Math.PI / 180))
    expect(fired.slice(0, 3)).toEqual([false, false, false])
    expect(fired.some(Boolean)).toBe(true)
  })
  it('waits about 0.3 s after a new target appears before firing, and again for the next target', () => {
    const mem = newMemory(1)
    const ahead = (id) => [bot(id, [0, 0, -20])]
    const fire = (id) => decide(view(player(), ahead(id)), mem, nav).input.buttons.fire
    expect([fire(2), fire(2), fire(2), fire(2)]).toEqual([false, false, false, true])
    expect(fire(3)).toBe(false) // a different bot: the clock restarts
  })
  it('fires in bursts with pauses, never the whole time', () => {
    const mem = newMemory(2)
    const p = player()
    const fire = Array.from({ length: 60 }, () => decide(view(p, [bot(2, [0, 0, -12])]), mem, nav).input.buttons.fire)
    expect(fire.filter(Boolean).length).toBeGreaterThan(20)
    expect(fire.filter((f) => !f).length).toBeGreaterThan(10)
    const longest = fire.join(',').split(',false').reduce((m, run) => Math.max(m, run.split(',').filter((x) => x === 'true').length), 0)
    expect(longest).toBeLessThanOrEqual(8)
  })
  it('aims down sights beyond 15 m and fires from the hip closer', () => {
    expect(decide(view(player(), [bot(2, [0, 0, -30])]), newMemory(1), nav).input.buttons.ads).toBe(true)
    expect(decide(view(player(), [bot(2, [0, 0, -10])]), newMemory(1), nav).input.buttons.ads).toBe(false)
  })
  it('reloads with an empty magazine instead of firing', () => {
    const { input, names } = decide(view(player({ mag: 0 }), [bot(2, [0, 0, -12])]), newMemory(1), nav)
    expect(input.buttons.reload).toBe(true)
    expect(input.buttons.fire).toBe(false)
    expect(names).toContain('reload')
  })
  it('closes in when far, backs off when near, strafes either way', () => {
    expect(decide(view(player(), [bot(2, [0, 0, -40])]), newMemory(1), nav).input.moveZ).toBe(1)
    expect(decide(view(player(), [bot(2, [0, 0, -5])]), newMemory(1), nav).input.moveZ).toBe(-1)
    const mem = newMemory(3)
    const moves = new Set(Array.from({ length: 80 }, () => decide(view(player(), [bot(2, [0, 0, -15])]), mem, nav).input.moveX))
    expect(moves).toEqual(new Set([-1, 1]))
  })
})

describe('decide with no enemy in sight', () => {
  const nav = buildNav(map())
  it('walks forward toward a waypoint and pulses sprint when not sprinting', () => {
    const { input } = decide(view(player(), []), newMemory(1), nav)
    expect(input.moveZ).toBe(1)
    expect(input.buttons.sprintToggle).toBe(true)
    expect(input.buttons.fire).toBe(false)
    const sprinting = decide(view(player({ sprinting: true, vel: [0, 0, -6.5] }), []), newMemory(1), nav)
    expect(sprinting.input.buttons.sprintToggle).toBe(false)
    expect(sprinting.names).toContain('sprint')
  })
  it('turns toward the next waypoint of its path', () => {
    const mem = newMemory(1)
    mem.goal = 3
    mem.path = [2, 3]
    const { input } = decide(view(player({ pos: [0, 0, -3], yaw: 1 }), []), mem, nav)
    expect(input.yaw).toBeCloseTo(0, 5) // waypoint 2 is due north
  })
  it('reloads when the magazine is low', () => {
    const { input } = decide(view(player({ mag: 5 }), []), newMemory(1), nav)
    expect(input.buttons.reload).toBe(true)
    expect(input.buttons.sprintToggle).toBe(false)
  })
  it('jumps and slides now and then while sprinting', () => {
    const mem = newMemory(4)
    const fast = player({ sprinting: true, vel: [0, 0, -6.5] })
    const out = Array.from({ length: 400 }, () => decide(view(fast, []), mem, nav).input.buttons)
    expect(out.filter((b) => b.jump).length).toBeGreaterThan(2)
    expect(out.filter((b) => b.crouch).length).toBeGreaterThan(1)
  })
  it('gets unstuck: after standing still it jumps and strafes', () => {
    const mem = newMemory(5)
    let last
    for (let i = 0; i < 12; i++) last = decide(view(player(), []), mem, nav)
    expect(last.input.buttons.jump).toBe(true)
    expect(Math.abs(last.input.moveX)).toBe(1)
  })
})

describe('decide on Longshore (BL-97)', () => {
  it("the robot's route on Longshore reaches a waypoint on floor 3", () => {
    const longshore = loadMap('longshore')
    const nav = buildNav(longshore)
    const start = nearestWaypoint(nav, longshore.spawns.find((s) => s.team === 'A').pos)
    const goal = [...nav.pos].find(([id, pos]) => floorOf(pos[1]) === 3 && bfsPath(nav, start, id).length > 0)?.[0]
    expect(goal, 'a floor-3 waypoint reachable over the edges').toBeDefined()
    const path = bfsPath(nav, start, goal)
    // walk it as the robot would: standing on each waypoint of the path, decide() drops that waypoint and heads for the next
    const mem = newMemory(1)
    mem.goal = goal
    mem.path = [...path]
    for (const id of path) {
      if (mem.path.length === 0) break // the whole rest was within 1.2 m and on the level: arrived
      const { input } = decide(view(player({ pos: nav.pos.get(id) }), []), mem, nav)
      // waypoints closer than 1.2 m on the same level are dropped together, so the rest is a suffix of the path that starts after this one
      expect(path.slice(path.length - mem.path.length)).toEqual(mem.path)
      expect(mem.path.includes(id), `after reaching waypoint ${id}`).toBe(false)
      if (mem.path.length > 0) expect(Number.isFinite(input.yaw)).toBe(true)
    }
    expect(mem.path, 'the whole route was walked').toEqual([])
    expect(Math.max(...path.map((id) => nav.pos.get(id)[1]))).toBeGreaterThanOrEqual(2 * 3.4)
  })
  it('a waypoint on the floor above the player is not reached by standing under it', () => {
    const nav = buildNav({ boxes: [], waypoints: [{ id: 1, pos: [0, 3.4, 0] }, { id: 2, pos: [0, 3.4, -10] }], edges: [[1, 2]] })
    const mem = newMemory(1)
    mem.goal = 2
    mem.path = [1, 2]
    decide(view(player({ pos: [0, 0, 0] }), []), mem, nav)
    expect(mem.path).toEqual([1, 2])
  })
})

describe('decide in general', () => {
  const nav = buildNav(map())
  it('a dead player gets an idle input and no action names', () => {
    const { input, names } = decide(view(player({ alive: false }), [bot(2, [0, 0, -10])]), newMemory(1), nav)
    expect(Object.values(input.buttons).some(Boolean)).toBe(false)
    expect(input.moveX).toBe(0)
    expect(input.moveZ).toBe(0)
    expect(names).toEqual([])
  })
  it('the same seed gives the same decisions', () => {
    const run = (seed) => {
      const mem = newMemory(seed)
      return Array.from({ length: 50 }, (_, i) => JSON.stringify(decide(view(player({ pos: [i * 0.3, 0, 0] }), [bot(2, [0, 0, -20])]), mem, nav).input))
    }
    expect(run(7)).toEqual(run(7))
    expect(run(7)).not.toEqual(run(8))
  })
  it('every input sets every button it uses, so act() never leaves one held by accident', () => {
    const { input } = decide(view(player(), []), newMemory(1), nav)
    expect(Object.keys(input.buttons).sort()).toEqual(['ads', 'crouch', 'fire', 'jump', 'reload', 'sprintToggle'])
  })
})
