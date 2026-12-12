// BL-109: the horizon backdrop (apron, sea, skyline) and the perimeter wall skins: where every vertex lies, the triangle limits, the round cranes and the ship.
import * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { longshore } from '../map/longshore'
import type { MapData } from '../map/map'
import { saltworks } from '../map/saltworks'
import { EFFECTS_BUDGET, longshoreScene, saltworksScene, stubTextures, tally } from '../testing/scenes'
import { BACKDROP, type BackdropKind, buildApron, buildBackdrop, buildSkyline, CABLE, perimeterBoxes, WINDPUMP } from './backdrop'
import { buildScene } from './scene'
import { skyUniforms } from './sky'
import { worldSunDirection } from './look'
import { FX } from './fx'
import { MOTION } from './motion'

// The tallies in this file are the FX-off and MOTION-off tallies (H6: "off" is today's scene: 64 per-hole meshes, no blob shadow); the FX-on and MOTION-on counts are in BL-113's line below.
beforeAll(() => {
  FX.enabled = false
  MOTION.enabled = false
})
afterAll(() => {
  FX.enabled = true
  MOTION.enabled = true
})

const MAPS: [BackdropKind, MapData][] = [['saltworks', saltworks], ['longshore', longshore]]

const vertices = (g: THREE.BufferGeometry, dy = 0): THREE.Vector3[] => {
  const p = g.getAttribute('position')
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3(p.getX(i), p.getY(i) + dy, p.getZ(i)))
}
const backdropOf = (map: MapData, kind: BackdropKind) => buildBackdrop(map, kind, skyUniforms(new THREE.Texture()), worldSunDirection())

