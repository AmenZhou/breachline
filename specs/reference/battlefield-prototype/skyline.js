// Items 3 and 7: the outside ground apron, the code-built skyline ring (port on Longshore, salt works on Saltworks) outside the playable area, and the
// water shader (the interior water box and the sea beyond the west wall). All original shapes; no names, no brands. Nothing here casts a shadow.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { NOISE } from './glsl.js'
import { SKY_GLSL } from './sky.js'

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }

// ---- a tiny vertex-coloured mesh builder -------------------------------------------------------------------------------------------------
class Builder {
  constructor() { this.parts = [] }
  add(geo, color, shade = 1) {
    const c = new THREE.Color(color)
    const n = geo.getAttribute('position').count
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { col[i * 3] = c.r * shade; col[i * 3 + 1] = c.g * shade; col[i * 3 + 2] = c.b * shade }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    geo.deleteAttribute('uv')
    this.parts.push(geo)
  }
  box(cx, cy, cz, sx, sy, sz, color, rotY = 0, shade = 1) {
    const g = new THREE.BoxGeometry(sx, sy, sz)
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(cx, cy, cz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(1, 1, 1)))
    this.add(g, color, shade)
  }
  /** base-centred box (cy is the bottom) */
  bbox(cx, by, cz, sx, sy, sz, color, rotY = 0, shade = 1) { this.box(cx, by + sy / 2, cz, sx, sy, sz, color, rotY, shade) }
  cyl(cx, by, cz, rTop, rBot, h, seg, color, shade = 1) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, false)
    g.translate(cx, by + h / 2, cz)
    this.add(g, color, shade)
  }
  /** a bar from a to b with a square section */
  bar(a, b, w, color, shade = 1) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b)
    const len = va.distanceTo(vb)
    const g = new THREE.BoxGeometry(w, len, w)
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize())
    g.applyMatrix4(new THREE.Matrix4().compose(va.clone().add(vb).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)))
    this.add(g, color, shade)
  }
  /** a gable or sawtooth roof prism: ridge along x (rotY 0) */
  prism(cx, by, cz, sx, sy, sz, color, rotY = 0, shade = 1, lean = 0) {
    const g = new THREE.BufferGeometry()
    const x = sx / 2, z = sz / 2
    // triangular section in z (width sz, height sy); lean shifts the ridge for a sawtooth
    const r = lean * z
    const v = [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [-x, sy, r], [x, sy, r]]
    const tri = [[0, 1, 5], [0, 5, 4], [3, 4, 5], [3, 5, 2], [0, 4, 3], [1, 2, 5], [0, 3, 2], [0, 2, 1]]
    const pos = [], idx = []
    tri.forEach((t, i) => { t.forEach((k) => pos.push(...v[k])); idx.push(i * 3, i * 3 + 1, i * 3 + 2) })
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(cx, by, cz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(1, 1, 1)))
    this.add(g, color, shade)
  }
  build() {
    // the box and cylinder geometries are indexed and the prisms are indexed too; normals are kept
    const g = mergeGeometries(this.parts.map((p) => { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'color'].includes(k)) p.deleteAttribute(k); return p }), false)
    return g
  }
}

const tris = (g) => (g.index ? g.index.count : g.getAttribute('position').count) / 3

// ---- Longshore: a container port ---------------------------------------------------------------------------------------------------
const CONT = [0x9a4a3c, 0x4e7f86, 0xb89a45, 0xcfcabb, 0x55624a, 0x6a6f78]

