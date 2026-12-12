// BL-111: the flat decals of the ground: stains, tyre marks, lane dashes, bay numbers (invented digits) and scraps, as one merged mesh of quads 5 mm above the
// ground. Drawing only. The sim's bullet holes are `decals.ts`; this file is the static ones. Source: specs/reference/battlefield-prototype/ground.js (`buildDecals`).
import * as THREE from 'three'
import type { MapData } from '../map/map'
import { ATLAS } from './gentex'
import { type Zone, zoneAt } from './zones'

/** At most this many triangles (proposed; the prototype's 303 quads are 606). */
export const DECALS = { maxTriangles: 650, lift: 0.005, polygonOffset: { factor: -1, units: -4 } }

type Cell = [number, number, number, number]

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const uvOf = ([x, y, w, h]: Cell): [number, number, number, number] => [x / ATLAS.size[0], 1 - (y + h) / ATLAS.size[1], (x + w) / ATLAS.size[0], 1 - y / ATLAS.size[1]]

export interface StaticDecals {
  mesh: THREE.Mesh
  /** What was placed, by kind; `digits` is every painted bay number as the string of its digits. */
  placed: { stain: number; tyre: number; lane: number; bay: number; debris: number }
  digits: string[]
  triangles: number
}

/**
 * The decals of a map. A decal is a flat quad `DECALS.lift` above the ground, never over a building or within 0.3 m of the footprint of a box whose lowest point is
 * under 0.2 m (water boxes are left out). Deterministic: a seeded sequence per map.
 */
