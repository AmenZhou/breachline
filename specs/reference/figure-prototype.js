// THROWAWAY prototype for the "way A" look research: one soldier and one rifle built in code, rounded (lathe, sphere, rounded
// box, tube, bevelled extrude), smooth normals, ONE MeshStandardMaterial per figure (so the death fade still works) whose shader
// draws camo, fabric weave, webbing rows, rail teeth and wear from object-space noise: no texture file, as look.ts does for the
// world. Same rig and pose numbers as src/render/actors.ts (root/tilt/rig/upper/hip/knee/shoulder), so the sim is untouched.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { bodyAlpha, fallProgress } from 'https://breach.local/src/sim/selectors'
import { actorPose } from 'https://breach.local/src/render/actors'
import { TICK_RATE } from 'https://breach.local/src/sim/tuning'

// ---- material kinds (vertex attribute `mk`) and the shared figure shader ------------------------------------------------------
export const MK = { camo: 0, fabric: 1, web: 2, poly: 3, metal: 4, skin: 5, lens: 6, rail: 7 }

/** Team camo palettes (sRGB): A Meridian, cool grey-green; B Ashfall, arid tan. Team colour stays on the carrier and armbands. */
const CAMO = {
  A: [0x666d62, 0x50584e, 0x7d8276, 0x3e443d],
  B: [0x948464, 0x7a6b50, 0xa89878, 0x5f5240],
}
export const TEAM = { A: 0x5b8db8, B: 0xd9822b }
const C = { coyote: 0x7d6c52, ranger: 0x585c48, black: 0x262826, glove: 0x4b4638, boot: 0x6a5841, sole: 0x2a2724, skin: 0xb48a6e, bala: 0x55574a, gunMetal: 0x313437, fde: 0x7a6a50, lens: 0x0d1418 }

const SHADER_COMMON = /* glsl */ `
varying vec3 vBlO;
varying float vBlK;
float bh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float bn(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bh(i), bh(i + vec3(1,0,0)), f.x), mix(bh(i + vec3(0,1,0)), bh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(bh(i + vec3(0,0,1)), bh(i + vec3(1,0,1)), f.x), mix(bh(i + vec3(0,1,1)), bh(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float bfbm(vec3 p) { return 0.55 * bn(p) + 0.3 * bn(p * 2.03 + 7.1) + 0.15 * bn(p * 4.1 + 3.3); }
`
const FRAG_EXTRA = /* glsl */ `
uniform vec3 camo0; uniform vec3 camo1; uniform vec3 camo2; uniform vec3 camo3;
vec3 blPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float fd) {
  vec3 vSigmaX = normalize(dFdx(surf_pos)); vec3 vSigmaY = normalize(dFdy(surf_pos));
  vec3 R1 = cross(vSigmaY, surf_norm); vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * fd;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
// height field of the surface detail per kind, in metres-ish units; faded out where a pixel covers more than one period
float blHeight(vec3 p, float k) {
  float fw = length(fwidth(p));
  float h = 0.0;
  if (k < 2.5) { // fabric: weave + creases
    float weave = (sin(p.x * 1400.0 + p.y * 1400.0) + sin(p.y * 1400.0 - p.z * 1400.0)) * 0.5;
    h += 0.00012 * weave * (1.0 - smoothstep(0.0008, 0.003, fw));
    h += 0.0035 * bn(p * vec3(9.0, 28.0, 9.0)) * (1.0 - smoothstep(0.01, 0.04, fw));
  }
  if (abs(k - 2.0) < 0.5) { // webbing rows every 38 mm
    float r = fract(p.y / 0.038);
    h -= 0.0016 * (1.0 - smoothstep(0.0, 0.18, r)) * (1.0 - smoothstep(0.006, 0.02, fw));
  }
  if (abs(k - 7.0) < 0.5) { // rail teeth every 10 mm along z
    float r = fract(p.z / 0.01);
    h -= 0.0012 * step(0.5, r) * (1.0 - smoothstep(0.002, 0.008, fw));
  }
  if (abs(k - 3.0) < 0.5 || abs(k - 4.0) < 0.5) h += 0.0004 * bn(p * 120.0) * (1.0 - smoothstep(0.003, 0.01, fw));
  return h;
}
`
const COLOR_EXTRA = /* glsl */ `
float blK = floor(vBlK + 0.5);
if (blK < 0.5) {
  float n1 = bfbm(vBlO * 14.0);
  float n2 = bfbm(vBlO * 22.0 + 13.0);
  vec3 cc = camo0;
  cc = mix(cc, camo1, smoothstep(0.5, 0.53, n1));
  cc = mix(cc, camo2, smoothstep(0.6, 0.63, n2) * (1.0 - step(0.52, n1)));
  cc = mix(cc, camo3, smoothstep(0.66, 0.69, bfbm(vBlO * 30.0 + 5.0)));
  diffuseColor.rgb *= cc;
}
diffuseColor.rgb *= mix(0.86, 1.06, bn(vBlO * 9.0)); // dirt and fade
if (blK > 2.5 && blK < 4.5) diffuseColor.rgb *= 1.0 + 0.35 * smoothstep(0.82, 0.97, bn(vBlO * 70.0)); // scuffed edges
`
const ROUGH = /* glsl */ `
float blK2 = floor(vBlK + 0.5);
roughnessFactor = blK2 < 2.5 ? 0.92 : blK2 < 3.5 ? 0.62 : blK2 < 4.5 ? 0.42 : blK2 < 5.5 ? 0.6 : blK2 < 6.5 ? 0.08 : 0.45;
`
const METAL = /* glsl */ `
metalnessFactor = (abs(blK2 - 4.0) < 0.5 || abs(blK2 - 7.0) < 0.5) ? 0.55 : 0.0;
`