function portCrane(b, x, z, R) {
  const steel = 0xb4b8ba, dark = 0x70767a, red = 0x8f3d34
  const lx = [x + 7, x - 7], lz = [z - 7.5, z + 7.5]
  for (const px of lx) for (const pz of lz) b.bbox(px, 0, pz, 1.0, 30, 1.0, steel)
  for (const px of lx) { b.bar([px, 1, lz[0]], [px, 28, lz[1]], 0.35, dark); b.bar([px, 1, lz[1]], [px, 28, lz[0]], 0.35, dark); b.bbox(px, 29.5, z, 1.2, 1.6, 16.5, dark) }
  for (const pz of lz) { b.bbox(x, 29.5, pz, 16, 1.6, 1.2, dark); b.bar([x + 7, 4, pz], [x - 7, 24, pz], 0.3, dark) }
  // boom (out over the water, -x): two girders with a deck, raised stays from an A-frame, the back-reach and the machinery house
  for (const dz of [-1.2, 1.2]) { b.bar([x + 12, 31.1, z + dz], [x - 56, 31.1, z + dz], 0.55, steel); b.bar([x - 56, 31.1, z + dz], [x - 40, 31.1, z + dz], 0.7, dark) }
  b.bbox(x - 22, 31.1, z, 68, 0.3, 2.8, dark)
  for (const dz of [-3, 3]) b.bar([x - 2, 31, z + dz], [x - 2, 50, z], 0.7, steel)
  b.bar([x - 2, 50, z], [x - 56, 31.5, z], 0.35, dark)
  b.bar([x - 2, 50, z], [x + 12, 31.5, z], 0.35, dark)
  b.bbox(x + 4, 31.1, z, 7, 4, 4.5, red)
  b.bbox(x - 30, 27.5, z, 3.4, 3.4, 3.4, red)
  b.bbox(x - 10, 10, z + 9 * (R() < 0.5 ? 1 : -1), 12.2, 2.6, 2.4, CONT[Math.floor(R() * 6)])
}
function stack(b, x, z, R, along = 'x') {
  const levels = 1 + Math.floor(R() * 5)
  const cols = 1 + Math.floor(R() * 3)
  for (let c = 0; c < cols; c++) for (let l = 0; l < levels; l++) {
    if (l > 0 && R() < 0.12) break
    const col = CONT[Math.floor(R() * CONT.length)]
    if (along === 'x') b.bbox(x, l * 2.6, z + c * 2.5, 12.2, 2.6, 2.44, col, 0, 0.85 + 0.25 * R())
    else b.bbox(x + c * 2.5, l * 2.6, z, 2.44, 2.6, 12.2, col, 0, 0.85 + 0.25 * R())
  }
}
function shed(b, x, z, sx, sz, h, R, rot = 0, saw = true) {
  const wall = [0xb8b4a8, 0xa9a59a, 0x8f9694][Math.floor(R() * 3)]
  b.bbox(x, 0, z, sx, h, sz, wall, rot)
  const teeth = Math.max(2, Math.round(sx / 9))
  const c = Math.cos(rot), s = Math.sin(rot)
  for (let i = 0; i < teeth; i++) {
    const off = (i - (teeth - 1) / 2) * (sx / teeth)
    if (saw) b.prism(x + off * c, h, z - off * s, sx / teeth, 3.2, sz, 0x6a6c70, rot + Math.PI / 2, 1, 0.55)
  }
  if (!saw) b.prism(x, h, z, sx, 3.5, sz, 0x6a6c70, rot, 1)
}
function silo(b, x, z, r, h) {
  b.cyl(x, 0, z, r, r, h, 14, 0xd4d1c6)
  b.cyl(x, h, z, 0.5, r, r * 0.55, 14, 0x9b9a93)
  b.cyl(x, 0, z, r + 0.25, r + 0.25, 1.2, 14, 0x7b7d7f)
}
function mast(b, x, z, h) {
  b.bbox(x, 0, z, 0.9, h, 0.9, 0x8a8d8f)
  b.bbox(x, h, z, 5, 1.2, 1.6, 0xd9d8cf)
  b.bbox(x, h + 1.2, z, 5.4, 0.3, 2, 0x55585a)
}
function ship(b, x, z0, z1) {
  const len = z1 - z0, zc = (z0 + z1) / 2
  b.bbox(x, -2, zc, 27, 7, len, 0x6b2f2a) // below the waterline stays (the sea plane is at 0)
  b.bbox(x, 5, zc, 27, 6, len - 10, 0x59595b)
  b.prism(x, 5, z1 - 5, 27, 6, 14, 0x59595b, Math.PI / 2, 1, 0) // a blunt bow
  b.bbox(x, 11, zc, 25, 1, len - 6, 0x7a7469)
  for (let i = 0; i < 9; i++) for (let l = 0; l < 3; l++) { const col = CONT[(i * 5 + l * 3 + 1) % 6]; b.bbox(x, 12 + l * 2.6, z0 + 30 + i * 13, 22, 2.6, 12.2, col, 0, 0.9) }
  // the stern block: three decks, a bridge, a funnel
  b.bbox(x, 11, z0 + 12, 24, 5, 14, 0xdad7cc)
  b.bbox(x, 16, z0 + 12, 22, 4, 12, 0xdad7cc)
  b.bbox(x, 20, z0 + 12, 24, 3, 8, 0xe2e0d6)
  b.cyl(x, 20, z0 + 4, 2.6, 3.1, 9, 12, 0x2e3033)
}
function lighthouse(b, x, z) {
  b.cyl(x, 0, z, 2.8, 4.6, 12, 14, 0xe9e6dc)
  b.cyl(x, 12, z, 2.5, 2.8, 8, 14, 0x8c3a33)
  b.cyl(x, 20, z, 2.2, 2.5, 8, 14, 0xe9e6dc)
  b.cyl(x, 28, z, 3.4, 3.4, 0.8, 14, 0x303234)
  b.cyl(x, 28.8, z, 1.8, 1.8, 3, 10, 0xe8e0a8)
  b.cyl(x, 31.8, z, 0.2, 2.4, 2.4, 10, 0x40403f)
}
function chimney(b, x, z, h, r, c1 = 0xcfc9bb, c2 = 0x8a3a30) {
  const n = 6
  for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n; const r0 = r * (1 - 0.4 * t0), r1 = r * (1 - 0.4 * t1); b.cyl(x, h * t0, z, r1, r0, h / n, 14, i % 2 ? c2 : c1) }
  b.cyl(x, 0, z, r * 1.4, r * 1.5, 2.5, 14, 0x6e6b64)
}
function pylon(b, x, z, h, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot)
  const p = (u, v) => [x + u * c + v * s, 0, z - u * s + v * c]
  const top = h * 0.82
  const legs = [[-2.4, -2.4], [2.4, -2.4], [2.4, 2.4], [-2.4, 2.4]]
  for (const [u, v] of legs) { const a = p(u, v); b.bar(a, [x + u * 0.25 * c + v * 0.25 * s, top, z - u * 0.25 * s + v * 0.25 * c], 0.5, 0x8a8f92) }
  for (let k = 1; k <= 3; k++) { const hy = (top * k) / 4; const f = 1 - (0.75 * k) / 4; for (const [u, v] of legs) { const a = [x + u * f * c + v * f * s, hy, z - u * f * s + v * f * c]; const n = legs[(legs.findIndex((q) => q[0] === u && q[1] === v) + 1) % 4]; b.bar(a, [x + n[0] * f * c + n[1] * f * s, hy, z - n[0] * f * s + n[1] * f * c], 0.3, 0x8a8f92) } }
  b.box(x + 0, h * 0.82, z, 14 * Math.abs(c) + 0.6, 0.5, 14 * Math.abs(s) + 0.6, 0x7a7f82)
  b.box(x, h * 0.9, z, 10 * Math.abs(c) + 0.6, 0.5, 10 * Math.abs(s) + 0.6, 0x7a7f82)
}
function windpump(b, x, z) {
  b.bbox(x, 0, z, 0.8, 12, 0.8, 0x7f8386)
  b.cyl(x, 12, z, 3.2, 3.2, 0.25, 12, 0xcbc8bd)
  b.bbox(x, 12.5, z, 0.3, 5, 0.3, 0x6c6f71)
}

