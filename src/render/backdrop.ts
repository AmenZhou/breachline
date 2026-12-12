// BL-109: everything outside the playable area. A flat apron of three rings round the bounds, a sea (Longshore) or lagoon (Saltworks) west of the quay,
// and a skyline ring (a container port on Longshore, a salt works on Saltworks) built in code as one merged mesh. Drawing only: every vertex lies beyond
// the map bounds, nothing here casts or receives a shadow, and nothing is placed above the perimeter walls inside the bounds. Original shapes; no names,
// numbers, flags or logos (BL-13).
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { MapData } from '../map/map'
import { LOOK } from './look'
import { SKY_GLSL } from './sky'

export type BackdropKind = 'longshore' | 'saltworks'
export const backdropKind = (map: MapData): BackdropKind | null => (map.id === 'longshore' || map.id === 'saltworks' ? map.id : null)

/** The numbers of the backdrop: ring widths (m, outwards from the bounds, one after the other) and colours, the sea and its colours, the skyline limits. */
export const BACKDROP = {
  /** The apron, the sea and the skyline are drawn before the sky dome (LOOK.world.renderOrder.dome), with the depth test on. */
  renderOrder: LOOK.world.renderOrder.backdrop,
  seaLevel: -0.4,
  /** Furthest the sea reaches beyond the bounds. */
  seaReach: 300,
  /** At most this many triangles in the skyline of one map (proposed). */
  maxSkylineTriangles: 9000,
  /** Every skyline vertex lies at most this far, in 3D, from the eye (height `eye`) at each corner of the bounds: the dome's radius 280 minus 5 m. */
  maxSkylineDistance: 275,
  eye: 1.65,
  longshore: { quay: 28, rings: [[28, 0x6c6a64], [60, 0x8a8470], [220, 0x9a937c]] as [number, number][], deep: 0x2a4a4e, shallow: 0x3b5b5c },
  saltworks: { quay: 12, rings: [[12, 0xd2ceba], [60, 0xd6d2c2], [230, 0xcdc6b0]] as [number, number][], deep: 0x3f6a67, shallow: 0x57807a },
  /** The perimeter skins (shader only): Longshore stacked containers in four muted colours, Saltworks whitewashed render. */
  perimeter: {
    longshore: { mode: 1 as const, colour: 0xffffff, colours: [0xa8483a, 0xc9a23c, 0xd2cebf, 0x5d6b4a] },
    saltworks: { mode: 2 as const, colour: 0xe9e3d0, colours: [] as number[] },
  },
}

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** The indices of the perimeter boxes: the concrete boxes that touch the bounds (the only boxes that do). */
export function perimeterBoxes(map: MapData): number[] {
  const { min, max } = map.bounds
  const out: number[] = []
  map.boxes.forEach((b, i) => {
    if (b.material === 'concrete' && (b.min[0] <= min[0] + 0.01 || b.max[0] >= max[0] - 0.01 || b.min[2] <= min[2] + 0.01 || b.max[2] >= max[2] - 0.01)) out.push(i)
  })
  return out
}

// ---- a small vertex-coloured mesh builder -------------------------------------------------------------------------------------------------

/** One part of an object: a round bar or leg (`segments` is its number of radial segments) or a box. Recorded so a test can read what was built. */
export interface SkylinePart {
  kind: string
  segments: number
}
/** One object of the skyline: where it stands, how high it is, and the parts that are named for the tests (crane legs and booms, ship hull and decks). */
export interface SkylineObject {
  kind: string
  x: number
  z: number
  height: number
  parts: SkylinePart[]
  /** Ship only: the planform width at midships and at the bow tip, and the footprint (width x length) of each superstructure level from the deck up. */
  hull?: { midWidth: number; bowTipWidth: number }
  levels?: { width: number; length: number }[]
}

const BAR_SEGMENTS = 8

class Builder {
  parts: THREE.BufferGeometry[] = []
  objects: SkylineObject[] = []
  private current: SkylineObject | null = null
  private first = 0

