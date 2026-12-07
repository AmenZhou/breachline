import { describe, expect, it } from 'vitest'
import type { SimEvent } from '../sim/state'
import { FEEDBACK } from '../sim/tuning'
import { createDecals } from './decals'

const wallHit = (i: number): SimEvent => ({ type: 'hit', tick: i, actorId: 1, pos: [i, 1, 0], normal: [0, 0, 1], weapon: 'kestrel' })

describe('bullet holes (BL-28)', () => {
  it('never more than 64 holes', () => {
    const d = createDecals()
    d.onEvents(Array.from({ length: 200 }, (_, i) => wallHit(i)))
    expect(d.group.children.length).toBe(FEEDBACK.maxHoles)
    expect(FEEDBACK.maxHoles).toBe(64)
  })
  it('the 65th hole removes the 1st', () => {
    const d = createDecals()
    d.onEvents(Array.from({ length: 64 }, (_, i) => wallHit(i)))
    expect(d.group.children[0]!.position.x).toBeCloseTo(0, 9)
    d.onEvents([wallHit(64)])
    expect(d.group.children.length).toBe(64)
    expect(d.group.children[0]!.position.x).toBeCloseTo(1, 9) // hole 0 is gone, hole 1 is now the oldest
    expect(d.group.children.at(-1)!.position.x).toBeCloseTo(64, 9)
  })
  it('only bullet hits on a box make a hole: not actor hits, not shots', () => {
    const d = createDecals()
    d.onEvents([
      { ...wallHit(1), targetId: 2, zone: 'body', damage: 30 },
      { type: 'shot', tick: 1, actorId: 1, pos: [0, 1, 0], weapon: 'kestrel', suppressed: false },
      { type: 'hit', tick: 1, actorId: 1, pos: [0, 1, 0], weapon: 'kestrel' }, // no normal: nothing to place
    ])
    expect(d.group.children.length).toBe(0)
  })
  it('a hole sits just off the wall, facing along the normal', () => {
    const d = createDecals()
    d.onEvents([{ ...wallHit(5), pos: [5, 1, 10], normal: [0, 0, 1] }])
    const hole = d.group.children[0]!
    expect(hole.position.z).toBeGreaterThan(10)
    expect(hole.position.z).toBeLessThan(10.05)
    const facing = hole.getWorldDirection(hole.position.clone())
    expect(facing.z).toBeCloseTo(1, 9)
  })
})