/** The skyline of a map as one merged geometry (vertex colours), outside the bounds. */
export function buildSkyline(map, mapName) {
  const b = new Builder()
  const { min, max } = map.bounds
  const R = rng(mapName === 'longshore' ? 5 : 9)
  if (mapName === 'longshore') {
    const zc = (min[2] + max[2]) / 2
    for (const z of [18, 48, 78]) portCrane(b, -19, z, R)
    ship(b, -46, -22, 120)
    lighthouse(b, -85, -95)
    for (let x = -10; x < 140; x += 14) { stack(b, x, -24 - R() * 6, R, 'x'); stack(b, x + 4, -42 - R() * 8, R, 'x'); stack(b, x, max[2] + 24 + R() * 6, R, 'x'); stack(b, x + 4, max[2] + 40 + R() * 8, R, 'x') }
    for (let z = 4; z < 90; z += 15) if (R() < 0.8) stack(b, max[0] + 22 + R() * 4, z, R, 'x')
    shed(b, 60, -78, 70, 26, 9, R)
    shed(b, 20, max[2] + 76, 55, 24, 8, R)
    shed(b, 100, max[2] + 78, 60, 26, 9, R)
    shed(b, max[0] + 62, 20, 26, 60, 9, R, 0, true)
    shed(b, max[0] + 64, 76, 24, 50, 8, R, 0, false)
    for (let i = 0; i < 4; i++) silo(b, max[0] + 48 + (i % 2) * 11.5, 105 + Math.floor(i / 2) * 11.5, 5.6, 24 + R() * 8)
    for (let i = 0; i < 3; i++) silo(b, 150 + i * 12, -50, 5.2, 28 + R() * 6)
    chimney(b, max[0] + 40, -20, 62, 3.2)
    for (const [x, z] of [[-4, -16], [60, -16], [124, -16], [-4, 106], [60, 106], [124, 106], [136, 45]]) mast(b, x, z, 26)
  } else {
    // Saltworks: salt mounds, long sheds, silos, a chimney, a pylon line, wind pumps
    const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + R() * 0.3
      const dist = 52 + R() * 50
      const r = 9 + R() * 12, h = 6 + R() * 8
      b.cyl(cx + Math.cos(ang) * (dist + 20), 0, cz + Math.sin(ang) * (dist * 0.8 + 18), 0.8, r, h, 14, 0xe4e2d8, 0.9 + 0.15 * R())
    }
    shed(b, cx, min[2] - 38, 70, 16, 7, R, 0, false)
    shed(b, cx - 20, max[2] + 40, 60, 16, 7, R, 0, false)
    shed(b, max[0] + 40, cz + 10, 16, 50, 7, R, 0, false)
    shed(b, min[0] - 46, cz - 24, 14, 40, 6, R, 0, false)
    for (let i = 0; i < 5; i++) silo(b, max[0] + 26 + (i % 2) * 11, cz - 40 + i * 12, 5, 22 + R() * 6)
    chimney(b, min[0] - 30, max[2] + 30, 58, 3.0)
    for (let i = 0; i < 6; i++) pylon(b, -60 + i * 40, min[2] - 70, 36 + 2 * R(), 0)
    for (let i = 0; i < 5; i++) b.box(-40 + i * 40, 31, min[2] - 70, 40, 0.18, 0.18, 0x4a4c4e)
    for (const [x, z] of [[-14, 10], [96, 8], [92, 56], [-10, 64]]) windpump(b, x, z)
  }
  const geo = b.build()
  return { geometry: geo, triangles: tris(geo) }
}

