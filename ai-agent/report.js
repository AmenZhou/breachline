// Usage: node ai-agent/report.js --out reports/robot-test.md ai-agent/logs/<files>.jsonl
// Computes the C12 metrics from agent logs: per run result, score, kills per side, TTK per gun, K/D, spawn deaths,
// stuck, out-of-map and console errors, plus one K/D row per difficulty and the pooled spawn-death rate (BL-50, BL-51).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { loadMap, mapIdOfLog } from './lib/maps.js'
import { parseLog, renderMarkdown, runMetrics } from './lib/metrics.js'

const args = process.argv.slice(2)
let out = null
const files = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i]
  else files.push(args[i])
}
if (files.length === 0) {
  console.error('usage: node ai-agent/report.js [--out report.md] <log.jsonl> ...')
  process.exit(2)
}
// One map per log file (BL-97): the `mapId` of its run line; a log without one counts as saltworks.
const skipped = []
const runs = files.flatMap((f) => {
  const lines = parseLog(readFileSync(f, 'utf8'))
  let map
  try {
    map = loadMap(mapIdOfLog(lines))
  } catch (e) {
    skipped.push(`skipped: ${f} (${e.message})`) // an unknown mapId in one log does not stop the whole report, but it is marked and the exit code is 1
    console.error(skipped.at(-1))
    return []
  }
  return [runMetrics(lines, map)]
})
if (skipped.length > 0) process.exitCode = 1
const md = renderMarkdown(runs) + (skipped.length > 0 ? `\n${skipped.map((s) => `- ${s}`).join('\n')}\n` : '')
if (out) {
  mkdirSync(dirname(resolve(out)), { recursive: true })
  writeFileSync(out, md)
}
process.stdout.write(md)
