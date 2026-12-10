// Photo-scan textures for the world (BL-105): the numbers (`WORLD`), the loader of the 15 CC0 files, and the one shader patch of the
// MeshStandardMaterial that draws them (box-projected UVs from the world position, a colour factor with mean 1, a normal map, the roughness and
// ambient occlusion of the ARM map). Drawing only: nothing here touches the sim or a map box. This is the one place in src/render that may
// load an image (BL-13). The look keeps BL-102's palette: `material.color` is the palette colour and the texture only multiplies it.
import * as THREE from 'three'
import { LOOK } from './look'
import type { MkName } from './surface'

export type WorldMaterial = 'concrete' | 'container' | 'metal' | 'wood' | 'ground'
export type WorldTextures = Record<WorldMaterial, { diff: THREE.Texture; nor: THREE.Texture; arm: THREE.Texture }>
/** A test (or a page) can pass its own loader and limit, so loading needs no network and no clock (BL-105 "Loading"). */
export type LoadOptions = { loader?: (url: string) => Promise<THREE.Texture>; timeoutMs?: number }

const V = (a: number, b: number, c: number): [number, number, number] => [a, b, c]

/** Every number of BL-105 and BL-106. `mean` is the linear mean of the diffuse map, `norm` the mean of pow(t / mean, contrast) (1 with the flatten). */
export const WORLD = {
  /** A code constant, not a switch: false is the frame-rate fallback, the plain BL-102 look is drawn. */
  enabled: true,
  loadTimeoutMs: 10_000,
  /** Set on every texture; three clamps it to the device's maximum when it uploads the texture. */
  anisotropy: 8,
  /** Files are relative to the page (no leading slash, no `public/`): Vite serves public/textures/x at /textures/x. */
  folder: 'textures/world',
  materials: {
    concrete: {
      pack: 'plastered_wall_04', tile: 3.2, contrast: 1.5, ao: 0.9, flatten: 5, mean: V(0.26636, 0.2554, 0.24444), norm: V(1.0, 1.0, 1.0),
      files: { diff: 'plastered_wall_04_diff_1k.jpg', nor: 'plastered_wall_04_nor_gl_1k.jpg', arm: 'plastered_wall_04_arm_1k.jpg' },
    },
    container: {
      pack: 'corrugated_iron_03', tile: 2.0, contrast: 1.6, ao: 0.8, flatten: 0, mean: V(0.1521, 0.18247, 0.18158), norm: V(1.009, 1.0032, 1.0023),
      files: { diff: 'corrugated_iron_03_diff_1k.jpg', nor: 'corrugated_iron_03_nor_gl_1k.jpg', arm: 'corrugated_iron_03_arm_1k.jpg' },
    },
    metal: {
      pack: 'blue_metal_plate', tile: 2.5, contrast: 1.5, ao: 0.8, flatten: 0, mean: V(0.02339, 0.04937, 0.07362), norm: V(1.0748, 1.0203, 1.0107),
      files: { diff: 'blue_metal_plate_diff_1k.jpg', nor: 'blue_metal_plate_nor_gl_1k.jpg', arm: 'blue_metal_plate_arm_1k.jpg' },
    },
    wood: {
      pack: 'wood_planks_grey', tile: 1.5, contrast: 1.8, ao: 0.8, flatten: 0, mean: V(0.06371, 0.06067, 0.0531), norm: V(1.0975, 1.1009, 1.1174),
      files: { diff: 'wood_planks_grey_diff_1k.jpg', nor: 'wood_planks_grey_nor_gl_1k.jpg', arm: 'wood_planks_grey_arm_1k.jpg' },
    },
    ground: {
      pack: 'dry_ground_01', tile: 4.0, contrast: 1.1, ao: 0.7, flatten: 5, mean: V(0.23879, 0.19997, 0.14764), norm: V(1.0048, 1.0048, 1.0047),
      files: { diff: 'dry_ground_01_diff_1k.jpg', nor: 'dry_ground_01_nor_gl_1k.jpg', arm: 'dry_ground_01_arm_1k.jpg' },
    },
  },
  /** BL-106: building detail. */
  detail: {
    /** Two faces are flush when their planes are closer than this (m) and they overlap by more than this along both other axes. */
    seamEpsilon: 1e-3,
    contact: { cell: 0.1, maxMinY: 0.4, radiusCells: 5, rounds: 2, gain: 2.2, strength: 0.9 },
    window: { maxThin: 0.5, bar: 0.07, out: 0.03, sillExtra: 0.02, colour: 0xcfc8b8 },
    door: { top: 2.4, colour: 0xcfc8b8 },
    plinth: { height: 0.4, out: 0.03, maxMinY: 0.01, minMaxY: 3.0, maxThin: 0.35, minLong: 1.0, colour: 0x9a9488 },
    cornice: { height: 0.28, out: 0.045, colour: 0xcfc8b8 },
    container: { casting: [0.17, 0.12, 0.17] as [number, number, number], castingOut: 0.03, barWide: 0.04, barOut: 0.035, barInset: 0.2, barAt: [0.14, 0.38, 0.62, 0.86], colour: 0x5b574f },
    /** The stair runs' clear volume reaches this far above `yTop`; the tolerance of the placement rules. */
    flightClear: 1.8,
    tolerance: 1e-4,
  },
}

