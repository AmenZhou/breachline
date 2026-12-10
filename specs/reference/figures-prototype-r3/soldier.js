// THROWAWAY prototype, round 2: ONE near soldier from sweeps (lofts) with real silhouettes (torso with shoulders, sleeves with elbows, wrinkles and
// cuffs, trousers with folds, lofted boots, a displaced face with a skin eye slit, a nose, wrap glasses, an ACH-style helmet) at a tighter triangle
// budget. Keeps the game's eight meshes and ONE material per figure; replaces seven geometries and the rifle after `createActorViews` has posed them.
import { THREE, MK, LEATHER, parts, finish, cylY, cap, paintMk, kbox, limbL, tube, ell, V3, loadDetail, protoMaterial, triangles, rrect, sring, circ, sweep, slab, slabY, zloft, foldTube } from './kit.js'
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TEAM_TOKENS, NEUTRAL_TOKENS, GUN_MOUNT } from '../../../src/render/actors.ts'
import { glove } from './hand.js'
import { buildThird } from './gun.js'
import { gunClassOf } from '../../../src/render/guns.ts'

const N = NEUTRAL_TOKENS
const W = 0xffffff
const { camo: CAMO, fabric: FB, web: WEB, poly: P, metal: M, lens: LN } = MK
const HIP = 0.9
const SHX = 0.165
const SHY = 1.47
const DROP = -0.0115
const DARK = 0x2f322f
const COY = N.coyote
const STITCH = 0x5e5340
const SKIN = 0x8a6a50

// ---- small builders ----------------------------------------------------------------------------------------------------------

function plate(pts, depth, bevel, zMin, bend, hex, mk) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: 1, curveSegments: 3 })
  g.translate(0, 0, zMin + bevel)
  if (bend) { const p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + bend * p.getX(i) * p.getX(i)) }
  return paintMk(toCreasedNormals(g, 0.6), hex, mk)
}
function ring(pts, inset, width, depth, zMin, bend, hex, mk) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length
  const ins = (d) => pts.map(([x, y]) => { const dx = cx - x, dy = cy - y, l = Math.hypot(dx, dy); return [x + (dx / l) * d, y + (dy / l) * d] })
  const shape = new THREE.Shape(ins(inset).map(([x, y]) => new THREE.Vector2(x, y)))
  shape.holes.push(new THREE.Path(ins(inset + width).map(([x, y]) => new THREE.Vector2(x, y))))
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
  g.translate(0, 0, zMin)
  if (bend) { const p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + bend * p.getX(i) * p.getX(i)) }
  return paintMk(g, hex, mk)
}
function strap(points, w, t, hex, mk, side = V3(1, 0, 0), n = 10) {
  const curve = new THREE.CatmullRomCurve3(points)
  const pts = curve.getPoints(n)
  const pos = []
  const idx = []
  pts.forEach((p, i) => {
    const tan = curve.getTangent(i / n)
    const s = side.clone().sub(tan.clone().multiplyScalar(side.dot(tan))).normalize()
    const u = new THREE.Vector3().crossVectors(s, tan).normalize()
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(p.x + s.x * a * w / 2 + u.x * b * t / 2, p.y + s.y * a * w / 2 + u.y * b * t / 2, p.z + s.z * a * w / 2 + u.z * b * t / 2)
    if (i) for (let k = 0; k < 4; k++) { const a = (i - 1) * 4 + k, b = (i - 1) * 4 + ((k + 1) % 4), c = i * 4 + k, d = i * 4 + ((k + 1) % 4); idx.push(a, c, b, b, c, d) }
  })
  idx.push(0, 1, 2, 0, 2, 3)
  const e = n * 4
  idx.push(e, e + 2, e + 1, e, e + 3, e + 2)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return paintMk(g.toNonIndexed(), hex, mk)
}
function foldLathe(pts, seg, samples, fold, sx, sz, hex, mk, cx = 0, cz = 0) {
  const prof = new THREE.SplineCurve(pts.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(samples)
  let g = new THREE.LatheGeometry(prof, seg)
  g.deleteAttribute('uv'); g.deleteAttribute('normal')
  g = mergeVertices(g, 1e-5)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const r = Math.hypot(x, z)
    if (r < 1e-4) continue
    const k = (r + fold(x, y, z, Math.atan2(z, x))) / r
    p.setXYZ(i, x * k, y, z * k)
  }
  g.scale(sx, 1, sz)
  g.translate(cx, 0, cz)
  g.computeVertexNormals()
  return paintMk(g, hex, mk)
}
const gauss = (v, c, s) => Math.exp(-(((v - c) / s) ** 2))
const bump = (d, c, s, a) => a * Math.exp(-((d.x - c[0]) ** 2 + (d.y - c[1]) ** 2 + (d.z - c[2]) ** 2) / (2 * s * s))
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** Piecewise-linear profile through [t, value] pairs. */
const prof = (pts) => (t) => { for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const [t0, v0] = pts[i - 1], [t1, v1] = pts[i]; return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0) } return pts[pts.length - 1][1] }

