// Gun models (BL-99, BL-100): 8 classes, each a rounded, detailed model of sweeps, lofts and slotted plates built in code (BL-13: nothing copied,
// no file), after specs/reference/figures-prototype-r3/gun.js; the part lists are in gunparts.ts. Every vertex carries a colour token, a material
// kind `mk` (BL-104) and the baked occlusion `bao` (BL-107).
// Model frame: the rear end of the gun at z 0, the muzzle at z -length, y 0 on the barrel axis, x 0 on the centre line.
// Drawing only: no gun number lives here. The third-person gun is one merged mesh per class and level of detail ('near', 'far', BL-103);
// the first-person gun is finer and comes as three geometries: `gun`, `spare` (the top furniture) and `hands`.
import type * as THREE from 'three'
import { buildFirstPerson, buildThird, LENGTH } from './gunparts'
import { GUN_TOKENS, type GunClass, LENS, VIEW_TOKENS } from './tokens'

export type { GunClass }
export type GunLod = 'near' | 'far'
export { GUN_TOKENS, LENS, VIEW_TOKENS }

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
export const GUN_LENGTH: Record<GunClass, number> = LENGTH

type G = THREE.BufferGeometry

/**
 * Third-person gun of a class at a level of detail: one merged geometry with the attributes of BL-104 and BL-107 (colour token, material kind `mk`
 * and occlusion `bao` per vertex), built once per class and level (BL-99, BL-103). The default level is 'near'.
 */
export function gunGeometry(cls: GunClass, level: GunLod = 'near'): G {
  return buildThird(cls, level)
}

export interface ViewGunGeometry {
  gun: G
  spare: G
  hands: G
}

/** First-person geometries of a class (BL-100): `gun` (body), `spare` (sights, scope, rail, carry handle) and `hands`. Built once per class. */
export function viewGunGeometry(cls: GunClass): ViewGunGeometry {
  return buildFirstPerson(cls)
}

// ---- silhouette helper --------------------------------------------------------------------------------------------------

/**
 * The cells a set of geometries covers when seen from the side (z-y plane), from above (z-x plane) or from the front (x-y plane): filled triangles
 * rasterised into square cells of `cell` metres (a cell counts when any of 3 x 3 sample points in it lies inside a triangle).
 * The tests compare two classes by 1 minus intersection over union of their cell sets.
 */
export function silhouette(geometries: THREE.BufferGeometry[], view: 'side' | 'top' | 'front', cell: number): Set<string> {
  const out = new Set<string>()
  const offs = [1 / 6, 0.5, 5 / 6]
  for (const g of geometries) {
    const pos = g.getAttribute('position')
    const idx = g.index
    const n = idx ? idx.count : pos.count
    const pt = (i: number): [number, number] => {
      const k = idx ? idx.getX(i) : i
      return view === 'front' ? [pos.getX(k), pos.getY(k)] : [pos.getZ(k), view === 'side' ? pos.getY(k) : pos.getX(k)]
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
