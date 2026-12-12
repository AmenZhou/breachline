// Photo-scan textures for the world (BL-105, BL-110, BL-111): the numbers (`WORLD`), the loader of the 27 CC0 files and the sky, and the shader patch of the
// MeshStandardMaterial that draws them (box-projected UVs from the world position, a colour factor with mean 1, a normal map, the roughness and
// ambient occlusion of the ARM map; BL-110's wall grime; BL-111's ground zones). Drawing only: nothing here touches the sim or a map box. This is the
// one place in src/render that may load an image (BL-13). The look keeps BL-102's palette: `material.color` is the palette colour and the texture only multiplies it.
import * as THREE from 'three'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { LOOK } from './look'
import type { MkName } from './surface'
import { MAX_ZONES, type Zone } from './zones'

/** The five of BL-105, the two wall kinds of BL-110 (brick and plaster) and the two ground zones of BL-111 (asphalt and the worn apron). */
export type WorldMaterial = 'concrete' | 'container' | 'metal' | 'wood' | 'ground' | 'brick' | 'plaster' | 'asphalt' | 'apron'
/** The 27 maps and, from BL-108, the sky picture (`sky`, absent in a hand-made set: the game then draws BL-102's sky and light). */
export type WorldTextures = Record<WorldMaterial, { diff: THREE.Texture; nor: THREE.Texture; arm: THREE.Texture }> & { sky?: THREE.Texture }
/** A test (or a page) can pass its own loader and limit, so loading needs no network and no clock (BL-105 "Loading"). */
export type LoadOptions = { loader?: (url: string) => Promise<THREE.Texture>; timeoutMs?: number }

const V = (a: number, b: number, c: number): [number, number, number] => [a, b, c]

