// The 8 gun classes of BL-99 and BL-100 (round 3), after specs/reference/figures-prototype-r3/gun.js: sweeps, lofts, plates with slots, three levels from ONE part list:
//   'fp' = first person (everything), 'near' = third person on the soldier (tier 0 and 1), 'far' = beyond 15 m (tier 0, flat boxes, 6-sided tubes).
// Each part is added with a tier: 0 = outline part (all levels), 1 = near and first person, 2 = first person only.
// Model frame as in the game's guns.ts: rear end at z 0, muzzle at z -length, y 0 on the barrel axis, x 0 on the centre line. Original design, no markings.
// Ported from the prototype's JavaScript: the geometry numbers are the spec's, the tests read the result.
import type { Ext } from './geo'
import { glove, sleeve } from './hands'
import { cap, type Capsule, cylK, cylX, cylY, ell, finish, kbox, parts, type PartList, plateH, type Pt, rrect, type Section, slab, slot, sweep, THREE, tube, V3, zloft } from './kit'
import { MK } from './surface'
import { GUN_TOKENS, type GunClass, LENS } from './tokens'

type Level = 'fp' | 'near' | 'far'
type Vec3 = [number, number, number]
type Geo = THREE.BufferGeometry

// the reference's black 0x1a1c1d and butt pad 0x202220 are lifted to the tokens BL-99 names; its other stray colours map to tokens (BL-98 "Reference colours that are not tokens")
const B = GUN_TOKENS.body
const D = GUN_TOKENS.dark
const T = GUN_TOKENS.tube
const BL = GUN_TOKENS.black
const RUB = GUN_TOKENS.buttPad
const { metal: M, poly: P, rail: RL, lens: LN, fabric: FB } = MK
export const LENGTH: Record<GunClass, number> = { pistol: 0.18, smg: 0.45, rifle: 0.7, shotgun: 0.72, marksman: 0.72, sniper: 0.72, lmg: 0.72, launcher: 0.7 }
/** Where the two hands hold each class (the game's table, kept). */
const HOLD: Record<GunClass, { grip: Vec3; support: Vec3 }> = {
  pistol: { grip: [0.034, -0.075, -0.045], support: [-0.036, -0.08, -0.06] },
  smg: { grip: [0.034, -0.07, -0.085], support: [-0.036, -0.075, -0.305] },
  rifle: { grip: [0.034, -0.095, -0.225], support: [-0.044, -0.05, -0.43] },
  shotgun: { grip: [0.034, -0.03, -0.235], support: [-0.04, -0.05, -0.48] },
  marksman: { grip: [0.034, -0.08, -0.2], support: [-0.04, -0.02, -0.43] },
  sniper: { grip: [0.034, -0.07, -0.215], support: [-0.04, -0.02, -0.43] },
  lmg: { grip: [0.036, -0.09, -0.215], support: [-0.05, -0.04, -0.44] },
  launcher: { grip: [0.04, -0.12, -0.27], support: [-0.085, 0.0, -0.46] },
}

/** A hex bolt head on a face (axis x | y | z, dir +-1). 6 sides, no slot. */
const bolt = (x: number, y: number, z: number, axis: 'x' | 'y' | 'z', dir: number, r: number, hex: number = B): Geo => {
  const h = r * 0.5
  if (axis === 'x') return cylX(x, x + dir * h, y, z, r, r, 6, hex, M)
  if (axis === 'y') return cylY(y, y + dir * h, x, z, r, r, 6, hex, M)
  return cylK(x, y, z, z + dir * h, r, r, 6, hex, M)
}
/** A comb (rail teeth): one extruded square wave across x +-hw, teeth from z a to b (a > b, both negative), n teeth, y from base to top. */
function comb(hw: number, base: number, top: number, a: number, b: number, n: number, hex: number, mk: number): Geo {
  const pitch = (a - b) / n
  const pts: Pt[] = [[-a, base]]
  const ub = -a
  for (let i = 0; i < n; i++) {
    const u0 = ub + i * pitch
    pts.push([u0, base + 0.0045], [u0, top], [u0 + pitch * 0.58, top], [u0 + pitch * 0.58, base + 0.0045])
  }
  pts.push([-b, base + 0.0045], [-b, base])
  return plateH(pts, hw * 2, 0, hex, mk)
}

/** The builders of one level, handed to the class functions. `b` adds to the body list, `t` to the top list (the `spare` mesh), each at a tier. */
interface Ctx {
  far: boolean
  fp: boolean
  body: PartList
  top: PartList
  tag(s: string): void
  b(t: number, o: number, ...gs: Geo[]): void
  t(t: number, o: number, ...gs: Geo[]): void
  K(e: Ext, hex: number, mk: number): Geo
  S(e: Ext, r: number, hex: number, mk: number): Geo
  Z(x: number, y: number, z0: number, z1: number, r0: number, r1: number, hex: number, mk: number): Geo
  L(secs: Section[], hex: number, mk: number): Geo
  R(x: number, y: number, prof: Pt[], hex: number, mk: number, n?: number): Geo
  grip(y0: number, y1: number, z0: number, z1: number, w: number, d: number, hex?: number, scallop?: boolean): Geo
  mag(path: Pt[], w: number, d: number, hex?: number, ribbed?: boolean): Geo
}

/** The builders of one level. Tiers: 0 outline (every level), 1 near and fp, 2 fp only. */
function ctx(level: Level): Ctx {
  const far = level === 'far'
  const fp = level === 'fp'
  const cs = fp ? 2 : 1
  const sides = far ? 6 : fp ? 16 : 12
  const body = parts()
  const top = parts()
  const inc = (t: number): boolean => (far ? t === 0 : level === 'near' ? t <= 1 : true)
  const thin = <T>(s: T[]): T[] => (far && s.length > 3 ? [s[0]!, s[s.length >> 1]!, s[s.length - 1]!] : s)
  return {
    far, fp, body, top,
    tag: (s) => { body.tag = s; top.tag = s },
    b: (t, o, ...gs) => { if (inc(t)) body.add(o, ...gs) },
    t: (t, o, ...gs) => { if (inc(t)) top.add(o, ...gs) },
    K: kbox,
    S: (e, r, hex, mk) => (far ? kbox(e, hex, mk) : slab(e, r, hex, mk, cs)),
    Z: (x, y, z0, z1, r0, r1, hex, mk) => cylK(x, y, z0, z1, r0, r1, sides, hex, mk),
    L: (secs, hex, mk) => zloft(thin(secs), hex, mk, far ? 1 : cs),
    /** a rounded round-section tube along z through [z, r] pairs (front last), `y` and `x` centre */
    R: (x, y, prof, hex, mk, n = sides + 4) => sweep(thin(prof).map(([z]) => V3(x, y, z)), (i) => Array.from({ length: far ? 6 : n }, (_, k): Pt => { const a = (k / (far ? 6 : n)) * Math.PI * 2; return [thin(prof)[i]![1] * Math.cos(a), thin(prof)[i]![1] * Math.sin(a)] }), V3(0, 1, 0), hex, mk, { dir: V3(0, 0, -1) }),
    /** a swept pistol grip or forward grip: top (y0, z0) to bottom (y1, z1), width w across x, depth d along z, finger scallops */
    grip: (y0, y1, z0, z1, w, d, hex = T, scallop = true) => {
      const n = far ? 1 : fp ? 7 : 4
      const pts = Array.from({ length: n + 1 }, (_, i) => V3(0, y0 + ((y1 - y0) * i) / n, z0 + ((z1 - z0) * i) / n))
      return sweep(pts, (i) => rrect(w - 0.0002 * i, d * (scallop && !far ? (i % 2 ? 1.06 : 0.98) : 1), 0.007, 1, 0, 0), V3(0, 0, 1), hex, P)
    },
    /** a curved magazine through the points (y, z), width w, depth d (z), floor plate at the end */
    mag: (path, w, d, hex = D, ribbed = true) => {
      const pts = (far ? [path[0], path[path.length - 1]] : path).map(([y, z]) => V3(0, y, z))
      const curve = pts.length > 2 ? new THREE.CatmullRomCurve3(pts) : null
      const ps = curve ? curve.getPoints(fp ? 12 : 7) : pts
      const n = ps.length
      const tan = ps[n - 1].clone().sub(ps[n - 2]).normalize()
      const secs = far ? ps : [...ps, ps[n - 1].clone().addScaledVector(tan, 0.0006), ps[n - 1].clone().addScaledVector(tan, 0.012)]
      return sweep(secs, (i) => {
        const last = i >= n
        const rib = !far && ribbed && fp && !last && i % 2 === 1 ? 1.07 : 1
        const o = rrect(w + (last ? 0.0035 : 0), d + (last ? 0.005 : 0), 0.004, 1, 0, 0)
        return o.map(([u, v], k): Pt => [[1, 3, 5, 7].includes(k) ? u * rib : u, v])
      }, V3(0, 0, 1), hex, P)
    },
  }
}

