// Player and bot movement (BL-5 to BL-8, C3, C4): sprint, crouch, slide, jump and AABB collision.
// The world is axis-aligned boxes only; no physics engine. Axes: +x east, +y up, -z north; yaw 0 faces -z.
import type { Box, MapData } from '../map/map'
import { type Actor, type ButtonName, type InputFrame, type Stance, buttonMask } from './state'
import { BODY, DT, MOVE, ticks } from './tuning'

const EPS = 1e-6
const SLIDE_TICKS = ticks(MOVE.slideDuration)
const SLIDE_COOLDOWN_TICKS = ticks(MOVE.slideCooldown)
const SPRINT_FIRE_TICKS = ticks(MOVE.sprintFireDelay)
const HALF = BODY.width / 2

export const eyeHeight = (stance: Stance): number => (stance === 'crouch' || stance === 'slide' ? BODY.eyeCrouch : BODY.eyeStand)

export const bodyHeight = (stance: Stance): number =>
  stance === 'crouch' || stance === 'slide' ? BODY.crouchHeight : BODY.standHeight

export function actorBox(a: Actor, stance: Stance = a.stance): Box {
  return {
    min: [a.pos[0] - HALF, a.pos[1], a.pos[2] - HALF],
    max: [a.pos[0] + HALF, a.pos[1] + bodyHeight(stance), a.pos[2] + HALF],
  }
}

/** Forward and right unit vectors on the ground plane for a yaw (yaw 0 faces -z, positive yaw turns left). */
export function yawVectors(yaw: number): { forward: [number, number]; right: [number, number] } {
  return { forward: [-Math.sin(yaw), -Math.cos(yaw)], right: [Math.cos(yaw), -Math.sin(yaw)] }
}

/** A shot is allowed only when the sprint-to-fire lock has run out and the actor is not sprinting. */
export const canFire = (a: Actor): boolean => a.fireLock === 0 && !a.sprinting

const overlapsAxis = (a: Box, b: Box, i: 0 | 1 | 2): boolean => a.min[i] < b.max[i] - EPS && a.max[i] > b.min[i] + EPS
const overlaps = (a: Box, b: Box): boolean => overlapsAxis(a, b, 0) && overlapsAxis(a, b, 1) && overlapsAxis(a, b, 2)

/** Largest move along x or z (axis 0 or 2) before the body meets a box face; no tunnelling at any speed. */
function sweepAxis(body: Box, axis: 0 | 2, d: number, blockers: Box[]): { moved: number; hit: Box | null } {
  const other = axis === 0 ? 2 : 0
  let allowed = d
  let hit: Box | null = null
  for (const b of blockers) {
    if (!overlapsAxis(body, b, 1) || !overlapsAxis(body, b, other)) continue
    if (d > 0) {
      const gap = b.min[axis] - body.max[axis]
      if (gap >= -EPS && gap < allowed) {
        allowed = Math.max(gap, 0)
        hit = b
      }
    } else {
      const gap = b.max[axis] - body.min[axis]
      if (gap <= EPS && gap > allowed) {
        allowed = Math.min(gap, 0)
        hit = b
      }
    }
  }
  return { moved: allowed, hit }
}

const shift = (body: Box, axis: 0 | 1 | 2, d: number): void => {
  body.min[axis] += d
  body.max[axis] += d
}

/** Moves along one horizontal axis; steps up onto a box edge of at most 0.35 m when grounded. Returns true if blocked. */
function moveAxis(body: Box, axis: 0 | 2, d: number, grounded: boolean, blockers: Box[]): boolean {
  let remaining = d
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = sweepAxis(body, axis, remaining, blockers)
    shift(body, axis, r.moved)
    remaining -= r.moved
    if (!r.hit || Math.abs(remaining) < EPS) return Math.abs(remaining) >= EPS
    const rise = r.hit.max[1] - body.min[1]
    if (!grounded || rise <= EPS || rise > MOVE.stepUp + 1e-9) return true
    const raised: Box = { min: [...body.min], max: [...body.max] }
    shift(raised, 1, rise)
    if (blockers.some((b) => overlaps(raised, b))) return true
    shift(body, 1, rise)
  }
  return true
}

