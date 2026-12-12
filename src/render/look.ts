// The look of the world (BL-102): bright, stylised daylight. Drawing only; nothing here touches the sim or a map box. Every number of
// the requirement lives in `LOOK`, except the colour tokens of the soldiers and guns (NEUTRAL_TOKENS, GUN_TOKENS, VIEW_TOKENS) and the
// numbers inside the shader strings below (the surface detail and the sky). The look is procedural: colours, sky, noise, edge wear and
// floor joints are numbers and shader code (BL-13, BL-14). One exception: when the 15 image files of BL-105 are loaded, world.ts draws
// the fine detail of concrete, container, metal, wood and the ground from them; this procedural look is the fallback and is unchanged.
import * as THREE from 'three'
import type { MapData } from '../map/map'

export const LOOK = {
  /** S2: the sun casts shadows on the world. A code constant, not a switch; false is the frame-rate fallback (S1 only). */
  shadows: true,
  /** Material colour of each box material and of the ground (sRGB hex). The container colour is per box, see `containers`. */
  palette: { concrete: 0xd8d0bf, metal: 0x2a8478, wood: 0xa8794a, water: 0x19b3c4, glass: 0xbfeeea, ground: 0xd6c8a6, container: 0xffffff },
  /** Per-box container colours, picked by `floor(hash(b) * 4)`: brick, teal, mustard, off-white (the colour is called brick, C13). */
  containers: [0xcf5a45, 0x3a9a9c, 0xe6c04a, 0xe4e0d4],
  /** Every other box gets the grey factor `greyBase + greyRange * hash(b + 7)` on all channels (linear). */
  instance: { greyBase: 0.92, greyRange: 0.08, greySeed: 7 },
  hemisphere: { sky: 0xbfe0ff, ground: 0xb59f78, intensity: 1.25 },
  /** `direction` points towards the sun (not normalised): 47.7 degrees up, from the south-west. The sun stands `distance` from the map centre. */
  sun: { color: 0xfff0d0, intensity: 2.5, direction: [-30, 55, 40] as [number, number, number], distance: 120 },
  exposure: 1.0,
  sky: { radius: 280, widthSegments: 32, heightSegments: 16, top: 0x2f86d6, horizon: 0xcfeaf8, ground: 0xb8c6c8, glow: 0xfff3d0 },
  /** The fog colour equals the sky's horizon colour, so far walls fade into the horizon band. */
  fog: { color: 0xcfeaf8, near: 60, far: 180 },
  /** `radius` is the PCF blur radius (owner direction 2026-12-09; three.js's default is 1). */
  shadow: { mapSize: 2048, near: 20, far: 260, bias: -0.0004, normalBias: 0.04, radius: 2.5, margin: 2 },
  /**
   * BL-108: the light, fog and sky of the photographed sky. Drawn when the world set holds the sky file and `WORLD.enabled` is true; every
   * value above is the fallback (BL-102's look, H6). `hemisphere.sky` and `fog.color` are `skyTone` of the file's upper hemisphere and of
   * its horizon band (written by hand from `scripts` output of the build, pinned against the file by a test). The sun keeps today's azimuth
   * (`azimuthFrom` is the old horizontal direction (x, z)) and stands `elevationDeg` above the horizon.
   */
  world: {
    sun: { color: 0xffe2b4, intensity: 2.8, elevationDeg: 40, azimuthFrom: [-30, 40] as [number, number] },
    hemisphere: { sky: 0xc2d2e7, ground: 0xa8946e, intensity: 1.5 },
    fog: { color: 0xc7d1e0, near: 45, far: 285 },
    /** Palette colours that differ under the new light: wood 0xa8794a is 19.78 CIE76 from Ashfall on a sun-facing face under it (BL-102's rule: 20), the nudge is 1.7 of 255. */
    palette: { wood: 0xa7784b } as Partial<Record<'wood', number>>,
    /** The colour step of the sky shader (`skyTone` in sky.ts does the same in JS) and the far hills' colour. */
    skyTone: { exposure: 1.15, saturation: 1.22, tint: [0.9, 1.0, 1.12] as [number, number, number], hills: 0x6f8190 },
    /** The sky file's own sun (the brightest 3 x 3 block, pixel of a 1024 x 512 picture) and the bands of rows (degrees of elevation) the fog and hemisphere colours are the means of. */
    skyFile: { width: 1024, height: 512, sunPixel: [609, 119] as [number, number], horizonBand: [0.5, 4] as [number, number], upperBand: [0, 90] as [number, number], clamp: 8 },
    /** The sky dome is drawn after everything opaque; the backdrop (apron, sea, skyline) just before it. */
    renderOrder: { backdrop: 50, dome: 100 },
    /** BL-110: the colour of the two new wall kinds (sRGB hex; brick starts darker and less orange than the prototype's 0xb4614f). */
    kinds: { brick: 0x6d4b40, plaster: 0xd8c08a },
    /** BL-111: the colour of the asphalt and the worn apron zones (the earth keeps `palette.ground`). */
    zones: { asphalt: 0x8c8780, apron: 0xaaa59a },
    /** BL-117: the glass with the world on. Opacity is `base` head-on, rises by `gain` times the Schlick term, plus up to `dirtMax` of dirt, and never passes `cap`. */
    glass: { f0: 0.04, base: 0.3, gain: 0.17, dirtMax: 0.08, cap: 0.55 },
  },
}