let envTex = null
/** A small sky environment for the figure materials (metal and polymer catch the sky): sky top, horizon and ground of look.ts. */
export function figureEnvironment(renderer) {
  if (envTex) return envTex
  const s = new THREE.Scene()
  const g = new THREE.SphereGeometry(10, 32, 16)
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 d; void main(){ float u = normalize(d).y; vec3 top = vec3(0.18,0.45,0.85); vec3 hor = vec3(0.8,0.9,0.97); vec3 gr = vec3(0.55,0.5,0.4); vec3 c = u > 0.0 ? mix(hor, top, pow(u, 0.6)) : mix(hor, gr, smoothstep(0.0, 0.2, -u)); gl_FragColor = vec4(c, 1.0); }',
  })
  s.add(new THREE.Mesh(g, m))
  const pm = new THREE.PMREMGenerator(renderer)
  envTex = pm.fromScene(s, 0).texture
  pm.dispose()
  return envTex
}

/** The figure (or gun) material: one per figure. `team` picks the camo palette. */
export function figureMaterial(team, env) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMap: env ?? null, envMapIntensity: 0.45 })
  const pal = CAMO[team] ?? CAMO.A
  m.onBeforeCompile = (sh) => {
    pal.forEach((hex, i) => { sh.uniforms[`camo${i}`] = { value: new THREE.Color(hex) } })
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float mk;\n${SHADER_COMMON}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlO = position; vBlK = mk;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${SHADER_COMMON}\n${FRAG_EXTRA}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${COLOR_EXTRA}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${ROUGH}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${METAL}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ float hh = blHeight(vBlO, floor(vBlK + 0.5)); normal = blPerturb(-vViewPosition, normal, vec2(dFdx(hh), dFdy(hh)), faceDirection); }')
  }
  m.customProgramCacheKey = () => 'bl-proto-figure'
  return m
}

// ---- geometry kit ---------------------------------------------------------------------------------------------------------------

/** Non-indexed geometry with position, normal, color (sRGB hex converted) and mk only, so every part merges. */
export function paint(g, hex, mk) {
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
  out.clearGroups()
  return out
}
export function merge(parts) {
  const g = mergeGeometries(parts)
  if (!g) throw new Error('merge failed')
  g.computeBoundingBox()
  g.computeBoundingSphere()
  return g
}
const V = (x, y, z) => new THREE.Vector3(x, y, z)

