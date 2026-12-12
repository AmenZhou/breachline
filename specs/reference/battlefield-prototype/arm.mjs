import { open } from './lib.mjs'
const { browser, page } = await open(400, 300)
console.log(JSON.stringify(await page.evaluate('window.armStats()'), null, 1))
await browser.close()
