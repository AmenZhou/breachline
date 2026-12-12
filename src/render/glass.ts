// BL-117: the window glass with the world on. Today's material (MeshLambertMaterial, colour 0xbfeeea, opacity 0.3, both faces, no depth write, no shadow) gains one
// shader patch: the colour mixes towards the horizon (fog) colour by a Schlick term with F0 0.04, a procedural dirt mask (the `hash` of look.ts as GLSL, no texture) adds
// at most `dirtMax` of opacity, and the opacity is 0.3 head-on and never above 0.55 at any angle, so a soldier behind a window stays as visible as today (BL-86).
// No texture, no light, no draw call of its own; the program is compiled with the scene.
import * as THREE from 'three'
import { LOOK } from './look'

/** `glassOpacity(cos, dirt)` of the shader in JS: cos is the cosine of the angle between the view and the pane normal, dirt 0 to 1. */
export function glassOpacity(cosTheta: number, dirt = 0): number {
  const { f0, base, gain, dirtMax, cap } = LOOK.world.glass
  const c = Math.min(Math.max(cosTheta, 0), 1)
  const f = f0 + (1 - f0) * (1 - c) ** 5
  return Math.min(base + (gain * (f - f0)) / (1 - f0) + dirtMax * Math.min(Math.max(dirt, 0), 1), cap)
}

/** The Schlick term F = F0 + (1 - F0) (1 - cos)^5 that mixes the colour towards the horizon. */
export const schlick = (cosTheta: number): number => LOOK.world.glass.f0 + (1 - LOOK.world.glass.f0) * (1 - Math.min(Math.max(cosTheta, 0), 1)) ** 5

const VERT = /* glsl */ `
varying vec3 vGlP;
varying vec3 vGlS;
`
const BEGIN_V = /* glsl */ `
vGlP = transformed;
#ifdef USE_INSTANCING
  vGlS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#else
  vGlS = vec3(1.0);
#endif
`

/** The constants are written into the source from `LOOK.world.glass`, so the test reads the numbers from the shader and the code. */
const fragment = (): { common: string; patch: string } => {
  const { f0, base, gain, dirtMax, cap } = LOOK.world.glass
  const f = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v))
  return {
    common: /* glsl */ `
varying vec3 vGlP;
varying vec3 vGlS;
uniform vec3 uHorizon;
float glHash(float i) { return fract(sin(i * 12.9898 + 4.1) * 43758.5453); }
`,
    patch: /* glsl */ `
{
  float gc = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
  float gF = ${f(f0)} + ${f(1 - f0)} * pow(1.0 - gc, 5.0);
  float along = vGlS.x > vGlS.z ? (0.5 - abs(vGlP.x)) * vGlS.x : (0.5 - abs(vGlP.z)) * vGlS.z;
  float gEdge = 1.0 - smoothstep(0.0, 0.25, min(along, (0.5 - abs(vGlP.y)) * vGlS.y));
  float gLow = 1.0 - smoothstep(0.0, 0.33, vGlP.y + 0.5);
  float gSpeck = glHash(floor(vGlP.x * vGlS.x * 6.0) + 31.0 * floor(vGlP.y * vGlS.y * 6.0) + 57.0 * floor(vGlP.z * vGlS.z * 6.0));
  float gDirt = clamp(0.6 * gLow + 0.6 * gEdge, 0.0, 1.0) * (0.4 + 0.6 * gSpeck);
  diffuseColor.a = min(${f(base)} + ${f(gain)} * (gF - ${f(f0)}) / ${f(1 - f0)} + ${f(dirtMax)} * gDirt, ${f(cap)});
  outgoingLight = mix(outgoingLight, uHorizon, gF);
}
`,
  }
}

/** The window glass material: today's Lambert plus the patch above. `horizon` is the colour of the fog of the scene that draws it. */
export function glassMaterial(color: number, horizon: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color, transparent: true, opacity: LOOK.world.glass.base, side: THREE.DoubleSide, depthWrite: false })
  const { common, patch } = fragment()
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uHorizon = { value: new THREE.Color(horizon) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEGIN_V}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${common}`)
      .replace('#include <opaque_fragment>', `${patch}\n#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => 'bl-glass'
  return m
}
