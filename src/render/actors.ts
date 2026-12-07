// Soldiers as blocky, detailed humanoid figures in team colours (BL-98, BL-88, BL-31, BL-40). Reads state only; the swing phase
// of each figure lives here, not in the sim. Eight meshes per figure: body, armL, armR, thighL, thighR, shinL, shinR, gun, on
// plain pivot groups (hips, knees, shoulders), with ONE vertex-coloured material per figure so the death fade (BL-40) works.
// A dead soldier falls over and fades out; no blood, no pieces. Drawing only: the hit box and zones are the sim's.
import * as THREE from 'three'
import { bodyAlpha, fallProgress } from '../sim/selectors'
import type { Actor, SimState, Team } from '../sim/state'
import { TICK_RATE } from '../sim/tuning'
import { box, frustum, limb, merge, paint } from './geo'
import { GUN_TOKENS, gunClassOf, gunGeometry } from './guns'

/** Team colour tokens (BL-73): Meridian blue-grey, Ashfall orange. On the vest and both sleeves only. */
export const TEAM_TOKENS: Record<Team, number> = { A: 0x5b8db8, B: 0xd9822b }
/** Neutral colour tokens (BL-102 lifted; the owner may change them at PLAYTEST). Helmet, boots, gloves, gear and gun carry no team colour. */
export const NEUTRAL_TOKENS = { trousers: 0x555d63, helmet: 0x5f6a58, gear: 0x434a50, boots: 0x3a4146, gloves: 0x7a6e5a, visor: 0x101820, gun: GUN_TOKENS.body } as const
const N = NEUTRAL_TOKENS

export type Pose = 'idle' | 'walk' | 'sprint' | 'crouch' | 'dead'

const WALK_SPEED = 0.5 // m/s from which a figure walks
const STRIDE = 1.5 // m per swing cycle
const HIP = 0.9 // hip height standing; the upper body pivots here
const THIGH = 0.44 // hip to knee
const SHOULDER_X = 0.165
const SHOULDER_Y = 1.47
const GUN_AT: [number, number, number] = [0, 0.2, -0.05] // hip-local (figure y 1.10), BL-99

const CROUCH_DROP = 0.45 // rig lowered, hip at y 0.45
const CROUCH_BACK = 0.2 // the crouched figure sits back
const CROUCH_LEAN = 0.58 // upper body leans forward, towards -z (rad); a positive x rotation would tip it backwards
const CROUCH_HUNCH = 0.07 // the leaning upper body sits this much further back
const CROUCH_THIGH = (62 * Math.PI) / 180 // each thigh turns forward from the vertical
const CROUCH_KNEE = (120 * Math.PI) / 180 // knee bend: the shin is 58 degrees back from the vertical
const WALK = { thigh: 0.61, back: 0.7 } // thigh swing and the back-swinging knee bend (rad)
const SPRINT = { thigh: 0.87, back: 1.22, lean: 0.17 }
const KNEE_FRONT = { base: 0.09, gain: 0.17 } // forward knee bend 0.09 + 0.17 s

/** The pose name is a pure function of the actor (BL-88, BL-98): first match wins. */
export function actorPose(a: Actor): Pose {
  if (!a.alive) return 'dead'
  if (a.stance === 'crouch' || a.stance === 'slide') return 'crouch'
  const fast = Math.hypot(a.vel[0], a.vel[2]) >= WALK_SPEED
  if (fast && a.sprinting) return 'sprint'
  return fast ? 'walk' : 'idle'
}

// ---- geometry, built once and shared by every figure ------------------------------------------------------------------

const cached = <K, V>(m: Map<K, V>, k: K, make: () => V): V => m.get(k) ?? (m.set(k, make()), m.get(k)!)