// ---- proxies for the AO (figure coordinates, standing pose) ------------------------------------------------------------------------

function armSkeleton(sx) {
  const UPPER = 0.3, FORE = 0.27
  const m = new THREE.Matrix4().compose(V3(...GUN_MOUNT.rifle.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(GUN_MOUNT.rifle.pitch, GUN_MOUNT.rifle.yaw, 0, 'YXZ')), V3(1, 1, 1))
  const shoulder = V3(sx * SHX, SHY - HIP, 0)
  const hand = (sx > 0 ? V3(0, -0.095, -0.225) : V3(0, -0.05, -0.41)).applyMatrix4(m).sub(shoulder)
  const pole = sx > 0 ? V3(0.1, -1, 0.35) : V3(sx * 0.7, -1, 0.35)
  const wristT = hand.clone().sub(hand.clone().normalize().multiplyScalar(0.06))
  const s = V3(-sx * 0.012, 0, 0)
  const d = Math.min(wristT.length(), UPPER + FORE - 0.002)
  const dir = wristT.clone().normalize()
  const cosA = (UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d)
  const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize()
  const e = dir.clone().multiplyScalar(UPPER * cosA).add(perp.multiplyScalar(UPPER * Math.sqrt(Math.max(0, 1 - cosA * cosA))))
  const w = e.clone().add(wristT.clone().sub(e).normalize().multiplyScalar(FORE))
  return { s, e, w, dirHand: hand.clone().sub(w).normalize(), hand }
}
const SK = { '-1': armSkeleton(-1), 1: armSkeleton(1) }
const off = (sx) => V3(sx * SHX, SHY, 0)
const PROXIES = (() => {
  const a = []
  a.push(cap([0, 0.98, 0], [0, 1.4, 0], 0.125, 0), cap([0, 0.9, 0], [0, 0.99, 0], 0.13, 0), cap([-0.15, 1.43, 0], [-0.17, 1.4, 0], 0.07, 0), cap([0.15, 1.43, 0], [0.17, 1.4, 0], 0.07, 0))
  a.push(cap([0, 1.64, 0], [0, 1.68, 0], 0.095, 4), cap([0, 1.5, 0], [0, 1.58, 0], 0.06, 4), cap([0, 1.72, 0], [0, 1.75, 0], 0.125, 3))
  a.push(cap([-0.09, 1.2, -0.14], [0.09, 1.2, -0.14], 0.075, 1), cap([-0.09, 1.34, -0.14], [0.09, 1.34, -0.14], 0.07, 1), cap([-0.09, 1.28, 0.14], [0.09, 1.28, 0.14], 0.09, 2))
  for (const sx of [-1, 1]) {
    const k = SK[sx], o = off(sx)
    const own = sx < 0 ? 20 : 21
    a.push({ a: k.s.clone().add(o), b: k.e.clone().add(o), r: 0.055, owner: own }, { a: k.e.clone().add(o), b: k.w.clone().add(o), r: 0.047, owner: own }, { a: k.w.clone().add(o), b: k.hand.clone().add(o), r: 0.05, owner: own })
    a.push(cap([sx * 0.09, 0.9, 0], [sx * 0.09, 0.46, 0], 0.085, sx < 0 ? 30 : 31), cap([sx * 0.09, 0.46, 0], [sx * 0.09, 0.07, 0], 0.062, sx < 0 ? 32 : 33), cap([sx * 0.09, 0.05, 0.0], [sx * 0.09, 0.05, -0.11], 0.05, sx < 0 ? 32 : 33))
  }
  return a
})()

// ---- body ----------------------------------------------------------------------------------------------------------------------