/** Lathe about y: `prof` [[radius, y], ...] bottom to top, cross-section scaled (sx, sz), centred on (cx, cz). */
function lathe(prof, seg, sx, sz, hex, mk, cx = 0, cz = 0) {
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg)
  g.scale(sx, 1, sz)
  g.translate(cx, 0, cz)
  return paint(g, hex, mk)
}
/** A lathe limb from a to b: `prof` [[t 0..1, radius], ...], ends closed. */
function limbL(a, b, prof, hex, mk, seg = 12, sx = 1, sz = 1) {
  const dir = b.clone().sub(a)
  const L = dir.length()
  const pts = [[0.001, 0], ...prof.map(([t, r]) => [r, t * L]), [0.001, L]]
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg)
  g.scale(sx, 1, sz)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()))
  g.translate(a.x, a.y, a.z)
  return paint(g, hex, mk)
}
function ell(cx, cy, cz, rx, ry, rz, hex, mk, ws = 14, hs = 10) {
  return paint(new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz).translate(cx, cy, cz), hex, mk)
}
function rbox([x0, x1, y0, y1, z0, z1, rx = 0], r, hex, mk, segs = 1) {
  const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0)
  const g = new RoundedBoxGeometry(w, h, d, segs, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4))
  if (rx) g.rotateX(rx)
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  return paint(g, hex, mk)
}
function tube(points, r, hex, mk, seg = 16, rad = 6) {
  return paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), seg, r, rad, false), hex, mk)
}
/** Cylinder along z (gun frame): from z0 to z1, radius r0 at z0 and r1 at z1, centred on (x, y). */
function cylZ(x, y, z0, z1, r0, r1, seg, hex, mk) {
  const g = new THREE.CylinderGeometry(r1, r0, Math.abs(z1 - z0), seg).rotateX(-Math.PI / 2)
  g.translate(x, y, (z0 + z1) / 2)
  return paint(g, hex, mk)
}
/** Side profile (gun frame): `pts` [[forward distance from the butt, y], ...] extruded `width` across x, bevelled. */
function side(pts, width, bevel, hex, mk, fine) {
  const s = new THREE.Shape()
  s.moveTo(pts[0][0], pts[0][1])
  for (const [u, v] of pts.slice(1)) s.lineTo(u, v)
  s.closePath()
  const bt = Math.min(bevel, width * 0.3)
  const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * bt, bevelEnabled: true, bevelThickness: bt, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: fine ? 3 : 1, curveSegments: 4 })
  g.translate(0, 0, -(width - 2 * bt) / 2)
  g.rotateY(Math.PI / 2) // shape x (forward) -> -z, extrusion -> x
  return paint(toCreasedNormals(g, fine ? 0.7 : 0.5), hex, mk)
}

// ---- the rifle (gun frame of guns.ts: rear end z 0, muzzle z -0.70, bore y 0) -----------------------------------------------------------

