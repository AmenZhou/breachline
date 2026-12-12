// Frame cost, same method as the game's scripts/world-frame-cost.mjs: headless Chromium, software GL (swiftshader), 1280 x 720, no server (Playwright routing),
// the median of 12 frames after 3 warm-up frames, a fresh page per measurement.
//   base  = commit 34d5848 (the pre-texture baseline BL-105 defines, extracted in <scratch>/today-34d5848)
//   cur   = a9625d5 as it is (15 textures)
//   proto = a9625d5 with the prototype applied; the item switches come from the argument
// usage: node measure.mjs <repeats> <label=json> ...   e.g. node measure.mjs 3 base cur all alone:sky
//   labels: base | cur | all | alone:<item> | without:<item> ; each result line is appended to measure.jsonl
import fs from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import path from 'node:path'

const WT = '<scratch>'
const HERE = '<scratch>'
const BASE = '<scratch>/today-34d5848'
const { chromium } = createRequire(import.meta.url)(`${WT}/ai-agent/node_modules/playwright`)
const ITEMS = ['sky', 'light', 'apron', 'skyline', 'perim', 'kinds', 'grime', 'details', 'ground', 'decals', 'water', 'skyLast']

const isFile = (f) => (f && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null)
function serve(url, html) {
  const u = new URL(url)
  const base = u.hostname === 'base.local' ? BASE : u.hostname === 'new.local' ? WT : null
  if (!base) return null
  const p = decodeURIComponent(u.pathname)
  const bytes = (f, type) => (f ? { body: fs.readFileSync(f), type } : null)
  if (p === '/index.html') return { body: html, type: 'text/html' }
  if (p.startsWith('/three/')) return bytes(isFile(`${WT}/node_modules${p}`), 'application/javascript')
  if (p.startsWith('/textures/')) return bytes(isFile(`${WT}/public${p}`), 'image/jpeg')
  if (p.startsWith('/tex/')) return bytes(isFile(`${HERE}/downloads${p.slice(4)}`), 'application/octet-stream')
  if (p.startsWith('/proto/')) return bytes(isFile(`${HERE}/proto${p.slice(6)}`), 'application/javascript')
  if (p.startsWith('/maps/')) return bytes(isFile(`${base}${p}`), 'application/json')
  if (p.startsWith('/src/')) {
    const f0 = `${base}${p}`
    const f = isFile(f0) ?? isFile(`${f0}.ts`)
    return f ? { body: stripTypeScriptTypes(fs.readFileSync(f, 'utf8'), { mode: 'strip' }), type: 'application/javascript' } : null
  }
  return null
}