const FRONT = [[-0.13, 1.03], [0.13, 1.03], [0.137, 1.06], [0.137, 1.3], [0.12, 1.38], [0.085, 1.42], [-0.085, 1.42], [-0.12, 1.38], [-0.137, 1.3], [-0.137, 1.06]]
const BACK = [[-0.13, 1.03], [0.13, 1.03], [0.137, 1.06], [0.137, 1.32], [0.12, 1.4], [0.085, 1.44], [-0.085, 1.44], [-0.12, 1.4], [-0.137, 1.32], [-0.137, 1.06]]

function pouch(l, x, y0, y1, w, hex) {
  const hw = w / 2
  l.add(1, slab([x - hw * 1.02, x + hw * 1.02, y0, y1, -0.232, -0.196], 0.008, 0x6c5d46, WEB, 1)) // bellows body
  l.add(1, slab([x - hw * 1.08, x + hw * 1.08, y1 - 0.05, y1 + 0.003, -0.2385, -0.228], 0.004, hex, FB, 1)) // flap
  l.add(1, kbox([x - 0.009, x + 0.009, y1 - 0.062, y1 - 0.046, -0.2405, -0.2375], DARK, P), kbox([x - 0.0045, x + 0.0045, y1 - 0.058, y1 - 0.05, -0.2425, -0.2395], N.gun, M)) // buckle
}

