// Item 6: ground zones (asphalt streets, worn concrete aprons, the game's cracked earth) in ONE ground mesh (one draw call, one set of fetches per pixel
// chosen by a dynamic branch on a rectangle list), puddles with a sky sheen, weed tint at wall bases, and flat decals (stains, tyre marks, lane paint,
// bay numbers, debris) in one merged mesh at 5 mm.
import * as THREE from 'three'
import { NOISE } from './glsl.js'

// ---- zones (render-only tables, one per map): rect = [x0, z0, x1, z1]; kind 0 = asphalt, 1 = worn concrete apron; the rest is the cracked earth ----------
export const ZONES = {
  longshore: [
    { k: 1, r: [6, 1, 15, 89] }, // the quay apron
    { k: 1, r: [15, 1, 119, 15] }, // north container yard
    { k: 1, r: [15, 75, 119, 89] }, // south container yard
    { k: 0, r: [15, 33, 119, 57] }, // the avenue
    { k: 0, r: [37, 15, 49, 75] }, // cross street 1
    { k: 0, r: [71, 15, 88, 75] }, // cross street 2
  ],
  saltworks: [
    { k: 1, r: [6, 4, 40, 56] }, // the processing yard
    { k: 1, r: [48, 4, 79, 56] }, // the stacking yard
    { k: 0, r: [6, 26, 79, 34] }, // the haul road
    { k: 0, r: [40, 4, 48, 56] }, // cross road
  ],
}

