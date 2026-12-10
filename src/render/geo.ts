// Small geometry kit for the figures and guns (BL-98, BL-99, BL-100): rounded boxes, lathes, tubes, extrusions and tilted limbs,
// each painted with a colour token and a material kind `mk` (BL-104), merged into one vertex-coloured geometry. Built in code from Three.js geometry only (BL-13, BL-14).
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Extents of an axis-aligned box: x0, x1, y0, y1, z0, z1, and an optional tilt about x (rad, about the box centre). */
export type Ext = [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, rx?: number]

/** Merges painted parts (all non-indexed, same attributes) into one geometry. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts)
  if (!g) throw new Error('merge failed')
  g.computeBoundingBox()
  return g
}

/** Triangles of a geometry. */
export function triangles(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3
}

// ---- rounded parts for the soldiers (BL-98, BL-104): smooth normals, a colour token and a material kind `mk` per vertex -------

/** Non-indexed geometry with position, normal, colour (hex converted as `new THREE.Color(hex)` does), the material kind `mk` and the occlusion `bao` (1) only, so every part merges. */
export function paintMk(g: THREE.BufferGeometry, hex: number, mk: number): THREE.BufferGeometry {
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  const out = g.index ? g.toNonIndexed() : g
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k)
  out.morphAttributes = {}
  const c = new THREE.Color(hex)
  const n = out.getAttribute('position').count
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
  out.setAttribute('color', new THREE.BufferAttribute(col, 3))
  out.setAttribute('mk', new THREE.BufferAttribute(new Float32Array(n).fill(mk), 1))
  out.setAttribute('bao', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1)) // baked occlusion (BL-107): 1 is none; `finish` in kit.ts bakes the real values
  out.clearGroups()
  return out
}

/** Lathe about y: `prof` [radius, y] bottom to top, cross-section scaled (sx, sz), centred on (cx, cz). */
export function lathe(prof: [number, number][], seg: number, sx: number, sz: number, hex: number, mk: number, cx = 0, cz = 0): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg)
  g.scale(sx, 1, sz)
  g.translate(cx, 0, cz)
  return paintMk(g, hex, mk)
}

/** A lathe limb from a to b: `prof` [t 0..1 along the limb, radius], both ends closed. */
export function limbL(a: THREE.Vector3, b: THREE.Vector3, prof: [number, number][], hex: number, mk: number, seg = 12): THREE.BufferGeometry {
  const dir = b.clone().sub(a)
  const len = dir.length()
  const pts: [number, number][] = [[0.001, 0], ...prof.map(([t, r]): [number, number] => [r, t * len]), [0.001, len]]
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()))
  g.translate(a.x, a.y, a.z)
  return paintMk(g, hex, mk)
}

/** An ellipsoid with radii (rx, ry, rz) about (cx, cy, cz). */
export function ell(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, hex: number, mk: number, ws = 14, hs = 10): THREE.BufferGeometry {
  return paintMk(new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz).translate(cx, cy, cz), hex, mk)
}

/** A rounded box of the extents `ext` (tilt about x as in `box`), corner radius `r`, `segs` bevel segments. */
export function rbox([x0, x1, y0, y1, z0, z1, rx = 0]: Ext, r: number, hex: number, mk: number, segs = 1): THREE.BufferGeometry {
  const w = Math.abs(x1 - x0)
  const h = Math.abs(y1 - y0)
  const d = Math.abs(z1 - z0)
  const g = new RoundedBoxGeometry(w, h, d, segs, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4))
  if (rx) g.rotateX(rx)
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  return paintMk(g, hex, mk)
}

/** A plain flat-faced box with a kind (the far version's stand-in for a rounded box). */
export function kbox([x0, x1, y0, y1, z0, z1, rx = 0]: Ext, hex: number, mk: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0))
  if (rx) g.rotateX(rx)
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  return paintMk(g, hex, mk)
}

/** A tube of radius `r` along a smooth curve through `points`. */
export function tube(points: THREE.Vector3[], r: number, hex: number, mk: number, seg = 16, rad = 6): THREE.BufferGeometry {
  return paintMk(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), seg, r, rad, false), hex, mk)
}

// ---- gun parts (BL-99, BL-100): bevelled side profiles and kinded cylinders along z -------------------------------------------

/**
 * A side profile of a gun: `pts` [forward distance from the rear end, y] (counter-clockwise or clockwise), extruded `width` across x and
 * bevelled by `bevel` in `segs` steps with creased normals (the prototype's `side`); `segs` 0 is a flat prism (the far version).
 */
export function side(pts: [number, number][], width: number, bevel: number, hex: number, mk: number, segs: number): THREE.BufferGeometry {
  const bt = segs ? Math.min(bevel, width * 0.3) : 0
  const opts = segs
    ? { depth: width - 2 * bt, bevelEnabled: true, bevelThickness: bt, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: segs, curveSegments: 4 }
    : { depth: width, bevelEnabled: false }
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v))), opts)
  g.translate(0, 0, -(width - 2 * bt) / 2)
  g.rotateY(Math.PI / 2) // shape x (forward) -> -z, extrusion -> x
  return paintMk(segs ? toCreasedNormals(g, 0.7) : g, hex, mk)
}

/** A cylinder along z centred on (x, y): radius `r0` at the rear end z0, `r1` at the front end z1 (z1 < z0), `seg` sides, closed. */
export function cylK(x: number, y: number, z0: number, z1: number, r0: number, r1: number, seg: number, hex: number, mk: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, Math.abs(z1 - z0), seg).rotateX(-Math.PI / 2)
  g.translate(x, y, (z0 + z1) / 2)
  return paintMk(g, hex, mk)
}
