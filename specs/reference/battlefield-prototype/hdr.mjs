import { writeFileSync } from 'node:fs'
import { open, SHOTS } from './lib.mjs'
const { browser, page } = await open(800, 400, 'hdr.html')
const r = await page.evaluate('window.result')
console.log(JSON.stringify(r, null, 1))
writeFileSync(`${SHOTS}/hdr-decoded.png`, Buffer.from(await page.evaluate('window.pic'), 'base64'))
await browser.close()
