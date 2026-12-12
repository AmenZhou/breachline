// Items 4 and 5: wall kinds (brick, yellow plaster, the game's plaster) assigned per building, the perimeter re-skin (shipping containers on
// Longshore, piers and render on Saltworks) and wear and grime (damp band, rain streaks, corner dirt, stains, rust runs) as shader masks.
// One shader program for every box material (a uniform picks the mode), like the game's 'bl-world-box'.
import * as THREE from 'three'
import { NOISE } from './glsl.js'

const COMMON_V = /* glsl */ `
varying vec3 vBlW;
varying vec3 vBlP;
varying vec3 vBlS;
varying vec2 vBuv;
varying float vSeam;
varying float vAlong;
varying float vUp;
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
vBlW = bwp;
vBlP = transformed;
vec3 bwn = abs(mat3(modelMatrix) * objectNormal);
vec2 buv = bwn.x > 0.5 ? bwp.zy : (bwn.z > 0.5 ? bwp.xy : bwp.xz);
vBuv = buv / uTile;
vAlong = bwn.x > 0.5 ? bwp.z : bwp.x;
vUp = bwn.y > 0.5 ? 1.0 : 0.0;
`
const COMMON_F = /* glsl */ `
varying vec3 vBlW;
varying vec3 vBlP;
varying vec3 vBlS;
varying vec2 vBuv;
varying float vSeam;
varying float vAlong;
varying float vUp;
uniform sampler2D tDiff;
uniform sampler2D tNor;
uniform sampler2D tArm;
uniform vec3 uMean;
uniform vec3 uNorm;
uniform float uContrast;
uniform float uAo;
uniform float uFlatten;
uniform float uMode;      // 0 plain wall, 1 container perimeter, 2 pier perimeter, 3 container
uniform float uGrime;     // 0 off .. 1
uniform float uRust;      // rust runs
uniform float uRoof;      // 1: the top faces are a flat roof
uniform vec3 uCont[4];    // perimeter container colours (linear)
${NOISE}
float hash11(float p) { return fract(sin(p * 12.9898 + 4.1) * 43758.5453); }
vec3 gArm;
`
const COLOR_F = /* glsl */ `
{
  vec3 t = texture2D(tDiff, vBuv).rgb;
  gArm = texture2D(tArm, vBuv).rgb;
  vec3 tx = uFlatten > 0.0 ? t / textureLod(tDiff, vBuv, uFlatten).rgb : t / uMean;
  diffuseColor.rgb *= pow(max(tx, vec3(0.02)), vec3(uContrast)) / uNorm;
  vec3 w = vBlW;
  float a = vAlong;
  float side = 1.0 - vUp;
  float n = 0.6 * vnoise(w.xz * 0.35 + w.y * 0.2) + 0.4 * vnoise(w.xz * 1.9 + w.y * 1.3);
  diffuseColor.rgb *= mix(0.90, 1.08, n);

  // neighbour-aware edge distances (BL-106): an edge next to a flush face is no edge
  vec3 pa = abs(vBlP);
  vec3 ed = (0.5 - pa) * vBlS;
  float ax = (pa.x >= pa.y && pa.x >= pa.z) ? 0.0 : (pa.y >= pa.z ? 1.0 : 2.0);
  vec3 sg = vec3(vBlP.x >= 0.0 ? 1.0 : 0.0, vBlP.y >= 0.0 ? 1.0 : 0.0, vBlP.z >= 0.0 ? 1.0 : 0.0);
  float e0 = ed.x;
  float e1 = ed.y;
  float e2 = ed.z;
  if (blBit(vSeam, sg.x) > 0.5) e0 = 9.0;
  if (blBit(vSeam, 2.0 + sg.y) > 0.5) e1 = 9.0;
  if (blBit(vSeam, 4.0 + sg.z) > 0.5) e2 = 9.0;
  float md = ax < 0.5 ? min(e1, e2) : (ax < 1.5 ? min(e0, e2) : min(e0, e1));
  float vedge = ax < 0.5 ? e2 : (ax > 1.5 ? e0 : 9.0);
  float topDist = (0.5 - vBlP.y) * vBlS.y;

  float G = uGrime;
  float dampK = 1.0;
  vec3 tint = vec3(1.0);

  if (uMode > 0.5 && uMode < 1.5 && side > 0.5) {
    // ---- Longshore perimeter: a wall of stacked shipping containers (12.19 m long, 2.59 m tall, upper tier shifted half a length) ----
    float tier = step(2.59, w.y);
    float u = a / 12.19 + tier * 0.5;
    float id = floor(u) + tier * 13.0 + ax * 5.0;
    float r = hash11(id);
    vec3 pc = r < 0.25 ? uCont[0] : (r < 0.5 ? uCont[1] : (r < 0.75 ? uCont[2] : uCont[3]));
    diffuseColor.rgb *= pc * (0.88 + 0.2 * hash11(id + 3.0));
    float fu = fract(u);
    float du = min(fu, 1.0 - fu) * 12.19;
    float dy = abs(w.y - 2.59);
    float gap = max(1.0 - smoothstep(0.0, 0.025, du), 1.0 - smoothstep(0.0, 0.025, dy));
    diffuseColor.rgb *= 1.0 - 0.7 * gap;
    // corner castings: dark blocks at the panel corners
    float cy = min(abs(w.y - tier * 2.59), abs(w.y - (tier * 2.59 + 2.59)));
    float castm = (1.0 - smoothstep(0.17, 0.19, du)) * (1.0 - smoothstep(0.12, 0.14, cy));
    diffuseColor.rgb *= 1.0 - 0.55 * castm;
    // the door end (right end of each panel): four locking bars
    float de = (1.0 - fu) * 12.19;
    float bars = step(de, 1.3) * step(0.25, de) * step(fract(de * 3.6), 0.28);
    diffuseColor.rgb *= 1.0 - 0.32 * bars * step(0.4, cy);
    // each box has its own wear: a bleached upper band and a rust patch
    float rp = smoothstep(0.62, 0.85, vnoise(vec2(a * 0.9 + id * 3.1, w.y * 1.1)));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.42, 0.25), rp * 0.7);
    dampK = 0.5;
  } else if (uMode > 1.5 && uMode < 2.5 && side > 0.5) {
    // ---- Saltworks perimeter: whitewashed render between piers (5 m), a tar band at the base, a darker cap ----
    float f = fract(a / 5.0);
    float dp = min(f, 1.0 - f) * 5.0;
    float pier = 1.0 - smoothstep(0.26, 0.30, dp);
    float edge = smoothstep(0.30, 0.34, dp) * (1.0 - smoothstep(0.34, 0.40, dp));
    diffuseColor.rgb *= mix(1.0, 0.5, pier);
    diffuseColor.rgb *= 1.0 + 0.10 * edge;
    float tar = 1.0 - smoothstep(0.78 + 0.10 * vnoise(vec2(a * 2.0, 4.0)), 0.92 + 0.12 * vnoise(vec2(a * 3.1, 9.0)), w.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025, 0.024, 0.022), tar * 0.88);
    float cap = smoothstep(5.55, 5.62, w.y);
    diffuseColor.rgb *= mix(1.0, 0.45, cap);
    // salt crust: pale, ragged, up to about 1.8 m
    float crust = (1.0 - smoothstep(1.2 + 0.7 * vnoise(vec2(a * 1.5, 2.0)), 2.0 + 0.5 * vnoise(vec2(a * 2.2, 6.0)), w.y)) * step(0.95, w.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.87, 0.82), crust * 0.45);
    dampK = 0.0;
  } else if (uMode > 2.5 && side > 0.5) {
    // ---- containers: rust runs from the top edge and the sides ----
    float rr = smoothstep(0.5, 0.85, vnoise(vec2(a * 4.0 + vBlW.y * 0.0, w.y * 0.35 + 3.0 * vnoise(vec2(a * 3.0, 1.0)))));
    rr *= (1.0 - smoothstep(0.0, 1.6, topDist)) + 0.25 * (1.0 - smoothstep(0.0, 0.5, w.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.30, 0.16), clamp(rr, 0.0, 1.0) * 0.8 * G);
    diffuseColor.rgb *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.3, vedge)) * G;
    dampK = 0.6;
  }

  // ---- wear and grime ----
  float rag = vnoise(vec2(a * 1.3, 11.0));
  float dampTop = 0.45 + 0.55 * rag + 0.18 * vnoise(vec2(a * 5.0, w.y * 2.0));
  float damp = (1.0 - smoothstep(dampTop - 0.18, dampTop, w.y)) * side;
  float saltLine = smoothstep(dampTop - 0.24, dampTop - 0.08, w.y) * (1.0 - smoothstep(dampTop - 0.08, dampTop + 0.02, w.y)) * side;
  diffuseColor.rgb *= 1.0 - 0.5 * damp * G * dampK;
  diffuseColor.rgb *= 1.0 + 0.10 * saltLine * G * dampK;
  float streak = smoothstep(0.55, 0.9, vnoise(vec2(a * 5.5, w.y * 0.4 + 2.0 * vnoise(vec2(a * 2.0, 5.0))))) * (1.0 - smoothstep(0.0, 2.6, topDist)) * side;
  diffuseColor.rgb *= 1.0 - 0.42 * streak * G * (uMode > 0.5 && uMode < 2.5 ? 0.5 : 1.0);
  float corner = (1.0 - smoothstep(0.0, 0.5, vedge)) * (0.45 + 0.55 * vnoise(vec2(w.y * 2.5, a * 3.7))) * side;
  diffuseColor.rgb *= 1.0 - 0.36 * corner * G;
  float blot = smoothstep(0.52, 0.8, fbm2(vec2(a, w.y) * 0.4 + 3.0));
  diffuseColor.rgb *= 1.0 - 0.28 * blot * G * side;
  // rust runs on walls: thin brown streaks, rare, starting at a random height
  float rs = smoothstep(0.78, 0.92, vnoise(vec2(a * 9.0, w.y * 0.22 + 4.0))) * smoothstep(0.7, 0.9, vnoise(vec2(a * 0.6, 8.0))) * (1.0 - smoothstep(0.0, 3.0, topDist));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.7, 0.4, 0.25), rs * uRust * G * side);

  // edge wear (BL-106)
  diffuseColor.rgb *= 1.0 + 0.13 * (1.0 - smoothstep(0.0, 0.06, md));
  diffuseColor.rgb *= 1.0 - 0.06 * step(md, 0.01);
  // the top of a brick or plaster building is a flat roof, not a wall: grey bitumen, patchy; the top of a perimeter wall and of any slab is dirtier
  if (vUp > 0.5 && uRoof > 0.5) {
    float rl = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(rl) * 0.7 * mix(0.8, 1.2, vnoise(w.xz * 0.5)), 0.85);
  }
  diffuseColor.rgb *= mix(1.0, 0.82, vUp * G);
}
`
const NORMAL_F = /* glsl */ `
{
  // pay-for 2 of the research: the normal map fades out between 20 and 34 m and is not fetched beyond
  float nf = 1.0 - smoothstep(20.0, 34.0, length(vViewPosition));
  if (nf > 0.0) {
    vec3 mapN = texture2D(tNor, vBuv).xyz * 2.0 - 1.0;
    mapN.xy *= faceDirection * nf;
    normal = blCot(-vViewPosition, normal, vBuv, mapN);
  }
}
`
// pay-for 4: the ARM map is fetched once (it was fetched twice, for the roughness and for the occlusion)
const ROUGH_F = 'roughnessFactor *= mix(0.55, 1.0, gArm.g);'
const AO_F = /* glsl */ `
{
  float ao = mix(1.0, gArm.r, uAo);
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.directDiffuse *= mix(1.0, ao, 0.6);
}
`
/** set: { diff, nor, arm, tile, contrast, ao, mean, norm }; flatten: mip level of the self-divide (0: divide by the mean). */
export function wallMaterial(set, { color, mode = 0, grime = 1, rust = 0.25, flatten = 0, containers = [], roof = 0, key = 'bl-pw-box' }) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0 })
  m.defines = { BL_WORLD: '1', BL_BOX: '1' }
  const lin = containers.map((h) => new THREE.Color(h))
  while (lin.length < 4) lin.push(new THREE.Color(0xffffff))
  m.onBeforeCompile = (shader) => {
    const u = shader.uniforms
    u.uTile = { value: set.tile }
    u.tDiff = { value: set.diff }
    u.tNor = { value: set.nor }
    u.tArm = { value: set.arm }
    u.uMean = { value: new THREE.Vector3(...set.mean) }
    u.uNorm = { value: new THREE.Vector3(...set.norm) }
    u.uContrast = { value: set.contrast }
    u.uAo = { value: set.ao }
    u.uFlatten = { value: flatten }
    u.uMode = { value: mode }
    u.uGrime = { value: grime }
    u.uRust = { value: rust }
    u.uRoof = { value: roof }
    u.uCont = { value: lin.map((c) => new THREE.Vector3(c.r, c.g, c.b)) }
    const chunk = THREE.ShaderChunk
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `${chunk.common}\n${COMMON_V}`).replace('#include <begin_vertex>', `${chunk.begin_vertex}\n${BEGIN_V}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${chunk.common}\n${COMMON_F}`)
      .replace('#include <color_fragment>', `${chunk.color_fragment}\n${COLOR_F}`)
      .replace('#include <roughnessmap_fragment>', `${chunk.roughnessmap_fragment}\n${ROUGH_F}`)
      .replace('#include <normal_fragment_maps>', `${chunk.normal_fragment_maps}\n${NORMAL_F}`)
      .replace('#include <aomap_fragment>', `${chunk.aomap_fragment}\n${AO_F}`)
  }
  m.customProgramCacheKey = () => key
  return m
}

