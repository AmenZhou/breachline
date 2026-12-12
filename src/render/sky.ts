// BL-108: the photographed sky. One equirect lookup on the sky dome, rotated so the picture's own sun lands on the light's azimuth, with its own
// ACES and sRGB (the dome stays `toneMapped false`, so the horizon equals the fog colour), the far hills as a silhouette by azimuth, and a fade to the
// fog colour near the horizon. No sun disc is drawn in code: the picture's sun is the one sun. Drawing only; nothing here touches the sim.
import * as THREE from 'three'
import { LOOK, worldSunDirection } from './look'

/** The far hills of BL-109: a sum of five sines of the azimuth. The core is at most `base + sum(amp)` = 0.0465 above the horizon (sine of the elevation), the edge adds `edge`. */
export const HILLS = {
  base: 0.022,
  terms: [[0.011, 3, 1.0], [0.007, 7, 2.0], [0.004, 17, 0.0], [0.0025, 41, 0.5]] as [number, number, number][],
  edge: 0.0015,
}
/** The highest the silhouette reaches over any azimuth, as the sine of the elevation (0.048 = 2.75 degrees). */
export const hillsMaxSine = (): number => HILLS.base + HILLS.terms.reduce((s, [a]) => s + a, 0) + HILLS.edge

const num = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v))
const HILL_TERMS = HILLS.terms.map(([a, k, p]) => ` + ${num(a)} * sin(${num(k)} * az${p ? ` + ${num(p)}` : ''})`).join('')

/** The aces step and its saturation, in JS: exposure, tint, ACES, saturation; linear in, linear out (the shader does the same per pixel). */
export function skyTone(c: [number, number, number]): [number, number, number] {
  const s = LOOK.world.skyTone
  const aces = (x: number): number => Math.max(0, Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)))
  const t = c.map((v, k) => aces(v * s.exposure * s.tint[k]!)) as [number, number, number]
  const l = 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2]
  return t.map((v) => Math.max(0, l + (v - l) * s.saturation)) as [number, number, number]
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

/** The sky colour of a direction (linear, tone mapped, fogged near the horizon). `skyHdr` alone is the picture (the figure environment uses it). */
export const SKY_GLSL = /* glsl */ `
uniform sampler2D tSky;
uniform float uYaw;
uniform float uExposure;
uniform float uSat;
uniform vec3 uTint;
uniform vec3 uFog;
uniform vec3 uHill;
const float SKY_PI = 3.14159265;
vec3 skyHdr(vec3 d) {
  float ca = cos(uYaw);
  float sa = sin(uYaw);
  vec3 r = vec3(d.x * ca - d.z * sa, d.y, d.x * sa + d.z * ca);
  vec2 uv = vec2(atan(r.z, r.x) / (2.0 * SKY_PI) + 0.5, asin(clamp(r.y, -1.0, 1.0)) / SKY_PI + 0.5);
  return texture2D(tSky, uv).rgb;
}
vec3 acesN(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 skyColor(vec3 d) {
  vec3 c = acesN(min(skyHdr(d), vec3(64.0)) * uExposure * uTint);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(vec3(0.0), vec3(l) + (c - vec3(l)) * uSat);
  float e = d.y;
  float az = atan(d.z, d.x);
  float hh = ${num(HILLS.base)}${HILL_TERMS};
  float hm = 1.0 - smoothstep(hh - ${num(HILLS.edge)}, hh + ${num(HILLS.edge)}, e);
  c = mix(c, mix(uHill, uFog, 0.45), hm * step(0.0, e));
  float f = 1.0 - smoothstep(0.0, 0.2, e);
  return mix(c, uFog, clamp(f * 0.85 + step(e, 0.0) * 0.15, 0.0, 1.0));
}
`

const FRAG = /* glsl */ `
${SKY_GLSL}
varying vec3 vDir;
void main() {
  gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0);
  #include <colorspace_fragment>
}
`

// the figure environment: the same picture, linear, not tone mapped, a little dimmer (the sheen of BL-104 was a faint dome)
const FRAG_ENV = /* glsl */ `
${SKY_GLSL}
varying vec3 vDir;
void main() { gl_FragColor = vec4(min(skyHdr(normalize(vDir)), vec3(12.0)) * 0.55, 1.0); }
`

/** The azimuth of the picture's own sun, in three's equirect frame (u = atan2(z, x) / 2pi + 0.5), radians. */
export const skySunAzimuth = (): number => ((LOOK.world.skyFile.sunPixel[0] + 0.5) / LOOK.world.skyFile.width - 0.5) * 2 * Math.PI
/** The azimuth of the light, radians. */
export const lightAzimuth = (): number => {
  const d = worldSunDirection()
  return Math.atan2(d.z, d.x)
}

/** The uniforms of the sky shader. The objects are shared by every material that reads the sky (the sea), so the texture is uploaded once. */
export function skyUniforms(texture: THREE.Texture): Record<string, THREE.IUniform> {
  const s = LOOK.world.skyTone
  return {
    tSky: { value: texture },
    uYaw: { value: skySunAzimuth() - lightAzimuth() },
    uExposure: { value: s.exposure },
    uSat: { value: s.saturation },
    uTint: { value: new THREE.Vector3(...s.tint) },
    uFog: { value: new THREE.Color(LOOK.world.fog.color) },
    uHill: { value: new THREE.Color(s.hills) },
  }
}

/**
 * The sky dome of the photographed sky: the dome of BL-102 (radius 280, `followCamera` puts it on the camera), drawn last in the opaque list
 * (`renderOrder` 100, depth test on, no depth write), so the walls' depth rejects the covered sky pixels early.
 */
export function createHdrSky(texture: THREE.Texture, uniforms: Record<string, THREE.IUniform> = skyUniforms(texture)): THREE.Mesh {
  const s = LOOK.sky
  const material = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, toneMapped: false, vertexShader: VERT, fragmentShader: FRAG, uniforms })
  const sky = new THREE.Mesh(new THREE.SphereGeometry(s.radius, s.widthSegments, s.heightSegments), material)
  sky.name = 'sky'
  sky.renderOrder = LOOK.world.renderOrder.dome
  sky.frustumCulled = false
  return sky
}

/** The material that the figure environment is baked from: the same sky, in the form the PMREM generator wants (linear, no tone mapping). */
export const skyEnvironmentMaterial = (texture: THREE.Texture): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, vertexShader: VERT, fragmentShader: FRAG_ENV, uniforms: skyUniforms(texture) })
