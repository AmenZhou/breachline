// Ray against boxes (slab test). M0 uses it for line-of-sight checks; BL-15 (M1) adds the shot logic on top.
import type { Box, Vec3 } from '../map/map'

/** A box that may carry a material. Ray mode (BL-86): 'sight' lets rays pass glass boxes; 'solid' (default) stops at every box. */
export type RayBox = Box & { material?: string }
export type RayMode = 'sight' | 'solid'
const skipped = (box: RayBox, mode: RayMode): boolean => mode === 'sight' && box.material === 'glass'

/** Slab test: entry distance t (in units of dir) and the face normal at the entry, or null. A ray starting inside returns t 0. */
export function rayBoxFace(origin: Vec3, dir: Vec3, box: RayBox, maxT = Infinity, mode: RayMode = 'solid'): { t: number; normal: Vec3 } | null {
  if (skipped(box, mode)) return null
  let tMin = 0
  let tMax = maxT
  let normal: Vec3 = [0, 1, 0]
  for (let i = 0; i < 3; i++) {
    const o = origin[i]!
    const d = dir[i]!
    if (d === 0) {
      if (o < box.min[i]! || o > box.max[i]!) return null
    } else {
      let t1 = (box.min[i]! - o) / d
      let t2 = (box.max[i]! - o) / d
      if (t1 > t2) [t1, t2] = [t2, t1]
      if (t1 > tMin) {
        tMin = t1
        normal = [0, 0, 0]
        normal[i] = d > 0 ? -1 : 1
      }
      tMax = Math.min(tMax, t2)
      if (tMin > tMax) return null
    }
  }
  return { t: tMin, normal }
}

/** Distance t (in units of dir) at which the ray enters the box, or null. A ray starting inside returns 0. */
export const rayBox = (origin: Vec3, dir: Vec3, box: RayBox, maxT = Infinity, mode: RayMode = 'solid'): number | null => rayBoxFace(origin, dir, box, maxT, mode)?.t ?? null


/** Nearest box hit within maxT: its index and distance. */
export function raycastBoxes(origin: Vec3, dir: Vec3, boxes: RayBox[], maxT = Infinity, mode: RayMode = 'solid'): { index: number; t: number } | null {
  let best: { index: number; t: number } | null = null
  for (let index = 0; index < boxes.length; index++) {
    const t = rayBox(origin, dir, boxes[index]!, best ? best.t : maxT, mode)
    if (t !== null && (!best || t < best.t)) best = { index, t }
  }
  return best
}

/** True when the segment a to b touches no box (used for sight and map checks). */
export function segmentClear(boxes: RayBox[], a: Vec3, b: Vec3, mode: RayMode = 'solid'): boolean {
  const dir: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  return raycastBoxes(a, dir, boxes, 1, mode) === null
}
