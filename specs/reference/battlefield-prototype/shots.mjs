// usage: node shots.mjs [name ...]   (all when none). pair-* = a9625d5 (left) | prototype (right), same camera; new-* = prototype alone.
import { writeFileSync } from 'node:fs'
import { open, SHOTS } from './lib.mjs'

const T2 = [{ variant: 'today' }, { variant: 'new' }]
const W = 960, H = 540
const bot = (team, pos, yaw) => ({ team, pos, yaw })
const E = 1.65
const VIEWS = {
  // Longshore: the avenue (z 33-57), eye 1.65 m, looking east along it; one soldier per team on the street
  'longshore-street': { map: 'longshore', cam: { pos: [12, E, 45], yaw: -Math.PI / 2, pitch: 0.02 }, bots: [bot('A', [26, 0, 43.5], Math.PI / 2), bot('B', [38, 0, 47], -Math.PI / 2)] },
  // Longshore toward the map edge: the west wall (30 m), the quay water band in front of it, the harbour above and behind
  'longshore-edge': { map: 'longshore', cam: { pos: [31, E, 41], yaw: Math.PI / 2 + 0.12, pitch: 0.06 }, bots: [bot('A', [18, 0, 43], Math.PI / 2)] },
  'longshore-edge-east': { map: 'longshore', cam: { pos: [100, E, 41], yaw: -Math.PI / 2 + 0.1, pitch: 0.06 }, bots: [] },
  // a wall about 2 m away: the south face of building 0 (brick), by its door, base in the picture
  'longshore-closewall': { map: 'longshore', cam: { pos: [23.2, 1.5, 32.2], yaw: 0.3, pitch: -0.12 }, bots: [] },
  // 30 m from a building (building 2, 29 m)
  'longshore-building30': { map: 'longshore', cam: { pos: [60, E, 59.4], yaw: 0, pitch: 0.17 }, bots: [bot('B', [57, 0, 50], Math.PI)] },
  'saltworks-street': { map: 'saltworks', cam: { pos: [8, E, 30], yaw: -Math.PI / 2, pitch: 0.02 }, bots: [bot('A', [22, 0, 31], Math.PI / 2), bot('B', [34, 0, 28.5], -Math.PI / 2)] },
  'saltworks-edge': { map: 'saltworks', cam: { pos: [56, E, 20], yaw: 0.15, pitch: 0.05 }, bots: [] },
  // upper floor: third floor of building 2, through the west window (eye 8.45 m), looking out over the perimeter
  'longshore-upper': { map: 'longshore', cam: { pos: [50.7, 8.45, 23], yaw: Math.PI / 2, pitch: -0.03 }, bots: [] },
  // the wide frame, 3840 x 992, Longshore
  'longshore-wide': { map: 'longshore', w: 3840, h: 992, cam: { pos: [14, E, 45], yaw: -Math.PI / 2 + 0.12, pitch: 0.03 }, bots: [bot('A', [30, 0, 42], Math.PI / 2), bot('B', [45, 0, 49], -Math.PI / 2)] },
}
const only = process.argv.slice(2)
const { browser, page } = await open(1400, 800)
for (const [name, v] of Object.entries(VIEWS)) {
  if (only.length && !only.includes(name)) continue
  const w = v.w ?? W, h = v.h ?? H
  const info = await page.evaluate((c) => window.run(c), { map: v.map, w, h, cam: v.cam, bots: v.bots, panels: T2 })
  const b64 = (x, wd) => page.evaluate(([x, wd, h]) => window.png(x, 0, wd, h, 1), [x, wd, h])
  writeFileSync(`${SHOTS}/pair-${name}.png`, Buffer.from(await b64(0, w * 2), 'base64'))
  writeFileSync(`${SHOTS}/new-${name}.png`, Buffer.from(await b64(w, w), 'base64'))
  console.log(name, JSON.stringify(info.map((i) => ({ calls: i.calls, tris: i.triangles }))))
}
await browser.close()