  /** Builds one object: everything added inside `fn` belongs to it (its height is the highest vertex of those parts). */
  object(kind: string, x: number, z: number, fn: (o: SkylineObject) => void): void {
    const o: SkylineObject = { kind, x, z, height: 0, parts: [] }
    this.current = o
    this.first = this.parts.length
    fn(o)
    let top = 0
    for (const g of this.parts.slice(this.first)) {
      g.computeBoundingBox()
      top = Math.max(top, g.boundingBox!.max.y)
    }
    o.height = top
    this.objects.push(o)
    this.current = null
  }
  private add(indexed: THREE.BufferGeometry, color: number, shade = 1): void {
    const geo = indexed.index ? indexed.toNonIndexed() : indexed // one kind of geometry, so they merge
    const c = new THREE.Color(color)
    const n = geo.getAttribute('position').count
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r * shade
      col[i * 3 + 1] = c.g * shade
      col[i * 3 + 2] = c.b * shade
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'color'].includes(k)) geo.deleteAttribute(k)
    this.parts.push(geo)
  }
  private place(geo: THREE.BufferGeometry, pos: THREE.Vector3, rotY = 0): void {
    geo.applyMatrix4(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(1, 1, 1)))
  }
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: number, rotY = 0, shade = 1): void {
    const g = new THREE.BoxGeometry(sx, sy, sz)
    this.place(g, new THREE.Vector3(cx, cy, cz), rotY)
    this.add(g, color, shade)
  }
  /** a box standing on `by` */
  bbox(cx: number, by: number, cz: number, sx: number, sy: number, sz: number, color: number, rotY = 0, shade = 1): void {
    this.box(cx, by + sy / 2, cz, sx, sy, sz, color, rotY, shade)
  }
  cyl(cx: number, by: number, cz: number, rTop: number, rBot: number, h: number, seg: number, color: number, shade = 1, kind = 'cylinder'): void {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, false)
    g.translate(cx, by + h / 2, cz)
    this.add(g, color, shade)
    this.current?.parts.push({ kind, segments: seg })
  }
  /** a round bar from a to b (an open tube: its ends sit inside the joints), `BAR_SEGMENTS` radial segments */
  bar(a: [number, number, number], b: [number, number, number], radius: number, color: number, kind = 'bar', shade = 1, segments = BAR_SEGMENTS): void {
    const va = new THREE.Vector3(...a)
    const vb = new THREE.Vector3(...b)
    const g = new THREE.CylinderGeometry(radius, radius, va.distanceTo(vb), segments, 1, true)
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize())
    g.applyMatrix4(new THREE.Matrix4().compose(va.clone().add(vb).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)))
    this.add(g, color, shade)
    this.current?.parts.push({ kind, segments })
  }
  /** a gable or sawtooth roof prism: ridge along x (rotY 0); `lean` shifts the ridge for a sawtooth */
  prism(cx: number, by: number, cz: number, sx: number, sy: number, sz: number, color: number, rotY = 0, shade = 1, lean = 0): void {
    const g = new THREE.BufferGeometry()
    const x = sx / 2
    const z = sz / 2
    const r = lean * z
    const v = [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [-x, sy, r], [x, sy, r]]
    const tri = [[0, 1, 5], [0, 5, 4], [3, 4, 5], [3, 5, 2], [0, 4, 3], [1, 2, 5], [0, 3, 2], [0, 2, 1]]
    const pos: number[] = []
    tri.forEach((t) => t.forEach((k) => pos.push(...v[k]!)))
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.computeVertexNormals()
    this.place(g, new THREE.Vector3(cx, by, cz), rotY)
    this.add(g, color, shade)
  }
  /** A convex polygon (x, z points, either winding) lifted from y0 to y1: top, bottom and sides, every face turned outwards. */
  slab(polygon: [number, number][], y0: number, y1: number, color: number, shade = 1): void {
    const pos: number[] = []
    const [a0, a1, a2] = [polygon[0]!, polygon[2]!, polygon[1]!]
    const points = (a1[1] - a0[1]) * (a2[0] - a0[0]) - (a1[0] - a0[0]) * (a2[1] - a0[1]) < 0 ? [...polygon].reverse() : polygon // the top triangle (0, i + 1, i) must face up
    const n = points.length
    for (let i = 1; i < n - 1; i++) {
      for (const k of [0, i + 1, i]) pos.push(points[k]![0], y1, points[k]![1]) // top, facing up
      for (const k of [0, i, i + 1]) pos.push(points[k]![0], y0, points[k]![1]) // bottom, facing down
    }
    const cx = points.reduce((s, p) => s + p[0], 0) / n
    const cz = points.reduce((s, p) => s + p[1], 0) / n
    for (let i = 0; i < n; i++) {
      const a = points[i]!
      const b = points[(i + 1) % n]!
      // two triangles of the side; the order is the one whose normal points away from the middle of the polygon
      const nx = (b[1] - a[1]) * (y1 - y0) * -1 // normal of (a0, b0, b1): ((b - a) x (0, dy, 0)) horizontal part
      const nz = (b[0] - a[0]) * (y1 - y0)
      const out = nx * ((a[0] + b[0]) / 2 - cx) + nz * ((a[1] + b[1]) / 2 - cz) > 0
      const quad = out ? [a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]] : [a[0], y0, a[1], b[0], y1, b[1], b[0], y0, b[1], a[0], y0, a[1], a[0], y1, a[1], b[0], y1, b[1]]
      pos.push(...quad)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.computeVertexNormals()
    this.add(g, color, shade)
  }
  build(): THREE.BufferGeometry {
    return mergeGeometries(this.parts, false)
  }
}