/** Helmet, visor, neck, vest, pouches, belt, pelvis and backpack in figure coordinates (feet at y 0, facing -z). */
function bodyGeometry(team: Team): THREE.BufferGeometry {
  const T = TEAM_TOKENS[team]
  const helmet = new THREE.SphereGeometry(0.125, 8, 6).scale(1, 1, 1.08).translate(0, 1.675, 0) // 80 triangles, 0.25 x 0.25 x 0.27
  return merge([
    paint(helmet, N.helmet),
    box([-0.11, 0.11, 1.64, 1.68, -0.135, -0.175], N.helmet), // front brim, 0.04 m beyond the shell
    box([-0.1, 0.1, 1.59, 1.64, -0.1, -0.15], N.visor), // dark visor strip under the brim: the face direction cue
    box([-0.045, 0.045, 1.47, 1.56, -0.04, 0.04], N.helmet), // neck
    frustum(0.28, 0.24, 0.23, 0.22, 1.01, 1.47, 0, 0, T), // vest
    box([-0.07, 0.07, 1.47, 1.51, -0.06, 0.06], T), // collar
    box([-0.17, -0.09, 1.46, 1.5, -0.07, 0.07], T), // shoulder pads
    box([0.09, 0.17, 1.46, 1.5, -0.07, 0.07], T),
    box([-0.11, 0.11, 1.0, 1.46, 0.12, 0.14], T), // back plate
    box([-0.12, -0.02, 1.12, 1.27, -0.12, -0.17], N.gear), // two magazine pouches
    box([0.02, 0.12, 1.12, 1.27, -0.12, -0.17], N.gear),
    box([0.04, 0.18, 0.94, 1.12, -0.1, -0.15], N.gear), // flap pouch on the belt
    box([-0.16, 0.16, 0.9, 1.04, -0.1, 0.1], N.gear), // belt and pelvis
    box([-0.15, 0.15, 1.05, 1.4, 0.12, 0.26], N.gear), // backpack
  ])
}

/**
 * One baked arm, in coordinates of the shoulder pivot: upper arm 0.30 to the elbow, forearm 0.27, glove 0.12 beyond it. The
 * elbow is fixed (interior angle about 95 degrees) and the glove ends at the gun. `sx` is +1 for the right arm.
 */
function armGeometry(team: Team, sx: 1 | -1): THREE.BufferGeometry {
  const T = TEAM_TOKENS[team]
  const tip = new THREE.Vector3(-0.095, -0.47, -0.2) // aim of the forearm, right arm; the two gloves end at |x| 0.07
  // The elbow is just inside the shoulder line (x -0.02, the shoulder start is at -0.012, so the sleeves stay inside the 0.42 m shoulder width), 0.30 from the
  // shoulder and 0.39 from the aim: the lower of the two points where a circle round the shoulder meets the sphere round the tip.
  const ex = -0.02
  const r1 = Math.sqrt(0.3 * 0.3 - ex * ex)
  const m2 = r1 * r1 - (0.39 * 0.39 - (ex - tip.x) ** 2) + tip.y * tip.y + tip.z * tip.z
  const spread = Math.acos(m2 / (2 * r1 * Math.hypot(tip.y, tip.z)))
  const base = Math.atan2(tip.z, tip.y)
  const at = (f: number): THREE.Vector3 => new THREE.Vector3(ex, r1 * Math.cos(f), r1 * Math.sin(f))
  const elbow = [at(base + spread), at(base - spread)].sort((u, v) => u.y - v.y)[0]!
  const fore = tip.clone().sub(elbow).normalize()
  const wrist = elbow.clone().add(fore.clone().multiplyScalar(0.27))
  const glove = wrist.clone().add(fore.clone().add(new THREE.Vector3(0, -0.5, 0)).normalize().multiplyScalar(0.12)) // the hand tilts down over the grip
  const mirror = (v: THREE.Vector3): THREE.Vector3 => new THREE.Vector3(v.x * sx, v.y, v.z) // mirror by building the points, never by a negative scale
  const [s, e, w, t] = [mirror(new THREE.Vector3(-0.012, 0, 0)), mirror(elbow), mirror(wrist), mirror(glove)]
  return merge([
    limb(s, e, 0.08, 0.085, T), // upper arm (sleeve)
    limb(e, w, 0.075, 0.075, T), // forearm (sleeve)
    limb(w, t, 0.085, 0.07, N.gloves), // glove
    box([e.x - 0.04, e.x + 0.04, e.y - 0.04, e.y + 0.04, e.z - 0.04, e.z + 0.04], T), // elbow pad (sleeve)
  ])
}

