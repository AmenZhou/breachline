// smoke test: one before/after pair, Longshore street view; prints stats and writes shots/smoke.png
import { writeFileSync } from 'node:fs'
import { open, SHOTS } from './lib.mjs'
const { browser, page } = await open(1400, 800)
console.log('ctx', JSON.stringify(await page.evaluate('window.ctxInfo()')))
const cfg = { map: process.argv[2] ?? 'longshore', w: 640, h: 360, cam: { pos: [27, 1.65, 46], yaw: Math.atan2(2, 16), pitch: Math.atan2(0.25, Math.hypot(2, 16)), hfov: 90 }, panels: [{ variant: 'today' }, { variant: 'new' }] }
const info = await page.evaluate((c) => window.run(c), cfg)
console.log(JSON.stringify(info, null, 1))
writeFileSync(`${SHOTS}/smoke.png`, Buffer.from(await page.evaluate(() => window.png()), 'base64'))
await browser.close()