const tris = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3

// ---- the objects ---------------------------------------------------------------------------------------------------------------------
const CONT = [0x9a4a3c, 0x4e7f86, 0xb89a45, 0xcfcabb, 0x55624a, 0x6a6f78]

/** A quay gantry crane. Legs, booms, stays and braces are round bars with 8 radial segments, the cabs and the machinery house are boxes. */
function portCrane(b: Builder, x: number, z: number, R: () => number): void {
  const steel = 0xb4b8ba
  const dark = 0x70767a
  const red = 0x8f3d34
  const lx = [x + 7, x - 7]
  const lz = [z - 7.5, z + 7.5]
  b.object('crane', x, z, () => {
    for (const px of lx) for (const pz of lz) b.cyl(px, 0, pz, 0.45, 0.6, 30, BAR_SEGMENTS, steel, 1, 'leg')
    for (const px of lx) {
      b.bar([px, 1, lz[0]!], [px, 28, lz[1]!], 0.2, dark, 'brace')
      b.bar([px, 1, lz[1]!], [px, 28, lz[0]!], 0.2, dark, 'brace')
      b.bbox(px, 29.5, z, 1.2, 1.6, 16.5, dark)
    }
    for (const pz of lz) {
      b.bbox(x, 29.5, pz, 16, 1.6, 1.2, dark)
      b.bar([x + 7, 4, pz], [x - 7, 24, pz], 0.17, dark, 'brace')
    }
    // the boom (out over the water, -x): two round girders with a deck, stays from an A-frame, the back-reach and the machinery house
    for (const dz of [-1.2, 1.2]) {
      b.bar([x + 12, 31.1, z + dz], [x - 56, 31.1, z + dz], 0.32, steel, 'boom')
      b.bar([x - 56, 31.1, z + dz], [x - 40, 31.1, z + dz], 0.4, dark, 'boom')
    }
    b.bbox(x - 22, 31.1, z, 68, 0.3, 2.8, dark)
    for (const dz of [-3, 3]) b.bar([x - 2, 31, z + dz], [x - 2, 50, z], 0.4, steel, 'leg')
    b.bar([x - 2, 50, z], [x - 56, 31.5, z], 0.2, dark, 'stay')
    b.bar([x - 2, 50, z], [x + 12, 31.5, z], 0.2, dark, 'stay')
    b.bbox(x + 4, 31.1, z, 7, 4, 4.5, red)
    b.bbox(x - 30, 27.5, z, 3.4, 3.4, 3.4, red)
    b.bbox(x - 10, 10, z + 9 * (R() < 0.5 ? 1 : -1), 12.2, 2.6, 2.4, CONT[Math.floor(R() * 6)]!)
  })
}

function stack(b: Builder, x: number, z: number, R: () => number): void {
  b.object('stack', x, z, () => {
    const levels = 1 + Math.floor(R() * 5)
    const cols = 1 + Math.floor(R() * 3)
    for (let c = 0; c < cols; c++) {
      for (let l = 0; l < levels; l++) {
        if (l > 0 && R() < 0.12) break
        const col = CONT[Math.floor(R() * CONT.length)]!
        b.bbox(x, l * 2.6, z + c * 2.5, 12.2, 2.6, 2.44, col, 0, 0.85 + 0.25 * R())
      }
    }
  })
}

