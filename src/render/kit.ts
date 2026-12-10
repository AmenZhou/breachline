// Part builders for the round-3 soldiers and guns (BL-98, BL-99, BL-100), after specs/reference/figures-prototype-r3/kit.js: sweeps (lofts), slabs,
// plates with holes, fold tubes, and `finish`, which bakes the vertex occlusion `bao` (BL-107) from proxy capsules of the other parts. Built on geo.ts.
// Ported from the prototype's JavaScript: the geometry numbers are the spec's, the tests read the result.
import * as THREE from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { cylK, ell, type Ext, kbox, limbL, merge, paintMk, tube } from './geo'
import { MK } from './surface'

export { paintMk, kbox, cylK, limbL, tube, ell, THREE }
export const LEATHER = MK.leather
export const V3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z)

/** A point of an outline or a hole: [u, v]. */
export type Pt = [number, number]
type Pos = THREE.Vector3 | [number, number, number]

/** One part of a list: its geometry and the owner id that keeps it from occluding itself in the AO bake. */
export interface Part {
  g: THREE.BufferGeometry
  owner: number
}
/** A part list: `add(owner, ...geometries)`; `tag` names the parts added next (kept on `g.userData.tag`). */
export type PartList = Part[] & { tag: string; add(owner: number, ...gs: THREE.BufferGeometry[]): void }

export const parts = (): PartList => {
  const items: Part[] = []
  const list: PartList = Object.assign(items, {
    tag: '',
    add: (owner: number, ...gs: THREE.BufferGeometry[]): void => {
      for (const g of gs) {
        g.userData.tag = list.tag
        items.push({ g, owner })
      }
    },
  })
  return list
}

/** Cylinder along x from x0 to x1 at (y, z). */
export function cylX(x0: number, x1: number, y: number, z: number, r0: number, r1: number, seg: number, hex: number, mk: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, Math.abs(x1 - x0), seg).rotateZ(-Math.PI / 2)
  g.translate((x0 + x1) / 2, y, z)
  return paintMk(g, hex, mk)
}
/** Cylinder along y from y0 to y1 at (x, z). */
export function cylY(y0: number, y1: number, x: number, z: number, r0: number, r1: number, seg: number, hex: number, mk: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, Math.abs(y1 - y0), seg)
  g.translate(x, (y0 + y1) / 2, z)
  return paintMk(g, hex, mk)
}
// ---- vertex AO from proxy capsules (a, b, r, owner); the IQ sphere-occlusion formula on the closest point of each capsule axis ----

/** A capsule of the AO bake: axis a to b, radius r, and the owner id of the part it stands for. */
export interface Capsule {
  a: THREE.Vector3
  b: THREE.Vector3
  r: number
  owner: number
}

export function finish(list: Part[], proxies: Capsule[] = [], offset = V3(0, 0, 0), strength = 0.9): THREE.BufferGeometry {
  const gs = list.map(({ g }) => {
    const n = g.getAttribute('position').count
    g.setAttribute('bao', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1))
    return g
  })
  const owners: number[] = []
  list.forEach(({ owner }, i) => {
    const n = gs[i]!.getAttribute('position').count
    for (let k = 0; k < n; k++) owners.push(owner)
  })
  const g = merge(gs)
  if (proxies.length) {
    const pos = g.getAttribute('position')
    const nor = g.getAttribute('normal')
    const bao = g.getAttribute('bao')
    const c = V3(0, 0, 0), ab = V3(0, 0, 0), ap = V3(0, 0, 0)
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i) + offset.x, vy = pos.getY(i) + offset.y, vz = pos.getZ(i) + offset.z
      const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i)
      let ao = 1
      for (const p of proxies) {
        if (p.owner === owners[i]) continue
        ab.copy(p.b).sub(p.a)
        ap.set(vx - p.a.x, vy - p.a.y, vz - p.a.z)
        const t = Math.max(0, Math.min(1, ap.dot(ab) / (ab.lengthSq() || 1)))
        c.copy(p.a).addScaledVector(ab, t)
        const dx = c.x - vx, dy = c.y - vy, dz = c.z - vz
        const d2 = dx * dx + dy * dy + dz * dz
        if (d2 > p.r * p.r * 36) continue
        const d = Math.sqrt(d2) || 1e-6
        const cos = (nx * dx + ny * dy + nz * dz) / d
        if (cos <= 0) continue
        ao *= 1 - strength * Math.min(1, (cos * p.r * p.r) / d2)
      }
      bao.setX(i, Math.max(0.3, ao))
    }
  }
  return g
}
export const cap = (a: [number, number, number], b: [number, number, number], r: number, owner: number): Capsule => ({ a: V3(...a), b: V3(...b), r, owner })

