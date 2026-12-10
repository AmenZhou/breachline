// THROWAWAY prototype: photo-textured world for Breachline (box-projected UVs from world position, mean-colour divide,
// neighbour-aware edge wear, ground-contact AO, flush trims). Imports the game's own scene builder; changes nothing in the game.
import * as THREE from 'three'
import { LOOK } from '../../src/render/look.ts'

export const CFG = {
  concrete: { pack: 'plastered_wall_04', tile: 3.2, contrast: 1.5, nor: 1.0, ao: 0.9 },
  container: { pack: 'corrugated_iron_03', tile: 2.0, contrast: 1.6, nor: 1.0, ao: 0.8 },
  metal: { pack: 'blue_metal_plate', tile: 2.5, contrast: 1.5, nor: 1.0, ao: 0.8 },
  wood: { pack: 'wood_planks_grey', tile: 1.5, contrast: 1.8, nor: 1.0, ao: 0.8 },
  ground: { pack: 'dry_ground_01', tile: 4.0, contrast: 1.1, nor: 1.0, ao: 0.7 },
}

/** Loads the three maps of every pack. Returns the sets plus measured byte counts. */
export async function loadTextures(renderer, bytesOf) {
  const loader = new THREE.TextureLoader()
  const load = (url, srgb) => new Promise((res, rej) => loader.load(url, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    res(t)
  }, undefined, rej))
  const sets = {}
  let gpu = 0
  let bytes = 0
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const g = c.getContext('2d', { willReadFrequently: true })
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  for (const [name, cfg] of Object.entries(CFG)) {
    const p = cfg.pack
    const [diff, nor, arm] = await Promise.all([load(`/tex/${p}/${p}_diff_1k.jpg`, true), load(`/tex/${p}/${p}_nor_gl_1k.jpg`, false), load(`/tex/${p}/${p}_arm_1k.jpg`, false)])
    g.drawImage(diff.image, 0, 0, 32, 32)
    const d = g.getImageData(0, 0, 32, 32).data
    const m = [0, 0, 0]
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += lin(d[i + k])
    sets[name] = { diff, nor, arm, mean: new THREE.Vector3(m[0] / 1024, m[1] / 1024, m[2] / 1024), cfg }
    for (const t of [diff, nor, arm]) { renderer.initTexture(t); gpu += t.image.width * t.image.height * 4 * (4 / 3) }
    bytes += await bytesOf(p)
  }
  return { sets, gpuBytes: gpu, bytes }
}