function shed(b: Builder, x: number, z: number, sx: number, sz: number, h: number, R: () => number, saw = true): void {
  b.object('shed', x, z, () => {
    const wall = [0xb8b4a8, 0xa9a59a, 0x8f9694][Math.floor(R() * 3)]!
    b.bbox(x, 0, z, sx, h, sz, wall)
    const teeth = Math.max(2, Math.round(sx / 9))
    if (saw) {
      for (let i = 0; i < teeth; i++) {
        const off = (i - (teeth - 1) / 2) * (sx / teeth)
        b.prism(x + off, h, z, sx / teeth, 3.2, sz, 0x6a6c70, Math.PI / 2, 1, 0.55)
      }
    } else b.prism(x, h, z, sx, 3.5, sz, 0x6a6c70, 0, 1)
  })
}

function silo(b: Builder, x: number, z: number, r: number, h: number): void {
  b.object('silo', x, z, () => {
    b.cyl(x, 0, z, r, r, h, 14, 0xd4d1c6)
    b.cyl(x, h, z, 0.5, r, r * 0.55, 14, 0x9b9a93)
    b.cyl(x, 0, z, r + 0.25, r + 0.25, 1.2, 14, 0x7b7d7f)
  })
}

function mast(b: Builder, x: number, z: number, h: number): void {
  b.object('mast', x, z, () => {
    b.bbox(x, 0, z, 0.9, h, 0.9, 0x8a8d8f)
    b.bbox(x, h, z, 5, 1.2, 1.6, 0xd9d8cf)
    b.bbox(x, h + 1.2, z, 5.4, 0.3, 2, 0x55585a)
  })
}

/**
 * A cargo ship alongside the quay. The hull is a planform polygon that narrows to a bow tip (27 m wide at midships, 3 m at the tip), a second
 * lower hull is narrower, and the superstructure steps in at each higher level (24 x 14, 20 x 11, 15 x 8, 11 x 6 m).
 */
function ship(b: Builder, x: number, z0: number, z1: number): void {
  b.object('ship', x, (z0 + z1) / 2, (o) => {
    const zb = z1 - 22 // where the bow starts to taper
    const half = 13.5
    const tip = 1.5
    const planform = (h: number, t: number): [number, number][] => [[x - h, z0], [x + h, z0], [x + h, zb], [x + t, z1], [x - t, z1], [x - h, zb]]
    b.slab(planform(half - 2, tip - 0.5), -2, 5, 0x6b2f2a)
    b.slab(planform(half, tip), 5, 11, 0x59595b)
    b.slab(planform(half - 1, tip), 11, 11.4, 0x7a7469)
    o.hull = { midWidth: 2 * half, bowTipWidth: 2 * tip }
    for (let i = 0; i < 7; i++) {
      for (let l = 0; l < 3; l++) b.bbox(x, 11.4 + l * 2.6, z0 + 30 + i * 13, 22, 2.6, 12.2, CONT[(i * 5 + l * 3 + 1) % 6]!, 0, 0.9)
    }
    // the stern block, stepped: each level is smaller than the one under it
    const levels: [number, number, number, number, number][] = [[11.4, 5, 24, 14, 0xdad7cc], [16.4, 4, 20, 11, 0xdad7cc], [20.4, 3, 15, 8, 0xe2e0d6], [23.4, 3, 11, 6, 0xe2e0d6]]
    o.levels = levels.map(([, , w, d]) => ({ width: w, length: d }))
    for (const [by, h, w, d, col] of levels) b.bbox(x, by, z0 + 12, w, h, d, col)
    b.cyl(x, 23.4, z0 + 4, 2.4, 2.9, 8, 12, 0x2e3033)
  })
}

function lighthouse(b: Builder, x: number, z: number): void {
  b.object('lighthouse', x, z, () => {
    b.cyl(x, 0, z, 2.8, 4.6, 12, 14, 0xe9e6dc)
    b.cyl(x, 12, z, 2.5, 2.8, 8, 14, 0x8c3a33)
    b.cyl(x, 20, z, 2.2, 2.5, 8, 14, 0xe9e6dc)
    b.cyl(x, 28, z, 3.4, 3.4, 0.8, 14, 0x303234)
    b.cyl(x, 28.8, z, 1.8, 1.8, 3, 10, 0xe8e0a8)
    b.cyl(x, 31.8, z, 0.2, 2.4, 2.4, 10, 0x40403f)
  })
}