const rifleCache = new Map()
/** The prototype carbine: an original, generic modern carbine (no real model copied, no markings). */
export function protoRifle(fine) {
  const key = fine ? 'fine' : 'coarse'
  if (rifleCache.has(key)) return rifleCache.get(key)
  const M = C.gunMetal, F = C.fde, K = C.black
  const p = [
    // stock: tall butt with pad, cheek riser, tapering to the buffer tube
    side([[0, -0.085], [0.012, -0.09], [0.075, -0.05], [0.16, -0.022], [0.17, 0.012], [0.12, 0.022], [0.06, 0.03], [0.0, 0.034]], 0.044, 0.008, F, MK.poly, fine),
    rbox([-0.023, 0.023, -0.092, 0.036, -0.012, 0.004], 0.008, K, MK.poly), // rubber butt pad
    cylZ(0, 0.004, -0.15, -0.2, 0.016, 0.016, fine ? 14 : 8, M, MK.metal), // buffer tube
    // upper receiver with the rail on top, and the lower with the magazine well
    side([[0.19, -0.014], [0.395, -0.014], [0.395, 0.03], [0.19, 0.03]], 0.034, 0.004, M, MK.metal, fine),
    side([[0.18, -0.056], [0.29, -0.056], [0.305, -0.075], [0.37, -0.075], [0.375, -0.014], [0.18, -0.014]], 0.03, 0.004, M, MK.metal, fine),
    rbox([-0.012, 0.012, 0.03, 0.042, -0.19, -0.6], 0.003, M, MK.rail, 1), // top rail, receiver to the handguard tip
    rbox([0.017, 0.019, -0.004, 0.02, -0.25, -0.33], 0.001, K, MK.poly, 1), // ejection port cover
    // pistol grip, angled, with a finger groove; trigger guard and trigger
    side([[0.215, -0.04], [0.258, -0.04], [0.243, -0.1], [0.238, -0.145], [0.2, -0.15], [0.195, -0.13], [0.205, -0.09]], 0.032, 0.006, F, MK.poly, fine),
    rbox([-0.006, 0.006, -0.08, -0.07, -0.25, -0.33], 0.004, M, MK.metal, 1),
    rbox([-0.003, 0.003, -0.075, -0.05, -0.268, -0.276, 0.3], 0.002, K, MK.metal, 1),
    // curved polymer magazine
    side([[0.305, -0.07], [0.365, -0.07], [0.372, -0.12], [0.39, -0.2], [0.34, -0.212], [0.325, -0.13]], 0.026, 0.004, K, MK.poly, fine),
    // free-float handguard (rounded square tube), slots, barrel, gas block, muzzle device
    rbox([-0.027, 0.027, -0.028, 0.03, -0.39, -0.6], 0.012, M, MK.metal, fine ? 3 : 1),
    ...[0.42, 0.47, 0.52, 0.57].flatMap((z) => [rbox([0.0265, 0.0285, -0.012, 0.012, -z, -z - 0.03], 0.001, K, MK.poly, 1), rbox([-0.0285, -0.0265, -0.012, 0.012, -z, -z - 0.03], 0.001, K, MK.poly, 1)]),
    cylZ(0, 0, -0.6, -0.66, 0.0085, 0.0085, fine ? 12 : 6, M, MK.metal),
    cylZ(0, 0, -0.62, -0.635, 0.014, 0.014, fine ? 12 : 6, M, MK.metal),
    cylZ(0, 0, -0.655, -0.70, 0.012, 0.0115, fine ? 12 : 6, K, MK.metal),
    // optic: a closed red-dot sight on a riser, lens faces; folding front sight
    rbox([-0.014, 0.014, 0.042, 0.058, -0.25, -0.31], 0.004, K, MK.metal, 1),
    cylZ(0, 0.077, -0.245, -0.315, 0.019, 0.019, fine ? 18 : 8, K, MK.poly),
    cylZ(0, 0.077, -0.243, -0.246, 0.015, 0.015, fine ? 18 : 8, C.lens, MK.lens),
    cylZ(0, 0.077, -0.314, -0.317, 0.015, 0.015, fine ? 18 : 8, C.lens, MK.lens),
    rbox([0.017, 0.025, 0.065, 0.085, -0.27, -0.285], 0.003, K, MK.poly, 1), // turret
    rbox([-0.006, 0.006, 0.042, 0.062, -0.58, -0.595], 0.002, K, MK.metal, 1),
    // charging handle latch
    rbox([-0.016, 0.016, 0.02, 0.03, -0.18, -0.2], 0.003, M, MK.metal, 1),
  ]
  const g = merge(p)
  rifleCache.set(key, g)
  return g
}

// ---- the soldier ----------------------------------------------------------------------------------------------------------------

const HIP = 0.9, THIGH = 0.44
const SHOULDER_X = 0.165, SHOULDER_Y = 1.47
/** Low ready: the butt in the right shoulder pocket (hip-local), muzzle 0.3 rad down and turned a little in. */
const GUN_POCKET = V(0.085, 0.49, -0.1)
const GUN_PITCH = -0.45
const GUN_YAW = 0.12
const UPPER = 0.3, FORE = 0.27

function gunMatrix() {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(GUN_PITCH, GUN_YAW, 0, 'YXZ'))
  const pos = GUN_POCKET.clone().sub(V(0, -0.025, 0).applyQuaternion(q)) // the butt pad centre (y -0.025) sits in the pocket
  return new THREE.Matrix4().compose(pos, q, V(1, 1, 1))
}