// ---- shared small assemblies ----------------------------------------------------------------------------------------------------

/** Trigger guard (plate with a window) and trigger: z a to b, y top to bottom. */
function guard(c: Ctx, o: number, a: number, bb: number, ytop: number, ybot: number, x = 0.008): void {
  const w = Math.abs(bb - a)
  c.b(1, o, plateH([[-a, ytop], [-bb, ytop], [-bb - 0.004, ybot + 0.022], [-bb - 0.02, ybot], [-a + 0.028, ybot], [-a + 0.006, ybot + 0.012]], x, 0, D, P, [slot(-(a + bb) / 2, (ytop + ybot) / 2 + 0.002, w * 0.5, (ytop - ybot) * 0.42)]))
  c.b(1, o, slab([-0.003, 0.003, ybot + 0.012, ytop, a - 0.028, a - 0.036], 0.001, B, M, 1))
}
/** A telescopic sight on y from z0 (eyepiece, rear) to z1 (objective, front): stepped tube, bells, turrets, rings, lenses at both ends. */
function scope(c: Ctx, y: number, z0: number, z1: number, r: number, mount: number, owner = 6): number {
  const mid = (z0 + z1) / 2
  const E = z0 - 0.03
  c.t(0, owner, c.R(0, y, [[z0 + 0.002, r * 0.8], [z0 - 0.002, r * 1.0], [z0 - 0.012, r * 1.22], [z0 - 0.028, r * 1.22], [z0 - 0.035, r], [mid + 0.05, r], [mid + 0.036, r * 1.12], [mid - 0.0, r * 1.12], [mid - 0.012, r], [z1 + 0.05, r], [z1 + 0.03, r * 1.25], [z1 + 0.012, r * 1.45], [z1, r * 1.5]], D, P, 18))
  c.t(0, owner, c.Z(0, y, z0 + 0.001, z0 - 0.003, r * 0.78, r * 0.78, LENS, LN), c.Z(0, y, z1 + 0.003, z1 - 0.001, r * 1.3, r * 1.3, LENS, LN))
  c.t(1, owner, c.Z(0, y + r + 0.012, mid + 0.006, mid - 0.006, 0.011, 0.011, D, M), c.Z(r + 0.012, y, mid + 0.006, mid - 0.006, 0.011, 0.011, D, M)) // turret caps
  c.t(1, owner, c.K([-0.007, 0.007, y + r, y + r * 1.15 + 0.004, mid - 0.012, mid + 0.012], D, M), c.K([r, r * 1.15 + 0.004, y - 0.007, y + 0.007, mid - 0.012, mid + 0.012], D, M))
  c.t(2, owner, c.Z(r + 0.0125, y, mid + 0.007, mid - 0.007, 0.013, 0.013, B, RL), c.Z(0, y + r + 0.013, mid + 0.007, mid - 0.007, 0.013, 0.013, B, RL))
  for (const f of [0.35, 0.8]) c.t(0, owner, c.S([-0.014, 0.014, mount, y - r * 0.7, z0 + (z1 - z0) * f - 0.013, z0 + (z1 - z0) * f + 0.013], 0.003, D, M))
  c.t(2, owner, bolt(0.014, mount + 0.006, z0 + (z1 - z0) * 0.35, 'x', 1, 0.0028), bolt(0.014, mount + 0.006, z0 + (z1 - z0) * 0.8, 'x', 1, 0.0028), bolt(-0.014, mount + 0.006, z0 + (z1 - z0) * 0.35, 'x', -1, 0.0028), bolt(-0.014, mount + 0.006, z0 + (z1 - z0) * 0.8, 'x', -1, 0.0028))
  return E
}
/** A slotted handguard: two plates with slots over a dark core, top cover, bottom strip. z from U0 to U1 (positive numbers, rear to front). */
function handguard(c: Ctx, o: number, U0: number, U1: number, hw: number, y0: number, y1: number, nslot: number, lowRail = true): void {
  const outline: Pt[] = [[U0, y0], [U1 - 0.008, y0], [U1, y0 + 0.008], [U1, y1 - 0.006], [U1 - 0.008, y1], [U0, y1]]
  const sl: Pt[][] = []
  for (let i = 0; i < nslot; i++) { const u = U0 + 0.028 + ((U1 - U0 - 0.056) * i) / Math.max(1, nslot - 1); const h = y1 - y0; sl.push(slot(u, y0 + h * 0.72, 0.03, 0.01), slot(u, y0 + h * 0.3, 0.03, 0.01)) }
  for (const s of [-1, 1]) c.b(1, o, plateH(outline, 0.0055, s * hw, B, M, sl))
  c.b(0, o, c.S([-hw + 0.003, hw - 0.003, y0, y1, -U0, -(U1 - 0.004)], 0.002, BL, P))
  c.b(1, o, c.S([-hw, hw, y1 - 0.0005, y1 + 0.005, -U0, -U1], 0.003, B, M))
  if (lowRail) c.b(1, o, c.S([-hw, hw, y0 - 0.005, y0 + 0.0005, -U0, -U1], 0.002, D, RL))
}
const prox = (cls: GunClass): Capsule[] => {
  const h = HOLD[cls]
  const len = LENGTH[cls]
  return [
    cap([0, 0, -0.01], [0, 0, -0.15], 0.034, 0), cap([0, 0, -0.17], [0, 0, -0.36], 0.03, 1), cap([0, 0, -0.36], [0, 0, -len * 0.85], 0.026, 2),
    cap([0, h.grip[1] + 0.03, h.grip[2]], [0, h.grip[1] - 0.04, h.grip[2]], 0.022, 5), cap([0, -0.08, -0.3], [0, -0.12, -0.31], 0.02, 4),
    cap([h.grip[0], h.grip[1], h.grip[2] + 0.02], [h.grip[0], h.grip[1], h.grip[2] - 0.02], 0.04, 10), cap([h.support[0], h.support[1], h.support[2] + 0.02], [h.support[0], h.support[1], h.support[2] - 0.02], 0.04, 11),
  ]
}