const COMMON_V = /* glsl */ `
varying vec3 vBlW;
`
const BEGIN_V = /* glsl */ `
#ifdef USE_INSTANCING
  vBlW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vBlW = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
`
const COMMON_F = /* glsl */ `
varying vec3 vBlW;
uniform sampler2D tDiff0; uniform sampler2D tNor0; uniform sampler2D tArm0;
uniform sampler2D tDiff1; uniform sampler2D tNor1; uniform sampler2D tArm1;
uniform sampler2D tDiff2; uniform sampler2D tNor2; uniform sampler2D tArm2;
uniform vec3 uMean0; uniform vec3 uNorm0; uniform vec3 uMean1; uniform vec3 uNorm1; uniform vec3 uMean2; uniform vec3 uNorm2;
uniform vec3 uPal0; uniform vec3 uPal1; uniform vec3 uPal2;
uniform vec3 uCt;   // contrast per zone
uniform vec3 uTl;   // tile per zone
uniform vec3 uAo3;
uniform sampler2D tCon;
uniform vec4 uConR;
uniform float uConS;
uniform vec4 uZone[16];
uniform float uZk[16];
uniform int uZn;
uniform float uPuddles;
uniform vec3 uSkyRefl;
float gZone; vec2 gUv; vec2 gDx; vec2 gDy; float gPud; float gCt; float gAo; vec3 gArm;
${NOISE}
`
const COLOR_F = /* glsl */ `
{
  vec3 w = vBlW;
  float zk = -1.0;
  float dIn = 100.0;
  #ifndef SKIP_ZONES
  for (int i = 0; i < 16; i++) {
    if (i >= uZn) break;
    vec4 r = uZone[i];
    if (w.x > r.x && w.x < r.z && w.z > r.y && w.z < r.w) { zk = uZk[i]; dIn = min(min(w.x - r.x, r.z - w.x), min(w.z - r.y, r.w - w.z)); }
  }
  #endif
  gZone = zk;
  float tl = zk < -0.5 ? uTl.x : (zk < 0.5 ? uTl.y : uTl.z);
  vec2 uv = w.xz / tl;
  gUv = uv;
  gDx = dFdx(uv);
  gDy = dFdy(uv);
  // one set per pixel (a dynamic branch on the zone); the colour, and the arm map once (roughness and occlusion share it)
  vec3 tx;
  vec3 pal;
  if (zk < -0.5) {
    tx = pow(max(texture2D(tDiff0, uv).rgb / uMean0, vec3(0.02)), vec3(uCt.x)) / uNorm0; pal = uPal0; gArm = texture2D(tArm0, uv).rgb; gAo = uAo3.x;
  } else if (zk < 0.5) {
    tx = pow(max(texture2D(tDiff1, uv).rgb / uMean1, vec3(0.02)), vec3(uCt.y)) / uNorm1; pal = uPal1; gArm = texture2D(tArm1, uv).rgb; gAo = uAo3.y;
  } else {
    tx = pow(max(texture2D(tDiff2, uv).rgb / uMean2, vec3(0.02)), vec3(uCt.z)) / uNorm2; pal = uPal2; gArm = texture2D(tArm2, uv).rgb; gAo = uAo3.z;
  }
  diffuseColor.rgb = pal * tx;
  float ct = texture2D(tCon, (w.xz - uConR.xy) / uConR.zw).r;
  gCt = ct;
  #ifndef SKIP_MOTTLE
  float n = 0.6 * vnoise(w.xz * 0.35) + 0.4 * vnoise(w.xz * 1.9);
  diffuseColor.rgb *= mix(0.90, 1.08, n) * mix(0.84, 1.12, vnoise(w.xz * 0.09));
  #endif
  gPud = 0.0;
  if (zk > -0.5) {
    // a hard zone: a second, larger blotch breaks the tile repeat; a kerb line at the zone edge (not at a wall); dust spilling over the edge
    #ifndef SKIP_BLOTCH
    diffuseColor.rgb *= mix(0.86, 1.10, vnoise(w.xz * 0.23 + 11.0));
    #endif
    float away = 1.0 - clamp(ct * 2.0, 0.0, 1.0);
    float kerb = (1.0 - smoothstep(0.0, 0.05, abs(dIn - 0.07))) * away;
    diffuseColor.rgb *= 1.0 + 0.55 * kerb;
    #ifndef SKIP_DUST
    if (dIn < 0.7) {
      float dust = (1.0 - smoothstep(0.0, 0.7, dIn)) * smoothstep(0.35, 0.8, vnoise(w.xz * 3.1)) * away;
      diffuseColor.rgb = mix(diffuseColor.rgb, uPal0 * 0.85, dust * 0.55);
    }
    #endif
    // puddles on the hard zones, away from the walls
    #ifndef SKIP_PUDDLE
    if (uPuddles > 0.0 && ct < 0.33) {
      float pm = fbm2(w.xz * 0.21 + 4.0) * 0.75 + 0.25 * vnoise(w.xz * 0.9);
      gPud = smoothstep(0.76, 0.79, pm) * (1.0 - clamp(ct * 3.0, 0.0, 1.0));
      diffuseColor.rgb *= mix(1.0, 0.5, gPud);
    }
    #endif
  } else if (ct > 0.25) {
    // weeds: a dry yellow-green tint where the contact value is high on the earth, in ragged patches at the wall base
    float wd = smoothstep(0.25, 0.8, ct) * smoothstep(0.45, 0.7, vnoise(w.xz * 6.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.17, 0.06) * 1.2, wd * 0.8);
  }
}
`
const ROUGH_F = 'roughnessFactor = mix(roughnessFactor * mix(0.55, 1.0, gArm.g), 0.06, gPud);'
const NORMAL_F = /* glsl */ `
{
  // the normal map fades out between 20 and 34 m and is not fetched beyond; a puddle is flat
  float nf = (1.0 - smoothstep(20.0, 34.0, length(vViewPosition))) * (1.0 - 0.92 * gPud);
  if (nf > 0.0) {
    vec3 mapN = gZone < -0.5 ? texture2D(tNor0, gUv).xyz : (gZone < 0.5 ? texture2D(tNor1, gUv).xyz : texture2D(tNor2, gUv).xyz);
    mapN = mapN * 2.0 - 1.0;
    mapN.xy *= faceDirection * nf;
    normal = blCot(-vViewPosition, normal, gUv, mapN);
  }
}
`
const EMISSIVE_F = /* glsl */ `
if (gPud > 0.0) {
  float fres = 0.06 + 0.9 * pow(1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0), 4.0);
  totalEmissiveRadiance += uSkyRefl * fres * gPud * 0.45;
}
`
const AO_F = /* glsl */ `
{
  float ao = mix(1.0, gArm.r, gAo);
  ao *= 1.0 - uConS * gCt;
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.directDiffuse *= mix(1.0, ao, 0.6);
}
`

