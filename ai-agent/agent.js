// Heuristic playtest agent (BL-49, C14). Assumes `npm run dev` already serves http://localhost:5180.
//   node ai-agent/agent.js [--map saltworks|longshore] --mode tdm --difficulty regular --seed 1 --log ai-agent/logs/run1.jsonl   (default map longshore)
//   node ai-agent/agent.js --matrix [--modes tdm,control] [--log ai-agent/logs]   (six runs, seeds 1 to 6)
// It plays through window.__game: start, setRealtime(false), then act(decision) + step(6) until phase `ended`.
// No model and no paid calls: the decisions come from lib/decide.js, so the same seed repeats.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { decide, newMemory } from './lib/decide.js'
import { buildNav, segmentClear } from './lib/geom.js'
import { DEFAULT_MAP_ID, MAP_IDS, loadMap } from './lib/maps.js'

const URL = process.env.BREACHLINE_URL ?? 'http://localhost:5180'
const TICKS_PER_DECISION = 6
const STATE_EVERY = 60
const MAX_DECISIONS = 8000 // 10:00 is 6000 decisions; more than that means the match did not end
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

function parseArgs(argv) {
  const a = { map: DEFAULT_MAP_ID, mode: 'tdm', difficulty: 'regular', seed: 1, log: null, matrix: false, modes: ['tdm', 'control'], primary: null, primary2: null, shots: null, glass: false, headed: false, pace: null }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (k === '--primary') a.primary = argv[++i] // a gun id picked on the loadout screen before the match
    else if (k === '--primary2') a.primary2 = argv[++i] // the second main gun (slot 2, BL-90); --primary picks slot 1
    else if (k === '--shots') a.shots = argv[++i] // folder for 1280x720 screenshots of the new features (also logs `feature` lines)
    else if (k === '--headed') a.headed = true // a visible browser window you can watch (real GPU, paced to real time)
    else if (k === '--pace') a.pace = Number(argv[++i]) // ms to wait after each 6-tick decision; --headed defaults to 100 (real time)
    else if (k === '--through-glass') a.glass = true // the robot sees and shoots through windows (sight rule, BL-86)
    else if (k === '--map') a.map = argv[++i] // the map to play on, passed to the page as ?map= (BL-97)
    else if (k === '--mode') a.mode = argv[++i]
    else if (k === '--difficulty') a.difficulty = argv[++i]
    else if (k === '--seed') a.seed = Number(argv[++i])
    else if (k === '--log') a.log = argv[++i]
    else if (k === '--modes') a.modes = argv[++i].split(',')
    else if (k === '--matrix') a.matrix = true
    else throw new Error(`unknown argument ${k}`)
  }
  if (!MAP_IDS.includes(a.map)) throw new Error(`unknown map "${a.map}" (known: ${MAP_IDS.join(', ')})`)
  return a
}

