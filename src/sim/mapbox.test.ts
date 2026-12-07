import { describe, expect, it } from 'vitest'
import { arena, sim } from '../testing/helpers'
import { createActor } from './state'
import { mapBoxModel } from './selectors'

const world = () => {
  const map = arena([
    { min: [10, 0, 10], max: [20, 3, 20] },
    { min: [30, 0, 30], max: [40, 1, 40] },
  ])
  const s = sim(map)
  const mate = createActor(2, 'A', [60, 0, 60], 0)
  const guard = createActor(3, 'A', [62, 0, 60], 0)
  guard.guardOf = 1
  const foe = createActor(4, 'B', [20, 0, 80], 0)
  s.state.bots.push(mate, guard, foe)
  return { map, state: s.state, mate, guard, foe }
}

describe('mapBoxModel (BL-95)', () => {
  it('the model has one dot per living fighter at its exact position, and none for a dead one', () => {
    const { map, state, foe } = world()
    let m = mapBoxModel(state, map)
    expect(m.dots).toHaveLength(4)
    expect(m.dots.find((d) => d.id === 4)).toMatchObject({ x: 20, z: 80 })
    foe.alive = false
    m = mapBoxModel(state, map)
    expect(m.dots.map((d) => d.id)).toEqual([1, 2, 3])
  })
  it('lists the boxes ascending by top', () => {
    const { map, state } = world()
    expect(mapBoxModel(state, map).boxes.map((b) => b.top)).toEqual([1, 3])
  })
  it('team colours: own team blue, other team orange, the player an arrow with its yaw, the bodyguard ringed', () => {
    const { map, state } = world()
    state.player.yaw = 1.25
    const m = mapBoxModel(state, map)
    const dot = (id: number) => m.dots.find((d) => d.id === id)!
    expect(dot(1)).toMatchObject({ kind: 'self', team: 'A', yaw: 1.25 })
    expect(dot(2)).toMatchObject({ kind: 'mate', team: 'A' })
    expect(dot(3)).toMatchObject({ kind: 'guard', team: 'A' })
    expect(dot(4)).toMatchObject({ kind: 'enemy', team: 'B' })
  })
  it('a fighter at y 3.5 has floor 2 and at y 7.0 floor 3; a dot\'s label is "2" or "3" from floor 2 and null on floor 1, and floorLabel is "Floor N" for the player always, "Floor 1" included', () => {
    const { map, state, mate, foe } = world()
    expect(mapBoxModel(state, map)).toMatchObject({ playerFloor: 1, floorLabel: 'Floor 1' })
    mate.pos[1] = 3.5
    foe.pos[1] = 7.0
    let m = mapBoxModel(state, map)
    expect(m.dots.find((d) => d.id === 2)).toMatchObject({ floor: 2, label: '2' })
    expect(m.dots.find((d) => d.id === 4)).toMatchObject({ floor: 3, label: '3' })
    expect(m.dots.find((d) => d.id === 1)).toMatchObject({ floor: 1, label: null })
    state.player.pos[1] = 3.5
    m = mapBoxModel(state, map)
    expect(m).toMatchObject({ playerFloor: 2, floorLabel: 'Floor 2' })
  })
  it('a dead player\'s map box stays and uses his last position', () => {
    const { map, state } = world()
    state.player.pos = [33, 3.6, 44]
    state.player.alive = false
    const m = mapBoxModel(state, map)
    expect(m.floorLabel).toBe('Floor 2')
    expect(m.dots.some((d) => d.id === 1)).toBe(false)
    expect(m.boxes).toHaveLength(2)
  })
  it('north is up whatever the player\'s yaw and the box does not move with the player', () => {
    const { map, state } = world()
    const before = mapBoxModel(state, map)
    state.player.yaw = 2.1
    state.player.pos = [5, 0, 5]
    const after = mapBoxModel(state, map)
    expect(after.boxes).toEqual(before.boxes)
    // the other fighters stay where they are, in map coordinates (north is -z, no rotation)
    expect(after.dots.filter((d) => d.id !== 1)).toEqual(before.dots.filter((d) => d.id !== 1))
  })
})