/** Upper body in figure coordinates (feet y 0, facing -z): torso, head, helmet, carrier, pouches, belt, pack. */
function bodyGeometry(team, muted) {
  // muted: the carrier in coyote, the team colour only on the armbands, the admin pouch and a back panel
  const T = muted ? C.coyote : TEAM[team], W = 0xffffff, ID = muted ? TEAM[team] : C.coyote
  const parts = [
    // torso (shirt and trousers top in camo), cross-section 0.66 as deep as wide
    lathe([[0.001, 0.84], [0.12, 0.855], [0.155, 0.9], [0.152, 0.98], [0.143, 1.06], [0.15, 1.15], [0.168, 1.25], [0.173, 1.33], [0.166, 1.4], [0.135, 1.455], [0.08, 1.49], [0.05, 1.5]], 20, 1, 0.66, W, MK.camo),
    ell(-0.155, 1.43, 0, 0.06, 0.055, 0.065, W, MK.camo), // shoulders (deltoids)
    ell(0.155, 1.43, 0, 0.06, 0.055, 0.065, W, MK.camo),
    // neck and head in a balaclava, nose bump, skin round the eyes, wrap glasses
    lathe([[0.062, 1.45], [0.058, 1.53], [0.058, 1.59]], 12, 1, 1.05, C.bala, MK.fabric),
    lathe([[0.075, 1.44], [0.07, 1.49], [0.064, 1.5]], 14, 1, 1.0, 0xffffff, MK.camo), // shirt collar
    ell(0, 1.66, 0.006, 0.086, 0.108, 0.1, C.bala, MK.fabric, 18, 14),
    ell(0, 1.635, -0.092, 0.014, 0.022, 0.016, C.bala, MK.fabric, 8, 6),
    paint(new THREE.CylinderGeometry(0.097, 0.095, 0.04, 20, 1, true, Math.PI * 0.62, Math.PI * 0.76).scale(1, 1, 1.07).translate(0, 1.676, 0.004), C.lens, MK.lens),
    // helmet: shell in a camo cover, rim, ear cups of a headset, side rails, front mount, chin strap
    paint(new THREE.SphereGeometry(0.127, 24, 12, 0, Math.PI * 2, 0, 1.5).scale(1, 0.93, 1.08).translate(0, 1.69, 0.008), W, MK.camo),
    paint(new THREE.TorusGeometry(0.1265, 0.0065, 6, 32).rotateX(Math.PI / 2).scale(1, 1, 1.08).translate(0, 1.698, 0.008), C.ranger, MK.poly),
    ...[-1, 1].map((s) => paint(new THREE.CylinderGeometry(0.043, 0.045, 0.035, 16).rotateZ(Math.PI / 2).translate(s * 0.1, 1.648, 0.012), C.black, MK.poly)),
    ...[-1, 1].map((s) => rbox([s * 0.112 - 0.006, s * 0.112 + 0.006, 1.705, 1.735, -0.06, 0.07], 0.004, C.black, MK.poly, 1)),
    rbox([-0.024, 0.024, 1.735, 1.778, -0.142, -0.112], 0.008, C.black, MK.poly),
    tube([V(-0.09, 1.62, 0.02), V(-0.06, 1.565, -0.035), V(0, 1.548, -0.058), V(0.06, 1.565, -0.035), V(0.09, 1.62, 0.02)], 0.006, C.black, MK.web, 12, 4),
    // plate carrier in the team colour: front and back plate bags, cummerbund, shoulder straps
    rbox([-0.135, 0.135, 1.03, 1.42, -0.168, -0.106, -0.05], 0.024, T, MK.web, 2),
    rbox([-0.135, 0.135, 1.03, 1.44, 0.1, 0.158], 0.024, T, MK.web, 2),
    paint(new THREE.CylinderGeometry(0.168, 0.165, 0.19, 24, 1, true).scale(1, 1, 0.72).translate(0, 1.115, 0), T, MK.web),
    // flat shoulder straps: a padded strip over each shoulder, from the front bag to the back bag
    ...[-1, 1].map((s) => rbox([s * 0.065, s * 0.13, 1.45, 1.475, -0.12, 0.12], 0.01, T, MK.web, 1)),
    rbox([-0.08, 0.08, 1.25, 1.36, 0.157, 0.165], 0.004, ID, MK.fabric, 1), // back panel (identity colour when muted)
    // front: three magazine pouches with flaps, admin pouch; radio pouch and antenna on the left; IFAK on the right
    ...[-0.088, 0, 0.088].flatMap((x) => [
      rbox([x - 0.04, x + 0.04, 1.09, 1.24, -0.212, -0.162], 0.012, C.coyote, MK.web),
      rbox([x - 0.043, x + 0.043, 1.215, 1.255, -0.216, -0.16], 0.01, C.coyote, MK.fabric),
    ]),
    rbox([-0.075, 0.075, 1.27, 1.37, -0.19, -0.16, -0.06], 0.012, ID, MK.fabric),
    rbox([-0.2, -0.152, 1.08, 1.27, -0.035, 0.055], 0.014, C.coyote, MK.web),
    limbL(V(-0.178, 1.27, 0.02), V(-0.185, 1.66, 0.075), [[0, 0.006], [1, 0.004]], C.black, MK.poly, 6),
    rbox([0.152, 0.2, 1.08, 1.22, -0.03, 0.05], 0.014, C.coyote, MK.web),
    // belt with buckle, butt pack, hydration carrier
    paint(new THREE.CylinderGeometry(0.16, 0.158, 0.05, 24, 1, true).scale(1, 1, 0.7).translate(0, 0.975, 0), C.black, MK.web),
    rbox([-0.03, 0.03, 0.955, 0.995, -0.118, -0.108], 0.006, C.gunMetal, MK.metal, 1),
    rbox([-0.09, 0.09, 0.9, 1.04, 0.1, 0.175], 0.025, C.coyote, MK.web),
    rbox([-0.11, 0.11, 1.12, 1.42, 0.152, 0.225], 0.035, C.coyote, MK.web),
  ]
  return merge(parts)
}