const COMMON_V = /* glsl */ `
varying vec3 vBlW; varying vec3 vBlP; varying vec3 vBlS; varying vec2 vBuv; varying float vSeam;
uniform float uTile;
#ifdef USE_INSTANCING
attribute float aSeam;
#endif
`
const BEGIN_V = /* glsl */ `
vec3 bwp;
#ifdef USE_INSTANCING
  bwp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  vBlS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vSeam = aSeam;
#else
  bwp = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vBlS = vec3(1.0);
  vSeam = 0.0;
#endif
vBlW = bwp; vBlP = transformed;
vec3 bwn = abs(mat3(modelMatrix) * objectNormal);
vec2 buv = bwn.x > 0.5 ? bwp.zy : (bwn.z > 0.5 ? bwp.xy : bwp.xz);
vBuv = buv / uTile;
`
const COMMON_F = /* glsl */ `
varying vec3 vBlW; varying vec3 vBlP; varying vec3 vBlS; varying vec2 vBuv; varying float vSeam;
uniform sampler2D tDiff; uniform sampler2D tNor; uniform sampler2D tArm; uniform sampler2D tCon;
uniform vec3 uMean; uniform float uContrast; uniform float uNor; uniform float uAo; uniform vec4 uConR;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
float blBit(float m, float i) { return mod(floor(m / exp2(i)), 2.0); }
vec3 blCot(vec3 pos, vec3 N, vec2 uv, vec3 mapN) {
  vec3 q0 = dFdx(pos); vec3 q1 = dFdy(pos); vec2 st0 = dFdx(uv); vec2 st1 = dFdy(uv);
  vec3 q1p = cross(q1, N); vec3 q0p = cross(N, q0);
  vec3 T = q1p * st0.x + q0p * st1.x; vec3 B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B)); float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  return normalize(mat3(T * sc, B * sc, N) * mapN);
}
`
const COLOR_F = /* glsl */ `
{
  vec3 tx = texture2D(tDiff, vBuv).rgb / uMean;
  diffuseColor.rgb *= pow(max(tx, vec3(0.02)), vec3(uContrast));
  vec3 w = vBlW;
  float n = 0.6 * vnoise(w.xz * 0.35 + w.y * 0.2) + 0.4 * vnoise(w.xz * 1.9 + w.y * 1.3);
  diffuseColor.rgb *= mix(0.90, 1.08, n);
  #ifdef BL_GROUND
    diffuseColor.rgb *= mix(0.88, 1.08, vnoise(w.xz * 0.09));
  #else
    diffuseColor.rgb *= mix(0.74, 1.0, clamp(w.y / 1.3, 0.0, 1.0));
    // grime: streaks that run down from the top of a wall
    float st = vnoise(vec2((w.x + w.z) * 5.0, w.y * 0.25));
    diffuseColor.rgb *= 1.0 - 0.10 * smoothstep(0.55, 0.9, st) * clamp((w.y - 0.5) / 3.0, 0.0, 1.0);
  #endif
  #if defined( BL_BOX )
    vec3 pa = abs(vBlP);
    vec3 ed = (0.5 - pa) * vBlS;
    // neighbour-aware: an edge whose neighbouring face is flush against another box is no edge at all
    float ax = pa.x >= pa.y && pa.x >= pa.z ? 0.0 : (pa.y >= pa.z ? 1.0 : 2.0);
    vec3 sg = vec3(vBlP.x >= 0.0 ? 1.0 : 0.0, vBlP.y >= 0.0 ? 1.0 : 0.0, vBlP.z >= 0.0 ? 1.0 : 0.0);
    float e0 = ed.x; float e1 = ed.y; float e2 = ed.z;
    if (blBit(vSeam, 0.0 * 2.0 + sg.x) > 0.5) e0 = 9.0;
    if (blBit(vSeam, 2.0 + sg.y) > 0.5) e1 = 9.0;
    if (blBit(vSeam, 4.0 + sg.z) > 0.5) e2 = 9.0;
    float md = ax < 0.5 ? min(e1, e2) : (ax < 1.5 ? min(e0, e2) : min(e0, e1));
    diffuseColor.rgb *= 1.0 + 0.13 * (1.0 - smoothstep(0.0, 0.06, md));
    diffuseColor.rgb *= 1.0 - 0.06 * step(md, 0.01);
  #endif
}
`
const NORMAL_F = /* glsl */ `
{
  vec3 mapN = texture2D(tNor, vBuv).xyz * 2.0 - 1.0;
  mapN.xy *= uNor * faceDirection;
  normal = blCot(-vViewPosition, normal, vBuv, mapN);
}
`
const ROUGH_F = 'float roughnessFactor = roughness * mix(0.55, 1.0, texture2D(tArm, vBuv).g);'
const AO_F = /* glsl */ `
{
  float ao = mix(1.0, texture2D(tArm, vBuv).r, uAo);
  #ifdef BL_GROUND
    float ct = texture2D(tCon, (vBlW.xz - uConR.xy) / uConR.zw).r;
    ao *= 1.0 - 0.9 * ct;
  #endif
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.directDiffuse *= mix(1.0, ao, 0.6);
}
`

let conTex = null
let conRect = new THREE.Vector4(0, 0, 1, 1)

