// The switch and the numbers of the shot visuals (BL-113). Kept apart from fx.ts so the HUD can read the switch without loading three.js.
import type { GunClass } from './tokens'

/** The numbers of BL-113 (all proposed; nothing measured): flashes (s), tracers (m, s, shots), particles, casings, the blast. */
export const FX = {
  enabled: true as boolean,
  flash: { sec: [0.04, 0.06] as [number, number], size: [0.45, 0.7] as [number, number] },
  tracer: { max: 32, length: [0.3, 1.5] as [number, number], sec: [0.04, 0.08] as [number, number], miss: 80, every: { smg: 3, lmg: 3 } as Partial<Record<GunClass, number>>, none: ['launcher'] as GunClass[] },
  particles: 256,
  casings: { max: 16, botRange: 15, rest: 3, life: 3.5 },
  blast: { max: 8, life: 2.5, sparks: [20, 30] as [number, number], trail: 24 },
  billboards: 128,
}

