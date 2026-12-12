// The surface of the soldiers (BL-104, BL-107): ONE patched MeshStandardMaterial per figure, drawn in code like the world of look.ts. A
// four-tone camo per team from the object-space position of the vertex, fabric weave, webbing rows and grain as bump from noise (faded
// out where one pixel covers more than one period), dirt, scuffed and worn edges, roughness and metalness per material kind, baked vertex
// occlusion `bao`, and, on near and first-person figures, fine bumps from five CC0 normal maps (triplanar from the object position).
// Every vertex carries the kind in the attribute `mk` and the occlusion in `bao`. Nothing moves: no time uniform.
import * as THREE from 'three'
import type { Team } from '../sim/state'
import { skyEnvironmentMaterial } from './sky'
import { FIGURE_DETAIL, type FigureDetail, type FigurePack } from './world'

/** The material kinds (the value of the vertex attribute `mk`). 5 was the prototype's skin kind and is not used: a soldier has no skin. 8 is leather (gloves, boots). */
export const MK = { camo: 0, fabric: 1, web: 2, poly: 3, metal: 4, lens: 6, rail: 7, leather: 8 } as const
export type MkName = keyof typeof MK

/** The `uDetail` uniform of a figure material (made by `figureMaterial`, 0 or 1): the one place that reads it out of `userData`. */
export const detailUniform = (m: THREE.Material): { value: number } => m.userData.uDetail as { value: number }

/** The four camo tones of each team (sRGB hex): Meridian grey-green, Ashfall arid tan (the first two moved to keep the carrier readable, BL-98). */
export const CAMO_TOKENS: Record<Team, [number, number, number, number]> = {
  A: [0x666d62, 0x50584e, 0x7d8276, 0x3e443d],
  B: [0x948662, 0x807a4f, 0xa89878, 0x5f5240],
}

/** Roughness and metalness of each kind. */
export const MK_LOOK: Record<MkName, { roughness: number; metalness: number }> = {
  camo: { roughness: 0.92, metalness: 0 },
  fabric: { roughness: 0.92, metalness: 0 },
  web: { roughness: 0.92, metalness: 0 },
  poly: { roughness: 0.62, metalness: 0 },
  metal: { roughness: 0.42, metalness: 0.55 },
  lens: { roughness: 0.08, metalness: 0 },
  rail: { roughness: 0.45, metalness: 0.55 },
  leather: { roughness: 0.78, metalness: 0 },
}

/** One row of molle webbing every 38 mm in y. (Rail teeth are geometry on the guns, BL-99: the shader draws none.) */
export const WEBBING_PERIOD = 0.038

const KINDS = Object.keys(MK) as MkName[]
/** A GLSL chain `k < 0.5 ? a : k < 1.5 ? b : ... : last` that picks one number per kind. */
const pick = (value: (name: MkName) => number): string =>
  KINDS.map((n, i) => (i === KINDS.length - 1 ? value(n).toFixed(2) : `blK < ${(MK[n] + 0.5).toFixed(1)} ? ${value(n).toFixed(2)} : `)).join('')
// (the kinds in `MK` are in ascending order of value, which both this chain and the `if` list of `detailKindGlsl` rely on)

const SHADER_COMMON = /* glsl */ `
varying vec3 vBlO;
varying float vBlK;
varying float vBao;
varying vec3 vBlN;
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
// height field of the surface detail per kind, faded out where a pixel covers more than one period
float blHeight(vec3 p, float k) {
  float fw = length(fwidth(p));
  float h = 0.0;
  if (k < 2.5) { // camo, fabric, web: weave and creases
    float weave = (sin(p.x * 1400.0 + p.y * 1400.0) + sin(p.y * 1400.0 - p.z * 1400.0)) * 0.5;
    h += 0.00012 * weave * (1.0 - smoothstep(0.0008, 0.003, fw));
    h += 0.0035 * bn(p * vec3(9.0, 28.0, 9.0)) * (1.0 - smoothstep(0.01, 0.04, fw));
  }
  if (abs(k - 2.0) < 0.5) { // webbing rows
    float r = fract(p.y / ${WEBBING_PERIOD.toFixed(3)});
    h -= 0.0016 * (1.0 - smoothstep(0.0, 0.18, r)) * (1.0 - smoothstep(0.006, 0.02, fw));
  }
  if (abs(k - 3.0) < 0.5 || abs(k - 4.0) < 0.5) h += 0.0004 * bn(p * 120.0) * (1.0 - smoothstep(0.003, 0.01, fw));
  return h;
}
`

