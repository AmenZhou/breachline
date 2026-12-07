// Boot only: wires the pieces together. The logic lives in game.ts, ui/overlays.ts, input.ts and the sim.
import { installDebug } from './debug'
import { createGame, leaveMatch, runFrame, takeEvents } from './game'
import { attachInput, attachScoreboardKey } from './input'
import { frameMicros } from './loop'
import { MAPS, parseMapParam } from './map'
import { createRenderer } from './render/renderer'
import { createHud } from './ui/hud'
import { createUi } from './ui/overlays'

const map = MAPS[parseMapParam(location.search)]
const game = createGame(map)
const view = createRenderer(document.getElementById('app')!, map, game.settings)
const isLocked = (): boolean => document.pointerLockElement === view.canvas
const hud = createHud(document, map, document.body, () => leaveMatch(game))
attachScoreboardKey(window, hud.setScoreboard)
const ui = createUi(game, document, () => view.canvas.requestPointerLock(), location.search, () => Math.floor(Math.random() * 2 ** 31))
attachInput(game.keyboard, window, isLocked)
document.addEventListener('pointerlockchange', () => ui.onLockChange(isLocked()))
window.addEventListener('resize', view.resize)
installDebug(game)

let last = performance.now()
function frame(now: number): void {
  const dtMs = now - last
  runFrame(game, frameMicros(dtMs))
  last = now
  const events = takeEvents(game)
  if (game.state.phase === 'ended' && document.pointerLockElement) document.exitPointerLock() // the end screen needs the mouse
  hud.update(game.state, events, dtMs)
  view.render(game.state, events, dtMs / 1000)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
