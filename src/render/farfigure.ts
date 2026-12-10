// The far version of the soldier's body, arms, thighs and shins (BL-103): today's geometry, unchanged by the owner's decision D4 of 2026-12-09 (only the
// gun and the detail switch change beyond 15 m). Flat boxes in place of rounded ones, few segments, no headset detail, flaps, antenna, nose or strap.
// The far figure keeps the proportions, the hit box, the colours and team marks at least as large as the near ones. Built once per team (or side).
import * as THREE from 'three'
import type { Team } from '../sim/state'
import { ell, kbox, lathe, limbL, merge, paintMk } from './geo'
import { MK } from './surface'
import { GUN_MOUNT, NEUTRAL_TOKENS as N, TEAM_TOKENS } from './tokens'

const V3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z)
const W = 0xffffff // camo parts carry white: the tones come from the material's uniforms
const HELMET_DROP = -0.0115 // the helmet is moved down so that its top is at y 1.7966 (the prototype's is 1.808)
const HIP = 0.9
const SHOULDER_X = 0.165
const SHOULDER_Y = 1.47

/** The upper body in figure coordinates (feet at y 0, facing -z). */
export function farBody(team: Team): THREE.BufferGeometry {
  const ID = TEAM_TOKENS[team]
  const torso: [number, number][] = [[0.001, 0.84], [0.155, 0.9], [0.143, 1.06], [0.168, 1.25], [0.166, 1.4], [0.08, 1.49], [0.05, 1.5]]
  return merge([
    lathe(torso, 10, 1, 0.66, W, MK.camo), // shirt, elliptical section 0.66 as deep as wide
    ell(-0.155, 1.43, 0, 0.06, 0.055, 0.065, W, MK.camo, 8, 5), // shoulders (deltoids)
    ell(0.155, 1.43, 0, 0.06, 0.055, 0.065, W, MK.camo, 8, 5),
    lathe([[0.062, 1.5], [0.058, 1.53], [0.058, 1.59]], 8, 1, 1.05, N.balaclava, MK.fabric), // neck (starts at y 1.50 inside the collar, was 1.45: no balaclava cloth below 1.50, BL-98)
    lathe([[0.075, 1.44], [0.07, 1.49], [0.064, 1.5]], 8, 1, 1, W, MK.camo), // collar
    ell(0, 1.66, 0.006, 0.086, 0.108, 0.1, N.balaclava, MK.fabric, 10, 7), // head in a balaclava: no skin
    paintMk(new THREE.CylinderGeometry(0.097, 0.095, 0.04, 10, 1, true, Math.PI * 0.62, Math.PI * 0.76).scale(1, 1, 1.07).translate(0, 1.676, 0.004), N.lens, MK.lens), // wrap glasses
    paintMk(new THREE.SphereGeometry(0.127, 12, 6, 0, Math.PI * 2, 0, 1.5).scale(1, 0.93, 1.08).translate(0, 1.69 + HELMET_DROP, 0.008), W, MK.camo), // helmet shell in a camo cover
    // plate carrier: front and back plate bags, cummerbund, flat shoulder straps
    kbox([-0.135, 0.135, 1.03, 1.42, -0.168, -0.106, -0.05], N.coyote, MK.web),
    kbox([-0.135, 0.135, 1.03, 1.44, 0.1, 0.158], N.coyote, MK.web),
    paintMk(new THREE.CylinderGeometry(0.168, 0.165, 0.19, 12, 1, true).scale(1, 1, 0.72).translate(0, 1.115, 0), N.coyote, MK.web),
    ...[-1, 1].map((s) => kbox([s * 0.065, s * 0.13, 1.45, 1.475, -0.12, 0.12], N.coyote, MK.web)),
    // team marks: chest patch on the front, back panel on the hydration pack; the far panel is 2 mm larger each way (its flat box has no bevel faces to match the near one)
    kbox([-0.11, 0.11, 1.26, 1.4, -0.19, -0.16, -0.06], ID, MK.fabric),
    kbox([-0.112, 0.112, 1.248, 1.392, 0.224, 0.2325], ID, MK.fabric),
    // front: three magazine pouches, radio pouch on the left, first-aid pouch on the right
    ...[-0.088, 0, 0.088].map((x) => kbox([x - 0.04, x + 0.04, 1.09, 1.24, -0.212, -0.162], N.coyote, MK.web)),
    kbox([-0.2, -0.152, 1.08, 1.27, -0.035, 0.055], N.coyote, MK.web),
    kbox([0.152, 0.2, 1.08, 1.22, -0.03, 0.05], N.coyote, MK.web),
    // belt, butt pack (ends at z 0.15), hydration pack
    paintMk(new THREE.CylinderGeometry(0.16, 0.158, 0.05, 12, 1, true).scale(1, 1, 0.7).translate(0, 0.975, 0), N.black, MK.web),
    kbox([-0.09, 0.09, 0.9, 1.04, 0.1, 0.15], N.coyote, MK.web),
    kbox([-0.11, 0.11, 1.12, 1.42, 0.152, 0.225], N.coyote, MK.web),
  ])
}

