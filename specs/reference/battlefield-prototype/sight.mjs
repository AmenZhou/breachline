// free sight distance at eye height from (x, z) in 16 directions (yaw in the game's convention: forward = (-sin yaw, -cos yaw)); boxes taller than 0.4 m block, glass does not
import fs from 'node:fs'
const [map, X, Z] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])]
const m = JSON.parse(fs.readFileSync(`<scratch>/maps/${map}.json`, 'utf8'))
const blockers = m.boxes.filter((b) => b.material !== 'glass' && b.material !== 'water' && b.max[1] > 1.65 && b.min[1] < 1.65)
for (let k = 0; k < 16; k++) {
  const yaw = (k / 16) * Math.PI * 2 - Math.PI
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw)
  let d = 0
  for (; d < 150; d += 0.25) {
    const x = X + dx * d, z = Z + dz * d
    if (blockers.some((b) => x > b.min[0] && x < b.max[0] && z > b.min[2] && z < b.max[2])) break
  }
  console.log(`yaw ${yaw.toFixed(2)} (${(yaw * 57.3).toFixed(0)} deg): ${d.toFixed(1)} m`)
}