/**
 * earth: the game's ground set (WORLD.materials.ground constants), asphalt and apron: new sets. zones: the table above for this map.
 * puddles 0 or 1 switches the puddle sheen.
 */
export function groundMaterial({ earth, asphalt, apron, contact, zones, palettes, puddles = 1, skyRefl, skip = [] }) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 })
  m.defines = { BL_WORLD: '1', BL_GROUND: '1', ...Object.fromEntries(skip.map((k) => [`SKIP_${k.toUpperCase()}`, '1'])) }
  m.onBeforeCompile = (shader) => {
    const u = shader.uniforms
    const set = [earth, asphalt, apron]
    set.forEach((s, i) => { u[`tDiff${i}`] = { value: s.diff }; u[`tNor${i}`] = { value: s.nor }; u[`tArm${i}`] = { value: s.arm } })
    u.uMean0 = { value: new THREE.Vector3(...earth.mean) }; u.uNorm0 = { value: new THREE.Vector3(...earth.norm) }
    u.uMean1 = { value: new THREE.Vector3(...asphalt.mean) }; u.uNorm1 = { value: new THREE.Vector3(...asphalt.norm) }
    u.uMean2 = { value: new THREE.Vector3(...apron.mean) }; u.uNorm2 = { value: new THREE.Vector3(...apron.norm) }
    u.uPal0 = { value: new THREE.Color(palettes[0]) }; u.uPal1 = { value: new THREE.Color(palettes[1]) }; u.uPal2 = { value: new THREE.Color(palettes[2]) }
    u.uCt = { value: new THREE.Vector3(earth.contrast, asphalt.contrast, apron.contrast) }
    u.uTl = { value: new THREE.Vector3(earth.tile, asphalt.tile, apron.tile) }
    u.uAo3 = { value: new THREE.Vector3(earth.ao, asphalt.ao, apron.ao) }
    u.tCon = { value: contact.texture }
    u.uConR = { value: new THREE.Vector4(...contact.rect) }
    u.uConS = { value: 0.9 }
    u.uZn = { value: zones.length }
    u.uZone = { value: Array.from({ length: 16 }, (_, i) => new THREE.Vector4(...(zones[i]?.r ?? [0, 0, 0, 0]))) }
    u.uZk = { value: Array.from({ length: 16 }, (_, i) => zones[i]?.k ?? 0) }
    u.uPuddles = { value: puddles }
    u.uSkyRefl = { value: new THREE.Color(skyRefl) }
    const chunk = THREE.ShaderChunk
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `${chunk.common}\n${COMMON_V}`).replace('#include <begin_vertex>', `${chunk.begin_vertex}\n${BEGIN_V}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${chunk.common}\n${COMMON_F}`)
      .replace('#include <color_fragment>', `${chunk.color_fragment}\n${COLOR_F}`)
      .replace('#include <roughnessmap_fragment>', `${chunk.roughnessmap_fragment}\n${ROUGH_F}`)
      .replace('#include <normal_fragment_maps>', `${chunk.normal_fragment_maps}\n${NORMAL_F}`)
      .replace('#include <emissivemap_fragment>', `${chunk.emissivemap_fragment}\n${EMISSIVE_F}`)
      .replace('#include <aomap_fragment>', `${chunk.aomap_fragment}\n${AO_F}`)
    if (skip.includes('grad')) shader.fragmentShader = shader.fragmentShader.replace(/textureGrad\((\w+), (\w+), (\w+), (\w+)\)/g, 'texture2D($1, $2)')
  }
  m.customProgramCacheKey = () => 'bl-pw-ground'
  return m
}

// ---- decals ------------------------------------------------------------------------------------------------------------------------

// seeded random
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }

