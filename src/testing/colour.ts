// Colour helpers for the render tests (BL-98, BL-102, BL-104, BL-105): sRGB hex to CIE Lab (D65), the CIE76 difference, and a copy of three's
// lighting formulas (lit brightness in linear light, ACES at exposure 1.0, sRGB) so a test can say what a surface shows under the BL-102 rig.
import { LOOK } from '../render/look'

export type V3 = [number, number, number]

export const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
export const enc = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)
export const srgb = (hex: number): V3 => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]
const dot = (a: number[], b: number[]): number => a.reduce((s, v, i) => s + v * b[i]!, 0)
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a)
  return [a[0] / l, a[1] / l, a[2] / l]
}
/** A light rig: the sun (colour, intensity, direction towards it) and the hemisphere (sky and ground colour, intensity). */
export interface Rig {
  sun: { color: number; intensity: number; direction: V3 }
  hemisphere: { sky: number; ground: number; intensity: number }
}
/** BL-102's rig, the WORLD-off look. */
export const OLD_RIG: Rig = { sun: { color: LOOK.sun.color, intensity: LOOK.sun.intensity, direction: unit(LOOK.sun.direction) }, hemisphere: LOOK.hemisphere }
/** BL-108's rig, the photographed sky's: the sun at 40 degrees and the hemisphere from the sky file. */
const worldDirection = (): V3 => {
  const { azimuthFrom, elevationDeg } = LOOK.world.sun
  const e = (elevationDeg * Math.PI) / 180
  const h = Math.hypot(...azimuthFrom)
  return [(azimuthFrom[0] / h) * Math.cos(e), Math.sin(e), (azimuthFrom[1] / h) * Math.cos(e)]
}
export const NEW_RIG: Rig = { sun: { color: LOOK.world.sun.color, intensity: LOOK.world.sun.intensity, direction: worldDirection() }, hemisphere: LOOK.world.hemisphere }

/** The three normals of a rig: up-facing, facing the sun, and horizontal facing away from the sun (shade). */
export const normalsOf = (rig: Rig): Record<'up' | 'sun' | 'shade', V3> => ({ up: [0, 1, 0], sun: rig.sun.direction, shade: unit([-rig.sun.direction[0], 0, -rig.sun.direction[2]]) })
/** The three normals of the rules under BL-102's rig. */
export const NORMALS: Record<'up' | 'sun' | 'shade', V3> = normalsOf(OLD_RIG)
const ACES_IN = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]]
const ACES_OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]]
const mulV = (m: number[][], v: number[]): V3 => m.map((r) => dot(r, v)) as V3
const aces = (c: number[]): V3 =>
  mulV(ACES_OUT, mulV(ACES_IN, c.map((x) => x / 0.6)).map((x) => (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081))).map((x) => Math.min(1, Math.max(0, x))) as V3

/** The sRGB-encoded colour a Lambert surface of linear albedo `albedo` shows under this rig for a normal: sun and hemisphere, ACES, sRGB. */
export function lit(albedo: V3, n: V3, rig: Rig = OLD_RIG): V3 {
  const sun = srgb(rig.sun.color).map(lin)
  const sky = srgb(rig.hemisphere.sky).map(lin)
  const ground = srgb(rig.hemisphere.ground).map(lin)
  const cos = Math.max(dot(n, rig.sun.direction), 0)
  const w = 0.5 + 0.5 * n[1]
  const out = albedo.map((a, i) => (a * (rig.sun.intensity * sun[i]! * cos + (ground[i]! + (sky[i]! - ground[i]!) * w) * rig.hemisphere.intensity)) / Math.PI)
  return aces(out.map((x) => x * LOOK.exposure)).map(enc) as V3
}
/** `lit` for an sRGB hex colour; the multiplier acts on the sRGB channels, the stricter case. */
export const litHex = (hex: number, n: V3, multiplier = 1, rig: Rig = OLD_RIG): V3 => lit(srgb(hex).map((v) => lin(v * multiplier)) as V3, n, rig)

/** sRGB (0..1 channels) to CIE Lab (D65). */
function labOf(e: V3): V3 {
  const [r, g, b] = e.map(lin) as V3
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b
  const Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}

/** CIE76 difference between two sRGB colours given as 0..1 channel triples (what `lit` returns). */
export const cie76 = (a: V3, b: V3): number => Math.hypot(...(labOf(a).map((v, i) => v - labOf(b)[i]!) as V3))

/** CIE76 colour difference between two sRGB hex colours, unlit. */
export function cie76Hex(a: number, b: number): number {
  return cie76(srgb(a), srgb(b))
}

/** CIE76 difference between two sRGB colours given as 0..255 channel triples (a screenshot pixel). */
export function cie76Rgb(a: number[], b: number[]): number {
  return cie76Hex((a[0]! << 16) | (a[1]! << 8) | a[2]!, (b[0]! << 16) | (b[1]! << 8) | b[2]!)
}