/** Elbow of a two-bone arm from the shoulder (origin) to `t`, bent towards `pole`. */
function elbowOf(t, pole) {
  const d = Math.min(t.length(), UPPER + FORE - 0.002)
  const dir = t.clone().normalize()
  const cosA = (UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d)
  const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize()
  return dir.multiplyScalar(UPPER * cosA).add(perp.multiplyScalar(UPPER * Math.sqrt(Math.max(0, 1 - cosA * cosA))))
}

/** A gloved hand: palm along `dir` from the wrist, fingers rolled round a grip (a rounded bar), thumb, cuff. */
function gloveAt(wrist, dir, side) {
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize())
  const place = (g) => paint(g.applyQuaternion(q).translate(wrist.x, wrist.y, wrist.z), C.glove, MK.fabric)
  return [
    place(new RoundedBoxGeometry(0.075, 0.09, 0.034, 2, 0.014).translate(0, 0.05, 0)),
    place(new THREE.CapsuleGeometry(0.019, 0.05, 3, 8).rotateZ(Math.PI / 2).translate(0, 0.088, -0.02)),
    place(new THREE.CapsuleGeometry(0.012, 0.035, 2, 6).rotateX(0.6).translate(-side * 0.03, 0.06, -0.025)),
    place(new THREE.CylinderGeometry(0.04, 0.042, 0.03, 12).translate(0, 0.0, 0)),
  ]
}

/** One baked arm in shoulder-pivot coordinates: sleeve in camo with a team armband, elbow pad, forearm, glove on the gun. */
function armGeometry(team, sx) {
  const gm = gunMatrix()
  const shoulder = V(sx * SHOULDER_X, SHOULDER_Y - HIP, 0)
  // right hand on the pistol grip, left hand under the handguard (gun frame), wrist 0.06 m behind the hand centre
  const handGun = sx > 0 ? V(0.0, -0.095, -0.225) : V(0.0, -0.05, -0.41)
  const hand = handGun.applyMatrix4(gm).sub(shoulder)
  const pole = V(sx * 0.7, -1, 0.35)
  const towards = hand.clone().normalize()
  const wristT = hand.clone().sub(towards.clone().multiplyScalar(0.06))
  const s = V(-sx * 0.012, 0, 0)
  const e = elbowOf(wristT, pole)
  const w = e.clone().add(wristT.clone().sub(e).normalize().multiplyScalar(FORE))
  const dirHand = hand.clone().sub(w).normalize()
  const W = 0xffffff
  return merge([
    limbL(s, e, [[0, 0.056], [0.2, 0.058], [0.55, 0.05], [0.9, 0.046], [1, 0.044]], W, MK.camo, 12),
    limbL(s.clone().lerp(e, 0.28), s.clone().lerp(e, 0.48), [[0, 0.06], [1, 0.059]], TEAM[team], MK.fabric, 12),
    ell(e.x, e.y, e.z, 0.044, 0.044, 0.044, C.ranger, MK.poly, 10, 8),
    limbL(e, w, [[0, 0.046], [0.35, 0.047], [0.85, 0.038], [1, 0.036]], W, MK.camo, 12),
    ...gloveAt(w, dirHand, sx),
  ])
}

/** Thigh in hip-pivot coordinates: tapered, a cargo pocket with a flap on the outside, a holster on the right. */
function thighGeometry(sx) {
  const W = 0xffffff
  const parts = [
    lathe([[0.001, -THIGH - 0.02], [0.066, -THIGH - 0.01], [0.07, -0.4], [0.08, -0.3], [0.09, -0.16], [0.095, -0.04], [0.092, 0.04], [0.001, 0.08]], 16, 1, 0.95, W, MK.camo),
    rbox([sx * 0.06, sx * 0.104, -0.31, -0.15, -0.055, 0.055], 0.016, W, MK.camo),
    rbox([sx * 0.06, sx * 0.108, -0.175, -0.145, -0.058, 0.058], 0.012, W, MK.camo),
  ]
  return merge(parts)
}

