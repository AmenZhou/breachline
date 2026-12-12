// BL-105 hand check (not part of `npm test` or `npm run test:browser`): the frame cost of the textured world against the plain one.
//
//   node scripts/world-frame-cost.mjs <folder with src/ and maps/ of commit 34d5848> [repeats]
//
// "Today" is the code of 34d5848 (the folder you pass: `git archive 34d5848 src maps | tar -x -C <folder>`), "new" is this checkout with the 27
// world files, the sky and the 4 figure files loaded (as main.ts does). Since round 3 (BL-98 to BL-100, BL-107) the figure and gun code of the two differs: the
// Longshore street view has no soldiers and, on both sides, no first-person gun (taken off the camera), so its ratio is the world only; the
// 16-soldier scene is the game's scene (gun on, figure bumps on) and measures the textured world and the round-3 soldiers together. Headless
// Chromium from ai-agent/node_modules with software GL (swiftshader), 1280 x 720, no server (the files are answered by Playwright routing), the
// median of 12 frames after 3 warm-up frames, `repeats` runs (default 3) of each side. The one ceiling of BL-105 (owner decision D2, amended
// 2026-12-10) that this script can check is the ratio new / today at most 3.5 on the Longshore street view (a hand check: the noise is about 0.13). The combined 16-soldier scene has no ceiling (owner decision
// 2026-12-09, picture gate, BL-105 "Frame cost"): it is printed as measured; its figure part is checked by scripts/figure-frame-cost.mjs (BL-107).
// The laptop play-test is the real check.
import fs from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const today = process.argv[2] ? path.resolve(process.argv[2]) : null
const repeats = Number(process.argv[3] ?? 3)
if (!today || !fs.existsSync(path.join(today, 'src'))) {
  console.error('usage: node scripts/world-frame-cost.mjs <folder with src/ and maps/ of commit 34d5848> [repeats]')
  process.exit(1)
}
const { chromium } = createRequire(import.meta.url)(path.join(root, 'ai-agent/node_modules/playwright'))

const under = (base, rel) => {
  const p = path.resolve(base, `.${rel}`)
  return p.startsWith(base + path.sep) ? p : null
}

/** `f` when it is an existing file, else null: a path outside the base, a missing file or a directory fails the request (null) instead of throwing in the route handler. */
const isFile = (f) => (f && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null)

/** Answers https://today.local and https://new.local from the two source trees (TypeScript stripped), three.js and public/textures; null for anything else. */
function serve(url, html) {
  const u = new URL(url)
  const base = u.hostname === 'today.local' ? today : u.hostname === 'new.local' ? root : null
  if (!base) return null
  let p
  try { p = decodeURIComponent(u.pathname) } catch { return null } // a malformed % code fails the request
  const bytes = (f, type) => (f ? { body: fs.readFileSync(f), type } : null)
  if (p === '/index.html') return { body: html, type: 'text/html' }
  if (p.startsWith('/three/')) return bytes(isFile(under(path.join(root, 'node_modules'), p)), 'application/javascript')
  if (p.startsWith('/textures/')) return bytes(isFile(under(path.join(root, 'public'), p)), 'image/jpeg')
  if (p.startsWith('/maps/')) return bytes(isFile(under(base, p)), 'application/json')
  if (p.startsWith('/src/')) {
    const f = under(base, p)
    const file = f && (isFile(f) ?? isFile(`${f}.ts`))
    return file ? { body: stripTypeScriptTypes(fs.readFileSync(file, 'utf8'), { mode: 'strip' }), type: 'application/javascript' } : null
  }
  return null
}

// player: feet position, yaw (forward is (-sin yaw, 0, -cos yaw)), pitch; soldiers: 16 of them 5 to 40 m in front of the camera
const SCENES = {
  'Longshore street view': { map: 'longshore', pos: [27, 0, 46], yaw: Math.atan2(2, 16), pitch: Math.atan2(0.25, Math.hypot(2, 16)), soldiers: false, ceiling: 3.5 }, // BL-105 amended 2026-12-10: the owner's ceiling is 3.5 (was 3.0); a hand check, not a gate
  '16 soldiers (Saltworks)': { map: 'saltworks', pos: [56.6, 0, 57.5], yaw: 0, pitch: -0.02, soldiers: true, ceiling: null },
}