/** The sun of `LOOK.world`, towards the sun, normalised: today's azimuth at 40 degrees. */
export function worldSunDirection(): THREE.Vector3 {
  const { azimuthFrom, elevationDeg } = LOOK.world.sun
  const e = (elevationDeg * Math.PI) / 180
  const h = Math.hypot(azimuthFrom[0], azimuthFrom[1])
  return new THREE.Vector3((azimuthFrom[0] / h) * Math.cos(e), Math.sin(e), (azimuthFrom[1] / h) * Math.cos(e))
}

/** `hash(i) = frac(sin(i * 12.9898 + 4.1) * 43758.5453)`: the per-box colour pick, stable between builds. */
export function hash(i: number): number {
  const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453
  return x - Math.floor(x)
}

/** The sun's direction (towards the sun), normalised. */
export const sunDirection = (): THREE.Vector3 => new THREE.Vector3(...LOOK.sun.direction).normalize()

/** The fields of a WebGLRenderer that `applyRendererLook` sets; a test can pass a plain object. */
export interface LookTarget {
  toneMapping: THREE.ToneMapping
  toneMappingExposure: number
  outputColorSpace: string
  shadowMap: { enabled: boolean; type: THREE.ShadowMapType; autoUpdate: boolean; needsUpdate: boolean }
}

/**
 * ACES tone mapping at exposure 1.0, sRGB output, and the shadow map flags that follow `LOOK.shadows`. Only static boxes cast, so
 * the map is drawn once (the precompile frame) and not every frame (BL-102).
 */
export function applyRendererLook(renderer: LookTarget): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = LOOK.exposure
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.shadowMap.enabled = LOOK.shadows
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = LOOK.shadows
}

/**
 * Half the side of the sun's square shadow camera: the largest |x| or |y| of the 8 corners of the map bounds in the sun camera's
 * frame (camera at the sun looking at the map centre, up (0, 1, 0), origin at the target), rounded up to a whole metre plus 2 m.
 * The 1e-6 keeps a float error from adding a metre.
 */
export function shadowHalfExtent(map: MapData, towardsSun: THREE.Vector3 = sunDirection()): number {
  const { min, max } = map.bounds
  const centre = new THREE.Vector3((min[0] + max[0]) / 2, 0, (min[2] + max[2]) / 2)
  const z = towardsSun.clone().normalize() // the camera looks along -z, so +z points at the sun
  const x = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), z).normalize()
  const y = new THREE.Vector3().crossVectors(z, x)
  let v = 0
  const p = new THREE.Vector3()
  for (const cx of [min[0], max[0]]) {
    for (const cy of [min[1], max[1]]) {
      for (const cz of [min[2], max[2]]) {
        p.set(cx, cy, cz).sub(centre)
        v = Math.max(v, Math.abs(p.dot(x)), Math.abs(p.dot(y)))
      }
    }
  }
  return Math.ceil(v - 1e-6) + LOOK.shadow.margin
}

// ---- surface detail: one patch of the Lambert shader, extending three's own chunks -----------------------------------------

const NOISE = /* glsl */ `
varying vec3 vBlW;
varying vec3 vBlP;
varying vec3 vBlS;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
`