function worldMaterial(name, set, opts = {}) {
  const color = LOOK.palette[name === 'container' ? 'container' : name] ?? 0xffffff
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, vertexColors: !!opts.trim })
  m.defines = { BL_WORLD: '1', ...(opts.ground ? { BL_GROUND: '1' } : {}), ...(opts.trim ? {} : opts.ground ? {} : { BL_BOX: '1' }) }
  const chunk = THREE.ShaderChunk
  m.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: set.cfg.tile }
    s.uniforms.tDiff = { value: set.diff }
    s.uniforms.tNor = { value: set.nor }
    s.uniforms.tArm = { value: set.arm }
    s.uniforms.tCon = { value: conTex }
    s.uniforms.uMean = { value: set.mean }
    s.uniforms.uContrast = { value: set.cfg.contrast }
    s.uniforms.uNor = { value: set.cfg.nor }
    s.uniforms.uAo = { value: set.cfg.ao }
    s.uniforms.uConR = { value: conRect }
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `${chunk.common}\n${COMMON_V}`)
      .replace('#include <begin_vertex>', `${chunk.begin_vertex}\n${BEGIN_V}`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `${chunk.common}\n${COMMON_F}`)
      .replace('#include <color_fragment>', `${chunk.color_fragment}\n${COLOR_F}`)
      .replace('#include <roughnessmap_fragment>', ROUGH_F)
      .replace('#include <normal_fragment_maps>', NORMAL_F)
      .replace('#include <aomap_fragment>', AO_F)
  }
  m.customProgramCacheKey = () => `bl-world-${opts.ground ? 'g' : opts.trim ? 't' : 'b'}`
  return m
}

/** A face (axis, sign) of box a is "flush" when another box's opposite face lies in the same plane and overlaps it. Bits: axis*2 + (sign>0). */
function seamMasks(boxes) {
  const eps = 1e-3
  return boxes.map((a, i) => {
    let mask = 0
    for (let j = 0; j < boxes.length; j++) {
      if (j === i) continue
      const b = boxes[j]
      for (let ax = 0; ax < 3; ax++) {
        const o1 = (ax + 1) % 3
        const o2 = (ax + 2) % 3
        const ov = (k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) > eps
        if (!ov(o1) || !ov(o2)) continue
        if (Math.abs(a.max[ax] - b.min[ax]) < eps) mask |= 1 << (ax * 2 + 1)
        if (Math.abs(a.min[ax] - b.max[ax]) < eps) mask |= 1 << (ax * 2)
      }
    }
    return mask
  })
}

/** Ground-contact AO: footprints of every box that touches the ground, blurred about 0.5 m; one R8 DataTexture. */
function contactAO(map) {
  const { min, max } = map.bounds
  const cell = 0.1
  const W = Math.ceil((max[0] - min[0]) / cell)
  const H = Math.ceil((max[2] - min[2]) / cell)
  let a = new Float32Array(W * H)
  for (const b of map.boxes) {
    if (b.material === 'water' || b.material === 'glass' || b.min[1] > 0.4) continue
    const x0 = Math.max(0, Math.floor((b.min[0] - min[0]) / cell)), x1 = Math.min(W, Math.ceil((b.max[0] - min[0]) / cell))
    const z0 = Math.max(0, Math.floor((b.min[2] - min[2]) / cell)), z1 = Math.min(H, Math.ceil((b.max[2] - min[2]) / cell))
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) a[z * W + x] = 1
  }
  const blur = (src, r, horiz) => {
    const out = new Float32Array(W * H)
    for (let z = 0; z < H; z++) {
      for (let x = 0; x < W; x++) {
        let s = 0
        for (let k = -r; k <= r; k++) {
          const xx = horiz ? x + k : x
          const zz = horiz ? z : z + k
          if (xx >= 0 && xx < W && zz >= 0 && zz < H) s += src[zz * W + xx]
        }
        out[z * W + x] = s / (2 * r + 1)
      }
    }
    return out
  }
  for (let pass = 0; pass < 2; pass++) a = blur(blur(a, 5, true), 5, false)
  const u8 = new Uint8Array(W * H)
  for (let i = 0; i < a.length; i++) u8[i] = Math.min(255, Math.round(a[i] * 2.2 * 255))
  const t = new THREE.DataTexture(u8, W, H, THREE.RedFormat, THREE.UnsignedByteType)
  t.unpackAlignment = 1
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.generateMipmaps = false
  t.needsUpdate = true
  t.flipY = false
  return { tex: t, rect: new THREE.Vector4(min[0], min[2], W * cell, H * cell), bytes: W * H }
}

