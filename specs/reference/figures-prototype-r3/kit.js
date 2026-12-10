// THROWAWAY prototype kit for the finer guns and soldiers: part builders on the game's own geo.ts, baked vertex AO from proxy capsules,
// and the figure material patched with photo detail normals (real scale), vertex AO and edge wear. Changes nothing in the game.
import * as THREE from 'three'
import { paintMk, rbox, kbox, cylK, limbL, tube, ell, lathe, merge, triangles } from '../../../src/render/geo.ts'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MK, figureMaterial } from '../../../src/render/surface.ts'

export { paintMk, rbox, kbox, cylK, limbL, tube, ell, lathe, triangles, THREE }
export const LEATHER = 8
export const V3 = (x, y, z) => new THREE.Vector3(x, y, z)

/** A part list: `add(owner, ...geometries)`. The owner id keeps a part from occluding itself in the AO bake. */
export const parts = () => {
  const list = []
  list.tag = ''
  list.add = (owner, ...gs) => { for (const g of gs) { g.userData.tag = list.tag; list.push({ g, owner }) } }
  return list
}

/** Extruded side profile with optional holes (lightening cut-outs). Same convention as the game's `side`: shape x = forward (-z), extrusion across x. */
export function sideH(pts, width, bevel, hex, mk, segs = 3, holes = []) {
  const bt = Math.min(bevel, width * 0.3)
  const shape = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)))
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([u, v]) => new THREE.Vector2(u, v))))
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - 2 * bt, bevelEnabled: true, bevelThickness: bt, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: segs, curveSegments: 6 })
  g.translate(0, 0, -(width - 2 * bt) / 2)
  g.rotateY(Math.PI / 2)
  return paintMk(toCreasedNormals(g, 0.7), hex, mk)
}

/** A closed polyline of an ellipse for holes. */
export const oval = (cu, cv, ru, rv, n = 14) => Array.from({ length: n }, (_, i) => [cu + ru * Math.cos((i / n) * Math.PI * 2), cv + rv * Math.sin((i / n) * Math.PI * 2)])

/** Cylinder along x from x0 to x1 at (y, z). */
export function cylX(x0, x1, y, z, r0, r1, seg, hex, mk) {
  const g = new THREE.CylinderGeometry(r1, r0, Math.abs(x1 - x0), seg).rotateZ(-Math.PI / 2)
  g.translate((x0 + x1) / 2, y, z)
  return paintMk(g, hex, mk)
}
/** Cylinder along y from y0 to y1 at (x, z). */
export function cylY(y0, y1, x, z, r0, r1, seg, hex, mk) {
  const g = new THREE.CylinderGeometry(r1, r0, Math.abs(y1 - y0), seg)
  g.translate(x, (y0 + y1) / 2, z)
  return paintMk(g, hex, mk)
}
/** A screw head: short cylinder on a face (axis 'x' | 'y' | 'z', dir +-1) with a slot. */
export function screw(x, y, z, axis, dir, r, hex, slotHex) {
  const h = r * 0.45
  const mk = MK.metal
  const out = []
  if (axis === 'x') { out.push(cylX(x, x + dir * h, y, z, r, r, 8, hex, mk)); out.push(kbox([x + dir * h, x + dir * (h + 0.0004), y - r * 0.15, y + r * 0.15, z - r * 0.8, z + r * 0.8], slotHex, mk)) }
  else if (axis === 'y') { out.push(cylY(y, y + dir * h, x, z, r, r, 8, hex, mk)); out.push(kbox([x - r * 0.8, x + r * 0.8, y + dir * h, y + dir * (h + 0.0004), z - r * 0.15, z + r * 0.15], slotHex, mk)) }
  else { out.push(cylK(x, y, z, z + dir * h, r, r, 8, hex, mk)); out.push(kbox([x - r * 0.8, x + r * 0.8, y - r * 0.15, y + r * 0.15, z + dir * h, z + dir * (h + 0.0004)], slotHex, mk)) }
  return out
}
/** n ridges across z from a (rear) to b (front), each t thick: a Picatinny-style rail. */
export function teeth(x, y0, y1, a, b, n, t, hex, mk) {
  return Array.from({ length: n }, (_, i) => {
    const z = a + ((b + t - a) * i) / Math.max(1, n - 1)
    return kbox([-x, x, y0, y1, z, z - t], hex, mk)
  })
}

/** Rotates a geometry into a frame given by a Matrix4 (used for hands: built in a canonical frame, then placed). */
export const place = (gs, m) => gs.map((g) => g.applyMatrix4(m))

// ---- vertex AO from proxy capsules (a, b, r, owner); the IQ sphere-occlusion formula on the closest point of each capsule axis ----

