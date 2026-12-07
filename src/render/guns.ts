// Gun models (BL-99, BL-100): 8 classes, each drawn from boxes, prisms and cylinders in code (BL-13: nothing copied, no file).
// Model frame: the rear end of the gun at z 0, the muzzle at z -length, y 0 on the barrel axis, x 0 on the centre line.
// Drawing only: no gun number lives here. The third-person gun is one merged vertex-coloured mesh; the first-person gun
// is finer and comes as three geometries: `gun`, `spare` (the top furniture) and `hands`.
import * as THREE from 'three'
import { box, cyl, type Ext, limb, merge, prism } from './geo'

export type GunClass = 'rifle' | 'smg' | 'shotgun' | 'marksman' | 'sniper' | 'lmg' | 'launcher' | 'pistol'

/** Colour tokens of the guns (BL-102 lifted; the owner may change them at PLAYTEST). */
export const GUN_TOKENS = { body: 0x4a5258, dark: 0x30373c, tube: 0x434a50 } as const
/** Colour tokens of the first-person hands: tan glove (the glove token of BL-98, BL-102), sleeve in the Meridian team colour (the player is always team A). */
export const VIEW_TOKENS = { glove: 0x7a6e5a, sleeve: 0x5b8db8 } as const

export const GUN_CLASS: Record<string, GunClass> = {
  kestrel: 'rifle',
  hornet: 'smg',
  wren: 'smg',
  breaker12: 'shotgun',
  harrier: 'marksman',
  longwatch: 'sniper',
  gannet: 'lmg',
  hailstone: 'lmg',
  p10: 'pistol',
  petrel: 'launcher',
}

export function gunClassOf(weapon: string | null): GunClass {
  return weapon !== null && Object.hasOwn(GUN_CLASS, weapon) ? GUN_CLASS[weapon]! : 'rifle'
}

/** Butt to muzzle in metres (BL-99): the longest gun is 0.72, so a sprinting figure's muzzle stays within z -0.80. */
export const GUN_LENGTH: Record<GunClass, number> = { pistol: 0.18, smg: 0.45, rifle: 0.7, shotgun: 0.72, marksman: 0.72, sniper: 0.72, lmg: 0.72, launcher: 0.7 }

const B = GUN_TOKENS.body
const D = GUN_TOKENS.dark
const T = GUN_TOKENS.tube

interface Parts {
  body: THREE.BufferGeometry[]
  top: THREE.BufferGeometry[]
}

/** n thin plates from z a to z b, evenly spaced, for ribs and grooves (first-person detail). */
function plates(x: number, y0: number, y1: number, a: number, b: number, n: number, t: number, hex: number): THREE.BufferGeometry[] {
  return Array.from({ length: n }, (_, i) => {
    const z = a + ((b - a) * i) / Math.max(1, n - 1)
    return box([-x, x, y0, y1, z, z - t], hex)
  })
}