function bodyGeometry(team) {
  const l = parts()
  const ID = TEAM_TOKENS[team]
  // torso: lofted shirt with shoulders sloping to the neck, chest and waist
  l.tag = 'torso'
  const TS = [[0.84, 0.15, 0.098, 0], [0.92, 0.153, 0.102, 0], [1.0, 0.147, 0.1, 0], [1.08, 0.146, 0.1, 0], [1.16, 0.156, 0.108, -0.004], [1.26, 0.17, 0.114, -0.006], [1.36, 0.178, 0.112, -0.004], [1.42, 0.162, 0.098, 0], [1.46, 0.12, 0.08, 0], [1.49, 0.075, 0.06, 0], [1.505, 0.05, 0.05, 0]]
  l.add(0, sweep(TS.map((s) => V3(0, s[0], 0)), (i) => sring(TS[i][1], TS[i][2], 2.6, 20, 0, TS[i][3]), V3(0, 0, 1), W, CAMO, { dir: V3(0, 1, 0) }))
  l.tag = 'neck'
  for (const sx of [-1, 1]) l.add(0, ell(sx * 0.158, 1.435, 0, 0.062, 0.056, 0.058, W, CAMO, 10, 7)) // deltoids
  // short neck (the cloth shows 2 to 3 cm between collar and chin) in a stand-up camo collar with a rolled top edge, instead of the long dark column of round 2
  l.add(0, foldLathe([[0.07, 1.5], [0.064, 1.535], [0.061, 1.575]], 18, 3, () => 0, 1, 1.05, N.balaclava, FB))
  l.add(0, foldLathe([[0.095, 1.452], [0.092, 1.485], [0.087, 1.515], [0.081, 1.534]], 22, 5, (x, y, z, a) => 0.0025 * Math.sin(a * 6 + y * 50) * gauss(y, 1.5, 0.03), 1, 1.07, W, CAMO), foldLathe([[0.0795, 1.526], [0.0855, 1.534], [0.0835, 1.544], [0.078, 1.542]], 22, 3, () => 0, 1, 1.07, W, CAMO))

  // head: skull with jaw taper, brow, sockets, cheekbones, chin, ears; skin shows in the eye slit under the glasses
  l.tag = 'head'
  {
    const g = new THREE.SphereGeometry(1, 26, 18)
    g.deleteAttribute('uv')
    const p = g.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const d = V3(p.getX(i), p.getY(i), p.getZ(i))
      // round 1's gentle shape, a covered face: brow, sockets, cheeks, jaw and chin under the cloth, and one soft ridge for the nose (no wedge, no lips, no skin)
      let a = 0
      a += bump(d, [0, 0.28, -0.95], 0.34, 0.0075) + bump(d, [0.42, 0.12, -0.9], 0.28, -0.005) + bump(d, [-0.42, 0.12, -0.9], 0.28, -0.005)
      a += bump(d, [0.55, -0.28, -0.8], 0.28, 0.006) + bump(d, [-0.55, -0.28, -0.8], 0.28, 0.006) + bump(d, [0.62, -0.72, -0.35], 0.3, 0.004) + bump(d, [-0.62, -0.72, -0.35], 0.3, 0.004)
      a += bump(d, [0, -0.85, -0.55], 0.26, 0.007) + bump(d, [0, 0.55, -0.82], 0.42, 0.003) + bump(d, [0, -0.2, -0.97], 0.2, 0.013)
      const k = 1 + a / 0.1
      p.setXYZ(i, d.x * k, d.y, d.z * k)
    }
    g.scale(0.086, 0.108, 0.1).translate(0, 1.66, 0.006)
    g.computeVertexNormals()
    l.add(4, paintMk(g, N.balaclava, FB))
    // wrap glasses: lens strip (the lens token, the sky glint comes from the lens kind), rims, nose pad, frame arms to the ears
    const lensStrip = (r, h, y, hex, mk) => paintMk(new THREE.CylinderGeometry(r, r - 0.002, h, 24, 1, true, Math.PI * 0.62, Math.PI * 0.76).scale(1, 1, 1.07).translate(0, y, 0.004), hex, mk)
    l.tag = 'glasses'
    l.add(4, lensStrip(0.097, 0.042, 1.676, N.lens, LN), lensStrip(0.0985, 0.006, 1.6975, 0x242724, P), lensStrip(0.0985, 0.006, 1.6545, 0x242724, P))
    l.add(4, kbox([-0.008, 0.008, 1.662, 1.678, -0.106, -0.098], 0x242724, P))
    for (const s of [-1, 1]) l.add(4, tube([V3(s * 0.0975, 1.676, -0.045), V3(s * 0.1, 1.672, 0.01), V3(s * 0.098, 1.664, 0.06)], 0.0028, DARK, P, 6, 4))
  }
  // helmet: shell with a lip, elastic band with foliage loops, side rails, NVG shroud, headset, chin strap
  l.tag = 'helmet'
  {
    const shell = foldLathe([[0.12, 1.675 + DROP], [0.13, 1.67 + DROP], [0.134, 1.676 + DROP], [0.131, 1.69 + DROP], [0.126, 1.715 + DROP], [0.115, 1.745 + DROP], [0.09, 1.775 + DROP], [0.05, 1.792 + DROP], [0.001, 1.808 + DROP]], 26, 14,
      (x, y, z, a) => 0.0018 * Math.sin(a * 5 + y * 40), 1, 1.08, W, CAMO, 0, 0.008)
    const sp = shell.getAttribute('position')
    for (let i = 0; i < sp.count; i++) sp.setY(i, sp.getY(i) + 0.034 * smooth(0.0, -0.09, sp.getZ(i) - 0.008) * smooth(1.715, 1.66, sp.getY(i))) // brim lifted at the front, eyes show
    shell.computeVertexNormals()
    l.add(3, shell)
  }
  l.add(3, foldLathe([[0.1258, 1.727 + DROP], [0.1275, 1.735 + DROP], [0.1255, 1.743 + DROP]], 28, 3, () => 0, 1, 1.08, N.ranger, WEB, 0, 0.008))
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 + 0.3; l.add(3, kbox([-0.006, 0.006, 1.738 + DROP, 1.77 + DROP, -0.003, 0.003], N.ranger, FB).rotateY(Math.PI / 2 - a).translate(Math.cos(a) * 0.1268, 0, Math.sin(a) * 0.1268 * 1.08 + 0.008)) }
  l.add(3, slab([-0.027, 0.027, 1.742 + DROP, 1.776 + DROP, -0.148, -0.1], 0.01, DARK, P, 2), slab([-0.02, 0.02, 1.752 + DROP, 1.766 + DROP, -0.1505, -0.146], 0.004, N.gun, M, 1)) // NVG mount
  for (const s of [-1, 1]) {
    l.add(3, slab([s * 0.112 - 0.006, s * 0.112 + 0.006, 1.705 + DROP, 1.735 + DROP, -0.06, 0.07], 0.004, DARK, P, 1)) // side rail
    l.add(5, paintMk(new THREE.CylinderGeometry(0.043, 0.045, 0.035, 14).rotateZ(Math.PI / 2).translate(s * 0.1, 1.648, 0.012), N.black, P)) // ear cup
  }
  l.add(5, tube([V3(-0.09, 1.62, 0.02), V3(-0.06, 1.565, -0.035), V3(0, 1.548, -0.058), V3(0.06, 1.565, -0.035), V3(0.09, 1.62, 0.02)], 0.0065, DARK, WEB, 10, 4), slab([-0.012, 0.012, 1.538, 1.558, -0.066, -0.054], 0.003, DARK, P, 1)) // chin strap, buckle
  l.add(5, limbL(V3(-0.178, 1.27, 0.02), V3(-0.185, 1.66, 0.075), [[0, 0.006], [1, 0.004]], DARK, P, 6)) // antenna

  // plate carrier: curved plate bags with a stitched border, MOLLE rows, pouches with flaps and buckles, cummerbund, shoulder straps
  l.tag = 'carrier'
  l.add(1, plate(FRONT, 0.05, 0.007, -0.172, 2.2, COY, WEB), ring(FRONT, 0.006, 0.0035, 0.0025, -0.1745, 2.2, STITCH, WEB))
  l.add(2, plate(BACK, 0.05, 0.007, 0.1, -2.0, COY, WEB), ring(BACK, 0.006, 0.0035, 0.0025, 0.164, -2.0, STITCH, WEB))
  for (const y of [1.341, 1.379]) for (const x of [-0.075, 0, 0.075]) l.add(1, kbox([x - 0.032, x + 0.032, y, y + 0.012, -0.1765 + 2.2 * x * x, -0.17 + 2.2 * x * x], COY, WEB))
  for (const y of [1.14, 1.22, 1.3, 1.38]) for (const x of [-0.075, 0, 0.075]) l.add(2, kbox([x - 0.032, x + 0.032, y, y + 0.012, 0.162 - 2.0 * x * x, 0.168 - 2.0 * x * x], COY, WEB))
  l.tag = 'pouches'
  for (const x of [-0.088, 0, 0.088]) pouch(l, x, 1.09, 1.24, 0.08, COY)
  for (const s of [-1, 1]) l.add(1, slab([s * 0.152, s * 0.2, 1.08, 1.25, -0.035, 0.055], 0.016, COY, WEB, 1), slab([s * 0.152, s * 0.2, 1.215, 1.262, -0.039, 0.059], 0.008, COY, FB, 1))
  l.tag = 'cummerbund'
  l.add(1, foldLathe([[0.166, 1.02], [0.17, 1.12], [0.164, 1.2]], 28, 3, (x, y, z, a) => 0.002 * Math.sin(y * 120 + a), 1, 0.72, COY, WEB, 0, 0))
  l.tag = 'straps'
  for (const s of [-1, 1]) {
    l.add(1, strap([V3(s * 0.1, 1.395, -0.125), V3(s * 0.1, 1.46, -0.075), V3(s * 0.1, 1.485, 0.0), V3(s * 0.1, 1.47, 0.07), V3(s * 0.1, 1.415, 0.125)], 0.056, 0.016, COY, WEB, V3(1, 0, 0), 8))
    l.add(1, slab([s * 0.1 - 0.02, s * 0.1 + 0.02, 1.4, 1.43, -0.141, -0.125], 0.004, N.gun, M, 1))
    l.add(1, slab([s * 0.072, s * 0.13, 1.488, 1.506, -0.11, 0.11], 0.008, COY, FB, 2)) // padded shoulder
  }
  l.add(5, slab([-0.2, -0.15, 0.93, 1.03, -0.06, 0.04], 0.012, COY, WEB, 2), slab([-0.202, -0.148, 0.99, 1.036, -0.064, 0.044], 0.006, COY, FB, 1)) // dump pouch on the left hip
  l.add(2, strap([V3(-0.045, 1.44, 0.16), V3(-0.02, 1.47, 0.172), V3(0.02, 1.47, 0.172), V3(0.045, 1.44, 0.16)], 0.014, 0.01, COY, WEB, V3(0, 1, 0), 6))
  l.add(1, slab([-0.11, 0.11, 1.26, 1.4, -0.19, -0.16], 0.012, ID, FB, 1)) // team marks as in the game (kept: BL-98)
  l.add(2, slab([-0.11, 0.11, 1.25, 1.39, 0.2, 0.2325], 0.004, ID, FB, 1))
  // belt with keepers, buckle, butt pack, hydration pack with flap, zip and drinking tube
  l.tag = 'belt+packs'
  l.add(5, foldLathe([[0.16, 0.95], [0.158, 1.0]], 28, 2, () => 0, 1, 0.7, N.black, WEB))
  for (let i = 0; i < 6; i++) { const a = [0.35, 0.9, 1.4, 1.75, 2.25, 2.8][i] + Math.PI * 0.5; l.add(5, kbox([-0.012, 0.012, 0.955, 0.995, -0.003, 0.003], DARK, WEB).rotateY(Math.PI / 2 - a).translate(Math.cos(a) * 0.1615, 0, Math.sin(a) * 0.1615 * 0.7)) }
  l.add(5, slab([-0.03, 0.03, 0.955, 0.995, -0.118, -0.108], 0.006, N.gun, M, 1))
  l.add(2, slab([-0.09, 0.09, 0.9, 1.04, 0.1, 0.15], 0.025, COY, WEB, 2), slab([-0.09, 0.09, 1.0, 1.045, 0.098, 0.152], 0.012, COY, FB, 1))
  l.add(2, slab([-0.11, 0.11, 1.12, 1.42, 0.152, 0.225], 0.035, COY, WEB, 2), slab([-0.1, 0.1, 1.355, 1.428, 0.148, 0.23], 0.016, COY, FB, 1), kbox([-0.0012, 0.0012, 1.13, 1.36, 0.2245, 0.2262], DARK, WEB))
  l.add(2, tube([V3(0.075, 1.41, 0.2), V3(0.07, 1.52, 0.17), V3(0.065, 1.54, 0.08), V3(0.055, 1.5, -0.06), V3(0.045, 1.38, -0.17)], 0.0065, DARK, P, 14, 4))
  return finish(l, PROXIES)
}