/** The atlas: 1024 x 512 RGBA8 drawn on a 2D canvas (no download). Cells (px): see ATLAS. White RGB with alpha for the stains, vertex colour tints. */
export const ATLAS = {
  solid: [0, 0, 32, 32],
  stain: [[32, 0, 224, 224], [256, 0, 224, 224], [480, 0, 224, 224]],
  tyre: [32, 240, 480, 64],
  hazard: [512, 240, 256, 48],
  digit: Array.from({ length: 10 }, (_, i) => [704 + (i % 5) * 64, 0 + Math.floor(i / 5) * 112, 56, 104]),
  debris: [[0, 330, 64, 64], [72, 330, 64, 64], [144, 330, 64, 64], [216, 330, 64, 64]],
  arrow: [288, 330, 96, 128],
}
export function makeAtlas() {
  const c = document.createElement('canvas')
  c.width = 1024; c.height = 512
  const g = c.getContext('2d')
  g.clearRect(0, 0, 1024, 512)
  const R = rng(7)
  g.fillStyle = '#fff'
  g.fillRect(...ATLAS.solid)
  // stains: overlapping soft blobs, an irregular edge
  for (const [x, y, w, h] of ATLAS.stain) {
    for (let k = 0; k < 26; k++) {
      const px = x + w / 2 + (R() - 0.5) * w * 0.55, py = y + h / 2 + (R() - 0.5) * h * 0.55
      const rad = (0.12 + R() * 0.28) * w * 0.5
      const gr = g.createRadialGradient(px, py, 0, px, py, rad)
      gr.addColorStop(0, `rgba(255,255,255,${0.25 + R() * 0.3})`)
      gr.addColorStop(0.6, 'rgba(255,255,255,0.12)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr
      g.beginPath(); g.arc(px, py, rad, 0, 7); g.fill()
    }
  }
  // tyre marks: two dark tracks, ragged, fading at both ends
  {
    const [x, y, w, h] = ATLAS.tyre
    for (const off of [0.28, 0.72]) {
      let wob = 0, amp = 0.8
      for (let i = 0; i < w; i += 1) {
        const f = Math.min(1, i / 70, (w - i) / 70)
        wob += (R() - 0.5) * 0.25; amp += (R() - 0.5) * 0.06
        const a = Math.max(0, Math.min(1, 0.55 * f * (0.7 + 0.3 * Math.sin(i * 0.045 + off * 9)) * Math.max(0.3, Math.min(1.2, amp))))
        g.fillStyle = `rgba(255,255,255,${a})`
        g.fillRect(x + i, y + h * off - 5 + wob, 1, 10)
      }
    }
  }
  // hazard stripes: yellow bands are white here, black ones transparent; the vertex colour makes them yellow
  {
    const [x, y, w, h] = ATLAS.hazard
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip()
    g.fillStyle = '#fff'
    for (let i = -h; i < w + h; i += 40) { g.beginPath(); g.moveTo(x + i, y + h); g.lineTo(x + i + 20, y + h); g.lineTo(x + i + 20 + h, y); g.lineTo(x + i + h, y); g.fill() }
    g.restore()
  }
  // painted numerals: seven-segment, no font
  const SEG = ['1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011']
  ATLAS.digit.forEach(([x, y, w, h], d) => {
    const t = 9, p = 4
    const bar = [[p, p, w - 2 * p, t], [p, p, t, h / 2 - p], [w - p - t, p, t, h / 2 - p], [p, h / 2 - t / 2, w - 2 * p, t], [p, h / 2, t, h / 2 - p], [w - p - t, h / 2, t, h / 2 - p], [p, h - p - t, w - 2 * p, t]]
    // segment order: top, upper-left, upper-right, middle, lower-left, lower-right, bottom
    const bits = SEG[d].split('')
    g.fillStyle = '#fff'
    bar.forEach((r, i) => { if (bits[[0, 1, 2, 3, 4, 5, 6][i]] === '1') g.fillRect(x + r[0], y + r[1], r[2], r[3]) })
  })
  // debris: a scrap of paper, a leaf, a crumpled rag, a plastic strip
  ATLAS.debris.forEach(([x, y, w, h], i) => {
    g.fillStyle = '#fff'
    g.beginPath()
    const pts = i === 0 ? [[8, 14], [52, 8], [56, 44], [14, 52]] : i === 1 ? [[32, 4], [52, 24], [36, 58], [10, 30]] : i === 2 ? [[10, 20], [30, 8], [56, 22], [50, 50], [24, 56], [8, 40]] : [[4, 28], [58, 22], [60, 34], [6, 40]]
    pts.forEach(([px, py], k) => (k ? g.lineTo(x + px, y + py) : g.moveTo(x + px, y + py)))
    g.closePath(); g.fill()
  })
  // a painted arrow
  {
    const [x, y, w, h] = ATLAS.arrow
    g.fillStyle = '#fff'
    g.beginPath(); g.moveTo(x + w / 2, y + 4); g.lineTo(x + w - 6, y + 52); g.lineTo(x + w / 2 + 12, y + 52); g.lineTo(x + w / 2 + 12, y + h - 4); g.lineTo(x + w / 2 - 12, y + h - 4); g.lineTo(x + w / 2 - 12, y + 52); g.lineTo(x + 6, y + 52); g.closePath(); g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.anisotropy = 1
  return t
}

const uvOf = ([x, y, w, h]) => [x / 1024, 1 - (y + h) / 512, (x + w) / 1024, 1 - y / 512]

/**
 * Builds the decal list for a map and the merged mesh. A decal is a flat quad 5 mm above the ground, never over a box footprint (any box that
 * reaches below 0.2 m) nor inside a building. Deterministic (seeded).
 */
export function buildDecals(map, mapName, atlas) {
  const { min, max } = map.bounds
  const zones = ZONES[mapName]
  const R = rng(mapName === 'longshore' ? 101 : 202)
  const foot = map.boxes.filter((b) => b.min[1] < 0.2 && b.material !== 'water').map((b) => [b.min[0], b.min[2], b.max[0], b.max[2]])
  const blds = (map.buildings ?? []).map((b) => [b.x0, b.z0, b.x1, b.z1])
  const free = (x, z, r) => {
    if (x - r < min[0] + 1.2 || x + r > max[0] - 1.2 || z - r < min[2] + 1.2 || z + r > max[2] - 1.2) return false
    for (const [x0, z0, x1, z1] of foot) if (x + r > x0 - 0.3 && x - r < x1 + 0.3 && z + r > z0 - 0.3 && z - r < z1 + 0.3) return false
    for (const [x0, z0, x1, z1] of blds) if (x + r > x0 && x - r < x1 && z + r > z0 && z - r < z1) return false
    return true
  }
  const zoneAt = (x, z) => { let k = -1; for (const q of zones) if (x > q.r[0] && x < q.r[2] && z > q.r[1] && z < q.r[3]) k = q.k; return k }
  const pos = [], uv = [], col = [], idx = []
  const quad = (cx, cz, hw, hd, yaw, cell, rgba, y = 0.005) => {
    const [u0, v0, u1, v1] = uvOf(cell)
    const base = pos.length / 3
    const c = Math.cos(yaw), s = Math.sin(yaw)
    for (const [lx, lz, u, v] of [[-hw, -hd, u0, v1], [-hw, hd, u0, v0], [hw, hd, u1, v0], [hw, -hd, u1, v1]]) {
      pos.push(cx + lx * c + lz * s, y, cz - lx * s + lz * c)
      uv.push(u, v)
      col.push(...rgba)
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const placed = { stain: 0, tyre: 0, lane: 0, bay: 0, debris: 0, hazard: 0 }
  // oil and grime stains on the hard zones
  for (let i = 0, tries = 0; i < 110 && tries < 4000; tries++) {
    const x = min[0] + R() * (max[0] - min[0]), z = min[2] + R() * (max[2] - min[2])
    const k = zoneAt(x, z)
    if (k < 0 && R() < 0.8) continue
    const r = 0.3 + R() * 0.7
    if (!free(x, z, r)) continue
    const a = 0.5 + R() * 0.4
    quad(x, z, r, r, R() * 6.28, ATLAS.stain[Math.floor(R() * 3)], R() < 0.3 ? [0.28, 0.16, 0.08, a * 0.8] : [0.03, 0.03, 0.035, a])
    i++; placed.stain++
  }
  // tyre marks along the streets
  for (const q of zones.filter((z) => z.k === 0)) {
    const alongX = q.r[2] - q.r[0] > q.r[3] - q.r[1]
    const n = Math.round(((alongX ? q.r[2] - q.r[0] : q.r[3] - q.r[1]) / 14))
    for (let i = 0; i < n; i++) {
      const t = (i + 0.3 + R() * 0.4) / n
      const lane = 0.2 + R() * 0.6
      const x = alongX ? q.r[0] + t * (q.r[2] - q.r[0]) : q.r[0] + lane * (q.r[2] - q.r[0])
      const z = alongX ? q.r[1] + lane * (q.r[3] - q.r[1]) : q.r[1] + t * (q.r[3] - q.r[1])
      const len = 4 + R() * 4
      if (!free(x, z, len / 2)) continue
      quad(x, z, len / 2, 0.75, alongX ? 0 : Math.PI / 2, ATLAS.tyre, [0.02, 0.02, 0.02, 0.5 + R() * 0.3])
      placed.tyre++
    }
  }
  // lane paint: a dashed centre line down the long street, a stop bar at each cross street
  {
    const av = zones.filter((z) => z.k === 0)[0]
    const alongX = av.r[2] - av.r[0] > av.r[3] - av.r[1]
    const c = alongX ? (av.r[1] + av.r[3]) / 2 : (av.r[0] + av.r[2]) / 2
    const a0 = (alongX ? av.r[0] : av.r[1]) + 3, a1 = (alongX ? av.r[2] : av.r[3]) - 3
    for (let a = a0; a < a1; a += 5) {
      const x = alongX ? a + 1.25 : c, z = alongX ? c : a + 1.25
      if (!free(x, z, 1.3)) continue
      quad(x, z, 1.25, 0.08, alongX ? 0 : Math.PI / 2, ATLAS.solid, [0.78, 0.66, 0.16, 0.9])
      placed.lane++
    }
  }
  // bay numbers on the aprons: two digits and a painted rectangle edge
  for (const q of zones.filter((z) => z.k === 1)) {
    const n = Math.round(((q.r[2] - q.r[0]) * (q.r[3] - q.r[1])) / 150)
    for (let i = 0; i < n; i++) {
      const x = q.r[0] + 2 + R() * (q.r[2] - q.r[0] - 4), z = q.r[1] + 2 + R() * (q.r[3] - q.r[1] - 4)
      if (!free(x, z, 1.4)) continue
      const num = 1 + Math.floor(R() * 29)
      const d1 = Math.floor(num / 10), d2 = num % 10
      const yaw = R() < 0.5 ? 0 : Math.PI / 2
      const s = 0.55
      const ox = Math.cos(yaw) * 0.4, oz = -Math.sin(yaw) * 0.4
      if (d1) quad(x - ox, z - oz, 0.25 * s * 1.1, 0.45 * s * 1.1, yaw, ATLAS.digit[d1], [0.85, 0.85, 0.8, 0.85])
      quad(x + ox * (d1 ? 1 : 0), z + oz * (d1 ? 1 : 0), 0.25 * s * 1.1, 0.45 * s * 1.1, yaw, ATLAS.digit[d2], [0.85, 0.85, 0.8, 0.85])
      placed.bay++
    }
  }
  // flat debris: scraps everywhere, more near the walls
  for (let i = 0, tries = 0; i < 140 && tries < 3000; tries++) {
    const x = min[0] + R() * (max[0] - min[0]), z = min[2] + R() * (max[2] - min[2])
    if (!free(x, z, 0.2)) continue
    const k = Math.floor(R() * 4)
    const palette = [[0.38, 0.36, 0.31], [0.18, 0.15, 0.06], [0.22, 0.21, 0.19], [0.25, 0.28, 0.29]][k]
    quad(x, z, 0.1 + R() * 0.12, 0.1 + R() * 0.12, R() * 6.28, ATLAS.debris[k], [...palette, 0.9])
    i++; placed.debris++
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4))
  g.setIndex(idx)
  const mat = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  const mesh = new THREE.Mesh(g, mat)
  mesh.receiveShadow = true
  mesh.castShadow = false
  mesh.renderOrder = 1
  mesh.name = 'decals'
  return { mesh, placed, tris: idx.length / 3 }
}