/** The parts of one class. `fine` is the first-person detail level: prisms for boxes, cylinders for barrels, ribs and small parts. */
function parts(cls: GunClass, fine: boolean): Parts {
  const R = (e: Ext, hex: number): THREE.BufferGeometry => (fine ? prism(e, 0.004, hex) : box(e, hex))
  const body: THREE.BufferGeometry[] = []
  const top: THREE.BufferGeometry[] = []
  switch (cls) {
    case 'pistol':
      body.push(R([-0.015, 0.015, -0.012, 0.03, 0, -0.16], B), R([-0.012, 0.012, -0.036, -0.012, -0.01, -0.14], D), box([-0.015, 0.015, -0.12, -0.03, -0.03, -0.065, -0.2], D))
      body.push(box([-0.008, 0.008, -0.056, -0.036, -0.075, -0.1], D), R([-0.009, 0.009, 0, 0.02, -0.16, -0.18], D))
      if (fine) {
        body.push(...plates(0.0165, 0.0, 0.026, -0.02, -0.07, 6, 0.005, D)) // slide serrations
        body.push(box([-0.003, 0.003, -0.05, -0.036, -0.062, -0.07], D), box([-0.012, 0.012, -0.135, -0.12, -0.03, -0.065, -0.2], B)) // trigger, magazine base
        body.push(cyl(0, 0.01, -0.16, -0.185, 0.0075, 0.0075, 8, D), box([-0.017, -0.0155, -0.1, -0.04, -0.035, -0.06, -0.2], B), box([0.0155, 0.017, -0.1, -0.04, -0.035, -0.06, -0.2], B))
        body.push(...plates(0.0165, -0.1, -0.05, -0.03, -0.06, 4, 0.004, B).map((g) => g.rotateX(-0.2).translate(0, -0.02, 0))) // grip texture
        top.push(box([-0.006, 0.006, 0.03, 0.04, -0.005, -0.016], D), box([-0.003, 0.003, 0.03, 0.039, -0.15, -0.16], D))
      }
      break
    case 'smg':
      body.push(box([-0.012, 0.012, -0.03, 0.015, 0, -0.07], D), R([-0.025, 0.025, -0.03, 0.035, -0.06, -0.3], B))
      body.push(fine ? cyl(0, 0, -0.3, -0.45, 0.011, 0.011, 8, D) : box([-0.011, 0.011, -0.011, 0.011, -0.3, -0.45], D))
      body.push(box([-0.014, 0.014, -0.095, -0.03, -0.29, -0.32], D), R([-0.014, 0.014, -0.16, -0.03, -0.14, -0.175], D), box([-0.015, 0.015, -0.105, -0.03, -0.07, -0.1, -0.25], D))
      top.push(box([-0.005, 0.005, 0.035, 0.05, -0.27, -0.285], B))
      if (fine) {
        body.push(...plates(0.0265, -0.025, 0.03, -0.12, -0.28, 5, 0.006, D), ...plates(0.0145, -0.15, -0.04, -0.145, -0.17, 3, 0.006, B))
        body.push(cyl(0, 0, -0.44, -0.46, 0.014, 0.014, 8, D), box([-0.008, 0.008, -0.045, -0.03, -0.09, -0.12], D), box([-0.012, 0.012, -0.012, 0.012, -0.03, -0.06], B))
        body.push(...plates(0.0145, -0.09, -0.035, -0.295, -0.315, 3, 0.004, B), ...plates(0.0125, -0.025, 0.012, -0.005, -0.06, 3, 0.006, B))
        top.push(box([-0.012, 0.012, 0.035, 0.042, -0.1, -0.24], D), box([-0.004, 0.004, 0.012, 0.03, -0.43, -0.44], D))
      }
      break
    case 'rifle':
      body.push(box([-0.016, 0.016, -0.055, 0.03, 0, -0.14], D), R([-0.02, 0.02, -0.035, 0.035, -0.14, -0.34], B), box([-0.014, 0.014, -0.125, -0.035, -0.15, -0.185, -0.3], D))
      body.push(box([-0.013, 0.013, -0.09, -0.035, -0.25, -0.285], D), box([-0.013, 0.013, -0.14, -0.08, -0.255, -0.29, 0.4], D), R([-0.046, 0.046, -0.04, 0.04, -0.34, -0.5], B))
      body.push(R([-0.05, 0.05, -0.044, 0.048, -0.38, -0.395], D), R([-0.05, 0.05, -0.044, 0.048, -0.44, -0.455], D))
      body.push(fine ? cyl(0, 0, -0.5, -0.7, 0.008, 0.008, 8, D) : box([-0.008, 0.008, -0.008, 0.008, -0.5, -0.7], D))
      top.push(box([-0.005, 0.005, 0.008, 0.045, -0.65, -0.665], D), box([-0.014, 0.014, 0.035, 0.082, -0.18, -0.3], B))
      if (fine) {
        body.push(...plates(0.0465, -0.042, 0.042, -0.35, -0.49, 5, 0.004, D), ...plates(0.0135, -0.1, -0.04, -0.26, -0.285, 3, 0.004, B))
        body.push(cyl(0, 0, -0.66, -0.7, 0.012, 0.012, 8, D), box([-0.016, 0.016, -0.03, 0.01, -0.12, -0.14], D), box([-0.008, 0.008, -0.025, -0.012, -0.145, -0.2], D))
        body.push(box([-0.003, 0.003, 0.02, 0.035, -0.17, -0.19], D), box([-0.017, 0.017, -0.06, -0.035, -0.19, -0.23], D))
        top.push(box([-0.012, 0.012, 0.035, 0.045, -0.3, -0.34], D), box([-0.004, 0.004, 0.045, 0.06, -0.3, -0.31], D), box([-0.016, 0.016, 0.082, 0.09, -0.18, -0.3], D))
      }
      break
    case 'shotgun':
      body.push(box([-0.02, 0.02, -0.065, 0.04, 0, -0.2], D), box([-0.016, 0.016, -0.05, 0, -0.2, -0.27], D), R([-0.025, 0.025, -0.035, 0.035, -0.2, -0.36], B))
      body.push(fine ? cyl(0, 0.017, -0.36, -0.72, 0.013, 0.013, 8, B) : box([-0.013, 0.013, 0.004, 0.03, -0.36, -0.72], B))
      body.push(fine ? cyl(0, -0.017, -0.36, -0.64, 0.011, 0.011, 8, D) : box([-0.011, 0.011, -0.03, -0.005, -0.36, -0.64], D))
      body.push(R([-0.026, 0.026, -0.045, -0.003, -0.42, -0.56], D), R([-0.024, 0.024, -0.034, 0.04, -0.5, -0.54], D))
      top.push(box([-0.004, 0.004, 0.03, 0.045, -0.7, -0.71], B))
      if (fine) {
        body.push(...plates(0.0205, -0.06, 0.035, -0.01, -0.19, 4, 0.005, B), ...plates(0.0265, -0.045, -0.003, -0.43, -0.55, 5, 0.004, B), box([-0.014, 0.014, -0.012, 0.012, -0.64, -0.66], D))
        body.push(box([-0.01, 0.01, -0.01, 0.0, -0.1, -0.2], D), box([-0.017, 0.017, -0.065, -0.045, -0.02, -0.04], D), cyl(0, 0.017, -0.7, -0.72, 0.016, 0.016, 8, D))
        top.push(box([-0.008, 0.008, 0.03, 0.037, -0.37, -0.69], D), box([-0.01, 0.01, 0.035, 0.05, -0.24, -0.26], B))
      }
      break
    case 'marksman':
      body.push(box([-0.016, 0.016, -0.06, 0.03, 0, -0.16], D), box([-0.014, 0.014, 0.03, 0.05, -0.02, -0.12], D), R([-0.02, 0.02, -0.035, 0.035, -0.16, -0.36], B))
      body.push(box([-0.014, 0.014, -0.115, -0.035, -0.18, -0.21, -0.3], D), box([-0.014, 0.014, -0.07, -0.035, -0.27, -0.3], D), R([-0.018, 0.018, -0.015, 0.026, -0.36, -0.5], B))
      body.push(fine ? cyl(0, 0, -0.5, -0.72, 0.008, 0.008, 8, D) : box([-0.008, 0.008, -0.008, 0.008, -0.5, -0.72], D))
      top.push(box([-0.02, 0.02, 0.04, 0.064, -0.14, -0.34], B), box([-0.028, 0.028, 0.037, 0.07, -0.14, -0.16], B), box([-0.028, 0.028, 0.037, 0.07, -0.32, -0.34], B))
      if (fine) {
        body.push(...plates(0.0185, -0.022, 0.03, -0.37, -0.49, 4, 0.004, D), ...plates(0.0145, -0.075, -0.04, -0.275, -0.295, 2, 0.004, B))
        body.push(cyl(0, 0, -0.69, -0.72, 0.012, 0.012, 8, D), box([-0.016, 0.016, -0.04, 0.0, -0.1, -0.16], D), box([-0.008, 0.008, -0.03, -0.012, -0.17, -0.2], D))
        body.push(box([-0.012, 0.012, -0.04, -0.03, -0.37, -0.45], D), box([-0.017, 0.017, -0.06, -0.035, -0.19, -0.22], D))
        body.push(...plates(0.0165, -0.055, 0.025, -0.02, -0.15, 4, 0.005, B))
        top.push(box([-0.012, 0.012, 0.035, 0.044, -0.18, -0.22], D), box([-0.012, 0.012, 0.035, 0.044, -0.26, -0.3], D))
      }
      break
    case 'sniper':
      body.push(box([-0.02, 0.02, -0.09, 0.03, 0, -0.18], D), box([-0.015, 0.015, 0.03, 0.05, -0.02, -0.14], D), R([-0.02, 0.02, -0.03, 0.035, -0.18, -0.36], B))
      body.push(box([-0.014, 0.014, -0.1, -0.03, -0.2, -0.23, -0.3], D), fine ? cyl(0, 0, -0.36, -0.72, 0.009, 0.009, 8, B) : box([-0.009, 0.009, -0.009, 0.009, -0.36, -0.72], B))
      body.push(R([-0.014, 0.014, -0.014, 0.014, -0.66, -0.72], D), box([0.022, 0.06, 0, 0.014, -0.24, -0.26], D), box([0.056, 0.072, -0.006, 0.02, -0.235, -0.265], D))
      top.push(box([-0.026, 0.026, 0.04, 0.088, -0.1, -0.36], B), box([-0.034, 0.034, 0.036, 0.1, -0.1, -0.14], B), box([-0.034, 0.034, 0.036, 0.1, -0.32, -0.36], B))
      if (fine) {
        body.push(...plates(0.0095, -0.01, 0.01, -0.4, -0.64, 5, 0.004, D), box([-0.016, 0.016, -0.04, 0.0, -0.1, -0.18], D), box([-0.008, 0.008, -0.03, -0.012, -0.19, -0.23], D))
        body.push(box([-0.012, 0.012, -0.07, -0.03, -0.3, -0.34], D), box([-0.017, 0.017, -0.06, -0.03, -0.21, -0.25], D), box([-0.02, 0.02, -0.075, -0.065, -0.01, -0.17], D))
        body.push(...plates(0.02, -0.08, 0.025, -0.02, -0.17, 4, 0.005, B), ...plates(0.0225, -0.025, 0.03, -0.2, -0.34, 3, 0.004, D))
        top.push(box([-0.012, 0.012, 0.035, 0.044, -0.16, -0.2], D), box([-0.012, 0.012, 0.035, 0.044, -0.26, -0.3], D), box([-0.034, -0.02, 0.05, 0.062, -0.2, -0.24], D), box([0.02, 0.034, 0.05, 0.062, -0.2, -0.24], D))
      }
      break
    case 'lmg':
      body.push(box([-0.018, 0.018, -0.065, 0.035, 0, -0.16], D), R([-0.03, 0.03, -0.04, 0.04, -0.16, -0.36], B), box([-0.015, 0.015, -0.125, -0.04, -0.2, -0.235, -0.3], D))
      body.push(R([-0.05, 0.05, -0.145, -0.04, -0.26, -0.34], D), R([-0.048, 0.048, -0.035, 0.04, -0.36, -0.56], B), R([-0.052, 0.052, -0.039, 0.044, -0.4, -0.415], D), R([-0.052, 0.052, -0.039, 0.044, -0.47, -0.485], D))
      body.push(fine ? cyl(0, 0, -0.56, -0.72, 0.009, 0.009, 8, D) : box([-0.009, 0.009, -0.009, 0.009, -0.56, -0.72], D))
      body.push(box([-0.056, -0.044, -0.115, -0.035, -0.5, -0.53], D), box([0.044, 0.056, -0.115, -0.035, -0.5, -0.53], D), box([-0.056, 0.056, -0.05, -0.035, -0.5, -0.53], D))
      top.push(box([-0.008, 0.008, 0.04, 0.085, -0.4, -0.42], B), box([-0.008, 0.008, 0.04, 0.085, -0.5, -0.52], B), box([-0.013, 0.013, 0.085, 0.1, -0.4, -0.52], B))
      if (fine) {
        body.push(...plates(0.0485, -0.033, 0.038, -0.37, -0.55, 6, 0.004, D), ...plates(0.0505, -0.14, -0.045, -0.265, -0.335, 4, 0.004, B))
        body.push(cyl(0, 0, -0.7, -0.72, 0.014, 0.014, 8, D), box([-0.016, 0.016, -0.04, 0.0, -0.1, -0.16], D), box([-0.01, 0.01, -0.03, -0.012, -0.16, -0.2], D))
        top.push(box([-0.012, 0.012, 0.04, 0.05, -0.2, -0.3], D), box([-0.004, 0.004, 0.04, 0.06, -0.62, -0.63], D))
      }
      break
    case 'launcher':
      if (fine) {
        // First person (owner 2026-12-06, "refine first-person"): a slimmer tube, at most 0.12 m wide, and the flared rear end seen from
        // behind as a ring: a flare 0.164 across (wider than the tube) with a dark opening standing proud of it.
        body.push(R([-0.0585, 0.0585, -0.0585, 0.0585, -0.1, -0.62], T), box([-0.05, 0.05, -0.05, 0.05, -0.62, -0.7], T))
        body.push(cyl(0, 0, 0, -0.1, 0.082, 0.0585, 16, T), cyl(0, 0, 0.004, -0.03, 0.055, 0.055, 16, D), cyl(0, 0, -0.1, -0.115, 0.064, 0.064, 16, D))
        body.push(...plates(0.06, -0.06, 0.06, -0.14, -0.6, 6, 0.008, D), cyl(0, 0, -0.62, -0.7, 0.056, 0.048, 12, D))
        body.push(box([-0.016, 0.016, -0.165, -0.055, -0.3, -0.34, -0.25], D), box([-0.02, 0.02, -0.095, -0.055, -0.27, -0.36], D))
        body.push(box([-0.03, 0.03, -0.12, -0.085, -0.24, -0.27], D), box([-0.012, 0.012, -0.085, -0.055, -0.2, -0.27], D))
        body.push(...plates(0.0165, -0.16, -0.1, -0.31, -0.33, 4, 0.004, B))
        top.push(box([-0.008, 0.008, 0.058, 0.09, -0.22, -0.235], D), box([-0.005, 0.005, 0.058, 0.1, -0.58, -0.59], D), box([-0.012, 0.012, 0.058, 0.074, -0.3, -0.5], D))
      } else {
        body.push(box([-0.095, 0.095, -0.095, 0.095, 0, -0.04], T), box([-0.085, 0.085, -0.085, 0.085, -0.04, -0.1], T), R([-0.075, 0.075, -0.075, 0.075, -0.1, -0.62], T), box([-0.06, 0.06, -0.06, 0.06, -0.62, -0.7], T))
        body.push(box([-0.016, 0.016, -0.165, -0.075, -0.3, -0.34, -0.25], D), box([-0.02, 0.02, -0.095, -0.075, -0.27, -0.36], D))
        top.push(box([-0.008, 0.008, 0.075, 0.105, -0.22, -0.235], D), box([-0.005, 0.005, 0.075, 0.115, -0.58, -0.59], D))
      }
      break
  }
  return { body, top }
}

