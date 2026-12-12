// Building detail for the textured world (BL-106): neighbour-aware seam masks, the baked ground-contact grid and the merged trim mesh.
// Pure functions of the map, so the tests need no renderer. Drawing only: no box is added to or changed in `map.boxes`, the sim never sees any
// of it, and it exists only when BL-105's textures are loaded. The prototype is specs/reference/world-prototype.js; the corrections of
// the spec (frames one box per wall face, door bars from the floor, plinth dropped at a stair run, the indoor floor) are noted where they apply.
import * as THREE from 'three'
import type { Building, MapBox, MapData } from '../map/map'
import { perimeterBoxes } from './backdrop'
import { hash, LOOK } from './look'
import { WORLD } from './world'

type V3 = [number, number, number]
const D = WORLD.detail

// ---- flush faces ------------------------------------------------------------------------------------------------------------------

/**
 * The `aSeam` mask of each box, in map order: bit `2 * axis + (sign > 0)` is set when that face is flush against another box (any box,
 * glass and water included): the other box's opposite face lies closer than 1 mm to its plane and the two overlap by more than 1 mm along
 * both other axes. The shader draws no wear on an edge next to a flush face.
 */
export function seamMasks(boxes: MapBox[]): number[] {
  const eps = D.seamEpsilon
  return boxes.map((a, i) => {
    let mask = 0
    boxes.forEach((b, j) => {
      if (j === i) return
      for (let ax = 0; ax < 3; ax++) {
        const o1 = (ax + 1) % 3
        const o2 = (ax + 2) % 3
        const overlap = (k: number): boolean => Math.min(a.max[k]!, b.max[k]!) - Math.max(a.min[k]!, b.min[k]!) > eps
        if (!overlap(o1) || !overlap(o2)) continue
        if (Math.abs(a.max[ax]! - b.min[ax]!) < eps) mask |= 1 << (ax * 2 + 1)
        if (Math.abs(a.min[ax]! - b.max[ax]!) < eps) mask |= 1 << (ax * 2)
      }
    })
    return mask
  })
}

// ---- ground-contact grid ---------------------------------------------------------------------------------------------------------

export interface ContactGridData {
  w: number
  h: number
  /** x origin, z origin, width and depth in metres. */
  rect: [number, number, number, number]
  /** 1 inside the footprint of a ground-touching box, 0 elsewhere (before the blur), row-major `z * w + x`. */
  footprint: Uint8Array
  /** After the blur and the factor 2.2, clamped to 1. */
  value: Float32Array
  /** `value` as R8 bytes, for the DataTexture. */
  data: Uint8Array
}

/**
 * One grid over the map bounds (cell 0.1 m): 1 where the footprint of a box that touches the ground (min.y <= 0.4; water and glass excluded)
 * covers the cell, then two rounds of an x blur and a z blur of 11 cells (cells outside the grid count 0, the divisor stays 11).
 */
export function contactGrid(map: MapData): ContactGridData {
  const { cell, maxMinY, radiusCells: r, rounds, gain } = D.contact
  const { min, max } = map.bounds
  const w = Math.ceil((max[0] - min[0]) / cell)
  const h = Math.ceil((max[2] - min[2]) / cell)
  let a = new Float32Array(w * h)
  for (const b of map.boxes) {
    if (b.material === 'water' || b.material === 'glass' || b.min[1] > maxMinY) continue
    const x0 = Math.max(0, Math.floor((b.min[0] - min[0]) / cell))
    const x1 = Math.min(w, Math.ceil((b.max[0] - min[0]) / cell))
    const z0 = Math.max(0, Math.floor((b.min[2] - min[2]) / cell))
    const z1 = Math.min(h, Math.ceil((b.max[2] - min[2]) / cell))
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) a[z * w + x] = 1
  }
  const footprint = Uint8Array.from(a)
  const blur = (src: Float32Array, horizontal: boolean): Float32Array<ArrayBuffer> => {
    const out = new Float32Array(w * h)
    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        let s = 0
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? x + k : x
          const zz = horizontal ? z : z + k
          if (xx >= 0 && xx < w && zz >= 0 && zz < h) s += src[zz * w + xx]!
        }
        out[z * w + x] = s / (2 * r + 1)
      }
    }
    return out
  }
  for (let pass = 0; pass < rounds; pass++) a = blur(blur(a, true), false)
  const value = new Float32Array(w * h)
  const data = new Uint8Array(w * h)
  for (let i = 0; i < a.length; i++) {
    value[i] = Math.min(1, a[i]! * gain)
    data[i] = Math.min(255, Math.round(a[i]! * gain * 255))
  }
  return { w, h, rect: [min[0], min[2], w * cell, h * cell], footprint, value, data }
}