// ---- arms, thighs, shins -----------------------------------------------------------------------------------------------------

function armGeometry(team, sx) {
  const k = SK[sx]
  const l = parts()
  const own = sx < 0 ? 20 : 21
  const { s, e, w } = k
  const sleeveR = (pts) => prof(pts)
  l.tag = 'upper arm'
  l.add(own, foldTube(s, e, sleeveR([[0, 0.054], [0.12, 0.059], [0.3, 0.056], [0.6, 0.05], [1, 0.045]]), (t, a) => 0.0042 * Math.sin(3 * a + 7 * t + sx) * (0.3 + t) + 0.0035 * gauss(t, 0.1, 0.02) + 0.008 * gauss(t, 0.97, 0.07) * (0.6 + 0.4 * Math.cos(a)), 16, 10, W, CAMO))
  l.add(own, foldTube(s.clone().lerp(e, 0.265), s.clone().lerp(e, 0.53), () => 0.0635, null, 16, 1, TEAM_TOKENS[team], FB)) // armband (kept)
  l.tag = 'elbow'
  l.add(own, ell(e.x, e.y, e.z, 0.047, 0.043, 0.047, N.ranger, P, 10, 7))
  l.tag = 'forearm'
  l.add(own, foldTube(e, w, sleeveR([[0, 0.047], [0.15, 0.05], [0.5, 0.045], [0.85, 0.039], [1, 0.037]]), (t, a) => 0.0045 * Math.sin(3 * a - 8 * t + sx) * (0.3 + t) + 0.007 * gauss(t, 0.04, 0.06) + 0.004 * gauss(t, 0.5, 0.06), 16, 10, W, CAMO))
  l.add(own, foldTube(w.clone().addScaledVector(k.dirHand, -0.035), w.clone().addScaledVector(k.dirHand, 0.005), () => 0.0415, null, 14, 1, W, CAMO)) // rolled cuff
  l.tag = 'glove'
  const C = V3(-sx, 0, 0)
  const Y = k.dirHand.clone()
  C.sub(Y.clone().multiplyScalar(C.dot(Y))).normalize()
  const Z = new THREE.Vector3().crossVectors(C, Y)
  const ts = Z.y >= 0 ? 1 : -1
  const m = new THREE.Matrix4().makeBasis(C, Y, Z)
  m.setPosition(w.x, w.y, w.z)
  l.add(own, ...glove(ts, N.gloves, false).map((g) => g.applyMatrix4(m)))
  return finish(l, PROXIES, off(sx))
}