function chimney(b: Builder, x: number, z: number, h: number, r: number): void {
  b.object('chimney', x, z, () => {
    const n = 6
    for (let i = 0; i < n; i++) {
      const t0 = i / n
      const t1 = (i + 1) / n
      b.cyl(x, h * t0, z, r * (1 - 0.4 * t1), r * (1 - 0.4 * t0), h / n, 14, i % 2 ? 0x8a3a30 : 0xcfc9bb)
    }
    b.cyl(x, 0, z, r * 1.4, r * 1.5, 2.5, 14, 0x6e6b64)
  })
}

/** The cables between pylons: a sag in the middle (m), the segments of a span, the radius and the number of radial segments of a cable. */
export const CABLE = { sag: 1.75, segments: 6, radius: 0.11, radial: 4 }
/** The two cross-arms of a pylon of height h: height and half-length (m). Their four tips carry one cable each. */
const armsOf = (h: number): [number, number][] => [[h * 0.82, 7.3], [h * 0.9, 5.3]]

function pylon(b: Builder, x: number, z: number, h: number): void {
  b.object('pylon', x, z, () => {
    const top = h * 0.82
    const legs: [number, number][] = [[-2.4, -2.4], [2.4, -2.4], [2.4, 2.4], [-2.4, 2.4]]
    for (const [u, v] of legs) b.bar([x + u, 0, z + v], [x + u * 0.25, top, z + v * 0.25], 0.25, 0x8a8f92, 'leg')
    for (let k = 1; k <= 3; k++) {
      const hy = (top * k) / 4
      const f = 1 - (0.75 * k) / 4
      legs.forEach(([u, v], i) => {
        const n = legs[(i + 1) % 4]!
        b.bar([x + u * f, hy, z + v * f], [x + n[0] * f, hy, z + n[1] * f], 0.15, 0x8a8f92, 'brace')
      })
    }
    for (const [y, l] of armsOf(h)) b.box(x, y, z, 2 * l, 0.5, 0.6, 0x7a7f82)
  })
}

/** A wind pump: a tapered lattice tower, an upright fan wheel (a ring of 12 vanes inside a 16-sided rim, radius 2.2 m) and a tail vane behind it. */
export const WINDPUMP = { tower: 12, wheelRadius: 2.2, vanes: 12 }
function windpump(b: Builder, x: number, z: number): void {
  const { tower, wheelRadius: r, vanes } = WINDPUMP
  b.object('windpump', x, z, () => {
    const metal = 0x7f8386
    const legs: [number, number][] = [[-0.7, -0.7], [0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]]
    for (const [u, v] of legs) b.bar([x + u, 0, z + v], [x + u * 0.3, tower, z + v * 0.3], 0.07, metal, 'leg')
    for (let k = 1; k <= 3; k++) {
      const hy = (tower * k) / 4
      const f = 1 - (0.7 * k) / 4
      legs.forEach(([u, v], i) => {
        const n = legs[(i + 1) % 4]!
        b.bar([x + u * f, hy, z + v * f], [x + n[0] * f, hy, z + n[1] * f], 0.04, metal, 'brace', 1, 4)
      })
    }
    // the wheel stands upright in the xy plane at the tower top, facing +z; the hub is 0.5 m in front of the tower axis
    const hy = tower + r + 0.3
    const hz = z + 0.5
    b.bar([x, hy, z], [x, hy, hz], 0.1, 0x6c6f71, 'axle', 1, 4)
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2
      const a1 = ((i + 1) / 16) * Math.PI * 2
      b.bar([x + Math.cos(a0) * r, hy + Math.sin(a0) * r, hz], [x + Math.cos(a1) * r, hy + Math.sin(a1) * r, hz], 0.04, metal, 'rim', 1, 4)
    }
    for (let i = 0; i < vanes; i++) {
      const a = (i / vanes) * Math.PI * 2
      b.bar([x, hy, hz], [x + Math.cos(a) * r, hy + Math.sin(a) * r, hz], 0.03, 0xcbc8bd, 'vane', 1, 4)
      // a flat blade on the outer half of each spoke, tilted a little like a real vane
      const mid = [x + Math.cos(a) * r * 0.72, hy + Math.sin(a) * r * 0.72, hz] as [number, number, number]
      b.box(mid[0], mid[1], mid[2], 0.38, 0.38, 0.03, 0xcbc8bd, 0, 1)
    }
    // the tail: a boom behind the wheel and a vertical vane
    b.bar([x, hy, z], [x, hy, z - 3.2], 0.05, 0x6c6f71, 'tail', 1, 4)
    b.bbox(x, hy - 0.6, z - 3.2, 0.03, 1.4, 1.2, 0xa9553d)
  })
}