export const WORLD_MATERIALS = Object.keys(WORLD.materials) as WorldMaterial[]
const MAPS = ['diff', 'nor', 'arm'] as const

// ---- loading ------------------------------------------------------------------------------------------------------------------

/** One table from file path to texture, so a file used twice (BL-107's fifth figure file) is fetched and uploaded once. */
const cache = new Map<string, Promise<THREE.Texture>>()
/** The textures that have arrived, by file, and the files of a set that a load handed out: a later failed load frees the first, never the second (the metal plate is in both sets). */
const arrived = new Map<string, THREE.Texture>()
const held = new Set<string>()

/** Empties the table (every test that loads calls this in `beforeEach`). A promise that rejected is removed when it does. */
export function resetTextureCache(): void {
  cache.clear()
  arrived.clear()
  held.clear()
}

/** The default loader: relative URLs are resolved against the page, so the dev server, `vite preview` and the browser tests agree. */
const defaultLoader = (url: string): Promise<THREE.Texture> => new THREE.TextureLoader().loadAsync(new URL(url, document.baseURI).href)

function configure(texture: THREE.Texture, srgb: boolean): THREE.Texture {
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = WORLD.anisotropy
  return texture
}

function loadFile(path: string, srgb: boolean, loader: (url: string) => Promise<THREE.Texture>): Promise<THREE.Texture> {
  let promise = cache.get(path)
  if (!promise) {
    const p: Promise<THREE.Texture> = loader(path).then((t) => {
      const c = configure(t, srgb)
      arrived.set(path, c)
      return c
    })
    p.catch(() => {
      if (cache.get(path) === p) cache.delete(path)
    })
    cache.set(path, p)
    promise = p
  }
  return promise
}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error(`no answer after ${ms} ms`), { name: 'TimeoutError' })), ms)
    promise.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    )
  })
}

/**
 * Waits for `jobs` within the limit. A file that never answered is still pending in the table and must not be waited for again (a rejected one has
 * left it by itself). When the call fails, the plain look is drawn, so the files that did arrive and that no returned set holds are disposed and
 * leave the table; the ones a set holds stay (one Texture for both loaders). Files that answer after the failure stay in the table unused (ceiling).
 */
async function loadAll(jobs: { path: string; srgb: boolean }[], loader: (url: string) => Promise<THREE.Texture>, timeoutMs: number, what: string): Promise<THREE.Texture[] | null> {
  try {
    const all = await within(Promise.all(jobs.map((j) => loadFile(j.path, j.srgb, loader))), timeoutMs)
    for (const j of jobs) held.add(j.path)
    return all
  } catch (e) {
    const timedOut = e instanceof Error && e.name === 'TimeoutError'
    for (const j of jobs) {
      const t = arrived.get(j.path)
      if (!t) {
        if (timedOut) cache.delete(j.path)
      } else if (!held.has(j.path)) {
        cache.delete(j.path)
        arrived.delete(j.path)
        t.dispose()
      }
    }
    // the default loader rejects with the image's error event, not an Error
    console.warn(`${what} not loaded, the plain look is drawn: ${e instanceof Error ? e.message : 'a file failed to load'}`)
    return null
  }
}

