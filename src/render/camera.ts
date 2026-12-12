// First-person camera from the sim state (C3: yaw 0 faces -z, positive yaw turns left, pitch positive looks up).
// BL-116 adds the camera feel (head bob, landing dip, roll, sprint FOV, explosion shake, hit kick) as POSITION and ROLL only: the view direction stays the
// sim's aim plus the 0.6 degree kick (H3). `cameraPose(player, kick)` with no feel is today's camera exactly (H6, MOTION.enabled false).
import type * as THREE from 'three'
import { verticalFov } from '../settings'
import type { Actor, SimEvent, SimState } from '../sim/state'
import { BODY, FEEDBACK, MOVE } from '../sim/tuning'
import { approach, createFootfall, type Footfall, MOTION, smooth } from './motion'

export interface CameraPose {
  position: [number, number, number]
  yaw: number
  pitch: number
  /** Roll about the view axis (rad), 0 without a feel. */
  roll: number
  /** The base eye height before bob, dip, shake and kick (BL-116: no smoothing, exactly 1.65 m standing and 1.05 m crouched). */
  eye: number
}

/** What the camera feel adds, in the camera's own directions: sideways (m), up (m), back along the view (m), roll (rad), and the FOV rise (degrees). */
export interface Feel {
  right: number
  up: number
  back: number
  roll: number
  fovRiseDeg: number
}

/** The view uses the aim angles, which hold the input angle plus the sim's recoil offset (C4), and the render-only kick. */
export function cameraPose(player: Pick<Actor, 'pos' | 'stance' | 'aimYaw' | 'aimPitch'>, kick = 0, feel?: Feel): CameraPose {
  const eye = player.stance === 'crouch' || player.stance === 'slide' ? BODY.eyeCrouch : BODY.eyeStand
  const yaw = player.aimYaw
  const pitch = player.aimPitch + kick
  const p: [number, number, number] = [player.pos[0], player.pos[1] + eye, player.pos[2]]
  if (feel) {
    const cp = Math.cos(pitch)
    p[0] += feel.right * Math.cos(yaw) + feel.back * Math.sin(yaw) * cp // right is (cos yaw, 0, -sin yaw); the view direction is (-sin yaw cos p, sin p, -cos yaw cos p)
    p[1] += feel.up + feel.back * -Math.sin(pitch)
    p[2] += -feel.right * Math.sin(yaw) + feel.back * Math.cos(yaw) * cp
  }
  return { position: p, yaw, pitch, roll: feel?.roll ?? 0, eye }
}

/** The camera's vertical field of view: the setting plus the feel's sprint rise (none without a feel), divided by the gun zoom (the renderer's FOV path, F7). */
export const fovOf = (fov: number, aspect: number, zoom: number, feel: Pick<Feel, 'fovRiseDeg'> | null): number => verticalFov(fov + (feel?.fovRiseDeg ?? 0), aspect, zoom)

export function applyCamera(camera: THREE.PerspectiveCamera, pose: CameraPose): void {
  camera.position.set(...pose.position)
  camera.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ')
}

/** Camera kick (BL-27): a pitch offset in radians that jumps on each of the player's shots and recovers. Never touches the sim. */
export interface Kick {
  pitch: number
}

export function onKickEvents(kick: Kick, events: SimEvent[], playerId: number, reducedShake: boolean): void {
  const scale = reducedShake ? FEEDBACK.reducedShakeScale : 1
  for (const ev of events) {
    if (ev.type === 'shot' && ev.actorId === playerId) kick.pitch += ((FEEDBACK.kickPitchDeg * Math.PI) / 180) * scale
  }
}

export function decayKick(kick: Kick, dtSeconds: number): void {
  kick.pitch *= Math.exp(-FEEDBACK.kickRecoverPerSec * dtSeconds)
}

// ---- BL-116: the camera feel -----------------------------------------------------------------------------------------------------

/** C2: the landing dip in metres by the downward speed of the tick before the landing: 0 below 2 m/s, 3 cm at 4, 6 cm from 8, linear between. */
export function dipOf(fallSpeed: number): number {
  const d = MOTION.camera.dip
  if (fallSpeed <= d.from) return 0
  if (fallSpeed <= d.mid) return (d.midM * (fallSpeed - d.from)) / (d.mid - d.from)
  return Math.min(d.highM, d.midM + ((d.highM - d.midM) * (fallSpeed - d.mid)) / (d.high - d.mid))
}

/** C6: the amplitude factor of an explosion at distance `d` (m, at least 1): 1 / d up to 8 m, 0 beyond. */
export const shakeAmount = (d: number): number => (d > MOTION.camera.shake.range ? 0 : 1 / Math.max(1, d))

export interface CameraFeel extends Feel {
  /** Steps the feel by one frame from the player's state and this frame's events. */
  update(state: SimState, events: SimEvent[], dtSec: number): void
}