const thirdCache = new Map<GunClass, THREE.BufferGeometry>()

/** Third-person gun of a class: one merged, vertex-coloured geometry, built once per class. */
export function gunGeometry(cls: GunClass): THREE.BufferGeometry {
  let g = thirdCache.get(cls)
  if (!g) {
    const p = parts(cls, false)
    g = merge([...p.body, ...p.top])
    thirdCache.set(cls, g)
  }
  return g
}

// ---- first person ----------------------------------------------------------------------------------------------------

/** Where the two hands hold each class, in the model frame: the right hand on the grip, the left under the handguard or the second grip point. */
const HOLD: Record<GunClass, { grip: [number, number, number]; support: [number, number, number] }> = {
  pistol: { grip: [0.034, -0.075, -0.045], support: [-0.036, -0.08, -0.06] },
  smg: { grip: [0.034, -0.07, -0.085], support: [-0.036, -0.075, -0.305] },
  rifle: { grip: [0.034, -0.085, -0.17], support: [-0.044, -0.015, -0.42] },
  shotgun: { grip: [0.034, -0.03, -0.235], support: [-0.04, -0.05, -0.48] },
  marksman: { grip: [0.034, -0.08, -0.195], support: [-0.04, -0.02, -0.42] },
  sniper: { grip: [0.034, -0.07, -0.215], support: [-0.04, -0.025, -0.42] },
  lmg: { grip: [0.036, -0.09, -0.215], support: [-0.05, -0.04, -0.44] },
  launcher: { grip: [0.04, -0.12, -0.32], support: [-0.085, 0.0, -0.46] },
}

