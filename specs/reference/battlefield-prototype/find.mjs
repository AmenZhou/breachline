// find eye positions at distance d (+-1.5) from a target with a clear line of sight at eye height: node find.mjs map tx tz d
import fs from 'node:fs'
const [map, TX, TZ, D] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5])]
const m = JSON.parse(fs.readFileSync(`<scratch>/maps/${map}.json`, 'utf8'))
const blockers = m.boxes.filter((b) => b.material !== 'glass' && b.material !== 'water' && b.max[1] > 1.2 && b.min[1] < 1.65)
const inBox = (x, z, pad = 0) => blockers.some((b) => x > b.min[0] - pad && x < b.max[0] + pad && z > b.min[2] - pad && z < b.max[2] + pad)
const out = []
for (let x = 2; x < m.bounds.max[0] - 2; x += 1) for (let z = 2; z < m.bounds.max[2] - 2; z += 1) {
  const d = Math.hypot(x - TX, z - TZ)
  if (Math.abs(d - D) > 1.5 || inBox(x, z, 0.8)) continue
  let ok = true
  for (let t = 0; t < d; t += 0.25) { const px = x + ((TX - x) * t) / d, pz = z + ((TZ - z) * t) / d; if (inBox(px, pz)) { ok = false; break } }
  if (ok) out.push([x, z, d])
}
console.log(out.map(([x, z, d]) => `(${x},${z}) d=${d.toFixed(1)} yaw=${Math.atan2(-(TX - x), -(TZ - z)).toFixed(2)}`).join('\n'))
