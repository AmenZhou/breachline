// Start smoke test (BL-112 regression, "Start does nothing, no gun sound, the page reloads"). Assumes the dev server answers at BREACHLINE_URL
// (default http://localhost:5180). It plays nothing: load the page, click the start overlay, click the loadout Start, and check
//   - the phase is `live` within 5 s,
//   - no uncaught page error and no console error (the game logs a refused pointer lock as a warning, which is not collected),
//   - 10 shots fired through __game.act start at least 10 gun-shot voices: entries of kind `shot` with a source in the dev-only
//     window.__audio.voices (casings and bot sounds do not count; the patched AudioBufferSourceNode `start` count is only printed),
//   - 10 s later the page was not reloaded (the navigation entry's type is `navigate`, one document load, a window marker set at load
//     is still there). A warm-up page is loaded and closed first, because the dev server may reload the first visit after a code change.
//   node ai-agent/smoke.js [--headed]        exit 0 = pass, 1 = a check failed (each failure is printed), 2 = no server
import { chromium } from 'playwright'

const URL = process.env.BREACHLINE_URL ?? 'http://localhost:5180'
const headed = process.argv.includes('--headed')
// SMOKE_DRYRUN_RELOAD=1 reloads the page on purpose: the no-reload checks must then FAIL (proof that they can)
const dryRunReload = process.env.SMOKE_DRYRUN_RELOAD === '1'
// SMOKE_DRYRUN_BLOCK_SHOT=1 blocks the rifle recording: the gun-sound check must then FAIL
const dryRunBlockShot = process.env.SMOKE_DRYRUN_BLOCK_SHOT === '1'

const failures = []
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}

try {
  const res = await fetch(URL, { signal: AbortSignal.timeout(3000) })
  if (!res.ok) throw new Error(String(res.status))
} catch {
  console.error(`nothing answers at ${URL} (set BREACHLINE_URL); this script never starts the server`)
  process.exit(2)
}

