// Navigation over the hand-placed waypoint graph (BL-33, C8): snap a point to a waypoint, then A*.
// Waypoints are addressed by their index in map.waypoints.
import type { MapData, Vec3 } from '../map/map'
import { segmentClear } from './raycast'
import { BOT } from './tuning'

export interface Nav {
  pos: Vec3[]
  adj: number[][]
}

const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
/** A point raised by `BOT.snapHeight`: the height of the line-of-sight tests between positions and waypoints. */
export const lift = (p: Vec3): Vec3 => [p[0], p[1] + BOT.snapHeight, p[2]]

// Per-map cache of a pure derivation; the map is static data, so this holds no game state.
const cache = new WeakMap<MapData, Nav>()

export function navOf(map: MapData): Nav {
  let nav = cache.get(map)
  if (!nav) {
    const index = new Map(map.waypoints.map((w, i) => [w.id, i]))
    const adj: number[][] = map.waypoints.map(() => [])
    for (const [a, b] of map.edges) {
      adj[index.get(a)!]!.push(index.get(b)!)
      adj[index.get(b)!]!.push(index.get(a)!)
    }
    nav = { pos: map.waypoints.map((w) => w.pos), adj }
    cache.set(map, nav)
  }
  return nav
}

/** BL-94: "same level" means a height difference under this many metres, everywhere. */
export const SAME_LEVEL = 1.0

/** Nearest waypoint with a clear line of sight to the point (C8 snap rule); the nearest overall if none sees it. `pool` limits the candidates (BL-94 guard spot). */
export function snap(map: MapData, p: Vec3, pool?: number[]): number {
  const nav = navOf(map)
  let best = -1
  let bestD = Infinity
  let fallback = 0
  let fallbackD = Infinity
  ;(pool ?? nav.pos.map((_, i) => i)).forEach((i) => {
    const w = nav.pos[i]!
    const d = dist(p, w)
    if (d < fallbackD) [fallback, fallbackD] = [i, d]
    if (d < bestD && segmentClear(map.boxes, lift(p), lift(w))) [best, bestD] = [i, d]
  })
  return best >= 0 ? best : fallback
}

/**
 * Shortest path of waypoint indexes from `from` to `to` (both included), or null when unreachable.
 * ponytail: the open list is scanned linearly; fine under 200 nodes, use a heap beyond about 1,000.
 */
export function astar(nav: Nav, from: number, to: number): number[] | null {
  if (from === to) return [from]
  const g = new Map<number, number>([[from, 0]])
  const parent = new Map<number, number>()
  const open = new Set<number>([from])
  const closed = new Set<number>()
  while (open.size > 0) {
    let cur = -1
    let curF = Infinity
    for (const n of open) {
      const f = g.get(n)! + dist(nav.pos[n]!, nav.pos[to]!)
      if (f < curF) [cur, curF] = [n, f]
    }
    if (cur === to) {
      const path = [to]
      while (path[0] !== from) path.unshift(parent.get(path[0]!)!)
      return path
    }
    open.delete(cur)
    closed.add(cur)
    for (const nb of nav.adj[cur]!) {
      if (closed.has(nb)) continue
      const ng = g.get(cur)! + dist(nav.pos[cur]!, nav.pos[nb]!)
      if (ng < (g.get(nb) ?? Infinity)) {
        g.set(nb, ng)
        parent.set(nb, cur)
        open.add(nb)
      }
    }
  }
  return null
}

/** Length in metres of a waypoint path. */
export const pathLength = (nav: Nav, path: number[]): number => path.slice(1).reduce((sum, n, i) => sum + dist(nav.pos[path[i]!]!, nav.pos[n]!), 0)

/**
 * Shortest path length in metres from `from` to every waypoint (Infinity when unreachable): one Dijkstra, same lengths as `astar` + `pathLength`.
 * ponytail: the open list is scanned linearly, O(n²); fine under 600 nodes, use a heap beyond about 2,000.
 */
export function distancesFrom(nav: Nav, from: number): number[] {
  const d = nav.pos.map(() => Infinity)
  const done = nav.pos.map(() => false)
  d[from] = 0
  for (;;) {
    let cur = -1
    for (let i = 0; i < d.length; i++) if (!done[i] && d[i]! < Infinity && (cur < 0 || d[i]! < d[cur]!)) cur = i
    if (cur < 0) return d
    done[cur] = true
    for (const nb of nav.adj[cur]!) d[nb] = Math.min(d[nb]!, d[cur]! + dist(nav.pos[cur]!, nav.pos[nb]!))
  }
}
