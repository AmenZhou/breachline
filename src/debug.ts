// window.__game for the test agent (BL-12, C7). Installed in dev builds only.
import {
  type ActInput,
  type Game,
  actInput,
  debugState,
  pauseGame,
  resumeGame,
  startMatch,
  stepTicks,
} from './game'
import type { StartOptions } from './sim/state'

export interface DebugApi {
  state(): unknown
  act(input: ActInput): void
  step(n: number): number
  setRealtime(on: boolean): void
  start(opts: StartOptions): void
  pause(): void
  resume(): void
  /** STUB until M4 (BL-65, BL-66): will write a fully unlocked save. */
  unlockAll(): void
  /** STUB until M4 (BL-58): will put a streak reward in the player's rewards. */
  grantReward(id: string): void
}

declare global {
  interface Window {
    __game?: DebugApi
  }
}

export function createDebugApi(game: Game): DebugApi {
  return {
    state: () => debugState(game),
    act: (input) => actInput(game, input),
    step: (n) => stepTicks(game, n),
    setRealtime: (on) => {
      game.realtime = on
    },
    start: (opts) => startMatch(game, opts),
    pause: () => pauseGame(game),
    resume: () => resumeGame(game),
    unlockAll: () => {},
    grantReward: () => {},
  }
}

/** Puts the hook on `win` when this is a dev build; does nothing in production. */
export function installDebug(game: Game, win: Window = window): void {
  if (!import.meta.env.DEV) return
  win.__game = createDebugApi(game)
}