// ---- the 8 classes --------------------------------------------------------------------------------------------------------------

function rifle(c: Ctx): void {
  const { K, S, Z, L, grip, mag } = c
  c.tag('stock')
  c.b(0, 0, L([
    { z: -0.015, w: 0.04, y0: -0.086, y1: 0.034, r: 0.009 }, { z: -0.04, w: 0.037, y0: -0.078, y1: 0.044, r: 0.009 }, { z: -0.07, w: 0.034, y0: -0.062, y1: 0.046, r: 0.008 },
    { z: -0.1, w: 0.032, y0: -0.048, y1: 0.04, r: 0.007 }, { z: -0.13, w: 0.03, y0: -0.038, y1: 0.034, r: 0.006 }, { z: -0.16, w: 0.03, y0: -0.03, y1: 0.031, r: 0.006 }, { z: -0.19, w: 0.031, y0: -0.022, y1: 0.03, r: 0.006 },
  ], D, P))
  c.b(0, 0, L([{ z: 0, w: 0.036, y0: -0.09, y1: 0.028, r: 0.009 }, { z: -0.006, w: 0.04, y0: -0.092, y1: 0.032, r: 0.009 }, { z: -0.015, w: 0.04, y0: -0.088, y1: 0.034, r: 0.009 }], RUB, FB))
  for (let i = 0; i < 6; i++) c.b(2, 0, S([-0.0155, 0.0155, -0.082 + i * 0.0185, -0.0785 + i * 0.0185, 0.0025, 0], 0.001, BL, P))
  c.b(1, 0, S([-0.013, 0.013, 0.0455, 0.0505, -0.04, -0.105], 0.002, GUN_TOKENS.cheekPad, FB))
  for (const s of [-1, 1]) c.b(2, 0, S([s * 0.0172, s * 0.0186, 0.0, 0.0125, -0.05, -0.12], 0.0005, D, P), S([s * 0.0165, s * 0.0178, -0.044, -0.034, -0.05, -0.12], 0.0005, D, P))
  c.b(2, 0, c.Z(0, 0.002, -0.17, -0.2, 0.0155, 0.0155, B, M), S([-0.008, 0.008, -0.075, -0.064, -0.044, -0.06], 0.003, B, M))
  c.tag('upper')
  c.b(0, 1, L([{ z: -0.19, w: 0.034, y0: -0.014, y1: 0.03, r: 0.006 }, { z: -0.255, w: 0.034, y0: -0.014, y1: 0.03, r: 0.006 }, { z: -0.256, w: 0.034, y0: -0.014, y1: 0.0325, r: 0.006 }, { z: -0.335, w: 0.034, y0: -0.014, y1: 0.0325, r: 0.006 }, { z: -0.336, w: 0.034, y0: -0.014, y1: 0.03, r: 0.006 }, { z: -0.4, w: 0.034, y0: -0.014, y1: 0.03, r: 0.006 }], B, M))
  c.b(1, 1, K([-0.0172, -0.0168, -0.0145, -0.0115, -0.19, -0.4], BL, M), S([-0.007, 0.007, 0.03, 0.039, -0.188, -0.226], 0.002, D, M), S([-0.0205, 0.0205, 0.03, 0.0365, -0.188, -0.204], 0.002, D, M))
  c.b(1, 1, cylX(0.017, 0.0265, 0.004, -0.345, 0.0065, 0.0065, 8, B, M), S([0.0168, 0.0192, 0.0, 0.027, -0.255, -0.333], 0.002, D, M), S([0.017, 0.0225, 0.0105, 0.0225, -0.336, -0.352], 0.002, B, M))
  c.b(2, 1, cylX(-0.0172, -0.0205, -0.034, -0.205, 0.0048, 0.0048, 8, B, M), cylX(-0.0172, -0.0205, -0.034, -0.356, 0.0048, 0.0048, 8, B, M), bolt(-0.0172, 0.018, -0.31, 'x', -1, 0.003), bolt(-0.0172, 0.02, -0.385, 'x', -1, 0.003))
  c.tag('lower')
  c.b(0, 1, L([{ z: -0.18, w: 0.03, y0: -0.056, y1: -0.012, r: 0.005 }, { z: -0.29, w: 0.03, y0: -0.056, y1: -0.012, r: 0.005 }, { z: -0.292, w: 0.035, y0: -0.076, y1: -0.012, r: 0.005 }, { z: -0.378, w: 0.035, y0: -0.076, y1: -0.012, r: 0.005 }], B, M))
  c.b(1, 1, cylX(-0.0175, -0.0235, -0.05, -0.318, 0.0048, 0.0048, 8, D, M), cylX(-0.015, -0.0185, -0.035, -0.222, 0.0065, 0.0065, 10, D, M), S([-0.0275, -0.0185, -0.0385, -0.0325, -0.222, -0.262], 0.002, D, M))
  guard(c, 1, -0.236, -0.315, -0.056, -0.102, 0.008)
  c.tag('grip')
  c.b(0, 5, grip(-0.04, -0.15, -0.2365, -0.215, 0.031, 0.0205 + 0.0215, T))
  c.b(1, 5, S([-0.0175, 0.0175, -0.158, -0.148, -0.19, -0.238], 0.004, D, P))
  c.b(2, 5, bolt(-0.016, -0.112, -0.221, 'x', -1, 0.0035))
  c.tag('magazine')
  c.b(0, 4, mag([[-0.06, -0.335], [-0.1, -0.338], [-0.14, -0.347], [-0.18, -0.362], [-0.2, -0.374]], 0.0245, 0.03))
  c.b(1, 4, K([-0.0132, -0.0128, -0.075, -0.088, -0.35, -0.356], B, P))
  c.tag('handguard')
  handguard(c, 2, 0.4, 0.6, 0.0235, -0.028, 0.0295, c.fp ? 4 : 3)
  if (c.fp) for (let i = 0; i < 8; i++) c.b(2, 2, K([-0.0105, 0.0105, -0.0385, -0.0335, -0.425 - i * 0.0185, -0.425 - i * 0.0185 - 0.009], B, RL))
  c.b(1, 2, Z(0, 0.004, -0.388, -0.402, 0.0345, 0.0345, B, M), S([-0.03, 0.03, -0.034, 0.04, -0.595, -0.612], 0.004, D, P))
  c.b(2, 2, ...[[-0.02, 0.004], [0.02, 0.004], [0, 0.024], [0, -0.016]].map(([x, y]) => bolt(x, y, -0.612, 'z', -1, 0.0032)))
  c.tag('barrel')
  c.b(0, 3, Z(0, 0, -0.6, -0.66, 0.0088, 0.0088, B, M), Z(0, 0, -0.655, -0.7, 0.0122, 0.0116, D, M))
  c.b(1, 3, Z(0, 0, -0.645, -0.655, 0.0112, 0.0112, B, M), S([-0.0125, 0.0125, -0.0125, 0.0155, -0.614, -0.636], 0.004, D, M), cylK(0, 0.0185, -0.4, -0.614, 0.0032, 0.0032, 6, B, M), Z(0, 0, -0.697, -0.7, 0.0128, 0.0128, B, M))
  for (const z of [-0.667, -0.68]) c.b(2, 3, K([-0.0132, -0.0112, -0.0075, 0.0075, z, z - 0.007], BL, M), K([0.0112, 0.0132, -0.0075, 0.0075, z, z - 0.007], BL, M), K([-0.0075, 0.0075, 0.0112, 0.0132, z, z - 0.007], BL, M))
  c.tag('rail')
  c.t(0, 6, S([-0.0125, 0.0125, 0.0295, 0.0345, -0.19, -0.6], 0.001, D, RL))
  c.t(1, 6, comb(0.0105, 0.0345, 0.0408, -0.19, -0.226, 3, B, RL), comb(0.0105, 0.0345, 0.0408, -0.338, -0.598, c.fp ? 18 : 10, B, RL))
  c.tag('sights')
  c.t(0, 6, K([-0.0085, 0.0085, 0.033, 0.05, -0.616, -0.634], D, M))
  c.t(1, 6, K([-0.0013, 0.0013, 0.05, 0.062, -0.624, -0.626], BL, M))
  c.t(2, 6, S([-0.009, 0.009, 0.0345, 0.044, -0.4, -0.414], 0.002, D, M))
  c.tag('mount')
  c.t(1, 6, S([0.0105, 0.0195, 0.0315, 0.0415, -0.234, -0.302], 0.0015, D, M), S([-0.0195, -0.0105, 0.0315, 0.0415, -0.234, -0.302], 0.0015, D, M), S([-0.0195, 0.0195, 0.0405, 0.0555, -0.24, -0.296], 0.003, D, M))
  c.t(2, 6, cylX(0.0195, 0.03, 0.036, -0.268, 0.0052, 0.0052, 8, B, M), S([0.03, 0.0345, 0.0335, 0.0385, -0.255, -0.305], 0.0015, D, M))
  c.tag('optic')
  const OY = 0.0765
  c.t(0, 6, c.R(0, OY, [[-0.2285, 0.0205], [-0.2335, 0.0245], [-0.2435, 0.0245], [-0.2485, 0.0215], [-0.29, 0.0215], [-0.296, 0.0245], [-0.332, 0.0245], [-0.338, 0.0268]], D, P, 18))
  c.t(0, 6, Z(0, OY, -0.338, -0.358, 0.0268, 0.0275, D, P), Z(0, OY, -0.3575, -0.359, 0.0215, 0.0215, LENS, LN), Z(0, OY, -0.2275, -0.229, 0.0165, 0.0165, LENS, LN))
  c.t(1, 6, cylY(OY + 0.0215, OY + 0.0275, 0, -0.268, 0.0075, 0.0075, 10, B, M))
  c.t(2, 6, cylX(0.0215, 0.0285, OY + 0.002, -0.268, 0.0072, 0.0072, 10, B, M), cylX(-0.0215, -0.0265, OY - 0.003, -0.31, 0.005, 0.005, 8, D, P))
}

