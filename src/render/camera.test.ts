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