/** A GLSL float literal ("2.0", "3.57"). */
const lit = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n))
const PER = FIGURE_DETAIL.perMetre

/** The sampler uniform and the tile frequency (tiles per metre) of each pack of BL-107's table. */
const PACK_SAMPLER: Record<FigurePack, { sampler: string; perMetre: number }> = {
  stretch_poplin: { sampler: 'tFab', perMetre: PER.fab },
  bi_stretch: { sampler: 'tWeb', perMetre: PER.web },
  weathered_pvc_tank: { sampler: 'tPoly', perMetre: PER.poly },
  fabric_leather_02: { sampler: 'tLea', perMetre: PER.lea },
  blue_metal_plate: { sampler: 'tMet', perMetre: PER.met },
}

/**
 * The two GLSL functions that choose the tile frequency and the sampler of a kind, built from `packOfKind` (default `FIGURE_DETAIL.packOfKind`,
 * BL-107's table), so the table is the one place that says which kind takes its bump from which file. A kind with no pack (the lens) has no bump.
 */
export function detailKindGlsl(packOfKind: Record<MkName, FigurePack | null> = FIGURE_DETAIL.packOfKind): string {
  const pack = (n: MkName): { sampler: string; perMetre: number } | null => {
    const p = packOfKind[n]
    return p ? PACK_SAMPLER[p] : null
  }
  const scale = KINDS.map((n, i) => {
    const v = pack(n) ? lit(pack(n)!.perMetre) : '0.0'
    return i === KINDS.length - 1 ? v : `k < ${(MK[n] + 0.5).toFixed(1)} ? ${v} : `
  }).join('')
  const samples = KINDS.map((n) => `  if (k < ${(MK[n] + 0.5).toFixed(1)}) return ${pack(n) ? `textureGrad(${pack(n)!.sampler}, uv, dx, dy).xyz * 2.0 - 1.0` : 'vec3(0.0, 0.0, 1.0)'};`).join('\n')
  return `float blScale(float k) { return ${scale}; }\nvec3 blSampleK(float k, vec2 uv, vec2 dx, vec2 dy) {\n${samples}\n  return vec3(0.0, 0.0, 1.0);\n}`
}