function thighGeometry(sx) {
  const l = parts()
  const own = sx < 0 ? 30 : 31
  l.tag = 'thigh'
  l.add(own, foldTube(V3(0, 0, 0), V3(0, -0.455, 0), prof([[0, 0.0935], [0.07, 0.097], [0.3, 0.09], [0.65, 0.078], [0.9, 0.069], [1, 0.066]]),
    (t, a) => 0.0035 * Math.sin(a * 2 + t * 30) * gauss(t, 0.1, 0.15) + 0.003 * Math.sin(a * 3 - t * 40) * gauss(t, 0.88, 0.07) + 0.0025 * Math.sin(a * 2 + t * 11), 16, 10, W, CAMO, { ez: 0.95 }))
  l.tag = 'pocket'
  // trimmed in the spec review of 2026-12-09 (round 2) so that nothing is more than 0.035 m proud of the thigh surface (BL-98): pocket 0.126 -> 0.114, flap 0.13 -> 0.119, button 0.13-0.134 -> 0.119-0.1225
  l.add(own, slab([sx * 0.08, sx * 0.114, -0.305, -0.16, -0.057, 0.057], 0.012, W, CAMO, 2)) // cargo pocket
  l.add(own, slab([sx * 0.08, sx * 0.119, -0.205, -0.152, -0.06, 0.06], 0.006, W, CAMO, 1)) // flap
  l.add(own, kbox([sx * 0.119, sx * 0.1225, -0.19, -0.178, -0.004, 0.004], DARK, P))
  if (sx > 0) { // drop-leg pistol holster on the right thigh: body, grip, leg strap and tie-down
    l.tag = 'holster'
    // trimmed as the pocket above: holster body 0.13 -> 0.124; the grip, which stood 0.03 above the hip pivot (the thigh mesh ends at the pivot), now y -0.032 to -0.002 and reaches x 0.127
    l.add(own, slab([0.1, 0.124, -0.15, -0.012, -0.045, 0.05], 0.01, N.black, P, 2), slab([0.108, 0.127, -0.032, -0.002, -0.012, 0.03], 0.006, 0x3a3d3a, P, 1))
    l.add(own, foldTube(V3(0, -0.13, 0), V3(0, -0.112, 0), () => 0.1, null, 16, 1, DARK, WEB, { ez: 0.95 }))
  }
  return finish(l, PROXIES, V3(sx * 0.09, HIP, 0))
}