/** One glove (palm, three fingers, a thumb and a cuff) and its sleeve back towards the camera. `side` is +1 for the right hand. */
function hand(at: [number, number, number], side: 1 | -1): THREE.BufferGeometry[] {
  const [x, y, z] = at
  const g = VIEW_TOKENS.glove
  const palm = prism([x - 0.032, x + 0.032, y - 0.04, y + 0.04, z - 0.045, z + 0.045], 0.01, g)
  const fingers = [0.022, 0, -0.022].map((dy) => box([x - side * 0.075, x - side * 0.03, y + dy - 0.01, y + dy + 0.01, z - 0.04, z + 0.02], g))
  const thumb = box([x - side * 0.04, x - side * 0.01, y + 0.036, y + 0.052, z - 0.05, z - 0.01], g)
  const cuff = box([x - 0.036, x + 0.036, y - 0.044, y + 0.044, z + 0.045, z + 0.075], g)
  const from = new THREE.Vector3(x, y - 0.005, z + 0.075)
  const to = new THREE.Vector3(x + side * 0.05, y - 0.15, 0.03)
  return [palm, ...fingers, thumb, cuff, limb(from, to, 0.085, 0.08, VIEW_TOKENS.sleeve)]
}

export interface ViewGunGeometry {
  gun: THREE.BufferGeometry
  spare: THREE.BufferGeometry
  hands: THREE.BufferGeometry
}
const viewCache = new Map<GunClass, ViewGunGeometry>()