const supportTop = (body: Box, blockers: Box[], floor: number): number => {
  let top = floor
  for (const b of blockers) {
    if (b.max[1] <= body.min[1] + EPS && overlapsAxis(body, b, 0) && overlapsAxis(body, b, 2)) top = Math.max(top, b.max[1])
  }
  return top
}

export function endSprint(a: Actor, exemptFromFireLock = false): void {
  if (!a.sprinting) return
  a.sprinting = false
  if (!exemptFromFireLock) a.fireLock = SPRINT_FIRE_TICKS
}

function endSlide(a: Actor): void {
  a.stance = 'crouch' // resolved to stand or crouch at the end of the tick
  a.slideCooldown = SLIDE_COOLDOWN_TICKS
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Advances one actor by one tick of the given input frame. `others` are the other actors (they block each other). */
export function stepMovement(a: Actor, frame: InputFrame, others: Actor[], map: MapData): void {
  const blockers: Box[] = [...map.boxes, ...others.filter((o) => o.alive && o.id !== a.id).map((o) => actorBox(o))]
  const pressed = frame.buttons & ~a.input.buttons
  const held = (n: ButtonName): boolean => (frame.buttons & buttonMask(n)) !== 0
  const edge = (n: ButtonName): boolean => (pressed & buttonMask(n)) !== 0
  a.input = { ...frame }
  a.yaw = frame.yaw
  a.pitch = clamp(frame.pitch, -MOVE.maxPitch, MOVE.maxPitch)

  const len = Math.hypot(frame.moveX, frame.moveZ)
  const hasInput = len > 1e-6
  const hSpeed = Math.hypot(a.vel[0], a.vel[2])
  const crouchHeld = held('crouch')
  const standHasHeadroom = (): boolean => !blockers.some((b) => overlaps(actorBox(a, 'stand'), b))

  // Sprint ends: no move input, a fire or ADS press edge, a reload start. A second Shift press toggles it off.
  if (a.sprinting && (!hasInput || edge('fire') || edge('ads'))) endSprint(a)
  if (edge('sprintToggle')) {
    const adsWanted = held('ads') && !a.reloading && a.switchLock === 0
    if (a.sprinting) endSprint(a)
    else if (a.grounded && hasInput && a.stance === 'stand' && !crouchHeld && !adsWanted && !a.reloading && a.switchLock === 0) {
      a.sprinting = true
    }
  }

  // Slide: ends at 36 ticks, on release of C, on jump or when the ground is lost.
  if (a.stance === 'slide' && (edge('jump') || !crouchHeld || a.slideTicks >= SLIDE_TICKS || !a.grounded)) endSlide(a)
  if (edge('crouch') && a.stance !== 'slide') {
    if (a.sprinting && a.grounded && hSpeed >= MOVE.slideMinSpeed && a.slideCooldown === 0) {
      a.stance = 'slide'
      a.slideTicks = 0
      a.slideDir = [a.vel[0] / hSpeed, a.vel[2] / hSpeed]
      endSprint(a, true) // a slide start is exempt from the sprint-to-fire lock
    } else if (a.sprinting) {
      endSprint(a)
    }
  }

  // ADS is active only while held and not sprinting, reloading or switching (C4).
  const adsOn = held('ads') && !a.sprinting && !a.reloading && a.switchLock === 0
  a.ads = adsOn

  // Jump: one press while grounded; from a crouch it needs headroom to stand.
  if (edge('jump') && a.grounded && (a.stance === 'stand' || standHasHeadroom())) {
    a.vel[1] = MOVE.jumpSpeed
    a.grounded = false
    a.stance = 'air'
  }

  // Horizontal velocity.
  if (a.stance === 'slide') {
    const speed = MOVE.slideStartSpeed + (MOVE.slideEndSpeed - MOVE.slideStartSpeed) * (a.slideTicks / SLIDE_TICKS)
    a.vel[0] = a.slideDir[0] * speed
    a.vel[2] = a.slideDir[1] * speed
    a.slideTicks++
  } else {
    const { forward, right } = yawVectors(frame.yaw)
    let wx = forward[0] * frame.moveZ + right[0] * frame.moveX
    let wz = forward[1] * frame.moveZ + right[1] * frame.moveX
    if (hasInput) {
      const wl = Math.hypot(wx, wz)
      wx /= wl // diagonal input is normalised to length 1
      wz /= wl
    }
    let target: number = a.sprinting ? MOVE.sprint : MOVE.walk + (MOVE.adsWalk - MOVE.walk) * a.adsT // ADS slows the walk over the ADS time (BL-76)
    if (a.stance === 'crouch' || (a.grounded && crouchHeld)) target = Math.min(target, MOVE.crouch)
    if (a.grounded) {
      const tx = hasInput ? wx * target : 0
      const tz = hasInput ? wz * target : 0
      const dx = tx - a.vel[0]
      const dz = tz - a.vel[2]
      const dist = Math.hypot(dx, dz)
      const rate = !hasInput || target < hSpeed ? MOVE.groundDecel : MOVE.groundAccel
      const maxStep = rate * DT
      if (dist <= maxStep) {
        a.vel[0] = tx
        a.vel[2] = tz
      } else {
        a.vel[0] += (dx / dist) * maxStep
        a.vel[2] += (dz / dist) * maxStep
      }
    } else if (hasInput) {
      // Air control: speed is kept; input only adds speed along the wish direction at 30% of ground acceleration.
      const add = target - (a.vel[0] * wx + a.vel[2] * wz)
      if (add > 0) {
        const inc = Math.min(MOVE.groundAccel * MOVE.airAccelFactor * DT, add)
        a.vel[0] += wx * inc
        a.vel[2] += wz * inc
      }
    }
  }

  // Horizontal collision.
  const body = actorBox(a)
  if (moveAxis(body, 0, a.vel[0] * DT, a.grounded, blockers)) a.vel[0] = 0
  if (moveAxis(body, 2, a.vel[2] * DT, a.grounded, blockers)) a.vel[2] = 0

  // Vertical: exact constant-gravity step (C3), landing on box tops and the ground, stopping at ceilings.
  const floor = map.bounds.min[1]
  if (a.grounded) {
    const drop = body.min[1] - supportTop(body, blockers, floor)
    if (drop > EPS) {
      // Step-down (BL-93): a grounded actor who moved sideways and whose support is lower by at most the step-up height stays grounded.
      const moved = Math.abs(body.min[0] + HALF - a.pos[0]) > EPS || Math.abs(body.min[2] + HALF - a.pos[2]) > EPS
      if (moved && drop <= MOVE.stepUp + 1e-9) {
        shift(body, 1, -drop)
        a.vel[1] = 0
      } else {
        a.grounded = false
        a.vel[1] = 0
      }
    }
  }
  if (!a.grounded) {
    const dy = a.vel[1] * DT - 0.5 * MOVE.gravity * DT * DT
    a.vel[1] -= MOVE.gravity * DT
    let allowed = dy
    if (dy > 0) {
      for (const b of blockers) {
        if (!overlapsAxis(body, b, 0) || !overlapsAxis(body, b, 2)) continue
        const gap = b.min[1] - body.max[1]
        if (gap >= -EPS && gap < allowed) allowed = Math.max(gap, 0)
      }
      if (allowed < dy) a.vel[1] = 0
    } else {
      allowed = Math.max(dy, floor - body.min[1])
      for (const b of blockers) {
        if (!overlapsAxis(body, b, 0) || !overlapsAxis(body, b, 2)) continue
        const gap = b.max[1] - body.min[1]
        if (gap <= EPS && gap > allowed) allowed = Math.min(gap, 0)
      }
      if (allowed > dy) {
        a.grounded = true
        a.vel[1] = 0
      }
    }
    shift(body, 1, allowed)
  }

  // Invisible walls on all sides (C8).
  const { min, max } = map.bounds
  const cx = clamp((body.min[0] + body.max[0]) / 2, min[0] + HALF, max[0] - HALF)
  const cz = clamp((body.min[2] + body.max[2]) / 2, min[2] + HALF, max[2] - HALF)
  if (cx !== (body.min[0] + body.max[0]) / 2) a.vel[0] = 0
  if (cz !== (body.min[2] + body.max[2]) / 2) a.vel[2] = 0
  a.pos = [cx, body.min[1], cz]

  // Stance for the next tick: crouch is a hold; standing up needs headroom.
  if (a.stance === 'slide' && !a.grounded) endSlide(a)
  if (!a.grounded) a.stance = 'air'
  else if (a.stance !== 'slide') {
    const wantCrouch = crouchHeld || (a.stance === 'crouch' && !standHasHeadroom())
    a.stance = wantCrouch ? 'crouch' : 'stand'
  }
}