/** Thigh in hip-pivot coordinates (hip to knee 0.44, 0.18 wide x 0.16 deep) with a pocket 0.04 proud on the outside. */
function thighGeometry(sx: 1 | -1): THREE.BufferGeometry {
  return merge([box([-0.09, 0.09, -THIGH, 0, -0.08, 0.08], N.trousers), box([sx * 0.09, sx * 0.13, -0.26, -0.08, -0.05, 0.05], N.trousers)])
}

/** Shin and boot in knee-pivot coordinates (knee to sole 0.46): shaft, knee pad, boot 0.28 long (0.20 ahead of the ankle), sole, toe cap. */
function shinGeometry(): THREE.BufferGeometry {
  return merge([
    frustum(0.14, 0.14, 0.13, 0.13, -0.3, 0, 0, 0, N.trousers),
    box([-0.05, 0.05, -0.09, 0.01, -0.07, -0.09], N.trousers), // knee pad, 0.02 proud
    box([-0.05, 0.05, -0.43, -0.26, -0.2, 0.08], N.boots), // boot
    box([-0.05, 0.05, -0.46, -0.43, -0.2, 0.08], N.boots), // sole
    box([-0.055, 0.055, -0.43, -0.35, -0.2, -0.13], N.boots), // toe cap
  ])
}

const bodies = new Map<Team, THREE.BufferGeometry>()
const arms = new Map<string, THREE.BufferGeometry>()
const thighs = new Map<number, THREE.BufferGeometry>()
const shins = new Map<number, THREE.BufferGeometry>()
const geo = {
  body: (t: Team) => cached(bodies, t, () => bodyGeometry(t)),
  arm: (t: Team, sx: 1 | -1) => cached(arms, `${t}${sx}`, () => armGeometry(t, sx)),
  thigh: (sx: 1 | -1) => cached(thighs, sx, () => thighGeometry(sx)),
  shin: (sx: 1 | -1) => cached(shins, sx, shinGeometry),
}

// ---- views ---------------------------------------------------------------------------------------------------------------

type PartName = 'body' | 'armL' | 'armR' | 'thighL' | 'thighR' | 'shinL' | 'shinR' | 'gun'

interface View {
  root: THREE.Group // position and yaw
  tilt: THREE.Group // falls over around the feet
  rig: THREE.Group // crouch: lowered and set back
  upper: THREE.Group // everything above the hip: leans
  hip: [THREE.Group, THREE.Group] // left, right
  knee: [THREE.Group, THREE.Group]
  shoulder: [THREE.Group, THREE.Group]
  parts: Record<PartName, THREE.Mesh>
  material: THREE.MeshLambertMaterial
}

export interface ActorViews {
  group: THREE.Group
  /** Advances each figure's swing phase by `dtSec` (default 0) and poses every figure from `state`. */
  update(state: SimState, dtSec?: number): void
  /** Swing phase of an actor in cycles (0 for an actor never seen walking). */
  swingPhase(id: number): number
}

function create(id: number, team: Team): View {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true })
  const mesh = (name: PartName, g: THREE.BufferGeometry): THREE.Mesh => {
    const o = new THREE.Mesh(g, material)
    o.name = name
    return o
  }
  const pivot = (name: string, x: number, y: number, z = 0): THREE.Group => {
    const g = new THREE.Group()
    g.name = name
    g.position.set(x, y, z)
    return g
  }
  const parts: Record<PartName, THREE.Mesh> = {
    body: mesh('body', geo.body(team)),
    armL: mesh('armL', geo.arm(team, -1)),
    armR: mesh('armR', geo.arm(team, 1)),
    thighL: mesh('thighL', geo.thigh(-1)),
    thighR: mesh('thighR', geo.thigh(1)),
    shinL: mesh('shinL', geo.shin(-1)),
    shinR: mesh('shinR', geo.shin(1)),
    gun: mesh('gun', gunGeometry('rifle')),
  }
  // the upper group's origin is the hip; the body geometry is in figure coordinates, so it is moved down by the hip height
  parts.body.position.y = -HIP
  parts.gun.position.set(...GUN_AT)
  const shoulder: View['shoulder'] = [pivot('shoulderL', -SHOULDER_X, SHOULDER_Y - HIP), pivot('shoulderR', SHOULDER_X, SHOULDER_Y - HIP)]
  shoulder[0].add(parts.armL)
  shoulder[1].add(parts.armR)
  const upper = new THREE.Group()
  upper.name = 'upper'
  upper.position.y = HIP
  upper.add(parts.body, ...shoulder, parts.gun)
  const hip: View['hip'] = [pivot('hipL', -0.09, HIP), pivot('hipR', 0.09, HIP)]
  const knee: View['knee'] = [pivot('kneeL', 0, -THIGH), pivot('kneeR', 0, -THIGH)]
  hip[0].add(parts.thighL, knee[0])
  hip[1].add(parts.thighR, knee[1])
  knee[0].add(parts.shinL)
  knee[1].add(parts.shinR)
  const rig = new THREE.Group()
  rig.name = 'rig'
  rig.add(upper, ...hip)
  const tilt = new THREE.Group()
  tilt.add(rig)
  const root = new THREE.Group()
  root.add(tilt)
  root.userData.actorId = id
  return { root, tilt, rig, upper, hip, knee, shoulder, parts, material }
}