/** First-person geometries of a class (BL-100): `gun` (body), `spare` (sights, scope, rail, carry handle) and `hands`. Built once per class. */
export function viewGunGeometry(cls: GunClass): ViewGunGeometry {
  let v = viewCache.get(cls)
  if (!v) {
    const p = parts(cls, true)
    const h = HOLD[cls]
    v = { gun: merge(p.body), spare: merge(p.top), hands: merge([...hand(h.grip, 1), ...hand(h.support, -1)]) }
    viewCache.set(cls, v)
  }
  return v
}

// ---- silhouette helper --------------------------------------------------------------------------------------------------

/**
 * The cells a set of geometries covers when seen from the side (z-y plane) or from above (z-x plane): filled triangles
 * rasterised into square cells of `cell` metres (a cell counts when any of 3 x 3 sample points in it lies inside a triangle).
 * The tests compare two classes by 1 minus intersection over union of their cell sets.
 */
export function silhouette(geometries: THREE.BufferGeometry[], view: 'side' | 'top', cell: number): Set<string> {
  const out = new Set<string>()
  const offs = [1 / 6, 0.5, 5 / 6]
  for (const g of geometries) {
    const pos = g.getAttribute('position')
    const idx = g.index
    const n = idx ? idx.count : pos.count
    const pt = (i: number): [number, number] => {
      const k = idx ? idx.getX(i) : i
      return [pos.getZ(k), view === 'side' ? pos.getY(k) : pos.getX(k)]
    }
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [pt(i), pt(i + 1), pt(i + 2)]
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
      if (Math.abs(area) < 1e-12) continue
      const u0 = Math.floor(Math.min(a[0], b[0], c[0]) / cell)
      const u1 = Math.floor(Math.max(a[0], b[0], c[0]) / cell)
      const v0 = Math.floor(Math.min(a[1], b[1], c[1]) / cell)
      const v1 = Math.floor(Math.max(a[1], b[1], c[1]) / cell)
      for (let u = u0; u <= u1; u++) {
        for (let v = v0; v <= v1; v++) {
          const key = `${u},${v}`
          if (out.has(key)) continue
          if (offs.some((du) => offs.some((dv) => inside(a, b, c, (u + du) * cell, (v + dv) * cell)))) out.add(key)
        }
      }
    }
  }
  return out
}

function inside(a: [number, number], b: [number, number], c: [number, number], x: number, y: number): boolean {
  const s = (p: [number, number], q: [number, number]): number => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])
  const d1 = s(a, b)
  const d2 = s(b, c)
  const d3 = s(c, a)
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
}
