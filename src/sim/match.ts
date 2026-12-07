// Match flow (BL-42 to BL-44): respawn after 3 s on a spawn chosen by the BL-44 rule, and the end of the match.
// Runs inside the sim step, so it is world state and draws no random numbers.
import type { MapData, Vec3 } from '../map/map'
import { actorBox, bodyHeight, eyeHeight, yawVectors } from './movement'
import { guardSpot } from './bots'
import { segmentClear } from './raycast'
import { type Actor, type SimEvent, type SimState, allActors, createActor, equip } from './state'
import { BODY, BOT, MATCH, MOVE, ticks } from './tuning'

const HALF = BODY.width / 2

/** A dead actor comes back when the respawn delay has passed. */
export const respawnDue = (state: SimState, a: Actor): boolean => !a.alive && state.tick - a.deathTick >= ticks(MATCH.respawn)

const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** C8 "can see": a ray from the enemy's eye to the spawn point + 1.65 m meets no box. No view cone. */
const seesSpawn = (enemy: Actor, spawn: Vec3, map: MapData): boolean =>
  segmentClear(map.boxes, [enemy.pos[0], enemy.pos[1] + eyeHeight(enemy.stance), enemy.pos[2]], [spawn[0], spawn[1] + BODY.eyeStand, spawn[2]], 'sight')

/** The standing box at a spawn overlaps a living actor's box. */
function occupied(spawn: Vec3, others: Actor[]): boolean {
  return others.some((o) => {
    const b = actorBox(o)
    return b.min[0] < spawn[0] + HALF && b.max[0] > spawn[0] - HALF && b.min[2] < spawn[2] + HALF && b.max[2] > spawn[2] - HALF && b.min[1] < spawn[1] + bodyHeight('stand') && b.max[1] > spawn[1]
  })
}

/**
 * BL-44: index into `map.spawns` for an actor that respawns. Own-team spawns only; a spawn whose box overlaps a living
 * actor is out. Then drop spawns with a visible enemy within 15 m, take the one fewest enemies can see, then the one whose
 * nearest enemy is farthest, then the lowest index. If every spawn is unsafe, take the one whose nearest visible enemy is farthest.
 */
export function chooseSpawn(state: SimState, a: Actor, map: MapData): number {
  const all = allActors(state)
  const enemies = all.filter((o) => o.alive && o.team !== a.team)
  const others = all.filter((o) => o.alive && o.id !== a.id)
  const own = map.spawns.flatMap((s, index) => (s.team === a.team ? [{ index, pos: s.pos }] : []))
  const free = own.filter((s) => !occupied(s.pos, others))
  const pool = free.length > 0 ? free : own
  const rated = pool.map((s) => {
    const seen = enemies.filter((e) => seesSpawn(e, s.pos, map))
    return {
      index: s.index,
      seenBy: seen.length,
      nearestSeen: seen.length === 0 ? Infinity : Math.min(...seen.map((e) => dist(e.pos, s.pos))),
      nearest: enemies.length === 0 ? Infinity : Math.min(...enemies.map((e) => dist(e.pos, s.pos))),
    }
  })
  const legal = rated.filter((r) => r.nearestSeen > MATCH.spawnSafeRange)
  // `rated` keeps spawn order, so the first of equals is the lowest index.
  const best = <T>(list: T[], better: (x: T, y: T) => boolean): T => list.reduce((m, x) => (better(x, m) ? x : m))
  if (legal.length === 0) return best(rated, (x, y) => x.nearestSeen > y.nearestSeen).index
  return best(legal, (x, y) => x.seenBy < y.seenBy || (x.seenBy === y.seenBy && x.nearest > y.nearest)).index
}

/** BL-92, BL-94: the highest box top under the body footprint (or the ground) is at most MOVE.stepUp below the feet, so a spot beside a stairwell opening is not over the hole. */
const supported = (pos: Vec3, map: MapData): boolean => {
  let top = map.bounds.min[1]
  for (const m of map.boxes) {
    if (m.max[1] <= pos[1] + 1e-6 && m.min[0] < pos[0] + HALF && m.max[0] > pos[0] - HALF && m.min[2] < pos[2] + HALF && m.max[2] > pos[2] - HALF) top = Math.max(top, m.max[1])
  }
  return pos[1] - top <= MOVE.stepUp + 1e-9
}

/** The standing box at `pos` overlaps no map box (the box test the movement uses) and the spot has support below the feet. */
const walkable = (pos: Vec3, map: MapData): boolean => {
  const b = actorBox({ pos, stance: 'stand' } as Actor)
  return !map.boxes.some((m) => [0, 1, 2].every((i) => b.min[i]! < m.max[i]! - 1e-6 && b.max[i]! > m.min[i]! + 1e-6)) && supported(pos, map)
}