export function buildDecals(map: MapData, zones: Zone[], atlas: THREE.Texture): StaticDecals {
  const { min, max } = map.bounds
  const R = rng(map.id === 'longshore' ? 101 : 202)
  const foot = map.boxes.filter((b) => b.min[1] < 0.2 && b.material !== 'water').map((b) => [b.min[0], b.min[2], b.max[0], b.max[2]] as const)
  const blds = (map.buildings ?? []).map((b) => [b.x0, b.z0, b.x1, b.z1] as const)
  const free = (x: number, z: number, r: number): boolean => {
    if (x - r < min[0] + 1.2 || x + r > max[0] - 1.2 || z - r < min[2] + 1.2 || z + r > max[2] - 1.2) return false
    for (const [x0, z0, x1, z1] of foot) if (x + r > x0 - 0.3 && x - r < x1 + 0.3 && z + r > z0 - 0.3 && z - r < z1 + 0.3) return false
    for (const [x0, z0, x1, z1] of blds) if (x + r > x0 && x - r < x1 && z + r > z0 && z - r < z1) return false
    return true
  }
  const pos: number[] = []
  const uv: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const quad = (cx: number, cz: number, hw: number, hd: number, yaw: number, cell: Cell, rgba: number[]): void => {
    const [u0, v0, u1, v1] = uvOf(cell)
    const base = pos.length / 3
    const c = Math.cos(yaw)
    const s = Math.sin(yaw)
    for (const [lx, lz, u, v] of [[-hw, -hd, u0, v1], [-hw, hd, u0, v0], [hw, hd, u1, v0], [hw, -hd, u1, v1]] as const) {
      pos.push(cx + lx * c + lz * s, min[1] + DECALS.lift, cz - lx * s + lz * c)
      uv.push(u, v)
      col.push(...rgba)
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const placed = { stain: 0, tyre: 0, lane: 0, bay: 0, debris: 0 }
  const digits: string[] = []
  const hard = zones.filter((z) => z.kind === 0)
  // oil and grime stains, mostly on the hard zones
  for (let i = 0, tries = 0; i < 110 && tries < 4000; tries++) {
    const x = min[0] + R() * (max[0] - min[0])
    const z = min[2] + R() * (max[2] - min[2])
    if (zoneAt(zones, x, z) < 0 && R() < 0.8) continue
    const r = 0.3 + R() * 0.7
    if (!free(x, z, r * Math.SQRT2)) continue // the square is turned: its corners reach r x 1.41
    const a = 0.5 + R() * 0.4
    quad(x, z, r, r, R() * 6.28, ATLAS.stain[Math.floor(R() * 3)]!, R() < 0.3 ? [0.28, 0.16, 0.08, a * 0.8] : [0.03, 0.03, 0.035, a])
    i++
    placed.stain++
  }
  // tyre marks along the streets
  for (const q of hard) {
    const alongX = q.r[2] - q.r[0] > q.r[3] - q.r[1]
    const n = Math.round((alongX ? q.r[2] - q.r[0] : q.r[3] - q.r[1]) / 14)
    for (let i = 0; i < n; i++) {
      const t = (i + 0.3 + R() * 0.4) / n
      const lane = 0.2 + R() * 0.6
      const x = alongX ? q.r[0] + t * (q.r[2] - q.r[0]) : q.r[0] + lane * (q.r[2] - q.r[0])
      const z = alongX ? q.r[1] + lane * (q.r[3] - q.r[1]) : q.r[1] + t * (q.r[3] - q.r[1])
      const len = 4 + R() * 4
      if (!free(x, z, Math.hypot(len / 2, 0.75))) continue
      quad(x, z, len / 2, 0.75, alongX ? 0 : Math.PI / 2, ATLAS.tyre, [0.02, 0.02, 0.02, 0.5 + R() * 0.3])
      placed.tyre++
    }
  }
  // lane paint: a dashed centre line down the long street
  if (hard[0]) {
    const av = hard[0]
    const alongX = av.r[2] - av.r[0] > av.r[3] - av.r[1]
    const c = alongX ? (av.r[1] + av.r[3]) / 2 : (av.r[0] + av.r[2]) / 2
    const a0 = (alongX ? av.r[0] : av.r[1]) + 3
    const a1 = (alongX ? av.r[2] : av.r[3]) - 3
    for (let a = a0; a < a1; a += 5) {
      const x = alongX ? a + 1.25 : c
      const z = alongX ? c : a + 1.25
      if (!free(x, z, 1.3)) continue
      quad(x, z, 1.25, 0.08, alongX ? 0 : Math.PI / 2, ATLAS.solid, [0.78, 0.66, 0.16, 0.9])
      placed.lane++
    }
  }
  // bay numbers on the aprons: one or two digits, invented
  for (const q of zones.filter((z) => z.kind === 1)) {
    const n = Math.round(((q.r[2] - q.r[0]) * (q.r[3] - q.r[1])) / 150)
    for (let i = 0; i < n; i++) {
      const x = q.r[0] + 2 + R() * (q.r[2] - q.r[0] - 4)
      const z = q.r[1] + 2 + R() * (q.r[3] - q.r[1] - 4)
      if (!free(x, z, 1.4)) continue
      const num = 1 + Math.floor(R() * 29)
      const d1 = Math.floor(num / 10)
      const d2 = num % 10
      const yaw = R() < 0.5 ? 0 : Math.PI / 2
      const s = 0.55
      const ox = Math.cos(yaw) * 0.4
      const oz = -Math.sin(yaw) * 0.4
      if (d1) quad(x - ox, z - oz, 0.25 * s * 1.1, 0.45 * s * 1.1, yaw, ATLAS.digit[d1]!, [0.85, 0.85, 0.8, 0.85])
      quad(x + ox * (d1 ? 1 : 0), z + oz * (d1 ? 1 : 0), 0.25 * s * 1.1, 0.45 * s * 1.1, yaw, ATLAS.digit[d2]!, [0.85, 0.85, 0.8, 0.85])
      digits.push(`${d1 || ''}${d2}`)
      placed.bay++
    }
  }
  // flat scraps, everywhere
  const tints = [[0.38, 0.36, 0.31], [0.18, 0.15, 0.06], [0.22, 0.21, 0.19], [0.25, 0.28, 0.29]]
  for (let i = 0, tries = 0; i < 140 && tries < 3000; tries++) {
    const x = min[0] + R() * (max[0] - min[0])
    const z = min[2] + R() * (max[2] - min[2])
    if (!free(x, z, 0.32)) continue // a scrap is at most 0.22 half-size, turned
    const k = Math.floor(R() * 4)
    quad(x, z, 0.1 + R() * 0.12, 0.1 + R() * 0.12, R() * 6.28, ATLAS.debris[k]!, [...tints[k]!, 0.9])
    i++
    placed.debris++
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4))
  g.setIndex(idx)
  const mat = new THREE.MeshLambertMaterial({
    map: atlas,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: DECALS.polygonOffset.factor,
    polygonOffsetUnits: DECALS.polygonOffset.units,
  })
  const mesh = new THREE.Mesh(g, mat)
  mesh.castShadow = false
  mesh.receiveShadow = false
  mesh.renderOrder = 1
  mesh.name = 'staticDecals'
  return { mesh, placed, digits, triangles: idx.length / 3 }
}
