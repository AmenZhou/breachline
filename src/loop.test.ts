import { describe, expect, it } from 'vitest'
import { advance, createLoop, frameMicros } from './loop'
import { saltworks } from './map/saltworks'
import { buttonMask, createState, type InputFrame, type SimState } from './sim/state'
import { step } from './sim/step'
import { MAX_STEPS_PER_FRAME } from './sim/tuning'

describe('fixed-step loop (BL-1, BL-2)', () => {
  it('60 frames of 16667 µs produce exactly 60 sim steps', () => {
    const loop = createLoop()
    let steps = 0
    for (let i = 0; i < 60; i++) steps += advance(loop, 16667, () => {})
    expect(steps).toBe(60)
  })
  it('the accumulator is an integer after every frame', () => {
    const loop = createLoop()
    for (const ms of [16.7, 8.3333, 33.3, 7.1, 1000, 0.001]) {
      advance(loop, frameMicros(ms), () => {})
      expect(Number.isInteger(loop.acc)).toBe(true)
    }
  })
  it('a 1 s frame stall (one frame of 1,000,000 µs) runs 5 steps, not 60', () => {
    const loop = createLoop()
    expect(advance(loop, 1_000_000, () => {})).toBe(MAX_STEPS_PER_FRAME)
  })
  it('the dropped time does not carry into the next frame', () => {
    const loop = createLoop()
    advance(loop, 1_000_000, () => {})
    expect(advance(loop, 16667, () => {})).toBe(1)
    expect(advance(loop, 16667, () => {})).toBe(1)
  })

  // The same scripted input at every tick, whatever the frame rate.
  const script = (tick: number): InputFrame => ({
    id: 1,
    seq: tick,
    buttons: tick === 5 ? buttonMask('sprintToggle') : tick === 90 ? buttonMask('jump') : 0,
    moveX: tick % 120 < 60 ? 1 : 0,
    moveZ: 1,
    yaw: Math.sin(tick / 30),
    pitch: 0,
  })
  function run(frameMs: number, seconds: number, cap = Infinity): SimState {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 3 })
    const loop = createLoop()
    for (let i = 0; i < Math.round((seconds * 1000) / frameMs); i++) {
      advance(loop, frameMicros(frameMs), () => {
        if (state.tick < cap) step(state, { 1: script(state.tick) }, saltworks)
      })
    }
    return state
  }
  it('30 fps and 144 fps frame times for 3 s, with the same input script, give 180 steps (±1) and equal states at equal tick', () => {
    const a = run(1000 / 30, 3)
    const b = run(1000 / 144, 3)
    expect(Math.abs(a.tick - 180)).toBeLessThanOrEqual(1)
    expect(Math.abs(b.tick - 180)).toBeLessThanOrEqual(1)
    const common = Math.min(a.tick, b.tick)
    expect(run(1000 / 30, 3, common)).toEqual(run(1000 / 144, 3, common))
    expect(run(1000 / 30, 3, common).tick).toBe(common)
  })
})