/** Knee bend (rad, never below 0) of a leg whose swing sine is `s`: a small bend while it is forward, a big one while it is back. */
function kneeBend(s: number, back: number): number {
  return s >= 0 ? KNEE_FRONT.base + KNEE_FRONT.gain * s : back * -s
}

export function createActorViews(): ActorViews {
  const group = new THREE.Group()
  const views = new Map<number, View>()
  const phases = new Map<number, number>()

  return {
    group,
    swingPhase: (id) => phases.get(id) ?? 0,
    update(state, dtSec = 0) {
      for (const a of state.bots) {
        let v = views.get(a.id)
        if (!v) {
          v = create(a.id, a.team)
          views.set(a.id, v)
          group.add(v.root)
        }
        const alpha = bodyAlpha(state, a.id)
        v.root.visible = alpha > 0
        if (alpha <= 0) continue
        v.material.opacity = alpha
        if (v.material.transparent !== alpha < 1) {
          v.material.transparent = alpha < 1
          v.material.needsUpdate = true // three keeps the OPAQUE program (alpha forced to 1) until the material version changes
        }
        const pose = actorPose(a)
        const speed = Math.hypot(a.vel[0], a.vel[2])
        if (pose === 'walk' || pose === 'sprint') phases.set(a.id, (phases.get(a.id) ?? 0) + (speed / STRIDE) * dtSec)
        const s = Math.sin(2 * Math.PI * (phases.get(a.id) ?? 0)) // the left leg's swing sine; the right leg is -s
        const sway = Math.sin((state.tick / TICK_RATE) * 1.6) // breathing and shoulder sway read the tick, not the phase

        v.root.position.set(a.pos[0], a.pos[1], a.pos[2])
        v.root.rotation.y = a.yaw // yaw 0 faces -z and positive turns left, as in three.js
        v.tilt.rotation.z = fallProgress(state, a.id) * (Math.PI / 2)

        const crouch = pose === 'crouch'
        v.rig.position.set(0, crouch ? -CROUCH_DROP : 0, crouch ? CROUCH_BACK : 0)
        v.upper.position.z = crouch ? CROUCH_HUNCH : 0
        v.upper.rotation.x = crouch ? -CROUCH_LEAN : pose === 'sprint' ? -SPRINT.lean : pose === 'idle' ? 0.012 * sway : 0
        const swing = pose === 'sprint' ? SPRINT : WALK
        for (const [i, sign] of [[0, 1], [1, -1]] as const) {
          const si = s * sign
          const moving = pose === 'walk' || pose === 'sprint'
          v.hip[i].rotation.x = crouch ? CROUCH_THIGH : moving ? swing.thigh * si : 0
          v.knee[i].rotation.x = crouch ? -CROUCH_KNEE : moving ? -kneeBend(si, swing.back) : 0
          v.shoulder[i].rotation.x = 0.02 * sway // the baked arms hold the gun and only sway
        }

        const gunClass = gunClassOf(a.weapon)
        v.parts.gun.userData.gunClass = gunClass
        v.parts.gun.geometry = gunGeometry(gunClass)
      }
    },
  }
}