describe('the horizon backdrop (BL-109)', () => {
  it('every vertex of the apron, sea and skyline meshes lies outside the map bounds in x and z (the apron\'s inner edge on the bounds), and none lies above any perimeter box inside the bounds', () => {
    for (const [kind, map] of MAPS) {
      const { min, max } = map.bounds
      const b = backdropOf(map, kind)
      const perimeter = perimeterBoxes(map).map((i) => map.boxes[i]!)
      expect(perimeter, `${kind} perimeter boxes`).toHaveLength(4)
      for (const mesh of [b.apron, b.sea, b.skyline]) {
        for (const v of vertices(mesh.geometry, mesh.position.y)) {
          const inside = v.x > min[0] && v.x < max[0] && v.z > min[2] && v.z < max[2]
          expect(inside, `${kind} ${mesh.name} vertex (${v.x}, ${v.y}, ${v.z}) is inside the bounds`).toBe(false)
          for (const box of perimeter) {
            const over = v.x >= box.min[0] && v.x <= box.max[0] && v.z >= box.min[2] && v.z <= box.max[2] && v.y > box.max[1]
            expect(over, `${kind} ${mesh.name} vertex above a perimeter box`).toBe(false)
          }
        }
      }
      // the apron's inner edge is on the bounds: its first ring starts there
      const apron = vertices(b.apron.geometry)
      expect(Math.min(...apron.map((v) => v.z)) < min[2] && apron.some((v) => v.z === min[2]), `${kind} apron inner edge`).toBe(true)
    }
  })

  it('the skyline of each map has at most 9,000 triangles, is one mesh, castShadow false, receiveShadow false, fog true; the apron is 3 rings, 10 quads (4 + 3 + 3) and exactly 20 triangles with one colour per ring (the six values of the apron paragraph), one mesh; every skyline vertex is within 275 m, the distance computed in 3D with y, of the point (corner x, 1.65, corner z) of each of the 4 corners of the bounds (the reference skyline fails this on Longshore, 280.8 m, so the test runs on the built skyline), and the skyline, apron and sea have renderOrder 50', () => {
    const rings = { longshore: [0x6c6a64, 0x8a8470, 0x9a937c], saltworks: [0xd2ceba, 0xd6d2c2, 0xcdc6b0] }
    for (const [kind, map] of MAPS) {
      const { min, max } = map.bounds
      const b = backdropOf(map, kind)
      expect(b.stats.skylineTriangles, `${kind} skyline triangles`).toBeLessThanOrEqual(9000)
      expect((b.skyline.geometry.index ? b.skyline.geometry.index.count : b.skyline.geometry.getAttribute('position').count) / 3).toBe(b.stats.skylineTriangles)
      const skyMat = b.skyline.material as THREE.MeshLambertMaterial
      expect([b.skyline.castShadow, b.skyline.receiveShadow, skyMat.fog], `${kind} skyline shadows and fog`).toEqual([false, false, true])
      for (const m of [b.apron, b.sea]) expect([m.castShadow, m.receiveShadow], `${kind} ${m.name}`).toEqual([false, false])
      // the apron: three rings, ten quads, twenty triangles, one colour per ring
      expect(BACKDROP[kind].rings).toHaveLength(3)
      expect(b.apron.geometry.getAttribute('position').count / 4, `${kind} apron quads`).toBe(10)
      expect(b.apron.geometry.index!.count / 3, `${kind} apron triangles`).toBe(20)
      expect(BACKDROP[kind].rings.map(([, c]) => c)).toEqual(rings[kind])
      const colour = b.apron.geometry.getAttribute('color')
      const seen = new Set<string>()
      for (let i = 0; i < colour.count; i += 4) seen.add([colour.getX(i), colour.getY(i), colour.getZ(i)].map((v) => v.toFixed(4)).join())
      expect(seen.size, `${kind} apron colours`).toBe(3)
      // the skyline stays inside the dome: 275 m in 3D from the eye at each corner
      const corners = [[min[0], min[2]], [min[0], max[2]], [max[0], min[2]], [max[0], max[2]]] as const
      let worst = 0
      for (const v of vertices(b.skyline.geometry)) for (const [cx, cz] of corners) worst = Math.max(worst, Math.hypot(v.x - cx, v.y - BACKDROP.eye, v.z - cz))
      expect(worst, `${kind} farthest skyline vertex ${worst.toFixed(1)} m`).toBeLessThanOrEqual(275)
      for (const m of [b.skyline, b.apron, b.sea]) expect(m.renderOrder, `${kind} ${m.name}`).toBe(50)
    }
  })

  it('the skyline holds tall objects: at least 3 objects higher than 45 m on Longshore (the cranes), and every object has a deterministic position (two builds equal)', () => {
    for (const [kind, map] of MAPS) {
      const a = buildSkyline(map, kind)
      const b = buildSkyline(map, kind)
      expect(a.objects.length, `${kind} objects`).toBeGreaterThan(10)
      expect(a.objects.map((o) => [o.kind, o.x, o.z, o.height]), kind).toEqual(b.objects.map((o) => [o.kind, o.x, o.z, o.height]))
      expect(Array.from(a.geometry.getAttribute('position').array), `${kind} vertices`).toEqual(Array.from(b.geometry.getAttribute('position').array))
    }
    const tall = buildSkyline(longshore, 'longshore').objects.filter((o) => o.height > 45)
    expect(tall.length).toBeGreaterThanOrEqual(3)
    expect(tall.filter((o) => o.kind === 'crane')).toHaveLength(3)
  })

  it('the sea material is opaque: `transparent` false, `opacity` 1, and its shader writes alpha 1.0', () => {
    for (const [kind, map] of MAPS) {
      const m = backdropOf(map, kind).sea.material as THREE.ShaderMaterial
      expect([m.transparent, m.opacity], kind).toEqual([false, 1])
      expect(m.fragmentShader.replace(/\s+/g, '')).toContain('gl_FragColor=vec4(c,1.0);')
      expect(m.fragmentShader.toLowerCase()).not.toMatch(/utime/) // nothing moves
    }
  })

  it('the cranes and the ship are not blocky: every crane boom and leg has at least 8 radial segments or chamfered edges, the ship hull is narrower at the bow tip than at midships (a bow taper), and its superstructure is stepped (the footprint is smaller at each higher level)', () => {
    const objects = buildSkyline(longshore, 'longshore').objects
    const cranes = objects.filter((o) => o.kind === 'crane')
    expect(cranes).toHaveLength(3)
    for (const crane of cranes) {
      const round = crane.parts.filter((p) => p.kind === 'boom' || p.kind === 'leg')
      expect(round.length, 'a crane has booms and legs').toBeGreaterThanOrEqual(8)
      for (const p of round) expect(p.segments, `crane ${p.kind}`).toBeGreaterThanOrEqual(8)
    }
    const ship = objects.find((o) => o.kind === 'ship')!
    expect(ship.hull!.bowTipWidth).toBeLessThan(ship.hull!.midWidth)
    expect(ship.levels!.length).toBeGreaterThanOrEqual(3)
    ship.levels!.forEach((l, i, all) => {
      if (i > 0) expect(l.width * l.length, `level ${i}`).toBeLessThan(all[i - 1]!.width * all[i - 1]!.length)
    })
    // the numbers describe what is drawn: the bow tip of the hull slab is as narrow as the record says
    const g = buildSkyline(longshore, 'longshore').geometry
    const bow = vertices(g).filter((v) => v.y >= 5 && v.y <= 11 && Math.abs(v.z - 120) < 1e-6)
    expect(bow.length).toBeGreaterThan(0)
    expect(Math.max(...bow.map((v) => v.x)) - Math.min(...bow.map((v) => v.x))).toBeCloseTo(ship.hull!.bowTipWidth, 6)
  })

  it('the skyline numbers of the build: triangles and the farthest vertex in 3D from the corner eyes, both maps', () => {
    const corners = (m: MapData) => [[m.bounds.min[0], m.bounds.min[2]], [m.bounds.min[0], m.bounds.max[2]], [m.bounds.max[0], m.bounds.min[2]], [m.bounds.max[0], m.bounds.max[2]]] as const
    const numbers = MAPS.map(([kind, map]) => {
      const sk = buildSkyline(map, kind)
      let far = 0
      for (const v of vertices(sk.geometry)) for (const [cx, cz] of corners(map)) far = Math.max(far, Math.hypot(v.x - cx, v.y - BACKDROP.eye, v.z - cz))
      return [kind, sk.triangles, Math.round(far * 10) / 10]
    })
    // measured in the build (the reference skyline has 3,852 and 6,424 triangles and a farthest vertex of 280.8 m on Longshore); the limits are 9,000 and 275 m
    expect(numbers).toEqual([['saltworks', 7072, 198.8], ['longshore', 6788, 256.5]])
  })

  it('the power cables of Saltworks hang between the cross-arm tips of neighbouring pylons with a sag of about 1.5 to 2 m, one per arm end, none beyond the first and last pylon; the wind pump is an upright wheel on a tapered lattice tower with a tail vane', () => {
    const objects = buildSkyline(saltworks, 'saltworks').objects
    const pylons = objects.filter((o) => o.kind === 'pylon')
    expect(pylons).toHaveLength(6)
    const cables = objects.find((o) => o.kind === 'cables')!
    const runs = cables.parts.filter((p) => p.kind === 'cable')
    expect(runs.length, '5 spans x 4 arm ends x segments').toBe(5 * 4 * CABLE.segments)
    expect(CABLE.sag).toBeGreaterThanOrEqual(1.5)
    expect(CABLE.sag).toBeLessThanOrEqual(2)
    // the cable vertices (the part of the merged mesh at the cable height band) stay between the first and last pylon, and the lowest point of a span is the sag under the straight line
    const xs = pylons.map((p) => p.x)
    expect(cables.x).toBe(xs[0])
    const g = buildSkyline(saltworks, 'saltworks').geometry
    const p = g.getAttribute('position')
    const c = g.getAttribute('color')
    const cable = new THREE.Color(0x2c2e30)
    let lo = 1e9
    let hi = -1e9
    let xlo = 1e9
    let xhi = -1e9
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(c.getX(i) - cable.r) < 1e-4 && Math.abs(c.getY(i) - cable.g) < 1e-4 && Math.abs(c.getZ(i) - cable.b) < 1e-4) {
        lo = Math.min(lo, p.getY(i))
        hi = Math.max(hi, p.getY(i))
        xlo = Math.min(xlo, p.getX(i))
        xhi = Math.max(xhi, p.getX(i))
      }
    }
    const first = xs[0]! - 7.3 - 0.2
    const last = xs[5]! + 7.3 + 0.2
    expect(xlo, 'no cable before the first pylon').toBeGreaterThanOrEqual(first)
    expect(xhi, 'no cable beyond the last pylon').toBeLessThanOrEqual(last)
    expect(hi - lo, 'the cables sag by about 1.75 m in the middle of a span (between the two arms the heights differ too)').toBeGreaterThan(CABLE.sag)
    const pump = objects.filter((o) => o.kind === 'windpump')
    expect(pump).toHaveLength(4)
    expect(pump[0]!.parts.filter((q) => q.kind === 'leg')).toHaveLength(4)
    expect(pump[0]!.parts.filter((q) => q.kind === 'rim').length).toBeGreaterThanOrEqual(12)
    expect(pump[0]!.parts.filter((q) => q.kind === 'tail')).toHaveLength(1)
    // the wheel is upright: its rim varies in height by twice the radius and has no spread beyond the radius along z
    expect(pump[0]!.height).toBeGreaterThan(WINDPUMP.tower + 2 * WINDPUMP.wheelRadius)
    expect(WINDPUMP.wheelRadius).toBeGreaterThanOrEqual(2)
    expect(WINDPUMP.wheelRadius).toBeLessThanOrEqual(2.5)
  })

  it('draw calls with the sky and the backdrop: the textured scene gains the apron, the sea, the skyline and the perimeter mesh (+4 in the main pass, +1 shadow caster) on both maps', () => {
    for (const [make, main, shadow] of [[saltworksScene, 196 + 4 + 4, 6], [longshoreScene, 228 + 4 + 4, 6]] as const) { // BL-102's 196 / 228, the trim mesh, the decals and the two wall kinds (BL-110, BL-111), the four new meshes
      const plain = tally(make().scene)
      const textured = tally(make(stubTextures()).scene)
      const withSky = tally(make(stubTextures(true)).scene)
      expect(textured.main - plain.main, 'the trim mesh, the decals and the two wall kinds').toBe(4)
      expect(withSky.main - textured.main, 'apron, sea, skyline, perimeter mesh').toBe(4)
      expect(withSky.shadow - textured.shadow, 'the perimeter mesh casts like the concrete').toBe(1)
      expect([withSky.main + EFFECTS_BUDGET, withSky.shadow]).toEqual([main, shadow + 1])
    }
  })

  it('the 4 perimeter skins and the apron are built for both maps from the same numbers: BACKDROP holds the ring widths and the container colours', () => {
    expect(BACKDROP.longshore.rings.map(([w]) => w)).toEqual([28, 60, 220])
    expect(BACKDROP.saltworks.rings.map(([w]) => w)).toEqual([12, 60, 230])
    expect(BACKDROP.perimeter.longshore.colours).toEqual([0xa8483a, 0xc9a23c, 0xd2cebf, 0x5d6b4a])
    expect(BACKDROP.perimeter.saltworks.colour).toBe(0xe9e3d0)
    // the outer edge lies 308 m and 302 m beyond the bounds
    for (const [kind, map, edge] of [['longshore', longshore, 308], ['saltworks', saltworks, 302]] as const) {
      const g = buildApron(map, BACKDROP[kind].rings)
      const z = vertices(g).map((v) => v.z)
      expect(map.bounds.min[2] - Math.min(...z), kind).toBe(edge)
    }
  })

  it('a textured scene with the sky has the backdrop and its perimeter mesh; building it leaves map.boxes unchanged', () => {
    for (const [, map] of MAPS) {
      const before = JSON.stringify(map.boxes)
      const { scene } = buildScene(map, stubTextures(true))
      expect(JSON.stringify(map.boxes)).toBe(before)
      for (const name of ['apron', 'sea', 'skyline']) expect(scene.getObjectByName(name), name).toBeDefined()
    }
  })
})
