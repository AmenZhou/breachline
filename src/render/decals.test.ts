import * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SimEvent } from '../sim/state'
import { FEEDBACK } from '../sim/tuning'
import { createDecals } from './decals'
import { FX } from './fx'

const wallHit = (i: number): SimEvent => ({ type: 'hit', tick: i, actorId: 1, pos: [i, 1, 0], normal: [0, 0, 1], weapon: 'kestrel' })

describe('bullet holes (BL-28), the per-hole fallback with FX.enabled false (H6)', () => {
  beforeAll(() => void (FX.enabled = false))
  afterAll(() => void (FX.enabled = true))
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

describe('bullet holes as one InstancedMesh (BL-113)', () => {
  const boxes = [
    { min: [0, 0, 0] as [number, number, number], max: [10, 3, 1] as [number, number, number], material: 'concrete' },
    { min: [20, 0, 0] as [number, number, number], max: [30, 3, 1] as [number, number, number], material: 'metal' },
    { min: [40, 0, 0] as [number, number, number], max: [50, 3, 1] as [number, number, number], material: 'wood' },
  ]
  const at = (x: number, tick = 1): SimEvent => ({ type: 'hit', tick, actorId: 1, pos: [x, 1, 1], normal: [0, 0, 1], weapon: 'kestrel' })
  const blast = (tick: number): SimEvent => ({ type: 'explosion', tick, actorId: 1, pos: [60 + tick, 1, 1], weapon: 'petrel' })
  const instanced = (d: ReturnType<typeof createDecals>): THREE.InstancedMesh => d.group.children[0] as THREE.InstancedMesh

  it('a blast scorch lies on the box top under the blast (a crate at 1 m), else on the ground (code review 2 B5, BL-113)', () => {
    const crate = [{ min: [100, 0, 0] as [number, number, number], max: [104, 1, 4] as [number, number, number], material: 'wood' }]
    const d = createDecals({ boxes: crate })
    const m = new THREE.Matrix4()
    const yOf = (i: number): number => instanced(d).getMatrixAt(i, m).elements[13]!
    d.onEvents([{ type: 'explosion', tick: 1, actorId: 1, pos: [102, 1.5, 2], weapon: 'petrel' }])
    expect(yOf(0)).toBeCloseTo(1.02, 6)
    d.onEvents([{ type: 'explosion', tick: 2, actorId: 1, pos: [50, 1.5, 2], weapon: 'petrel' }])
    expect(yOf(1)).toBeCloseTo(0.02, 6)
  })
  it('the 65th hole removes the 1st and there are never more than 64 holes', () => {
    const d = createDecals({ boxes })
    d.onEvents(Array.from({ length: 200 }, (_, i) => at(5, i)))
    expect(d.holes().length).toBe(FEEDBACK.maxHoles)
    expect(instanced(d).count).toBe(64)
    const fresh = createDecals({ boxes })
    fresh.onEvents(Array.from({ length: 64 }, (_, i) => at(1 + (i % 8), i)))
    const first = fresh.holes()[0]!.rotation
    const second = fresh.holes()[1]!.rotation
    fresh.onEvents([at(9, 64)])
    expect(fresh.holes()).toHaveLength(64)
    expect(fresh.holes()[0]!.rotation).toBe(second) // hole 0 is gone, hole 1 is now the oldest
    expect(fresh.holes().some((h) => h.rotation === first)).toBe(false)
  })

  it("the holes are one InstancedMesh, each with a rotation and a size from 0.08 to 0.16 m and a tint of its box's material", () => {
    const d = createDecals({ boxes })
    d.onEvents([at(5, 1), at(25, 2), at(45, 3), at(5, 4)])
    expect(d.group.children).toHaveLength(1)
    expect(instanced(d).isInstancedMesh).toBe(true)
    const holes = d.holes()
    expect(holes).toHaveLength(4)
    for (const h of holes) {
      expect(h.size).toBeGreaterThanOrEqual(0.08)
      expect(h.size).toBeLessThanOrEqual(0.16)
      expect(Number.isFinite(h.rotation)).toBe(true)
    }
    expect(holes.map((h) => h.material)).toEqual(['concrete', 'metal', 'wood', 'concrete'])
    expect(new Set(holes.map((h) => h.tint.join(','))).size).toBe(3) // one tint per material
    expect(holes[0]!.tint).toEqual(holes[3]!.tint)
    expect(new Set(holes.map((h) => h.rotation)).size).toBeGreaterThan(2) // random rotation
  })

  it('a hole is fully opaque at age 24 s, at half its alpha at 27.5 s and gone at 30 s; 64 holes and 8 scorches coexist, the 65th hole removes the 1st hole and never a scorch, and there are never more than 8 scorches', () => {
    const d = createDecals({ boxes })
    d.onEvents([at(5)])
    d.update(24)
    expect(d.holes()[0]!.alpha).toBe(1)
    d.update(3.5) // 27.5 s
    expect(d.holes()[0]!.alpha).toBeCloseTo(0.5, 9)
    d.update(2.5) // 30 s
    expect(d.holes()).toHaveLength(0)
    const e = createDecals({ boxes })
    e.onEvents(Array.from({ length: 20 }, (_, i) => blast(i)))
    expect(e.holes().filter((h) => h.kind === 'scorch')).toHaveLength(8) // never more than 8
    e.onEvents(Array.from({ length: 64 }, (_, i) => at(1 + (i % 8), 100 + i)))
    expect(e.holes().filter((h) => h.kind === 'hole')).toHaveLength(64)
    expect(e.holes().filter((h) => h.kind === 'scorch')).toHaveLength(8)
    expect(instanced(e).count).toBe(72)
    e.onEvents([at(9, 999)])
    expect(e.holes().filter((h) => h.kind === 'hole')).toHaveLength(64) // the 65th removed the 1st hole
    expect(e.holes().filter((h) => h.kind === 'scorch')).toHaveLength(8) // and no scorch
    e.onEvents([blast(99)])
    expect(e.holes().filter((h) => h.kind === 'scorch')).toHaveLength(8)
    expect(e.holes().filter((h) => h.kind === 'hole')).toHaveLength(64)
  })
})