function shinGeometry(sx) {
  const l = parts()
  const own = sx < 0 ? 32 : 33
  const BOOT = N.boots
  l.tag = 'trouser'
  l.add(own, foldTube(V3(0, 0.0, 0), V3(0, -0.3, 0), prof([[0, 0.07], [0.2, 0.069], [0.5, 0.062], [0.7, 0.059], [0.82, 0.066], [0.92, 0.066], [1, 0.062]]),
    (t, a) => 0.0025 * Math.sin(a * 3 + t * 40) * gauss(t, 0.8, 0.12) + 0.002 * Math.sin(a * 2 + t * 25), 16, 10, W, CAMO))
  l.tag = 'knee pad'
  l.add(own, slab([-0.048, 0.048, -0.095, 0.0, -0.092, -0.05], 0.018, N.ranger, P, 2), slab([-0.037, 0.037, -0.085, -0.01, -0.098, -0.09], 0.01, DARK, P, 1))
  for (const y of [-0.07, -0.02]) l.add(own, foldTube(V3(0, y - 0.006, 0), V3(0, y + 0.006, 0), () => 0.0715, null, 12, 1, DARK, WEB))
  l.tag = 'boot'
  // foot: lofted along z (toe at -z), ankle shaft as a cylinder, toe cap, laces, sole with a heel block and tread lugs
  l.add(own, zloft([
    { z: 0.058, w: 0.074, y0: -0.455, y1: -0.372, r: 0.02 }, { z: 0.03, w: 0.086, y0: -0.455, y1: -0.372, r: 0.024 }, { z: -0.03, w: 0.094, y0: -0.455, y1: -0.376, r: 0.026 },
    { z: -0.08, w: 0.096, y0: -0.455, y1: -0.392, r: 0.026 }, { z: -0.13, w: 0.092, y0: -0.455, y1: -0.408, r: 0.026 }, { z: -0.175, w: 0.078, y0: -0.453, y1: -0.42, r: 0.02 }, { z: -0.197, w: 0.052, y0: -0.449, y1: -0.432, r: 0.012 },
  ], BOOT, LEATHER, 2))
  l.add(own, foldTube(V3(0, -0.285, 0.006), V3(0, -0.4, 0.006), prof([[0, 0.056], [1, 0.058]]), (t, a) => 0.001 * Math.sin(a * 2 + t * 20), 14, 3, BOOT, LEATHER, { ez: 1.06 }), foldTube(V3(0, -0.292, 0.006), V3(0, -0.282, 0.006), () => 0.0595, null, 14, 1, DARK, LEATHER)) // shaft, collar
  l.add(own, slab([-0.047, 0.047, -0.43, -0.4, -0.198, -0.125], 0.015, 0x5b4a37, LEATHER, 2)) // toe cap
  for (const y of [-0.3, -0.322, -0.344]) l.add(own, kbox([-0.02, 0.02, y, y + 0.008, -0.0585, -0.0545], 0xb7ad94, FB)) // laces on the shaft front
  l.add(own, kbox([-0.026, 0.026, -0.379, -0.373, -0.075, -0.045], 0xb7ad94, FB))
  l.add(own, zloft([{ z: 0.062, w: 0.078, y0: -0.465, y1: -0.44 }, { z: 0.0, w: 0.098, y0: -0.465, y1: -0.44 }, { z: -0.15, w: 0.097, y0: -0.465, y1: -0.44 }, { z: -0.2, w: 0.06, y0: -0.465, y1: -0.44 }].map((s) => ({ ...s, r: 0.012 })), N.sole, P, 1))
  for (let i = 0; i < 6; i++) { const z = 0.05 - i * 0.04; l.add(own, kbox([-0.05, 0.05, -0.473, -0.464, z, z - 0.016], N.sole, P)) }
  return finish(l, PROXIES, V3(sx * 0.09, HIP - 0.44, 0))
}