/** Shin and boot in knee-pivot coordinates (knee to sole 0.46): trousers bloused into a boot, knee pad. */
function shinGeometry() {
  const W = 0xffffff
  return merge([
    lathe([[0.001, -0.3], [0.062, -0.29], [0.064, -0.25], [0.056, -0.17], [0.066, -0.08], [0.07, 0.0], [0.001, 0.035]], 16, 1, 1, W, MK.camo),
    rbox([-0.048, 0.048, -0.09, 0.04, -0.085, -0.05, 0.15], 0.016, C.ranger, MK.poly, 2), // knee pad
    lathe([[0.001, -0.44], [0.05, -0.44], [0.052, -0.36], [0.05, -0.29], [0.001, -0.28]], 14, 1, 1.05, C.boot, MK.poly),
    rbox([-0.048, 0.048, -0.44, -0.37, -0.19, 0.05], 0.035, C.boot, MK.poly),
    rbox([-0.049, 0.049, -0.46, -0.435, -0.195, 0.055], 0.012, C.sole, MK.poly),
  ])
}

const cache = new Map()
const cached = (k, make) => cache.get(k) ?? (cache.set(k, make()), cache.get(k))
const geo = {
  body: (t, muted) => cached(`body${t}${muted}`, () => bodyGeometry(t, muted)),
  arm: (t, sx) => cached(`arm${t}${sx}`, () => armGeometry(t, sx)),
  thigh: (sx) => cached(`thigh${sx}`, () => thighGeometry(sx)),
  shin: () => cached('shin', shinGeometry),
}

// pose numbers copied from actors.ts
const WALK_SPEED = 0.5, STRIDE = 1.5
const CROUCH_DROP = 0.45, CROUCH_BACK = 0.2, CROUCH_LEAN = 0.58, CROUCH_HUNCH = 0.07
const CROUCH_THIGH = (62 * Math.PI) / 180, CROUCH_KNEE = (120 * Math.PI) / 180
const WALK = { thigh: 0.61, back: 0.7 }, SPRINT = { thigh: 0.87, back: 1.22, lean: 0.17 }
const KNEE_FRONT = { base: 0.09, gain: 0.17 }
const kneeBend = (s, back) => (s >= 0 ? KNEE_FRONT.base + KNEE_FRONT.gain * s : back * -s)

function create(id, team, env, muted) {
  const material = figureMaterial(team, env)
  const mesh = (name, g) => { const o = new THREE.Mesh(g, material); o.name = name; o.receiveShadow = true; return o }
  const pivot = (name, x, y, z = 0) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); return g }
  const parts = {
    body: mesh('body', geo.body(team, !!muted)),
    armL: mesh('armL', geo.arm(team, -1)),
    armR: mesh('armR', geo.arm(team, 1)),
    thighL: mesh('thighL', geo.thigh(-1)),
    thighR: mesh('thighR', geo.thigh(1)),
    shinL: mesh('shinL', geo.shin()),
    shinR: mesh('shinR', geo.shin()),
    gun: mesh('gun', protoRifle(false)),
  }
  parts.body.position.y = -HIP
  parts.gun.matrixAutoUpdate = false
  parts.gun.matrix.copy(gunMatrix())
  const shoulder = [pivot('shoulderL', -SHOULDER_X, SHOULDER_Y - HIP), pivot('shoulderR', SHOULDER_X, SHOULDER_Y - HIP)]
  shoulder[0].add(parts.armL)
  shoulder[1].add(parts.armR)
  const upper = new THREE.Group()
  upper.position.y = HIP
  upper.add(parts.body, ...shoulder, parts.gun)
  const hip = [pivot('hipL', -0.09, HIP), pivot('hipR', 0.09, HIP)]
  const knee = [pivot('kneeL', 0, -THIGH), pivot('kneeR', 0, -THIGH)]
  hip[0].add(parts.thighL, knee[0])
  hip[1].add(parts.thighR, knee[1])
  knee[0].add(parts.shinL)
  knee[1].add(parts.shinR)
  const rig = new THREE.Group()
  rig.add(upper, ...hip)
  const tilt = new THREE.Group()
  tilt.add(rig)
  const root = new THREE.Group()
  root.add(tilt)
  root.userData.actorId = id
  return { root, tilt, rig, upper, hip, knee, shoulder, parts, material }
}

