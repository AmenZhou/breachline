import { describe, expect, it } from 'vitest'
import { arena, sim } from '../testing/helpers'
import { createActor } from './state'
import { visibleOnMinimap } from './selectors'

describe('visibleOnMinimap (C7)', () => {
  it('shows teammates always, and an enemy only after an unsuppressed shot or during Echo', () => {
    const { state } = sim(arena())
    const mate = createActor(2, 'A', [10, 0, 10], 0)
    const foe = createActor(3, 'B', [20, 0, 20], 0)
    state.bots.push(mate, foe)
    expect(visibleOnMinimap(state, 1)).toEqual([2])
    state.tick = 100
    foe.lastShotTick = 50
    expect(visibleOnMinimap(state, 1)).toEqual([2, 3])
    foe.lastShotSuppressed = true
    expect(visibleOnMinimap(state, 1)).toEqual([2])
    state.echoUntilTick.A = 101
    expect(visibleOnMinimap(state, 1)).toEqual([2, 3])
  })
})