export function finish(list, proxies = [], offset = V3(0, 0, 0), strength = 0.9) {
  const gs = list.map(({ g }) => {
    const n = g.getAttribute('position').count
    g.setAttribute('bao', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1))
    return g
  })
  const owners = []
  list.forEach(({ owner }, i) => { const n = gs[i].getAttribute('position').count; for (let k = 0; k < n; k++) owners.push(owner) })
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
  g.userData.ownersCount = list.length
  const per = {}
  list.forEach(({ g: gg }, i) => { const t = gg.userData.tag || '-'; per[t] = (per[t] ?? 0) + gs[i].getAttribute('position').count / 3 })
  g.userData.tagTris = per
  return g
}
export const cap = (a, b, r, owner) => ({ a: V3(...a), b: V3(...b), r, owner })

// ---- the detail textures (normal maps only), real scale ------------------------------------------------------------------------

let detail = null
export async function loadDetail(renderer) {
  if (detail) return detail
  const loader = new THREE.TextureLoader()
  const one = async (pack) => {
    const t = await new Promise((res, rej) => loader.load(`/tex/${pack}/${pack}_nor_gl_1k.jpg`, res, undefined, rej))
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    renderer.initTexture(t)
    return t
  }
  const [fab, web, lea, poly, met] = await Promise.all(['stretch_poplin', 'bi_stretch', 'fabric_leather_02', 'weathered_pvc_tank', 'blue_metal_plate'].map(one))
  detail = { fab, web, lea, poly, met, gpuBytes: 4 * 1024 * 1024 * 4 * (4 / 3) } // the prototype's harness also summed the file sizes here; the spec states them (BL-107)
  return detail
}

const DECL_V = 'attribute float mk;\nattribute float bao;\nvarying float vBao;\nvarying vec3 vBlN;'
const DECL_F = /* glsl */ `
varying float vBao; varying vec3 vBlN;
uniform sampler2D tFab; uniform sampler2D tWeb; uniform sampler2D tLea; uniform sampler2D tPoly; uniform sampler2D tMet; uniform float uDetail;
float blScale(float k) { return k < 1.5 ? 3.57 : (k < 2.5 ? 3.77 : (k < 3.5 ? 1.015 : (k < 4.5 ? 0.4 : (k < 6.5 ? 0.0 : (k < 7.5 ? 0.4 : 2.0))))); }
vec3 blSampleK(float k, vec2 uv, vec2 dx, vec2 dy) {
  if (k < 1.5) return textureGrad(tFab, uv, dx, dy).xyz * 2.0 - 1.0;
  if (k < 2.5) return textureGrad(tWeb, uv, dx, dy).xyz * 2.0 - 1.0;
  if (k < 3.5) return textureGrad(tPoly, uv, dx, dy).xyz * 2.0 - 1.0;
  if (k < 4.5 || (k > 6.5 && k < 7.5)) return textureGrad(tMet, uv, dx, dy).xyz * 2.0 - 1.0;
  if (k > 7.5) return textureGrad(tLea, uv, dx, dy).xyz * 2.0 - 1.0;
  return vec3(0.0, 0.0, 1.0);
}
vec3 blTbn(vec3 p0, vec3 p1, vec3 N, vec2 st0, vec2 st1, vec3 mapN) {
  vec3 q1p = cross(p1, N); vec3 q0p = cross(N, p0);
  vec3 T = q1p * st0.x + q0p * st1.x; vec3 B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B)); float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  return normalize(mat3(T * sc, B * sc, N) * mapN);
}
vec3 blDetailNormal(vec3 N, float k, vec3 viewPos) {
  float s = blScale(k);
  if (s <= 0.0) return N;
  vec3 q = vBlO * s; vec3 qx = dFdx(q); vec3 qy = dFdy(q);
  vec3 p0 = dFdx(viewPos); vec3 p1 = dFdy(viewPos);
  vec3 w = pow(abs(normalize(vBlN)), vec3(6.0)); w /= (w.x + w.y + w.z);
  float amp = uDetail * (k > 2.5 && k < 3.5 ? 0.7 : 1.0);
  vec3 dn = vec3(0.0);
  if (w.x > 0.02) { vec3 m = blSampleK(k, q.zy, qx.zy, qy.zy); m.xy *= amp; dn += w.x * (blTbn(p0, p1, N, qx.zy, qy.zy, m) - N); }
  if (w.y > 0.02) { vec3 m = blSampleK(k, q.xz, qx.xz, qy.xz); m.xy *= amp; dn += w.y * (blTbn(p0, p1, N, qx.xz, qy.xz, m) - N); }
  if (w.z > 0.02) { vec3 m = blSampleK(k, q.xy, qx.xy, qy.xy); m.xy *= amp; dn += w.z * (blTbn(p0, p1, N, qx.xy, qy.xy, m) - N); }
  return normalize(N + dn);
}
`
const EDGE = /* glsl */ `
{
  float ew = smoothstep(0.035, 0.14, length(fwidth(vNormal)));
  if (blK > 3.5 && blK < 4.5 || blK > 6.5 && blK < 7.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.5, 0.48), 0.4 * ew); // bare metal on worn edges
  else if (blK > 2.5 && blK < 3.5) diffuseColor.rgb *= 1.0 + 0.45 * ew;
}
`