export interface Skyline {
  geometry: THREE.BufferGeometry
  triangles: number
  objects: SkylineObject[]
}

/** The skyline of a map as one merged geometry (vertex colours), outside the bounds. Deterministic: two builds are equal. */
export function buildSkyline(map: MapData, kind: BackdropKind): Skyline {
  const b = new Builder()
  const { min, max } = map.bounds
  const R = rng(kind === 'longshore' ? 5 : 9)
  if (kind === 'longshore') {
    for (const z of [18, 48, 78]) portCrane(b, -19, z, R)
    ship(b, -46, -22, 120)
    lighthouse(b, -70, -75)
    for (let x = -10; x < 140; x += 14) {
      stack(b, x, -24 - R() * 6, R)
      stack(b, x + 4, -42 - R() * 8, R)
      stack(b, x, max[2] + 24 + R() * 6, R)
      stack(b, x + 4, max[2] + 40 + R() * 8, R)
    }
    for (let z = 4; z < 90; z += 15) if (R() < 0.8) stack(b, max[0] + 22 + R() * 4, z, R)
    shed(b, 60, -78, 70, 26, 9, R)
    shed(b, 20, max[2] + 76, 55, 24, 8, R)
    shed(b, 100, max[2] + 78, 60, 26, 9, R)
    shed(b, max[0] + 62, 20, 26, 60, 9, R, true)
    shed(b, max[0] + 64, 76, 24, 50, 8, R, false)
    for (let i = 0; i < 4; i++) silo(b, max[0] + 48 + (i % 2) * 11.5, 105 + Math.floor(i / 2) * 11.5, 5.6, 24 + R() * 8)
    for (let i = 0; i < 3; i++) silo(b, 150 + i * 12, -50, 5.2, 28 + R() * 6)
    chimney(b, max[0] + 40, -20, 62, 3.2)
    for (const [x, z] of [[-4, -16], [60, -16], [124, -16], [-4, 106], [60, 106], [124, 106], [136, 45]] as [number, number][]) mast(b, x, z, 26)
  } else {
    const cx = (min[0] + max[0]) / 2
    const cz = (min[2] + max[2]) / 2
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + R() * 0.3
      const dist = 52 + R() * 50
      const r = 9 + R() * 12
      const h = 6 + R() * 8
      const mx = cx + Math.cos(ang) * (dist + 20)
      const mz = cz + Math.sin(ang) * (dist * 0.8 + 18)
      b.object('mound', mx, mz, () => b.cyl(mx, 0, mz, 0.8, r, h, 14, 0xe4e2d8, 0.9 + 0.15 * R()))
    }
    shed(b, cx, min[2] - 38, 70, 16, 7, R, false)
    shed(b, cx - 20, max[2] + 40, 60, 16, 7, R, false)
    shed(b, max[0] + 40, cz + 10, 16, 50, 7, R, false)
    shed(b, min[0] - 46, cz - 24, 14, 40, 6, R, false)
    for (let i = 0; i < 5; i++) silo(b, max[0] + 26 + (i % 2) * 11, cz - 40 + i * 12, 5, 22 + R() * 6)
    chimney(b, min[0] - 30, max[2] + 30, 58, 3.0)
    const pylons: { x: number; h: number }[] = []
    for (let i = 0; i < 6; i++) {
      const h = 36 + 2 * R()
      pylons.push({ x: -60 + i * 40, h })
      pylon(b, -60 + i * 40, min[2] - 70, h)
    }
    // one cable per arm end, hanging between the tips of neighbouring pylons and not beyond the first and last
    const zc = min[2] - 70
    b.object('cables', pylons[0]!.x, zc, () => {
      for (let i = 0; i + 1 < pylons.length; i++) {
        for (const [ai, side] of [[0, -1], [0, 1], [1, -1], [1, 1]] as [number, number][]) {
          const [ya, la] = armsOf(pylons[i]!.h)[ai]!
          const [yb, lb] = armsOf(pylons[i + 1]!.h)[ai]!
          const ax = pylons[i]!.x + side * la
          const bx = pylons[i + 1]!.x + side * lb
          const point = (t: number): [number, number, number] => [ax + (bx - ax) * t, ya + 0.25 + (yb - ya) * t - 4 * CABLE.sag * t * (1 - t), zc]
          for (let s = 0; s < CABLE.segments; s++) b.bar(point(s / CABLE.segments), point((s + 1) / CABLE.segments), CABLE.radius, 0x2c2e30, 'cable', 1, CABLE.radial)
        }
      }
    })
    for (const [x, z] of [[-14, 10], [96, 8], [92, 56], [-10, 64]] as [number, number][]) windpump(b, x, z)
  }
  const geometry = b.build()
  return { geometry, triangles: tris(geometry), objects: b.objects }
}

