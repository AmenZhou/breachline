// BL-102: the checks that need a real GL context. They start headless Chromium through the Playwright of ai-agent/node_modules,
// so they are not part of `npm test`; run them with `npm run test:browser` (prerequisites: specs/README.md, Browser tests).
import { createRequire, stripTypeScriptTypes } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from '../testing/files'

type Route = { request(): { url(): string }; fulfill(o: object): Promise<void>; abort(): Promise<void> }

/** `rel` under `base`, or null when it leaves it (no `..` out of the repo). */
const under = (base: string, rel: string): string | null => {
  const p = path.resolve(base, `.${rel}`)
  return p.startsWith(base + path.sep) ? p : null
}

/** Serves one page (`html`), the three.js build, `maps/` and `src/` (TypeScript stripped; an import without extension is a `.ts`). */
function serve(html: string, url: string): { body: string | Buffer; type: string } | null {
  const u = new URL(url)
  if (u.hostname !== 'breach.local') return null
  const p = decodeURIComponent(u.pathname)
  if (p === '/index.html') return { body: html, type: 'text/html' }
  if (p.startsWith('/three/')) {
    const f = under(path.join(root, 'node_modules'), p)
    return f ? { body: fs.readFileSync(f), type: 'application/javascript' } : null
  }
  if (p.startsWith('/maps/')) {
    const f = under(root, p)
    return f ? { body: fs.readFileSync(f), type: 'application/json' } : null
  }
  if (p.startsWith('/src/')) {
    const f = under(root, p)
    if (!f) return null
    const file = fs.existsSync(f) ? f : `${f}.ts`
    return { body: stripTypeScriptTypes(fs.readFileSync(file, 'utf8'), { mode: 'strip' }), type: 'application/javascript' }
  }
  return null
}

/** Opens `html` in headless Chromium (software GL), waits for `window.ready`, and hands the page to `check`. Page and console errors are in `errors`. */
async function inBrowser(html: string, check: (page: { evaluate(f: string): Promise<unknown> }, errors: string[]) => Promise<void>): Promise<void> {
  const { chromium } = createRequire(import.meta.url)('../../ai-agent/node_modules/playwright')
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  try {
    const page = await browser.newPage({ viewport: { width: 512, height: 512 } })
    const errors: string[] = []
    page.on('pageerror', (e: Error) => errors.push(e.message))
    page.on('console', (m: { type(): string; text(): string }) => (m.type() === 'error' ? errors.push(m.text()) : 0))
    await page.route('**/*', (route: Route) => {
      const r = serve(html, route.request().url())
      return r ? route.fulfill({ status: 200, contentType: r.type, body: r.body, headers: { 'access-control-allow-origin': '*' } }) : route.abort()
    })
    const failed = new Promise<never>((_, reject) => page.once('pageerror', (e: Error) => reject(new Error(`page error before ready: ${e.message}`))))
    failed.catch(() => undefined) // a later page error must not become an unhandled rejection
    await page.goto('https://breach.local/index.html')
    await Promise.race([page.waitForFunction('window.ready === true', null, { timeout: 90000 }), failed])
    await check(page, errors)
  } finally {
    await browser.close()
  }
}

const IMPORTMAP = `<script type="importmap">{"imports":{"three":"https://breach.local/three/build/three.module.js","three/":"https://breach.local/three/"}}</script>`

/**
 * The game's own `createRenderer` on Saltworks with its 11 figures, as the page of the game builds it. `window.r` is the renderer, `window.frame(events)`
 * draws one frame of `window.state`. A missile, a bullet hole, a blast and a fading figure are added by the tests, not here.
 */