function smg(c: Ctx): void {
  const { K, S, Z, L, grip, mag } = c
  c.tag('stock')
  for (const s of [-1, 1]) c.b(0, 0, Z(s * 0.0125, 0.0, -0.004, -0.075, 0.0042, 0.0042, B, M)) // folded wire stock: two rods and a butt plate
  c.b(0, 0, S([-0.017, 0.017, -0.034, 0.02, 0.0, -0.008], 0.004, RUB, FB))
  c.b(1, 0, S([-0.0125, 0.0125, -0.03, -0.024, -0.008, -0.07], 0.002, D, M), cylK(0, -0.022, -0.05, -0.075, 0.003, 0.003, 6, B, M))
  c.tag('receiver')
  c.b(0, 1, L([{ z: -0.07, w: 0.046, y0: -0.03, y1: 0.034, r: 0.01 }, { z: -0.2, w: 0.05, y0: -0.032, y1: 0.036, r: 0.011 }, { z: -0.3, w: 0.048, y0: -0.03, y1: 0.034, r: 0.01 }], B, M))
  for (let i = 0; i < (c.fp ? 9 : 5); i++) c.b(i % 2 ? 2 : 1, 1, K([0.0245, 0.0265, -0.025, 0.028, -0.12 - i * 0.02, -0.126 - i * 0.02], D, M), K([-0.0265, -0.0245, -0.025, 0.028, -0.12 - i * 0.02, -0.126 - i * 0.02], D, M))
  c.b(1, 1, S([-0.01, 0.01, 0.0, 0.014, -0.065, -0.085], 0.002, D, M), S([0.026, 0.034, -0.01, 0.004, -0.09, -0.11], 0.003, D, M)) // cocking handle and knob
  c.b(2, 1, cylX(0.0245, 0.0285, -0.02, -0.12, 0.007, 0.007, 8, D, M), S([0.026, 0.03, -0.045, -0.025, -0.11, -0.125], 0.001, B, M))
  c.tag('shroud')
  c.b(0, 3, Z(0, 0, -0.3, -0.44, 0.0165, 0.0135, D, M), Z(0, 0, -0.44, -0.45, 0.014, 0.014, B, M))
  c.b(1, 3, Z(0, 0, -0.3, -0.315, 0.0185, 0.0185, B, M), Z(0, 0, -0.425, -0.44, 0.0178, 0.0178, B, M))
  for (let i = 0; i < 4; i++) c.b(2, 3, Z(0, 0, -0.33 - i * 0.022, -0.34 - i * 0.022, 0.0172, 0.0172, B, M))
  c.tag('grip')
  c.b(0, 5, grip(-0.03, -0.105, -0.0915, -0.074, 0.03, 0.033, T))
  c.b(0, 5, grip(-0.03, -0.095, -0.305, -0.305, 0.028, 0.03, D)) // forward grip
  c.b(2, 5, ...[0, 1, 2].map((i) => K([-0.0145, 0.0145, -0.045 - i * 0.017, -0.052 - i * 0.017, -0.29, -0.32], B, P)))
  c.tag('magazine')
  c.b(0, 4, mag([[-0.03, -0.157], [-0.095, -0.158], [-0.16, -0.162]], 0.026, 0.035))
  c.b(1, 4, S([-0.014, 0.014, -0.17, -0.16, -0.135, -0.18], 0.004, B, M))
  guard(c, 1, -0.108, -0.14, -0.03, -0.068, 0.008)
  c.tag('rail')
  c.t(0, 6, K([-0.0145, 0.0145, 0.034, 0.04, -0.07, -0.26], D, RL), K([-0.004, 0.004, 0.034, 0.05, -0.27, -0.285], D, M))
  c.t(1, 6, comb(0.0105, 0.04, 0.0465, -0.07, -0.26, c.fp ? 14 : 8, B, RL), K([-0.011, 0.011, 0.035, 0.046, -0.06, -0.075], D, M), K([-0.01, 0.01, 0.034, 0.05, -0.035, -0.05], D, M))
  c.tag('optic')
  c.t(0, 6, c.R(0, 0.059, [[-0.158, 0.0125], [-0.164, 0.0148], [-0.175, 0.0152], [-0.192, 0.0152], [-0.2, 0.0165], [-0.208, 0.0178]], D, P, 14))
  c.t(0, 6, Z(0, 0.059, -0.208, -0.21, 0.0148, 0.0148, LENS, LN), Z(0, 0.059, -0.157, -0.158, 0.0105, 0.0105, LENS, LN))
  c.t(1, 6, S([-0.012, 0.012, 0.044, 0.049, -0.168, -0.2], 0.002, D, M))
  c.t(2, 6, cylY(0.0735, 0.079, 0, -0.18, 0.005, 0.005, 8, B, M), ...[-1, 1].map((s) => bolt(s * 0.0115, 0.046, -0.176, 'x', s, 0.0025)))
}

