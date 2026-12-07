// Map geometry for the heuristic agent: line of sight against the map boxes and waypoint paths (C8).
// The agent reads the chosen map from disk (lib/maps.js); state() does not carry the map.

/** True when the segment a to b meets no box (slab test). */
export function segmentClear(boxes, a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  for (const box of boxes) {
    let t0 = 0
    let t1 = 1
    let hit = true
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (a[i] < box.min[i] || a[i] > box.max[i]) {
          hit = false
          break
        }
        continue
      }
      let ta = (box.min[i] - a[i]) / d[i]
      let tb = (box.max[i] - a[i]) / d[i]
      if (ta > tb) [ta, tb] = [tb, ta]
      t0 = Math.max(t0, ta)
      t1 = Math.min(t1, tb)
      if (t0 > t1) {
        hit = false
        break
      }
    }
    if (hit) return false
  }
  return true
}

/** Waypoint graph from a map: positions by id and undirected adjacency. */
export function buildNav(map) {
  const pos = new Map(map.waypoints.map((w) => [w.id, w.pos]))
  const adj = new Map(map.waypoints.map((w) => [w.id, []]))
  for (const [a, b] of map.edges) {
    adj.get(a).push(b)
    adj.get(b).push(a)
  }
  return { pos, adj, boxes: map.boxes }
}

const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2])
const chest = (p) => [p[0], p[1] + 0.9, p[2]]

const SAME_LEVEL = 1.0 // metres of height (BL-94): a waypoint closer than this in y is on the same level

/** True when two points are on the same level (BL-94). */
export const sameLevel = (a, b) => Math.abs(a[1] - b[1]) < SAME_LEVEL

/**
 * The nearest waypoint on the same level (flat distance) with a clear line from a position; the nearest on that level when
 * none is clear. When no waypoint is on the level, the nearest by 3D distance (BL-94, BL-97).
 */
export function nearestWaypoint(nav, p) {
  const onLevel = [...nav.pos].filter(([, wp]) => sameLevel(p, wp))
  const pool = onLevel.length > 0 ? onLevel : [...nav.pos]
  const dist = onLevel.length > 0 ? flat : (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  let best = null
  let bestD = Infinity
  let any = null
  let anyD = Infinity
  for (const [id, wp] of pool) {
    const d = dist(p, wp)
    if (d < anyD) [any, anyD] = [id, d]
    if (d < bestD && segmentClear(nav.boxes, chest(p), chest(wp))) [best, bestD] = [id, d]
  }
  return best ?? any
}

/** Breadth-first path of waypoint ids from one to another (fewest hops, edge length ignored), or [] when unreachable. */
export function bfsPath(nav, from, to) {
  const prev = new Map([[from, null]])
  const queue = [from]
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]
    if (at === to) break
    for (const next of nav.adj.get(at) ?? []) {
      if (prev.has(next)) continue
      prev.set(next, at)
      queue.push(next)
    }
  }
  if (!prev.has(to)) return []
  const path = []
  for (let at = to; at !== null; at = prev.get(at)) path.push(at)
  return path.reverse()
}