/** Raw guard spots round the player: back-right (the guard spot), then right, left, behind and in front at the same distance. */
function rawSpots(p: Actor): Vec3[] {
  const { forward, right } = yawVectors(p.yaw)
  const r = Math.hypot(BOT.guardBack, BOT.guardSide)
  const at = (f: number, s: number): Vec3 => [p.pos[0] + forward[0] * f + right[0] * s, p.pos[1], p.pos[2] + forward[1] * f + right[1] * s]
  return [at(-BOT.guardBack, BOT.guardSide), at(0, r), at(0, -r), at(-r, 0), at(r, 0)]
}

/**
 * BL-91: where a bodyguard comes back while the player lives: the waypoint nearest his guard spot that is 3 to 5 m (flat) from the player; with no such
 * waypoint the raw guard spot, then the spot at the player's right, left, behind and in front, the first one that is walkable and overlaps no living actor; and no enemy within 15 m
 * of it can see it. Otherwise null and the normal BL-44 spawn is used.
 */
function guardRespawn(state: SimState, a: Actor, map: MapData): { pos: Vec3; yaw: number } | null {
  const p = state.player
  if (a.guardOf === null || !p.alive) return null
  const others = allActors(state).filter((o) => o.alive && o.id !== a.id)
  const waypoint = guardSpot(map, p, [3, 5])
  const d = Math.hypot(waypoint[0] - p.pos[0], waypoint[2] - p.pos[2])
  const spots = d < 3 || d > 5 ? rawSpots(p) : [waypoint, ...rawSpots(p)]
  const { min, max } = map.bounds // the invisible wall of C8 clamps a body to within HALF of these
  const inBounds = (s: Vec3): boolean => s[0] >= min[0] + HALF && s[0] <= max[0] - HALF && s[2] >= min[2] + HALF && s[2] <= max[2] - HALF
  const pos = spots.find((s) => inBounds(s) && walkable(s, map) && !occupied(s, others)) // as chooseSpawn: a box that overlaps a living actor is out
  if (!pos) return null
  const seen = allActors(state).some((o) => o.alive && o.team !== a.team && dist(o.pos, pos) <= MATCH.spawnSafeRange && seesSpawn(o, pos, map))
  return seen ? null : { pos, yaw: p.yaw }
}

/** Puts a dead actor back on the spawn BL-44 picks (a bodyguard: beside the living player, BL-91), with full health and a full loadout; kills, deaths and assists stay. */
export function respawn(state: SimState, a: Actor, map: MapData, events: SimEvent[]): void {
  const spawn = guardRespawn(state, a, map) ?? map.spawns[chooseSpawn(state, a, map)]!
  const keep = { kills: a.kills, deaths: a.deaths, assists: a.assists, streak: a.streak, deathTick: a.deathTick, loadout: a.loadout, attachment: a.attachment, instantRefill: a.instantRefill, guardOf: a.guardOf }
  Object.assign(a, createActor(a.id, a.team, spawn.pos, spawn.yaw), keep)
  if (keep.loadout) equip(a, keep.loadout.primary, keep.loadout.secondary, keep.loadout.primary2)
  a.protectedUntil = state.tick + ticks(MATCH.spawnProtect) + 1 // BL-44: protected from this tick through tick + 180
  events.push({ type: 'spawn', tick: state.tick, actorId: a.id, pos: [...spawn.pos] })
}

/** Respawns every actor that is due. Called once per tick, before any actor acts. */
export function respawnAll(state: SimState, map: MapData, events: SimEvent[]): void {
  for (const a of allActors(state)) if (respawnDue(state, a)) respawn(state, a, map, events)
}

/**
 * BL-42: the match ends when a team reaches 50 kills (Team Deathmatch) or time runs out; the higher score wins and
 * equal scores are a draw. Sets phase `ended` and emits `match_end`. Called at the end of a tick.
 */
export function checkMatchEnd(state: SimState, events: SimEvent[]): void {
  if (state.phase !== 'live') return
  const { A, B } = state.score
  const reached = state.mode === 'tdm' && (A >= MATCH.tdmKills || B >= MATCH.tdmKills)
  if (!reached && state.timeLeft > 0) return
  state.phase = 'ended'
  events.push({ type: 'match_end', tick: state.tick, winner: A > B ? 'A' : B > A ? 'B' : 'draw', scores: { A, B } })
}