function shotgun(c: Ctx): void {
  const { K, S, Z, L, grip } = c
  c.tag('stock')
  c.b(0, 0, L([
    { z: -0.016, w: 0.036, y0: -0.078, y1: 0.044, r: 0.009 }, { z: -0.04, w: 0.034, y0: -0.074, y1: 0.044, r: 0.009 }, { z: -0.08, w: 0.032, y0: -0.054, y1: 0.042, r: 0.008 },
    { z: -0.12, w: 0.031, y0: -0.042, y1: 0.04, r: 0.007 }, { z: -0.16, w: 0.03, y0: -0.034, y1: 0.04, r: 0.006 }, { z: -0.205, w: 0.03, y0: -0.028, y1: 0.04, r: 0.006 },
  ], D, P))
  c.b(0, 0, L([{ z: 0, w: 0.034, y0: -0.08, y1: 0.044, r: 0.008 }, { z: -0.008, w: 0.038, y0: -0.082, y1: 0.046, r: 0.008 }, { z: -0.016, w: 0.038, y0: -0.08, y1: 0.044, r: 0.008 }], RUB, FB))
  for (let i = 0; i < 5; i++) c.b(i % 2 ? 2 : 1, 0, S([-0.0175, 0.0175, -0.06 + i * 0.02, -0.056 + i * 0.02, -0.025 - i * 0.032, -0.04 - i * 0.032], 0.0008, BL, FB)) // checkering bands
  c.b(2, 0, Z(0.0175, -0.01, 0, -0.012, 0.006, 0.006, D, M), ...[0, 1, 2, 3].map((i) => Z(-0.0185, -0.045 - i * 0.0, -0.1 - i * 0.015, -0.108 - i * 0.015, 0.0065, 0.0065, GUN_TOKENS.brass, M))) // side-saddle shells
  c.tag('wrist')
  c.b(0, 5, grip(0.0, -0.058, -0.2355, -0.2305, 0.032, 0.062, D, false))
  c.tag('receiver')
  c.b(0, 1, L([{ z: -0.2, w: 0.044, y0: -0.036, y1: 0.036, r: 0.01 }, { z: -0.28, w: 0.05, y0: -0.036, y1: 0.036, r: 0.011 }, { z: -0.36, w: 0.048, y0: -0.034, y1: 0.034, r: 0.011 }], B, M))
  c.b(1, 1, S([-0.018, 0.018, 0.0345, 0.044, -0.2, -0.34], 0.003, D, M), K([0.024, 0.028, -0.02, 0.02, -0.215, -0.28], D, M), K([0.025, 0.031, 0.01, 0.02, -0.25, -0.27], B, M))
  c.b(2, 1, cylX(0.0245, 0.0295, 0.0, -0.265, 0.007, 0.007, 8, D, M), S([-0.024, 0.024, -0.04, -0.034, -0.215, -0.35], 0.002, D, M))
  c.tag('barrel')
  c.b(0, 3, Z(0, 0.017, -0.36, -0.72, 0.013, 0.013, B, M), Z(0, -0.017, -0.36, -0.64, 0.011, 0.011, D, M), Z(0, 0.017, -0.64, -0.66, 0.0145, 0.0145, B, M), Z(0, -0.017, -0.64, -0.66, 0.0135, 0.0135, D, M))
  c.b(1, 3, Z(0, 0.017, -0.5, -0.52, 0.0145, 0.0145, B, M), Z(0, 0.017, -0.7, -0.72, 0.016, 0.016, D, M))
  c.tag('forend')
  c.b(0, 2, L([{ z: -0.42, w: 0.05, y0: -0.045, y1: -0.003, r: 0.012 }, { z: -0.49, w: 0.052, y0: -0.045, y1: -0.003, r: 0.012 }, { z: -0.56, w: 0.05, y0: -0.045, y1: -0.003, r: 0.012 }], D, P))
  for (let i = 0; i < 6; i++) c.b(i % 2 ? 2 : 1, 2, K([-0.0268, 0.0268, -0.043, -0.005, -0.43 - i * 0.02, -0.436 - i * 0.02], B, P))
  c.b(1, 2, S([-0.024, 0.024, -0.034, 0.04, -0.5, -0.54], 0.004, D, M))
  guard(c, 1, -0.2, -0.235, -0.04, -0.085, 0.006)
  c.tag('sights')
  c.t(0, 6, K([-0.004, 0.004, 0.03, 0.045, -0.7, -0.71], B, M))
  c.t(1, 6, S([-0.0045, 0.0045, 0.029, 0.033, -0.37, -0.69], 0.001, D, M), K([-0.01, 0.01, 0.035, 0.05, -0.24, -0.26], B, M))
  for (let i = 0; i < 7; i++) c.t(1, 6, K([-0.008, 0.008, 0.03, 0.037, -0.4 - i * 0.04, -0.4 - i * 0.04 - 0.027], D, M)) // ventilated rib: posts along the barrel
  c.t(2, 6, Z(0, 0.044, -0.7, -0.712, 0.005, 0.005, B, M), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => K([-0.0075, 0.0075, 0.03, 0.038, -0.38 - i * 0.039, -0.384 - i * 0.039], D, M)))
}

function marksman(c: Ctx): void {
  const { K, S, Z, L, grip, mag } = c
  c.tag('stock')
  c.b(0, 0, L([
    { z: -0.014, w: 0.038, y0: -0.082, y1: 0.05, r: 0.009 }, { z: -0.04, w: 0.035, y0: -0.07, y1: 0.05, r: 0.009 }, { z: -0.08, w: 0.033, y0: -0.05, y1: 0.05, r: 0.008 },
    { z: -0.12, w: 0.032, y0: -0.034, y1: 0.047, r: 0.007 }, { z: -0.165, w: 0.032, y0: -0.02, y1: 0.044, r: 0.006 },
  ], D, P))
  c.b(0, 0, L([{ z: 0, w: 0.036, y0: -0.082, y1: 0.05, r: 0.009 }, { z: -0.008, w: 0.04, y0: -0.084, y1: 0.052, r: 0.009 }, { z: -0.016, w: 0.04, y0: -0.082, y1: 0.05, r: 0.009 }], RUB, FB))
  c.b(1, 0, S([-0.012, 0.012, 0.05, 0.058, -0.04, -0.15], 0.003, GUN_TOKENS.cheekPad, FB))
  for (let i = 0; i < 5; i++) c.b(2, 0, K([-0.0165, 0.0165, -0.055 + i * 0.016, -0.051 + i * 0.016, -0.02 - i * 0.026, -0.03 - i * 0.026], BL, FB))
  c.tag('receiver')
  c.b(0, 1, L([{ z: -0.16, w: 0.036, y0: -0.04, y1: 0.034, r: 0.008 }, { z: -0.26, w: 0.04, y0: -0.04, y1: 0.034, r: 0.01 }, { z: -0.36, w: 0.04, y0: -0.04, y1: 0.034, r: 0.01 }], B, M))
  c.b(1, 1, K([0.021, 0.025, 0.0, 0.02, -0.2, -0.26], D, M), K([0.021, 0.027, -0.012, 0.0, -0.17, -0.2], B, M), S([-0.0205, -0.0165, -0.03, -0.006, -0.265, -0.277], 0.002, D, M))
  c.b(2, 1, cylX(-0.0205, -0.0235, -0.05, -0.3, 0.0048, 0.0048, 8, D, M), K([-0.0165, -0.0145, 0.0, 0.026, -0.17, -0.355], BL, M))
  c.tag('grip')
  c.b(0, 5, grip(-0.035, -0.115, -0.196, -0.2, 0.028, 0.034, T))
  c.b(1, 5, K([-0.016, 0.016, -0.04, 0.0, -0.1, -0.16], D, P))
  guard(c, 1, -0.215, -0.26, -0.04, -0.082, 0.006)
  c.tag('magazine')
  c.b(0, 4, mag([[-0.04, -0.29], [-0.08, -0.296], [-0.115, -0.303], [-0.14, -0.31]], 0.026, 0.04))
  c.b(1, 4, K([-0.012, 0.012, -0.145, -0.14, -0.285, -0.33], B, M))
  c.tag('handguard')
  handguard(c, 2, 0.36, 0.58, 0.042, -0.03, 0.035, c.fp ? 5 : 4) // wide DMR handguard (0.092 across, the rifle's is 0.052): tells it from the rifle in top view
  c.tag('barrel')
  c.b(0, 3, Z(0, 0, -0.58, -0.72, 0.008, 0.008, B, M), K([-0.005, 0.005, 0.035, 0.062, -0.565, -0.585], D, M))
  c.b(1, 3, Z(0, 0, -0.69, -0.72, 0.012, 0.012, D, M))
  c.b(2, 3, ...[0, 1, 2].map((i) => K([-0.013, 0.013, -0.004, 0.004, -0.695 - i * 0.009, -0.699 - i * 0.009], BL, M)), Z(0, 0, -0.58, -0.6, 0.0115, 0.0115, B, M))
  c.tag('scope')
  scope(c, 0.058, -0.14, -0.34, 0.0165, 0.035)
  c.t(1, 6, c.S([-0.012, 0.012, 0.034, 0.042, -0.14, -0.57], 0.003, B, RL))
}