// w: world position of the pixel (so a pattern runs on across box seams), p_local: position on the unit cube, scale: the instance scale.
const BEGIN_VERTEX = /* glsl */ `
vBlP = transformed;
#ifdef USE_INSTANCING
  vBlS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vBlW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vBlS = vec3(1.0);
  vBlW = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
`

// Everything multiplies the diffuse colour; there is no time uniform and nothing moves. BL_NO_WEAR (a test control) leaves out the edge wear.
const COLOR_FRAGMENT = /* glsl */ `
vec3 w = vBlW;
float n = 0.6 * vnoise(w.xz * 0.35 + w.y * 0.2) + 0.4 * vnoise(w.xz * 1.9 + w.y * 1.3);
diffuseColor.rgb *= mix(0.90, 1.08, n);
diffuseColor.rgb *= mix(0.74, 1.0, clamp(w.y / 1.3, 0.0, 1.0));
#ifdef BL_GROUND
  diffuseColor.rgb *= mix(0.84, 1.10, vnoise(w.xz * 0.09));
  vec2 tl = abs(fract(w.xz / 5.0 - 0.5) - 0.5) * 5.0;
  diffuseColor.rgb *= 1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.05, min(tl.x, tl.y)));
#endif
#if defined( BL_BOX ) && !defined( BL_NO_WEAR )
  vec3 pa = abs(vBlP);
  vec3 ed = (0.5 - pa) * vBlS;
  float md = (pa.x >= pa.y && pa.x >= pa.z) ? min(ed.y, ed.z) : (pa.y >= pa.z ? min(ed.x, ed.z) : min(ed.x, ed.y));
  diffuseColor.rgb *= 1.0 + 0.20 * (1.0 - smoothstep(0.0, 0.07, md));
  diffuseColor.rgb *= 1.0 - 0.10 * step(md, 0.012);
#endif
`

/** Patches the Lambert shader of `material`: `kind` 'ground' (BL_GROUND) or 'box' (BL_BOX), so three.js compiles two programs. */
export function applySurfaceDetail(material: THREE.Material, kind: 'ground' | 'box'): void {
  material.defines = { ...material.defines, [kind === 'ground' ? 'BL_GROUND' : 'BL_BOX']: '1' }
  material.onBeforeCompile = (shader) => {
    const chunk = THREE.ShaderChunk
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${chunk.common}\n${NOISE}`)
      .replace('#include <begin_vertex>', `${chunk.begin_vertex}\n${BEGIN_VERTEX}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${chunk.common}\n${NOISE}`)
      .replace('#include <color_fragment>', `${chunk.color_fragment}\n${COLOR_FRAGMENT}`)
  }
}

// ---- sky dome -----------------------------------------------------------------------------------------------------------------

export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

// The direction is normalised again here (the interpolated varying is not unit length); the dome is never rotated, so it is the world
// direction. The shader ends with the colour-space chunk only, NOT the tone-mapping chunk: three.js mixes the fog colour after tone
// mapping, so a tone-mapped sky would show a horizon that differs from the fog.
export const SKY_FRAGMENT = /* glsl */ `
uniform vec3 topColor;
uniform vec3 horizonColor;
uniform vec3 groundColor;
uniform vec3 glowColor;
uniform vec3 sunDirection;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float up = d.y;
  float s = max(dot(d, sunDirection), 0.0);
  vec3 c = mix(horizonColor, topColor, pow(clamp(up, 0.0, 1.0), 0.55));
  c = mix(c, groundColor, smoothstep(0.0, 0.25, -up));
  c += glowColor * (0.35 * pow(s, 6.0) + 0.5 * pow(s, 40.0));
  c += glowColor * 12.0 * smoothstep(0.9993, 0.9998, s);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}
`

/** The sky dome: one mesh named `sky`, placed at the camera every frame (`followCamera` in scene.ts). */
export function createSky(): THREE.Mesh {
  const s = LOOK.sky
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms: {
      topColor: { value: new THREE.Color(s.top) },
      horizonColor: { value: new THREE.Color(s.horizon) },
      groundColor: { value: new THREE.Color(s.ground) },
      glowColor: { value: new THREE.Color(s.glow) },
      sunDirection: { value: sunDirection() },
    },
  })
  const sky = new THREE.Mesh(new THREE.SphereGeometry(s.radius, s.widthSegments, s.heightSegments), material)
  sky.name = 'sky'
  sky.renderOrder = -1
  sky.frustumCulled = false
  return sky
}
