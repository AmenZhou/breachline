// First-person camera from the sim state (C3: yaw 0 faces -z, positive yaw turns left, pitch positive looks up).
import type * as THREE from 'three'
import type { Actor, SimEvent } from '../sim/state'
import { BODY, FEEDBACK } from '../sim/tuning'

export interface CameraPose {
  position: [number, number, number]
  yaw: number
  pitch: number
}

/** The view uses the aim angles, which hold the input angle plus the sim's recoil offset (C4), and the render-only kick. */
export function cameraPose(player: Pick<Actor, 'pos' | 'stance' | 'aimYaw' | 'aimPitch'>, kick = 0): CameraPose {
  const eye = player.stance === 'crouch' || player.stance === 'slide' ? BODY.eyeCrouch : BODY.eyeStand
  return { position: [player.pos[0], player.pos[1] + eye, player.pos[2]], yaw: player.aimYaw, pitch: player.aimPitch + kick }
}

export function applyCamera(camera: THREE.PerspectiveCamera, pose: CameraPose): void {
  camera.position.set(...pose.position)
  camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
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
