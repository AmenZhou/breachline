// BL-77, BL-95, BL-96: the HUD checks that need real layout (happy-dom has none). They start headless Chromium through the Playwright
// of ai-agent/node_modules, so they are not part of `npm test`; run them with `npm run test:browser` (prerequisites: specs/README.md, Browser tests).
import { createRequire, stripTypeScriptTypes } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from '../testing/files'

type Route = { request(): { url(): string }; fulfill(o: object): Promise<void>; abort(): Promise<void> }
interface Page {
  evaluate<T = unknown>(f: string): Promise<T>
  setViewportSize(s: { width: number; height: number }): Promise<void>
}
interface Rect { left: number; top: number; right: number; bottom: number }

/** `rel` under `base`, or null when it leaves it (no `..` out of the repo). */
const under = (base: string, rel: string): string | null => {
  const p = path.resolve(base, `.${rel}`)
  return p.startsWith(base + path.sep) ? p : null
}

/** `f` when it is an existing file, else null: a path outside the base, a missing file or a directory fails the request (null) instead of throwing in the route handler. */
const isFile = (f: string | null): string | null => (f && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null)

/** Serves one page (`html`), `maps/`, `src/` (TypeScript stripped; an import without extension is a `.ts`) and `/textures/` (BL-105: read from `public/textures/`, as Vite serves it). Anything else, a missing file, a directory or a malformed % code is null. */
function serve(html: string, url: string): { body: string | Buffer; type: string } | null {
  const u = new URL(url)
  if (u.hostname !== 'breach.local') return null
  let p: string
  try { p = decodeURIComponent(u.pathname) } catch { return null }
  const bytes = (f: string | null, type: string) => (f ? { body: fs.readFileSync(f), type } : null)
  if (p === '/index.html') return { body: html, type: 'text/html' }
  if (p.startsWith('/textures/')) return bytes(isFile(under(path.join(root, 'public'), p)), 'image/jpeg')
  if (p.startsWith('/maps/')) return bytes(isFile(under(root, p)), 'application/json')
  if (p.startsWith('/src/')) {
    const f = under(root, p)
    const file = f && (isFile(f) ?? isFile(`${f}.ts`))
    return file ? { body: stripTypeScriptTypes(fs.readFileSync(file, 'utf8'), { mode: 'strip' }), type: 'application/javascript' } : null
  }
  return null
}

/** The game's own HUD on a live match of map `?map=`; `window.update(events)` runs one HUD update, `window.state` is the sim state. */
const HUD_PAGE = `<!doctype html><meta charset="utf-8"><body style="margin:0"><script type="module">
import { createHud } from 'https://breach.local/src/ui/hud'
import { validateMap } from 'https://breach.local/src/map/map'
import { createBotBrains, spawnBots } from 'https://breach.local/src/sim/bots'
import { createState } from 'https://breach.local/src/sim/state'
const id = new URLSearchParams(location.search).get('map')
const map = validateMap(await (await fetch('https://breach.local/maps/' + id + '.json')).json())
const state = createState(map, { mode: 'tdm', difficulty: 'regular', seed: 1 })
spawnBots(state, createBotBrains(1), map)
state.phase = 'live'
const hud = createHud(document, map)
window.state = state
window.update = (events = []) => hud.update(state, events, 16)
window.rect = (test) => { const r = document.querySelector('[data-test="' + test + '"]').getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }
// five kill lines, so the kill feed has its full size
window.update(Array.from({ length: 5 }, (_, i) => ({ type: 'kill', tick: i, actorId: 2, targetId: 3 + i, weapon: 'kestrel', zone: 'body' })))
window.ready = true
</script>`

const SIZES = [
  { width: 800, height: 600 },
  { width: 1280, height: 720 },
  { width: 3840, height: 992 },
  { width: 3840, height: 2160 },
]
const MAP_IDS = ['saltworks', 'longshore']

