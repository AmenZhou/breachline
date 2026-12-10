import { readFileSync } from 'node:fs'
import { Box3, Matrix4, type MeshLambertMaterial, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import longshoreSnapshot from '../../maps/longshore.boxes.json'
import snapshot from '../../maps/saltworks.boxes.json'
import raw from '../../maps/saltworks.json'
import { build } from '../../scripts/build-longshore.mjs'
import { LOOK } from '../render/look'
import { buildScene } from '../render/scene'
import { actorBox } from '../sim/movement'
import { segmentClear } from '../sim/raycast'
import { floorOf } from '../sim/selectors'
import { createActor } from '../sim/state'
import { BODY, MOVE, WORLD } from '../sim/tuning'
import { arena, sim } from '../testing/helpers'
import { stubTextures } from '../testing/scenes'
import { MAPS, parseMapParam } from './index'
import { longshore } from './longshore'
import { type MapData, type Vec3, validateMap } from './map'
import { saltworks as map } from './saltworks'

const eye = (p: Vec3): Vec3 => [p[0], p[1] + BODY.eyeStand, p[2]]
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2])
const clone = () => structuredClone(raw) as unknown as Record<string, unknown>

function components(m: MapData): Map<number, number> {
  const adj = new Map(m.waypoints.map((w) => [w.id, [] as number[]]))
  for (const [a, b] of m.edges) {
    adj.get(a)!.push(b)
    adj.get(b)!.push(a)
  }
  const comp = new Map<number, number>()
  let next = 0
  for (const w of m.waypoints) {
    if (comp.has(w.id)) continue
    const stack = [w.id]
    comp.set(w.id, next)
    while (stack.length) for (const n of adj.get(stack.pop()!)!) if (!comp.has(n)) (comp.set(n, next), stack.push(n))
    next++
  }
  return comp
}