/** The game's figure material plus: detail normals at real scale (stretch_poplin, bi_stretch, leather, weathered_pvc_tank, blue_metal_plate), baked vertex AO, edge wear. */
export function protoMaterial(team, env, d, amount = 1) {
  const m = figureMaterial(team, env)
  const orig = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    orig.call(m, s, r)
    s.uniforms.tFab = { value: d.fab }; s.uniforms.tWeb = { value: d.web }; s.uniforms.tLea = { value: d.lea }
    s.uniforms.tPoly = { value: d.poly }; s.uniforms.tMet = { value: d.met }; s.uniforms.uDetail = m.userData.uDetail = { value: amount }
    s.vertexShader = s.vertexShader
      .replace('attribute float mk;', DECL_V)
      .replace('vBlO = position; vBlK = mk;', 'vBlO = position; vBlK = mk; vBao = bao; vBlN = normal;')
    s.fragmentShader = s.fragmentShader
      .replace('uniform vec3 camo0;', `${DECL_F}\nuniform vec3 camo0;`)
      .replace('// scuffed edges', `\n${EDGE}`)
      .replace(/(roughnessFactor = blK[^;]*;)/, '$1 if (blK > 7.5) roughnessFactor = 0.78;')
      .replace(/(metalnessFactor = blK[^;]*;)/, '$1 if (blK > 7.5) metalnessFactor = 0.0;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vBao; reflectedLight.directDiffuse *= mix(1.0, vBao, 0.5); reflectedLight.indirectSpecular *= vBao;')
      .replace('faceDirection); }', 'faceDirection); if (uDetail > 0.0) normal = blDetailNormal(normal, floor(vBlK + 0.5), -vViewPosition); }')
  }
  m.customProgramCacheKey = () => 'bl-proto-figure'
  return m
}
export { MK }

// ================= round 2 builders: sweeps (lofts), slabs, plates with holes, fold tubes =================

/** Outline of a rounded rectangle, counter-clockwise, 4 * (cs + 1) points. u = width axis, v = height axis. */
export function rrect(w, h, r, cs = 1, cx = 0, cy = 0) {
  const hw = w / 2, hh = h / 2, rr = Math.max(1e-5, Math.min(r, hw, hh))
  const out = []
  for (const [x, y, a0] of [[hw - rr, -hh + rr, -Math.PI / 2], [hw - rr, hh - rr, 0], [-hw + rr, hh - rr, Math.PI / 2], [-hw + rr, -hh + rr, Math.PI]]) {
    for (let i = 0; i <= cs; i++) { const a = a0 + (i / cs) * (Math.PI / 2); out.push([cx + x + rr * Math.cos(a), cy + y + rr * Math.sin(a)]) }
  }
  return out
}
/** A circle (or an ellipse), n points. */
export const circ = (r, n = 12, ry = r, cx = 0, cy = 0) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + ry * Math.sin((i / n) * Math.PI * 2)])
/** Superellipse ring (exponent e: 2 = ellipse, higher = squarer). */
export const sring = (rx, ry, e = 2.4, n = 20, cx = 0, cy = 0) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
  return [cx + rx * Math.sign(c) * Math.abs(c) ** (2 / e), cy + ry * Math.sign(s) * Math.abs(s) ** (2 / e)]
})

/**
 * Sweeps an outline along a polyline: `outlineAt(i)` gives the section i as [u, v] points (same count everywhere), u along `side`, v along `upv`,
 * with side = dir x up and upv = side x dir. `dir` fixes the direction for straight sweeps (also lets two sections share a point, a step).
 * Closed with fan caps, normals creased (smooth round corners, hard flat edges).
 */
