import { describe, expect, it } from 'vitest'
import type { MapBox } from '../map/map'
import { arena, sim } from '../testing/helpers'
import { raycastBoxes } from './raycast'
import { visibleOnMinimap } from './selectors'
import { createActor } from './state'

describe('Barrage aim ray and glass (BL-60, BL-86)', () => {
  it.todo('aiming the Barrage at a window marks the glass pane (BL-60, BL-86, M4 killstreaks)')
  it('ray modes: the solid ray stops at a glass pane before the wall behind it, the sight ray does not', () => {
    // Killstreaks are not in the sim yet (M5): through the ray function only. The aim ray uses the solid mode, so the glass is
    // the first thing it hits and the mark lands on the pane, not on the wall behind it.
    const pane: MapBox = { min: [48, 1, 40], max: [52, 2.4, 41], material: 'glass' }
    const wall: MapBox = { min: [40, 0, 30], max: [60, 5, 31], material: 'concrete' }
    expect(raycastBoxes([50, 1.5, 50], [0, 0, -1], [pane, wall], Infinity, 'solid')).toEqual({ index: 0, t: 9 })
    expect(raycastBoxes([50, 1.5, 50], [0, 0, -1], [pane, wall], Infinity, 'sight')).toEqual({ index: 1, t: 19 })
  })
})

describe('Echo Ping window (BL-59)', () => {
  it('visibleOnMinimap lists all enemies for ticks 0..1199 after use, not at 1200', () => {
    const { state } = sim(arena())
    state.bots.push(createActor(3, 'B', [20, 0, 20], 0))
    state.echoUntilTick.A = 1200 // used at tick 0: use tick + 1200 (C7)
    state.tick = 0
    expect(visibleOnMinimap(state, 1)).toEqual([3])
    state.tick = 1199
    expect(visibleOnMinimap(state, 1)).toEqual([3])
    state.tick = 1200
    expect(visibleOnMinimap(state, 1)).toEqual([])
  })
})