// ---- the apron and the sea -----------------------------------------------------------------------------------------------------------
const NOISE = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm2(vec2 p) { return 0.6 * vnoise(p) + 0.4 * vnoise(p * 2.7 + 5.3); }
`

export function apronMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAw = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAw;\n${NOISE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(0.80, 1.12, vnoise(vAw.xz * 0.045)) * mix(0.9, 1.1, vnoise(vAw.xz * 0.33)) * mix(0.93, 1.07, vnoise(vAw.xz * 2.1));')
  }
  m.customProgramCacheKey = () => 'bl-backdrop-apron'
  return m
}

/**
 * Concentric rings round the bounds, vertex-coloured: [width, colour] outwards. The sea is on the west: only the first ring has a west strip, the
 * others start at the quay edge. Ring 1 is 4 quads (the north and south strips hold the corners), rings 2 and 3 are 3 quads each: 10 quads, 20 triangles.
 */
export function buildApron(map: MapData, rings: [number, number][]): THREE.BufferGeometry {
  const { min, max } = map.bounds
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const c = new THREE.Color()
  let x0 = min[0]
  let x1 = max[0]
  let z0 = min[2]
  let z1 = max[2]
  const quad = (xa: number, za: number, xb: number, zb: number, color: number): void => {
    c.setHex(color)
    const base = pos.length / 3
    pos.push(xa, 0, za, xa, 0, zb, xb, 0, zb, xb, 0, za)
    for (let i = 0; i < 4; i++) col.push(c.r, c.g, c.b)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  rings.forEach(([w, color], i) => {
    const nx0 = i > 0 ? x0 : x0 - w
    const nx1 = x1 + w
    const nz0 = z0 - w
    const nz1 = z1 + w
    quad(nx0, nz0, nx1, z0, color)
    quad(nx0, z1, nx1, nz1, color)
    if (i === 0) quad(nx0, z0, x0, z1, color)
    quad(x1, z0, nx1, z1, color)
    x0 = nx0
    x1 = nx1
    z0 = nz0
    z1 = nz1
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}

const SEA_V = /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vW;
varying vec3 vWP;
varying vec3 vWS;
void main() {
  #ifdef USE_INSTANCING
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  #else
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWS = vec3(1.0);
  #endif
  vWP = position;
  vW = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`