describe('map format (BL-9)', () => {
  it('saltworks.json parses and has boxes, spawns, waypoints, edges, cover points, capture points', () => {
    expect(validateMap(raw)).toBeTruthy()
    for (const key of ['boxes', 'spawns', 'waypoints', 'edges', 'coverPoints', 'capturePoints'] as const) expect(map[key].length).toBeGreaterThan(0)
  })
  it('invalid map (missing key, min > max, unknown material, edge to a missing waypoint) is rejected with a clear error', () => {
    const missing = clone()
    delete missing.spawns
    expect(() => validateMap(missing)).toThrow(/missing key "spawns"/)
    const flipped = clone() as { boxes: { min: number[]; max: number[] }[] }
    flipped.boxes[0]!.min[0] = flipped.boxes[0]!.max[0]! + 1
    expect(() => validateMap(flipped)).toThrow(/box 0 has min > max/)
    const material = clone() as { boxes: { material: string }[] }
    material.boxes[3]!.material = 'lava'
    expect(() => validateMap(material)).toThrow(/box 3 has unknown material "lava"/)
    const edge = clone() as { edges: number[][] }
    edge.edges.push([0, 99999])
    expect(() => validateMap(edge)).toThrow(/missing waypoint/)
  })
  it('a map with a bad building entry (missing number, no flights array) is rejected', () => {
    const ok = { ...clone(), buildings: [{ id: 0, x0: 0, z0: 0, x1: 5, z1: 5, floors: 2, roofY: 6.8, doorways: [], flights: [], windows: [] }] }
    expect(validateMap(ok)).toBeTruthy()
    const noNumber = structuredClone(ok) as unknown as { buildings: Record<string, unknown>[] }
    delete noNumber.buildings[0]!.x1
    expect(() => validateMap(noNumber)).toThrow(/building 0 needs a numeric x1/)
    const noFlights = structuredClone(ok) as unknown as { buildings: Record<string, unknown>[] }
    delete noFlights.buildings[0]!.flights
    expect(() => validateMap(noFlights)).toThrow(/building 0 needs a flights array/)
  })
  it('minimums hold: 6 spawns per team, 30 waypoints, 12 cover points, 3 capture points (C8)', () => {
    for (const team of ['A', 'B']) expect(map.spawns.filter((s) => s.team === team).length).toBeGreaterThanOrEqual(6)
    expect(map.waypoints.length).toBeGreaterThanOrEqual(30)
    expect(map.coverPoints.length).toBeGreaterThanOrEqual(12)
    expect(map.capturePoints.map((p) => p.id)).toEqual(['A', 'B', 'C'])
    for (const p of map.capturePoints) expect(p.radius).toBe(4)
  })
  it('each spawn has a clear line of sight to its nearest waypoint', () => {
    for (const s of map.spawns) {
      const nearest = map.waypoints.reduce((best, w) => (dist(w.pos, s.pos) < dist(best.pos, s.pos) ? w : best))
      expect(segmentClear(map.boxes, eye(s.pos), nearest.pos), `spawn at ${s.pos}`).toBe(true)
    }
  })
  it('a spawn cannot be seen from the neighbouring spawn of its row: a divider wall stands between them (BL-44, BL-50)', () => {
    for (const team of ['A', 'B']) {
      const row = map.spawns.filter((s) => s.team === team).sort((a, b) => a.pos[0] - b.pos[0])
      for (let i = 0; i + 1 < row.length; i++) {
        const [a, b] = [row[i]!, row[i + 1]!]
        expect(segmentClear(map.boxes, eye(a.pos), eye(b.pos)), `${team} spawns at x ${a.pos[0]} and ${b.pos[0]}`).toBe(false)
      }
    }
  })
  it('every cover point and every capture point has a waypoint with a clear solid line (glass blocks it)', () => {
    for (const p of [...map.coverPoints, ...map.capturePoints]) {
      expect(map.waypoints.some((w) => segmentClear(map.boxes, eye(p.pos), w.pos, 'solid')), `point at ${p.pos}`).toBe(true)
    }
  })
  it('every edge is walkable: clear at knee height and at eye height', () => {
    const at = (p: Vec3, y: number): Vec3 => [p[0], y, p[2]]
    const pos = new Map(map.waypoints.map((w) => [w.id, w.pos]))
    for (const [a, b] of map.edges) {
      for (const y of [0.4, BODY.eyeStand]) expect(segmentClear(map.boxes, at(pos.get(a)!, y), at(pos.get(b)!, y)), `edge ${a}-${b} at ${y}`).toBe(true)
    }
  })
  it('collision boxes and render boxes are built from the same list', () => {
    // for buildScene(map) and for the textured scene (BL-105): box i keeps its bounds, and the trim mesh of BL-106 is not a box instance
    for (const textures of [null, stubTextures()]) {
      const { boxInstances, scene } = buildScene(map, textures)
      expect(boxInstances.length).toBe(map.boxes.length)
      boxInstances.forEach((inst, i) => {
        // instance i is the unit cube placed on box i by its instance matrix (BL-9, BL-88)
        const b = new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5)).applyMatrix4(inst.mesh.getMatrixAt(inst.instanceId, new Matrix4()))
        const box = map.boxes[i]!
        expect(inst.boxIndex).toBe(i)
        // the instance matrix is stored as float32, so compare to 4 decimals
        b.min.toArray().forEach((v, k) => expect(v).toBeCloseTo(box.min[k]!, 4))
        b.max.toArray().forEach((v, k) => expect(v).toBeCloseTo(box.max[k]!, 4))
      })
      const trims = scene.children.filter((o) => o.userData.trim)
      expect(trims).toHaveLength(textures ? 1 : 0)
      for (const t of trims) expect(boxInstances.some((inst) => inst.mesh === t)).toBe(false)
    }
  })
  it('the ground is the solid plane y = bounds.min.y, every box is solid whatever its material, and actors are clamped inside bounds (C8)', () => {
    const high = arena()
    high.bounds.min[1] = 2
    const s = sim(high)
    s.state.player.pos[1] = 9
    s.state.player.grounded = false
    s.tick(120)
    expect(s.state.player.pos[1]).toBe(2)

    const water = sim(arena([{ min: [0, 0, 44], max: [100, 3, 46], material: 'water' }]))
    water.tick(120, { moveZ: 1 })
    expect(water.state.player.pos[2]).toBeGreaterThanOrEqual(46 + BODY.width / 2 - 1e-6)

    const edge = sim(arena())
    edge.tick(1200, { moveX: 1 })
    expect(edge.state.player.pos[0]).toBeCloseTo(100 - BODY.width / 2, 9)
    expect(actorBox(createActor(1, 'A', edge.state.player.pos, 0)).max[0]).toBeLessThanOrEqual(100 + 1e-9)
  })
  it('collision boxes equal the committed snapshot maps/saltworks.boxes.json (C8)', () => {
    expect(map.boxes.map((b, id) => ({ id, min: b.min, max: b.max, material: b.material }))).toEqual(snapshot)
  })
})