/** Every number of BL-105 and BL-106. `mean` is the linear mean of the diffuse map, `norm` the mean of pow(t / mean, contrast) (1 with the flatten). */
export const WORLD = {
  /** A code constant, not a switch: false is the frame-rate fallback, the plain BL-102 look is drawn. */
  enabled: true,
  /** BL-109: false leaves out the apron, the sea, the skyline and the perimeter skins (the first of H7's drops after the 2k sky). */
  skyline: true,
  /** BL-110: false leaves out the wall grime (damp band, rain streaks, corner dirt, blotches, oxide runs): the walls are BL-106's. */
  grime: true,
  /** BL-110: the wall kinds look their texture up at a random offset in each block of this many tiles (0 off), so the tile does not repeat visibly. */
  tileBreak: 3,
  /** BL-111: puddles on the hard zones (colour and gloss only). */
  puddles: true,
  loadTimeoutMs: 10_000,
  /** BL-108: the sky picture, a Radiance file (1024 x 512), 1,435,119 bytes, CC0. */
  sky: { pack: 'kloofendal_48d_partly_cloudy_puresky', file: 'kloofendal_48d_partly_cloudy_puresky_1k.hdr' },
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
    // BL-110 and BL-111: the four new sets. Tiles are the real sizes of the scans; `mean` and `norm` are measured from every pixel in linear light (the norm of a flattened set
    // with its own blurred copy at mip `flatten`: brick 6, plaster 5; asphalt and the apron divide by their mean).
    brick: {
      pack: 'red_brick_03', tile: 1.0, contrast: 1.25, ao: 0.9, flatten: 6, mean: V(0.15497, 0.09969, 0.08316), norm: V(1.03, 1.068, 1.0849),
      files: { diff: 'red_brick_03_diff_1k.jpg', nor: 'red_brick_03_nor_gl_1k.jpg', arm: 'red_brick_03_arm_1k.jpg' },
    },
    plaster: {
      pack: 'yellow_plaster', tile: 2.0, contrast: 1.5, ao: 0.9, flatten: 5, mean: V(0.26052, 0.18881, 0.07453), norm: V(1.0033, 1.0034, 1.0044),
      files: { diff: 'yellow_plaster_diff_1k.jpg', nor: 'yellow_plaster_nor_gl_1k.jpg', arm: 'yellow_plaster_arm_1k.jpg' },
    },
    asphalt: {
      pack: 'asphalt_02', tile: 3.0, contrast: 1.35, ao: 0.8, flatten: 0, mean: V(0.11198, 0.11036, 0.09824), norm: V(1.0696, 1.07, 1.0775),
      files: { diff: 'asphalt_02_diff_1k.jpg', nor: 'asphalt_02_nor_gl_1k.jpg', arm: 'asphalt_02_arm_1k.jpg' },
    },
    apron: {
      pack: 'concrete_floor_worn_001', tile: 3.0, contrast: 1.5, ao: 0.8, flatten: 0, mean: V(0.09321, 0.09427, 0.08907), norm: V(1.0028, 1.0029, 1.0034),
      files: { diff: 'concrete_floor_worn_001_diff_1k.jpg', nor: 'concrete_floor_worn_001_nor_gl_1k.jpg', arm: 'concrete_floor_worn_001_arm_1k.jpg' },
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
const isSky = (path: string): boolean => path === `${WORLD.folder}/${WORLD.sky.pack}/${WORLD.sky.file}`
const defaultLoader = (url: string): Promise<THREE.Texture> => {
  const href = new URL(url, document.baseURI).href
  return isSky(url) ? new HDRLoader().loadAsync(href) : new THREE.TextureLoader().loadAsync(href)
}

function configure(texture: THREE.Texture, srgb: boolean, sky = false): THREE.Texture {
  if (sky) {
    // a picture of the whole sky, read by direction: no mips, no repeat in height, no anisotropy (it is sampled in the sky shader only)
    texture.wrapS = THREE.RepeatWrapping
    texture.wrapT = THREE.ClampToEdgeWrapping
    texture.generateMipmaps = false
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    return texture
  }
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
      const c = configure(t, srgb, isSky(path))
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
 * Loads the 27 files and the sky in parallel. Resolves `null` without a request or a warning when `WORLD.enabled` is false, and after one `console.warn`
 * when a file fails or the limit passes; never throws. The game then draws BL-102's procedural look.
 */
export async function loadWorldTextures(opts: LoadOptions = {}): Promise<WorldTextures | null> {
  if (!WORLD.enabled) return null
  const jobs = [
    ...WORLD_MATERIALS.flatMap((m) => MAPS.map((k) => ({ path: `${WORLD.folder}/${WORLD.materials[m].pack}/${WORLD.materials[m].files[k]}`, srgb: k === 'diff' }))),
    { path: `${WORLD.folder}/${WORLD.sky.pack}/${WORLD.sky.file}`, srgb: false },
  ]
  const all = await loadAll(jobs, opts.loader ?? defaultLoader, opts.timeoutMs ?? WORLD.loadTimeoutMs, 'world textures')
  if (!all) return null
  return {
    ...Object.fromEntries(WORLD_MATERIALS.map((m, i) => [m, { diff: all[i * 3]!, nor: all[i * 3 + 1]!, arm: all[i * 3 + 2]! }])),
    sky: all[WORLD_MATERIALS.length * 3]!,
  } as WorldTextures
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

/** True only for a set with all 27 maps present as `Texture`s (BL-105 "Fallback": a missing texture gives today's look); the loader hands out only complete sets, so this guards a hand-made one. */
export const worldTexturesComplete = (t: WorldTextures | null | undefined): t is WorldTextures => !!t && WORLD_MATERIALS.every((m) => MAPS.every((k) => t[m]?.[k] instanceof THREE.Texture))

/** The sky picture of a usable set, or null (BL-108: no set, `WORLD.enabled` false, or a set without the picture draws BL-102's sky and light). */
export const worldSky = (t: WorldTextures | null | undefined): THREE.Texture | null => (WORLD.enabled && worldTexturesComplete(t) && t.sky instanceof THREE.Texture ? t.sky : null)

/** The textures a figure detail set holds, for `renderer.initTexture`. */
export const figureDetailList = (d: FigureDetail): THREE.Texture[] => [d.fab, d.web, d.lea, d.poly, d.met]

/** Every texture a textured scene holds, for `renderer.initTexture`: the 27 files and the sky (the contact grid and the decal atlas, which the scene builds, are extra). */
export const worldTextureList = (t: WorldTextures): THREE.Texture[] => [...WORLD_MATERIALS.flatMap((m) => [t[m].diff, t[m].nor, t[m].arm]), ...(t.sky ? [t.sky] : [])]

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
#ifdef BL_BOX
varying float vAlong;
varying float vUp;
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
#ifdef BL_BOX
  vAlong = bwn.x > 0.5 ? bwp.z : bwp.x;
  vUp = bwn.y > 0.5 ? 1.0 : 0.0;
#endif
`

const NOISE_F = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm2(vec2 p) { return 0.6 * vnoise(p) + 0.4 * vnoise(p * 2.7 + 5.3); }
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

const commonF = (grime: boolean): string => /* glsl */ `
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
#ifdef BL_BOX
varying float vAlong;
varying float vUp;
uniform float uMode;
uniform float uRoof;
${grime ? 'uniform float uOxide;' : ''}
#endif
#ifdef BL_PERIM
uniform vec3 uCont[4];
float blHash(float p) { return fract(sin(p * 12.9898 + 4.1) * 43758.5453); }
#endif
vec3 gArm;
vec2 gUv;
uniform float uBreak;
${NOISE_F}
`

/** BL-110 wear and grime (WORLD.grime), in the box and perimeter programs only: the damp band with a salt line replaces `mix(0.74, 1, y / 1.3)`, then rain streaks, corner dirt, blotches, oxide runs. */
const GRIME_F = /* glsl */ `
    // BL-110: the wear and grime of a wall; dampK is how much of the damp band a mode keeps (the container wall has less, the whitewashed one none)
    float dampK = uMode > 2.5 ? 0.6 : (uMode > 1.5 ? 0.0 : (uMode > 0.5 ? 0.5 : 1.0));
    if (uMode > 2.5 && side > 0.5) {
      float oxideRun = smoothstep(0.5, 0.85, vnoise(vec2(vAlong * 4.0, w.y * 0.35 + 3.0 * vnoise(vec2(vAlong * 3.0, 1.0)))));
      oxideRun *= (1.0 - smoothstep(0.0, 1.6, topDist)) + 0.25 * (1.0 - smoothstep(0.0, 0.5, w.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.7, 0.5, 0.38), clamp(oxideRun, 0.0, 1.0) * 0.8);
      diffuseColor.rgb *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.3, vedge));
    }
    float rag = vnoise(vec2(vAlong * 1.3, 11.0));
    // a soft, faint damp band: a gradient from the wall foot that has faded out by 0.6 to 1.0 m (an irregular, soft top), at most 18 % darker at the foot, less on brick and plaster
    float dampTop = 0.6 + 0.3 * rag + 0.1 * vnoise(vec2(vAlong * 5.0, w.y * 2.0));
    float damp = (1.0 - smoothstep(0.0, dampTop, w.y)) * side;
    float saltLine = smoothstep(dampTop - 0.3, dampTop - 0.15, w.y) * (1.0 - smoothstep(dampTop - 0.15, dampTop, w.y)) * side;
    diffuseColor.rgb *= 1.0 - (uRoof > 0.5 ? 0.15 : 0.18) * damp * dampK;
    diffuseColor.rgb *= 1.0 + 0.03 * saltLine * dampK;
    float rainStreak = smoothstep(0.55, 0.9, vnoise(vec2(vAlong * 5.5, w.y * 0.4 + 2.0 * vnoise(vec2(vAlong * 2.0, 5.0))))) * (1.0 - smoothstep(0.0, 2.6, topDist)) * side;
    diffuseColor.rgb *= 1.0 - 0.42 * rainStreak * (uMode > 0.5 && uMode < 2.5 ? 0.5 : 1.0);
    float cornerDirt = (1.0 - smoothstep(0.0, 0.5, vedge)) * (0.45 + 0.55 * vnoise(vec2(w.y * 2.5, vAlong * 3.7))) * side;
    diffuseColor.rgb *= 1.0 - 0.36 * cornerDirt;
    float blot = smoothstep(0.52, 0.8, fbm2(vec2(vAlong, w.y) * 0.4 + 3.0));
    diffuseColor.rgb *= 1.0 - 0.28 * blot * side;
    // oxide runs on walls: thin streaks, rare, starting at a random height; the saturation is low so none reads as the Ashfall orange
    float oxide = smoothstep(0.78, 0.92, vnoise(vec2(vAlong * 9.0, w.y * 0.22 + 4.0))) * smoothstep(0.7, 0.9, vnoise(vec2(vAlong * 0.6, 8.0))) * (1.0 - smoothstep(0.0, 3.0, topDist));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.6, 0.5), oxide * uOxide * side);
    diffuseColor.rgb *= mix(1.0, 0.82, vUp);