// ---- the apron and the sea --------------------------------------------------------------------------------------------------------
const APRON_V = /* glsl */ `
varying vec3 vAw;
`
export function apronMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${APRON_V}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvAw = (modelMatrix * vec4(transformed, 1.0)).xyz;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAw;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n diffuseColor.rgb *= mix(0.80, 1.12, vnoise(vAw.xz * 0.045)) * mix(0.9, 1.1, vnoise(vAw.xz * 0.33)) * mix(0.93, 1.07, vnoise(vAw.xz * 2.1));`)
  }
  m.customProgramCacheKey = () => 'bl-pw-apron'
  return m
}

/** Concentric rings around the bounds, vertex-coloured: [width, colour] outwards. The west side can be sea (not drawn here: a hole of `quay` metres of quay). */
export function buildApron(map, rings, sea, quay) {
  const { min, max } = map.bounds
  const pos = [], col = [], idx = []
  const c = new THREE.Color()
  let x0 = min[0], x1 = max[0], z0 = min[2], z1 = max[2]
  const quad = (xa, za, xb, zb, color) => {
    c.setHex(color)
    const base = pos.length / 3
    pos.push(xa, 0, za, xa, 0, zb, xb, 0, zb, xb, 0, za)
    for (let i = 0; i < 4; i++) col.push(c.r, c.g, c.b)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  rings.forEach(([w, color], i) => {
    // with a sea on the west the land stops at the quay edge: only the first ring has a west strip, the others start at that edge
    const nx0 = sea && i > 0 ? x0 : x0 - w, nx1 = x1 + w, nz0 = z0 - w, nz1 = z1 + w
    quad(nx0, nz0, nx1, z0, color) // north strip incl. corners
    quad(nx0, z1, nx1, nz1, color) // south strip
    if (!(sea && i > 0)) quad(nx0, z0, x0, z1, color) // west
    quad(x1, z0, nx1, z1, color) // east
    x0 = nx0; x1 = nx1; z0 = nz0; z1 = nz1
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}

const WATER_V = /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vW;
varying vec3 vLocal;
varying vec3 vScale;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vLocal = position;
  vScale = vec3(1.0);
  #ifdef USE_INSTANCING
    wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  #endif
  vW = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`
