// BL-106: the seam masks, the ground-contact grid and the trim mesh. Pure functions of the map, so no renderer is needed.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import longshoreSnapshot from '../../maps/longshore.boxes.json'
import saltworksSnapshot from '../../maps/saltworks.boxes.json'
import { longshore } from '../map/longshore'
import type { MapBox, MapData } from '../map/map'
import { saltworks } from '../map/saltworks'
import { filesUnder, isTest, read, rel } from '../testing/files'
import { stubTextures } from '../testing/scenes'
import { buildTrims, contactGrid, seamMasks, type TrimBox } from './detail'
import { buildScene } from './scene'

const bothMaps: [string, MapData][] = [['Saltworks', saltworks], ['Longshore', longshore]]
const box = (min: [number, number, number], max: [number, number, number]): MapBox => ({ min, max, material: 'concrete' })
const popcount = (n: number): number => n.toString(2).replace(/0/g, '').length

describe('flush faces (BL-106)', () => {
  it('flush faces: two stacked boxes, two side-by-side boxes and a gap of 0.9 mm set the right bits of aSeam, a gap of 1.1 mm and of 2 mm and a corner-only contact set none, and on Saltworks 57 of 93 boxes (117 faces) and on Longshore 436 of 511 (1,308 faces) have a flush face', () => {
    // bit 2 * axis + (sign > 0): the +y face of the lower box is bit 3, the -y face of the upper box is bit 2
    expect(seamMasks([box([0, 0, 0], [2, 1, 2]), box([0, 1, 0], [2, 2, 2])])).toEqual([1 << 3, 1 << 2])
    expect(seamMasks([box([0, 0, 0], [2, 1, 2]), box([2, 0, 0], [4, 1, 2])])).toEqual([1 << 1, 1 << 0])
    expect(seamMasks([box([0, 0, 0], [2, 1, 2]), box([0, 0, 2], [2, 1, 4])])).toEqual([1 << 5, 1 << 4])
    expect(seamMasks([box([0, 0, 0], [2, 1, 2]), box([2.0009, 0, 0], [4, 1, 2])]), 'a gap of 0.9 mm is flush').toEqual([1 << 1, 1 << 0])
    expect(seamMasks([box([0, 0, 0], [2, 1, 2]), box([2.0011, 0, 0], [4, 1, 2])]), 'a gap of 1.1 mm is not').toEqual([0, 0])
    expect(seamMasks([box([0, 0, 0], [2, 1, 2]), box([2.002, 0, 0], [4, 1, 2])]), 'a gap of 2 mm is not').toEqual([0, 0])
    expect(seamMasks([box([0, 0, 0], [2, 2, 2]), box([2, 2, 2], [4, 4, 4])]), 'a corner touch is not').toEqual([0, 0])
    // an edge touch (overlap along one axis only) is not either
    expect(seamMasks([box([0, 0, 0], [2, 2, 2]), box([2, 2, 0], [4, 4, 2])])).toEqual([0, 0])
    const count = (m: MapData): { boxes: number; faces: number } => {
      const masks = seamMasks(m.boxes)
      return { boxes: masks.filter((x) => x !== 0).length, faces: masks.reduce((s, x) => s + popcount(x), 0) }
    }
    expect(saltworks.boxes).toHaveLength(93)
    expect(count(saltworks)).toEqual({ boxes: 57, faces: 117 })
    expect(longshore.boxes).toHaveLength(511)
    expect(count(longshore)).toEqual({ boxes: 436, faces: 1308 })
  })
})