/** Same interface as createActorViews in actors.ts. `env` is the figure environment map (optional). */
export function createProtoViews(env, muted = false) {
  const group = new THREE.Group()
  const views = new Map()
  const phases = new Map()
  return {
    group,
    swingPhase: (id) => phases.get(id) ?? 0,
    update(state, dtSec = 0) {
      for (const a of state.bots) {
        let v = views.get(a.id)
        if (!v) { v = create(a.id, a.team, env, muted); views.set(a.id, v); group.add(v.root) }
        const alpha = bodyAlpha(state, a.id)
        v.root.visible = alpha > 0
        if (alpha <= 0) continue
        v.material.opacity = alpha
        if (v.material.transparent !== alpha < 1) { v.material.transparent = alpha < 1; v.material.needsUpdate = true }
        const pose = actorPose(a)
        const speed = Math.hypot(a.vel[0], a.vel[2])
        if (pose === 'walk' || pose === 'sprint') phases.set(a.id, (phases.get(a.id) ?? 0) + (speed / STRIDE) * dtSec)
        const s = Math.sin(2 * Math.PI * (phases.get(a.id) ?? 0))
        const sway = Math.sin((state.tick / TICK_RATE) * 1.6)
        v.root.position.set(a.pos[0], a.pos[1], a.pos[2])
        v.root.rotation.y = a.yaw
        v.tilt.rotation.z = fallProgress(state, a.id) * (Math.PI / 2)
        const crouch = pose === 'crouch'
        v.rig.position.set(0, crouch ? -CROUCH_DROP : 0, crouch ? CROUCH_BACK : 0)
        v.upper.position.z = crouch ? CROUCH_HUNCH : 0
        v.upper.rotation.x = crouch ? -CROUCH_LEAN : pose === 'sprint' ? -SPRINT.lean : pose === 'idle' ? 0.012 * sway : 0
        const swing = pose === 'sprint' ? SPRINT : WALK
        for (const [i, sign] of [[0, 1], [1, -1]]) {
          const si = s * sign
          const moving = pose === 'walk' || pose === 'sprint'
          v.hip[i].rotation.x = crouch ? CROUCH_THIGH : moving ? swing.thigh * si : 0
          v.knee[i].rotation.x = crouch ? -CROUCH_KNEE : moving ? -kneeBend(si, swing.back) : 0
          v.shoulder[i].rotation.x = 0.02 * sway
        }
      }
    },
  }
}

// ---- first person -------------------------------------------------------------------------------------------------------------------

/** First-person rifle with gloved hands and camo sleeves, placed as viewgun.ts places the rifle (BASE + OFFSET, same turn). */
export function createProtoViewGun(env) {
  const object = new THREE.Group()
  // lower and closer than viewgun.ts's rifle, so the stock sits below the frame edge and the gun is seen along its length
  object.rotation.set(0.03, 0.1, 0, 'YXZ')
  object.position.set(0.13, -0.14, -0.06)
  const material = figureMaterial('A', env)
  const hands = []
  for (const [at, side] of [[V(0.0, -0.095, -0.2), 1], [V(-0.01, -0.052, -0.42), -1]]) {
    const wrist = at.clone().add(V(side * 0.02, -0.03, 0.06))
    const dir = at.clone().sub(wrist)
    hands.push(...gloveAt(wrist, dir, side))
    const elbow = V(at.x + side * 0.06, at.y - 0.17, 0.06)
    hands.push(limbL(wrist.clone().add(dir.clone().normalize().multiplyScalar(-0.01)), elbow, [[0, 0.04], [0.3, 0.043], [1, 0.05]], 0xffffff, MK.camo, 14))
    hands.push(limbL(wrist.clone().add(dir.clone().normalize().multiplyScalar(0.0)), wrist.clone().add(dir.clone().normalize().multiplyScalar(-0.02)), [[0, 0.043], [1, 0.043]], C.glove, MK.fabric, 12))
  }
  object.add(new THREE.Mesh(protoRifle(true), material), new THREE.Mesh(merge(hands), material))
  return { object, update() {} }
}

/** Triangles of everything under `o`. */
export function countTriangles(o) {
  let t = 0
  o.traverse((m) => { if (m.isMesh) { const g = m.geometry; t += (g.index ? g.index.count : g.getAttribute('position').count) / 3 } })
  return t
}