// BL-107: fine bumps from five normal maps, sampled triplanar from the object-space position at the real tile size of each scan (tiles per metre in
// `FIGURE_DETAIL.perMetre`), with a derivative tangent frame (no tangent attribute) and textureGrad. `uDetail` guards the whole path: a far figure skips every fetch.
const DETAIL_FRAG = /* glsl */ `
uniform sampler2D tFab; uniform sampler2D tWeb; uniform sampler2D tLea; uniform sampler2D tPoly; uniform sampler2D tMet; uniform float uDetail;
${detailKindGlsl()}
vec3 blTbn(vec3 p0, vec3 p1, vec3 N, vec2 st0, vec2 st1, vec3 mapN) {
  vec3 q1p = cross(p1, N); vec3 q0p = cross(N, p0);
  vec3 T = q1p * st0.x + q0p * st1.x; vec3 B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B)); float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  return normalize(mat3(T * sc, B * sc, N) * mapN);
}
vec3 blDetailNormal(vec3 N, float k, vec3 viewPos) {
  float s = blScale(k);
  // every derivative first: s differs per pixel (the lens has no pack), and a derivative after a divergent return is undefined
  vec3 q = vBlO * s; vec3 qx = dFdx(q); vec3 qy = dFdy(q);
  vec3 p0 = dFdx(viewPos); vec3 p1 = dFdy(viewPos);
  if (s <= 0.0) return N;
  vec3 w = pow(abs(normalize(vBlN)), vec3(6.0)); w /= (w.x + w.y + w.z);
  float amp = uDetail * (k > 2.5 && k < 3.5 ? ${lit(FIGURE_DETAIL.strength.poly)} : ${lit(FIGURE_DETAIL.strength.other)});
  vec3 dn = vec3(0.0);
  if (w.x > 0.02) { vec3 m = blSampleK(k, q.zy, qx.zy, qy.zy); m.xy *= amp; dn += w.x * (blTbn(p0, p1, N, qx.zy, qy.zy, m) - N); }
  if (w.y > 0.02) { vec3 m = blSampleK(k, q.xz, qx.xz, qy.xz); m.xy *= amp; dn += w.y * (blTbn(p0, p1, N, qx.xz, qy.xz, m) - N); }
  if (w.z > 0.02) { vec3 m = blSampleK(k, q.xy, qx.xy, qy.xy); m.xy *= amp; dn += w.z * (blTbn(p0, p1, N, qx.xy, qy.xy, m) - N); }
  return normalize(N + dn);
}
`

// Edge wear: on a crease (the screen-space change of the view normal) bare metal shows through on kinds metal and rail (40 % of the way) and polymer lightens (+45 %).
const EDGE_WEAR = /* glsl */ `
{
  float ew = smoothstep(0.035, 0.14, length(fwidth(vNormal)));
  if (blK > 3.5 && blK < 4.5 || blK > 6.5 && blK < 7.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.5, 0.48), 0.4 * ew);
  else if (blK > 2.5 && blK < 3.5) diffuseColor.rgb *= 1.0 + 0.45 * ew;
}
`

// Baked occlusion: indirect light by `bao`, direct light by half of it.
const OCCLUSION = /* glsl */ `reflectedLight.indirectDiffuse *= vBao; reflectedLight.directDiffuse *= mix(1.0, vBao, 0.5); reflectedLight.indirectSpecular *= vBao;`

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
${EDGE_WEAR}`

const ROUGH = /* glsl */ `roughnessFactor = ${pick((n) => MK_LOOK[n].roughness)};`
const METAL = /* glsl */ `metalnessFactor = ${pick((n) => MK_LOOK[n].metalness)};`

/** Stands in for a missing detail map (a failed load, or the flag off): a 1 x 1 flat normal (0.5, 0.5, 1), so the five samplers are always bound and the program is the same. */
let flatNormal: THREE.DataTexture | null = null
const flat = (): THREE.DataTexture => {
  if (!flatNormal) {
    flatNormal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1)
    flatNormal.needsUpdate = true
  }
  return flatNormal
}

/** Patches the standard shader of `material`: it EXTENDS three's own chunks (their text is kept), adds the camo palette of `team` as uniforms and binds the five detail maps. */
function patch(material: THREE.MeshStandardMaterial, team: Team, detail: FigureDetail | null): void {
  const chunk = THREE.ShaderChunk
  material.onBeforeCompile = (shader) => {
    CAMO_TOKENS[team].forEach((hex, i) => (shader.uniforms[`camo${i}`] = { value: new THREE.Color(hex) }))
    shader.uniforms.tFab = { value: detail?.fab ?? flat() }
    shader.uniforms.tWeb = { value: detail?.web ?? flat() }
    shader.uniforms.tLea = { value: detail?.lea ?? flat() }
    shader.uniforms.tPoly = { value: detail?.poly ?? flat() }
    shader.uniforms.tMet = { value: detail?.met ?? flat() }
    shader.uniforms.uDetail = detailUniform(material) // created with the material, so it can be set before the first compile
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${chunk.common}\nattribute float mk;\nattribute float bao;\n${SHADER_COMMON}`)
      .replace('#include <begin_vertex>', `${chunk.begin_vertex}\nvBlO = position; vBlK = mk; vBao = bao; vBlN = normal;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${chunk.common}\n${SHADER_COMMON}\n${FRAG_EXTRA}\n${DETAIL_FRAG}`)
      .replace('#include <color_fragment>', `${chunk.color_fragment}\n${COLOR_EXTRA}`)
      .replace('#include <roughnessmap_fragment>', `${chunk.roughnessmap_fragment}\n${ROUGH}`)
      .replace('#include <metalnessmap_fragment>', `${chunk.metalnessmap_fragment}\n${METAL}`)
      .replace(
        '#include <normal_fragment_maps>',
        `${chunk.normal_fragment_maps}\n{ float hh = blHeight(vBlO, floor(vBlK + 0.5)); normal = blPerturb(-vViewPosition, normal, vec2(dFdx(hh), dFdy(hh)), faceDirection); }\nif (uDetail > 0.0) normal = blDetailNormal(normal, floor(vBlK + 0.5), -vViewPosition);`,
      )
      .replace('#include <aomap_fragment>', `${chunk.aomap_fragment}\n${OCCLUSION}`)
  }
  material.customProgramCacheKey = () => 'bl-figure' // one program for every figure of either team and every gun mesh
}