describe('the contact grid (BL-106)', () => {
  it('the contact grid has 1200 x 900 cells on Longshore and 800 x 600 on Saltworks, is 1 in `footprint` inside every ground-touching box footprint (the grid before the blur), and on a one-wall fixture (a map with bounds (0, 0, 0) to (30, 10, 30) and one concrete box `min (10, 0, 10)`, `max (16, 3, 10.3)`) `value` in the cell that holds the point (13, 10.3 + d) reads 0.49 for d = 0.05 m, 0.38 for 0.25 m, 0.22 for 0.5 m and 0 for 1.0 m and more (each within 0.03; computed with the reference algorithm, `specs/reference/world-prototype.js:201-218`, so the factor `c = 1 - 0.9 value` is 0.558, 0.656, 0.804 and 1.0; the Longshore numbers above were read at a real wall foot and differ at 0.5 m: 0.753)', () => {
    for (const [name, m, w, h] of [['Longshore', longshore, 1200, 900], ['Saltworks', saltworks, 800, 600]] as const) {
      const g = contactGrid(m)
      expect([g.w, g.h], name).toEqual([w, h])
      expect(g.footprint).toHaveLength(w * h)
      expect(g.value).toHaveLength(w * h)
      expect(g.data).toHaveLength(w * h)
      expect(g.rect).toEqual([m.bounds.min[0], m.bounds.min[2], w * 0.1, h * 0.1])
      let checked = 0
      for (const b of m.boxes) {
        if (b.material === 'water' || b.material === 'glass' || b.min[1] > 0.4) continue
        // every cell whose centre is inside the box's footprint is 1
        for (let z = Math.ceil((b.min[2] - m.bounds.min[2]) / 0.1 - 0.5); (z + 0.5) * 0.1 + m.bounds.min[2] < b.max[2]; z++) {
          for (let x = Math.ceil((b.min[0] - m.bounds.min[0]) / 0.1 - 0.5); (x + 0.5) * 0.1 + m.bounds.min[0] < b.max[0]; x++) {
            expect(g.footprint[z * w + x], `${name} cell ${x},${z}`).toBe(1)
            checked++
          }
        }
      }
      expect(checked, `${name} cells checked`).toBeGreaterThan(1000)
      expect(g.value.reduce((a, b) => Math.max(a, b), 0)).toBeLessThanOrEqual(1)
    }
    const fixture = {
      id: 'wall',
      bounds: { min: [0, 0, 0], max: [30, 10, 30] },
      materials: ['concrete'],
      boxes: [{ min: [10, 0, 10], max: [16, 3, 10.3], material: 'concrete' }],
      spawns: [], waypoints: [], edges: [], coverPoints: [], capturePoints: [],
    } as unknown as MapData
    const g = contactGrid(fixture)
    const at = (x: number, z: number): number => g.value[Math.floor(z / 0.1) * g.w + Math.floor(x / 0.1)]!
    for (const [d, want] of [[0.05, 0.49], [0.25, 0.38], [0.5, 0.22], [1.0, 0], [1.5, 0], [3.0, 0]] as const) {
      expect(Math.abs(at(13, 10.3 + d) - want), `d = ${d}: ${at(13, 10.3 + d)}`).toBeLessThanOrEqual(0.03)
      expect(Math.abs(1 - 0.9 * at(13, 10.3 + d) - (1 - 0.9 * want)), `factor c at d = ${d}`).toBeLessThanOrEqual(0.03)
    }
    expect(g.data[Math.floor(10.35 / 0.1) * g.w + 130]).toBe(Math.round(at(13, 10.35) * 255))
  })

  it('a water box and a glass box that touch the ground leave their cells at 0 in `footprint` and `value`, and a concrete box of the same size marks its cells (water and glass excluded)', () => {
    const grid = (material: string): ReturnType<typeof contactGrid> => contactGrid({
      id: 'x',
      bounds: { min: [0, 0, 0], max: [10, 10, 10] },
      materials: [material],
      boxes: [{ min: [4, 0, 4], max: [6, 1, 6], material }],
      spawns: [], waypoints: [], edges: [], coverPoints: [], capturePoints: [],
    } as unknown as MapData)
    const mid = 50 * 100 + 50 // the cell at (5, 5)
    for (const material of ['water', 'glass']) {
      const g = grid(material)
      expect(g.footprint[mid], material).toBe(0)
      expect(g.value[mid], material).toBe(0)
      expect(g.footprint.reduce((a, b) => a + b, 0), `${material} footprint cells`).toBe(0)
    }
    expect(grid('concrete').footprint[mid], 'concrete control').toBe(1)
  })
})