describe('glass boxes (BL-85)', () => {
  const glassBox = { min: [48, 1, 44], max: [52, 2.4, 45], material: 'glass' }
  it('a map with a glass box parses; an unknown material is still rejected; a box whose material is missing from the map\'s own materials list is rejected', () => {
    const ok = clone() as { boxes: unknown[] }
    ok.boxes.push(glassBox)
    expect(validateMap(ok)).toBeTruthy()
    expect((raw as { materials: string[] }).materials).toContain('glass') // the file lists glass
    const unknown = clone() as { boxes: unknown[] }
    unknown.boxes.push({ ...glassBox, material: 'lava' })
    expect(() => validateMap(unknown)).toThrow(/unknown material "lava"/)
    const unlisted = clone() as { materials: string[]; boxes: unknown[] }
    unlisted.materials = unlisted.materials.filter((m) => m !== 'glass')
    unlisted.boxes = unlisted.boxes.filter((b) => (b as { material: string }).material !== 'glass')
    unlisted.boxes.push(glassBox)
    expect(() => validateMap(unlisted)).toThrow(/unknown material "glass"/)
  })
  it('the player cannot walk or slide into a glass box', () => {
    const s = sim(arena([{ min: [0, 1, 44], max: [100, 2.4, 46], material: 'glass' }]))
    s.tick(120, { moveZ: 1 })
    expect(s.state.player.pos[2]).toBeGreaterThanOrEqual(46 + BODY.width / 2 - 1e-6)
    const side = sim(arena([{ min: [44, 1, 0], max: [46, 2.4, 100], material: 'glass' }]))
    side.tick(120, { moveX: -1 })
    expect(side.state.player.pos[0]).toBeGreaterThanOrEqual(46 + BODY.width / 2 - 1e-6)
  })
  it('a glass box has one visual (one instance, BL-88) with matching bounds, drawn with the glass colour `LOOK.palette.glass` (0xbfeeea, BL-102), transparent on and opacity 0.3', () => {
    const { boxInstances } = buildScene(map)
    const glass = boxInstances.filter((i) => i.material === 'glass')
    expect(glass).toHaveLength(8)
    expect(new Set(glass.map((i) => i.mesh)).size).toBe(1) // one InstancedMesh for all glass
    for (const inst of glass) {
      const b = new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5)).applyMatrix4(inst.mesh.getMatrixAt(inst.instanceId, new Matrix4()))
      b.min.toArray().forEach((v, k) => expect(v).toBeCloseTo(map.boxes[inst.boxIndex]!.min[k]!, 4))
      b.max.toArray().forEach((v, k) => expect(v).toBeCloseTo(map.boxes[inst.boxIndex]!.max[k]!, 4))
    }
    const mat = glass[0]!.mesh.material as MeshLambertMaterial
    expect(mat.color.getHex()).toBe(LOOK.palette.glass)
    expect(LOOK.palette.glass).toBe(0xbfeeea)
    expect(mat.transparent).toBe(true)
    expect(mat.opacity).toBe(0.3)
  })
})