/**
 * The material of one figure (or the first-person gun): a new one on every call, so each figure can fade on its own. `envMap` may be null.
 * `detail` is the BL-107 normal-map set or null (flat stand-ins are bound, so the program is the same). `material.userData.uDetail` is 0 until
 * the owner of the material sets it (1 on a near or first-person figure that has a set): it exists before the first compile.
 */
export function figureMaterial(team: Team, envMap: THREE.Texture | null, detail: FigureDetail | null = null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMap, envMapIntensity: 0.45 })
  m.userData.uDetail = { value: 0 }
  patch(m, team, detail)
  return m
}

const environments = new WeakMap<THREE.WebGLRenderer, THREE.Texture>()
const targets = new WeakMap<THREE.WebGLRenderer, THREE.WebGLRenderTarget>()

/**
 * A small sky (top, horizon, ground) turned into an environment map by `PMREMGenerator`, so metal and polymer catch a sheen. Built once per
 * renderer; `rebuild` makes a new one (the map lives in a render target that a lost WebGL context takes with it). It is set as `envMap` on
 * the figure and gun materials only: `scene.environment` stays null and the world is unchanged.
 */
export function figureEnvironment(renderer: THREE.WebGLRenderer, rebuild = false, sky: THREE.Texture | null = null): THREE.Texture {
  const old = environments.get(renderer)
  if (old && !rebuild) return old
  const scene = new THREE.Scene()
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(10, 32, 16),
    // BL-108: with the photographed sky the bake reads the same picture as the dome; the gradient below is the fallback
    sky
      ? skyEnvironmentMaterial(sky)
      : new THREE.ShaderMaterial({
          side: THREE.BackSide,
          vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          fragmentShader:
            'varying vec3 d; void main(){ float u = normalize(d).y; vec3 top = vec3(0.18,0.45,0.85); vec3 hor = vec3(0.8,0.9,0.97); vec3 gr = vec3(0.55,0.5,0.4); vec3 c = u > 0.0 ? mix(hor, top, pow(u, 0.6)) : mix(hor, gr, smoothstep(0.0, 0.2, -u)); gl_FragColor = vec4(c, 1.0); }',
        }),
  )
  scene.add(dome)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const target = pmrem.fromScene(scene, 0)
  pmrem.dispose()
  dome.geometry.dispose() // the dome only fed the bake
  ;(dome.material as THREE.Material).dispose()
  targets.get(renderer)?.dispose() // the replaced map's render target
  targets.set(renderer, target)
  environments.set(renderer, target.texture)
  return target.texture
}
