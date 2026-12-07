import { describe, expect, it } from 'vitest'
import type { Building } from '../map/map'
import { arena, sim } from '../testing/helpers'
import { createActor } from './state'
import { floorOf, radarModel } from './selectors'

/** A player at (50, 0, 50) holding `weapon`, facing `yaw`. */
const setup = (weapon: string | null = 'kestrel', yaw = 0, boxes: Parameters<typeof arena>[0] = []) => {
  const map = arena(boxes)
  const { state } = sim(map)
  state.player.weapon = weapon
  state.player.yaw = yaw
  state.player.aimYaw = yaw
  return { map, state }
}
const add = (state: ReturnType<typeof setup>['state'], id: number, team: 'A' | 'B', pos: [number, number, number]) => {
  const a = createActor(id, team, pos, 0)
  state.bots.push(a)
  return a
}

describe('radarModel (BL-96, BL-59)', () => {
  it('the radius is 80 m for rangeFar 0 and otherwise rangeFar clamped to 20..80 m: Longwatch 80, Petrel 20, Kestrel 45, Hornet 25; a null weapon gives 20', () => {
    const radius = (w: string | null) => {
      const { map, state } = setup(w)
      return radarModel(state, map, 1)!.radius
    }
    expect(radius('longwatch')).toBe(80)
    expect(radius('petrel')).toBe(20) // rangeFar 7 clamps up
    expect(radius('kestrel')).toBe(45)
    expect(radius('hornet')).toBe(25)
    expect(radius('hailstone')).toBe(80)
    expect(radius('breaker12')).toBe(20) // rangeFar 12 clamps up
    expect(radius(null)).toBe(20)
  })
  it('a dead player has no radar: radarModel returns null', () => {
    const { map, state } = setup()
    state.player.alive = false
    expect(radarModel(state, map, 1)).toBeNull()
  })
  it('a fighter beyond the range (3D distance) is not listed; one inside is', () => {
    const { map, state } = setup('hornet') // 25 m
    add(state, 2, 'B', [50, 0, 30]) // 20 m
    add(state, 3, 'B', [50, 0, 20]) // 30 m
    add(state, 4, 'B', [50, 16, 30]) // 20 m flat, 25.6 m in 3D
    expect(radarModel(state, map, 1)!.blips.map((b) => b.id)).toEqual([2])
  })
  it('a teammate is listed at its exact position; an enemy at x 10.2 is drawn at 10.5 and one at 11.9 also at 10.5 (the centre of its 3 m cell)', () => {
    const { map, state } = setup('longwatch')
    state.player.pos = [0, 0, 0]
    add(state, 2, 'A', [10.2, 0, 0])
    add(state, 3, 'B', [10.2, 0, 0])
    add(state, 4, 'B', [11.9, 0, 0])
    const blips = radarModel(state, map, 1)!.blips
    const at = (id: number) => blips.find((b) => b.id === id)!
    // yaw 0: the x axis is "right", bearing 90; the snapped z is 1.5 (cell 0), so dist = hypot(x, 1.5)
    expect(at(2)).toMatchObject({ exact: true })
    expect(at(2).dist).toBeCloseTo(10.2, 9)
    expect(at(3).exact).toBe(false)
    expect(at(3).dist).toBeCloseTo(Math.hypot(10.5, 1.5), 9)
    expect(at(4).dist).toBeCloseTo(Math.hypot(10.5, 1.5), 9)
    expect(at(4).bearing).toBeCloseTo(at(3).bearing, 9)
  })
  it('during Echo Ping the enemies are exact; at tick echoUntil they are rough again', () => {
    const { map, state } = setup('longwatch')
    state.player.pos = [0, 0, 0]
    add(state, 3, 'B', [11.9, 0, 0])
    state.echoUntilTick.A = 1200
    state.tick = 1199
    let b = radarModel(state, map, 1)!.blips[0]!
    expect(b.exact).toBe(true)
    expect(b.dist).toBeCloseTo(11.9, 9)
    state.tick = 1200
    b = radarModel(state, map, 1)!.blips[0]!
    expect(b.exact).toBe(false)
    expect(b.dist).toBeCloseTo(Math.hypot(10.5, 1.5), 9)
  })
  it('the player\'s yaw turns the model: an enemy straight ahead has bearing 0 whatever the yaw, one to the right 90, and recoil (aimYaw) does not change the bearing', () => {
    for (const yaw of [0, 0.7, 2, -1.3]) {
      const { map, state } = setup('longwatch', yaw)
      state.echoUntilTick.A = 100 // exact, so the cell snap does not move the angle
      const [px, , pz] = state.player.pos
      const fwd: [number, number] = [-Math.sin(yaw), -Math.cos(yaw)]
      const right: [number, number] = [Math.cos(yaw), -Math.sin(yaw)]
      add(state, 2, 'B', [px + fwd[0] * 10, 0, pz + fwd[1] * 10])
      add(state, 3, 'B', [px + right[0] * 10, 0, pz + right[1] * 10])
      add(state, 4, 'B', [px - fwd[0] * 10, 0, pz - fwd[1] * 10])
      const bearing = (id: number) => radarModel(state, map, 1)!.blips.find((b) => b.id === id)!.bearing
      expect(((bearing(2) + 180) % 360) - 180).toBeCloseTo(0, 6) // 0, not 359.9999
      expect(bearing(3)).toBeCloseTo(90, 6)
      expect(bearing(4)).toBeCloseTo(180, 6)
      state.player.aimYaw = yaw + 0.5 // recoil
      expect(bearing(3)).toBeCloseTo(90, 6)
    }
  })
  it('dist is the flat distance of the snapped position, the range uses the 3D distance, and sameFloor compares floorOf of the blip and of the viewer', () => {
    const { map, state } = setup('kestrel')
    state.echoUntilTick.A = 100
    add(state, 2, 'B', [50, 4, 30]) // 20 m flat, floor 2
    add(state, 3, 'B', [50, 0.5, 30])
    const blips = radarModel(state, map, 1)!.blips
    expect(blips.find((b) => b.id === 2)).toMatchObject({ dist: 20, floor: 2, sameFloor: false })
    expect(floorOf(4)).toBe(2)
    expect(blips.find((b) => b.id === 3)).toMatchObject({ floor: 1, sameFloor: true })
    state.bots.find((b) => b.id === 2)!.pos[1] = 45 // 49 m in 3D: beyond 45 m although 20 m flat
    expect(radarModel(state, map, 1)!.blips.some((b) => b.id === 2)).toBe(false)
  })
  it('only boxes with top y at least 1.5 m, thickness at least 0.5 m, not glass, not inside a flights footprint, that overlap the square around the radar circle are listed as walls, as four corners each, offsets from the player', () => {
    const boxes: Parameters<typeof arena>[0] = [
      { min: [48, 0, 40], max: [52, 3, 41] }, // wall: listed
      { min: [48, 0, 42], max: [52, 1.4, 43] }, // too low
      { min: [48, 2.8, 44], max: [52, 3, 45] }, // a 0.2 m slab
      { min: [48, 0, 46], max: [52, 3, 47], material: 'glass' },
      { min: [60, 0, 60], max: [62, 3, 62] }, // a stair tread box inside a flight
      { min: [48, 0, 90], max: [52, 3, 91] }, // outside the 20 m square
    ]
    const { map, state } = setup('petrel', 0, boxes) // radius 20
    map.buildings = [{ id: 1, x0: 55, z0: 55, x1: 70, z1: 70, floors: 2, roofY: 6.8, doorways: [], flights: [{ x0: 58, z0: 58, x1: 65, z1: 65, yBottom: 0, yTop: 3.4 }], windows: [] } satisfies Building]
    const walls = radarModel(state, map, 1)!.walls
    expect(walls).toHaveLength(1)
    expect(walls[0]!.corners).toHaveLength(4)
    const xs = walls[0]!.corners.map((c) => c[0])
    const zs = walls[0]!.corners.map((c) => c[1])
    expect(Math.min(...xs)).toBeCloseTo(-2)
    expect(Math.max(...xs)).toBeCloseTo(2)
    expect(Math.min(...zs)).toBeCloseTo(-10) // 10 m north of the player at z 50
    expect(Math.max(...zs)).toBeCloseTo(-9)
  })
  it('a wall to the right of the player is drawn to the right of the centre whatever the yaw', () => {
    for (const yaw of [0, 1, Math.PI / 2, 3.5, -2]) {
      const { map, state } = setup('petrel', yaw)
      const [px, , pz] = state.player.pos
      const cx = px + Math.cos(yaw) * 8 // right = (cos, -sin), as in the blip test
      const cz = pz - Math.sin(yaw) * 8
      map.boxes.push({ min: [cx - 0.5, 0, cz - 0.5], max: [cx + 0.5, 3, cz + 0.5], material: 'concrete' })
      const corners = radarModel(state, map, 1)!.walls[0]!.corners
      expect(corners.reduce((a, c) => a + c[0], 0) / 4).toBeCloseTo(8, 6)
      expect(corners.reduce((a, c) => a + c[1], 0) / 4).toBeCloseTo(0, 6)
    }
  })
  it('a wall straight ahead is drawn above the centre whatever the yaw', () => {
    for (const yaw of [0, 1, Math.PI / 2, 3.5, -2]) {
      const { map, state } = setup('petrel', yaw)
      const [px, , pz] = state.player.pos
      const cx = px - Math.sin(yaw) * 8
      const cz = pz - Math.cos(yaw) * 8
      map.boxes.push({ min: [cx - 0.5, 0, cz - 0.5], max: [cx + 0.5, 3, cz + 0.5], material: 'concrete' })
      const corners = radarModel(state, map, 1)!.walls[0]!.corners
      const mx = corners.reduce((a, c) => a + c[0], 0) / 4
      const mz = corners.reduce((a, c) => a + c[1], 0) / 4
      expect(mx).toBeCloseTo(0, 6)
      expect(mz).toBeCloseTo(-8, 6) // +forward is up: negative z on the canvas
    }
  })
})