const pageHtml = (host, textured, scene) => `<!doctype html><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"https://${host}/three/build/three.module.js","three/":"https://${host}/three/"}}</script>
<body style="margin:0"><script type="module">
import { createRenderer } from 'https://${host}/src/render/renderer'
import { validateMap } from 'https://${host}/src/map/map'
import { createActor, createState } from 'https://${host}/src/sim/state'
import { DEFAULT_SETTINGS } from 'https://${host}/src/settings'
${textured ? `import { loadFigureDetail, loadWorldTextures } from 'https://${host}/src/render/world'` : ''}
const map = validateMap(await (await fetch('https://${host}/maps/${scene.map}.json')).json())
const state = createState(map, { mode: 'tdm', difficulty: 'regular', seed: 1 })
state.tick = 200
state.player.pos = ${JSON.stringify(scene.pos)}
state.player.yaw = state.player.aimYaw = ${scene.yaw} // the camera reads aimYaw and aimPitch (camera.ts), not yaw and pitch
state.player.pitch = state.player.aimPitch = ${scene.pitch}
${scene.soldiers ? `for (let i = 0; i < 16; i++) {
  const dist = 5 + (i * 35) / 15
  const x = ${scene.pos[0]} + ((i % 4) - 1.5) * 2.2
  state.bots.push(createActor(2 + i, i % 2 ? 'A' : 'B', [x, 0, ${scene.pos[2]} - dist], Math.PI))
}` : ''}
const r = createRenderer(document.body, map, DEFAULT_SETTINGS${textured ? ', await loadWorldTextures(), await loadFigureDetail()' : ''})
${scene.soldiers ? '' : `// the street view is the world only: no first-person gun on either side
const cam = r.scene.children.find((o) => o.isCamera)
cam.remove(cam.children.find((o) => o.children.some((c) => c.name === 'gun')))`}
const gl = r.three.getContext()
const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
window.measure = (n) => {
  for (let i = 0; i < 3; i++) { r.render(state, [], 1 / 60); sync() }
  const t = []
  for (let i = 0; i < n; i++) { const t0 = performance.now(); r.render(state, [], 1 / 60); sync(); t.push(performance.now() - t0) }
  t.sort((a, b) => a - b)
  return (t[(n >> 1) - 1] + t[n >> 1]) / 2
}
window.ready = true
</script>`

async function measure(browser, host, textured, scene) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const html = pageHtml(host, textured, scene)
  await page.route('**/*', (route) => {
    const r = serve(route.request().url(), html)
    return r ? route.fulfill({ status: 200, contentType: r.type, body: r.body, headers: { 'access-control-allow-origin': '*' } }) : route.abort()
  })
  await page.goto(`https://${host}/index.html`)
  await page.waitForFunction('window.ready === true', null, { timeout: 120000 })
  const ms = await page.evaluate('window.measure(12)')
  await page.close()
  if (errors.length) throw new Error(errors.join('; '))
  return ms
}

const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  for (const [name, scene] of Object.entries(SCENES)) {
    const ratios = []
    for (let i = 0; i < repeats; i++) {
      const before = await measure(browser, 'today.local', false, scene)
      const after = await measure(browser, 'new.local', true, scene)
      ratios.push(after / before)
      console.log(`${name}, run ${i + 1}: today ${before.toFixed(1)} ms, textured ${after.toFixed(1)} ms, ratio ${(after / before).toFixed(2)}`)
    }
    const verdict = scene.ceiling === null ? 'measured, no ceiling (BL-105; combined scene)' : `(ceiling ${scene.ceiling}) ${Math.max(...ratios) <= scene.ceiling ? 'OK' : 'ABOVE THE CEILING'}`
    console.log(`${name}: ratios ${ratios.map((r) => r.toFixed(2)).join(', ')} ${verdict}`)
  }
} finally {
  await browser.close()
}
