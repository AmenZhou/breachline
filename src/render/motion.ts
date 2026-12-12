// The motion table of BL-114 to BL-116 and the shared stride (BL-115 S3). One table, every number pinned by a test; all are proposed starting values
// (nothing measured, the owner judges the feel at PLAYTEST). `enabled` false is the fallback of H6: today's static gun, fixed eye, `speed / 1.5` swing.
import type { GunClass } from './tokens'

const DEG = Math.PI / 180

const TABLE = {
  /** BL-115 S3: stride in metres of one swing cycle at a speed, linear between the two points and clamped outside them. */
  stride: { slow: 2.4, fast: 3.8, walk: 4.5, sprint: 6.5, old: 1.5 },
  /** G3: kick back (m) and pitch up (rad) per shot and the time (s) to return to within 10 %, by gun class (the first table of BL-114). */
  kick: {
    pistol: { back: 0.015, pitch: 1.5 * DEG, settle: 0.4 },
    smg: { back: 0.01, pitch: 0.8 * DEG, settle: 0.4 },
    rifle: { back: 0.015, pitch: 1.2 * DEG, settle: 0.4 },
    lmg: { back: 0.015, pitch: 1.0 * DEG, settle: 0.4 },
    marksman: { back: 0.02, pitch: 1.8 * DEG, settle: 0.4 },
    shotgun: { back: 0.03, pitch: 2.5 * DEG, settle: 0.6 },
    sniper: { back: 0.035, pitch: 3.0 * DEG, settle: 0.6 },
    launcher: { back: 0.04, pitch: 3.5 * DEG, settle: 0.6 },
  } as Record<GunClass, { back: number; pitch: number; settle: number }>,
  /** G2: the walking bob (metres, vertical peak and sideways peak, scaled by speed up to walking speed), its share left in ADS, the turn lag (seconds of turn rate, and the rate it follows), the breathing drift (radians, hertz) and the sniper's extra weight (times the lag). */
  bob: { y: 0.008, x: 0.005, ads: 0.3 },
  sway: { lagSec: 0.008, follow: 14, breath: 0.002, breathHz: 0.25, heavy: { sniper: 1.6 } as Partial<Record<GunClass, number>> },
  /** G4 to G6: sprint pose (down in m, pitch and roll in rad, ease s), reload (dip m, tilt rad, shake m at 0.3 and 0.75, slam m), switch (drop m, seconds each way). */
  sprint: { down: 0.04, pitch: 15 * DEG, roll: 20 * DEG, ease: 0.15 },
  reload: { dip: 0.06, tilt: 20 * DEG, shake: 0.008, slam: 0.015, at: [0.3, 0.75] as [number, number], ease: 0.15 },
  switch: { drop: 0.15, half: 0.2 },
  /** G7: the trigger is the muzzle distance plus `margin`; `span` is the wall depth over which the pose grows to its full size (pull back m, tilt up rad, drop m). */
  wall: { margin: 0.3, span: 0.45, back: 0.08, tilt: 72 * DEG, drop: 0.05 },
  /** G1: no vertex nearer to the camera than this at any class zoom in any pose. */
  near: 0.05,
  /** BL-116 camera: bob (m, vertical and sideways peaks), the shares left in ADS and crouch, landing dip (m at 4 m/s and at 8 m/s, zero below 2), roll (rad into a strafe and a slide), sprint FOV (rad), explosion shake and hit kick. */
  camera: {
    bob: { y: 0.015, x: 0.01, ads: 0.3, crouch: 0.5 },
    dip: { from: 2, mid: 4, high: 8, midM: 0.03, highM: 0.06, recover: 0.2 },
    roll: { strafe: 1.5 * DEG, slide: 3 * DEG, follow: 10 },
    fov: { rise: 4 * DEG, ease: 0.2 },
    shake: { translation: 0.04, roll: 2 * DEG, range: 8, seconds: 0.4 },
    hit: { back: 0.015, roll: 1.5 * DEG, seconds: 0.25 },
    eased: 0.25,
  },
} as const

/** The table plus the switch of H6: `enabled` false is today's static gun, fixed eye, `speed / 1.5` swing and no blob shadow (a code constant; the tests flip it). */
export const MOTION = { enabled: true as boolean, ...TABLE }

/** Stride of a swing cycle at a horizontal speed: 2.4 m up to 4.5 m/s, 3.8 m from 6.5 m/s, linear between (BL-115 S3). With MOTION off the old constant 1.5 m. */
export function stride(speed: number): number {
  const s = MOTION.stride
  if (!MOTION.enabled) return s.old
  return Math.min(s.fast, Math.max(s.slow, s.slow + ((s.fast - s.slow) / (s.sprint - s.walk)) * (speed - s.walk)))
}

/** The player's own footfall phase in swing cycles, advanced by the same stride; shared by the gun bob, the camera bob and (a copy of it) the sound. */
export interface Footfall {
  phase: number
  step(vel: [number, number, number], grounded: boolean, dtSec: number): void
}

export function createFootfall(): Footfall {
  return {
    phase: 0,
    step(vel, grounded, dtSec) {
      const speed = Math.hypot(vel[0], vel[2])
      if (grounded && speed >= 0.5) this.phase += (speed / stride(speed)) * dtSec
    },
  }
}

/** Smooth 0..1 ease of a 0..1 timer. */
export const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t))
  return k * k * (3 - 2 * k)
}

/** Moves a 0..1 timer toward `on` by `dt / seconds`. */
export const approach = (t: number, on: boolean, dt: number, seconds: number): number => Math.min(1, Math.max(0, t + (on ? dt : -dt) / seconds))
