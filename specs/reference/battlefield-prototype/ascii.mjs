// ASCII plan of a map: one char per 2 m (x across, z down). c concrete, k container, m metal, w wood, g glass, ~ water, B building footprint
import fs from 'node:fs'
const id = process.argv[2]
const m = JSON.parse(fs.readFileSync(`<scratch>/maps/${id}.json`, 'utf8'))
const { min, max } = m.bounds
const cell = 2
const W = Math.ceil((max[0] - min[0]) / cell), H = Math.ceil((max[2] - min[2]) / cell)
const g = Array.from({ length: H }, () => Array(W).fill('.'))
for (const b of m.buildings ?? []) for (let z = Math.floor(b.z0 / cell); z < Math.ceil(b.z1 / cell); z++) for (let x = Math.floor(b.x0 / cell); x < Math.ceil(b.x1 / cell); x++) if (g[z]?.[x] === '.') g[z][x] = String(b.id).slice(-1)
const ch = { concrete: 'c', container: 'k', metal: 'm', wood: 'w', glass: 'g', water: '~' }
for (const b of m.boxes) {
  if (b.min[1] > 1.0) continue
  for (let z = Math.floor(b.min[2] / cell); z < Math.ceil(b.max[2] / cell); z++) for (let x = Math.floor(b.min[0] / cell); x < Math.ceil(b.max[0] / cell); x++) if (g[z]?.[x] !== undefined) g[z][x] = ch[b.material] ?? '?'
}
for (const p of m.capturePoints) { const x = Math.floor(p.pos[0] / cell), z = Math.floor(p.pos[2] / cell); if (g[z]?.[x] !== undefined) g[z][x] = p.id }
console.log(g.map((r) => r.join('')).join('\n'))
console.log(JSON.stringify(m.buildings?.map((b) => ({ id: b.id, x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, roofY: b.roofY, floors: b.floors })) ?? null))
console.log('spawns', JSON.stringify(m.spawns.slice(0, 4)), 'cap', JSON.stringify(m.capturePoints))