function sniper(c: Ctx): void {
  const { K, S, Z, L, grip } = c
  c.tag('stock')
  c.b(0, 0, L([
    { z: -0.016, w: 0.04, y0: -0.094, y1: 0.052, r: 0.009 }, { z: -0.045, w: 0.036, y0: -0.098, y1: 0.058, r: 0.009 }, { z: -0.1, w: 0.034, y0: -0.07, y1: 0.057, r: 0.008 },
    { z: -0.14, w: 0.032, y0: -0.05, y1: 0.05, r: 0.007 }, { z: -0.18, w: 0.032, y0: -0.03, y1: 0.034, r: 0.006 },
  ], D, P))
  c.b(0, 0, L([{ z: 0, w: 0.036, y0: -0.098, y1: 0.05, r: 0.009 }, { z: -0.008, w: 0.04, y0: -0.1, y1: 0.052, r: 0.009 }, { z: -0.016, w: 0.04, y0: -0.098, y1: 0.052, r: 0.009 }], RUB, FB))
  c.b(1, 0, S([-0.017, 0.017, 0.056, 0.064, -0.015, -0.12], 0.004, GUN_TOKENS.cheekPad, FB), S([-0.017, 0.017, -0.075, -0.067, -0.01, -0.17], 0.003, D, FB))
  c.b(2, 0, ...[-1, 1].map((s) => K([s * 0.008, s * 0.012, 0.045, 0.057, -0.05, -0.054], B, M)), ...[-1, 1].map((s) => Z(s * 0.0185, -0.02, -0.04, -0.14, 0.0035, 0.0035, B, M)))
  c.tag('receiver')
  c.b(0, 1, L([{ z: -0.18, w: 0.04, y0: -0.03, y1: 0.035, r: 0.012 }, { z: -0.27, w: 0.042, y0: -0.032, y1: 0.037, r: 0.013 }, { z: -0.36, w: 0.04, y0: -0.03, y1: 0.035, r: 0.012 }], B, M))
  if (c.far) c.b(0, 1, K([0.016, 0.07, 0.004, 0.014, -0.244, -0.256], D, M))
  else c.b(0, 1, tube([V3(0.016, 0.01, -0.25), V3(0.036, 0.011, -0.25), V3(0.062, 0.008, -0.25)], 0.0042, D, M, 8, 4), ell(0.074, 0.008, -0.25, 0.0095, 0.0095, 0.0095, D, M, 10, 8)) // bolt handle and knob
  c.b(1, 1, Z(0, 0.012, -0.17, -0.19, 0.012, 0.012, D, M), K([-0.012, 0.012, -0.07, -0.03, -0.3, -0.34], D, M), K([-0.0085, 0.0085, 0.035, 0.045, -0.18, -0.36], D, RL))
  c.b(2, 1, S([-0.0015, 0.0015, 0.0355, 0.0365, -0.2, -0.34], 0.0005, BL, M), K([-0.004, 0.004, -0.075, -0.04, -0.205, -0.215], D, M))
  c.tag('grip')
  c.b(0, 5, grip(-0.03, -0.105, -0.215, -0.206, 0.026, 0.032, T))
  c.b(1, 5, S([-0.015, 0.015, -0.12, -0.105, -0.2, -0.245], 0.003, D, P))
  guard(c, 1, -0.235, -0.285, -0.032, -0.07, 0.006)
  c.tag('forend')
  c.b(0, 2, L([{ z: -0.36, w: 0.04, y0: -0.04, y1: 0.0, r: 0.01 }, { z: -0.43, w: 0.042, y0: -0.04, y1: 0.0, r: 0.01 }, { z: -0.5, w: 0.04, y0: -0.036, y1: 0.0, r: 0.01 }], D, P))
  for (let i = 0; i < 3; i++) c.b(i % 2 ? 2 : 1, 2, K([-0.0205, 0.0205, -0.03, 0.0, -0.37 - i * 0.04, -0.374 - i * 0.04], B, P))
  c.tag('barrel')
  c.b(0, 3, Z(0, 0, -0.36, -0.72, 0.009, 0.009, B, M), Z(0, 0, -0.36, -0.4, 0.0125, 0.0105, B, M))
  c.b(1, 3, Z(0, 0, -0.66, -0.72, 0.014, 0.014, D, M), ...[0, 1, 2].map((i) => Z(0, 0, -0.5 - i * 0.045, -0.505 - i * 0.045, 0.0108, 0.0108, D, M)))
  c.b(2, 3, ...[0, 1, 2, 3].map((i) => K([-0.0145, 0.0145, -0.004, 0.004, -0.672 - i * 0.012, -0.678 - i * 0.012], BL, M)))
  c.tag('scope')
  scope(c, 0.07, -0.1, -0.36, 0.026, 0.04)
  c.t(1, 6, S([-0.012, 0.012, 0.035, 0.045, -0.1, -0.36], 0.003, B, RL))
  c.t(2, 6, K([-0.034, -0.02, 0.05, 0.062, -0.2, -0.24], D, M), K([0.02, 0.034, 0.05, 0.062, -0.2, -0.24], D, M))
}