/** A gun mount as a matrix, hip-local: the arms are baked for it. */
function mountMatrix(m: { pos: [number, number, number]; pitch: number; yaw: number }): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(m.pitch, m.yaw, 0, 'YXZ'))
  return new THREE.Matrix4().compose(V3(...m.pos), q, V3(1, 1, 1))
}

/** Two-bone arm: the elbow of the chain from the shoulder (origin) to `t`, bent towards `pole`. */
function elbowOf(t: THREE.Vector3, pole: THREE.Vector3, upper: number, fore: number): THREE.Vector3 {
  const d = Math.min(t.length(), upper + fore - 0.002)
  const dir = t.clone().normalize()
  const cosA = (upper * upper + d * d - fore * fore) / (2 * upper * d)
  const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize()
  return dir.multiplyScalar(upper * cosA).add(perp.multiplyScalar(upper * Math.sqrt(Math.max(0, 1 - cosA * cosA))))
}

/** A gloved hand: a palm along `dir` from the wrist and a bar of fingers. */
function gloveAt(wrist: THREE.Vector3, dir: THREE.Vector3): THREE.BufferGeometry[] {
  const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), dir.clone().normalize())
  const place = (g: THREE.BufferGeometry): THREE.BufferGeometry => paintMk(g.applyQuaternion(q).translate(wrist.x, wrist.y, wrist.z), N.gloves, MK.leather) // gloves and boots are leather since BL-104 / BL-107 (the shape is today's)
  return [place(new THREE.BoxGeometry(0.075, 0.09, 0.034).translate(0, 0.05, 0)), place(new THREE.BoxGeometry(0.08, 0.036, 0.036).translate(0, 0.088, -0.02))]
}

/** Pole of the right elbow: the prototype's (0.7, -1, 0.35) flares the elbow to x 0.257, so the shoulder extent is 0.472; baked in until it is at most 0.44. */
const POLE_R = V3(0.1, -1, 0.35)

/** One baked arm in shoulder-pivot coordinates (`sx` +1 for the right arm): camo sleeve with a team armband, elbow pad, forearm, glove on the rifle. */
export function farArm(team: Team, sx: 1 | -1): THREE.BufferGeometry {
  const UPPER = 0.3
  const FORE = 0.27
  const gm = mountMatrix(GUN_MOUNT.rifle)
  const shoulder = V3(sx * SHOULDER_X, SHOULDER_Y - HIP, 0)
  // right hand on the pistol grip, left hand under the handguard (gun frame of the prototype rifle), the wrist 0.06 m behind the hand centre
  const handGun = sx > 0 ? V3(0, -0.095, -0.225) : V3(0, -0.05, -0.41)
  const hand = handGun.applyMatrix4(gm).sub(shoulder)
  const pole = sx > 0 ? POLE_R : V3(sx * 0.7, -1, 0.35)
  const wristT = hand.clone().sub(hand.clone().normalize().multiplyScalar(0.06))
  const s = V3(-sx * 0.012, 0, 0)
  const e = elbowOf(wristT, pole, UPPER, FORE)
  const w = e.clone().add(wristT.clone().sub(e).normalize().multiplyScalar(FORE))
  const dirHand = hand.clone().sub(w).normalize()
  return merge([
    limbL(s, e, [[0, 0.056], [1, 0.044]], W, MK.camo, 6),
    limbL(s.clone().lerp(e, 0.265), s.clone().lerp(e, 0.53), [[0, 0.07], [1, 0.069]], TEAM_TOKENS[team], MK.fabric, 6), // armband, about 0.08 m long
    ell(e.x, e.y, e.z, 0.044, 0.044, 0.044, N.ranger, MK.poly, 6, 4), // elbow pad
    limbL(e, w, [[0, 0.046], [1, 0.036]], W, MK.camo, 6),
    ...gloveAt(w, dirHand),
  ])
}

/** Thigh in hip-pivot coordinates: tapered, ends at the hip pivot, the cargo pocket as one box. */
export function farThigh(sx: 1 | -1): THREE.BufferGeometry {
  return merge([
    lathe([[0.001, -0.455], [0.068, -0.45], [0.082, -0.3], [0.096, -0.04], [0.095, 0], [0.001, 0]], 8, 1, 0.95, W, MK.camo),
    kbox([sx * 0.06, sx * 0.104, -0.31, -0.15, -0.055, 0.055], W, MK.camo),
  ])
}

/** Shin and boot in knee-pivot coordinates (knee to sole 0.46): trousers bloused into a boot, knee pad, sole. */
export function farShin(): THREE.BufferGeometry {
  return merge([
    lathe([[0.001, -0.3], [0.066, -0.29], [0.062, -0.17], [0.071, 0], [0.001, 0.012]], 8, 1, 1, W, MK.camo),
    kbox([-0.048, 0.048, -0.09, 0.0, -0.085, -0.05, 0.15], N.ranger, MK.poly),
    lathe([[0.001, -0.44], [0.05, -0.44], [0.052, -0.36], [0.05, -0.29], [0.001, -0.28]], 8, 1, 1.05, N.boots, MK.leather),
    kbox([-0.048, 0.048, -0.44, -0.37, -0.19, 0.05], N.boots, MK.leather),
    kbox([-0.049, 0.049, -0.46, -0.435, -0.195, 0.055], N.sole, MK.poly),
  ])
}
