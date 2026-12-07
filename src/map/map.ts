// Map schema (C8): types and validation. The loader for the bundled map is in saltworks.ts.

export type Vec3 = [number, number, number]

export interface Box {
  min: Vec3
  max: Vec3
}
export interface MapBox extends Box {
  material: string
}
/** Optional building data (C8, BL-92); written by scripts/build-longshore.mjs, read by the bots (upstairs role, face-out), the radar and the map tests. */
export interface Building {
  id: number
  x0: number
  z0: number
  x1: number
  z1: number
  floors: number
  roofY: number
  doorways: { x0: number; z0: number; x1: number; z1: number }[]
  flights: { x0: number; z0: number; x1: number; z1: number; yBottom: number; yTop: number }[]
  windows: number[]
}
export interface MapData {
  id: string
  bounds: Box
  materials: string[]
  boxes: MapBox[]
  spawns: { team: 'A' | 'B'; pos: Vec3; yaw: number }[]
  waypoints: { id: number; pos: Vec3 }[]
  edges: [number, number][]
  coverPoints: { pos: Vec3 }[]
  capturePoints: { id: 'A' | 'B' | 'C'; pos: Vec3; radius: number }[]
  buildings?: Building[]
}

const isVec3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))

function fail(msg: string): never {
  throw new Error(`invalid map: ${msg}`)
}

function checkBox(box: unknown, label: string): Box {
  const b = box as Box
  if (!b || !isVec3(b.min) || !isVec3(b.max)) fail(`${label} needs numeric min and max`)
  for (let i = 0; i < 3; i++) if (b.min[i]! > b.max[i]!) fail(`${label} has min > max on axis ${i}`)
  return b
}

/** Checks raw JSON against C8 and returns it typed; throws a clear error otherwise. */
export function validateMap(raw: unknown): MapData {
  const m = raw as MapData
  if (!m || typeof m !== 'object') fail('not an object')
  for (const key of ['id', 'bounds', 'materials', 'boxes', 'spawns', 'waypoints', 'edges', 'coverPoints', 'capturePoints']) {
    if (!(key in m)) fail(`missing key "${key}"`)
  }
  const bounds = checkBox(m.bounds, 'bounds')
  m.boxes.forEach((b, i) => {
    checkBox(b, `box ${i}`)
    if (!m.materials.includes(b.material)) fail(`box ${i} has unknown material "${b.material}"`)
    for (let a = 0; a < 3; a++) {
      if (b.min[a]! < bounds.min[a]! || b.max[a]! > bounds.max[a]!) fail(`box ${i} lies outside the bounds`)
    }
  })
  const ids = new Set(m.waypoints.map((w) => w.id))
  m.waypoints.forEach((w, i) => {
    if (!isVec3(w.pos)) fail(`waypoint ${i} needs a numeric pos`)
  })
  for (const [a, b] of m.edges) {
    if (!ids.has(a) || !ids.has(b)) fail(`edge [${a}, ${b}] refers to a missing waypoint`)
  }
  for (const s of m.spawns) if (!isVec3(s.pos) || (s.team !== 'A' && s.team !== 'B')) fail('bad spawn')
  for (const c of m.coverPoints) if (!isVec3(c.pos)) fail('bad cover point')
  for (const c of m.capturePoints) if (!isVec3(c.pos)) fail('bad capture point')
  m.buildings?.forEach((b, i) => {
    for (const key of ['x0', 'z0', 'x1', 'z1', 'floors', 'roofY'] as const) {
      if (typeof b?.[key] !== 'number' || !Number.isFinite(b[key])) fail(`building ${i} needs a numeric ${key}`)
    }
    if (!Array.isArray(b.flights)) fail(`building ${i} needs a flights array`)
  })
  return m
}
