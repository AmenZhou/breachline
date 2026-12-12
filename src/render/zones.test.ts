// BL-111: the ground zone tables.
import { describe, expect, it } from 'vitest'
import { longshore } from '../map/longshore'
import type { MapData } from '../map/map'
import { saltworks } from '../map/saltworks'
import { contactGrid, groundGeometry } from './detail'
import { MAX_ZONES, ZONES, zoneAt, zonesOf } from './zones'

const MAPS: [string, MapData][] = [['saltworks', saltworks], ['longshore', longshore]]

describe('the ground zones (BL-111)', () => {
  it('each map\'s zone list has at most 6 rectangles, every rectangle lies inside the bounds, and the ground has no triangle inside a building footprint (BL-105 kept)', () => {
    expect(MAX_ZONES).toBe(6)
    for (const [id, map] of MAPS) {
      const zones = zonesOf(id)!
      expect(zones.length, `${id} zones`).toBeGreaterThan(0)
      expect(zones.length, `${id} zones`).toBeLessThanOrEqual(6)
      const { min, max } = map.bounds
      for (const z of zones) {
        const [x0, z0, x1, z1] = z.r
        expect(x0 < x1 && z0 < z1, `${id} ${z.r} is a rectangle`).toBe(true)
        expect(x0 >= min[0] && x1 <= max[0] && z0 >= min[2] && z1 <= max[2], `${id} ${z.r} inside the bounds`).toBe(true)
        expect([0, 1], `${id} zone kind`).toContain(z.kind)
      }
      // a hand check of BL-111, reported and not asserted (it depends on the machine): the build time of the ground mask (the contact grid and the ground mesh); the spec's limit is 400 ms
      const t0 = performance.now()
      contactGrid(map)
      groundGeometry(map)
      console.log(`ground mask build time ${id}: ${(performance.now() - t0).toFixed(0)} ms`)
      // the ground mesh leaves a hole in each building: no triangle has its centre inside a footprint
      const g = groundGeometry(map)
      const pos = g.getAttribute('position')
      const idx = g.index!
      expect(idx.count / 3, `${id} ground triangles`).toBeGreaterThan(0)
      for (let t = 0; t < idx.count; t += 3) {
        const cx = (pos.getX(idx.getX(t)) + pos.getX(idx.getX(t + 1)) + pos.getX(idx.getX(t + 2))) / 3
        const cz = (pos.getZ(idx.getX(t)) + pos.getZ(idx.getX(t + 1)) + pos.getZ(idx.getX(t + 2))) / 3
        for (const b of map.buildings ?? []) expect(cx > b.x0 && cx < b.x1 && cz > b.z0 && cz < b.z1, `${id} triangle ${t / 3} inside building ${b.id}`).toBe(false)
      }
    }
    expect(Object.keys(ZONES).sort()).toEqual(['longshore', 'saltworks'])
    expect(zonesOf('test')).toBeNull()
  })

  it('zoneAt reads the rectangle that holds the point (the last one wins) and -1 for the earth', () => {
    const zones = ZONES.longshore!
    expect(zoneAt(zones, 60, 45)).toBe(0) // the avenue
    expect(zoneAt(zones, 10, 40)).toBe(1) // the quay apron
    expect(zoneAt(zones, 60, 25)).toBe(-1) // between the yards and the avenue: earth
    expect(zoneAt(zones, 43, 25)).toBe(0) // cross street 1
  })
})