/** The feel's own memory (never the sim's). `footfall` is the player's phase, shared with the gun's bob. */
export function createFeel(settings: { reducedShake: boolean }, footfall: Footfall = createFootfall()): CameraFeel {
  const c = MOTION.camera
  const mem = { dip: 0, dipT: 1, lastVy: 0, wasGrounded: true, roll: 0 }
  const shakes: { t: number; amp: number; rollAmp: number }[] = []
  const hits: { t: number }[] = []
  const hitKeys = new Set<string>()
  let sprintT = 0
  const feel: CameraFeel = {
    right: 0,
    up: 0,
    back: 0,
    roll: 0,
    fovRiseDeg: 0,
    update(state, events, dt) {
      const p = state.player
      const rs = settings.reducedShake ? c.eased : 1
      const speed = Math.hypot(p.vel[0], p.vel[2])
      footfall.step(p.vel, p.grounded, dt)
      const crouched = p.stance === 'crouch' || p.stance === 'slide'
      const ads = Math.min(1, Math.max(0, p.adsT))
      // C1: the figure-8 bob in step with the footfalls: zero in the air, smaller in ADS and crouch
      const k = (p.grounded && p.alive ? Math.min(1, speed / MOVE.walk) : 0) * (1 - (1 - c.bob.ads) * ads) * (crouched ? c.bob.crouch : 1) * rs
      const ph = 2 * Math.PI * footfall.phase
      let right = c.bob.x * Math.sin(ph) * k
      let up = c.bob.y * Math.sin(2 * ph) * k
      // C2: a landing dips the eye by the fall speed of the tick before it, back in 0.2 s
      if (!p.grounded) mem.lastVy = p.vel[1]
      if (p.grounded && !mem.wasGrounded) {
        mem.dip = dipOf(-mem.lastVy)
        mem.dipT = 0
      }
      mem.wasGrounded = p.grounded
      mem.dipT = Math.min(1, mem.dipT + dt / c.dip.recover)
      up -= mem.dip * (1 - smooth(mem.dipT)) * rs
      // C4: roll into a strafe and a slide, none in ADS (about the view axis: the crosshair does not move)
      const lateral = p.vel[0] * Math.cos(p.aimYaw) - p.vel[2] * Math.sin(p.aimYaw)
      let target = 0
      if (ads < 0.01 && p.alive) {
        if (p.stance === 'slide') target = -(Math.abs(lateral) > 0.1 ? Math.sign(lateral) : 1) * c.roll.slide
        else if (p.grounded) target = -Math.sign(lateral) * Math.min(1, Math.abs(lateral) / MOVE.walk) * c.roll.strafe
      }
      mem.roll += (target - mem.roll) * (1 - Math.exp(-c.roll.follow * dt))
      let roll = mem.roll * rs
      // C6: an explosion shakes by translation and roll, 1 / d up to 8 m; a hit on the player kicks back along the view and rolls
      const eyeY = p.pos[1] + (crouched ? BODY.eyeCrouch : BODY.eyeStand)
      for (const ev of events) {
        if (ev.type === 'explosion' && ev.pos) {
          const d = Math.hypot(ev.pos[0] - p.pos[0], ev.pos[1] - eyeY, ev.pos[2] - p.pos[2])
          const a = shakeAmount(d)
          if (a > 0) shakes.push({ t: 0, amp: c.shake.translation * a, rollAmp: c.shake.roll * a })
        } else if (ev.type === 'hit' && ev.targetId === p.id && ev.actorId !== p.id) {
          const key = `${ev.tick}:${ev.actorId}` // F2: the pellets of one shot are one kick
          if (!hitKeys.has(key)) {
            hitKeys.add(key)
            hits.push({ t: 0 })
          }
        }
      }
      hitKeys.clear()
      let back = 0
      for (let i = shakes.length - 1; i >= 0; i--) {
        const s = shakes[i]!
        if (s.t >= c.shake.seconds) {
          shakes.splice(i, 1)
          continue
        }
        const env = 1 - s.t / c.shake.seconds
        right += s.amp * env * Math.cos(2 * Math.PI * 22 * s.t) * rs
        up += 0.5 * s.amp * env * Math.sin(2 * Math.PI * 31 * s.t) * rs
        roll += s.rollAmp * env * Math.cos(2 * Math.PI * 19 * s.t) * rs
        s.t += dt
      }
      for (let i = hits.length - 1; i >= 0; i--) {
        const h = hits[i]!
        if (h.t >= c.hit.seconds) {
          hits.splice(i, 1)
          continue
        }
        const env = 1 - h.t / c.hit.seconds
        back += c.hit.back * env * rs
        roll += c.hit.roll * env * rs
        h.t += dt
      }
      // C5: the FOV rises 4 degrees while sprinting or sliding, eased over 0.2 s, and is back to the setting when aiming
      sprintT = approach(sprintT, p.alive && ads < 0.01 && (p.stance === 'slide' || (p.sprinting && speed >= 0.5)), dt, c.fov.ease)
      feel.right = right
      feel.up = up
      feel.back = back
      feel.roll = roll
      feel.fovRiseDeg = ((c.fov.rise * 180) / Math.PI) * smooth(sprintT)
    },
  }
  return feel
}

/** The feel of the camera, or null with MOTION.enabled false: then `cameraPose` is today's (the sim's aim plus the 0.6 degree kick, the fixed eye heights, no roll). */
export const makeFeel = (settings: { reducedShake: boolean }, footfall?: Footfall): CameraFeel | null => (MOTION.enabled ? createFeel(settings, footfall) : null)
