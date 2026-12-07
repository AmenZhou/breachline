// Small geometry kit for the figures and guns (BL-98, BL-99, BL-100): painted boxes, prisms, cylinders and tilted limbs,
// merged into one vertex-coloured geometry. Built in code from Three.js geometry only (BL-13, BL-14).
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Extents of an axis-aligned box: x0, x1, y0, y1, z0, z1, and an optional tilt about x (rad, about the box centre). */
export type Ext = [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, rx?: number]

/** Paints every vertex with a colour token (sRGB hex, converted the way `new THREE.Color(hex)` is) and drops the uv. */
export function paint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g
  out.deleteAttribute('uv')
  const c = new THREE.Color(hex)
  const n = out.getAttribute('position').count
  const a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3)
  out.setAttribute('color', new THREE.BufferAttribute(a, 3))
  return out
}

export function box([x0, x1, y0, y1, z0, z1, rx = 0]: Ext, hex: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0))
  if (rx) g.rotateX(rx)
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  return paint(g, hex)
}

/** A box along the line a to b (length |ab|), `w` wide (horizontal) by `d` thick in section. Used for the baked arms. */
export function limb(a: THREE.Vector3, b: THREE.Vector3, w: number, d: number, hex: number): THREE.BufferGeometry {
  const dir = b.clone().sub(a)
  const g = new THREE.BoxGeometry(w, dir.length(), d)
  const y = dir.normalize()
  const x = new THREE.Vector3().crossVectors(y, new THREE.Vector3(0, 1, 0))
  if (x.lengthSq() < 1e-8) x.set(1, 0, 0)
  x.normalize()
  g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)))
  const m = a.clone().add(b).multiplyScalar(0.5)
  g.translate(m.x, m.y, m.z)
  return paint(g, hex)
}

/** A box whose top face is (wTop x dTop) and bottom face (wBot x dBot), between y0 and y1. */
export function frustum(wTop: number, dTop: number, wBot: number, dBot: number, y0: number, y1: number, cx: number, cz: number, hex: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, y1 - y0, 1)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const top = p.getY(i) > 0
    p.setX(i, p.getX(i) * (top ? wTop : wBot))
    p.setZ(i, p.getZ(i) * (top ? dTop : dBot))
  }
  g.translate(cx, (y0 + y1) / 2, cz)
  g.computeVertexNormals()
  return paint(g, hex)
}

/** Octagonal prism along z with bevelled long edges (28 triangles): the finer first-person parts. */
export function prism([x0, x1, y0, y1, z0, z1]: Ext, bevel: number, hex: number): THREE.BufferGeometry {
  const w = Math.abs(x1 - x0) / 2
  const h = Math.abs(y1 - y0) / 2
  const b = Math.min(bevel, w * 0.9, h * 0.9)
  const s = new THREE.Shape()
  s.moveTo(-w + b, -h)
  for (const [x, y] of [[w - b, -h], [w, -h + b], [w, h - b], [w - b, h], [-w + b, h], [-w, h - b], [-w, -h + b]]) s.lineTo(x!, y!)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.abs(z1 - z0), bevelEnabled: false })
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, Math.min(z0, z1))
  return paint(g, hex)
}

/** A cylinder along z centred on (x, y), radius `rRear` at z0 (the larger z) and `rFront` at z1. */
export function cyl(x: number, y: number, z0: number, z1: number, rRear: number, rFront: number, seg: number, hex: number): THREE.BufferGeometry {
  const zr = Math.max(z0, z1)
  const zf = Math.min(z0, z1)
  const g = new THREE.CylinderGeometry(rRear, rFront, zr - zf, seg).rotateX(Math.PI / 2)
  g.translate(x, y, (zr + zf) / 2)
  return paint(g, hex)
}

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
