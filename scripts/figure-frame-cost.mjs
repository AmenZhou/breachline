// BL-107 hand check (not part of `npm test` or `npm run test:browser`): the frame cost of the round-3 soldiers and guns against today's.
//
//   node scripts/figure-frame-cost.mjs <folder with src/ and maps/ of commit 8de775a> [repeats]
//
// "Today" is the code of 8de775a (the folder you pass: `git archive -o x.tar 8de775a src maps`, then `tar -x -C <folder>`): the BL-98 figures of the 2026-12-08
// text and the plain BL-102 world. "New" is this checkout with BL-105's 15 world files, and BL-107's four figure files and the metal plate loaded. Headless
// Chromium from ai-agent/node_modules with software GL (swiftshader), 1280 x 720, no server (the files are answered by Playwright routing), the median of 12
// frames after 3 warm-up frames, `repeats` runs (default 3) of each side. The figure part of a scene is (the scene minus its world-only run) over (today's scene
// minus today's world-only run); the world-only run is the same view with no soldiers (or, in first person, with the gun taken off the camera). The ceilings of
// BL-107 (owner decision D1): figure part at most 2.0 in the 16-soldier scene, 2.3 with 16 near soldiers, 3.0 for the first-person gun. The laptop play-test
// is the real check. The scenes are those of the prototype's shots.mjs: the Saltworks street at (56.6, 1.65, 57.5), 16 soldiers 5 to 40 m away, and the
// first-person view at (56, 1.65, 57), yaw 0.25, pitch -0.04.
import fs from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const today = process.argv[2] ? path.resolve(process.argv[2]) : null
const repeats = Number(process.argv[3] ?? 3)
if (!today || !fs.existsSync(path.join(today, 'src'))) {
  console.error('usage: node scripts/figure-frame-cost.mjs <folder with src/ and maps/ of commit 8de775a> [repeats]')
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

/** One page per side and variant: `window.measure(scene)` draws the scene and returns the median frame time in ms. `detail` false hands createRenderer a null figure set. */
const pageHtml = (host, textured, detail) => `<!doctype html><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"https://${host}/three/build/three.module.js","three/":"https://${host}/three/"}}</script>
<body style="margin:0"><script type="module">
import { createRenderer } from 'https://${host}/src/render/renderer'
import { validateMap } from 'https://${host}/src/map/map'
import { createActor, createState } from 'https://${host}/src/sim/state'
import { DEFAULT_SETTINGS } from 'https://${host}/src/settings'
${textured ? `import { loadFigureDetail, loadWorldTextures } from 'https://${host}/src/render/world'` : ''}
const map = validateMap(await (await fetch('https://${host}/maps/saltworks.json')).json())
const state = createState(map, { mode: 'tdm', difficulty: 'regular', seed: 1 })
state.tick = 200
const textures = ${textured ? 'await loadWorldTextures()' : 'null'}
const detail = ${textured && detail ? 'await loadFigureDetail()' : 'null'}
${textured ? "if (!textures || (" + (detail ? 'true' : 'false') + " && !detail)) throw new Error('the texture files did not load')" : ''}
const settings = { ...DEFAULT_SETTINGS }
const r = createRenderer(document.body, map, settings, ${textured ? 'textures, detail' : ''})
const gl = r.three.getContext()
const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
const WP = ['kestrel', 'hornet', 'breaker12', 'harrier', 'gannet', 'p10', 'longwatch', 'petrel']
const bots = (list) => { state.bots = list.map(([team, pos, yaw, weapon], i) => Object.assign(createActor(2 + i, team, pos, yaw), { weapon })) }
const mixed = () => Array.from({ length: 16 }, (_, k) => [k % 2 ? 'A' : 'B', [[54.9, 58.3, 56.6][k % 3], 0, 57.5 - (5 + (35 * k) / 15)], Math.PI + 0.2 * Math.sin(k), WP[(k * 3) % 8]])
const near = () => Array.from({ length: 16 }, (_, k) => [k % 2 ? 'A' : 'B', [50 + (k % 8) * 1.7, 0, 57.5 - (k < 8 ? 5 : 9)], Math.PI, 'kestrel'])
const far = () => Array.from({ length: 16 }, (_, k) => [k % 2 ? 'A' : 'B', [[54.9, 58.3, 56.6][k % 3], 0, 40 - (k * 22) / 15], Math.PI + 0.2 * Math.sin(k), 'kestrel'])
const view = (pos, yaw, pitch, fov) => { state.player.pos = pos; state.player.yaw = state.player.aimYaw = yaw; state.player.pitch = state.player.aimPitch = pitch; /* the camera reads aimYaw and aimPitch */ settings.fov = fov; r.resize() }
const camera = r.scene.children.find((o) => o.isCamera)
const gunGroup = camera.children.find((o) => o.children.some((c) => c.name === 'gun'))
const SCENES = {
  'crowd': () => { bots(mixed()); view([56.6, 0, 57.5], 0, -0.02, DEFAULT_SETTINGS.fov) },
  'crowd-base': () => { bots([]); view([56.6, 0, 57.5], 0, -0.02, DEFAULT_SETTINGS.fov) },
  'near60': () => { bots(near()); view([56, 0, 57.5], 0, -0.03, 60) },
  'near60-base': () => { bots([]); view([56, 0, 57.5], 0, -0.03, 60) },
  'far': () => { bots(far()); view([56.6, 0, 57.5], 0, -0.02, DEFAULT_SETTINGS.fov) },
  ...Object.fromEntries(Object.entries({ rifle: 'kestrel', smg: 'hornet', shotgun: 'breaker12', marksman: 'harrier', sniper: 'longwatch', lmg: 'gannet', launcher: 'petrel', pistol: 'p10' }).map(([cls, id]) => [\`fp-\${cls}\`, () => { bots([]); camera.add(gunGroup); state.player.weapon = id; view([56, 0, 57], 0.25, -0.04, DEFAULT_SETTINGS.fov) }])),
  'fp-base': () => { bots([]); camera.remove(gunGroup); view([56, 0, 57], 0.25, -0.04, DEFAULT_SETTINGS.fov) },
}
window.measure = (scene, n = 12) => {
  SCENES[scene]()
  for (let i = 0; i < 3; i++) { r.render(state, [], 1 / 60); sync() }
  const t = []
  for (let i = 0; i < n; i++) { const t0 = performance.now(); r.render(state, [], 1 / 60); sync(); t.push(performance.now() - t0) }
  t.sort((a, b) => a - b)
  return { ms: (t[(n >> 1) - 1] + t[n >> 1]) / 2, triangles: r.three.info.render.triangles, calls: r.three.info.render.calls }
}
window.ready = true
</script>`

async function measureAll(browser, host, textured, detail, scenes) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => (m.type() === 'error' ? errors.push(m.text()) : 0))
  const html = pageHtml(host, textured, detail)
  await page.route('**/*', (route) => {
    const r = serve(route.request().url(), html)
    return r ? route.fulfill({ status: 200, contentType: r.type, body: r.body, headers: { 'access-control-allow-origin': '*' } }) : route.abort()
  })
  await page.goto(`https://${host}/index.html`)
  await page.waitForFunction('window.ready === true', null, { timeout: 180000 })
  const out = {}
  for (const s of scenes) out[s] = await page.evaluate(`window.measure(${JSON.stringify(s)}, ${s.startsWith('fp') ? 15 : 12})`) // the median of 15 frames in first person, 12 elsewhere (the prototype's)
  await page.close()
  if (errors.length) throw new Error(errors.join('; '))
  return out
}