/** Runs `check` on the live HUD for every map, every device pixel ratio and every window size. */
async function eachCase(check: (page: Page, label: string, size: { width: number; height: number }) => Promise<void>): Promise<void> {
  const { chromium } = createRequire(import.meta.url)('../../ai-agent/node_modules/playwright')
  const browser = await chromium.launch({ headless: true })
  try {
    for (const map of MAP_IDS) {
      for (const dpr of [1, 2]) {
        const page = await browser.newPage({ viewport: SIZES[0], deviceScaleFactor: dpr })
        try {
          const errors: string[] = []
          page.on('pageerror', (e: Error) => errors.push(e.message))
          await page.route('**/*', (route: Route) => {
            const r = serve(HUD_PAGE, route.request().url())
            return r ? route.fulfill({ status: 200, contentType: r.type, body: r.body }) : route.abort()
          })
          await page.goto(`https://breach.local/index.html?map=${map}`)
          await page.waitForFunction('window.ready === true', null, { timeout: 30000 })
          for (const size of SIZES) {
            await page.setViewportSize(size)
            await page.evaluate('window.update()')
            await check(page, `${map} dpr ${dpr} ${size.width}x${size.height}`, size)
          }
          expect(errors).toEqual([])
        } finally {
          await page.close()
        }
      }
    }
  } finally {
    await browser.close()
  }
}

const inside = (r: Rect, size: { width: number; height: number }): boolean => r.left >= 0 && r.top >= 0 && r.right <= size.width && r.bottom <= size.height && r.right > r.left && r.bottom > r.top
const intersect = (a: Rect, b: Rect): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

describe('the HUD in a headless browser (BL-77, BL-95, BL-96)', () => {
  it('at 800x600, 1280x720, 3840x992 and 3840x2160 the health bar rectangle lies inside the window, live, on both maps, at dpr 1 and 2', async () => {
    await eachCase(async (page, label, size) => {
      expect(inside(await page.evaluate<Rect>('window.rect("health")'), size), label).toBe(true)
    })
  }, 120000)

  it('the health bar is not covered: the HUD takes no pointer (pointer-events none), the scope, which fills the screen, comes before the health bar among the HUD children so the bar paints on top of it, and the rectangles of the map box, the radar and the kill feed do not intersect the health bar rectangle', async () => {
    await eachCase(async (page, label) => {
      // the HUD is click-through: nothing in it takes the pointer, so what counts is the paint order and the rectangles
      expect(await page.evaluate<string>('getComputedStyle(document.querySelector(\'[data-test="hud"]\')).pointerEvents'), label).toBe('none')
      const health = await page.evaluate<Rect>('window.rect("health")')
      for (const other of ['mapbox', 'radar', 'kill-feed']) {
        expect(intersect(health, await page.evaluate<Rect>(`window.rect("${other}")`)), `${label}: ${other}`).toBe(false)
      }
      // the scope fills the screen when shown, so the health bar must paint after it (a later sibling paints on top)
      const order = await page.evaluate<string[]>('[...document.querySelector(\'[data-test="hud"]\').children].map((e) => e.dataset.test)')
      expect(order.indexOf('scope'), label).toBeGreaterThanOrEqual(0)
      expect(order.indexOf('scope'), label).toBeLessThan(order.indexOf('health'))
    })
  }, 120000)

  it("a dead player's health bar is visible: its frame has a non-zero size and a border, and the text reads Dead", async () => {
    await eachCase(async (page, label, size) => {
      await page.evaluate('window.state.player.hp = 0; window.state.player.alive = false; window.update()')
      const r = await page.evaluate<Rect>('window.rect("health")')
      expect(inside(r, size), label).toBe(true)
      expect(await page.evaluate<string>('getComputedStyle(document.querySelector(\'[data-test="health"]\')).borderTopWidth'), label).not.toBe('0px')
      expect(await page.evaluate<string>('document.querySelector(\'[data-test="health-value"]\').textContent'), label).toBe('Dead')
      await page.evaluate('window.state.player.hp = 100; window.state.player.alive = true; window.update()')
    })
  }, 120000)

  it('the map box lies fully inside the window at 800x600, 1280x720, 3840x992 and 3840x2160, on Saltworks and Longshore, at dpr 1 and 2', async () => {
    await eachCase(async (page, label, size) => {
      expect(inside(await page.evaluate<Rect>('window.rect("mapbox")'), size), label).toBe(true)
    })
  }, 120000)

  it('the document does not scroll with the HUD live: scrollWidth and scrollHeight equal the window, at the same sizes and maps', async () => {
    await eachCase(async (page, label, size) => {
      expect(await page.evaluate<number[]>('[document.documentElement.scrollWidth, document.documentElement.scrollHeight]'), label).toEqual([size.width, size.height])
    })
  }, 120000)

  it('the radar lies fully inside the window at the same sizes, maps and dpr', async () => {
    await eachCase(async (page, label, size) => {
      expect(inside(await page.evaluate<Rect>('window.rect("radar")'), size), label).toBe(true)
    })
  }, 120000)
})