// ---- kinds per building --------------------------------------------------------------------------------------------------------

const hash = (i) => { const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x) }
export const WALL_KINDS = ['plain', 'brick', 'plaster']
export const KIND_SEED = 5

/**
 * Which kind each concrete box gets, deterministic: perimeter (touches the bounds edge), else the building whose footprint holds the box centre (kind
 * from hash(id)), else the cluster of touching concrete boxes (kind from hash of its lowest box index).
 */
export function assignKinds(map) {
  const { min, max } = map.bounds
  const boxes = map.boxes
  const conc = boxes.map((b, i) => (b.material === 'concrete' ? i : -1)).filter((i) => i >= 0)
  const parent = new Map(conc.map((i) => [i, i]))
  const find = (i) => { while (parent.get(i) !== i) { parent.set(i, parent.get(parent.get(i))); i = parent.get(i) } return i }
  const touch = (a, b) => [0, 1, 2].every((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) >= -0.01)
  for (let x = 0; x < conc.length; x++) for (let y = x + 1; y < conc.length; y++) if (touch(boxes[conc[x]], boxes[conc[y]])) parent.set(find(conc[y]), find(conc[x]))
  const lowest = new Map()
  for (const i of conc) { const r = find(i); if (!lowest.has(r) || i < lowest.get(r)) lowest.set(r, i) }
  const out = new Map()
  const info = { perimeter: 0, building: {}, cluster: {} }
  for (const i of conc) {
    const b = boxes[i]
    if (b.min[0] <= min[0] + 0.01 || b.max[0] >= max[0] - 0.01 || b.min[2] <= min[2] + 0.01 || b.max[2] >= max[2] - 0.01) { out.set(i, 'perimeter'); info.perimeter++; continue }
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2
    const bd = (map.buildings ?? []).find((q) => cx >= q.x0 - 0.6 && cx <= q.x1 + 0.6 && cz >= q.z0 - 0.6 && cz <= q.z1 + 0.6)
    if (bd) { const k = WALL_KINDS[Math.floor(hash(bd.id + KIND_SEED) * 3)]; out.set(i, k); info.building[bd.id] = k; continue }
    const root = lowest.get(find(i))
    const k = WALL_KINDS[Math.floor(hash(root + KIND_SEED + 40) * 3)]
    out.set(i, k)
    info.cluster[root] = k
  }
  return { kinds: out, info }
}