/**
 * Loads the 15 files in parallel. Resolves `null` without a request or a warning when `WORLD.enabled` is false, and after one `console.warn`
 * when a file fails or the limit passes; never throws. The game then draws BL-102's procedural look.
 */
export async function loadWorldTextures(opts: LoadOptions = {}): Promise<WorldTextures | null> {
  if (!WORLD.enabled) return null
  const jobs = WORLD_MATERIALS.flatMap((m) => MAPS.map((k) => ({ path: `${WORLD.folder}/${WORLD.materials[m].pack}/${WORLD.materials[m].files[k]}`, srgb: k === 'diff' })))
  const all = await loadAll(jobs, opts.loader ?? defaultLoader, opts.timeoutMs ?? WORLD.loadTimeoutMs, 'world textures')
  if (!all) return null
  return Object.fromEntries(WORLD_MATERIALS.map((m, i) => [m, { diff: all[i * 3]!, nor: all[i * 3 + 1]!, arm: all[i * 3 + 2]! }])) as WorldTextures
}

// ---- the figure detail normal maps (BL-107) ---------------------------------------------------------------------------------------

/** The five detail normal maps of the figure shader: camo and fabric, web, leather, poly and the shared metal plate (the names of the prototype). */
export type FigureDetail = { fab: THREE.Texture; web: THREE.Texture; lea: THREE.Texture; poly: THREE.Texture; met: THREE.Texture }
/** Under `textures/`; the fifth is BL-105's own file, so there is one copy on disk and one `Texture` in the table. */
const FIGURE_FILES: Record<keyof FigureDetail, string> = {
  fab: 'figures/stretch_poplin/stretch_poplin_nor_gl_1k.jpg',
  web: 'figures/bi_stretch/bi_stretch_nor_gl_1k.jpg',
  lea: 'figures/fabric_leather_02/fabric_leather_02_nor_gl_1k.jpg',
  poly: 'figures/weathered_pvc_tank/weathered_pvc_tank_nor_gl_1k.jpg',
  met: 'world/blue_metal_plate/blue_metal_plate_nor_gl_1k.jpg',
}
/** The five packs of the figure maps: the folder names of `FIGURE_FILES`. */
export type FigurePack = 'stretch_poplin' | 'bi_stretch' | 'weathered_pvc_tank' | 'fabric_leather_02' | 'blue_metal_plate'
const PACK_OF_KIND: Record<MkName, FigurePack | null> = { camo: 'stretch_poplin', fabric: 'stretch_poplin', web: 'bi_stretch', poly: 'weathered_pvc_tank', leather: 'fabric_leather_02', metal: 'blue_metal_plate', rail: 'blue_metal_plate', lens: null }
/** The numbers of BL-107. `perMetre` is the tile frequency of the real scan; `strength` multiplies the bump (poly 0.7); `enabled` false is the frame-rate fallback. */
export const FIGURE_DETAIL = {
  enabled: true,
  loadTimeoutMs: 10_000,
  perMetre: { fab: 3.57, web: 3.77, poly: 1.015, met: 0.4, lea: 2.0 },
  strength: { poly: 0.7, other: 1.0 },
  /** The pack (file) each material kind takes its bump from; the lens has none. */
  packOfKind: PACK_OF_KIND,
}

/**
 * Loads the five files in parallel (the metal plate through the same table as the world's loader). Resolves `null` after one `console.warn` when
 * a file fails or the limit passes, and without either when `FIGURE_DETAIL.enabled` is false; never throws. The figures then draw without bumps.
 */
export async function loadFigureDetail(opts: LoadOptions = {}): Promise<FigureDetail | null> {
  if (!FIGURE_DETAIL.enabled) return null
  const keys = Object.keys(FIGURE_FILES) as (keyof FigureDetail)[]
  const all = await loadAll(keys.map((k) => ({ path: `textures/${FIGURE_FILES[k]}`, srgb: false })), opts.loader ?? defaultLoader, opts.timeoutMs ?? FIGURE_DETAIL.loadTimeoutMs, 'figure detail textures')
  if (!all) return null
  return Object.fromEntries(keys.map((k, i) => [k, all[i]!])) as FigureDetail
}

