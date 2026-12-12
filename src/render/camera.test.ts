import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { BODY } from '../sim/tuning'
import { applyCamera, cameraPose, decayKick, onKickEvents } from './camera'
import { FEEDBACK } from '../sim/tuning'

function forward(yaw: number, pitch: number): Vector3 {
  const camera = new PerspectiveCamera()
  applyCamera(camera, cameraPose({ pos: [0, 0, 0], stance: 'stand', aimYaw: yaw, aimPitch: pitch }))
  return camera.getWorldDirection(new Vector3())
}

describe('first-person camera (C3 axes)', () => {
  it('yaw 0 faces -z (north)', () => {
    const f = forward(0, 0)
    expect(f.x).toBeCloseTo(0, 9)
    expect(f.z).toBeCloseTo(-1, 9)
  })
  it('a positive yaw turns left (toward -x) and a positive pitch looks up', () => {
    expect(forward(Math.PI / 2, 0).x).toBeCloseTo(-1, 9)
    expect(forward(0, 0.5).y).toBeGreaterThan(0)
  })
  it('the camera sits at eye height: 1.65 m standing, 1.05 m crouching or sliding', () => {
    expect(cameraPose({ pos: [3, 2, 4], stance: 'stand', aimYaw: 0, aimPitch: 0 }).position).toEqual([3, 2 + BODY.eyeStand, 4])
    expect(cameraPose({ pos: [0, 0, 0], stance: 'crouch', aimYaw: 0, aimPitch: 0 }).position[1]).toBe(BODY.eyeCrouch)
    expect(cameraPose({ pos: [0, 0, 0], stance: 'slide', aimYaw: 0, aimPitch: 0 }).position[1]).toBe(BODY.eyeCrouch)
  })
  it('the view follows the aim angles (recoil included), plus the kick on pitch only', () => {
    const pose = cameraPose({ pos: [0, 0, 0], stance: 'stand', aimYaw: 0.3, aimPitch: 0.2 }, 0.05)
    expect(pose.yaw).toBe(0.3)
    expect(pose.pitch).toBeCloseTo(0.25, 12)
  })
})

describe('camera kick (BL-27): render-only', () => {
  const shot = { type: 'shot' as const, tick: 1, actorId: 1, suppressed: false }
  const rad = (FEEDBACK.kickPitchDeg * Math.PI) / 180
  it("each of the player's shots kicks the camera up; another actor's shot does not", () => {
    const kick = { pitch: 0 }
    onKickEvents(kick, [shot, { ...shot, actorId: 2 }, shot], 1, false)
    expect(kick.pitch).toBeCloseTo(2 * rad, 12)
  })
  it('the kick recovers toward 0', () => {
    const kick = { pitch: rad }
    decayKick(kick, 0.1)
    expect(kick.pitch).toBeLessThan(rad)
    expect(kick.pitch).toBeGreaterThan(0)
    decayKick(kick, 5)
    expect(kick.pitch).toBeCloseTo(0, 6)
  })
  it('reduced shake scales only the kick', () => {
    const kick = { pitch: 0 }
    onKickEvents(kick, [shot], 1, true)
    expect(kick.pitch).toBeCloseTo(rad * FEEDBACK.reducedShakeScale, 12)
  })
})

// ---- BL-116: camera feel --------------------------------------------------------------------------------------------------------
import { adsFov, DEFAULT_SETTINGS, verticalFov } from '../settings'
import { createState, type SimEvent } from '../sim/state'
import { arena } from '../testing/helpers'
import { createFeel, dipOf, shakeAmount } from './camera'
import { MOTION } from './motion'

