// Heuristic player for the playtest agent (BL-49): one decision from a state() snapshot, no model, no paid calls.
// Pure apart from the explicit memory object, so the same seed gives the same match.
import { bfsPath, nearestWaypoint, sameLevel, segmentClear } from './geom.js'

const DEG = Math.PI / 180
export const EYE = 1.65
const SIGHT_RANGE = 60
// Human-like limits (one decision is 0.1 s): 0.3 s to react to a new target, 250 degrees per second of turning, aim error in degrees (full width).
const REACTION_DECISIONS = 3
const TURN_PER_DECISION = 25
const AIM_ERROR_YAW = 4
const AIM_ERROR_PITCH = 3
const BUTTONS = ['fire', 'ads', 'sprintToggle', 'crouch', 'jump', 'reload']

const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2])
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const yawTo =(from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]))

/** Decision memory: plain data, seeded. */
export function newMemory(seed) {
  return {
    n: 0,
    rng: (seed >>> 0) || 1,
    strafe: 1,
    strafeUntil: 0,
    burstUntil: 0,
    restUntil: 0,
    goal: null,
    path: [],
    lastJump: -100,
    lastSlide: -100,
    unstickUntil: 0,
    trail: [],
    target: null,
    acquiredAt: 0,
  }
}

function rand(mem) {
  mem.rng = (Math.imul(mem.rng, 1664525) + 1013904223) >>> 0
  return mem.rng / 4294967296
}

/** The nearest living enemy with a clear line from the player's eye to its chest, within sight range; null when none. */
export function nearestVisibleEnemy(player, bots, boxes) {
  const eye = [player.pos[0], player.pos[1] + EYE, player.pos[2]]
  let best = null
  let bestD = SIGHT_RANGE
  for (const b of bots) {
    if (!b.alive || b.team === (player.team ?? 'A')) continue
    const d = Math.hypot(b.pos[0] - eye[0], b.pos[1] - eye[1], b.pos[2] - eye[2])
    if (d >= bestD) continue
    if (!segmentClear(boxes, eye, [b.pos[0], b.pos[1] + 1.1, b.pos[2]])) continue
    ;[best, bestD] = [b, d]
  }
  return best ? { bot: best, dist: bestD } : null
}

/** Picks a roam goal at least 20 m away (3D, BL-94) and plans a waypoint path to it. */
function replan(mem, player, nav) {
  const ids = [...nav.pos.keys()].filter((id) => Math.hypot(...nav.pos.get(id).map((v, i) => v - player.pos[i])) > 20)
  const goal = ids[Math.floor(rand(mem) * ids.length)] ?? null
  mem.goal = goal
  mem.path = goal === null ? [] : bfsPath(nav, nearestWaypoint(nav, player.pos), goal)
}

/** Returns { input, names }: the `__game.act` input for the next ticks and the action names used (for the coverage list). */
export function decide(view, mem, nav) {
  mem.n += 1
  const p = view.player
  const buttons = Object.fromEntries(BUTTONS.map((b) => [b, false]))
  const input = { moveX: 0, moveZ: 0, yaw: p.yaw, pitch: p.pitch, buttons }
  const names = []
  if (!p.alive) return { input, names }
  names.push(p.weapon)
  if (p.sprinting) names.push('sprint')
  if (p.stance === 'slide') names.push('slide')
  if (p.stance === 'crouch') names.push('crouch')
  if (p.ads) names.push('ads')

  mem.trail.push(p.pos)
  if (mem.trail.length > 8) mem.trail.shift()
  const speed = Math.hypot(p.vel[0], p.vel[2])
  const stuck = mem.trail.length === 8 && flat(mem.trail[0], p.pos) < 0.4 && mem.n >= mem.unstickUntil + 8

  const seen = nearestVisibleEnemy(p, view.bots, nav.boxes)
  if (seen) {
    const { bot, dist } = seen
    const target = [bot.pos[0], bot.pos[1] + 1.1, bot.pos[2]]
    const eye = [p.pos[0], p.pos[1] + EYE, p.pos[2]]
    // A human-like shooter, not an aimbot: a reaction time on each new target, a limited turn rate, some aim error.
    if (mem.target !== bot.id) [mem.target, mem.acquiredAt] = [bot.id, mem.n]
    const wantYaw = yawTo(eye, target) + (rand(mem) - 0.5) * AIM_ERROR_YAW * DEG
    const wantPitch = Math.atan2(target[1] - eye[1], flat(eye, target)) + (rand(mem) - 0.5) * AIM_ERROR_PITCH * DEG
    const dYaw = wrap(wantYaw - p.yaw)
    const dPitch = wantPitch - p.pitch
    const lim = TURN_PER_DECISION * DEG
    input.yaw = p.yaw + Math.max(-lim, Math.min(lim, dYaw))
    input.pitch = p.pitch + Math.max(-lim, Math.min(lim, dPitch))
    const onTarget = Math.abs(dYaw) <= lim && Math.abs(dPitch) <= lim
    const reacted = mem.n - mem.acquiredAt >= REACTION_DECISIONS
    if (p.mag === 0) {
      buttons.reload = true
      names.push('reload')
    } else if (!reacted || !onTarget) {
      mem.burstUntil = 0
    } else if (mem.n < mem.burstUntil) {
      buttons.fire = true
    } else if (mem.n >= mem.restUntil) {
      mem.burstUntil = mem.n + 4 + Math.floor(rand(mem) * 5)
      mem.restUntil = mem.burstUntil + 3
      buttons.fire = true
    }
    buttons.ads = dist > 15
    buttons.crouch = dist > 25
    if (mem.n >= mem.strafeUntil) {
      mem.strafe = rand(mem) < 0.5 ? -1 : 1
      mem.strafeUntil = mem.n + 10 + Math.floor(rand(mem) * 10)
    }
    input.moveX = mem.strafe
    input.moveZ = dist > 25 ? 1 : dist < 8 ? -1 : 0
    return { input, names }
  }

  mem.target = null
  // No enemy in sight: reload if low, then walk the waypoint graph, sprinting, jumping and sliding now and then.
  if (p.mag < 12) {
    buttons.reload = true
    names.push('reload')
  }
  if (!mem.goal || mem.path.length === 0) replan(mem, p, nav)
  // a waypoint is reached when it is within 1.2 m flat and on the player's level (a waypoint a floor above is not reached by walking under it, BL-94)
  while (mem.path.length > 0 && flat(nav.pos.get(mem.path[0]), p.pos) < 1.2 && sameLevel(nav.pos.get(mem.path[0]), p.pos)) mem.path.shift()
  const next = mem.path.length > 0 ? nav.pos.get(mem.path[0]) : null
  if (next) input.yaw = yawTo(p.pos, next)
  input.pitch = 0
  input.moveZ = 1
  if (!p.sprinting && !buttons.reload) buttons.sprintToggle = true // a toggle edge: pulse it for one decision
  if (p.sprinting && speed >= 6.4 && mem.n - mem.lastSlide > 150) {
    buttons.crouch = true // crouch while sprinting at speed starts a slide
    mem.lastSlide = mem.n
  }
  if (mem.n - mem.lastJump > 60 + rand(mem) * 60) {
    buttons.jump = true
    mem.lastJump = mem.n
    names.push('jump')
  }
  if (stuck || mem.n < mem.unstickUntil) {
    if (stuck) {
      mem.unstickUntil = mem.n + 8
      mem.strafe = rand(mem) < 0.5 ? -1 : 1
      mem.path = []
      mem.goal = null
    }
    buttons.jump = true
    input.moveX = mem.strafe
    names.push('jump')
  }
  return { input, names }
}
