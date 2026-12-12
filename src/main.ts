// Boot only: wires the pieces together. The logic lives in game.ts, ui/overlays.ts, input.ts and the sim.
import { installDebug } from './debug'
import { createAudio, leadIn } from './audio'
import { createGame, leaveMatch, runFrame, takeEvents } from './game'
import { attachInput, attachScoreboardKey, lockPointer, onGesture } from './input'
import { frameMicros } from './loop'
import { MAPS, parseMapParam } from './map'
import { createRenderer } from './render/renderer'
import { loadFigureDetail, loadWorldTextures } from './render/world'
import { createHud } from './ui/hud'
import { createUi } from './ui/overlays'

const map = MAPS[parseMapParam(location.search)]
const game = createGame(map)
// BL-105: the world's image files load first. While they do, #app shows the plain word and nothing else exists (no menu, Start button, input or
// HUD), so Start cannot be pressed without a view. A failed or late load gives null and today's look; it never blocks the game.
const app = document.getElementById('app')!
app.textContent = 'Loading'
const [textures, detail] = await Promise.all([loadWorldTextures(), loadFigureDetail()]) // BL-107: the figure bumps load beside the world; neither waits for the other
app.replaceChildren()
const audio = createAudio({ map, settings: game.settings })
void audio.preload() // BL-112: the 54 files are fetched at boot, not awaited (a failure never blocks it); nothing is decoded before the Start click
const view = createRenderer(app, map, game.settings, textures, detail)
const isLocked = (): boolean => document.pointerLockElement === view.canvas
const hud = createHud(document, map, document.body, () => leaveMatch(game))
attachScoreboardKey(window, hud.setScoreboard)
const ui = createUi(game, document, () => lockPointer(view.canvas), location.search, () => Math.floor(Math.random() * 2 ** 31), audio)
attachInput(game.keyboard, window, isLocked)
document.addEventListener('pointerlockchange', () => ui.onLockChange(isLocked()))
window.addEventListener('resize', view.resize)
// BL-112: once audio has started, any click or key press calls startAudio() again, which resumes a context that is not running (a blocked one). Never throws or rejects.
onGesture(window, () => (audio.graph ? audio.startAudio() : undefined))
installDebug(game)
if (import.meta.env.DEV) {
  const dev = window as unknown as { __audio?: unknown; __leadIn?: unknown }
  dev.__audio = audio // dev only: the Start smoke reads the started voices (ai-agent/smoke.js)
  dev.__leadIn = leadIn // dev only: the smoke checks that every shot and blast file is heard within 80 ms of the lead-in the game uses
}

let last = performance.now()
function frame(now: number): void {
  const dtMs = now - last
  runFrame(game, frameMicros(dtMs))
  last = now
  const events = takeEvents(game)
  if (game.state.phase === 'ended' && document.pointerLockElement) document.exitPointerLock() // the end screen needs the mouse
  hud.update(game.state, events, dtMs)
  audio.update(game.state, events, dtMs / 1000) // before the render: a slow frame (software GL) must not delay the sound of a shot
  hud.setSound(audio.soundStatus())
  view.render(game.state, events, dtMs / 1000)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