const RENDERER_PAGE = `<!doctype html><meta charset="utf-8">${IMPORTMAP}<body><script type="module">
import { createRenderer } from 'https://breach.local/src/render/renderer'
import { validateMap } from 'https://breach.local/src/map/map'
import { createBotBrains, spawnBots } from 'https://breach.local/src/sim/bots'
import { createState } from 'https://breach.local/src/sim/state'
import { DEFAULT_SETTINGS } from 'https://breach.local/src/settings'
const map = validateMap(await (await fetch('https://breach.local/maps/saltworks.json')).json())
const state = createState(map, { mode: 'tdm', difficulty: 'regular', seed: 1 })
spawnBots(state, createBotBrains(1), map)
state.tick = 200
window.state = state
window.r = createRenderer(document.body, map, DEFAULT_SETTINGS)
window.frame = (events = []) => window.r.render(window.state, events, 1 / 60)
window.sun = () => window.r.scene.children.find((o) => o.isDirectionalLight)
window.ready = true
</script>`

describe('the look in a headless browser (BL-102)', () => {
  it('edge wear in a headless screenshot: a mid-face pixel of a large box shows no wear (its colour equals the face colour within 2 %), and a pixel on an edge does', async () => {
    // One 8 m box seen face-on in the sun, drawn twice with the same patch: the real one, and a control with the edge wear left out
    // (BL_NO_WEAR). The face colour is the control's pixel (mottle and contact shade are the same in both).
    const html = `<!doctype html><meta charset="utf-8">${IMPORTMAP}
<canvas id="c"></canvas><script type="module">
import * as THREE from 'three'
import { applySurfaceDetail, LOOK } from 'https://breach.local/src/render/look.ts'
const canvas = document.getElementById('c')
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(512, 512, false)
renderer.toneMapping = THREE.ACESFilmicToneMapping
const scene = new THREE.Scene()
scene.add(new THREE.HemisphereLight(LOOK.hemisphere.sky, LOOK.hemisphere.ground, LOOK.hemisphere.intensity))
const sun = new THREE.DirectionalLight(LOOK.sun.color, LOOK.sun.intensity)
sun.position.set(...LOOK.sun.direction)
scene.add(sun, sun.target)
const box = (noWear) => {
  const m = new THREE.MeshLambertMaterial({ color: LOOK.palette.concrete })
  applySurfaceDetail(m, 'box')
  if (noWear) m.defines.BL_NO_WEAR = '1'
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), m, 1)
  mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(8, 8, 8).setPosition(0, 4, 0))
  scene.add(mesh)
  return mesh
}
const real = box(false)
const control = box(true)
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100)
camera.position.set(0, 4, 20)
camera.lookAt(0, 4, 0)
const gl = renderer.getContext()
const row = (wear) => {
  real.visible = wear
  control.visible = !wear
  renderer.render(scene, camera)
  const a = new Uint8Array(512 * 4)
  gl.readPixels(0, 256, 512, 1, gl.RGBA, gl.UNSIGNED_BYTE, a)
  return Array.from({ length: 512 }, (_, x) => [a[x * 4], a[x * 4 + 1], a[x * 4 + 2]])
}
window.result = (() => {
  const withWear = row(true)
  const without = row(false)
  const first = withWear.findIndex((p) => p[0] + p[1] + p[2] > 0) // the first pixel of the box face on this row
  return { first, mid: [withWear[256], without[256]], edge: [withWear.slice(first, first + 4), without.slice(first, first + 4)] }
})()
window.ready = true
</script>`
    await inBrowser(html, async (page, errors) => {
      expect(errors).toEqual([]) // the patched shader compiled
      const r = (await page.evaluate('window.result')) as { first: number; mid: number[][]; edge: number[][][] }
      expect(r.first, 'the box face is on the row').toBeGreaterThan(0)
      const rel = (a: number[], b: number[]): number => Math.max(...a.map((v, i) => Math.abs(v - b[i]!) / Math.max(b[i]!, 1)))
      expect(rel(r.mid[0]!, r.mid[1]!), 'mid-face pixel: no wear').toBeLessThanOrEqual(0.02)
      // the first four pixels of the face are within 0.04 m of its edge: the worn edge shows in them
      expect(Math.max(...r.edge[0]!.map((p, i) => rel(p, r.edge[1]![i]!))), 'edge pixels: worn').toBeGreaterThan(0.04)
    })
  }, 120_000)

  it('createRenderer on Saltworks with its figures, sky, fog and sun shadow draws with no page or console error, builds the sun\'s shadow map during setup, and compiles no new program when a missile, a bullet hole, a blast and a fading figure first appear', async () => {
    await inBrowser(RENDERER_PAGE, async (page, errors) => {
      const setup = (await page.evaluate(`(() => ({
        programs: window.r.three.info.programs.length,
        shadowMap: !!window.sun().shadow.map,
        shadowsOn: window.r.three.shadowMap.enabled,
      }))()`)) as { programs: number; shadowMap: boolean; shadowsOn: boolean }
      expect(setup.shadowsOn, 'shadows are on').toBe(true)
      expect(setup.shadowMap, 'the sun shadow map exists after setup').toBe(true)
      expect(setup.programs, 'the setup compiled programs').toBeGreaterThan(0)
      const after = (await page.evaluate(`(() => {
        for (let i = 0; i < 3; i++) window.frame()
        const s = window.state
        // all of it straight ahead of the camera (an object outside the view is culled and would compile nothing): a missile in flight,
        // a bullet hole, a blast, and a bot that died 1.67 s ago (half way through its 0.5 s fade)
        const [x, , z] = s.player.pos
        const ahead = (m, y) => [x - Math.sin(s.player.yaw) * m, y, z - Math.cos(s.player.yaw) * m]
        s.projectiles.push({ id: 9000, kind: 'missile', ownerId: 2, pos: ahead(4, 1.5), vel: [0, 0, -30], fuseTicks: 100 })
        const dead = s.bots[0]
        dead.alive = false
        dead.deathTick = s.tick - 100
        dead.pos = ahead(6, s.player.pos[1])
        const events = [{ type: 'hit', tick: s.tick, pos: ahead(8, 1), normal: [0, 1, 0] }, { type: 'explosion', tick: s.tick, pos: ahead(10, 1) }]
        window.frame(events)
        for (let i = 0; i < 2; i++) window.frame()
        return window.r.three.info.programs.length
      })()`)) as number
      expect(errors).toEqual([])
      expect(after, 'no program compiled in play').toBe(setup.programs)
    })
  }, 180_000)

  it('a frame drawn with the player far from the origin puts the sky dome at the camera position (BL-102: the renderer calls followCamera every frame)', async () => {
    await inBrowser(RENDERER_PAGE, async (page, errors) => {
      const r = (await page.evaluate(`(() => {
        window.state.player.pos = [90, 0, 80]
        window.frame()
        const sky = window.r.scene.getObjectByName('sky')
        const cam = window.r.scene.children.find((o) => o.isCamera)
        return { sky: sky.position.toArray(), cam: cam.position.toArray() }
      })()`)) as { sky: number[]; cam: number[] }
      expect(errors).toEqual([])
      expect(r.cam[0], 'the camera is far from the origin').toBeGreaterThan(50)
      expect(r.sky).toEqual(r.cam)
    })
  }, 180_000)

  it('after the WebGL context is lost and restored, createRenderer asks for a new shadow-map update', async () => {
    await inBrowser(RENDERER_PAGE, async (page, errors) => {
      const r = (await page.evaluate(`new Promise((resolve) => {
        window.frame()
        const three = window.r.three
        const before = three.shadowMap.needsUpdate
        const gl = three.getContext()
        const lose = gl.getExtension('WEBGL_lose_context')
        window.r.canvas.addEventListener('webglcontextrestored', () => setTimeout(() => resolve({
          before,
          enabled: three.shadowMap.enabled,
          autoUpdate: three.shadowMap.autoUpdate,
          needsUpdate: three.shadowMap.needsUpdate,
        }), 0), { once: true })
        lose.loseContext()
        setTimeout(() => lose.restoreContext(), 50)
      })`)) as { before: boolean; enabled: boolean; autoUpdate: boolean; needsUpdate: boolean }
      expect(r.before, 'the one update was spent before the loss').toBe(false)
      expect(r).toMatchObject({ enabled: true, autoUpdate: false, needsUpdate: true })
      expect(errors.filter((e) => !/context/i.test(e))).toEqual([])
    })
  }, 180_000)
})