describe('Saltworks windows (BL-87)', () => {
  const OLD_WALLS = [
    [[26, 0, 16], [37, 5, 17]], [[43, 0, 16], [54, 5, 17]], [[26, 0, 43], [37, 5, 44]], [[43, 0, 43], [54, 5, 44]],
    [[26, 0, 16], [27, 5, 28]], [[26, 0, 32], [27, 5, 44]], [[53, 0, 16], [54, 5, 28]], [[53, 0, 32], [54, 5, 44]],
  ] as const
  const glass = map.boxes.filter((b) => b.material === 'glass')
  const vol = (b: { min: Vec3; max: Vec3 }) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2])
  it('saltworks.json lists glass in its materials and passes validateMap', () => {
    expect(raw.materials).toContain('glass')
    expect(validateMap(structuredClone(raw))).toBeTruthy()
    expect(map.boxes).toHaveLength(93)
  })
  it('saltworks has exactly 8 glass boxes, each 3.0 × 1.4 m with its bottom at y 1.0, all inside the warehouse walls (x 26 to 54, z 16 to 44)', () => {
    expect(glass).toHaveLength(8)
    for (const g of glass) {
      expect(g.min[1]).toBe(1)
      expect(g.max[1]).toBeCloseTo(2.4, 9)
      const [dx, dz] = [g.max[0] - g.min[0], g.max[2] - g.min[2]]
      expect(Math.max(dx, dz)).toBeCloseTo(3, 9)
      expect(g.min[0]).toBeGreaterThanOrEqual(26)
      expect(g.max[0]).toBeLessThanOrEqual(54)
      expect(g.min[2]).toBeGreaterThanOrEqual(16)
      expect(g.max[2]).toBeLessThanOrEqual(44)
    }
  })
  it('glass boxes are under 15% of all boxes, and the perimeter, lane, 51-to-60 wall and container boxes have none', () => {
    expect(glass.length / map.boxes.length).toBeLessThan(0.15)
    const ids = [0, 1, 2, 3, 11, 12, 13, ...Array.from({ length: 10 }, (_, i) => map.boxes.length - 10 + i)] // perimeter, lane walls, walls 51 to 60 (the last ten)
    for (const i of ids) expect(map.boxes[i]!.material, `box ${i}`).toBe('concrete')
    expect(map.boxes.filter((b) => b.material === 'container').length).toBe(11)
  })
  it('the union volume of the boxes of each windowed wall equals the old wall volume', () => {
    OLD_WALLS.forEach(([min, max], k) => {
      const pieces = map.boxes.slice(14 + 5 * k, 19 + 5 * k) // below-sill, left, glass, right, above-header
      expect(pieces.map((p) => p.material)).toEqual(['concrete', 'concrete', 'glass', 'concrete', 'concrete'])
      const whole = { min: [0, 1, 2].map((a) => Math.min(...pieces.map((p) => p.min[a]!))) as Vec3, max: [0, 1, 2].map((a) => Math.max(...pieces.map((p) => p.max[a]!))) as Vec3 }
      expect(whole).toEqual({ min, max })
      // the pieces do not overlap, so their volumes add up to the bounding volume
      expect(pieces.reduce((sum, p) => sum + vol(p), 0)).toBeCloseTo(vol({ min: min as unknown as Vec3, max: max as unknown as Vec3 }), 9)
    })
  })
  it('every spawn and waypoint is still reachable from every other along the edges', () => {
    expect(new Set(components(map).values()).size).toBe(1)
  })
  it('minimums of C8 still hold', () => {
    for (const team of ['A', 'B']) expect(map.spawns.filter((s) => s.team === team).length).toBeGreaterThanOrEqual(6)
    expect(map.waypoints.length).toBeGreaterThanOrEqual(30)
    expect(map.coverPoints.length).toBeGreaterThanOrEqual(12)
    expect(map.capturePoints.map((p) => p.id)).toEqual(['A', 'B', 'C'])
  })
  it('the cover points are unchanged except {25,0,22}, which is now {24,0,22}, and none is within 1.5 m of a glass box', () => {
    expect(map.coverPoints.map((c) => c.pos)).toEqual([
      [13.5, 0, 20], [18, 0, 28], [15, 0, 34], [18, 0, 44], [11.5, 0, 12], [16, 0, 48], [24, 0, 22], [36, 0, 22], [40, 0, 26.2],
      [40, 0, 33.8], [31.5, 0, 30], [46.6, 0, 30], [67, 0, 15.8], [68, 0, 22], [61.5, 0, 33], [66, 0, 40], [71, 0, 36], [66, 0, 44],
    ])
  })
  it('no cover point is within 1.5 m of a glass box, measured as the xz distance from the point to the box footprint, on any side', () => {
    // runs on every bundled map; only glass boxes whose y range overlaps the cover point's y to y + 2.4 count (BL-86)
    for (const m of Object.values(MAPS)) {
      for (const c of m.coverPoints) {
        for (const g of m.boxes.filter((b) => b.material === 'glass' && b.min[1] < c.pos[1] + 2.4 && b.max[1] > c.pos[1])) {
          const dx = Math.max(g.min[0] - c.pos[0], 0, c.pos[0] - g.max[0])
          const dz = Math.max(g.min[2] - c.pos[2], 0, c.pos[2] - g.max[2])
          expect(Math.hypot(dx, dz), `${m.id} cover at ${c.pos}`).toBeGreaterThanOrEqual(1.5)
        }
      }
    }
  })
})

describe('Saltworks (BL-10)', () => {
  it('saltworks bounds are 80 × 60 m', () => {
    expect(map.bounds.max[0] - map.bounds.min[0]).toBe(80)
    expect(map.bounds.max[2] - map.bounds.min[2]).toBe(60)
  })
  it('every team has 6 or more spawn points; there are 3 capture points A, B, C; fewer than 200 waypoints', () => {
    expect(map.spawns.filter((s) => s.team === 'A').length).toBeGreaterThanOrEqual(6)
    expect(map.spawns.filter((s) => s.team === 'B').length).toBeGreaterThanOrEqual(6)
    expect(map.capturePoints.length).toBe(3)
    expect(map.waypoints.length).toBeLessThan(200)
  })
  it('every spawn and waypoint is reachable from every other along the edges', () => {
    const comp = components(map)
    expect(new Set(comp.values()).size).toBe(1)
    for (const s of map.spawns) {
      const nearest = map.waypoints.reduce((best, w) => (dist(w.pos, s.pos) < dist(best.pos, s.pos) ? w : best))
      expect(comp.get(nearest.id)).toBe(0)
    }
  })
  it('a player can walk from the team A spawn into the map without leaving the bounds or entering a box', () => {
    const s = sim(map)
    s.tick(600, { moveZ: 1, yaw: 0.4 })
    const p = s.state.player.pos
    expect(p[0]).toBeGreaterThan(map.bounds.min[0])
    expect(p[2]).toBeGreaterThan(map.bounds.min[2])
    const box = actorBox(s.state.player)
    for (const b of map.boxes) {
      const inside = [0, 1, 2].every((i) => box.min[i]! < b.max[i]! - 1e-6 && box.max[i]! > b.min[i]! + 1e-6)
      expect(inside).toBe(false)
    }
  })
})

