// Building detail for the textured world (BL-106): neighbour-aware seam masks, the baked ground-contact grid and the merged trim mesh.
// Pure functions of the map, so the tests need no renderer. Drawing only: no box is added to or changed in `map.boxes`, the sim never sees any
// of it, and it exists only when BL-105's textures are loaded. The prototype is specs/reference/world-prototype.js; the corrections of
// the spec (frames one box per wall face, door bars from the floor, plinth dropped at a stair run, the indoor floor) are noted where they apply.
import * as THREE from 'three'
import type { Building, MapBox, MapData } from '../map/map'
import { LOOK } from './look'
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
