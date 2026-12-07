// Generator of the Longshore map (BL-92). THE only author of maps/longshore.json and maps/longshore.boxes.json:
// never edit those by hand. Run `node scripts/build-longshore.mjs` to write both; `build()` returns them as strings.
// Axes (C3): +x east, +y up, -z north. Team A spawns in the south (+z), team B in the north. Original layout.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const FLOOR = 3.4 // WORLD.floorHeight (tuning.ts)
const SLAB = 0.2 // WORLD.slab
const T = 0.3 // outer wall thickness
const RISER = 0.34
const TREAD = 0.4
const FLIGHT_W = 1.8
const LANDING = 1.2 // flat run between two flights of one stack, so a 0.34 m step is never two in a row
const DOOR_W = 2.0
const DOOR_H = 2.4
const WIN_W = 3.0
const SILL = 1.0
const WIN_TOP = 2.4
const STEP = 0.35 // MOVE.stepUp
const HALF = 0.3 // BODY.width / 2
const EYE = 1.65
const EPS = 1e-6
const BOUNDS = { min: [0, 0, 0], max: [120, 14, 90] }

const r = (v) => Math.round(v * 100) / 100
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2])

export function build() {
  const boxes = []
  const add = (x0, y0, z0, x1, y1, z1, material = 'concrete') => {
    boxes.push({ min: [r(x0), r(y0), r(z0)], max: [r(x1), r(y1), r(z1)], material })
    return boxes.length - 1
  }

  // ---- buildings -------------------------------------------------------------------------------------------------
  const buildings = []
  const levels = [] // walkable interior levels {xa, xb, za, zb, y} for the waypoint lattice
  const fixedWps = [] // explicit waypoints (landings, stair treads, doors): {pos, kind}
  const fixedEdges = [] // explicit edges between fixedWps indexes [a, b, 'stair' | 'flat']
  const coverObjs = [] // {min:[x,z], max:[x,z], y}

  /** One wall run: solid spans between openings; a door gets a header, a window a sill box, a glass pane and a lintel. */
  function wall(alongX, c0, c1, lo, hi, yb, yt, ops) {
    const box = (a, b, y0, y1, mat = 'concrete') => (alongX ? add(a, y0, c0, b, y1, c1, mat) : add(c0, y0, a, c1, y1, b, mat))
    let cur = lo
    for (const op of [...ops].sort((p, q) => p.a - q.a)) {
      if (op.a > cur) box(cur, op.a, yb, yt)
      if (op.kind === 'door') box(op.a, op.b, yb + DOOR_H, yt)
      else {
        box(op.a, op.b, yb, yb + SILL)
        box(op.a, op.b, yb + SILL, yb + WIN_TOP, 'glass')
        box(op.a, op.b, yb + WIN_TOP, yt)
      }
      cur = op.b
    }
    if (hi > cur) box(cur, hi, yb, yt)
  }

  function building(id, x0, z0, W, D, floors) {
    const x1 = x0 + W
    const z1 = z0 + D
    const xi0 = x0 + T
    const xi1 = x1 - T
    const zi0 = z0 + T
    const zi1 = z1 - T
    const zc = (z0 + z1) / 2
    const cx = (x0 + x1) / 2
    const doorN = x1 - T - 5
    const doorS = x0 + T + 3
    const roofY = floors * FLOOR
    const doorways = [
      { x0: doorN, z0, x1: doorN + DOOR_W, z1: z0 + T },
      { x0: doorS, z0: z1 - T, x1: doorS + DOOR_W, z1 },
    ]
    const win = [{ a: zc - WIN_W / 2, b: zc + WIN_W / 2, kind: 'win' }]
    for (let f = 1; f <= floors; f++) {
      const yb = (f - 1) * FLOOR
      const yt = yb + FLOOR
      wall(true, z0, z0 + T, x0, x1, yb, yt, f === 1 ? [{ a: doorN, b: doorN + DOOR_W, kind: 'door' }] : [])
      wall(true, z1 - T, z1, x0, x1, yb, yt, f === 1 ? [{ a: doorS, b: doorS + DOOR_W, kind: 'door' }] : [])
      wall(false, x0, x0 + T, zi0, zi1, yb, yt, win)
      wall(false, x1 - T, x1, zi0, zi1, yb, yt, win)
      levels.push({ xa: xi0 + 1.2, xb: xi1 - 1.0, za: zi0 + 1.4, zb: zi1 - 1.0, y: yb })
      // two low walls for cover on every floor, well away from the window walls
      const lw = (ax, az, bx, bz) => {
        add(ax, yb, az, bx, yb + 1.1, bz, 'wood')
        coverObjs.push({ min: [ax, az], max: [bx, bz], y: yb })
      }
      lw(cx - 5.5, zc + 0.7, cx - 2.5, zc + 1.3)
      lw(cx + 2.7, zc - 3.0, cx + 3.3, zc)
      // doorway waypoints: one outside, one inside, on the ground floor only
      if (f === 1) {
        for (const [dx, inZ, outZ] of [
          [doorN, z0 + T + 1.0, z0 - 1.0],
          [doorS, z1 - T - 1.0, z1 + 1.0],
        ]) {
          const a = fixedWps.push({ pos: [dx + DOOR_W / 2, 0, inZ], kind: 'door' }) - 1
          const b = fixedWps.push({ pos: [dx + DOOR_W / 2, 0, outZ], kind: 'door' }) - 1
          fixedEdges.push([a, b, 'flat'])
        }
      }
    }
    // roof slab
    add(x0, roofY - SLAB, z0, x1, roofY, z1)

    // two stacks of straight flights, one along the north inner wall (runs east) and one along the south (runs west)
    const stacks = [
      { d: 1, A: xi0 + 1.2, za: zi0, zb: zi0 + FLIGHT_W },
      { d: -1, A: xi1 - 1.2, za: zi1 - FLIGHT_W, zb: zi1 },
    ]
    const flightRun = (st, f) => {
      const s = st.A + st.d * (3.6 + LANDING) * (f - 1)
      const e = s + st.d * 9 * TREAD
      return { s, e, xmin: Math.min(s, e), xmax: Math.max(s, e), yb: (f - 1) * FLOOR }
    }
    const flights = []
    for (const st of stacks) {
      const zmid = (st.za + st.zb) / 2
      const chain = [fixedWps.push({ pos: [st.A - st.d * LANDING / 2, 0, zmid], kind: 'landing' }) - 1]
      for (let f = 1; f < floors; f++) {
        const { s, e, xmin, xmax, yb } = flightRun(st, f)
        for (let i = 1; i <= 9; i++) {
          const a = s + st.d * TREAD * (i - 1)
          const b = s + st.d * TREAD * i
          add(Math.min(a, b), yb, st.za, Math.max(a, b), yb + RISER * i, st.zb, 'metal')
        }
        for (const i of [2, 5, 8]) chain.push(fixedWps.push({ pos: [s + st.d * TREAD * (i - 0.5), yb + RISER * i, zmid], kind: 'tread' }) - 1)
        chain.push(fixedWps.push({ pos: [e + st.d * LANDING / 2, f * FLOOR, zmid], kind: 'landing' }) - 1)
        flights.push({ x0: xmin, z0: st.za, x1: xmax, z1: st.zb, yBottom: yb, yTop: f * FLOOR })
      }
      for (let k = 0; k + 1 < chain.length; k++) fixedEdges.push([chain[k], chain[k + 1], 'stair'])
    }
    // floor slabs with an opening over each flight that arrives on them
    for (let k = 2; k <= floors; k++) {
      const yk = (k - 1) * FLOOR
      const n = flightRun(stacks[0], k - 1)
      const s = flightRun(stacks[1], k - 1)
      const nz = zi0 + FLIGHT_W
      const sz = zi1 - FLIGHT_W
      add(x0, yk - SLAB, z0, n.xmin, yk, nz)
      add(n.xmax, yk - SLAB, z0, x1, yk, nz)
      add(x0, yk - SLAB, sz, s.xmin, yk, z1)
      add(s.xmax, yk - SLAB, sz, x1, yk, z1)
      add(x0, yk - SLAB, nz, x1, yk, sz)
    }
    flights.sort((p, q) => p.yBottom - q.yBottom)
    buildings.push({
      id, x0, z0, x1, z1, floors, roofY, doorways, flights,
      windows: Array.from({ length: floors }, () => 2),
    })
  }

  // 3-floor buildings are 20 x 14 m, 2-floor ones 18 x 14 m; all at least 8 m apart (wall to wall)
  building(0, 16, 16, 18, 14, 2)
  building(1, 16, 60, 20, 14, 3)
  building(2, 50, 16, 20, 14, 3)
  building(3, 51, 60, 18, 14, 2)
  building(4, 88, 16, 20, 14, 3)
  building(5, 90, 60, 18, 14, 2)

  // ---- open ground -----------------------------------------------------------------------------------------------
  add(0, 0, 0, 1, 5, 90) // perimeter walls
  add(119, 0, 0, 120, 5, 90)
  add(1, 0, 0, 119, 5, 1)
  add(1, 0, 89, 119, 5, 90)
  add(1, 0, 8, 6, 0.3, 82, 'water') // dock water; the dock lane (x 7 to 14) beside it is the long sight line
  const obj = (x0, z0, x1, z1, h, material) => {
    add(x0, 0, z0, x1, h, z1, material)
    coverObjs.push({ min: [x0, z0], max: [x1, z1], y: 0 })
  }
  // containers 6 x 2.4 x 2.6 m: [x, z, 'x' (long along x) | 'z']
  const containers = [
    [18, 36, 'x'], [28, 52, 'x'], [31, 34, 'z'], [18, 54, 'x'], [38, 44, 'z'], [42, 32, 'x'], [42, 56, 'x'],
    [50, 36, 'x'], [64, 52, 'x'], [66, 34, 'z'], [51, 50, 'z'], [62, 31, 'x'],
    [76, 40, 'z'], [80, 30, 'x'], [82, 54, 'x'], [100, 36, 'x'], [100, 52, 'x'], [88, 36, 'z'],
    [111, 20, 'z'], [115, 24, 'z'], [111, 36, 'x'], [113, 42, 'z'], [111, 52, 'x'], [111, 62, 'z'], [115, 66, 'z'],
    [30, 80, 'x'], [60, 80, 'x'], [90, 80, 'x'], [30, 8, 'x'], [60, 8, 'x'], [90, 8, 'x'],
  ]
  for (const [x, z, axis] of containers) obj(x, z, axis === 'x' ? x + 6 : x + 2.4, axis === 'x' ? z + 2.4 : z + 6, 2.6, 'container')
  // crates 1.2 m and low concrete barriers 1.1 m
  for (const [x, z] of [[10, 22], [10, 68], [36, 24], [38, 66], [46, 40], [74, 24], [74, 68], [84, 44], [104, 44], [106, 80], [46, 80], [76, 80], [46, 8], [76, 8]]) obj(x, z, x + 1.2, z + 1.2, 1.2, 'wood')
  for (const [x, z, axis] of [[24, 24, 'x'], [24, 68, 'x'], [56, 42, 'z'], [56, 66, 'z'], [64, 24, 'z'], [96, 24, 'x'], [96, 68, 'x'], [8, 40, 'z'], [8, 52, 'z'], [112, 76, 'x'], [112, 12, 'x']]) {
    obj(x, z, axis === 'x' ? x + 4 : x + 0.4, axis === 'x' ? z + 0.4 : z + 4, 1.1, 'concrete')
  }
  for (const z of [20, 44, 68]) add(8, 0, z, 8.5, 1.0, z + 0.5, 'wood') // dock bollards

  const spawnX = [10, 24, 38, 52, 66, 80, 94, 108]

  // ---- spatial index and checks ----------------------------------------------------------------------------------
  const CELL = 5
  const grid = new Map()
  boxes.forEach((b, i) => {
    for (let gx = Math.floor(b.min[0] / CELL); gx <= Math.floor(b.max[0] / CELL); gx++)
      for (let gz = Math.floor(b.min[2] / CELL); gz <= Math.floor(b.max[2] / CELL); gz++) {
        const key = gx * 1000 + gz
        if (!grid.has(key)) grid.set(key, [])
        grid.get(key).push(i)
      }
  })
  const near = (x0, z0, x1, z1) => {
    const out = new Set()
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
      for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) for (const i of grid.get(gx * 1000 + gz) ?? []) out.add(i)
    return [...out].map((i) => boxes[i])
  }
  /** True when a body of half-width h standing at (x, y, z) overlaps no box above the step-up height. */
  const bodyFree = (x, y, z, h) =>
    !near(x - h, z - h, x + h, z + h).some(
      (b) => b.min[0] < x + h - EPS && b.max[0] > x - h + EPS && b.min[2] < z + h - EPS && b.max[2] > z - h + EPS && b.min[1] < y + 1.8 - EPS && b.max[1] > y + STEP + 0.01 + EPS,
    )
  /** The C8 support rule: highest box top under the footprint at or below y + 0.35 (the ground counts). */
  const support = (x, y, z) => {
    let top = BOUNDS.min[1]
    for (const b of near(x - HALF, z - HALF, x + HALF, z + HALF)) {
      if (b.min[0] < x + HALF - EPS && b.max[0] > x - HALF + EPS && b.min[2] < z + HALF - EPS && b.max[2] > z - HALF + EPS && b.max[1] <= y + STEP + EPS) top = Math.max(top, b.max[1])
    }
    return top
  }
  const standable = (x, y, z, margin) => bodyFree(x, y, z, margin) && Math.abs(support(x, y, z) - y) <= 0.05
  const rayClear = (a, b) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const lo = [Math.min(a[0], b[0]), Math.min(a[2], b[2])]
    const hi = [Math.max(a[0], b[0]), Math.max(a[2], b[2])]
    for (const bx of near(lo[0], lo[1], hi[0], hi[1])) {
      let t0 = 0
      let t1 = 1
      let ok = true
      for (let i = 0; i < 3 && ok; i++) {
        if (d[i] === 0) ok = a[i] >= bx.min[i] && a[i] <= bx.max[i]
        else {
          let u = (bx.min[i] - a[i]) / d[i]
          let v = (bx.max[i] - a[i]) / d[i]
          if (u > v) [u, v] = [v, u]
          t0 = Math.max(t0, u)
          t1 = Math.min(t1, v)
          ok = t0 <= t1
        }
      }
      if (ok) return false
    }
    return true
  }
  const walkFlat = (a, b) => {
    const n = Math.ceil(dist2(a, b) / 0.25)
    for (let k = 0; k <= n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n
      const z = a[2] + ((b[2] - a[2]) * k) / n
      if (!standable(x, a[1], z, 0.34)) return false
    }
    return true
  }

  // ---- waypoints -------------------------------------------------------------------------------------------------
  const wps = [] // {pos, stair}
  const inBuilding = (x, z) => buildings.some((b) => x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5)
  const fixedId = fixedWps.map((w) => wps.push({ pos: w.pos.map(r) }) - 1)
  for (let i = 0; i < 22; i++)
    for (let j = 0; j < 17; j++) {
      const x = r(3 + (i * 114) / 21)
      const z = r(3 + (j * 84) / 16)
      if (!inBuilding(x, z) && standable(x, 0, z, 0.45)) wps.push({ pos: [x, 0, z] })
    }
  for (const lv of levels)
    for (let x = lv.xa; x <= lv.xb + EPS; x += 4)
      for (let z = lv.za; z <= lv.zb + EPS; z += 4) if (standable(x, lv.y, z, 0.45)) wps.push({ pos: [r(x), lv.y, r(z)] })

  const edgeSet = new Set()
  const edges = []
  const link = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`
    if (edgeSet.has(key)) return
    edgeSet.add(key)
    edges.push([Math.min(a, b), Math.max(a, b)])
  }
  for (const [a, b] of fixedEdges) link(fixedId[a], fixedId[b])
  for (let i = 0; i < wps.length; i++)
    for (let j = i + 1; j < wps.length; j++) {
      const a = wps[i].pos
      const b = wps[j].pos
      if (Math.abs(a[1] - b[1]) > 0.01 || dist2(a, b) > 7.9) continue
      if (walkFlat(a, b)) link(i, j)
    }

  // keep the largest connected part: lattice points that a container or wall cut off are dropped
  const adj = wps.map(() => [])
  for (const [a, b] of edges) (adj[a].push(b), adj[b].push(a))
  const comp = wps.map(() => -1)
  let best = 0
  let bestSize = 0
  for (let s = 0; s < wps.length; s++) {
    if (comp[s] >= 0) continue
    const stack = [s]
    comp[s] = s
    let size = 0
    while (stack.length) {
      const n = stack.pop()
      size++
      for (const m of adj[n]) if (comp[m] < 0) (comp[m] = s, stack.push(m))
    }
    if (size > bestSize) (best = s, bestSize = size)
  }
  const remap = new Map()
  const keep = []
  wps.forEach((w, i) => {
    if (comp[i] === best) (remap.set(i, keep.length), keep.push(w))
  })
  for (const i of fixedId) if (!remap.has(i)) throw new Error(`a landing, tread or door waypoint at ${wps[i].pos} is cut off`)
  const waypoints = keep.map((w, id) => ({ id, pos: w.pos }))
  const edgeList = edges.filter(([a, b]) => remap.has(a) && remap.has(b)).map(([a, b]) => [remap.get(a), remap.get(b)]).sort((p, q) => p[0] - q[0] || p[1] - q[1])

  // ---- cover points ----------------------------------------------------------------------------------------------
  const glass = boxes.filter((b) => b.material === 'glass')
  const nearGlass = (x, y, z) =>
    glass.some((g) => g.min[1] < y + 2.4 && g.max[1] > y && Math.hypot(Math.max(g.min[0] - x, 0, x - g.max[0]), Math.max(g.min[2] - z, 0, z - g.max[2])) < 1.5)
  // the line ends 5 cm above the waypoint: a waypoint on a slab would otherwise be "hit" by the slab it stands on (ray ends on its top face)
  const seesWaypoint = (p) => waypoints.some((w) => rayClear([p[0], p[1] + EYE, p[2]], [w.pos[0], w.pos[1] + 0.05, w.pos[2]]))
  const coverPoints = []
  for (const o of coverObjs) {
    const mx = (o.min[0] + o.max[0]) / 2
    const mz = (o.min[1] + o.max[1]) / 2
    const wide = o.max[0] - o.min[0] >= o.max[1] - o.min[1]
    const sides = wide ? [[mx, o.min[1] - 1], [mx, o.max[1] + 1]] : [[o.min[0] - 1, mz], [o.max[0] + 1, mz]]
    for (const [x0, z0] of sides) {
      const p = [r(x0), o.y, r(z0)]
      if (!standable(p[0], p[1], p[2], 0.35) || nearGlass(p[0], p[1], p[2]) || !seesWaypoint(p)) continue
      if (coverPoints.some((c) => Math.abs(c[1] - p[1]) < 1 && Math.hypot(c[0] - p[0], c[2] - p[2]) < 4.5)) continue // at most one point per 4.5 m on a level
      coverPoints.push(p)
    }
  }

  // ---- spawns, capture points ------------------------------------------------------------------------------------
  const spawns = [
    ...spawnX.map((x) => ({ team: 'A', pos: [x, 0, 84], yaw: 0 })),
    ...spawnX.map((x) => ({ team: 'B', pos: [x, 0, 6], yaw: Math.PI })),
  ]
  const capturePoints = [25, 60, 95].map((x, i) => ({ id: 'ABC'[i], pos: [x, 0, 45], radius: 4 }))
  for (const p of [...spawns.map((s) => s.pos), ...capturePoints.map((c) => c.pos)]) {
    if (!standable(p[0], p[1], p[2], 0.35)) throw new Error(`no support at ${p}`)
    if (!seesWaypoint(p)) throw new Error(`no waypoint in sight of ${p}`)
  }

  const j = (v) => JSON.stringify(v)
  const block = (arr, pad = '    ') => `[\n${arr.map((v) => pad + j(v)).join(',\n')}\n  ]`
  const mats = ['concrete', 'metal', 'wood', 'water', 'container', 'glass']
  const jsonText =
    `{\n  "id": "longshore",\n  "bounds": ${j(BOUNDS)},\n  "materials": ${j(mats)},\n` +
    `  "boxes": ${block(boxes)},\n  "spawns": ${block(spawns)},\n  "waypoints": ${block(waypoints)},\n` +
    `  "edges": [\n${Array.from({ length: Math.ceil(edgeList.length / 10) }, (_, k) => '    ' + edgeList.slice(k * 10, k * 10 + 10).map(j).join(',')).join(',\n')}\n  ],\n` +
    `  "coverPoints": ${block(coverPoints.map((pos) => ({ pos })))},\n  "capturePoints": ${block(capturePoints)},\n  "buildings": ${block(buildings)}\n}\n`
  const snapshot = `[\n${boxes.map((b, id) => `  ${j({ id, min: b.min, max: b.max, material: b.material })}`).join(',\n')}\n]`
  return { json: jsonText, snapshot }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { json, snapshot } = build()
  writeFileSync(new URL('../maps/longshore.json', import.meta.url), json)
  writeFileSync(new URL('../maps/longshore.boxes.json', import.meta.url), snapshot)
  const m = JSON.parse(json)
  console.log(`longshore: ${m.boxes.length} boxes, ${m.waypoints.length} waypoints, ${m.edges.length} edges, ${m.coverPoints.length} cover points`)
}