// static ripple normals (no time uniform: nothing moves), the sky reflected by fresnel, a sun glint. The alpha is 1.0: the sea is opaque.
const SEA_F = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
varying vec3 vW;
varying vec3 vWP;
varying vec3 vWS;
uniform float uFoam;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSun;
${SKY_GLSL}
${NOISE}
float wh(vec2 p) { return fbm2(p * 0.9) + 0.55 * fbm2(p * 2.6 + 3.0) + 0.25 * vnoise(p * 7.0); }
void main() {
  vec2 p = vW.xz;
  float e = 0.06;
  float h0 = wh(p);
  vec2 gr = vec2(wh(p + vec2(e, 0.0)) - h0, wh(p + vec2(0.0, e))) / e;
  float dist = length(cameraPosition - vW);
  float k = 0.03 / (1.0 + dist * 0.025);
  vec3 n = normalize(vec3(-gr.x * k, 1.0, -gr.y * k));
  vec3 v = normalize(cameraPosition - vW);
  vec3 r = reflect(-v, n);
  r.y = abs(r.y);
  vec3 sky = skyColor(normalize(r));
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 body = mix(uDeep, uShallow, 0.35 + 0.35 * vnoise(p * 0.12));
  // murky harbour water: the sky shows as a gentle, dark, desaturated reflection, never as white blotches
  vec3 skyLin = pow(sky, vec3(2.2));
  skyLin = mix(vec3(dot(skyLin, vec3(0.3333))), skyLin, 0.5) * 0.4;
  vec3 c = mix(body, skyLin, clamp(fres * 0.5 + 0.03, 0.0, 0.4));
  c += vec3(1.0, 0.92, 0.75) * pow(max(dot(r, normalize(uSun)), 0.0), 1500.0) * 6.0;
  // a foam line along the edge of the water box (the interior water; the sea has none)
  if (uFoam > 0.5 && vWP.y > 0.4) {
    float edge = min((0.5 - abs(vWP.x)) * vWS.x, (0.5 - abs(vWP.z)) * vWS.z);
    float foam = 1.0 - smoothstep(0.0, 0.1, edge + 0.05 * (vnoise(p * 3.0) - 0.5));
    c = mix(c, vec3(0.35, 0.4, 0.39), foam * 0.35);
  }
  // the side faces of the water box are the quay wall: dark wet concrete, not water
  if (uFoam > 0.5 && vWP.y <= 0.4) {
    float wet = mix(0.55, 1.0, smoothstep(0.0, 0.3, (0.5 - vWP.y) * vWS.y));
    c = vec3(0.05, 0.052, 0.05) * wet * mix(0.8, 1.2, vnoise(vec2(vW.x + vW.z, vW.y) * 4.0));
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

/**
 * The water material (BL-109 sea, BL-111 interior water): opaque, fogged, static ripple normals, the sky by fresnel, a sun glint; no time uniform. It reads the sky
 * through the dome's own uniform objects (`sky`), so the picture is uploaded once. `foam` 1 adds a foam line at the edge of a water box (an InstancedMesh).
 */
export function seaMaterial(sky: Record<string, THREE.IUniform>, deep: number, shallow: number, sun: THREE.Vector3, foam = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SEA_V,
    fragmentShader: SEA_F,
    fog: true,
    transparent: false,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      tSky: sky.tSky!, uYaw: sky.uYaw!, uExposure: sky.uExposure!, uSat: sky.uSat!, uTint: sky.uTint!, uFog: sky.uFog!, uHill: sky.uHill!,
      uFoam: { value: foam }, uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) }, uSun: { value: sun.clone() },
    },
  })
}

export interface Backdrop {
  apron: THREE.Mesh
  sea: THREE.Mesh
  skyline: THREE.Mesh
  /** The skyline's own numbers, for the report and the tests. */
  stats: { skylineTriangles: number; objects: SkylineObject[] }
}

/** The apron, the sea and the skyline of a map. `sky` is the uniform set of the sky dome. All three: renderOrder 50, no shadow, never culled. */
export function buildBackdrop(map: MapData, kind: BackdropKind, sky: Record<string, THREE.IUniform>, sun: THREE.Vector3): Backdrop {
  const c = BACKDROP[kind]
  const apron = new THREE.Mesh(buildApron(map, c.rings), apronMaterial())
  apron.name = 'apron'
  const { min, max } = map.bounds
  const g = new THREE.PlaneGeometry(BACKDROP.seaReach - c.quay, max[2] - min[2] + 2 * BACKDROP.seaReach)
  g.rotateX(-Math.PI / 2)
  g.translate(min[0] - (BACKDROP.seaReach + c.quay) / 2, 0, (min[2] + max[2]) / 2)
  const sea = new THREE.Mesh(g, seaMaterial(sky, c.deep, c.shallow, sun))
  sea.name = 'sea'
  sea.position.y = BACKDROP.seaLevel
  const sk = buildSkyline(map, kind)
  const skyline = new THREE.Mesh(sk.geometry, new THREE.MeshLambertMaterial({ vertexColors: true }))
  skyline.name = 'skyline'
  for (const m of [apron, sea, skyline]) {
    m.castShadow = false
    m.receiveShadow = false
    m.frustumCulled = false
    m.renderOrder = BACKDROP.renderOrder
  }
  return { apron, sea, skyline, stats: { skylineTriangles: sk.triangles, objects: sk.objects } }
}