/** The grid as the R8 texture the ground shader reads: no mipmaps, linear filter. */
export function contactTexture(grid: ContactGridData): THREE.DataTexture {
  const t = new THREE.DataTexture(grid.data, grid.w, grid.h, THREE.RedFormat, THREE.UnsignedByteType)
  t.unpackAlignment = 1
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.generateMipmaps = false
  t.flipY = false
  t.needsUpdate = true
  return t
}

// ---- ground with a hole for each building ------------------------------------------------------------------------------------------

/**
 * The ground at `y = bounds.min.y` as one up-facing mesh geometry that covers none of the area inside a building footprint (the floor there
 * is the trim mesh's, BL-105 "Floors inside buildings"). One quad per free interval of each strip between the footprints' z edges.
 */
export function groundGeometry(map: MapData): THREE.BufferGeometry {
  const { min, max } = map.bounds
  const y = min[1]
  const holes = (map.buildings ?? []).map((b) => ({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 }))
  const zs = [...new Set([min[2], max[2], ...holes.flatMap((h) => [h.z0, h.z1])])].sort((p, q) => p - q)
  const pos: number[] = []
  const idx: number[] = []
  const quad = (x0: number, x1: number, z0: number, z1: number): void => {
    const base = pos.length / 3
    pos.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  for (let i = 0; i + 1 < zs.length; i++) {
    const [za, zb] = [zs[i]!, zs[i + 1]!]
    const covered = holes.filter((h) => h.z0 <= za && h.z1 >= zb).sort((p, q) => p.x0 - q.x0)
    let x = min[0]
    for (const h of covered) {
      if (h.x0 > x) quad(x, h.x0, za, zb)
      x = Math.max(x, h.x1)
    }
    if (x < max[0]) quad(x, max[0], za, zb)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3))
  g.setIndex(idx)
  return g
}

// ---- trims ---------------------------------------------------------------------------------------------------------------------------

export type TrimKind = 'windowFrame' | 'doorFrame' | 'plinth' | 'cornice' | 'casting' | 'bar' | 'floor'
export interface TrimBox {
  kind: TrimKind
  min: V3
  max: V3
}

// the six faces of a box: normal, then the four corners as 0 (min) or 1 (max) per axis, counter-clockwise seen from outside
const FACES: [V3, V3[]][] = [
  [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]],
  [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
  [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]],
  [[0, -1, 0], [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]]],
  [[0, 0, 1], [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]]],
  [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]],
]

/** Whether the box `lo..hi` has volume in common (more than the tolerance on every axis) with a flight's clear volume. */
function meetsFlight(lo: V3, hi: V3, f: Building['flights'][number]): boolean {
  const t = D.tolerance
  const flight = { min: [f.x0, f.yBottom, f.z0], max: [f.x1, f.yTop + D.flightClear, f.z1] }
  return [0, 1, 2].every((k) => Math.min(hi[k]!, flight.max[k]!) - Math.max(lo[k]!, flight.min[k]!) > t)
}

/**
 * One merged geometry of axis-aligned trim boxes (positions, normals, linear vertex colours; 24 vertices per box, 4 per floor quad) and
 * one entry per box in the order they are written. The rules and sizes are BL-106's table; every number is in `WORLD.detail`.
 */
