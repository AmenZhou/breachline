// Round 3 gloves and sleeves, built from sweeps (BL-98, BL-100), after specs/reference/figures-prototype-r3/hand.js. Canonical glove frame: x = palm
// normal / curl direction, y = hand axis (wrist at the origin, fingers towards +y), z = width (thumb at z = ts * 0.04).
import type { BufferGeometry, Vector3 } from 'three'
import { circ, foldTube, LEATHER, rrect, slab, sweep, V3 } from './kit'
import { MK } from './surface'
import { GUN_TOKENS, NEUTRAL_TOKENS, VIEW_TOKENS } from './tokens'

const WEB = MK.web

const jointR = (r: number, t: number): number => r * (1 + 0.1 * Math.max(0, Math.cos(t * Math.PI * 4 - Math.PI)) ** 2 - 0.05 * t)

/** A phalanx chain: a sweep through `pts` with radius `r0` tapering to `r1`, ring of `seg` points, bulging at the joints. */
function finger(pts: Vector3[], r0: number, r1: number, seg: number, hex: number, mk: number): BufferGeometry {
  const n = pts.length - 1
  return sweep(pts, (i) => circ(jointR(r0 + (r1 - r0) * (i / n), i / n), seg), V3(0, 0, 1), hex, mk)
}

/** A glove in the canonical frame; `hex` is the first-person glove token unless the caller (the third-person soldier) passes its own. */
export function glove(ts: number, hex: number = VIEW_TOKENS.glove, fine = true): BufferGeometry[] {
  const g: BufferGeometry[] = []
  const dark = NEUTRAL_TOKENS.black
  const seg = fine ? 8 : 6
  // palm and back of the hand: a tapered sweep, thicker at the heel
  const th = [0.044, 0.04, 0.036], wd = [0.074, 0.082, 0.086], ys = [0, 0.045, 0.09]
  g.push(sweep(ys.map((y) => V3(0, y, 0)), (i) => rrect(wd[i]!, th[i]!, 0.012, 2, 0, -0.002), V3(1, 0, 0), hex, LEATHER, { dir: V3(0, 1, 0) }))
  // hard knuckle plate on the back with three ridges, and a stitched edge
  g.push(slab([-0.0335, -0.0245, 0.05, 0.09, -0.034, 0.034], 0.004, dark, MK.poly, 1))
  if (fine) for (const z of [-0.016, 0, 0.016]) g.push(slab([-0.0365, -0.0335, 0.055, 0.088, z - 0.004, z + 0.004], 0.0015, dark, MK.poly, 1))
  // four fingers (index nearest the thumb), curling in +x, with joint bulges
  const lens = [1.0, 1.1, 1.0, 0.84]
  for (let i = 0; i < 4; i++) {
    const z = ts * (0.0285 - i * 0.019)
    const L = lens[i]!
    const pts = fine
      ? [V3(0.0, 0.086, z), V3(0.011, 0.088 + 0.027 * L, z), V3(0.034, 0.088 + 0.034 * L, z), V3(0.049, 0.088 + 0.012 * L, z)]
      : [V3(0.0, 0.086, z), V3(0.03, 0.088 + 0.034 * L, z), V3(0.049, 0.088 + 0.012 * L, z)]
    g.push(finger(pts, 0.0098, 0.0082, seg, hex, LEATHER))
  }
  // thumb
  g.push(finger([V3(0.004, 0.012, ts * 0.04), V3(0.014, 0.044, ts * 0.049), V3(0.034, 0.066, ts * 0.044)], 0.0125, 0.0095, seg, hex, LEATHER))
  // gauntlet: a flared leather cuff with a hook-and-loop strap and tab
  g.push(foldTube(V3(0, -0.062, 0), V3(0, 0.012, 0), (t) => 0.0405 - 0.003 * t, (t, a) => 0.0012 * Math.sin(2 * a + 5 * t), fine ? 14 : 10, fine ? 4 : 2, hex, LEATHER))
  g.push(foldTube(V3(0, -0.036, 0), V3(0, -0.02, 0), () => 0.0415, null, fine ? 14 : 10, 1, dark, WEB))
  g.push(slab([-0.054, -0.0445, -0.05, -0.02, -0.011, 0.011], 0.002, dark, WEB, 1))
  return g
}

/** A camo sleeve with wrinkles and bunching, from the wrist end a to the far end b, with an elastic cuff at a. */
export function sleeve(a: Vector3, b: Vector3, r0 = 0.037, r1 = 0.044, seg = 16): BufferGeometry[] {
  const g: BufferGeometry[] = []
  const dir = b.clone().sub(a).normalize()
  const gauss = (t: number, c: number, s: number): number => Math.exp(-(((t - c) / s) ** 2))
  g.push(foldTube(a, b, (t) => r0 + (r1 - r0) * t, (t, th) => 0.009 * Math.sin(3 * th + 9 * t) * (0.4 + t) + 0.003 * Math.sin(7 * th - 4 * t) + 0.011 * gauss(t, 0.16, 0.05) + 0.008 * gauss(t, 0.36, 0.045) + 0.007 * gauss(t, 0.58, 0.05), seg, 16, 0xffffff, MK.camo))
  g.push(foldTube(a, a.clone().addScaledVector(dir, 0.018), () => r0 + 0.0075, null, seg, 1, GUN_TOKENS.dark, MK.fabric)) // elastic cuff band (the prototype's 0x3b3f3a is the polymer token)
  return g
}
