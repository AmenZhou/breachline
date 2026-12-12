import fs from 'node:fs'
const rows = fs.readFileSync('<scratch>/measure.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.t > '2026-12-10T02:37:00')
const by = {}
for (const r of rows) (by[`${r.label}|${r.view}`] ??= []).push(r)
const rng = (a, k) => `${Math.min(...a.map((x) => x[k])).toFixed(1)}-${Math.max(...a.map((x) => x[k])).toFixed(1)}`
for (const [k, a] of Object.entries(by)) {
  const [label, view] = k.split('|')
  console.log(k.padEnd(24), 'n', a.length, 'ms', rng(a, 'ms'), 'calls', a[0].calls, 'tris', a[0].tris)
}
for (const view of ['street', 'b30']) {
  const base = by[`base|${view}`]
  for (const lab of ['cur', 'all']) {
    const a = by[`${lab}|${view}`]
    // ratio per repeat: pair by order
    const ratios = a.map((x, i) => (x.ms / base[Math.min(i, base.length - 1)].ms).toFixed(2))
    console.log(view, lab, 'ratio vs base', ratios.join(', '))
  }
}
