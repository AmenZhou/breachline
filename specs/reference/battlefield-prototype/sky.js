// Item 1: the HDRI on the existing sky dome. Equirect lookup rotated so the HDR's sun lands on the sun light's azimuth; ACES (Narkowicz) and sRGB
// in the shader (the dome stays toneMapped:false like today, so the horizon equals the fog); below ~10 degrees the picture mixes to the fog colour, which
// is the tone-mapped mean of the HDR's own horizon band; far hills are a silhouette by azimuth drawn in the same shader (no geometry).
import * as THREE from 'three'
import { linToHex } from './assets.js'

export const SKY_CFG = { exposure: 1.15, saturation: 1.22, tint: [0.9, 1.0, 1.12], radius: 280 }

const aces = (x) => Math.max(0, Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)))
/** The shader's colour step in JS: exposure, tint, ACES, saturation; linear in, linear out. */
export function skyTone(c, cfg = SKY_CFG) {
  const t = c.map((v, k) => aces(v * cfg.exposure * cfg.tint[k]))
  const l = 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2]
  return t.map((v) => Math.max(0, l + (v - l) * cfg.saturation))
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
export const SKY_GLSL = /* glsl */ `
uniform sampler2D tSky;
uniform float uYaw;       // alpha = phi_hdr - phi_light
uniform float uExposure;
uniform float uSat;
uniform vec3 uTint;
uniform vec3 uFog;
uniform vec3 uHill;
const float SKY_PI = 3.14159265;
vec3 skyHdr(vec3 d) {
  float ca = cos(uYaw), sa = sin(uYaw);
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
  // far hills: a silhouette in azimuth, a hazy slate, just above the horizon
  float az = atan(d.z, d.x);
  float hh = 0.022 + 0.011 * sin(3.0 * az + 1.0) + 0.007 * sin(7.0 * az + 2.0) + 0.004 * sin(17.0 * az) + 0.0025 * sin(41.0 * az + 0.5);
  float hm = 1.0 - smoothstep(hh - 0.0015, hh + 0.0015, e);
  c = mix(c, mix(uHill, uFog, 0.45), hm * step(0.0, e));
  // the horizon haze: the picture fades to the fog colour towards the horizon and is the fog colour at and below it
  float f = 1.0 - smoothstep(0.0, 0.2, e);
  return mix(c, uFog, clamp(f * 0.85 + step(e, 0.0) * 0.15, 0.0, 1.0));
}
`
const FRAG = /* glsl */ `
${SKY_GLSL}
varying vec3 vDir;
void main() {
  vec3 c = skyColor(normalize(vDir));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}
`
// the figure environment: the same sky, linear, not tone mapped, a little dimmer (BL-104's sheen was a faint dome)
const FRAG_ENV = /* glsl */ `
${SKY_GLSL}
varying vec3 vDir;
void main() { gl_FragColor = vec4(min(skyHdr(normalize(vDir)), vec3(12.0)) * 0.55, 1.0); }
`

export function skyUniforms(sky, lightAzimuth, fogLinear, cfg = SKY_CFG) {
  return {
    tSky: { value: sky.tex },
    uYaw: { value: sky.sunAzimuthRad - lightAzimuth },
    uExposure: { value: cfg.exposure },
    uSat: { value: cfg.saturation },
    uTint: { value: new THREE.Vector3(...cfg.tint) },
    uFog: { value: new THREE.Color().setRGB(...fogLinear) },
    uHill: { value: new THREE.Color(0x6f8190) },
  }
}

/** Replaces the game's dome material. `last`: drawn at the end of the opaque list with the depth test on, so covered sky pixels are rejected early. */
export function protoSky(sky, lightAzimuth, fogLinear, last = true) {
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: last, fog: false, toneMapped: false, vertexShader: VERT, fragmentShader: FRAG, uniforms: skyUniforms(sky, lightAzimuth, fogLinear) })
  return mat
}

/** PMREM of the same sky for soldiers and guns (the world keeps scene.environment null). */
export function skyEnvironment(renderer, sky, lightAzimuth, fogLinear) {
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, vertexShader: VERT, fragmentShader: FRAG_ENV, uniforms: skyUniforms(sky, lightAzimuth, fogLinear) })
  const s = new THREE.Scene()
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat))
  const gen = new THREE.PMREMGenerator(renderer)
  const rt = gen.fromScene(s, 0, 0.1, 100)
  gen.dispose()
  return rt.texture
}

/** The sun and fill numbers derived from the HDR. */
export function skyNumbers(sky) {
  const horizon = skyTone(sky.horizonBand)
  const mid = skyTone(sky.midBand)
  const zen = skyTone(sky.zenithBand)
  return { fogHex: linToHex(horizon), fogLinear: horizon, midHex: linToHex(mid), zenithHex: linToHex(zen), upperMeanHex: linToHex(skyTone(sky.upper)) }
}