`

// f = pow(max(t / mean, 0.02), c) / norm. Concrete divides by its own blurred copy (mip level uFlatten) instead of the mean: the
// plain fetch stays outside the branch so its screen derivatives are defined (textureLod has an explicit level). The ARM map is fetched once.
const colorF = (grime: boolean): string => /* glsl */ `
{
  // tile break: with uBreak > 0 each block of uBreak tiles looks the texture up at its own offset, so the pattern does not repeat every tile
  gUv = vBuv;
  if (uBreak > 0.0) {
    vec2 cell = floor(vBuv / uBreak);
    gUv += vec2(h21(cell + 3.7), h21(cell + vec2(17.3, 5.1)));
  }
  vec3 t = texture2D(tDiff, gUv).rgb;
  gArm = texture2D(tArm, gUv).rgb;
  vec3 tx = uFlatten > 0.0 ? t / textureLod(tDiff, gUv, uFlatten).rgb : t / uMean;
  diffuseColor.rgb *= pow(max(tx, vec3(0.02)), vec3(uContrast)) / uNorm;
  vec3 w = vBlW;
  float n = 0.6 * vnoise(w.xz * 0.35 + w.y * 0.2) + 0.4 * vnoise(w.xz * 1.9 + w.y * 1.3);
  diffuseColor.rgb *= mix(0.90, 1.08, n);
  ${grime ? '#ifndef BL_BOX' : ''}
    diffuseColor.rgb *= mix(0.74, 1.0, clamp(w.y / 1.3, 0.0, 1.0));
    float st = vnoise(vec2((w.x + w.z) * 5.0, w.y * 0.25));
    diffuseColor.rgb *= 1.0 - 0.10 * smoothstep(0.55, 0.9, st) * clamp((w.y - 0.5) / 3.0, 0.0, 1.0);
  ${grime ? '#endif' : ''}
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
    float vedge = ax < 0.5 ? e2 : (ax > 1.5 ? e0 : 9.0);
    diffuseColor.rgb *= 1.0 + 0.13 * (1.0 - smoothstep(0.0, 0.06, md));
    diffuseColor.rgb *= 1.0 - 0.06 * step(md, 0.01);
    float side = 1.0 - vUp;
    // the distance to the top edge of the box; a top face that is flush against another box (BL-106's seam bit 3) is no edge, so a stacked join shows no rain streak
    float topDist = blBit(vSeam, 3.0) > 0.5 ? 9.0 : (0.5 - vBlP.y) * vBlS.y;
    #ifdef BL_PERIM
      // BL-109: the perimeter wall skin, shader only (the box is unchanged). uMode 1: stacked shipping containers (12.19 m panels, 2 tiers,
      // corner castings, door bars); uMode 2: whitewashed render between 5 m piers, a tar band at the base, a dark cap.
      float a = vAlong;
      if (uMode < 1.5 && side > 0.5) {
        float tier = step(2.59, w.y);
        float u = a / 12.19 + tier * 0.5;
        float id = floor(u) + tier * 13.0 + ax * 5.0;
        float r = blHash(id);
        vec3 pc = r < 0.25 ? uCont[0] : (r < 0.5 ? uCont[1] : (r < 0.75 ? uCont[2] : uCont[3]));
        diffuseColor.rgb *= pc * (0.88 + 0.2 * blHash(id + 3.0));
        float fu = fract(u);
        float du = min(fu, 1.0 - fu) * 12.19;
        float dy = abs(w.y - 2.59);
        float gap = max(1.0 - smoothstep(0.0, 0.025, du), 1.0 - smoothstep(0.0, 0.025, dy));
        diffuseColor.rgb *= 1.0 - 0.7 * gap;
        float cy = min(abs(w.y - tier * 2.59), abs(w.y - (tier * 2.59 + 2.59)));
        float castm = (1.0 - smoothstep(0.17, 0.19, du)) * (1.0 - smoothstep(0.12, 0.14, cy));
        diffuseColor.rgb *= 1.0 - 0.55 * castm;
        float de = (1.0 - fu) * 12.19;
        float bars = step(de, 1.3) * step(0.25, de) * step(fract(de * 3.6), 0.28);
        diffuseColor.rgb *= 1.0 - 0.32 * bars * step(0.4, cy);
        float stain = smoothstep(0.62, 0.85, vnoise(vec2(a * 0.9 + id * 3.1, w.y * 1.1)));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.8, 0.55, 0.4), stain * 0.5);
      } else if (side > 0.5) {
        float f = fract(a / 5.0);
        float dp = min(f, 1.0 - f) * 5.0;
        float pier = 1.0 - smoothstep(0.26, 0.30, dp);
        float edge = smoothstep(0.30, 0.34, dp) * (1.0 - smoothstep(0.34, 0.40, dp));
        diffuseColor.rgb *= mix(1.0, 0.5, pier);
        diffuseColor.rgb *= 1.0 + 0.10 * edge;
        float tar = 1.0 - smoothstep(0.78 + 0.10 * vnoise(vec2(a * 2.0, 4.0)), 0.92 + 0.12 * vnoise(vec2(a * 3.1, 9.0)), w.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025, 0.024, 0.022), tar * 0.88);
        float crust = (1.0 - smoothstep(1.2 + 0.7 * vnoise(vec2(a * 1.5, 2.0)), 2.0 + 0.5 * vnoise(vec2(a * 2.2, 6.0)), w.y)) * step(0.95, w.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.87, 0.82), crust * 0.45);
      }
      // the flush cap band along the top (a darker band, no depth) and the dirtier top face
      diffuseColor.rgb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.14, topDist)) * side;
      diffuseColor.rgb *= mix(1.0, 0.82, vUp);
    #endif
    ${grime ? GRIME_F : ''}
    // the top of a brick or plaster building is a flat roof, not a wall: grey bitumen, patchy
    if (vUp > 0.5 && uRoof > 0.5) {
      float rl = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(rl) * 0.7 * mix(0.8, 1.2, vnoise(w.xz * 0.5)), 0.85);
    }
  #endif
}
`
// the normal map fades out between 20 and 34 m and is not fetched beyond (BL-111's pay-for)
const NORMAL_F = /* glsl */ `
{
  float nf = 1.0 - smoothstep(20.0, 34.0, length(vViewPosition));
  if (nf > 0.0) {
    vec3 mapN = texture2D(tNor, gUv).xyz * 2.0 - 1.0;
    mapN.xy *= faceDirection * nf;
    normal = blCot(-vViewPosition, normal, gUv, mapN);
  }
}
`
const ROUGH_F = 'roughnessFactor *= mix(0.55, 1.0, gArm.g);'
const AO_F = /* glsl */ `
{
  float ao = mix(1.0, gArm.r, uAo);
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.directDiffuse *= mix(1.0, ao, 0.6);
}
`

// ---- the ground: one mesh, one program, a dynamic branch on the zone list (BL-111) ----------------------------------------------------------------
// Zone -1 is the cracked earth (tDiff, tNor, tArm: the map of BL-105, divided by its own blurred copy), 0 asphalt (the 1 set), 1 the worn apron (the 2 set).
// The ARM map is fetched once per pixel in the branch; a puddle is colour and gloss only; the weed tint and the kerb line are colour only.
const GROUND_COMMON_F = /* glsl */ `
varying vec3 vBlW;
uniform sampler2D tDiff;
uniform sampler2D tNor;
uniform sampler2D tArm;
uniform sampler2D tDiff1;
uniform sampler2D tNor1;
uniform sampler2D tArm1;
uniform sampler2D tDiff2;
uniform sampler2D tNor2;
uniform sampler2D tArm2;
uniform vec3 uMean;
uniform vec3 uNorm;
uniform vec3 uMean1;
uniform vec3 uNorm1;
uniform vec3 uMean2;
uniform vec3 uNorm2;
uniform vec3 uPal0;
uniform vec3 uPal1;
uniform vec3 uPal2;
uniform vec3 uCt;
uniform vec3 uTl;
uniform vec3 uAo3;
uniform float uFlatten;
uniform sampler2D tCon;
uniform vec4 uConR;
uniform float uConS;
uniform vec4 uZone[${MAX_ZONES}];
uniform float uZk[${MAX_ZONES}];
uniform int uZn;
uniform float uPuddles;
uniform vec3 uSkyRefl;
float gZone;
vec2 gUv;
float gPud;
float gCt;
float gAo;
vec3 gArm;
${NOISE_F}
`
const GROUND_COLOR_F = /* glsl */ `
{
  vec3 w = vBlW;
  float zk = -1.0;
  float dIn = 100.0;
  for (int i = 0; i < ${MAX_ZONES}; i++) {
    if (i >= uZn) break;
    vec4 r = uZone[i];
    if (w.x > r.x && w.x < r.z && w.z > r.y && w.z < r.w) {
      zk = uZk[i];
      dIn = min(min(w.x - r.x, r.z - w.x), min(w.z - r.y, r.w - w.z));
    }
  }
  gZone = zk;
  vec2 uv = w.xz / (zk < -0.5 ? uTl.x : (zk < 0.5 ? uTl.y : uTl.z));
  // tile break on the street zone: each block of 2 tiles looks the asphalt up at its own offset
  if (zk > -0.5 && zk < 0.5) uv += vec2(h21(floor(uv / 2.0) + 3.7), h21(floor(uv / 2.0) + vec2(17.3, 5.1)));
  gUv = uv;
  vec3 tx;
  vec3 pal;
  if (zk < -0.5) {
    vec3 t = texture2D(tDiff, uv).rgb;
    tx = pow(max(t / textureLod(tDiff, uv, uFlatten).rgb, vec3(0.02)), vec3(uCt.x)) / uNorm;
    pal = uPal0;
    gArm = texture2D(tArm, uv).rgb;
    gAo = uAo3.x;
  } else if (zk < 0.5) {
    tx = pow(max(texture2D(tDiff1, uv).rgb / uMean1, vec3(0.02)), vec3(uCt.y)) / uNorm1;
    pal = uPal1;
    gArm = texture2D(tArm1, uv).rgb;
    gAo = uAo3.y;
  } else {
    tx = pow(max(texture2D(tDiff2, uv).rgb / uMean2, vec3(0.02)), vec3(uCt.z)) / uNorm2;
    pal = uPal2;
    gArm = texture2D(tArm2, uv).rgb;
    gAo = uAo3.z;
  }
  diffuseColor.rgb = pal * tx;
  float ct = texture2D(tCon, (w.xz - uConR.xy) / uConR.zw).r;
  gCt = ct;
  float n = 0.6 * vnoise(w.xz * 0.35 + w.y * 0.2) + 0.4 * vnoise(w.xz * 1.9 + w.y * 1.3);
  diffuseColor.rgb *= mix(0.90, 1.08, n);
  diffuseColor.rgb *= mix(0.88, 1.08, vnoise(w.xz * 0.09));
  gPud = 0.0;
  if (zk > -0.5) {
    // a hard zone: a second, larger blotch breaks the tile repeat; a kerb line at the zone edge (colour only, not at a wall); dust spilling over the edge
    diffuseColor.rgb *= mix(0.86, 1.10, vnoise(w.xz * 0.23 + 11.0));
    float away = 1.0 - clamp(ct * 2.0, 0.0, 1.0);
    float kerb = (1.0 - smoothstep(0.0, 0.05, abs(dIn - 0.07))) * away;
    diffuseColor.rgb *= 1.0 + 0.55 * kerb;
    // a darker joint band 3 to 15 cm inside every zone edge (colour only, flat), so the border reads as a joint and not a cut
    float joint = smoothstep(0.0, 0.03, dIn) * (1.0 - smoothstep(0.08, 0.15, dIn));
    diffuseColor.rgb *= 1.0 - 0.4 * joint * away;
    if (dIn < 0.7) {
      float dust = (1.0 - smoothstep(0.0, 0.7, dIn)) * smoothstep(0.35, 0.8, vnoise(w.xz * 3.1)) * away;
      diffuseColor.rgb = mix(diffuseColor.rgb, uPal0 * 0.85, dust * 0.55);
    }
    // puddles on the hard zones, away from the walls: albedo x 0.5, roughness 0.06, a flat normal and a constant sky-colour fresnel sheen
    if (uPuddles > 0.0 && ct < 0.33) {
      float pm = fbm2(w.xz * 0.21 + 4.0) * 0.75 + 0.25 * vnoise(w.xz * 0.9);
      gPud = smoothstep(0.76, 0.79, pm) * (1.0 - clamp(ct * 3.0, 0.0, 1.0));
      diffuseColor.rgb *= mix(1.0, 0.5, gPud);
    }
  } else if (ct > 0.25) {
    // weeds: a dry yellow-green tint where the contact value is high on the earth, in ragged patches at the wall base (colour only)
    float wd = smoothstep(0.25, 0.8, ct) * smoothstep(0.45, 0.7, vnoise(w.xz * 6.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.17, 0.06) * 1.2, wd * 0.8);
  }
}
`
const GROUND_ROUGH_F = 'roughnessFactor = mix(roughnessFactor * mix(0.55, 1.0, gArm.g), 0.06, gPud);'
const GROUND_NORMAL_F = /* glsl */ `
{
  float nf = (1.0 - smoothstep(20.0, 34.0, length(vViewPosition))) * (1.0 - 0.92 * gPud);
  if (nf > 0.0) {
    vec3 mapN = gZone < -0.5 ? texture2D(tNor, gUv).xyz : (gZone < 0.5 ? texture2D(tNor1, gUv).xyz : texture2D(tNor2, gUv).xyz);
    mapN = mapN * 2.0 - 1.0;
    mapN.xy *= faceDirection * nf;
    normal = blCot(-vViewPosition, normal, gUv, mapN);
  }
}
`
const GROUND_EMISSIVE_F = /* glsl */ `
if (gPud > 0.0) {
  float fres = 0.06 + 0.9 * pow(1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0), 4.0);
  totalEmissiveRadiance += uSkyRefl * fres * gPud * 0.3;
}
`
const GROUND_AO_F = /* glsl */ `
{
  float ao = mix(1.0, gArm.r, gAo);
  ao *= 1.0 - uConS * gCt;
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.directDiffuse *= mix(1.0, ao, 0.6);
}
`

/** The shader sources of the world programs, for the tests (the box program with the grime on or off, the ground program). */
export const WORLD_SHADER = { box: (grime: boolean): string => commonF(grime) + colorF(grime), ground: GROUND_COMMON_F + GROUND_COLOR_F + GROUND_ROUGH_F + GROUND_NORMAL_F + GROUND_EMISSIVE_F + GROUND_AO_F }

export type WorldKind = 'ground' | 'box' | 'trim' | 'perimeter'
/** BL-109: the look of the perimeter skin. `mode` 1 shipping containers (the four muted `colours`), 2 whitewashed render; `colour` is the material colour. */
export interface PerimeterLook {
  mode: 1 | 2
  colour: number
  colours: number[]
}
/** The baked ground-contact texture of BL-106 and the rectangle it covers (x origin, z origin, width, depth in metres). */
export interface ContactGrid {
  texture: THREE.Texture
  rect: [number, number, number, number]
}
/** BL-111: what the ground program needs beyond the five maps: the zone list (at most 6), the colour of the sky in a puddle, the palettes of the three zone sets. */
export interface GroundLook {
  zones: Zone[]
  skyRefl: number
  palettes: [number, number, number]
}

let blackTexture: THREE.DataTexture | undefined
const noContact = (): THREE.DataTexture => (blackTexture ??= Object.assign(new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat), { needsUpdate: true }))

/** The colour of a wall or ground material before the texture factor: the palette of the five of BL-102 (or the colours of the BL-110 kinds). */
const baseColour = (name: WorldMaterial): number => (name === 'brick' || name === 'plaster' ? LOOK.world.kinds[name] : name === 'asphalt' || name === 'apron' ? LOOK.world.zones[name] : LOOK.palette[name])

/**
 * The world material of one of the surfaces (BL-105), or the trim material (BL-106: the concrete maps, vertex colours, no wear).
 * `kind` is the program: 'ground', 'box' (shared by the box materials, wall kinds and containers: a uniform picks the mode), 'trim' or, from BL-109, 'perimeter'
 * (the box program with the perimeter skin of `perimeter`: one program of its own). A brick or plaster box has a flat grey roof. `ground` is BL-111's zone list.
 */
export function worldMaterial(name: WorldMaterial, kind: WorldKind, textures: WorldTextures, contact: ContactGrid | null = null, perimeter: PerimeterLook | null = null, ground: GroundLook | null = null): THREE.MeshStandardMaterial {
  const cfg = WORLD.materials[name]
  const t = textures[name]
  const grime = WORLD.grime && (kind === 'box' || kind === 'perimeter')
  const m = new THREE.MeshStandardMaterial({ color: kind === 'ground' ? 0xffffff : (perimeter?.colour ?? baseColour(name)), roughness: 0.92, metalness: 0, vertexColors: kind === 'trim' })
  m.defines = { BL_WORLD: '1', ...(kind === 'ground' ? { BL_GROUND: '1' } : kind === 'box' ? { BL_BOX: '1' } : kind === 'perimeter' ? { BL_BOX: '1', BL_PERIM: '1' } : {}) }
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
    u.uBreak = { value: kind !== 'ground' && (name === 'brick' || name === 'plaster') ? WORLD.tileBreak : 0 }
    if (kind === 'box' || kind === 'perimeter') {
      u.uMode = { value: kind === 'perimeter' ? (perimeter?.mode ?? 1) : name === 'container' ? 3 : 0 }
      u.uRoof = { value: name === 'brick' || name === 'plaster' ? (kind === 'box' ? 1 : 0) : 0 }
      if (grime) u.uOxide = { value: name === 'brick' ? 0.1 : name === 'plaster' ? 0.3 : name === 'container' ? 0 : 0.2 }
    }
    if (kind === 'ground') {
      // without a grid the sampler still needs a texture: a black 1 x 1 one gives no contact shade
      u.tCon = { value: contact?.texture ?? noContact() }
      u.uConR = { value: new THREE.Vector4(...(contact?.rect ?? [0, 0, 1, 1])) }
      u.uConS = { value: WORLD.detail.contact.strength }
      const sets = [WORLD.materials.ground, WORLD.materials.asphalt, WORLD.materials.apron]
      u.tDiff1 = { value: textures.asphalt.diff }
      u.tNor1 = { value: textures.asphalt.nor }
      u.tArm1 = { value: textures.asphalt.arm }
      u.tDiff2 = { value: textures.apron.diff }
      u.tNor2 = { value: textures.apron.nor }
      u.tArm2 = { value: textures.apron.arm }
      u.uMean1 = { value: new THREE.Vector3(...sets[1]!.mean) }
      u.uNorm1 = { value: new THREE.Vector3(...sets[1]!.norm) }
      u.uMean2 = { value: new THREE.Vector3(...sets[2]!.mean) }
      u.uNorm2 = { value: new THREE.Vector3(...sets[2]!.norm) }
      const pal = ground?.palettes ?? [LOOK.palette.ground, LOOK.world.zones.asphalt, LOOK.world.zones.apron]
      u.uPal0 = { value: new THREE.Color(pal[0]) }
      u.uPal1 = { value: new THREE.Color(pal[1]) }
      u.uPal2 = { value: new THREE.Color(pal[2]) }
      u.uCt = { value: new THREE.Vector3(...sets.map((s) => s.contrast)) }
      u.uTl = { value: new THREE.Vector3(...sets.map((s) => s.tile)) }
      u.uAo3 = { value: new THREE.Vector3(...sets.map((s) => s.ao)) }
      const zones = (ground?.zones ?? []).slice(0, MAX_ZONES)
      u.uZn = { value: zones.length }
      u.uZone = { value: Array.from({ length: MAX_ZONES }, (_, i) => new THREE.Vector4(...(zones[i]?.r ?? [0, 0, 0, 0]))) }
      u.uZk = { value: Array.from({ length: MAX_ZONES }, (_, i) => zones[i]?.kind ?? 0) }
      u.uPuddles = { value: WORLD.puddles ? 1 : 0 }
      u.uSkyRefl = { value: new THREE.Color(ground?.skyRefl ?? LOOK.world.hemisphere.sky) }
    }
    if (kind === 'perimeter') {
      const colours = [...(perimeter?.colours ?? [])].map((c) => new THREE.Color(c))
      while (colours.length < 4) colours.push(new THREE.Color(0xffffff))
      u.uCont = { value: colours.map((c) => new THREE.Vector3(c.r, c.g, c.b)) }
    }
    const chunk = THREE.ShaderChunk
    const isGround = kind === 'ground'
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${chunk.common}\n${COMMON_V}`)
      .replace('#include <begin_vertex>', `${chunk.begin_vertex}\n${BEGIN_V}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${chunk.common}\n${isGround ? GROUND_COMMON_F : commonF(grime)}`)
      .replace('#include <color_fragment>', `${chunk.color_fragment}\n${isGround ? GROUND_COLOR_F : colorF(grime)}`)
      .replace('#include <roughnessmap_fragment>', `${chunk.roughnessmap_fragment}\n${isGround ? GROUND_ROUGH_F : ROUGH_F}`)
      .replace('#include <normal_fragment_maps>', `${chunk.normal_fragment_maps}\n${isGround ? GROUND_NORMAL_F : NORMAL_F}`)
      .replace('#include <aomap_fragment>', `${chunk.aomap_fragment}\n${isGround ? GROUND_AO_F : AO_F}`)
    if (isGround) shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `${chunk.emissivemap_fragment}\n${GROUND_EMISSIVE_F}`)
  }
  m.customProgramCacheKey = () => `bl-world-${kind}${grime ? '' : kind === 'box' || kind === 'perimeter' ? '-plain' : ''}`
  return m
}
