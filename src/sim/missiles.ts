// Petrel missiles in flight (BL-83): plain-data projectiles moved once per tick, before the actors act (so a missile
// created in tick L first moves in L + 1). A missile explodes through the shared `blast` (BL-84).
import type { MapData, Vec3 } from '../map/map'
import { blast } from './damage'
import { actorBox } from './movement'
import { rayBoxFace, raycastBoxes } from './raycast'
import type { Actor, SimEvent, SimState } from './state'
import { DT, GUNS, MISSILE } from './tuning'

/** A new missile for the shooter's launch tick: at the muzzle point, 0.5 m in front of the eye along `dir` (a unit vector). */
export function launchMissile(state: SimState, owner: Actor, eye: Vec3, dir: Vec3): void {
  state.projectiles.push({
    id: state.nextId++,
    kind: 'missile',
    ownerId: owner.id,
    pos: [eye[0] + dir[0] * MISSILE.muzzle, eye[1] + dir[1] * MISSILE.muzzle, eye[2] + dir[2] * MISSILE.muzzle],
    vel: [dir[0] * MISSILE.speed, dir[1] * MISSILE.speed, dir[2] * MISSILE.speed],
    fuseTicks: MISSILE.fuseTicks,
  })
}

const inside = (p: Vec3, map: MapData): boolean => p.every((v, i) => v >= map.bounds.min[i]! && v <= map.bounds.max[i]!)

/** Fraction t in [0, 1] of the first contact of the segment a to b, or null: solid boxes (glass included), the ground, living enemies. */
function firstContact(owner: Actor, a: Vec3, b: Vec3, actors: Actor[], map: MapData): number | null {
  const seg: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  let best = raycastBoxes(a, seg, map.boxes, 1, 'solid')?.t ?? null
  const floor = map.bounds.min[1]!
  if (a[1] > floor && b[1] < floor) {
    const t = (a[1] - floor) / (a[1] - b[1])
    if (best === null || t < best) best = t
  }
  for (const o of actors) {
    if (!o.alive || o.team === owner.team) continue
    const h = rayBoxFace(a, seg, actorBox(o), best ?? 1)
    if (h && (best === null || h.t < best)) best = h.t
  }
  return best
}

/** Moves every missile one segment, tests it, lowers its fuse and explodes it where the rules say (BL-83). */
export function stepMissiles(state: SimState, actors: Actor[], map: MapData, events: SimEvent[]): void {
  for (const m of [...state.projectiles]) {
    if (m.kind !== 'missile') continue
    const owner = actors.find((a) => a.id === m.ownerId)
    if (!owner) continue
    const next: Vec3 = [m.pos[0] + m.vel[0] * DT, m.pos[1] + m.vel[1] * DT, m.pos[2] + m.vel[2] * DT]
    // The first segment is traced from the eye through the muzzle point, so a wall closer than the muzzle is still hit.
    const first = m.fuseTicks === MISSILE.fuseTicks
    const speed = Math.hypot(m.vel[0], m.vel[1], m.vel[2])
    const start: Vec3 = first
      ? [m.pos[0] - (m.vel[0] / speed) * MISSILE.muzzle, m.pos[1] - (m.vel[1] / speed) * MISSILE.muzzle, m.pos[2] - (m.vel[2] / speed) * MISSILE.muzzle]
      : m.pos
    const t = firstContact(owner, start, next, actors, map)
    let centre: Vec3 | null = null
    if (t !== null) {
      // Impact point moved back along the path so a wall hit does not put the centre inside the wall; none at a start inside a box.
      const len = Math.hypot(next[0] - start[0], next[1] - start[1], next[2] - start[2])
      const back = t === 0 ? 0 : MISSILE.backOff / len
      const f = t - back
      centre = [start[0] + (next[0] - start[0]) * f, start[1] + (next[1] - start[1]) * f, start[2] + (next[2] - start[2]) * f]
    } else if (!inside(next, map)) centre = [...m.pos] // left the bounds: the last position inside
    else {
      m.pos = next
      m.fuseTicks -= 1
      if (m.fuseTicks === 0) centre = [...m.pos] // fuse out: the position at that tick
    }
    if (!centre) continue
    state.projectiles.splice(state.projectiles.indexOf(m), 1)
    const gun = GUNS.petrel!
    blast(state, owner, centre, { weapon: 'petrel', damage: gun.damageNear, radius: gun.rangeFar, selfScale: MISSILE.selfScale }, actors, map, events)
  }
}