const CLASSES = ['rifle', 'smg', 'shotgun', 'marksman', 'sniper', 'lmg', 'launcher', 'pistol']
// The scenes without soldiers come first: `createActorViews` keeps the views of bots that have left the state, so a world-only run after a soldier run would still draw them.
const SCENES = ['crowd-base', 'near60-base', 'fp-base', ...CLASSES.map((c) => `fp-${c}`), 'crowd', 'near60', 'far']
const part = (n, nb, t, tb) => (n - nb) / (t - tb)
const f1 = (v) => v.toFixed(1)
const f2 = (v) => v.toFixed(2)

const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const runs = []
  for (let i = 0; i < repeats; i++) {
    const t = await measureAll(browser, 'today.local', false, false, SCENES)
    const n = await measureAll(browser, 'new.local', true, true, SCENES)
    const n0 = await measureAll(browser, 'new.local', true, false, ['fp-rifle', 'near60'])
    // the world-only runs of the new side are the same for the detail-off page
    runs.push({ t, n, n0 })
    const ms = (o, s) => f1(o[s].ms)
    console.log(`run ${i + 1}: crowd ${ms(t, 'crowd')} -> ${ms(n, 'crowd')} (world only ${ms(t, 'crowd-base')} -> ${ms(n, 'crowd-base')}); near60 ${ms(t, 'near60')} -> ${ms(n, 'near60')} (world ${ms(t, 'near60-base')} -> ${ms(n, 'near60-base')}); far ${ms(t, 'far')} -> ${ms(n, 'far')}; fp-rifle ${ms(t, 'fp-rifle')} -> ${ms(n, 'fp-rifle')} (world ${ms(t, 'fp-base')} -> ${ms(n, 'fp-base')})`)
  }
  const rows = []
  const add = (name, ceiling, fn) => {
    const v = runs.map(fn)
    rows.push({ name, ceiling, v })
    console.log(`${name}: ${v.map((x) => x.toFixed(3)).join(', ')}${ceiling ? ` (ceiling ${ceiling}) ${Math.max(...v) <= ceiling ? 'OK' : 'ABOVE THE CEILING'}` : ''}`)
  }
  add('figure part, 16 soldiers as in the game (crowd)', 2.0, (r) => part(r.n.crowd.ms, r.n['crowd-base'].ms, r.t.crowd.ms, r.t['crowd-base'].ms))
  add('whole scene, 16 soldiers as in the game: textured world + new soldiers / today', null, (r) => r.n.crowd.ms / r.t.crowd.ms)
  add('figure part, 16 near soldiers, 60 degree view', 2.3, (r) => part(r.n.near60.ms, r.n['near60-base'].ms, r.t.near60.ms, r.t['near60-base'].ms))
  add('whole scene, 16 near soldiers, 60 degree view', null, (r) => r.n.near60.ms / r.t.near60.ms)
  add('figure part, 16 near soldiers, 60 degree view, bumps off', null, (r) => part(r.n0.near60.ms, r.n['near60-base'].ms, r.t.near60.ms, r.t['near60-base'].ms))
  add('figure part, 16 far soldiers', null, (r) => part(r.n.far.ms, r.n['crowd-base'].ms, r.t.far.ms, r.t['crowd-base'].ms))
  add('figure part, first person, rifle', 3.0, (r) => part(r.n['fp-rifle'].ms, r.n['fp-base'].ms, r.t['fp-rifle'].ms, r.t['fp-base'].ms))
  add('figure part, first person, rifle, bumps off', null, (r) => part(r.n0['fp-rifle'].ms, r.n['fp-base'].ms, r.t['fp-rifle'].ms, r.t['fp-base'].ms))
  for (const c of CLASSES.slice(1)) add(`figure part, first person, ${c}`, 3.0, (r) => part(r.n[`fp-${c}`].ms, r.n['fp-base'].ms, r.t[`fp-${c}`].ms, r.t['fp-base'].ms))
  console.log(`triangles (last run) today / new: crowd ${runs.at(-1).t.crowd.triangles} / ${runs.at(-1).n.crowd.triangles}, near60 ${runs.at(-1).t.near60.triangles} / ${runs.at(-1).n.near60.triangles}, far ${runs.at(-1).t.far.triangles} / ${runs.at(-1).n.far.triangles}, draw calls crowd ${runs.at(-1).t.crowd.calls} / ${runs.at(-1).n.crowd.calls}`)
  const worst = rows.filter((r) => r.ceiling).some((r) => Math.max(...r.v) > r.ceiling)
  console.log(worst ? 'AT LEAST ONE CEILING BROKEN (see above)' : 'every ceiling holds')
} finally {
  await browser.close()
}
