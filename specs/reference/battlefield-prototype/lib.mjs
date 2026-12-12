// Playwright helper (method of <scratch>/proto3/lib.mjs): own headless Chromium with software WebGL, no server, no port.
// Files come from disk through page.route; any other request is aborted.
//   /src/*   the game (breachline-gameplay-pass a9625d5, READ ONLY), TypeScript types stripped
//   /maps/*  the game's maps;  /wtex/* the game's public/textures;  /three/* its three.js
//   /tex/*   the 13 approved CC0 downloads;  /proto/* this folder
import { readFileSync, existsSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { extname } from 'node:path'

export const WT = '<scratch>'
export const HERE = '<scratch>'
const require = createRequire(import.meta.url)
const { chromium } = require('<scratch>/ai-agent/node_modules/playwright')
const { stripTypeScriptTypes } = require('node:module')
const MIME = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.html': 'text/html', '.json': 'application/json', '.jpg': 'image/jpeg', '.hdr': 'application/octet-stream' }

function file(f) {
  if (!existsSync(f) || statSync(f).isDirectory()) return null
  return { body: readFileSync(f), type: MIME[extname(f)] ?? 'application/octet-stream' }
}
function ts(f0) {
  let f = f0
  if (!existsSync(f) || statSync(f).isDirectory()) f = `${f}.ts`
  if (!existsSync(f)) return null
  return { body: stripTypeScriptTypes(readFileSync(f, 'utf8'), { mode: 'strip' }), type: 'application/javascript' }
}
function serve(url, page) {
  const u = new URL(url)
  if (u.hostname !== 'breach.local') return null
  const p = decodeURIComponent(u.pathname)
  if (p === '/index.html') return { body: readFileSync(`${HERE}/proto/${page}`), type: 'text/html' }
  if (p.startsWith('/three/')) return file(`${WT}/node_modules${p}`)
  if (p.startsWith('/maps/')) return file(`${WT}${p}`)
  if (p.startsWith('/src/')) return ts(`${WT}${p}`)
  if (p.startsWith('/wtex/')) return file(`${WT}/public/textures${p.slice(5)}`)
  if (p.startsWith('/textures/')) return file(`${WT}/public${p}`)
  if (p.startsWith('/tex/')) return file(`${HERE}/downloads${p.slice(4)}`)
  if (p.startsWith('/proto/')) return file(`${HERE}/proto${p.slice('/proto'.length)}`)
  return null
}

export async function open(w = 1280, h = 720, page = 'page.html') {
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  const pg = await browser.newPage({ viewport: { width: w, height: h } })
  pg.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' || m.text().startsWith('INFO')) console.log('page', m.type() + ':', m.text().slice(0, 1500)) })
  pg.on('pageerror', (e) => console.log('pageerror:', e.message))
  await pg.route('**/*', (route) => {
    const r = serve(route.request().url(), page)
    if (!r) { console.log('blocked', route.request().url()); return route.abort() }
    return route.fulfill({ status: 200, contentType: r.type, body: r.body, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } })
  })
  await pg.goto('https://breach.local/index.html')
  await pg.waitForFunction('window.ready === true', null, { timeout: 180000 })
  return { browser, page: pg }
}
export const SHOTS = `${HERE}/shots`
