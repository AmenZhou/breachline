// Click-to-start and click-to-resume overlays used before the M5 menus (BL-11, BL-71, C14), and the minimal loadout screen (BL-57, BL-82).
import { DEFAULT_START, type Game, openLoadout, parseStartParams, pauseGame, resumeGame, startMatch } from '../game'
import { GUNS, GUN_NAMES } from '../sim/tuning'

/** The two calls of the sound module the overlays make (BL-112): the Start click is the user gesture that creates and resumes the context. */
export interface UiAudio {
  startAudio(): Promise<void>
  uiTick(): void
}

/** Runs a sound call; an error, thrown or from a rejected promise (F4), becomes one console.warn and never stops the click handler or becomes a page error. */
function safely(fn: () => void | Promise<void>): void {
  const warn = (e: unknown): void => console.warn(`audio failed: ${e instanceof Error ? e.message : String(e)}`)
  try {
    void Promise.resolve(fn()).catch(warn)
  } catch (e) {
    warn(e)
  }
}

export interface Ui {
  startOverlay: HTMLElement
  resumeOverlay: HTMLElement
  /** The loadout screen: `loadout-primary-<gunId>`, `loadout-primary2-<gunId>`, `loadout-secondary-<gunId>`, the bodyguard's `loadout-guard-primary-<gunId>` and `loadout-guard-secondary-<gunId>`, and `loadout-start` (C14). */
  loadoutScreen: HTMLElement
  /** Wire this to `pointerlockchange`. Pauses only when a held lock is lost, never because no lock was taken. */
  onLockChange(locked: boolean): void
}

const SECONDARIES = ['p10']
// Every gun that is not a secondary is a primary. The missile launcher (BL-83) is one of them.
const PRIMARIES = Object.keys(GUNS).filter((id) => !SECONDARIES.includes(id))

function overlay(doc: Document, test: string, text: string): HTMLElement {
  const el = doc.createElement('div')
  el.dataset.test = test
  el.textContent = text
  el.style.cssText =
    'position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(10,12,14,0.7);' +
    'color:#e8e8e8;font:600 24px system-ui,sans-serif;cursor:pointer;z-index:10;user-select:none'
  doc.body.appendChild(el)
  return el
}

type Slot = 'primary' | 'primary2' | 'secondary' | 'guardPrimary' | 'guardSecondary'
const SLOT_LABEL: Record<Slot, string> = { primary: 'Main gun 1', primary2: 'Main gun 2', secondary: 'Secondary', guardPrimary: 'Bodyguard main gun', guardSecondary: 'Bodyguard secondary' }
// the bodyguard cannot aim a missile: every primary but the Petrel (BL-91)
const GUARD_PRIMARIES = PRIMARIES.filter((id) => id !== 'petrel')

/** The loadout screen: one button per gun in each row, a pick marks `data-selected`, `loadout-start` begins the match. The two main-gun rows never hold the same gun: picking the other row's gun swaps them (BL-90). */
function loadoutScreen(doc: Document, game: Game, start: () => void): { screen: HTMLElement; sync: () => void } {
  const screen = doc.createElement('div')
  screen.dataset.test = 'screen-loadout'
  screen.style.cssText =
    'position:fixed;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:rgba(10,12,14,0.85);' +
    'color:#e8e8e8;font:600 20px system-ui,sans-serif;z-index:10;user-select:none'
  const buttons: { el: HTMLButtonElement; slot: Slot; id: string }[] = []
  const row = (slot: Slot, ids: string[]): void => {
    const r = doc.createElement('div')
    r.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;justify-content:center;max-width:90vw'
    const label = doc.createElement('span')
    label.textContent = SLOT_LABEL[slot]
    label.style.cssText = 'width:100%;text-align:center'
    r.appendChild(label)
    for (const id of ids) {
      const b = doc.createElement('button')
      b.dataset.test = `loadout-${slot.startsWith('guard') ? `guard-${slot.slice(5).toLowerCase()}` : slot}-${id}`
      b.textContent = GUN_NAMES[id]!
      b.style.cssText = 'font:600 18px system-ui,sans-serif;padding:8px 16px;cursor:pointer;border:2px solid transparent'
      b.addEventListener('click', () => {
        const other = slot === 'primary' ? 'primary2' : slot === 'primary2' ? 'primary' : null
        if (other && game.loadout[other] === id) game.loadout[other] = game.loadout[slot]
        game.loadout[slot] = id
        sync()
      })
      buttons.push({ el: b, slot, id })
      r.appendChild(b)
    }
    screen.appendChild(r)
  }
  row('primary', PRIMARIES)
  row('primary2', PRIMARIES)
  row('secondary', SECONDARIES)
  row('guardPrimary', GUARD_PRIMARIES)
  row('guardSecondary', SECONDARIES)
  const go = doc.createElement('button')
  go.dataset.test = 'loadout-start'
  go.textContent = 'Start'
  go.style.cssText = 'font:600 22px system-ui,sans-serif;padding:8px 28px;cursor:pointer'
  go.addEventListener('click', start)
  screen.appendChild(go)
  doc.body.appendChild(screen)

  const sync = (): void => {
    for (const b of buttons) {
      const on = game.loadout[b.slot] === b.id
      b.el.dataset.selected = String(on)
      b.el.style.borderColor = on ? '#ffd24a' : 'transparent'
      b.el.style.background = on ? '#ffd24a' : '#efefef' // the pick must be easy to see (robot test: the border alone was invisible)
    }
  }
  sync()
  return { screen, sync }
}

/**
 * Builds the overlays and routes them to the game. `search` is location.search: with `?mode=&difficulty=&seed=`
 * the match starts at once, live and with no pointer lock (C7). `randomSeed` picks the seed of a click start.
 * Without parameters the start overlay opens the loadout screen and `loadout-start` begins the match.
 */
export function createUi(game: Game, doc: Document, requestLock: () => void, search: string, randomSeed: () => number, audio?: UiAudio): Ui {
  const startOverlay = overlay(doc, 'start-overlay', 'Click to start')
  const resumeOverlay = overlay(doc, 'resume-overlay', 'Click to resume')
  const loadout = loadoutScreen(doc, game, () => {
    // a sound error never blocks the start of a match
    safely(() => audio?.startAudio())
    safely(() => audio?.uiTick())
    requestLock()
    startMatch(game, { ...DEFAULT_START, seed: randomSeed() })
  })
  const refresh = (): void => {
    startOverlay.style.display = game.state.phase === 'menu' ? 'flex' : 'none'
    resumeOverlay.style.display = game.state.phase === 'paused' ? 'flex' : 'none'
    loadout.screen.style.display = game.state.phase === 'loadout' ? 'flex' : 'none'
    loadout.sync()
  }
  game.onChange = refresh
  startOverlay.addEventListener('click', () => {
    safely(() => audio?.startAudio())
    openLoadout(game)
  })
  resumeOverlay.addEventListener('click', () => {
    safely(() => audio?.startAudio())
    requestLock()
    resumeGame(game)
  })
  const fromUrl = parseStartParams(search, randomSeed)
  if (fromUrl) startMatch(game, fromUrl)
  refresh()
  return {
    startOverlay,
    resumeOverlay,
    loadoutScreen: loadout.screen,
    onLockChange(locked) {
      if (locked || game.state.phase !== 'live') return
      game.keyboard.releaseAll()
      pauseGame(game)
    },
  }
}
