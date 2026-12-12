// @vitest-environment happy-dom
// H2 (code review 2, F4): one seeded match, with and without every presentation module attached together, ends in the same debugState.
import { describe, expect, it } from 'vitest'
import { createAudio } from './audio'
import { createGame, debugState, startMatch, stepTicks, takeEvents } from './game'
import { saltworks } from './map/saltworks'
import { createActorViews } from './render/actors'
import { createFeel } from './render/camera'
import { createDecals } from './render/decals'
import { createFx } from './render/fx'
import { createViewGun } from './render/viewgun'
import { DEFAULT_SETTINGS } from './settings'

/** A context that accepts every call: a Proxy node whose every property is another node, every call returns one, and createBuffer gives real channel data. */
const node = (): any => {
  const target: any = function () {}
  return new Proxy(target, {
    get: (t, k) => (k === 'then' ? undefined : (t[k] ??= node())),
    apply: () => node(),
  })
}
const fakeCtx = (): AudioContext => {
  const ctx: any = node()
  ctx.currentTime = 0
  ctx.sampleRate = 8000
  ctx.state = 'running'
  ctx.resume = () => Promise.resolve()
  ctx.decodeAudioData = () => Promise.resolve({ duration: 1 })
  ctx.createBuffer = (_c: number, len: number, sr: number) => ({ duration: len / sr, getChannelData: () => new Float32Array(len) })
  return ctx as AudioContext
}

describe('presentation writes no state (H2)', () => {
  it('a seeded 600-tick match gives the same debugState with the actor views, camera feel, fx, decals, view gun and audio all attached as with none of them', async () => {
    const run = async (attach: boolean): Promise<string> => {
      const game = createGame(saltworks)
      startMatch(game, { mode: 'tdm', difficulty: 'regular', seed: 9 })
      const views = createActorViews()
      const feel = createFeel({ reducedShake: false })
      const fx = createFx({ muzzle: (id, out) => views.muzzleWorld(id, out), boxes: saltworks.boxes })
      const decals = createDecals({ boxes: saltworks.boxes })
      const gun = createViewGun(null, null, { boxes: saltworks.boxes, settings: { reducedShake: false } })
      const audio = createAudio({ ctx: fakeCtx(), loader: () => Promise.resolve(new ArrayBuffer(8)), map: saltworks, settings: { ...DEFAULT_SETTINGS } })
      await audio.startAudio()
      for (let i = 0; i < 100; i++) {
        stepTicks(game, 6)
        const events = takeEvents(game)
        if (attach) {
          views.update(game.state, 0.1, events)
          feel.update(game.state, events, 0.1)
          fx.update(game.state, events, 0.1)
          decals.onEvents(events)
          decals.update(0.1)
          gun.update(game.state, 0.1, events)
          audio.update(game.state, events, 0.1)
        }
      }
      return JSON.stringify(debugState(game))
    }
    const a = await run(false)
    expect(JSON.parse(a).tick).toBe(600)
    expect(await run(true)).toBe(a)
  })
})