// ---- applying it to a figure group -----------------------------------------------------------------------------------------------

const cache = new Map()
const make = (key, fn) => cache.get(key) ?? (cache.set(key, fn()), cache.get(key))

/** Replaces seven of the eight meshes and the rifle of every near figure in `group`; each figure gets the detail material. `bots` carry team and weapon by actor id. */
export async function apply(group, env, renderer, bots) {
  const d = await loadDetail(renderer)
  const botOf = (id) => bots.find((b) => b.id === id)
  let info = null
  const ensureBao = (g) => { if (!g.getAttribute('bao')) g.setAttribute('bao', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(1), 1)) }
  group.children.forEach((root) => {
    const b = botOf(root.userData.actorId)
    const team = b?.team ?? 'B'
    const cls = gunClassOf(b?.weapon ?? 'kestrel')
    if (root.getObjectByName('body')?.userData.lod === 'far') {
      // far (BL-103): the game's far body, arms, thighs and shins stay (same outline), the gun is the new far gun, detail normals are switched off (uDetail 0)
      const fmat = make(`matFar${team}`, () => protoMaterial(team, env, d, 0))
      root.traverse((o) => {
        if (!o.isMesh) return
        o.material = fmat
        if (o.name === 'gun') o.geometry = buildThird(cls, 'far')
        else ensureBao(o.geometry)
        o.userData.protoTris = triangles(o.geometry)
      })
      const t = {}
      root.traverse((o) => { if (o.isMesh) t[o.name] = o.userData.protoTris })
      info = { far: true, triangles: t, total: Object.values(t).reduce((a, c2) => a + c2, 0), parts: {} }
      return
    }
    const mat = make(`mat${team}`, () => protoMaterial(team, env, d, window.__detail ?? 1))
    root.traverse((o) => {
      if (!o.isMesh) return
      o.material = mat
      const g = {
        body: () => make(`body${team}`, () => bodyGeometry(team)),
        armL: () => make(`armL${team}`, () => armGeometry(team, -1)),
        armR: () => make(`armR${team}`, () => armGeometry(team, 1)),
        thighL: () => make('thighL', () => thighGeometry(-1)),
        thighR: () => make('thighR', () => thighGeometry(1)),
        shinL: () => make('shinL', () => shinGeometry(-1)),
        shinR: () => make('shinR', () => shinGeometry(1)),
      }[o.name]
      if (g) o.geometry = g()
      else if (o.name === 'gun') o.geometry = buildThird(cls, 'near')
      o.userData.protoTris = triangles(o.geometry)
    })
    if (!info) {
      const t = {}
      const parts2 = {}
      root.traverse((o) => { if (o.isMesh) { t[o.name] = o.userData.protoTris; if (o.geometry.userData.tagTris) parts2[o.name] = o.geometry.userData.tagTris } })
      info = { triangles: t, total: Object.values(t).reduce((a, c) => a + c, 0), parts: parts2 }
    }
  })
  return info
}