// ================= round 2 builders: sweeps (lofts), slabs, plates with holes, fold tubes =================

/** Outline of a rounded rectangle, counter-clockwise, 4 * (cs + 1) points. u = width axis, v = height axis. */
export function rrect(w: number, h: number, r: number, cs = 1, cx = 0, cy = 0): Pt[] {
  const hw = w / 2, hh = h / 2, rr = Math.max(1e-5, Math.min(r, hw, hh))
  const out: Pt[] = []
  const corners: [number, number, number][] = [[hw - rr, -hh + rr, -Math.PI / 2], [hw - rr, hh - rr, 0], [-hw + rr, hh - rr, Math.PI / 2], [-hw + rr, -hh + rr, Math.PI]]
  for (const [x, y, a0] of corners) {
    for (let i = 0; i <= cs; i++) { const a = a0 + (i / cs) * (Math.PI / 2); out.push([cx + x + rr * Math.cos(a), cy + y + rr * Math.sin(a)]) }
  }
  return out
}
/** A circle (or an ellipse), n points. */
export const circ = (r: number, n = 12, ry = r, cx = 0, cy = 0): Pt[] => Array.from({ length: n }, (_, i): Pt => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + ry * Math.sin((i / n) * Math.PI * 2)])
/** Superellipse ring (exponent e: 2 = ellipse, higher = squarer). */
export const sring = (rx: number, ry: number, e = 2.4, n = 20, cx = 0, cy = 0): Pt[] => Array.from({ length: n }, (_, i): Pt => {
  const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
  return [cx + rx * Math.sign(c) * Math.abs(c) ** (2 / e), cy + ry * Math.sign(s) * Math.abs(s) ** (2 / e)]
})

/**
 * Sweeps an outline along a polyline: `outlineAt(i)` gives the section i as [u, v] points (same count everywhere), u along `side`, v along `upv`,
 * with side = dir x up and upv = side x dir. `dir` fixes the direction for straight sweeps (also lets two sections share a point, a step).
 * Closed with fan caps, normals creased (smooth round corners, hard flat edges).
 */
export function sweep(
  points: Pos[],
  outlineAt: (i: number) => Pt[],
  up: THREE.Vector3 | ((i: number) => THREE.Vector3),
  hex: number,
  mk: number,
  { dir = null, caps = true, crease = 0.9 }: { dir?: THREE.Vector3 | null; caps?: boolean; crease?: number } = {},
): THREE.BufferGeometry {
  const P = points.map((p) => (Array.isArray(p) ? V3(...p) : p))
  const pos: number[] = []
  const n = outlineAt(0).length
  P.forEach((p, i) => {
    const t = dir ? dir.clone().normalize() : P[Math.min(i + 1, P.length - 1)]!.clone().sub(P[Math.max(i - 1, 0)]!).normalize()
    const upv0 = typeof up === 'function' ? up(i) : up
    const side = new THREE.Vector3().crossVectors(t, upv0).normalize()
    const v = new THREE.Vector3().crossVectors(side, t)
    for (const [a, b] of outlineAt(i)) pos.push(p.x + side.x * a + v.x * b, p.y + side.y * a + v.y * b, p.z + side.z * a + v.z * b)
  })
  const idx: number[] = []
  for (let i = 0; i < P.length - 1; i++) {
    for (let k = 0; k < n; k++) {
      const a = i * n + k, b = i * n + ((k + 1) % n), c = (i + 1) * n + k, d = (i + 1) * n + ((k + 1) % n)
      idx.push(a, c, b, b, c, d)
    }
  }
  if (caps) {
    const cen = (r: number): number => { let x = 0, y = 0, z = 0; for (let k = 0; k < n; k++) { x += pos[(r * n + k) * 3]!; y += pos[(r * n + k) * 3 + 1]!; z += pos[(r * n + k) * 3 + 2]! } pos.push(x / n, y / n, z / n); return pos.length / 3 - 1 }
    const c0 = cen(0), c1 = cen(P.length - 1)
    const e = (P.length - 1) * n
    for (let k = 0; k < n; k++) { idx.push(c0, k, (k + 1) % n); idx.push(c1, e + ((k + 1) % n), e + k) }
  }
  // orientation by signed volume
  let vol = 0
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i]! * 3, b = idx[i + 1]! * 3, c = idx[i + 2]! * 3
    vol += pos[a]! * (pos[b + 1]! * pos[c + 2]! - pos[b + 2]! * pos[c + 1]!) - pos[a + 1]! * (pos[b]! * pos[c + 2]! - pos[b + 2]! * pos[c]!) + pos[a + 2]! * (pos[b]! * pos[c + 1]! - pos[b + 1]! * pos[c]!)
  }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]!; idx[i + 1] = idx[i + 2]!; idx[i + 2] = t }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  return paintMk(toCreasedNormals(g, crease), hex, mk)
}