describe('trims (BL-106)', () => {
  const count = (kinds: TrimBox[]): Record<string, number> => {
    const out: Record<string, number> = {}
    for (const k of kinds) out[k.kind] = (out[k.kind] ?? 0) + 1
    return out
  }
  const triangles = (m: MapData): number => buildTrims(m).geometry.index!.count / 3

  it('trims: buildTrims gives on Longshore 904 boxes by kind (240 windowFrame, 72 doorFrame, 72 plinth, 24 cornice, 248 casting, 248 bar) and 6 floor quads, and on Saltworks 176 (88 castings, 88 bars) and no floor; at most 12,000 and 2,400 triangles; one mesh, castShadow false, receiveShadow true, not in boxInstances', () => {
    expect(count(buildTrims(longshore).kinds)).toEqual({ windowFrame: 240, doorFrame: 72, plinth: 72, cornice: 24, casting: 248, bar: 248, floor: 6 })
    expect(count(buildTrims(saltworks).kinds)).toEqual({ casting: 88, bar: 88 })
    expect(triangles(longshore)).toBe(904 * 12 + 6 * 2)
    expect(triangles(saltworks)).toBe(176 * 12)
    expect(triangles(longshore)).toBeLessThanOrEqual(12_000)
    expect(triangles(saltworks)).toBeLessThanOrEqual(2_400)
    for (const [name, m] of bothMaps) {
      const { scene, boxInstances } = buildScene(m, stubTextures())
      const trims = scene.children.filter((o) => o.userData.trim) as THREE.Mesh[]
      expect(trims, name).toHaveLength(1)
      expect(trims[0]!.isMesh).toBe(true)
      expect([trims[0]!.castShadow, trims[0]!.receiveShadow], name).toEqual([false, true])
      expect(boxInstances.some((i) => i.mesh === trims[0]), name).toBe(false)
    }
  })

  it('trim limits: no trim box has more than 25 vertices (24 in the build), the geometry has 21,720 vertices on Longshore (904 x 24 + 6 x 4) and 4,224 on Saltworks, at most 22,272, and its position, normal and colour arrays are at most 802,000 bytes (36 bytes per vertex; 22,272 x 36 = 801,792)', () => {
    for (const [name, m, vertices] of [['Longshore', longshore, 904 * 24 + 6 * 4], ['Saltworks', saltworks, 4224]] as const) {
      const { geometry, kinds } = buildTrims(m)
      expect(kinds.filter((k) => k.kind !== 'floor').length * 24 + kinds.filter((k) => k.kind === 'floor').length * 4, name).toBe(vertices)
      expect(geometry.getAttribute('position').count, name).toBe(vertices)
      expect(vertices).toBeLessThanOrEqual(22_272)
      expect(vertices / Math.max(1, kinds.length), `${name} vertices per trim box`).toBeLessThanOrEqual(25)
      const bytes = ['position', 'normal', 'color'].reduce((s, a) => s + (geometry.getAttribute(a).array as Float32Array).byteLength, 0)
      expect(bytes, name).toBe(vertices * 36)
      expect(bytes, name).toBeLessThanOrEqual(802_000)
    }
    expect(buildTrims(longshore).geometry.getAttribute('position').count).toBe(21_720)
  })

  /** The pinned sampler of rule 1 (and 2): on each axis `min`, `min + 0.05`, `min + 2 x 0.05` while below `max`, then `max`; the sample is the product of the axes. */
  const axisSamples = (lo: number, hi: number): number[] => {
    const out = [lo]
    for (let k = 1; lo + k * 0.05 < hi - 1e-9; k++) out.push(lo + k * 0.05)
    out.push(hi)
    return out
  }
  const forEachSample = (t: TrimBox, f: (p: [number, number, number]) => void): number => {
    const [xs, ys, zs] = [0, 1, 2].map((a) => axisSamples(t.min[a]!, t.max[a]!))
    for (const x of xs!) for (const y of ys!) for (const z of zs!) f([x, y, z])
    return xs!.length * ys!.length * zs!.length
  }
  const inside = (p: number[], lo: number[], hi: number[], grow: number): boolean => [0, 1, 2].every((a) => p[a]! >= lo[a]! - grow && p[a]! <= hi[a]! + grow)

  it('every trim is at most 5 cm out: each sampled point (the pinned sampler of rule 1: 390,800 points on Longshore and 24,640 on Saltworks) lies inside a non-glass map box grown by 0.05 + 1e-4 on each axis, on both maps; the cornice corner, 0.045 per axis, is the worst case of the kinds that are not the sill', () => {
    for (const [name, m, points] of [['Longshore', longshore, 390_800], ['Saltworks', saltworks, 24_640]] as const) {
      const solid = m.boxes.filter((b) => b.material !== 'glass')
      let n = 0
      const outside: string[] = []
      for (const t of buildTrims(m).kinds) {
        if (t.kind === 'floor') continue
        n += forEachSample(t, (p) => {
          if (!solid.some((b) => inside(p, b.min, b.max, 0.05 + 1e-4))) outside.push(`${t.kind} at ${p.map((v) => v.toFixed(3))}`)
        })
      }
      expect(outside.slice(0, 5), name).toEqual([])
      expect(n, `${name} sampled points`).toBe(points)
    }
  })

  it('no trim lies in a doorway, a window or a stair run: no sampled point is inside the clear volume of any doorways[], glass box or flights[] entry, on both maps', () => {
    for (const [name, m] of bothMaps) {
      const volumes: { what: string; lo: number[]; hi: number[] }[] = [
        ...m.boxes.filter((b) => b.material === 'glass').map((b) => ({ what: 'window', lo: b.min, hi: b.max })),
        ...(m.buildings ?? []).flatMap((bd) => bd.doorways.map((d) => ({ what: 'doorway', lo: [d.x0, 0, d.z0], hi: [d.x1, 2.4, d.z1] }))),
        ...(m.buildings ?? []).flatMap((bd) => bd.flights.map((f) => ({ what: 'stair run', lo: [f.x0, f.yBottom, f.z0], hi: [f.x1, f.yTop + 1.8, f.z1] }))),
      ]
      const hits: string[] = []
      for (const t of buildTrims(m).kinds) {
        if (t.kind === 'floor') continue
        forEachSample(t, (p) => {
          for (const v of volumes) if (inside(p, v.lo, v.hi, -1e-4)) hits.push(`${t.kind} in a ${v.what} at ${p.map((x) => x.toFixed(3))}`)
        })
      }
      expect(hits.slice(0, 5), name).toEqual([])
    }
    expect(longshore.buildings!.flatMap((b) => b.flights).length, 'Longshore has stair runs').toBeGreaterThan(0)
  })

  it('no trim is below bounds.min.y and every cornice\'s top is its building\'s roofY', () => {
    for (const [name, m] of bothMaps) {
      const { kinds } = buildTrims(m)
      for (const t of kinds) expect(t.min[1], `${name} ${t.kind}`).toBeGreaterThanOrEqual(m.bounds.min[1])
      const cornices = kinds.filter((k) => k.kind === 'cornice')
      expect(cornices).toHaveLength((m.buildings ?? []).length * 4)
      for (const c of cornices) {
        const owner = m.buildings!.find((b) => c.min[0] >= b.x0 - 0.05 - 1e-9 && c.max[0] <= b.x1 + 0.05 + 1e-9 && c.min[2] >= b.z0 - 0.05 - 1e-9 && c.max[2] <= b.z1 + 0.05 + 1e-9)
        expect(owner, `${name} a cornice belongs to a building`).toBeDefined()
        expect(c.max[1]).toBe(owner!.roofY)
      }
    }
  })

  it('the indoor floor: one up-facing quad per building at y = bounds.min.y, and the ground mesh covers none of any building\'s footprint (the summed area of ground triangles inside a footprint is 0); Saltworks keeps a plain ground plane', () => {
    const { geometry, kinds } = buildTrims(longshore)
    const floors = kinds.filter((k) => k.kind === 'floor')
    expect(floors).toHaveLength(longshore.buildings!.length)
    const pos = geometry.getAttribute('position')
    const nor = geometry.getAttribute('normal')
    floors.forEach((f, i) => {
      const b = longshore.buildings![i]!
      expect([f.min[0], f.min[2], f.max[0], f.max[2]]).toEqual([b.x0, b.z0, b.x1, b.z1])
      expect(f.min[1]).toBe(longshore.bounds.min[1])
      expect(f.max[1]).toBe(longshore.bounds.min[1])
      const first = geometry.getAttribute('position').count - 4 * (floors.length - i)
      for (let v = first; v < first + 4; v++) {
        expect(pos.getY(v)).toBe(longshore.bounds.min[1])
        expect([nor.getX(v), nor.getY(v), nor.getZ(v)]).toEqual([0, 1, 0])
      }
    })
    // the area of the ground triangles inside a footprint (each triangle clipped to the rectangle)
    const clipArea = (tri: [number, number][], r: { x0: number; z0: number; x1: number; z1: number }): number => {
      let poly = tri
      const planes: [number, number, number][] = [[1, 0, -r.x0], [-1, 0, r.x1], [0, 1, -r.z0], [0, -1, r.z1]] // a x + b z + c >= 0 is inside
      for (const [a, b, c] of planes) {
        const out: [number, number][] = []
        poly.forEach((p, i) => {
          const q = poly[(i + 1) % poly.length]!
          const [dp, dq] = [a * p[0] + b * p[1] + c, a * q[0] + b * q[1] + c]
          if (dp >= 0) out.push(p)
          if (dp >= 0 !== dq >= 0) out.push([p[0] + ((q[0] - p[0]) * dp) / (dp - dq), p[1] + ((q[1] - p[1]) * dp) / (dp - dq)])
        })
        poly = out
        if (poly.length === 0) return 0
      }
      return Math.abs(poly.reduce((s, p, i) => s + (p[0] * poly[(i + 1) % poly.length]![1] - poly[(i + 1) % poly.length]![0] * p[1]), 0)) / 2
    }
    const groundTriangles = (m: MapData): [number, number][][] => {
      const ground = buildScene(m, stubTextures()).scene.children.find((o) => o.userData.ground) as THREE.Mesh
      const g = ground.geometry
      const p = g.getAttribute('position')
      const idx = g.index!
      const out: [number, number][][] = []
      for (let i = 0; i < idx.count; i += 3) out.push([0, 1, 2].map((k) => [p.getX(idx.getX(i + k)), p.getZ(idx.getX(i + k))] as [number, number]))
      return out
    }
    const tris = groundTriangles(longshore)
    for (const b of longshore.buildings!) expect(tris.reduce((s, t) => s + clipArea(t, b), 0), `building ${b.id}`).toBeCloseTo(0, 9)
    const area = (t: [number, number][]): number => Math.abs((t[1]![0] - t[0]![0]) * (t[2]![1] - t[0]![1]) - (t[2]![0] - t[0]![0]) * (t[1]![1] - t[0]![1])) / 2
    const { min, max } = longshore.bounds
    const footprints = longshore.buildings!.reduce((s, b) => s + (b.x1 - b.x0) * (b.z1 - b.z0), 0)
    expect(tris.reduce((s, t) => s + area(t), 0), 'the ground is the whole map minus the footprints').toBeCloseTo((max[0] - min[0]) * (max[2] - min[2]) - footprints, 6)
    const plain = groundTriangles(saltworks)
    expect(plain, 'one quad').toHaveLength(2)
    expect(plain.reduce((s, t) => s + area(t), 0)).toBeCloseTo(80 * 60, 6)
  })

  it('building a textured scene leaves map.boxes unchanged (JSON before and after equal, and equal to the committed snapshots), adds no entry to boxInstances, and src/sim imports nothing from src/render', () => {
    for (const [name, m, snapshot] of [['Saltworks', saltworks, saltworksSnapshot], ['Longshore', longshore, longshoreSnapshot]] as const) {
      const before = JSON.stringify(m.boxes)
      const { boxInstances, scene } = buildScene(m, stubTextures())
      expect(JSON.stringify(m.boxes), name).toBe(before)
      expect(m.boxes.map((b, id) => ({ id, min: b.min, max: b.max, material: b.material })), name).toEqual(snapshot)
      expect(boxInstances, name).toHaveLength(m.boxes.length)
      const meshes = new Set<THREE.Object3D>(boxInstances.map((i) => i.mesh))
      expect(meshes.size, 'one InstancedMesh per material').toBe(6)
      expect([...meshes].every((o) => (o as THREE.InstancedMesh).isInstancedMesh)).toBe(true)
      expect(scene.children.filter((o) => o.userData.trim).every((o) => !meshes.has(o))).toBe(true)
    }
    const bad = filesUnder('src/sim', /\.ts$/).filter((f) => !isTest(f)).filter((f) => /from\s+['"][^'"]*\/render\//.test(read(f)))
    expect(bad.map(rel)).toEqual([])
  })
})