const WATER_F = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
varying vec3 vW;
varying vec3 vLocal;
varying vec3 vScale;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSun;
uniform float uFoam;
${SKY_GLSL}
${NOISE}
float wh(vec2 p) { return fbm2(p * 0.9) + 0.55 * fbm2(p * 2.6 + 3.0) + 0.25 * vnoise(p * 7.0); }
void main() {
  vec2 p = vW.xz;
  float e = 0.06;
  float h0 = wh(p);
  vec2 gr = vec2(wh(p + vec2(e, 0.0)) - h0, wh(p + vec2(0.0, e))) / e;
  float dist = length(cameraPosition - vW);
  float k = 0.07 / (1.0 + dist * 0.025);
  vec3 n = normalize(vec3(-gr.x * k, 1.0, -gr.y * k));
  vec3 v = normalize(cameraPosition - vW);
  vec3 r = reflect(-v, n);
  r.y = abs(r.y);
  vec3 sky = skyColor(normalize(r));
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 body = mix(uDeep, uShallow, 0.35 + 0.35 * vnoise(p * 0.12));
  vec3 c = mix(body, pow(sky, vec3(2.2)) * 0.75, clamp(fres * 0.9 + 0.04, 0.0, 0.85));
  float glint = pow(max(dot(r, normalize(uSun)), 0.0), 600.0) * 12.0;
  c += vec3(1.0, 0.92, 0.75) * glint;
  if (uFoam > 0.5) {
    vec3 ed = (0.5 - abs(vLocal)) * vScale;
    float md = min(ed.x, ed.z);
    float foam = (1.0 - smoothstep(0.0, 0.32 + 0.18 * vnoise(p * 2.0), md)) * smoothstep(0.3, 0.6, vnoise(p * 3.3 + 1.0));
    c = mix(c, vec3(0.7, 0.74, 0.74), foam * 0.35);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`
/** The water shader: ripples (a static pattern, no time uniform), a sky reflection by fresnel, a sun glint, a foam line at box edges. `skyUniforms` shares the sky's textures. */
export function waterMaterial(skyU, { deep, shallow, sun, foam = 0 }) {
  return new THREE.ShaderMaterial({
    vertexShader: WATER_V,
    fragmentShader: WATER_F,
    fog: true,
    // the sky's uniform objects are shared (merge() would clone the texture and upload it twice)
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      tSky: skyU.tSky, uYaw: skyU.uYaw, uExposure: skyU.uExposure, uSat: skyU.uSat, uTint: skyU.uTint, uFog: skyU.uFog, uHill: skyU.uHill,
      uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) }, uSun: { value: sun.clone() }, uFoam: { value: foam },
    },
  })
}
export const seaGeometry = (x0, x1, z0, z1) => { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2); return g }
