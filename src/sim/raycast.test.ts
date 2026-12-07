import { describe, expect, it } from 'vitest'
import type { Box } from '../map/map'
import { rayBox, rayBoxFace, raycastBoxes, segmentClear } from './raycast'

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box => ({ min: [x0, y0, z0], max: [x1, y1, z1] })

describe('ray against boxes (slab test)', () => {
  it('ray hits the nearest box', () => {
    const hit = raycastBoxes([0, 1, 0], [0, 0, -1], [box(-1, 0, -20, 1, 2, -18), box(-1, 0, -10, 1, 2, -8)])
    expect(hit).toEqual({ index: 1, t: 8 })
  })
  it('a ray that starts inside, runs parallel to a face, or misses returns the right result', () => {
    expect(rayBox([0, 1, -9], [0, 0, -1], box(-1, 0, -10, 1, 2, -8))).toBe(0)
    expect(rayBox([2, 1, 0], [0, 0, -1], box(-1, 0, -10, 1, 2, -8))).toBeNull()
    expect(rayBox([0, 5, 0], [0, 0, -1], box(-1, 0, -10, 1, 2, -8))).toBeNull()
    expect(rayBox([0, 1, 0], [0, 0, 1], box(-1, 0, -10, 1, 2, -8))).toBeNull()
  })
  it('the entry face gives the surface normal (for bullet holes)', () => {
    const b = box(-1, 0, -10, 1, 2, -8)
    expect(rayBoxFace([0, 1, 0], [0, 0, -1], b)).toEqual({ t: 8, normal: [0, 0, 1] })
    expect(rayBoxFace([-5, 1, -9], [1, 0, 0], b)).toEqual({ t: 4, normal: [-1, 0, 0] })
    expect(rayBoxFace([0, 5, -9], [0, -1, 0], b)).toEqual({ t: 3, normal: [0, 1, 0] })
    expect(rayBoxFace([0, 1, -9], [0, 0, -1], b)!.t).toBe(0) // starts inside
    expect(rayBoxFace([2, 1, 0], [0, 0, -1], b)).toBeNull()
  })
  it('a wall between two points blocks the segment', () => {
    const wall = box(-5, 0, -6, 5, 3, -5)
    expect(segmentClear([wall], [0, 1, 0], [0, 1, -10])).toBe(false)
    expect(segmentClear([wall], [0, 1, 0], [0, 1, -4])).toBe(true)
    expect(segmentClear([wall], [0, 5, 0], [0, 5, -10])).toBe(true)
  })
  it('a ray in sight mode passes through a glass box and hits the wall behind; in solid mode the glass is hit; a solid box stops both', () => {
    const glass = { ...box(-1, 1, -6, 1, 2.4, -5), material: 'glass' }
    const wall = { ...box(-2, 0, -12, 2, 5, -11), material: 'concrete' }
    const boxes = [glass, wall]
    expect(raycastBoxes([0, 1.5, 0], [0, 0, -1], boxes, Infinity, 'sight')).toEqual({ index: 1, t: 11 })
    expect(raycastBoxes([0, 1.5, 0], [0, 0, -1], boxes, Infinity, 'solid')).toEqual({ index: 0, t: 5 })
    expect(raycastBoxes([0, 1.5, 0], [0, 0, -1], boxes)).toEqual({ index: 0, t: 5 }) // solid is the default
    expect(rayBoxFace([0, 1.5, 0], [0, 0, -1], glass, Infinity, 'sight')).toBeNull()
    expect(segmentClear([glass], [0, 1.5, 0], [0, 1.5, -10], 'sight')).toBe(true)
    expect(segmentClear([glass], [0, 1.5, 0], [0, 1.5, -10])).toBe(false)
    expect(segmentClear(boxes, [0, 1.5, 0], [0, 1.5, -13], 'sight')).toBe(false) // the wall stops both
    expect(segmentClear(boxes, [0, 1.5, 0], [0, 1.5, -13], 'solid')).toBe(false)
  })
})