// ---- every bundled map (BL-9, C8) and Longshore (BL-92) ------------------------------------------------------------

const HALF = BODY.width / 2
const bundled: [MapData, unknown][] = [[map, snapshot], [longshore, longshoreSnapshot]]

/** The C8 support: highest box top under the body footprint at or below y + the step-up height; the ground counts. */
function topUnder(m: MapData, x: number, y: number, z: number): number {
  let top = m.bounds.min[1]
  for (const b of m.boxes) {
    if (b.min[0] < x + HALF - 1e-6 && b.max[0] > x - HALF + 1e-6 && b.min[2] < z + HALF - 1e-6 && b.max[2] > z - HALF + 1e-6 && b.max[1] <= y + MOVE.stepUp + 1e-9) top = Math.max(top, b.max[1])
  }
  return top
}

const floorsOf = (m: MapData): number[] => m.waypoints.map((w) => floorOf(w.pos[1]))
const byId = (m: MapData) => new Map(m.waypoints.map((w) => [w.id, w.pos]))
const overlap3 = (b: { min: number[]; max: number[] }, lo: number[], hi: number[]): boolean => [0, 1, 2].every((i) => b.min[i]! < hi[i]! - 1e-6 && b.max[i]! > lo[i]! + 1e-6)
/** Distance in plan between two rectangles [x0, z0, x1, z1] (0 when they touch or overlap). */
const gap = (a: number[], b: number[]): number => Math.hypot(Math.max(a[0]! - b[2]!, 0, b[0]! - a[2]!), Math.max(a[1]! - b[3]!, 0, b[1]! - a[3]!))

/** The shared checks of BL-9 and C8 for one map. */
function bundledChecks(m: MapData, golden: unknown): void {
  // the line ends 5 cm above the waypoint: on an upper floor the slab it stands on would otherwise block the ray at its end point
  const foot = (p: Vec3): Vec3 => [p[0], p[1] + 0.05, p[2]]
  for (const s of m.spawns) {
    const nearest = m.waypoints.reduce((best, w) => (dist(w.pos, s.pos) < dist(best.pos, s.pos) ? w : best))
    expect(segmentClear(m.boxes, eye(s.pos), foot(nearest.pos)), `${m.id} spawn at ${s.pos}`).toBe(true)
  }
  for (const p of [...m.coverPoints, ...m.capturePoints]) {
    expect(m.waypoints.some((w) => segmentClear(m.boxes, eye(p.pos), foot(w.pos), 'solid')), `${m.id} point at ${p.pos}`).toBe(true)
  }
  const pos = byId(m)
  for (const [a, b] of m.edges) {
    for (const off of [0.4, BODY.eyeStand]) {
      const [pa, pb] = [pos.get(a)!, pos.get(b)!]
      expect(segmentClear(m.boxes, [pa[0], pa[1] + off, pa[2]], [pb[0], pb[1] + off, pb[2]]), `${m.id} edge ${a}-${b} at +${off}`).toBe(true)
    }
  }
  for (const [i, b] of m.boxes.entries()) {
    for (let k = 0; k < 3; k++) expect(b.min[k]! >= m.bounds.min[k]! && b.max[k]! <= m.bounds.max[k]!, `${m.id} box ${i}`).toBe(true)
  }
  expect(m.boxes.map((b, id) => ({ id, min: b.min, max: b.max, material: b.material }))).toEqual(golden)
}