function lmg(c: Ctx): void {
  const { K, S, Z, L, grip } = c
  c.tag('stock')
  c.b(0, 0, L([
    { z: -0.016, w: 0.04, y0: -0.078, y1: 0.05, r: 0.009 }, { z: -0.05, w: 0.036, y0: -0.07, y1: 0.048, r: 0.009 }, { z: -0.09, w: 0.034, y0: -0.055, y1: 0.046, r: 0.008 },
    { z: -0.16, w: 0.034, y0: -0.032, y1: 0.044, r: 0.007 },
  ], D, P))
  c.b(0, 0, L([{ z: 0, w: 0.036, y0: -0.08, y1: 0.05, r: 0.009 }, { z: -0.008, w: 0.04, y0: -0.082, y1: 0.052, r: 0.009 }, { z: -0.016, w: 0.04, y0: -0.08, y1: 0.05, r: 0.009 }], RUB, FB))
  c.b(2, 0, ...[0, 1, 2, 3].map((i) => K([-0.0175, 0.0175, -0.06 + i * 0.02, -0.056 + i * 0.02, -0.02 - i * 0.03, -0.034 - i * 0.03], BL, FB)))
  c.tag('receiver')
  c.b(0, 1, L([{ z: -0.16, w: 0.056, y0: -0.04, y1: 0.04, r: 0.01 }, { z: -0.26, w: 0.06, y0: -0.04, y1: 0.04, r: 0.012 }, { z: -0.36, w: 0.058, y0: -0.04, y1: 0.04, r: 0.012 }], B, M))
  c.b(1, 1, S([-0.026, 0.026, 0.04, 0.052, -0.2, -0.33], 0.004, D, M), S([-0.02, 0.02, -0.04, 0.0, -0.2, -0.3], 0.006, D, M), S([0.03, 0.036, -0.02, 0.0, -0.2, -0.23], 0.002, B, M), S([0.03, 0.04, 0.0, 0.01, -0.21, -0.23], 0.002, D, M))
  c.b(2, 1, bolt(-0.0295, 0.02, -0.25, 'x', -1, 0.004), bolt(-0.0295, 0.02, -0.32, 'x', -1, 0.004), K([-0.03, -0.0285, -0.03, 0.03, -0.18, -0.19], BL, M))
  c.tag('grip')
  c.b(0, 5, grip(-0.04, -0.125, -0.215, -0.211, 0.03, 0.036, T))
  c.b(1, 5, K([-0.016, 0.016, -0.04, 0.0, -0.1, -0.16], D, P), K([-0.01, 0.01, -0.03, -0.012, -0.16, -0.2], D, M))
  guard(c, 1, -0.2, -0.245, -0.04, -0.075, 0.006)
  c.tag('box')
  c.b(0, 4, S([-0.05, 0.05, -0.145, -0.04, -0.26, -0.34], 0.012, D, P))
  for (let i = 0; i < 4; i++) c.b(i % 2 ? 2 : 1, 4, K([-0.0515, 0.0515, -0.14 + i * 0.022, -0.136 + i * 0.022, -0.265, -0.335], B, P))
  c.b(1, 4, S([-0.052, 0.052, -0.147, -0.135, -0.255, -0.345], 0.004, B, M))
  c.b(2, 4, ...[0, 1, 2, 3, 4, 5].map((i) => S([0.0505, 0.0585, -0.06 - i * 0.0045, -0.056 - i * 0.0045, -0.285 + (i % 2) * 0.01, -0.3 + (i % 2) * 0.01], 0.001, GUN_TOKENS.brass, M))) // belt links
  c.tag('shroud')
  c.b(0, 2, L([{ z: -0.36, w: 0.092, y0: -0.034, y1: 0.04, r: 0.016 }, { z: -0.46, w: 0.096, y0: -0.035, y1: 0.04, r: 0.016 }, { z: -0.56, w: 0.092, y0: -0.034, y1: 0.04, r: 0.016 }], B, M))
  for (const s of [-1, 1]) c.b(1, 2, plateH([[0.37, -0.03], [0.55, -0.03], [0.55, 0.036], [0.37, 0.036]], 0.004, s * 0.0485, D, M, [0, 1, 2, 3].flatMap((i) => [slot(0.4 + i * 0.045, 0.014, 0.03, 0.01), slot(0.4 + i * 0.045, -0.012, 0.03, 0.01)])))
  c.b(1, 2, S([-0.052, 0.052, -0.039, 0.044, -0.4, -0.415], 0.006, D, M), S([-0.052, 0.052, -0.039, 0.044, -0.47, -0.485], 0.006, D, M), S([-0.032, 0.032, -0.012, 0.012, -0.36, -0.4], 0.004, D, P))
  c.tag('barrel')
  c.b(0, 3, Z(0, 0, -0.56, -0.72, 0.009, 0.009, D, M), Z(0, 0, -0.7, -0.72, 0.014, 0.014, D, M))
  c.b(1, 3, Z(0, 0, -0.56, -0.575, 0.012, 0.012, D, M), ...[0, 1, 2, 3].map((i) => Z(0, 0, -0.585 - i * 0.03, -0.595 - i * 0.03, 0.0135, 0.0135, D, M)))
  c.tag('bipod')
  c.b(0, 3, K([-0.056, -0.044, -0.115, -0.035, -0.5, -0.53], D, M), K([0.044, 0.056, -0.115, -0.035, -0.5, -0.53], D, M), K([-0.056, 0.056, -0.05, -0.035, -0.5, -0.53], D, M))
  c.b(1, 3, Z(0, -0.11, -0.5, -0.53, 0.014, 0.014, D, M), K([-0.056, -0.044, -0.125, -0.115, -0.49, -0.54], B, M), K([0.044, 0.056, -0.125, -0.115, -0.49, -0.54], B, M))
  c.tag('top')
  c.t(0, 6, K([-0.008, 0.008, 0.04, 0.085, -0.4, -0.42], B, M), K([-0.008, 0.008, 0.04, 0.085, -0.5, -0.52], B, M), S([-0.013, 0.013, 0.085, 0.1, -0.4, -0.52], 0.005, B, M), K([-0.004, 0.004, 0.04, 0.06, -0.62, -0.63], D, M))
  c.t(1, 6, K([-0.012, 0.012, 0.04, 0.05, -0.2, -0.3], D, RL))
  c.t(2, 6, comb(0.0125, 0.052, 0.058, -0.2, -0.3, 6, D, RL), ...[0, 1, 2, 3].map((i) => K([-0.014, 0.014, 0.088, 0.098, -0.41 - i * 0.025, -0.414 - i * 0.025], B, M)))
}

