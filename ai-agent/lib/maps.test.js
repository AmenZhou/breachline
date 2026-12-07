import { describe, expect, it } from 'vitest'
import { MAP_IDS as GAME_MAP_IDS } from '../../src/map/index'
import { floorOf as gameFloorOf } from '../../src/sim/selectors'
import { SAME_LEVEL } from '../../src/sim/nav'
import { WORLD } from '../../src/sim/tuning'
import { sameLevel } from './geom.js'
import { DEFAULT_MAP_ID, FLOOR_HEIGHT, MAP_IDS, SLAB, floorOf, loadMap, mapIdOfLog } from './maps.js'
import { outOfMap } from './metrics.js'

describe('the robot map choice (BL-97)', () => {
  it('loadMap reads each bundled map by id, throws on an unknown id, and a Longshore log with all positions in bounds reports 0 out-of-map', () => {
    for (const id of MAP_IDS) expect(loadMap(id).id, id).toBe(id)
    for (const bad of ['', 'nope', '../maps/saltworks', 'saltworks.json', '__proto__', 'toString']) expect(() => loadMap(bad), bad).toThrow(/unknown map/)
    const longshore = loadMap('longshore')
    const lines = [{ type: 'state', tick: 0, actors: longshore.spawns.map((s, i) => ({ id: i + 1, pos: s.pos, alive: true })) }]
    expect(outOfMap(lines, longshore.bounds)).toBe(0)
    expect(outOfMap([{ type: 'state', tick: 0, actors: [{ id: 1, pos: [longshore.bounds.max[0] + 1, 0, 5], alive: true }] }], longshore.bounds)).toBe(1)
  })
  it('mapIdOfLog reads a log with no mapId in its run line as saltworks, and a log with mapId longshore as longshore', () => {
    expect(mapIdOfLog([{ type: 'run', tick: 0, seed: 1 }, { type: 'end', tick: 9 }])).toBe('saltworks')
    expect(mapIdOfLog([{ type: 'run', tick: 0, seed: 1, mapId: 'longshore' }])).toBe('longshore')
    expect(mapIdOfLog([])).toBe('saltworks')
  })
  it("the robot's map ids equal the game's", () => {
    expect([...MAP_IDS]).toEqual([...GAME_MAP_IDS])
    expect(GAME_MAP_IDS).toContain(DEFAULT_MAP_ID)
  })
  it("the robot's copy of floorHeight and slab equals WORLD in tuning.ts", () => {
    expect(FLOOR_HEIGHT).toBe(WORLD.floorHeight)
    expect(SLAB).toBe(WORLD.slab)
    for (const y of [0, 0.68, 3.0, 3.19, 3.2, 3.4, 6.5, 6.6, 6.8, 10]) expect(floorOf(y), `y ${y}`).toBe(gameFloorOf(y))
  })
  it("the robot's same-level rule uses the game's SAME_LEVEL", () => {
    expect(sameLevel([0, 0, 0], [0, SAME_LEVEL - 1e-6, 0])).toBe(true)
    expect(sameLevel([0, 0, 0], [0, SAME_LEVEL, 0])).toBe(false)
  })
})