/** True only for a set with all 15 maps present as `Texture`s (BL-105 "Fallback": a missing texture gives today's look); the loader hands out only complete sets, so this guards a hand-made one. */
export const worldTexturesComplete = (t: WorldTextures | null | undefined): t is WorldTextures => !!t && WORLD_MATERIALS.every((m) => MAPS.every((k) => t[m]?.[k] instanceof THREE.Texture))

/** The textures a figure detail set holds, for `renderer.initTexture`. */
export const figureDetailList = (d: FigureDetail): THREE.Texture[] => [d.fab, d.web, d.lea, d.poly, d.met]

/** Every texture a textured scene holds, for `renderer.initTexture`: the 15 files (and the contact grid, which the scene builds). */
export const worldTextureList = (t: WorldTextures): THREE.Texture[] => WORLD_MATERIALS.flatMap((m) => [t[m].diff, t[m].nor, t[m].arm])

// ---- shader -------------------------------------------------------------------------------------------------------------------

const COMMON_V = /* glsl */ `
varying vec3 vBlW;
varying vec3 vBlP;
varying vec3 vBlS;
varying vec2 vBuv;
varying float vSeam;
uniform float uTile;
#ifdef USE_INSTANCING
attribute float aSeam;
#endif
`

// The texture coordinate from the world position and the world normal: the face axis is the largest component of the normal.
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
`

const COMMON_F = /* glsl */ `
varying vec3 vBlW;
varying vec3 vBlP;
varying vec3 vBlS;
varying vec2 vBuv;
varying float vSeam;
uniform sampler2D tDiff;
uniform sampler2D tNor;
uniform sampler2D tArm;
uniform vec3 uMean;
uniform vec3 uNorm;
uniform float uContrast;
uniform float uAo;
uniform float uFlatten;
#ifdef BL_GROUND
uniform sampler2D tCon;
uniform vec4 uConR;
uniform float uConS;
#endif
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float blBit(float m, float i) { return mod(floor(m / exp2(i)), 2.0); }
vec3 blCot(vec3 pos, vec3 N, vec2 uv, vec3 mapN) {
  vec3 q0 = dFdx(pos);
  vec3 q1 = dFdy(pos);
  vec2 st0 = dFdx(uv);
  vec2 st1 = dFdy(uv);
  vec3 q1p = cross(q1, N);
  vec3 q0p = cross(N, q0);
  vec3 T = q1p * st0.x + q0p * st1.x;
  vec3 B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  return normalize(mat3(T * sc, B * sc, N) * mapN);
}
`

// f = pow(max(t / mean, 0.02), c) / norm. Concrete and ground divide by their own blurred copy (mip level uFlatten) instead of the mean: the
// plain fetch stays outside the branch so its screen derivatives are defined (textureLod has an explicit level).
const COLOR_F = /* glsl */ `
{
  vec3 t = texture2D(tDiff, vBuv).rgb;
  vec3 tx = uFlatten > 0.0 ? t / textureLod(tDiff, vBuv, uFlatten).rgb : t / uMean;
  diffuseColor.rgb *= pow(max(tx, vec3(0.02)), vec3(uContrast)) / uNorm;
  vec3 w = vBlW;
  float n = 0.6 * vnoise(w.xz * 0.35 + w.y * 0.2) + 0.4 * vnoise(w.xz * 1.9 + w.y * 1.3);
  diffuseColor.rgb *= mix(0.90, 1.08, n);
  #ifdef BL_GROUND
    diffuseColor.rgb *= mix(0.88, 1.08, vnoise(w.xz * 0.09));
  #else
    diffuseColor.rgb *= mix(0.74, 1.0, clamp(w.y / 1.3, 0.0, 1.0));
    float st = vnoise(vec2((w.x + w.z) * 5.0, w.y * 0.25));
    diffuseColor.rgb *= 1.0 - 0.10 * smoothstep(0.55, 0.9, st) * clamp((w.y - 0.5) / 3.0, 0.0, 1.0);
  #endif
  #ifdef BL_BOX
    // neighbour-aware wear: an edge next to a face that is flush against another box is no edge at all (BL-106)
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
    diffuseColor.rgb *= 1.0 + 0.13 * (1.0 - smoothstep(0.0, 0.06, md));
    diffuseColor.rgb *= 1.0 - 0.06 * step(md, 0.01);
  #endif
}
`
const NORMAL_F = /* glsl */ `
{
  vec3 mapN = texture2D(tNor, vBuv).xyz * 2.0 - 1.0;
  mapN.xy *= faceDirection;
  normal = blCot(-vViewPosition, normal, vBuv, mapN);
}
`
const ROUGH_F = 'roughnessFactor *= mix(0.55, 1.0, texture2D(tArm, vBuv).g);'
const AO_F = /* glsl */ `
{
  float ao = mix(1.0, texture2D(tArm, vBuv).r, uAo);
  #ifdef BL_GROUND
    float ct = texture2D(tCon, (vBlW.xz - uConR.xy) / uConR.zw).r;
    ao *= 1.0 - uConS * ct;
  #endif
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.directDiffuse *= mix(1.0, ao, 0.6);
}
`

export type WorldKind = 'ground' | 'box' | 'trim'
/** The baked ground-contact texture of BL-106 and the rectangle it covers (x origin, z origin, width, depth in metres). */
export interface ContactGrid {
  texture: THREE.Texture
  rect: [number, number, number, number]
}

let blackTexture: THREE.DataTexture | undefined
const noContact = (): THREE.DataTexture => (blackTexture ??= Object.assign(new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat), { needsUpdate: true }))

/**
 * The world material of one of the five surfaces (BL-105), or the trim material (BL-106: the concrete maps, vertex colours, no wear).
 * `kind` is the program: 'ground', 'box' (shared by the four box materials) or 'trim'.
 */
export function worldMaterial(name: WorldMaterial, kind: WorldKind, textures: WorldTextures, contact: ContactGrid | null = null): THREE.MeshStandardMaterial {
  const cfg = WORLD.materials[name]
  const t = textures[name]
  const m = new THREE.MeshStandardMaterial({ color: LOOK.palette[name], roughness: 0.92, metalness: 0, vertexColors: kind === 'trim' })
  m.defines = { BL_WORLD: '1', ...(kind === 'ground' ? { BL_GROUND: '1' } : kind === 'box' ? { BL_BOX: '1' } : {}) }
  m.onBeforeCompile = (shader) => {
    const u = shader.uniforms
    u.uTile = { value: cfg.tile }
    u.tDiff = { value: t.diff }
    u.tNor = { value: t.nor }
    u.tArm = { value: t.arm }
    u.uMean = { value: new THREE.Vector3(...cfg.mean) }
    u.uNorm = { value: new THREE.Vector3(...cfg.norm) }
    u.uContrast = { value: cfg.contrast }
    u.uAo = { value: cfg.ao }
    u.uFlatten = { value: cfg.flatten }
    if (kind === 'ground') {
      // without a grid the sampler still needs a texture: a black 1 x 1 one gives no contact shade
      u.tCon = { value: contact?.texture ?? noContact() }
      u.uConR = { value: new THREE.Vector4(...(contact?.rect ?? [0, 0, 1, 1])) }
      u.uConS = { value: WORLD.detail.contact.strength }
    }
    const chunk = THREE.ShaderChunk
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${chunk.common}\n${COMMON_V}`)
      .replace('#include <begin_vertex>', `${chunk.begin_vertex}\n${BEGIN_V}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${chunk.common}\n${COMMON_F}`)
      .replace('#include <color_fragment>', `${chunk.color_fragment}\n${COLOR_F}`)
      .replace('#include <roughnessmap_fragment>', `${chunk.roughnessmap_fragment}\n${ROUGH_F}`)
      .replace('#include <normal_fragment_maps>', `${chunk.normal_fragment_maps}\n${NORMAL_F}`)
      .replace('#include <aomap_fragment>', `${chunk.aomap_fragment}\n${AO_F}`)
  }
  m.customProgramCacheKey = () => `bl-world-${kind}`
  return m
}