function launcher(c: Ctx): void {
  const { K, S, Z, grip } = c
  const fp = c.fp
  const R = fp ? 0.0585 : 0.075
  const FL = fp ? 0.082 : 0.095
  c.tag('tube')
  c.b(0, 0, c.R(0, 0, [[-0.004, FL], [-0.03, FL * 0.93], [-0.1, R], [-0.62, R], [-0.636, R * 0.88], [-0.699, 0.05], [-0.7, 0.006]], T, P, 28))
  c.b(0, 0, Z(0, 0, 0.0, -0.03, FL * 0.78, FL * 0.78, D, P))
  c.b(1, 0, Z(0, 0, -0.1, -0.12, R + 0.004, R + 0.004, D, M), Z(0, 0, -0.62, -0.64, R + 0.004, R + 0.004, D, M), Z(0, 0, -0.3, -0.32, R + 0.004, R + 0.004, D, M), Z(0, 0, -0.5, -0.52, R + 0.004, R + 0.004, D, M))
  for (let i = 0; i < (fp ? 6 : 4); i++) c.b(i % 2 ? 2 : 1, 0, K([-R - 0.004, R + 0.004, -0.012, 0.012, -(fp ? 0.14 : 0.14) - i * 0.07, -(fp ? 0.14 : 0.14) - i * 0.07 - 0.008], D, P))
  c.b(1, 0, Z(0, 0, -0.66, -0.7, 0.036, 0.034, D, P))
  c.tag('grip')
  c.b(0, 5, grip(-0.055, -0.165, -0.275, -0.272, 0.032, 0.05, D))
  c.b(0, 5, S([-0.02, 0.02, -0.095, -0.055, -0.27, -0.36], 0.008, D, P))
  c.b(1, 5, S([-0.03, 0.03, -0.12, -0.085, -0.24, -0.27], 0.006, D, P), S([-0.014, 0.014, -0.165, -0.075, -0.3, -0.34], 0.004, D, P), S([-0.012, 0.012, -0.085, -0.055, -0.2, -0.27], 0.003, D, M))
  c.b(1, 5, S([-0.04, 0.04, -R - 0.012, -R + 0.006, 0, -0.1], 0.01, D, FB)) // shoulder pad
  c.tag('sight')
  c.t(0, 6, K([-0.008, 0.008, R, R + 0.03, -0.22, -0.235], D, M), K([-0.005, 0.005, R, R + 0.04, -0.58, -0.59], D, M))
  c.t(1, 6, K([-0.012, 0.012, R, R + 0.009, -0.2, -0.26], D, M), K([-0.004, 0.004, R + 0.04, R + 0.05, -0.58, -0.59], D, M))
  c.t(2, 6, ...(fp ? [S([-0.0105, 0.0105, R + 0.002, R + 0.016, -0.3, -0.5], 0.004, D, RL), K([-0.012, 0.012, R, R + 0.012, -0.22, -0.25], D, M)] : []))
}

function pistol(c: Ctx): void {
  const { K, S, Z, L, grip } = c
  c.tag('slide')
  c.b(0, 1, L([{ z: -0.002, w: 0.03, y0: -0.012, y1: 0.03, r: 0.007 }, { z: -0.04, w: 0.031, y0: -0.012, y1: 0.031, r: 0.007 }, { z: -0.1, w: 0.03, y0: -0.012, y1: 0.031, r: 0.007 }, { z: -0.16, w: 0.026, y0: -0.01, y1: 0.029, r: 0.007 }], B, M))
  for (let i = 0; i < (c.fp ? 8 : 5); i++) c.b(i % 2 ? 2 : 1, 1, K([-0.0158, 0.0158, 0.0, 0.026, -0.02 - i * 0.007, -0.0235 - i * 0.007], D, M))
  c.b(2, 1, ...[0, 1, 2, 3].map((i) => K([-0.0138, 0.0138, 0.0, 0.026, -0.125 - i * 0.007, -0.1285 - i * 0.007], D, M)))
  c.b(1, 1, K([0.0155, 0.017, -0.01, 0.026, -0.1, -0.13], D, M), Z(0, 0, -0.16, -0.18, 0.0075, 0.0075, D, M))
  c.tag('frame')
  c.b(0, 1, L([{ z: -0.01, w: 0.024, y0: -0.036, y1: -0.01, r: 0.006 }, { z: -0.08, w: 0.024, y0: -0.036, y1: -0.01, r: 0.006 }, { z: -0.14, w: 0.022, y0: -0.034, y1: -0.01, r: 0.006 }], D, P))
  c.b(2, 1, S([-0.011, 0.011, -0.04, -0.034, -0.075, -0.14], 0.002, B, RL), cylX(-0.0125, -0.0155, -0.026, -0.05, 0.004, 0.004, 8, B, M), cylX(-0.012, -0.0145, -0.018, -0.115, 0.0035, 0.0035, 6, B, M))
  c.tag('grip')
  c.b(0, 5, grip(-0.02, -0.125, -0.048, -0.036, 0.027, 0.042, D))
  c.b(1, 5, S([-0.012, 0.012, -0.135, -0.12, -0.016, -0.06], 0.004, B, M))
  c.b(2, 5, S([-0.0175, -0.0155, -0.1, -0.04, -0.03, -0.062], 0.001, B, P), S([0.0155, 0.0175, -0.1, -0.04, -0.03, -0.062], 0.001, B, P), ...[0, 1, 2, 3, 4].map((i) => K([-0.0145, 0.0145, -0.11 + i * 0.012, -0.106 + i * 0.012, -0.0305 - 0.0, -0.0325], B, P)))
  guard(c, 1, -0.07, -0.112, -0.02, -0.049, 0.008)
  c.tag('sights')
  c.t(0, 6, K([-0.003, 0.003, 0.03, 0.04, -0.15, -0.16], D, M), K([-0.006, 0.006, 0.03, 0.04, -0.005, -0.016], D, M))
  c.t(1, 6, K([-0.0035, 0.0035, 0.012, 0.03, 0.0, -0.01], D, M), K([-0.0012, 0.0012, 0.0302, 0.038, -0.005, -0.016], LENS, LN))
  c.t(2, 6, Z(0, 0.038, -0.148, -0.155, 0.0035, 0.0035, D, M))
}

const BUILD: Record<GunClass, (c: Ctx) => void> = { rifle, smg, shotgun, marksman, sniper, lmg, launcher, pistol }

/** One class at a level: { body, top } part lists (not yet merged). */
function buildClass(cls: GunClass, level: Level): Ctx {
  const c = ctx(level)
  BUILD[cls](c)
  return c
}

// ---- first person ---------------------------------------------------------------------------------------------------------------

function handsFor(cls: GunClass): PartList {
  const hands = parts()
  const mk = (at: Vec3, side: number, owner: number): void => {
    const [x, y, z] = at
    const m = new THREE.Matrix4().makeBasis(V3(-side, 0, 0), V3(0, 0, -1), V3(0, -side, 0))
    m.setPosition(x, y, z + 0.045)
    hands.tag = 'glove'
    hands.add(owner, ...glove(-side).map((g) => g.applyMatrix4(m)))
    hands.tag = 'sleeve'
    hands.add(owner, ...sleeve(V3(x, y - 0.005, z + 0.07), V3(x + side * 0.05, y - 0.15, 0.03)))
  }
  mk(HOLD[cls].grip, 1, 10)
  mk(HOLD[cls].support, -1, 11)
  return hands
}
const fpCache = new Map<GunClass, { gun: Geo; spare: Geo; hands: Geo }>()
export function buildFirstPerson(cls: GunClass): { gun: Geo; spare: Geo; hands: Geo } {
  const cached = fpCache.get(cls)
  if (cached) return cached
  const c = buildClass(cls, 'fp')
  const px = prox(cls)
  const out = { gun: finish(c.body, px), spare: finish(c.top, px), hands: finish(handsFor(cls), px) }
  fpCache.set(cls, out)
  return out
}
const thirdCache = new Map<string, Geo>()
/** The soldier's gun at 'near' or 'far': ONE geometry in the gun frame, with `bao`. */
export function buildThird(cls: GunClass, level: 'near' | 'far'): Geo {
  const key = `${cls}/${level}`
  const cached = thirdCache.get(key)
  if (cached) return cached
  const c = buildClass(cls, level)
  const all = parts()
  for (const e of [...c.body, ...c.top]) all.push(e)
  all.tag = ''
  const g = finish(all, [])
  thirdCache.set(key, g)
  return g
}