export function buildTrims(map: MapData): { geometry: THREE.BufferGeometry; kinds: TrimBox[] } {
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const kinds: TrimBox[] = []
  const c = new THREE.Color()
  const box = (kind: TrimKind, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, hex: number): void => {
    c.setHex(hex) // the vertex colours are linear (setHex converts from sRGB)
    kinds.push({ kind, min: [x0, y0, z0], max: [x1, y1, z1] })
    for (const [n, vs] of FACES) {
      const base = pos.length / 3
      for (const v of vs) {
        pos.push(v[0] ? x1 : x0, v[1] ? y1 : y0, v[2] ? z1 : z0)
        nor.push(...n)
        col.push(c.r, c.g, c.b)
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
  }
  const floorY = map.bounds.min[1]
  const bar = D.window.bar

  /**
   * A frame around an opening in a wall that runs along x (`alongX`) or along z: one box per wall face (so every bar is two boxes), outside
   * the opening `a0..a1`: left and right bars from `sideLo` to `sideHi`, a top bar `topLo..topHi`, and (windows) a sill that is 0.02 m
   * prouder. `n0..n1` is the wall thickness (the opening's box on the other horizontal axis).
   */
  const frame = (kind: TrimKind, alongX: boolean, a0: number, a1: number, n0: number, n1: number, side: [number, number], top: [number, number], sill: [number, number] | null, hex: number): void => {
    for (const s of [-1, 1]) {
      const wall = s < 0 ? n0 : n1
      const bar3 = (u0: number, u1: number, v0: number, v1: number, extra = 0): void => {
        const lo = s < 0 ? wall - D.window.out - extra : wall
        const hi = s < 0 ? wall : wall + D.window.out + extra
        if (alongX) box(kind, u0, u1, v0, v1, lo, hi, hex)
        else box(kind, lo, hi, v0, v1, u0, u1, hex)
      }
      bar3(a0 - bar, a0, side[0], side[1])
      bar3(a1, a1 + bar, side[0], side[1])
      bar3(a0 - bar, a1 + bar, top[0], top[1])
      if (sill) bar3(a0 - bar, a1 + bar, sill[0], sill[1], D.window.sillExtra)
    }
  }

  // window frames: every glass box whose thinner horizontal side is at most 0.5 m (Saltworks' 1 m glass gets none, owner decision D3)
  for (const b of map.boxes.filter((x) => x.material === 'glass')) {
    const dx = b.max[0] - b.min[0]
    const dz = b.max[2] - b.min[2]
    if (Math.min(dx, dz) > D.window.maxThin) continue
    const y0 = b.min[1]
    const y1 = b.max[1]
    const sides: [number, number] = [y0 - bar, y1 + bar]
    const top: [number, number] = [y1, y1 + bar]
    const sill: [number, number] = [y0 - bar, y0]
    if (dx < dz) frame('windowFrame', false, b.min[2], b.max[2], b.min[0], b.max[0], sides, top, sill, D.window.colour)
    else frame('windowFrame', true, b.min[0], b.max[0], b.min[2], b.max[2], sides, top, sill, D.window.colour)
  }
  // door frames: the same bars around each doorway, from the floor (the prototype started 0.07 m below the ground) to 0.07 above the opening
  for (const bd of map.buildings ?? []) {
    for (const d of bd.doorways) {
      const sides: [number, number] = [floorY, D.door.top + bar]
      const top: [number, number] = [D.door.top, D.door.top + bar]
      if (d.z1 - d.z0 < d.x1 - d.x0) frame('doorFrame', true, d.x0, d.x1, d.z0, d.z1, sides, top, null, D.door.colour)
      else frame('doorFrame', false, d.z0, d.z1, d.x0, d.x1, sides, top, null, D.door.colour)
    }
  }
  // plinth: a band on both faces of every ground-floor concrete wall box; dropped, never clipped, where it meets a stair run
  const flights = (map.buildings ?? []).flatMap((bd) => bd.flights)
  const P = D.plinth
  for (const b of map.boxes) {
    if (b.material !== 'concrete' || b.min[1] > P.maxMinY || b.max[1] < P.minMaxY) continue
    const dx = b.max[0] - b.min[0]
    const dz = b.max[2] - b.min[2]
    if (Math.min(dx, dz) > P.maxThin || Math.max(dx, dz) < P.minLong) continue
    const y0 = b.min[1]
    const y1 = y0 + P.height
    const bands: [V3, V3][] =
      dz < dx
        ? [[[b.min[0], y0, b.min[2] - P.out], [b.max[0], y1, b.min[2]]], [[b.min[0], y0, b.max[2]], [b.max[0], y1, b.max[2] + P.out]]]
        : [[[b.min[0] - P.out, y0, b.min[2]], [b.min[0], y1, b.max[2]]], [[b.max[0], y0, b.min[2]], [b.max[0] + P.out, y1, b.max[2]]]]
    if (bands.some(([lo, hi]) => flights.some((f) => meetsFlight(lo, hi, f)))) continue
    for (const [lo, hi] of bands) box('plinth', lo[0], hi[0], lo[1], hi[1], lo[2], hi[2], P.colour)
  }
  // roof cornice: a band under the roof edge on all four sides; it never rises above the roof slab
  for (const bd of map.buildings ?? []) {
    const { height, out, colour } = D.cornice
    const y1 = bd.roofY
    const y0 = y1 - height
    box('cornice', bd.x0 - out, bd.x1 + out, y0, y1, bd.z0 - out, bd.z0, colour)
    box('cornice', bd.x0 - out, bd.x1 + out, y0, y1, bd.z1, bd.z1 + out, colour)
    box('cornice', bd.x0 - out, bd.x0, y0, y1, bd.z0, bd.z1, colour)
    box('cornice', bd.x1, bd.x1 + out, y0, y1, bd.z0, bd.z1, colour)
  }
  // containers: 8 corner castings and, on each short end, 4 locking bars
  const K = D.container
  for (const b of map.boxes.filter((x) => x.material === 'container')) {
    const [x0, y0, z0] = b.min
    const [x1, y1, z1] = b.max
    const [cw, ch, cd] = K.casting
    const p = K.castingOut
    for (const xs of [0, 1]) {
      for (const ys of [0, 1]) {
        for (const zs of [0, 1]) {
          const cx = xs ? x1 - cw : x0
          const cy = ys ? y1 - ch : y0
          const cz = zs ? z1 - cd : z0
          box('casting', cx - (xs ? 0 : p), cx + cw + (xs ? p : 0), cy, cy + ch, cz - (zs ? 0 : p), cz + cd + (zs ? p : 0), K.colour)
        }
      }
    }
    const alongX = x1 - x0 > z1 - z0 // the short ends are then at +-x
    const half = K.barWide / 2
    for (const end of [0, 1]) {
      for (const f of K.barAt) {
        if (alongX) {
          const x = end ? x1 : x0 - K.barOut
          const z = z0 + (z1 - z0) * f
          box('bar', x, x + K.barOut, y0 + K.barInset, y1 - K.barInset, z - half, z + half, K.colour)
        } else {
          const z = end ? z1 : z0 - K.barOut
          const x = x0 + (x1 - x0) * f
          box('bar', x - half, x + half, y0 + K.barInset, y1 - K.barInset, z, z + K.barOut, K.colour)
        }
      }
    }
  }
  // indoor floor (BL-105): one up-facing quad per building footprint at the ground level, in the colour of the concrete
  for (const bd of map.buildings ?? []) {
    c.setHex(LOOK.palette.concrete)
    kinds.push({ kind: 'floor', min: [bd.x0, floorY, bd.z0], max: [bd.x1, floorY, bd.z1] })
    const [n, vs] = FACES[2]!
    const base = pos.length / 3
    for (const v of vs) {
      pos.push(v[0] ? bd.x1 : bd.x0, floorY, v[2] ? bd.z1 : bd.z0)
      nor.push(...n)
      col.push(c.r, c.g, c.b)
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return { geometry: g, kinds }
}

// ---- wall kinds (BL-110) ----------------------------------------------------------------------------------------------------------------

/** The kinds of concrete wall: today's plaster (`plain`), `brick`, `plaster` (yellow), and the perimeter skin of BL-109. */
export const WALL_KINDS = ['plain', 'brick', 'plaster'] as const
export type WallKind = (typeof WALL_KINDS)[number] | 'perimeter'
export const KIND_SEED = 5

/**
 * Which kind each concrete box gets, deterministic: the perimeter (the boxes that touch the bounds), else the building whose footprint (0.6 m wider) holds the
 * box centre, with the kind `WALL_KINDS[floor(hash(id + KIND_SEED) * 3)]`, else the cluster of touching concrete boxes with `hash(lowest index + KIND_SEED + 40)`.
 * `info` names the kind of each building and cluster for the tests and the report. Boxes of other materials have no entry.
 */
export function assignKinds(map: MapData): { kinds: Map<number, WallKind>; info: { perimeter: number; building: Record<number, WallKind>; cluster: Record<number, WallKind> } } {
  const boxes = map.boxes
  const conc = boxes.flatMap((b, i) => (b.material === 'concrete' ? [i] : []))
  const parent = new Map(conc.map((i) => [i, i]))
  const find = (i: number): number => {
    while (parent.get(i) !== i) {
      parent.set(i, parent.get(parent.get(i)!)!)
      i = parent.get(i)!
    }
    return i
  }
  const touch = (a: MapBox, b: MapBox): boolean => [0, 1, 2].every((k) => Math.min(a.max[k]!, b.max[k]!) - Math.max(a.min[k]!, b.min[k]!) >= -0.01)
  for (let x = 0; x < conc.length; x++) for (let y = x + 1; y < conc.length; y++) if (touch(boxes[conc[x]!]!, boxes[conc[y]!]!)) parent.set(find(conc[y]!), find(conc[x]!))
  const lowest = new Map<number, number>()
  for (const i of conc) {
    const r = find(i)
    if (!lowest.has(r) || i < lowest.get(r)!) lowest.set(r, i)
  }
  const perimeter = new Set(perimeterBoxes(map))
  const kinds = new Map<number, WallKind>()
  const info = { perimeter: 0, building: {} as Record<number, WallKind>, cluster: {} as Record<number, WallKind> }
  for (const i of conc) {
    if (perimeter.has(i)) {
      kinds.set(i, 'perimeter')
      info.perimeter++
      continue
    }
    const b = boxes[i]!
    const cx = (b.min[0] + b.max[0]) / 2
    const cz = (b.min[2] + b.max[2]) / 2
    const bd = (map.buildings ?? []).find((q) => cx >= q.x0 - 0.6 && cx <= q.x1 + 0.6 && cz >= q.z0 - 0.6 && cz <= q.z1 + 0.6)
    if (bd) {
      const k = WALL_KINDS[Math.floor(hash(bd.id + KIND_SEED) * 3)]!
      kinds.set(i, k)
      info.building[bd.id] = k
      continue
    }
    const root = lowest.get(find(i))!
    const k = WALL_KINDS[Math.floor(hash(root + KIND_SEED + 40) * 3)]!
    kinds.set(i, k)
    info.cluster[root] = k
  }
  return { kinds, info }
}

// ---- flush wall dressing (BL-110) ---------------------------------------------------------------------------------------------------------

export type DressKind = 'pipe' | 'conduit' | 'vent' | 'ac' | 'lamp' | 'sign'
/** The rules of the dressing: how far out a detail may stand, how far it keeps from an opening, its lowest height above the floor, the gap under the cornice. */
export const DRESS_RULES = { outMax: 0.05, clearOpening: 0.35, backInset: 0.01, minHeightAboveFloor: 0.42, topClearOfCornice: 0.35 }

/** One detail as placed: the world box it occupies (`lo`, `hi`) and the wall it stands on (axis `a` along the wall, `t` across, which side, the plane's coordinate). */
export interface Placed {
  kind: DressKind
  lo: V3
  hi: V3
  out: number
  face: { a: 0 | 2; t: 0 | 2; side: 1 | -1; plane: number }
}
export interface Dressing {
  geometry: THREE.BufferGeometry
  placed: Placed[]
  counts: Record<DressKind | 'rejected', number>
  /** Every printed sign number, as the string of its digits. */
  signs: string[]
  triangles: number
}

function lcg(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const SEG = ['1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011']

/**
 * Down-pipes, conduit, vents, flat AC grilles, wall lamps and door signs (invented digits), at most 5 cm proud of a wall, as one geometry that is merged into the
 * trim mesh (same material, same draw call, no shadow cast). A detail is placed only when its volume touches no box (the host wall excepted), its
 * back plane lies fully inside the face of its host box (so it never hangs over a doorway or a window), it keeps 0.35 m clear of every doorway and glass box in the wall plane, and
 * it does not meet a stair run's clear volume. Deterministic: the sequence is seeded per map.
 */
export function buildDressing(map: MapData): Dressing {
  const R = lcg(map.id === 'longshore' ? 31 : 62)
  const boxes = map.boxes
  const conc = boxes.filter((b) => b.material === 'concrete')
  const openings: { min: V3; max: V3 }[] = boxes.filter((b) => b.material === 'glass').map((b) => ({ min: b.min as V3, max: b.max as V3 }))
  for (const bd of map.buildings ?? []) for (const d of bd.doorways) openings.push({ min: [d.x0, 0, d.z0], max: [d.x1, 2.5, d.z1] })
  const flights = (map.buildings ?? []).flatMap((bd) => bd.flights.map((f) => ({ min: [f.x0, f.yBottom, f.z0] as V3, max: [f.x1, f.yTop + D.flightClear, f.z1] as V3 })))
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const c = new THREE.Color()
  const counts: Dressing['counts'] = { pipe: 0, conduit: 0, vent: 0, ac: 0, lamp: 0, sign: 0, rejected: 0 }
  const placed: Placed[] = []
  const signs: string[] = []
  const T = DRESS_RULES

  const inBox = (b: MapBox, x: number, y: number, z: number): boolean => x > b.min[0] - 1e-4 && x < b.max[0] + 1e-4 && y > b.min[1] - 1e-4 && y < b.max[1] + 1e-4 && z > b.min[2] - 1e-4 && z < b.max[2] + 1e-4
  const overlap = (lo: V3, hi: V3, o: { min: V3; max: V3 }, pad = 0): boolean => [0, 1, 2].every((k) => Math.min(hi[k]!, o.max[k]! + pad) - Math.max(lo[k]!, o.min[k]! - pad) > 1e-4)

  interface Face { a: 0 | 2; t: 0 | 2; side: 1 | -1; plane: number; a0: number; a1: number; y0: number; y1: number }
  const faceOf = (h: MapBox, side: 1 | -1): Face => {
    const dx = h.max[0] - h.min[0]
    const dz = h.max[2] - h.min[2]
    const a = dx >= dz ? 0 : 2
    const t = a === 0 ? 2 : 0
    return { a, t, side, plane: side > 0 ? h.max[t] : h.min[t], a0: h.min[a], a1: h.max[a], y0: h.min[1], y1: h.max[1] }
  }
  /** The world box of a detail on a face: u0..u1 along, y0..y1, out o. */
  const aabb = (f: Face, u0: number, u1: number, y0: number, y1: number, o: number): { lo: V3; hi: V3 } => {
    const lo: V3 = [0, y0, 0]
    const hi: V3 = [0, y1, 0]
    lo[f.a] = u0
    hi[f.a] = u1
    if (f.side > 0) {
      lo[f.t] = f.plane + 0.002
      hi[f.t] = f.plane + o
    } else {
      lo[f.t] = f.plane - o
      hi[f.t] = f.plane - 0.002
    }
    return { lo, hi }
  }
  const valid = (f: Face, host: MapBox, u0: number, u1: number, y0: number, y1: number, o: number): boolean => {
    const { lo, hi } = aabb(f, u0, u1, y0, y1, o)
    if (u0 < f.a0 + 0.1 || u1 > f.a1 - 0.1) return false
    if (y0 < T.minHeightAboveFloor || y1 > f.y1 - T.topClearOfCornice) return false
    for (const b of boxes) if (b !== host && overlap(lo, hi, b)) return false
    for (const fl of flights) if (overlap(lo, hi, fl)) return false
    // the back plane must lie fully inside the face of the host box: the corners and the middle just inside the wall plane are in it
    const back = (u: number, y: number): boolean => {
      const p: V3 = [0, y, 0]
      p[f.a] = u
      p[f.t] = f.plane - f.side * T.backInset
      return inBox(host, p[0], p[1], p[2])
    }
    const um = (u0 + u1) / 2
    const ym = (y0 + y1) / 2
    for (const [u, y] of [[u0, y0], [u1, y0], [u0, y1], [u1, y1], [um, ym]] as [number, number][]) if (!back(u, y)) return false
    // clear of openings in the wall plane (doorways, glass), including the frame bars
    const wlo: V3 = [...lo]
    const whi: V3 = [...hi]
    wlo[f.t] = f.plane - 0.6
    whi[f.t] = f.plane + 0.6
    for (const o2 of openings) if (overlap(wlo, whi, o2, T.clearOpening)) return false
    return true
  }

  // ---- geometry writers ----
  const FACES6: [V3, V3[]][] = FACES
  /** A box from the wall plane out: `o0`..`o1` are distances from the plane. The face against the wall is left out (10 triangles a box, not 12). */
  const boxAt = (f: Face, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, hex: number): void => {
    const lo: V3 = [0, y0, 0]
    const hi: V3 = [0, y1, 0]
    lo[f.a] = u0
    hi[f.a] = u1
    if (f.side > 0) {
      lo[f.t] = f.plane + o0
      hi[f.t] = f.plane + o1
    } else {
      lo[f.t] = f.plane - o1
      hi[f.t] = f.plane - o0
    }
    c.setHex(hex)
    const hidden: V3 = [0, 0, 0]
    hidden[f.t] = -f.side
    for (const [n, vs] of FACES6) {
      if (n[0] === hidden[0] && n[1] === hidden[1] && n[2] === hidden[2]) continue
      const base = pos.length / 3
      for (const v of vs) {
        pos.push(v[0] ? hi[0] : lo[0], v[1] ? hi[1] : lo[1], v[2] ? hi[2] : lo[2])
        nor.push(...n)
        col.push(c.r, c.g, c.b)
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
  }
  /** A flat quad facing out of the wall at distance o from the plane (a painted or printed mark). */
  const quadAt = (f: Face, u0: number, u1: number, y0: number, y1: number, o: number, hex: number): void => {
    c.setHex(hex)
    const base = pos.length / 3
    const n: V3 = [0, 0, 0]
    n[f.t] = f.side
    const pts: [number, number][] = [[u0, y0], [u1, y0], [u1, y1], [u0, y1]]
    const order = f.side * (f.a === 0 ? 1 : -1) > 0 ? pts : pts.slice().reverse()
    for (const [u, y] of order) {
      const p: V3 = [0, y, 0]
      p[f.a] = u
      p[f.t] = f.plane + f.side * o
      pos.push(...p)
      nor.push(...n)
      col.push(c.r, c.g, c.b)
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const digit = (f: Face, u: number, y: number, w: number, h: number, d: number, o: number, hex: number): void => {
    const t = w * 0.2
    const bits = SEG[d]!
    const flip = f.side * (f.a === 0 ? 1 : -1) < 0
    const U = (x0: number, x1: number): [number, number] => (flip ? [u + w - x1, u + w - x0] : [u + x0, u + x1])
    const rects: [number, number, number, number][] = [[0, w, h - t, h], [0, t, h / 2, h], [w - t, w, h / 2, h], [0, w, h / 2 - t / 2, h / 2 + t / 2], [0, t, 0, h / 2], [w - t, w, 0, h / 2], [0, w, 0, t]]
    rects.forEach((r, i) => {
      if (bits[i] === '1') {
        const [p, q] = U(r[0], r[1])
        quadAt(f, p, q, y + r[2], y + r[3], o, hex)
      }
    })
  }

  const dressFace = (host: MapBox, side: 1 | -1): void => {
    const f = faceOf(host, side)
    // the outer face of a perimeter wall looks out of the map: nobody sees it from inside, so it gets nothing
    if (side > 0 ? f.plane >= map.bounds.max[f.t] - 0.01 : f.plane <= map.bounds.min[f.t] + 0.01) return
    const len = f.a1 - f.a0
    const top = Math.min(f.y1 - T.topClearOfCornice, 7.0)
    const place = (kind: DressKind, u0: number, u1: number, y0: number, y1: number, o: number, draw: () => void): void => {
      if (valid(f, host, u0, u1, y0, y1, o)) {
        draw()
        counts[kind]++
        const { lo, hi } = aabb(f, u0, u1, y0, y1, o)
        placed.push({ kind, lo, hi, out: o, face: { a: f.a, t: f.t, side: f.side, plane: f.plane } })
      } else counts.rejected++
    }
    // down-pipes: one about every 7 m, from above the plinth to the cornice (the whole run must be backed)
    for (let u = f.a0 + 1.5 + R() * 6; u < f.a1 - 1.5; u += 11 + R() * 7) {
      const w = 0.09
      const y0 = T.minHeightAboveFloor
      const y1 = Math.min(top, f.y0 + 5.2)
      if (y1 - y0 < 1.5) continue
      place('pipe', u, u + w, y0, y1, 0.045, () => {
        boxAt(f, u, u + w, y0, y1, 0.002, 0.045, 0x59615f)
        for (let y = y0 + 0.9; y < y1 - 0.3; y += 1.9) boxAt(f, u - 0.03, u + w + 0.03, y, y + 0.05, 0.002, 0.05, 0x3f4543)
      })
    }
    // conduit and cable runs: 1.5 to 4 m long, between 2.2 and 3.4 m
    const nCond = Math.floor(len / 16)
    for (let i = 0; i < nCond; i++) {
      const l = 1.5 + R() * 2.5
      const u = f.a0 + 0.6 + R() * Math.max(0.1, len - l - 1.2)
      const y = 2.2 + R() * 1.2
      place('conduit', u, u + l, y, y + 0.05, 0.045, () => boxAt(f, u, u + l, y, y + 0.05, 0.002, 0.045, 0x2d3130))
    }
    // vents and AC grilles (a flat 5 cm panel)
    const nVent = Math.floor(len / 11)
    for (let i = 0; i < nVent; i++) {
      const ac = R() < 0.4
      const w = ac ? 0.8 : 0.5
      const h = ac ? 0.55 : 0.35
      const u = f.a0 + 0.6 + R() * Math.max(0.1, len - w - 1.2)
      const y = ac ? 2.2 + R() * 1.0 : 0.9 + R() * 2.2
      place(ac ? 'ac' : 'vent', u, u + w, y, y + h, ac ? 0.05 : 0.035, () => {
        boxAt(f, u, u + w, y, y + h, 0.002, ac ? 0.045 : 0.03, ac ? 0xaeb1ad : 0x474b49)
        const n = ac ? 4 : 3
        for (let k = 0; k < n; k++) {
          const yy = y + 0.07 + (k * (h - 0.14)) / n
          boxAt(f, u + 0.05, u + w - 0.05, yy, yy + (ac ? 0.025 : 0.02), ac ? 0.045 : 0.03, ac ? 0.05 : 0.035, ac ? 0x4a4e4c : 0x1d201f)
        }
      })
    }
    // wall lamps: a bracket and a small housing
    const nLamp = Math.floor(len / 16)
    for (let i = 0; i < nLamp; i++) {
      const u = f.a0 + 1 + R() * Math.max(0.1, len - 2)
      const y = 2.5 + R() * 0.6
      place('lamp', u, u + 0.2, y, y + 0.14, 0.05, () => {
        boxAt(f, u + 0.08, u + 0.12, y + 0.05, y + 0.09, 0.002, 0.03, 0x2b2e2d)
        boxAt(f, u, u + 0.2, y, y + 0.14, 0.03, 0.05, 0xcfcbbf)
      })
    }
  }

  for (const host of conc) {
    const dx = host.max[0] - host.min[0]
    const dz = host.max[2] - host.min[2]
    if (Math.min(dx, dz) > 1.2 || Math.max(dx, dz) < 2.5 || host.max[1] - host.min[1] < 2.6 || host.min[1] > 0.1) continue
    dressFace(host, 1)
    dressFace(host, -1)
  }
  // signs beside the doorways (invented numbers): a plate and a numeral, both flat; one on each side of each doorway, on both wall faces
  const SW = 0.75
  const SH = 0.45
  for (const bd of map.buildings ?? []) {
    for (const d of bd.doorways) {
      const alongX = d.z1 - d.z0 < d.x1 - d.x0
      const a = alongX ? 0 : 2
      const lo = alongX ? d.x0 : d.z0
      const hi = alongX ? d.x1 : d.z1
      for (const u of [hi + 0.5 + R() * 0.3, lo - 0.5 - SW - R() * 0.3]) {
        const host = conc.find((b) => (alongX ? Math.abs(b.max[2] - d.z1) < 0.05 : Math.abs(b.max[0] - d.x1) < 0.05) && b.min[a]! <= u && b.max[a]! >= u + SW)
        if (!host) {
          counts.rejected++
          continue
        }
        for (const side of [1, -1] as const) {
          const f = faceOf(host, side)
          const y = 1.7
          if (valid(f, host, u, u + SW, y, y + SH, 0.02)) {
            boxAt(f, u, u + SW, y, y + SH, 0.002, 0.02, [0x2f5d4a, 0xd5d2c4, 0x31363a][Math.floor(R() * 3)]!)
            const d1 = Math.floor(R() * 9) + 1
            digit(f, u + 0.12, y + 0.08, 0.2, 0.29, d1, 0.0235, 0xe9e6d8)
            let text = `${d1}`
            if (R() < 0.6) {
              const d2 = Math.floor(R() * 10)
              digit(f, u + 0.42, y + 0.08, 0.2, 0.29, d2, 0.0235, 0xe9e6d8)
              text += `${d2}`
            }
            signs.push(text)
            counts.sign++
            const { lo: blo, hi: bhi } = aabb(f, u, u + SW, y, y + SH, 0.02)
            placed.push({ kind: 'sign', lo: blo, hi: bhi, out: 0.02, face: { a: f.a, t: f.t, side: f.side, plane: f.plane } })
          } else counts.rejected++
        }
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return { geometry: g, placed, counts, signs, triangles: idx.length / 3 }
}