const VIEWS = {
  street: { map: 'longshore', pos: [27, 0, 46], yaw: Math.atan2(2, 16), pitch: Math.atan2(0.25, Math.hypot(2, 16)) },
  b30: { map: 'longshore', pos: [60, 0, 59.4], yaw: 0, pitch: 0.17 },
  saltworks: { map: 'saltworks', pos: [8, 0, 30], yaw: -Math.PI / 2, pitch: 0.02 },
}
const pageHtml = (host, variant, items, view) => `<!doctype html><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"https://${host}/three/build/three.module.js","three/examples/jsm/":"https://${host}/three/examples/jsm/"}}</script>
<body style="margin:0"><script type="module">
import { createRenderer } from 'https://${host}/src/render/renderer'
import { validateMap } from 'https://${host}/src/map/map'
import { createState } from 'https://${host}/src/sim/state'
import { DEFAULT_SETTINGS } from 'https://${host}/src/settings'
${variant !== 'base' ? `import { loadFigureDetail, loadWorldTextures } from 'https://${host}/src/render/world'` : ''}
${variant === 'proto' ? `import * as proto from 'https://${host}/proto/proto.js'
import { loadNewSets, loadSky } from 'https://${host}/proto/assets.js'` : ''}
const view = ${JSON.stringify(view)}
const map = validateMap(await (await fetch('https://${host}/maps/' + view.map + '.json')).json())
const state = createState(map, { mode: 'tdm', difficulty: 'regular', seed: 1 })
state.tick = 200
Object.assign(state.player, { pos: view.pos, yaw: view.yaw, pitch: view.pitch })
const tex = ${variant !== 'base' ? 'await loadWorldTextures()' : 'null'}
const r = createRenderer(document.body, map, DEFAULT_SETTINGS${variant !== 'base' ? ', tex, await loadFigureDetail()' : ''})
const cam = r.scene.children.find((o) => o.isCamera)
cam.remove(cam.children.find((o) => o.children.some((c) => c.name === 'gun')))
let stats = null
${variant === 'proto' ? `{
  const ctx = { sky: await loadSky(), sets: await loadNewSets(), world: tex }
  const t0 = performance.now()
  stats = proto.apply(r.scene, map, view.map, ctx, ${JSON.stringify(items)})
  stats.applyMs = performance.now() - t0
  r.three.shadowMap.needsUpdate = true
}` : ''}
const gl = r.three.getContext()
const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
window.measure = (n) => {
  for (let i = 0; i < 3; i++) { r.render(state, [], 1 / 60); sync() }
  const t = []
  for (let i = 0; i < n; i++) { const t0 = performance.now(); r.render(state, [], 1 / 60); sync(); t.push(performance.now() - t0) }
  t.sort((a, b) => a - b)
  const i = r.three.info
  return { ms: (t[(n >> 1) - 1] + t[n >> 1]) / 2, calls: i.render.calls, tris: i.render.triangles, textures: i.memory.textures, geometries: i.memory.geometries, programs: i.programs?.length ?? 0, stats }
}
window.ready = true
</script>`

const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
async function one(label, viewName) {
  const [kind, itemFull] = label.split(':')
  const [item, ...skip] = (itemFull ?? '').split('+')
  const variant = label === 'base' ? 'base' : label === 'cur' ? 'cur' : 'proto'
  const host = variant === 'base' ? 'base.local' : 'new.local'
  const items = Object.fromEntries(ITEMS.map((k) => [k, kind === 'all' ? true : kind === 'alone' ? k === item : kind === 'without' ? k !== item : false]))
  // the sun/sky items are not independent of the dome: skyLast only means something with the sky
  items.groundSkip = skip
  const view = VIEWS[viewName]
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
  const html = pageHtml(host, variant, items, view)
  await page.route('**/*', (route) => {
    const r = serve(route.request().url(), html)
    return r ? route.fulfill({ status: 200, contentType: r.type, body: r.body, headers: { 'access-control-allow-origin': '*' } }) : route.abort()
  })
  await page.goto(`https://${host}/index.html`)
  await page.waitForFunction('window.ready === true', null, { timeout: 240000 })
  const res = await page.evaluate('window.measure(12)')
  await page.close()
  if (errors.length) console.log('ERRORS', label, errors.slice(0, 3))
  return res
}

const repeats = Number(process.argv[2])
const labels = process.argv.slice(3).filter((a) => !a.startsWith('--'))
const viewNames = (process.argv.find((a) => a.startsWith('--views='))?.slice(8) ?? 'street,b30').split(',')
const out = `${HERE}/measure.jsonl`
try {
  for (let rep = 0; rep < repeats; rep++) {
    for (const label of labels) {
      for (const v of viewNames) {
        const r = await one(label, v)
        const line = { t: new Date().toISOString(), rep, label, view: v, ms: +r.ms.toFixed(1), calls: r.calls, tris: r.tris, textures: r.textures, geometries: r.geometries, programs: r.programs, applyMs: r.stats?.applyMs ? +r.stats.applyMs.toFixed(0) : null }
        console.log(JSON.stringify(line))
        fs.appendFileSync(out, JSON.stringify(line) + '\n')
      }
    }
  }
} finally {
  await browser.close()
}