describe('every bundled map (BL-9, C8)', () => {
  it('every bundled map passes the same checks: a clear line from each spawn, cover point and capture point to a waypoint, every edge walkable at waypoint y + 0.4 m and y + 1.65 m interpolated along the edge, boxes inside the bounds, collision boxes equal the golden snapshot', () => {
    expect(Object.keys(MAPS)).toEqual(['saltworks', 'longshore'])
    for (const [m, golden] of bundled) bundledChecks(m, golden)
  })
  it('every bundled map: support along every edge every 0.25 m within ±0.35 m of the interpolated y, and every spawn, cover point and capture point stands on support within 0.05 m', () => {
    for (const [m] of bundled) {
      const pos = byId(m)
      for (const [a, b] of m.edges) {
        const [pa, pb] = [pos.get(a)!, pos.get(b)!]
        const n = Math.max(1, Math.ceil(Math.hypot(pb[0] - pa[0], pb[2] - pa[2]) / 0.25))
        for (let k = 0; k <= n; k++) {
          const [x, y, z] = [0, 1, 2].map((i) => pa[i]! + ((pb[i]! - pa[i]!) * k) / n)
          expect(Math.abs(topUnder(m, x!, y!, z!) - y!), `${m.id} edge ${a}-${b} sample ${k}`).toBeLessThanOrEqual(MOVE.stepUp + 1e-9)
        }
      }
      for (const p of [...m.spawns.map((s) => s.pos), ...m.coverPoints.map((c) => c.pos), ...m.capturePoints.map((c) => c.pos)]) {
        expect(Math.abs(topUnder(m, p[0], p[1], p[2]) - p[1]), `${m.id} point at ${p}`).toBeLessThanOrEqual(0.05)
      }
    }
  })
})

