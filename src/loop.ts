// Fixed 60 Hz accumulator (BL-1, BL-2, C1). Integer microseconds, no DOM: Vitest drives it with fake frame times.
import { MAX_STEPS_PER_FRAME, STEP_COST } from './sim/tuning'

export interface LoopState {
  /** Microseconds x 60; one sim step costs STEP_COST. Always an integer. */
  acc: number
}

export const createLoop = (): LoopState => ({ acc: 0 })

/** A frame time in ms as whole microseconds (C1). */
export const frameMicros = (ms: number): number => Math.round(ms * 1000)

/**
 * Adds one rendered frame of `frameUs` microseconds and runs the due sim steps, at most MAX_STEPS_PER_FRAME.
 * Time beyond the cap is dropped, not carried into the next frame. Returns the number of steps run.
 */
export function advance(loop: LoopState, frameUs: number, stepOnce: () => void): number {
  loop.acc += Math.round(frameUs) * 60
  const due = Math.floor(loop.acc / STEP_COST)
  const steps = Math.min(due, MAX_STEPS_PER_FRAME)
  for (let i = 0; i < steps; i++) stepOnce()
  loop.acc = due > steps ? loop.acc % STEP_COST : loop.acc - steps * STEP_COST
  return steps
}