function trims(map) {
  const pos = [], nor = [], col = [], idx = []
  const FACES = [
    [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]],
    [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
    [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]],
    [[0, -1, 0], [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]]],
    [[0, 0, 1], [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]]],
    [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]],
  ]
  const c = new THREE.Color()
  let boxes = 0
  const box = (x0, x1, y0, y1, z0, z1, hex) => {
    c.setHex(hex)
    boxes++
    for (const [n, vs] of FACES) {
      const base = pos.length / 3
      for (const v of vs) { pos.push(v[0] ? x1 : x0, v[1] ? y1 : y0, v[2] ? z1 : z0); nor.push(...n); col.push(c.r, c.g, c.b) }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
  }
  const CON = LOOK.palette.concrete
  const FR = 0xcfc8b8 // frame: a little darker than the wall
  const darker = 0x9a9488
  const bar = 0.07
  // window frames + projecting sill, on both faces of the wall, outside the opening
  const frameAlong = (a0, a1, y0, y1, n0, n1, alongX, hex, topY = y1, sill = true) => {
    const out = 0.03
    for (const side of [-1, 1]) {
      const nf = side < 0 ? n0 : n1 // wall face coordinate
      const nlo = side < 0 ? nf - out : nf
      const nhi = side < 0 ? nf : nf + out
      const B = (u0, u1, v0, v1, o = 0) => {
        const lo = side < 0 ? nf - out - o : nf, hi = side < 0 ? nf : nf + out + o
        if (alongX) box(u0, u1, v0, v1, lo, hi, hex)
        else box(lo, hi, v0, v1, u0, u1, hex)
      }
      B(a0 - bar, a0, y0 - bar, topY + bar)
      B(a1, a1 + bar, y0 - bar, topY + bar)
      B(a0 - bar, a1 + bar, topY, topY + bar)
      if (sill) B(a0 - bar, a1 + bar, y0 - bar, y0, 0.02) // sill: 5 cm out in total
      void nlo; void nhi
    }
  }
  for (const b of map.boxes.filter((x) => x.material === 'glass')) {
    const dx = b.max[0] - b.min[0], dz = b.max[2] - b.min[2]
    if (Math.min(dx, dz) > 0.5) continue
    if (dx < dz) frameAlong(b.min[2], b.max[2], b.min[1], b.max[1], b.min[0], b.max[0], false, FR)
    else frameAlong(b.min[0], b.max[0], b.min[1], b.max[1], b.min[2], b.max[2], true, FR)
  }
  for (const bd of map.buildings ?? []) {
    for (const d of bd.doorways ?? []) {
      const dx = d.x1 - d.x0, dz = d.z1 - d.z0
      const topY = 2.4
      if (dz < dx) frameAlong(d.x0, d.x1, 0, topY, d.z0, d.z1, true, FR, topY, false)
      else frameAlong(d.z0, d.z1, 0, topY, d.x0, d.x1, false, FR, topY, false)
    }
  }
  // the door-frame helper above also drew a sill bar on the floor: no, y0 - bar is below the floor and the lower bar is hidden; accepted (prototype)
  // plinth: 0.4 m band, 3 cm out, along every ground-floor wall box (never across a doorway: it follows the box)
  for (const b of map.boxes) {
    if (b.material !== 'concrete' || b.min[1] > 0.01 || b.max[1] < 3.0) continue
    const dx = b.max[0] - b.min[0], dz = b.max[2] - b.min[2]
    if (Math.min(dx, dz) > 0.35 || Math.max(dx, dz) < 1.0) continue
    if (dz < dx) { box(b.min[0], b.max[0], 0, 0.4, b.min[2] - 0.03, b.min[2], darker); box(b.min[0], b.max[0], 0, 0.4, b.max[2], b.max[2] + 0.03, darker) }
    else { box(b.min[0] - 0.03, b.min[0], 0, 0.4, b.min[2], b.max[2], darker); box(b.max[0], b.max[0] + 0.03, 0, 0.4, b.min[2], b.max[2], darker) }
  }
  // roof cornice: a band under the roof edge, 4 cm out (it never rises above the roof slab)
  for (const bd of map.buildings ?? []) {
    const y1 = bd.roofY, y0 = bd.roofY - 0.28, o = 0.045
    box(bd.x0 - o, bd.x1 + o, y0, y1, bd.z0 - o, bd.z0, FR)
    box(bd.x0 - o, bd.x1 + o, y0, y1, bd.z1, bd.z1 + o, FR)
    box(bd.x0 - o, bd.x0, y0, y1, bd.z0, bd.z1, FR)
    box(bd.x1, bd.x1 + o, y0, y1, bd.z0, bd.z1, FR)
  }
  // containers: 8 corner castings (3 cm proud) and 4 locking bars on each short end
  const cdark = 0x5b574f
  for (const b of map.boxes.filter((x) => x.material === 'container')) {
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max
    const cs = 0.17, p = 0.03
    for (const xs of [0, 1]) for (const ys of [0, 1]) for (const zs of [0, 1]) {
      const cx = xs ? x1 - cs : x0, cy = ys ? y1 - 0.12 : y0, cz = zs ? z1 - cs : z0
      box(cx - (xs ? 0 : p), cx + cs + (xs ? p : 0), cy, cy + 0.12, cz - (zs ? 0 : p), cz + cs + (zs ? p : 0), cdark)
    }
    const alongX = x1 - x0 > z1 - z0 // long axis x: short end faces are +-x
    for (const s of [0, 1]) for (let k = 0; k < 4; k++) {
      const f = 0.14 + 0.24 * k
      if (alongX) { const x = s ? x1 : x0 - 0.035; box(x, x + 0.035, y0 + 0.2, y1 - 0.2, z0 + (z1 - z0) * f - 0.02, z0 + (z1 - z0) * f + 0.02, cdark) }
      else { const z = s ? z1 : z0 - 0.035; box(x0 + (x1 - x0) * f - 0.02, x0 + (x1 - x0) * f + 0.02, y0 + 0.2, y1 - 0.2, z, z + 0.035, cdark) }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return { geometry: g, boxes, triangles: idx.length / 3 }
}

/** Swaps the materials of a scene built by the game's buildScene for the textured ones and adds the trims. Collision boxes untouched. */
export function texturize(scene, map, tex, opts = {}) {
  const stats = {}
  const con = contactAO(map)
  conTex = con.tex
  conRect = con.rect
  stats.contactBytes = con.bytes
  const masks = seamMasks(map.boxes)
  const sets = tex.sets
  scene.traverse((o) => {
    if (o.userData.ground) o.material = worldMaterial('ground', sets.ground, { ground: true })
    if (o.isInstancedMesh && sets[o.userData.material]) {
      const name = o.userData.material
      o.material = worldMaterial(name, sets[name])
      const g = o.geometry.clone()
      const arr = new Float32Array(o.count)
      let n = 0
      map.boxes.forEach((b, i) => { if (b.material === name) arr[n++] = masks[i] })
      g.setAttribute('aSeam', new THREE.InstancedBufferAttribute(arr, 1))
      o.geometry = g
    }
    if (o.isDirectionalLight && opts.radius) o.shadow.radius = opts.radius
  })
  const t = trims(map)
  const mesh = new THREE.Mesh(t.geometry, worldMaterial('concrete', sets.concrete, { trim: true }))
  mesh.receiveShadow = true
  mesh.userData.trim = true
  scene.add(mesh)
  stats.trimTriangles = t.triangles
  stats.trimBoxes = t.boxes
  return stats
}