describe('Longshore (BL-92)', () => {
  const buildings = longshore.buildings!
  it('longshore.json parses, bounds are 120 x 90 m, and it has 8 spawns per team, 3 capture points, 250 waypoints, 60 cover points', () => {
    expect(longshore.id).toBe('longshore')
    expect([longshore.bounds.min, longshore.bounds.max]).toEqual([[0, 0, 0], [120, 14, 90]])
    for (const team of ['A', 'B']) expect(longshore.spawns.filter((s) => s.team === team).length).toBeGreaterThanOrEqual(8)
    expect(longshore.capturePoints.map((p) => p.id)).toEqual(['A', 'B', 'C'])
    for (const p of longshore.capturePoints) expect(p.radius).toBe(4)
    expect(longshore.waypoints.length).toBeGreaterThanOrEqual(250)
    expect(longshore.coverPoints.length).toBeGreaterThanOrEqual(60)
  })
  it('build() of scripts/build-longshore.mjs returns the same strings as maps/longshore.json and maps/longshore.boxes.json, byte for byte', () => {
    const { json, snapshot: snap } = build()
    expect(json).toBe(readFileSync(new URL('../../maps/longshore.json', import.meta.url), 'utf8'))
    expect(snap).toBe(readFileSync(new URL('../../maps/longshore.boxes.json', import.meta.url), 'utf8'))
  })
  it("longshore: no box outside a building's footprint but within 6 m of it has its top between roofY − 1.2 m and roofY, outer walls rise to the roof top, buildings are at least 6 m apart wall to wall, and the capture points are at y 0 at z 45", () => {
    for (const b of buildings) {
      expect(b.roofY).toBeCloseTo(b.floors * WORLD.floorHeight, 9)
      const rect = [b.x0, b.z0, b.x1, b.z1]
      for (const [i, box] of longshore.boxes.entries()) {
        const inside = box.min[0] >= b.x0 - 1e-9 && box.max[0] <= b.x1 + 1e-9 && box.min[2] >= b.z0 - 1e-9 && box.max[2] <= b.z1 + 1e-9
        if (inside || gap(rect, [box.min[0], box.min[2], box.max[0], box.max[2]]) > 6) continue
        const nearTop = box.max[1] >= b.roofY - 1.2 - 1e-9 && box.max[1] <= b.roofY + 1e-9
        expect(nearTop, `box ${i} near building ${b.id}`).toBe(false)
      }
      // outer walls: on each of the four sides some wall box reaches the roof top and none goes above it
      const sides = [
        (box: { min: Vec3; max: Vec3 }) => box.min[0] === b.x0 && box.max[0] < b.x0 + 0.5,
        (box: { min: Vec3; max: Vec3 }) => box.max[0] === b.x1 && box.min[0] > b.x1 - 0.5,
        (box: { min: Vec3; max: Vec3 }) => box.min[2] === b.z0 && box.max[2] < b.z0 + 0.5,
        (box: { min: Vec3; max: Vec3 }) => box.max[2] === b.z1 && box.min[2] > b.z1 - 0.5,
      ]
      for (const onSide of sides) {
        const ring = longshore.boxes.filter((box) => onSide(box) && box.min[0] >= b.x0 && box.max[0] <= b.x1 && box.min[2] >= b.z0 && box.max[2] <= b.z1)
        expect(Math.max(...ring.map((box) => box.max[1]))).toBe(b.roofY)
      }
      for (const o of buildings.filter((q) => q.id > b.id)) expect(gap(rect, [o.x0, o.z0, o.x1, o.z1]), `buildings ${b.id} and ${o.id}`).toBeGreaterThanOrEqual(6)
    }
    for (const c of longshore.capturePoints) expect([c.pos[1], c.pos[2]]).toEqual([0, 45])
    expect(longshore.capturePoints.map((c) => c.pos[0])).toEqual([25, 60, 95])
  })
  it('Longshore has fewer than 600 boxes and fewer than 600 waypoints', () => {
    expect(longshore.boxes.length).toBeLessThan(600)
    expect(longshore.waypoints.length).toBeLessThan(600)
  })
  it("longshore: team A's spawns lie within 12 m of the +z edge, team B's in the north band, at least 3 m apart, none above floor 1; waypoints at most 8 m apart along an edge; at least 20 % of the waypoints are on floor 2 or 3", () => {
    const zMax = longshore.bounds.max[2]
    for (const s of longshore.spawns) {
      if (s.team === 'A') expect(s.pos[2]).toBeGreaterThanOrEqual(zMax - 12)
      else expect(s.pos[2]).toBeLessThanOrEqual(12)
      expect(floorOf(s.pos[1])).toBe(1)
    }
    for (const team of ['A', 'B']) {
      const row = longshore.spawns.filter((s) => s.team === team)
      for (const [i, a] of row.entries()) for (const b of row.slice(i + 1)) expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2])).toBeGreaterThanOrEqual(3)
    }
    const pos = byId(longshore)
    for (const [a, b] of longshore.edges) {
      const [pa, pb] = [pos.get(a)!, pos.get(b)!]
      expect(Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]), `edge ${a}-${b}`).toBeLessThanOrEqual(8)
    }
    expect(floorsOf(longshore).filter((f) => f >= 2).length / longshore.waypoints.length).toBeGreaterThanOrEqual(0.2)
  })
  it('longshore: every waypoint and spawn is reachable from every spawn along the edges, including every floor of every building', () => {
    const comp = components(longshore)
    expect(new Set(comp.values()).size).toBe(1)
    for (const s of longshore.spawns) {
      const nearest = longshore.waypoints.reduce((best, w) => (dist(w.pos, s.pos) < dist(best.pos, s.pos) ? w : best))
      expect(comp.get(nearest.id)).toBe(0)
    }
    for (const b of buildings) {
      for (let k = 1; k <= b.floors; k++) {
        const there = longshore.waypoints.filter((w) => w.pos[0] > b.x0 && w.pos[0] < b.x1 && w.pos[2] > b.z0 && w.pos[2] < b.z1 && floorOf(w.pos[1]) === k)
        expect(there.length, `building ${b.id} floor ${k}`).toBeGreaterThan(0)
      }
    }
  })
  it('longshore: each building has 2 ground doorways whose box region is clear of map boxes from y 0 to 2.4, 2 flights for each floor step k (yBottom (k−1) × 3.4, yTop k × 3.4), and `windows` has an entry of at least 1 for every floor', () => {
    expect(buildings.length).toBeGreaterThanOrEqual(4)
    expect(buildings.filter((b) => b.floors === 3).length).toBeGreaterThanOrEqual(2)
    expect(buildings.filter((b) => b.floors === 2).length).toBeGreaterThanOrEqual(2)
    for (const b of buildings) {
      expect(Math.min(b.x1 - b.x0, b.z1 - b.z0), `building ${b.id} size`).toBeGreaterThanOrEqual(12)
      expect(Math.max(b.x1 - b.x0, b.z1 - b.z0)).toBeGreaterThanOrEqual(16)
      expect(b.doorways).toHaveLength(2)
      for (const d of b.doorways) {
        expect(longshore.boxes.filter((box) => overlap3(box, [d.x0, 0, d.z0], [d.x1, 2.4, d.z1])), `doorway of building ${b.id}`).toEqual([])
        expect(Math.max(d.x1 - d.x0, d.z1 - d.z0)).toBeCloseTo(2, 9)
      }
      expect(b.flights).toHaveLength(2 * (b.floors - 1))
      for (let k = 1; k < b.floors; k++) {
        const step = b.flights.filter((f) => Math.abs(f.yBottom - (k - 1) * WORLD.floorHeight) < 1e-9 && Math.abs(f.yTop - k * WORLD.floorHeight) < 1e-9)
        expect(step, `building ${b.id} floor step ${k}`).toHaveLength(2)
      }
      expect(b.windows).toHaveLength(b.floors)
      for (const n of b.windows) expect(n).toBeGreaterThanOrEqual(1)
    }
  })
  it('longshore: inside each flight footprint the box tops rise by at most MOVE.stepUp per riser, and no box lies between a tread top and tread top + 2.2 m except the treads and the slab the flight lands on', () => {
    const topAt = (x: number, z: number, limit: number): number => {
      let top = 0
      for (const b of longshore.boxes) if (b.min[0] < x && b.max[0] > x && b.min[2] < z && b.max[2] > z && b.max[1] <= limit + 1e-9) top = Math.max(top, b.max[1])
      return top
    }
    for (const b of buildings) {
      for (const f of b.flights) {
        const alongX = f.x1 - f.x0 > f.z1 - f.z0
        expect(Math.min(f.x1 - f.x0, f.z1 - f.z0)).toBeCloseTo(1.8, 9)
        expect(Math.max(f.x1 - f.x0, f.z1 - f.z0)).toBeCloseTo(3.6, 9)
        const [lo, hi] = alongX ? [f.x0, f.x1] : [f.z0, f.z1]
        for (const lateral of [-0.7, 0, 0.7]) {
          const mid = (alongX ? f.z0 + f.z1 : f.x0 + f.x1) / 2 + lateral
          const at = (u: number) => (alongX ? [u, mid] : [mid, u]) as [number, number]
          const us = [lo - 0.2, ...Array.from({ length: 9 }, (_, k) => lo + 0.2 + 0.4 * k), hi + 0.2]
          // the treads first (they tell which end is the bottom), then the floor at each end: the one it starts from and the one it lands on
          const treads = us.slice(1, -1).map((u) => topAt(...at(u), f.yTop))
          if (treads[0]! > treads.at(-1)!) (treads.reverse(), us.reverse())
          const tops = [topAt(...at(us[0]!), f.yBottom), ...treads, topAt(...at(us.at(-1)!), f.yTop)]
          expect(tops[0]).toBeCloseTo(f.yBottom, 9)
          expect(tops.at(-1)).toBeCloseTo(f.yTop, 9)
          for (let k = 1; k < tops.length; k++) {
            const rise = tops[k]! - tops[k - 1]!
            expect(rise, `building ${b.id} flight at ${f.x0},${f.z0} step ${k}`).toBeGreaterThan(0)
            expect(rise).toBeLessThanOrEqual(MOVE.stepUp + 1e-9)
          }
          for (let k = 1; k < us.length - 1; k++) {
            const [x, z] = at(us[k]!)
            const hit = longshore.boxes.filter((box) => box.min[0] < x && box.max[0] > x && box.min[2] < z && box.max[2] > z && box.min[1] < tops[k]! + 2.2 - 1e-6 && box.max[1] > tops[k]! + 1e-6)
            expect(hit, `headroom at ${x},${z}`).toEqual([])
          }
        }
      }
    }
  })
  it("longshore: at least 15 cover points lie on an upper floor, none within 1.5 m of a glass box (BL-87 rule; the glass rule is BL-86; only glass boxes whose y range overlaps the cover point's y to y + 2.4 m count)", () => {
    expect(longshore.coverPoints.filter((c) => floorOf(c.pos[1]) >= 2).length).toBeGreaterThanOrEqual(15)
    for (const c of longshore.coverPoints) {
      for (const g of longshore.boxes.filter((b) => b.material === 'glass' && b.min[1] < c.pos[1] + 2.4 && b.max[1] > c.pos[1])) {
        const dx = Math.max(g.min[0] - c.pos[0], 0, c.pos[0] - g.max[0])
        const dz = Math.max(g.min[2] - c.pos[2], 0, c.pos[2] - g.max[2])
        expect(Math.hypot(dx, dz), `cover at ${c.pos}`).toBeGreaterThanOrEqual(1.5)
      }
    }
  })
})

describe('choosing the map (BL-97)', () => {
  it('parseMapParam reads map=saltworks and map=longshore, anything else gives longshore', () => {
    expect(parseMapParam('?map=saltworks')).toBe('saltworks')
    expect(parseMapParam('?map=longshore')).toBe('longshore')
    expect(parseMapParam('?seed=1&map=saltworks')).toBe('saltworks')
    for (const s of ['', '?map=', '?map=zzz', '?map=../saltworks', '?map=Saltworks', '?seed=1']) expect(parseMapParam(s), s).toBe('longshore')
  })
})