const browser = await chromium.launch({ headless: !headed })
try {
  // Warm-up: after a code change the dev server re-optimises its dependencies on the first visit and reloads that page once.
  // Load and close one page first so the measured page below starts from a settled server.
  const warm = await browser.newPage()
  await warm.goto(URL)
  await warm.waitForFunction(() => window.__game !== undefined, null, { timeout: 30000 })
  await warm.close()
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  let loads = 0
  page.on('pageerror', (e) => errors.push(`uncaught: ${e.message}`))
  page.on('console', (m) => {
    // a missing Kenney clip is a 404 on a production server; the dev server answers it with its index page, and the loader skips it with one warning
    if (m.type() === 'error' && !m.location().url.includes('/audio/kenney/')) errors.push(`console: ${m.text()}`)
  })
  page.on('load', () => loads++) // one per document load: a reload makes a second
  await page.addInitScript(() => {
    window.__bufferStarts = 0
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.__bufferStarts++
      // BL-112 audibility, per source: scan this recording from the offset the game asked for to the first sample at or above 0.05, and keep the
      // context time at which it is heard. The smoke's own scan, independent of the game's leadIn, so a start offset of 0 (the old 1 s delay) shows.
      const [when = 0, offset = 0] = args
      const b = this.buffer
      if (b) {
        const from = Math.floor(offset * b.sampleRate)
        let first = Infinity
        for (let ch = 0; ch < b.numberOfChannels; ch++) {
          const d = b.getChannelData(ch)
          for (let i = from; i < d.length && i < first; i++) if (Math.abs(d[i]) >= 0.05) first = i
        }
        this.__heardAt = first === Infinity ? null : Math.max(when, this.context.currentTime) + (first - from) / b.sampleRate / this.playbackRate.value
      }
      return start.apply(this, args)
    }
    // BL-112 audibility: whatever connects to a destination also feeds one AnalyserNode per context (it need not reach the output to read data). A 10 ms
    // timer reads its last 32768 samples (0.68 s at 48 kHz); a sample's time is the context clock minus its distance from the end of the window, so a slow
    // main thread (software GL) delays the reading but not the measured time. Between window.__tap.fire (a context time, set by the test) and +1.5 s it
    // keeps the largest absolute sample (burst). When the player's shot is heard is read per source in the start wrapper above, not here: the whole mix
    // also carries bot shots and the synth thump, which made an output-onset reading pass with the 1 s rifle delay back in (checked 2026-12-11).
    window.__tap = { fire: null, burst: 0 }
    const tapped = new WeakMap()
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (dest, ...rest) {
      if (dest instanceof AudioDestinationNode) {
        let taps = tapped.get(this.context)
        if (!taps) {
          const ctx = this.context
          const an = ctx.createAnalyser()
          an.fftSize = 32768
          taps = { an }
          tapped.set(ctx, taps)
          const data = new Float32Array(an.fftSize)
          setInterval(() => {
            const tap = window.__tap
            if (tap.fire === null) return
            an.getFloatTimeDomainData(data)
            const end = ctx.currentTime
            for (let i = 0; i < data.length; i++) {
              const t = end - (data.length - i) / ctx.sampleRate
              if (t < tap.fire || t > tap.fire + 1.5) continue
              if (Math.abs(data[i]) > tap.burst) tap.burst = Math.abs(data[i])
            }
          }, 10)
        }
        connect.call(this, taps.an)
      }
      return connect.call(this, dest, ...rest)
    }
  })
  if (dryRunBlockShot) await page.route('**/audio/shot_rifle.ogg', (route) => route.abort())
  await page.goto(URL)
  await page.waitForFunction(() => window.__game !== undefined, null, { timeout: 30000 })
  await page.evaluate(() => {
    window.__loadMarker = Math.random()
  })
  const marker = await page.evaluate(() => window.__loadMarker)
  await page.click('[data-test="start-overlay"]')
  await page.waitForSelector('[data-test="screen-loadout"]', { state: 'visible', timeout: 5000 })
  await page.click('[data-test="loadout-start"]')
  const live = await page
    .waitForFunction(() => window.__game.state().phase === 'live', null, { timeout: 5000 })
    .then(() => true, () => false)
  check(live, 'the phase is live within 5 s of the loadout Start')
  // a small view from here on: headless Chromium draws in software, and a frame that takes 150 ms delays the sound of a shot by that long (audio.update runs once per frame)
  await page.setViewportSize({ width: 480, height: 270 })

  // 10 shots: hold fire, step the sim by hand, give the page one frame after each step so the audio sees the events
  await page.evaluate(() => window.__game.setRealtime(false))
  await page.waitForTimeout(500) // the buffers decode in the Start click; give them a moment
  // the bots shot while the page still ran in real time: wait until every voice has ended and its reverb has died, so the tap starts from silence
  await page.waitForFunction(() => window.__audio.ctx.currentTime > Math.max(0, ...window.__audio.voices.map((v) => v.end).filter(Number.isFinite)) + 1.2, null, { timeout: 15000 })
  const shotVoices = () => page.evaluate(() => window.__audio.voices.filter((v) => v.kind === 'shot' && v.dist < 0.5 && v.src).length) // the player's own shots (at the eye), each a started source
  const before = await shotVoices()
  await page.evaluate(() => window.__game.act({ buttons: { fire: true } }))
  let shots = 0
  for (let i = 0; i < 40 && shots < 10; i++) {
    if (shots === 0) {
      // the fire input: the context time just before the step; the tap starts counting from here (and starts over until a shot has happened)
      // right after a frame has started, so the one the step has to wait for is a full frame away and no part of a running one is added to the delay
      await page.evaluate(async () => {
        await new Promise((r) => requestAnimationFrame(r))
        window.__tap = { fire: window.__audio.ctx.currentTime, burst: 0 }
        window.__game.step(8)
      })
    } else await page.evaluate(() => window.__game.step(8))
    await page.waitForTimeout(40)
    shots = await page.evaluate(() => window.__game.state().events.filter((e) => e.type === 'shot' && e.actorId === window.__game.state().player.id).length)
  }
  await page.evaluate(() => window.__game.act({ buttons: { fire: false } }))
  // the player's first shot after the fire input: when its own recording is heard (a bot's shot, the thump or a tick cannot stand in for it)
  const firstHeard = await page.evaluate(() => {
    const own = window.__audio.voices.filter((v) => v.kind === 'shot' && v.dist < 0.5 && v.src && v.at >= window.__tap.fire - 0.05).sort((a, b) => a.at - b.at)[0]
    return own ? own.src.__heardAt ?? null : null
  })
  await page.waitForTimeout(200)
  const starts = (await shotVoices()) - before
  const bufferStarts = await page.evaluate(() => window.__bufferStarts)
  check(shots >= 10, `the player fired 10 shots (${shots})`)
  check(starts >= 10, `at least 10 gun-shot voices (the shot recording, started) for the 10 shots (${starts}; ${bufferStarts} buffer sources started in all)`)

  // Audibility (BL-112 "Audible sound"): what reached the output (the analyser tap), not the count of started voices.
  await page.waitForFunction(() => window.__audio.ctx.currentTime > window.__tap.fire + 1.5 + 0.1, null, { timeout: 8000 }).catch(() => {})
  const tap = await page.evaluate(() => window.__tap)
  const latency = firstHeard === null ? null : Math.round((firstHeard - tap.fire) * 1000)
  check(latency !== null && latency <= 200, `the player's first shot is heard (its own recording, a sample at or above 0.05, from the offset it was started at) within 200 ms of the fire input (${latency === null ? 'never' : `${latency} ms`})`)
  check(tap.burst <= 1.0, `the peak over a 1.5 s burst is at most 1.0 (${tap.burst.toFixed(3)})`)
  const t1 = await page.evaluate(() => window.__audio.ctx.currentTime)
  await page.waitForTimeout(250)
  const clock = await page.evaluate(() => ({ state: window.__audio.ctx.state, time: window.__audio.ctx.currentTime }))
  check(clock.state === 'running', `the audio context state is running (${clock.state})`)
  check(clock.time > t1, `the audio context currentTime advances (${t1.toFixed(3)} -> ${clock.time.toFixed(3)})`)
  // every shot and blast recording, decoded in the page, read from the game's own lead-in: a sample >= 0.02 within the first 80 ms
  const files = await page.evaluate(async () => {
    const urls = [...new Set(performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((p) => /\/audio\/(shot|blast)_[a-z]+\.ogg$/.test(p)))]
    const out = []
    for (const url of urls) {
      let buf
      try {
        buf = await window.__audio.ctx.decodeAudioData(await (await fetch(url)).arrayBuffer())
      } catch {
        out.push({ url, lead: 0, heardMs: null }) // a blocked or undecodable file is a failed check, not a crash
        continue
      }
      const lead = window.__leadIn(buf)
      const from = Math.floor(lead * buf.sampleRate)
      const to = Math.min(buf.length, from + Math.ceil(0.08 * buf.sampleRate))
      let at = -1
      for (let ch = 0; ch < buf.numberOfChannels && at < 0; ch++) {
        const d = buf.getChannelData(ch)
        for (let i = from; i < to; i++) if (Math.abs(d[i]) >= 0.02) { at = i; break }
      }
      out.push({ url, lead, heardMs: at < 0 ? null : Math.round(((at - from) / buf.sampleRate) * 1000) })
    }
    return out
  })
  check(files.length >= 6, `the page loaded the shot and blast recordings (${files.length}: ${files.map((f) => f.url.split('/').pop()).join(', ')})`)
  for (const f of files) check(f.heardMs !== null, `${f.url.split('/').pop()}: a sample >= 0.02 within 80 ms of its lead-in (lead-in ${f.lead.toFixed(3)} s, heard at +${f.heardMs} ms)`)

  if (dryRunReload) await page.reload()
  await page.waitForTimeout(10000)
  const nav = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.type)
  const same = await page.evaluate(() => window.__loadMarker)
  check(nav === 'navigate', `the navigation entry is of type navigate, not reload (${nav})`)
  check(same === marker, 'the window marker set at load is still there (no reload)')
  check(loads === 1, `one document load (${loads})`)
  check(errors.length === 0, `no uncaught page error and no console error${errors.length ? `: ${errors.join(' | ')}` : ''}`)
} finally {
  await browser.close()
}
process.exit(failures.length === 0 ? 0 : 1)