const UPY = V3(0, 1, 0)
/** A rounded slab with the extents of a box: a two-section sweep along z (cs 1 = chamfered corners, 2 = round). */
export function slab([x0, x1, y0, y1, z0, z1]: Ext, r: number, hex: number, mk: number, cs = 1): THREE.BufferGeometry {
  const o = rrect(Math.abs(x1 - x0), Math.abs(y1 - y0), r, cs, (x0 + x1) / 2, (y0 + y1) / 2)
  return sweep([V3(0, 0, z0), V3(0, 0, z1)], () => o, UPY, hex, mk, { dir: V3(0, 0, -1) })
}
/** A section of `zloft`: at z, width w (x), from y0 to y1, corner radius r (default 0.006), centre offset cx. */
export interface Section {
  z: number
  w: number
  y0: number
  y1: number
  r?: number
  cx?: number
}
/** Sweep along z through sections (rounded rectangles), x = width, y = height. */
export function zloft(secs: Section[], hex: number, mk: number, cs = 1, crease = 0.9): THREE.BufferGeometry {
  return sweep(secs.map((s) => V3(0, 0, s.z)), (i) => { const s = secs[i]!; return rrect(s.w, s.y1 - s.y0, s.r ?? 0.006, cs, s.cx ?? 0, (s.y0 + s.y1) / 2) }, UPY, hex, mk, { dir: V3(0, 0, -1), crease })
}

/** A plate across x with outline [z-forward u, y v] and holes, thickness t, centred on x = xc. Flat, no bevel. */
export function plateH(pts: Pt[], t: number, xc: number, hex: number, mk: number, holes: Pt[][] = []): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)))
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([u, v]) => new THREE.Vector2(u, v))))
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 3 })
  g.translate(0, 0, -t / 2)
  g.rotateY(Math.PI / 2)
  g.translate(xc, 0, 0)
  return paintMk(toCreasedNormals(g, 0.7), hex, mk)
}
/** A rounded slot outline (stadium), centre (cu, cv), length l along u, height h, 8 points. */
export const slot = (cu: number, cv: number, l: number, h: number): Pt[] => { const hl = l / 2, hh = h / 2, c = hh * 0.55; return [[cu - hl + c, cv - hh], [cu + hl - c, cv - hh], [cu + hl, cv - c], [cu + hl, cv + c], [cu + hl - c, cv + hh], [cu - hl + c, cv + hh], [cu - hl, cv + c], [cu - hl, cv - c]] }

/**
 * A tube from a to b with radius `r(t)` and a fold displacement `fold(t, angle)` in metres (rings of bunched cloth, creases), `seg` points round,
 * `n` rings along. Closed at both ends.
 */
export function foldTube(
  a: THREE.Vector3,
  b: THREE.Vector3,
  r: (t: number) => number,
  fold: ((t: number, angle: number) => number) | null,
  seg: number,
  n: number,
  hex: number,
  mk: number,
  { ex = 1, ez = 1, crease = 1.0 }: { ex?: number; ez?: number; crease?: number } = {},
): THREE.BufferGeometry {
  const pts = Array.from({ length: n + 1 }, (_, i) => a.clone().lerp(b, i / n))
  const dir = b.clone().sub(a).normalize()
  const up = Math.abs(dir.y) < 0.9 ? UPY : V3(1, 0, 0)
  return sweep(pts, (i) => { const t = i / n; return Array.from({ length: seg }, (_, k): Pt => { const th = (k / seg) * Math.PI * 2; const rr = r(t) + (fold ? fold(t, th) : 0); return [rr * Math.cos(th) * ex, rr * Math.sin(th) * ez] }) }, up, hex, mk, { dir, crease })
}