const commit = () => {
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

async function serverUp() {
  try {
    const res = await fetch(URL, { signal: AbortSignal.timeout(3000) })
    return res.ok
  } catch {
    return false
  }
}

const roundPos = (p) => p.map((v) => Math.round(v * 100) / 100)

/** One match. Returns the end line. Throws when the match does not end. */
async function playMatch(browser, opts, logPath, nav) {
  mkdirSync(dirname(resolve(logPath)), { recursive: true })
  writeFileSync(logPath, '')
  const tickOf = { value: 0 }
  const write = (line) => appendFileSync(logPath, JSON.stringify(line) + '\n')
  write({ type: 'run', tick: 0, seed: opts.seed, mode: opts.mode, difficulty: opts.difficulty, mapId: opts.map, commit: commit() })

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const solid = nav.boxes.filter((b) => b.material !== 'glass')
  const glass = nav.boxes.filter((b) => b.material === 'glass')
  const decideNav = opts.glass ? { ...nav, boxes: solid } : nav
  const taken = new Set()
  /** One screenshot per name, after a short wait so a rendered frame shows the HUD and effects. */
  const shot = async (name, wait = 120) => {
    if (!opts.shots || taken.has(name)) return
    taken.add(name)
    await page.waitForTimeout(wait)
    await page.screenshot({ path: resolve(opts.shots, `${opts.mode}-${opts.difficulty}-${opts.primary ?? 'kestrel'}-s${opts.seed}-${name}.png`) })
  }
  const feature = (tick, name, extra = {}) => write({ type: 'feature', tick, name, ...extra })
  page.on('console', (m) => {
    const level = m.type() === 'error' ? 'error' : m.type() === 'warning' ? 'warning' : null
    if (level) write({ type: 'console', tick: tickOf.value, level, text: m.text() })
  })
  page.on('pageerror', (e) => write({ type: 'console', tick: tickOf.value, level: 'error', text: `uncaught: ${e.message}` }))
  await page.goto(`${URL}/?map=${opts.map}`) // no other query parameter: `__game.start` below starts the match (a start parameter here would start one too)
  await page.waitForFunction(() => window.__game !== undefined, null, { timeout: 15000 })
  if (opts.primary || opts.primary2 || opts.shots) {
    // The loadout screen: click through it as a player would; `__game.start` below then starts the match with the pick.
    await page.click('[data-test="start-overlay"]')
    await page.waitForSelector('[data-test="screen-loadout"]', { state: 'visible', timeout: 5000 })
    await shot('loadout-screen', 200)
    if (opts.primary) {
      await page.click(`[data-test="loadout-primary-${opts.primary}"]`)
      const sel = await page.evaluate((id) => document.querySelector(`[data-test="loadout-primary-${id}"]`)?.dataset.selected, opts.primary)
      feature(0, 'loadout-pick', { gun: opts.primary, selected: sel })
      await shot(`loadout-pick-${opts.primary}`, 200)
    }
    if (opts.primary2) {
      await page.click(`[data-test="loadout-primary2-${opts.primary2}"]`)
      const sel = await page.evaluate((id) => document.querySelector(`[data-test="loadout-primary2-${id}"]`)?.dataset.selected, opts.primary2)
      feature(0, 'loadout-pick', { slot: 2, gun: opts.primary2, selected: sel })
    }
  }
  await page.evaluate((o) => {
    window.__game.start(o)
    window.__game.setRealtime(false)
  }, { mode: opts.mode, difficulty: opts.difficulty, seed: opts.seed })

  const mem = newMemory(opts.seed)
  const usedActions = new Set()
  let lastEventTick = 0
  let lastStateTick = -STATE_EVERY
  let openedBoard = false
  let view = await page.evaluate(() => window.__game.state())
  let decisions = 0
  // Slot keys (BL-90): press 2, 3, then 1 once each, a few seconds apart, and log which gun is in hand afterwards.
  const keyPresses = [{ key: 'weapon2', tick: 300 }, { key: 'weapon3', tick: 420 }, { key: 'weapon1', tick: 540 }]

  const logView = (v) => {
    for (const e of v.events) {
      if (e.tick <= lastEventTick) continue
      write({ type: 'event', tick: e.tick, event: e })
    }
    if (v.events.length > 0) lastEventTick = v.events[v.events.length - 1].tick
    if (v.tick - lastStateTick >= STATE_EVERY) {
      lastStateTick = v.tick
      const p = v.player
      write({
        type: 'state',
        tick: v.tick,
        player: { id: p.id, pos: roundPos(p.pos), hp: p.hp, weapon: p.weapon, mag: p.mag, score: v.score },
        actors: [
          { id: p.id, team: 'A', pos: roundPos(p.pos), alive: p.alive, hp: Math.round(p.hp), state: 'PLAYER' },
          ...v.bots.map((b) => ({ id: b.id, team: b.team, pos: roundPos(b.pos), alive: b.alive, hp: Math.round(b.hp), state: b.state, hold: (v.brains?.bots?.[b.id]?.holdUntil ?? 0) > v.tick })),
        ],
        points: v.points,
      })
    }
  }
  logView(view)

  const hud = () =>
    page.evaluate(() => {
      const q = (t) => document.querySelector(`[data-test="${t}"]`)
      return {
        barWidth: q('health-bar')?.style.width,
        barClass: q('health-bar')?.className,
        value: q('health-value')?.textContent,
        scope: q('scope') ? getComputedStyle(q('scope')).display : 'missing',
        crosshair: q('crosshair') ? getComputedStyle(q('crosshair')).display : 'missing',
        feed: [...document.querySelectorAll('[data-test="kill-line"]')].map((e) => e.textContent),
      }
    })
  const eyeOf = (p) => [p.pos[0], p.pos[1] + 1.65, p.pos[2]]
  const chestOf = (b) => [b.pos[0], b.pos[1] + 1.1, b.pos[2]]
  // true when the only thing between a and b is glass
  const glassOnly = (a, b) => segmentClear(solid, a, b) && !segmentClear(glass, a, b)
  const nearGlass = (pos) => glass.some((g) => pos.every((v, i) => v >= g.min[i] - 0.7 && v <= g.max[i] + 0.7))
  /** True when the player's aim is within `rad` of the direction from `from` to `to`, on the yaw plane. */
  const facing = (p, from, to, rad) => {
    const a = p.aimYaw - Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]))
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < rad
  }
  const SCOPED = ['longwatch', 'harrier']
  let prevHp = 100
  let lastMs = 0
  let maxMs = 0
  let spawnShotDone = false
  let lastWin = -1000
  let lastScope = ''
  const watch = async (view, fresh) => {
    const p = view.player
    const tick = view.tick
    if (!spawnShotDone && tick >= 12) {
      spawnShotDone = true
      feature(tick, 'health-full', await hud())
      await shot('health-full')
    }
    if (p.alive && p.hp < prevHp - 0.01 && p.hp < 100) {
      feature(tick, 'health-damage', { hp: p.hp, ...(await hud()) })
      await shot('health-damage')
    } else if (p.alive && p.hp > prevHp + 0.01 && p.hp < 100) {
      feature(tick, 'health-regen', { hp: p.hp, ...(await hud()) })
      await shot('health-regen')
    }
    prevHp = p.alive ? p.hp : 100
    if (p.alive && p.ads && SCOPED.includes(p.weapon)) {
      const h = await hud() // the picture shows once the zoom has blended in (BL-79), so wait for it
      if (h.scope !== lastScope) feature(tick, `scope-${p.weapon}`, h)
      lastScope = h.scope
      if (h.scope === 'block') await shot(`scope-${p.weapon}`)
    } else if (p.alive && p.ads && tick % 300 === 0) feature(tick, `ads-unscoped-${p.weapon}`, await hud())
    if (view.projectiles.some((q) => q.kind === 'missile')) {
      feature(tick, 'missile-in-flight', { missiles: view.projectiles.filter((q) => q.kind === 'missile').map((q) => ({ pos: q.pos.map((v) => Math.round(v * 10) / 10), fuse: q.fuseTicks })) })
      await shot('missile-in-flight', 30)
    }
    const eye = eyeOf(p)
    if (p.alive) {
      for (const b of view.bots) {
        if (!b.alive || b.team === 'A') continue
        const d = Math.hypot(b.pos[0] - eye[0], b.pos[2] - eye[2])
        if (d < 12 && segmentClear(solid, eye, chestOf(b)) && segmentClear(glass, eye, chestOf(b))) {
          feature(tick, 'figure-closeup', { bot: b.id, dist: Math.round(d * 10) / 10, weapon: b.weapon })
          await shot('figure-closeup', 40)
        }
        if (b.stance && b.stance !== 'stand' && d < 18 && facing(p, eye, chestOf(b), 0.35) && segmentClear(nav.boxes, eye, chestOf(b))) {
          feature(tick, `figure-${b.stance}`, { bot: b.id, dist: Math.round(d * 10) / 10 })
          await shot(`figure-${b.stance}`, 40)
        }
        if (d < 30 && glassOnly(eye, chestOf(b)) && tick - lastWin > 120) {
          lastWin = tick
          const c = chestOf(b)
          const off = Math.abs(Math.atan2(Math.sin(p.aimYaw - Math.atan2(-(c[0] - eye[0]), -(c[2] - eye[2]))), Math.cos(p.aimYaw - Math.atan2(-(c[0] - eye[0]), -(c[2] - eye[2])))))
          feature(tick, 'window-sight', { bot: b.id, dist: Math.round(d * 10) / 10, offAxisDeg: Math.round((off * 180) / Math.PI) })
          if (off < 0.1) await shot('window-someone-behind', 40) // only worth keeping when the player faces them
        }
      }
    }
    // events of this decision
    const byTick = new Map()
    for (const e of fresh) {
      if (!byTick.has(e.tick)) byTick.set(e.tick, [])
      byTick.get(e.tick).push(e)
    }
    for (const [t, evs] of byTick) {
      const ex = evs.find((e) => e.type === 'explosion' && e.weapon === 'petrel')
      if (ex) {
        const hits = evs.filter((e) => e.type === 'hit' && e.weapon === 'petrel')
        const targets = [...new Set(hits.map((e) => e.targetId))]
        feature(t, 'missile-blast', { pos: ex.pos, targets, damages: hits.map((e) => [e.targetId, Math.round(e.damage)]), nearGlass: ex.pos ? nearGlass(ex.pos) : false })
        const inView = ex.pos && Math.hypot(ex.pos[0] - eye[0], ex.pos[2] - eye[2]) < 35 && facing(p, eye, ex.pos, 0.5)
        if (inView) await shot('missile-explosion', 0)
        if (inView && targets.length >= 2) await shot('missile-blast-multi', 0)
      }
      for (const e of evs) {
        if (e.type === 'hit' && e.actorId === p.id && e.targetId !== p.id && e.weapon !== 'petrel' && glassOnly(eye, [view.bots.find((b) => b.id === e.targetId)?.pos[0] ?? 0, (view.bots.find((b) => b.id === e.targetId)?.pos[1] ?? 0) + 1.1, view.bots.find((b) => b.id === e.targetId)?.pos[2] ?? 0]))
          feature(t, 'window-bullet-hit', { target: e.targetId, weapon: e.weapon })
        if (e.type === 'kill') {
          await page.waitForTimeout(100)
          feature(t, 'killfeed', { killer: e.actorId, victim: e.targetId, weapon: e.weapon, feed: (await hud()).feed })
        }
      }
    }
  }

  while (view.phase === 'live' && decisions < MAX_DECISIONS) {
    const { input, names } = decide(view, mem, decideNav)
    for (const name of names) {
      if (usedActions.has(name)) continue
      usedActions.add(name)
      write({ type: 'action', tick: view.tick, name })
    }
    const t0 = Date.now()
    view = await page.evaluate(
      ({ input, n }) => {
        window.__game.act(input)
        window.__game.step(n)
        return window.__game.state()
      },
      { input, n: TICKS_PER_DECISION },
    )
    lastMs = Date.now() - t0
    maxMs = Math.max(maxMs, lastMs)
    if (lastMs > 1500) write({ type: 'stall', tick: view.tick, ms: lastMs })
    tickOf.value = view.tick
    const before = lastEventTick
    logView(view)
    if (opts.shots) await watch(view, view.events.filter((e) => e.tick > before))
    decisions += 1
    const nextKey = keyPresses[0]
    if (nextKey && view.tick >= nextKey.tick && view.player.alive) {
      keyPresses.shift()
      const after = await page.evaluate((key) => {
        window.__game.act({ buttons: { [key]: true } })
        window.__game.step(1)
        window.__game.act({ buttons: { [key]: false } })
        window.__game.step(1)
        const p = window.__game.state().player
        return { weapon: p.weapon, slot: p.slot, mag: p.mag, mags: p.mags }
      }, nextKey.key)
      feature(view.tick, 'weapon-key', { key: nextKey.key, ...after })
    }
    if (opts.pace > 0) await page.waitForTimeout(opts.pace)
    if (!openedBoard && view.tick >= 600) {
      openedBoard = true
      await page.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab' }))
      })
      await page.waitForTimeout(150)
      const rows = await page.evaluate(() => document.querySelectorAll('[data-test="score-row"]').length)
      write({ type: 'screen', tick: view.tick, name: 'screen-scoreboard', rows })
      await page.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Tab' }))
      })
    }
  }
  if (view.phase !== 'ended') {
    await page.close()
    throw new Error(`match did not end (phase ${view.phase}, tick ${view.tick})`)
  }

  await page.waitForTimeout(250) // one rendered frame so the HUD shows the end screen
  const endText = await page.evaluate(() => ({
    shown: getComputedStyle(document.querySelector('[data-test="screen-end"]')).display !== 'none',
    result: document.querySelector('[data-test="end-result"]')?.textContent ?? '',
    score: document.querySelector('[data-test="end-score"]')?.textContent ?? '',
  }))
  const matchEnd = [...view.events].reverse().find((e) => e.type === 'match_end')
  const result = matchEnd.winner === 'A' ? 'win' : matchEnd.winner === 'B' ? 'loss' : 'draw'
  write({ type: 'screen', tick: view.tick, name: 'screen-end', shown: endText.shown, result: endText.result, score: endText.score })
  const end = { type: 'end', tick: view.tick, result, score: view.score, maxDecisionMs: maxMs }
  write(end)
  await page.close()
  return end
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!(await serverUp())) {
    console.error(`ai-agent: nothing answers at ${URL}. Start the game first with \`npm run dev\` (the agent does not start the server).`)
    process.exit(2)
  }
  const map = loadMap(args.map)
  const nav = buildNav(map)
  if (args.headed && args.pace === null) args.pace = 100
  const browser = await chromium.launch(
    args.headed
      ? { headless: false, args: ['--window-size=1320,820'] }
      : { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  )
  try {
    if (args.matrix) {
      const dir = args.log ?? resolve(here, 'logs')
      const plan = []
      const combos = args.modes.flatMap((mode) => ['recruit', 'regular', 'veteran'].map((difficulty) => ({ mode, difficulty })))
      combos.forEach((c, i) => plan.push({ ...c, seed: i + 1, map: args.map }))
      for (const o of plan) {
        const file = resolve(dir, `matrix-${o.mode}-${o.difficulty}-${o.seed}.jsonl`)
        const end = await playMatch(browser, o, file, nav)
        console.log(`${file}: ${o.mode} ${o.difficulty} seed ${o.seed} -> ${end.result} ${end.score.A}-${end.score.B}`)
      }
    } else {
      const file = resolve(args.log ?? resolve(here, 'logs', `run-${args.mode}-${args.difficulty}-${args.seed}.jsonl`))
      const end = await playMatch(browser, args, file, nav)
      console.log(`${file}: ${args.mode} ${args.difficulty} seed ${args.seed} -> ${end.result} ${end.score.A}-${end.score.B}`)
    }
  } finally {
    await browser.close()
  }
}

main().catch((e) => {
  console.error(`ai-agent: ${e.message}`)
  process.exit(1)
})