export function sweep(points, outlineAt, up, hex, mk, { dir = null, caps = true, crease = 0.9 } = {}) {
  const P = points.map((p) => (p.isVector3 ? p : V3(...p)))
  const pos = []
  const n = outlineAt(0).length
  P.forEach((p, i) => {
    const t = dir ? dir.clone().normalize() : P[Math.min(i + 1, P.length - 1)].clone().sub(P[Math.max(i - 1, 0)]).normalize()
    const upv0 = typeof up === 'function' ? up(i) : up
    const side = new THREE.Vector3().crossVectors(t, upv0).normalize()
    const v = new THREE.Vector3().crossVectors(side, t)
    for (const [a, b] of outlineAt(i)) pos.push(p.x + side.x * a + v.x * b, p.y + side.y * a + v.y * b, p.z + side.z * a + v.z * b)
  })
  const idx = []
  for (let i = 0; i < P.length - 1; i++) {
    for (let k = 0; k < n; k++) {
      const a = i * n + k, b = i * n + ((k + 1) % n), c = (i + 1) * n + k, d = (i + 1) * n + ((k + 1) % n)
      idx.push(a, c, b, b, c, d)
    }
  }
  if (caps) {
    const cen = (r) => { let x = 0, y = 0, z = 0; for (let k = 0; k < n; k++) { x += pos[(r * n + k) * 3]; y += pos[(r * n + k) * 3 + 1]; z += pos[(r * n + k) * 3 + 2] } pos.push(x / n, y / n, z / n); return pos.length / 3 - 1 }
    const c0 = cen(0), c1 = cen(P.length - 1)
    const e = (P.length - 1) * n
    for (let k = 0; k < n; k++) { idx.push(c0, k, (k + 1) % n); idx.push(c1, e + ((k + 1) % n), e + k) }
  }
  // orientation by signed volume
  let vol = 0
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3
    vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])
  }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  return paintMk(toCreasedNormals(g, crease), hex, mk)
}

const UPY = V3(0, 1, 0)
/** A rounded slab with the extents of a box: a two-section sweep along z (cs 1 = chamfered corners, 2 = round). */
export function slab([x0, x1, y0, y1, z0, z1], r, hex, mk, cs = 1) {
  const o = rrect(Math.abs(x1 - x0), Math.abs(y1 - y0), r, cs, (x0 + x1) / 2, (y0 + y1) / 2)
  return sweep([V3(0, 0, z0), V3(0, 0, z1)], () => o, UPY, hex, mk, { dir: V3(0, 0, -1) })
}
/** Slab along y (a vertical rounded block), section in the x-z plane. */
export function slabY([x0, x1, y0, y1, z0, z1], r, hex, mk, cs = 1) {
  const o = rrect(Math.abs(x1 - x0), Math.abs(z1 - z0), r, cs, (x0 + x1) / 2, (z0 + z1) / 2)
  return sweep([V3(0, y0, 0), V3(0, y1, 0)], () => o, V3(0, 0, 1), hex, mk, { dir: V3(0, 1, 0) })
}
/** Sweep along z through sections [{ z, w, y0, y1, r?, cx? }, ...] (rounded rectangles), x = width, y = height. */
export function zloft(secs, hex, mk, cs = 1, crease = 0.9) {
  return sweep(secs.map((s) => V3(0, 0, s.z)), (i) => { const s = secs[i]; return rrect(s.w, s.y1 - s.y0, s.r ?? 0.006, cs, s.cx ?? 0, (s.y0 + s.y1) / 2) }, UPY, hex, mk, { dir: V3(0, 0, -1), crease })
}

/** A plate across x with outline [z-forward u, y v] and holes, thickness t, centred on x = xc. Flat, no bevel. */
export function plateH(pts, t, xc, hex, mk, holes = []) {
  const shape = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)))
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([u, v]) => new THREE.Vector2(u, v))))
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 3 })
  g.translate(0, 0, -t / 2)
  g.rotateY(Math.PI / 2)
  g.translate(xc, 0, 0)
  return paintMk(toCreasedNormals(g, 0.7), hex, mk)
}
/** A rounded slot outline (stadium), centre (cu, cv), length l along u, height h, 8 points. */
export const slot = (cu, cv, l, h) => { const hl = l / 2, hh = h / 2, c = hh * 0.55; return [[cu - hl + c, cv - hh], [cu + hl - c, cv - hh], [cu + hl, cv - c], [cu + hl, cv + c], [cu + hl - c, cv + hh], [cu - hl + c, cv + hh], [cu - hl, cv + c], [cu - hl, cv - c]] }

/**
 * A tube from a to b with radius `r(t)` and a fold displacement `fold(t, angle)` in metres (rings of bunched cloth, creases), `seg` points round,
 * `n` rings along. Closed at both ends.
 */
export function foldTube(a, b, r, fold, seg, n, hex, mk, { ex = 1, ez = 1, crease = 1.0 } = {}) {
  const pts = Array.from({ length: n + 1 }, (_, i) => a.clone().lerp(b, i / n))
  const dir = b.clone().sub(a).normalize()
  const up = Math.abs(dir.y) < 0.9 ? UPY : V3(1, 0, 0)
  return sweep(pts, (i) => { const t = i / n; return Array.from({ length: seg }, (_, k) => { const th = (k / seg) * Math.PI * 2; const rr = r(t) + (fold ? fold(t, th) : 0); return [rr * Math.cos(th) * ex, rr * Math.sin(th) * ez] }) }, up, hex, mk, { dir, crease })
}