describe('camera feel (BL-116)', () => {
  const rad = (d: number): number => (d * Math.PI) / 180
  const deg = (r: number): number => (r * 180) / Math.PI
  const world = () => {
    const state = createState(arena(), { mode: 'tdm', difficulty: 'regular', seed: 1 })
    state.player.pos = [50, 0, 50]
    return state
  }
  const feelOf = (reduced = false) => createFeel({ reducedShake: reduced })
  /** Runs `n` frames of 1/60 s; the events are given on the first. */
  const run = (feel: ReturnType<typeof feelOf>, state: ReturnType<typeof world>, n: number, events: SimEvent[] = [], each: (i: number) => void = () => {}): void => {
    for (let i = 0; i < n; i++) {
      feel.update(state, i === 0 ? events : [], 1 / 60)
      each(i)
    }
  }
  const explosion = (d: number, tick = 1): SimEvent => ({ type: 'explosion', tick, actorId: 2, pos: [50, 1.65, 50 - d], weapon: 'petrel' })
  const hitOnPlayer = (tick = 1): SimEvent => ({ type: 'hit', tick, actorId: 2, targetId: 1, zone: 'body', damage: 20, pos: [50, 1, 50], weapon: 'kestrel' })

  it("for any bob, dip, roll, shake and FOV phase the camera's yaw and pitch equal the sim's aim plus the existing kick (within 1e-6); only position and roll differ", () => {
    const state = world()
    const feel = feelOf()
    const player = state.player
    let seen = 0
    for (let step = 0; step < 240; step++) {
      // a run that exercises everything: sprint, strafe, jump and land, a slide, an explosion and a hit
      player.aimYaw = 0.3 + step * 0.01
      player.aimPitch = Math.sin(step * 0.05) * 0.4
      player.vel = [step % 80 < 40 ? 6.5 : 4, step % 60 === 30 ? 6 : -1, -5]
      player.grounded = step % 60 > 10
      player.sprinting = step < 120
      player.stance = step > 150 && step < 190 ? 'slide' : 'stand'
      feel.update(state, step === 100 ? [explosion(3), hitOnPlayer()] : [], 1 / 60)
      const kick = 0.01 * Math.sin(step)
      const pose = cameraPose(player, kick, feel)
      expect(pose.yaw, `yaw ${step}`).toBeCloseTo(player.aimYaw, 6)
      expect(pose.pitch, `pitch ${step}`).toBeCloseTo(player.aimPitch + kick, 6)
      // the applied camera looks along the same direction whatever the roll: the view direction is the aim
      const camera = new PerspectiveCamera()
      applyCamera(camera, pose)
      const dir = camera.getWorldDirection(new Vector3())
      const want = new Vector3(-Math.sin(player.aimYaw) * Math.cos(player.aimPitch + kick), Math.sin(player.aimPitch + kick), -Math.cos(player.aimYaw) * Math.cos(player.aimPitch + kick))
      expect(dir.distanceTo(want), `view ${step}`).toBeLessThan(1e-6)
      if (Math.abs(pose.roll) > 1e-6 || Math.hypot(pose.position[0] - player.pos[0], pose.position[2] - player.pos[2]) > 1e-4) seen++
    }
    expect(seen).toBeGreaterThan(50) // the feel did move the camera, it never moved the direction
  })

  it('bob is zero while airborne and smaller in ADS and crouch; a landing dips the eye by 0 to 6 cm and returns within 0.2 s; roll is 0 in ADS; sprint FOV is the setting plus 3 to 5 degrees and ADS divides by the gun zoom as today', () => {
    const peakBob = (set: (s: ReturnType<typeof world>) => void): number => {
      const state = world()
      state.player.vel = [0, 0, -4.5]
      set(state)
      const feel = feelOf()
      let peak = 0
      run(feel, state, 180, [], () => (peak = Math.max(peak, Math.abs(feel.up))))
      return peak
    }
    const walk = peakBob(() => {})
    expect(walk).toBeGreaterThan(0.01)
    expect(walk).toBeLessThanOrEqual(0.02)
    expect(peakBob((s) => (s.player.grounded = false))).toBe(0)
    {
      // walking on the ground first (the phase runs), then into the air: the bob is 0 at once
      const state = world()
      state.player.vel = [0, 0, -4.5]
      const f = feelOf()
      run(f, state, 40)
      expect(Math.abs(f.up) + Math.abs(f.right)).toBeGreaterThan(0)
      state.player.grounded = false
      state.player.vel = [0, 2, -4.5]
      run(f, state, 1)
      expect(f.up).toBe(0)
      expect(f.right).toBe(0)
    }
    expect(peakBob((s) => ((s.player.ads = true), (s.player.adsT = 1)))).toBeLessThan(0.5 * walk)
    expect(peakBob((s) => (s.player.stance = 'crouch'))).toBeLessThan(0.75 * walk)
    // a landing: the eye drops and comes back within 0.2 s
    const state = world()
    const feel = feelOf()
    state.player.grounded = false
    state.player.vel = [0, -8, 0]
    run(feel, state, 3)
    state.player.grounded = true
    state.player.vel = [0, 0, 0]
    let low = 0
    let at = -1
    run(feel, state, 20, [], (i) => {
      low = Math.min(low, feel.up)
      if (at < 0 && i > 2 && Math.abs(feel.up) < 1e-9) at = (i + 1) / 60
    })
    expect(-low).toBeGreaterThan(0.05)
    expect(-low).toBeLessThanOrEqual(0.06 + 1e-9)
    expect(at).toBeGreaterThan(0)
    expect(at).toBeLessThanOrEqual(0.2 + 1 / 60)
    // roll is 0 in ADS even while strafing
    const strafe = world()
    strafe.player.vel = [4.5, 0, 0]
    strafe.player.ads = true
    strafe.player.adsT = 1
    const f2 = feelOf()
    run(f2, strafe, 60)
    expect(f2.roll).toBe(0)
    // sprint FOV: the setting plus 3 to 5 degrees; aimed, the zoom divides as today
    const sp = world()
    sp.player.sprinting = true
    sp.player.vel = [0, 0, -6.5]
    const f3 = feelOf()
    run(f3, sp, 20)
    expect(f3.fovRiseDeg).toBeGreaterThanOrEqual(3)
    expect(f3.fovRiseDeg).toBeLessThanOrEqual(5)
    expect(adsFov(DEFAULT_SETTINGS.fov + f3.fovRiseDeg, 1)).toBeCloseTo(DEFAULT_SETTINGS.fov + f3.fovRiseDeg, 9)
    expect(adsFov(DEFAULT_SETTINGS.fov, 3)).toBeCloseTo(DEFAULT_SETTINGS.fov / 3, 9) // aimed: the setting divided by the gun zoom, as today
    expect(verticalFov(DEFAULT_SETTINGS.fov + f3.fovRiseDeg, 16 / 9, 1)).toBeGreaterThan(verticalFov(DEFAULT_SETTINGS.fov, 16 / 9, 1))
    sp.player.ads = true
    sp.player.adsT = 1
    run(f3, sp, 20)
    expect(f3.fovRiseDeg).toBe(0)
  })

  it('the landing dip is 0 at a landing speed of 1.9 m/s, 3 cm at 4 m/s, 6 cm at 8 m/s and at 12 m/s (each within 0.2 cm), and 1.5 cm at 3 m/s', () => {
    expect(dipOf(1.9)).toBe(0)
    expect(Math.abs(dipOf(4) - 0.03)).toBeLessThanOrEqual(0.002)
    expect(Math.abs(dipOf(8) - 0.06)).toBeLessThanOrEqual(0.002)
    expect(Math.abs(dipOf(12) - 0.06)).toBeLessThanOrEqual(0.002)
    expect(Math.abs(dipOf(3) - 0.015)).toBeLessThanOrEqual(0.002)
    expect(dipOf(6)).toBeCloseTo(0.045, 9)
    // and the feel dips by it: the fall speed is the downward speed of the tick before the landing
    for (const [v, want] of [[1.9, 0], [4, 0.03], [8, 0.06], [12, 0.06]] as const) {
      const state = world()
      const feel = feelOf()
      state.player.grounded = false
      state.player.vel = [0, -v, 0]
      run(feel, state, 2)
      state.player.grounded = true
      state.player.vel = [0, 0, 0]
      feel.update(state, [], 0) // the landing frame itself, no time passed
      expect(Math.abs(-feel.up - want), `${v} m/s`).toBeLessThanOrEqual(0.002)
    }
  })

  it('roll into a strafe at walking speed is between 1 and 2 degrees, roll into a slide is 3 degrees (within 0.2), the roll is 0 in ADS, and the crosshair centre (the view direction) does not move', () => {
    const strafe = (v: number) => {
      const state = world()
      state.player.vel = [v, 0, 0] // yaw 0: +x is to the right
      const feel = feelOf()
      run(feel, state, 90)
      return { feel, state }
    }
    const right = strafe(4.5)
    expect(Math.abs(deg(right.feel.roll))).toBeGreaterThanOrEqual(1)
    expect(Math.abs(deg(right.feel.roll))).toBeLessThanOrEqual(2)
    const left = strafe(-4.5)
    expect(Math.sign(left.feel.roll)).toBe(-Math.sign(right.feel.roll)) // into the strafe, either way
    const slide = world()
    slide.player.stance = 'slide'
    slide.player.vel = [0, 0, -8]
    const f = feelOf()
    run(f, slide, 90)
    expect(Math.abs(Math.abs(deg(f.roll)) - 3)).toBeLessThanOrEqual(0.2)
    const ads = world()
    ads.player.vel = [4.5, 0, 0]
    ads.player.ads = true
    ads.player.adsT = 1
    const f2 = feelOf()
    run(f2, ads, 90)
    expect(f2.roll).toBe(0)
    // the view direction is the same with and without the roll
    const pose = cameraPose(right.state.player, 0, right.feel)
    const plain = cameraPose(right.state.player, 0)
    const [a, b] = [new PerspectiveCamera(), new PerspectiveCamera()]
    applyCamera(a, pose)
    applyCamera(b, plain)
    expect(a.getWorldDirection(new Vector3()).distanceTo(b.getWorldDirection(new Vector3()))).toBeLessThan(1e-9)
    expect(pose.roll).not.toBe(0)
  })

  it('an explosion shakes the camera by translation and roll only for 0.3 to 0.5 s: at 4 m the translation peak is 1.0 cm and the roll 0.5 degrees, at 8 m 0.5 cm and 0.25 degrees (each within 10 %), at 9 m nothing; with reducedShake true every effect is a quarter', () => {
    const shake = (d: number, reduced = false) => {
      const state = world()
      const feel = feelOf(reduced)
      let t = 0
      let rollPeak = 0
      let last = 0
      run(feel, state, 40, [explosion(d)], (i) => {
        t = Math.max(t, Math.hypot(feel.right, feel.up))
        rollPeak = Math.max(rollPeak, Math.abs(feel.roll))
        if (Math.hypot(feel.right, feel.up) > 1e-9 || Math.abs(feel.roll) > 1e-9) last = (i + 1) / 60
      })
      return { t, rollPeak, last }
    }
    const near = shake(4)
    expect(Math.abs(near.t / 0.01 - 1)).toBeLessThan(0.1)
    expect(Math.abs(deg(near.rollPeak) / 0.5 - 1)).toBeLessThan(0.1)
    const far = shake(8)
    expect(Math.abs(far.t / 0.005 - 1)).toBeLessThan(0.1)
    expect(Math.abs(deg(far.rollPeak) / 0.25 - 1)).toBeLessThan(0.1)
    expect(shake(9)).toEqual({ t: 0, rollPeak: 0, last: 0 })
    expect(near.last).toBeGreaterThanOrEqual(0.3)
    expect(near.last).toBeLessThanOrEqual(0.5 + 1 / 60)
    const quarter = shake(4, true)
    expect(Math.abs(quarter.t - 0.25 * near.t)).toBeLessThan(1e-9)
    expect(Math.abs(quarter.rollPeak - 0.25 * near.rollPeak)).toBeLessThan(1e-9)
    expect(shakeAmount(0.2)).toBe(1) // d is taken as at least 1 m
    expect(shakeAmount(8)).toBe(1 / 8)
    expect(shakeAmount(8.01)).toBe(0)
  })

  it('a hit on the player moves the camera 1.5 cm back and rolls it 1.5 degrees (within 10 %), both decaying within 0.25 s, while the camera\'s yaw and pitch are unchanged (within 1e-6); a hit on another actor does nothing', () => {
    const state = world()
    state.player.aimYaw = 0.7
    state.player.aimPitch = 0.2
    const feel = feelOf()
    let back = 0
    let roll = 0
    let end = 0
    run(feel, state, 30, [hitOnPlayer()], (i) => {
      back = Math.max(back, feel.back)
      roll = Math.max(roll, Math.abs(feel.roll))
      if (feel.back > 1e-9 || Math.abs(feel.roll) > 1e-9) end = (i + 1) / 60
      const pose = cameraPose(state.player, 0, feel)
      expect(pose.yaw).toBeCloseTo(0.7, 6)
      expect(pose.pitch).toBeCloseTo(0.2, 6)
    })
    expect(Math.abs(back / 0.015 - 1)).toBeLessThan(0.1)
    expect(Math.abs(deg(roll) / 1.5 - 1)).toBeLessThan(0.1)
    expect(end).toBeLessThanOrEqual(0.25 + 1 / 60)
    // back along the view direction: the position moved against the view direction
    const f2 = feelOf()
    f2.update(state, [hitOnPlayer()], 0)
    const moved = cameraPose(state.player, 0, f2)
    const still = cameraPose(state.player, 0)
    const dir = new Vector3(-Math.sin(0.7) * Math.cos(0.2), Math.sin(0.2), -Math.cos(0.7) * Math.cos(0.2))
    const delta = new Vector3(...moved.position).sub(new Vector3(...still.position))
    expect(delta.dot(dir)).toBeCloseTo(-0.015, 6)
    expect(delta.length()).toBeCloseTo(0.015, 6)
    const other = feelOf()
    run(other, state, 5, [{ ...hitOnPlayer(), targetId: 2 }])
    expect(other.back).toBe(0)
    expect(other.roll).toBe(0)
  })

  it('eight pellets of one shotgun shot in one tick are one hit kick: at most 1.5 cm back and 1.5 degrees of roll (code review 1 F2, BL-116 C6)', () => {
    const state = world()
    const feel = feelOf()
    feel.update(state, Array.from({ length: 8 }, () => hitOnPlayer(5)), 0)
    expect(feel.back).toBeLessThanOrEqual(0.015 + 1e-9)
    expect(Math.abs(deg(feel.roll))).toBeLessThanOrEqual(1.5 + 1e-9)
    const two = feelOf() // two different shooters are two kicks
    two.update(state, [hitOnPlayer(5), { ...hitOnPlayer(5), actorId: 3 }], 0)
    expect(two.back).toBeCloseTo(0.03, 9)
  })

  it('sliding gives the same FOV rise as sprinting: the setting plus 3 to 5 degrees, reached within 0.2 s and left within 0.2 s, and none while aiming', () => {
    const rise = (set: (s: ReturnType<typeof world>) => void, frames = 12) => {
      const state = world()
      set(state)
      const feel = feelOf()
      run(feel, state, frames)
      return feel.fovRiseDeg
    }
    const sprint = rise((s) => ((s.player.sprinting = true), (s.player.vel = [0, 0, -6.5])))
    const slide = rise((s) => ((s.player.stance = 'slide'), (s.player.vel = [0, 0, -8])))
    expect(slide).toBeCloseTo(sprint, 9)
    expect(sprint).toBeGreaterThanOrEqual(3)
    expect(sprint).toBeLessThanOrEqual(5)
    expect(rise((s) => ((s.player.sprinting = true), (s.player.vel = [0, 0, -6.5])), 1)).toBeLessThan(sprint) // eased
    expect(rise((s) => ((s.player.sprinting = true), (s.player.vel = [0, 0, -6.5]), (s.player.ads = true), (s.player.adsT = 1)))).toBe(0)
    // left within 0.2 s
    const state = world()
    state.player.sprinting = true
    state.player.vel = [0, 0, -6.5]
    const feel = feelOf()
    run(feel, state, 20)
    state.player.sprinting = false
    run(feel, state, 12)
    expect(feel.fovRiseDeg).toBe(0)
    // the horizontal FOV the camera uses is the setting plus the rise
    expect(MOTION.camera.fov.rise).toBeGreaterThan(rad(3) - 1e-9)
    expect(MOTION.camera.fov.rise).toBeLessThan(rad(5) + 1e-9)
  })

  it('the base eye height passed into cameraPose, before bob, landing dip and shake are added, is exactly 1.65 m standing and 1.05 m crouched in the same frame (no smoothing); the drawn eye differs from it only by the bob (1 to 2 cm), the dip (0 to 6 cm) and the shake and kick of C6', () => {
    const state = world()
    const feel = feelOf()
    state.player.vel = [0, 0, -4.5]
    let seenCrouch = false
    for (let i = 0; i < 120; i++) {
      state.player.stance = i % 40 < 20 ? 'stand' : 'crouch'
      feel.update(state, i === 60 ? [explosion(5), hitOnPlayer()] : [], 1 / 60)
      const pose = cameraPose(state.player, 0, feel)
      const base = state.player.stance === 'crouch' ? 1.05 : 1.65
      expect(pose.eye).toBe(base) // the same frame: no smoothing of the stance change
      seenCrouch ||= state.player.stance === 'crouch'
      const drawn = pose.position[1] - state.player.pos[1]
      // the vertical difference is the bob (at most 2 cm), the dip (at most 6 cm), the shake and the pull back along the view
      expect(Math.abs(drawn - base), `frame ${i}`).toBeLessThanOrEqual(0.02 + 0.06 + 0.04 / 5 + 0.015 + 1e-9)
    }
    expect(seenCrouch).toBe(true)
    expect(cameraPose(state.player, 0).position[1] - state.player.pos[1]).toBe(state.player.stance === 'crouch' ? 1.05 : 1.65)
  })

  it('every feel offset is a quarter with reducedShake true (bob, dip, roll, shake, kick)', () => {
    const peaks = (reduced: boolean) => {
      const state = world()
      const feel = feelOf(reduced)
      state.player.vel = [4.5, 0, -4.5]
      let up = 0
      let right = 0
      let roll = 0
      run(feel, state, 120, [explosion(4), hitOnPlayer()], () => {
        up = Math.max(up, Math.abs(feel.up))
        right = Math.max(right, Math.abs(feel.right))
        roll = Math.max(roll, Math.abs(feel.roll))
      })
      return { up, right, roll }
    }
    const full = peaks(false)
    const q = peaks(true)
    for (const k of ['up', 'right', 'roll'] as const) expect(Math.abs(q[k] - 0.25 * full[k]), k).toBeLessThan(1e-9)
  })
})
