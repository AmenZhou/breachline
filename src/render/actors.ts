// Soldiers as real-looking figures in plain sand gear with the team colour on two armbands, a chest patch and a back panel (BL-98, BL-103,
// BL-104, BL-88, BL-31, BL-40). Reads state only; the swing phase of each figure lives here, not in the sim. Eight meshes per figure:
// body, armL, armR, thighL, thighR, shinL, shinR, gun, on plain pivot groups (hips, knees, shoulders), with ONE patched standard material per
// figure (surface.ts) so the death fade (BL-40) works. Each part has a near geometry (soldier.ts, the round-3 soldier) and a far one (farfigure.ts,
// today's, BL-103); a figure swaps between them by its distance from the player. A dead soldier falls over and fades out; no blood, no pieces.
// Drawing only: the hit box and zones are the sim's.
import * as THREE from 'three'
import { bodyAlpha, fallProgress } from '../sim/selectors'
import type { Actor, SimState, Team } from '../sim/state'
import { TICK_RATE } from '../sim/tuning'
import { farArm, farBody, farShin, farThigh } from './farfigure'
import { type GunLod, gunClassOf, gunGeometry } from './guns'
import { nearArm, nearBody, nearShin, nearThigh } from './soldier'
import { detailUniform, figureMaterial } from './surface'
import { GUN_MOUNT, NEUTRAL_TOKENS, TEAM_TOKENS } from './tokens'
import type { FigureDetail } from './world'

export { GUN_MOUNT, NEUTRAL_TOKENS, TEAM_TOKENS }

export type Pose = 'idle' | 'walk' | 'sprint' | 'crouch' | 'dead'
export type Lod = GunLod

const WALK_SPEED = 0.5 // m/s from which a figure walks
const STRIDE = 1.5 // m per swing cycle
const HIP = 0.9 // hip height standing; the upper body pivots here
const THIGH = 0.44 // hip to knee
const SHOULDER_X = 0.165
const SHOULDER_Y = 1.47

/** Switch distances of the far version (BL-103): near below 14.5 m, far above 15.5 m, a new figure near at 15 m or less. */
const LOD_NEAR_BELOW = 14.5
const LOD_FAR_ABOVE = 15.5
const LOD_START = 15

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

// ---- geometry, built once per team (or side) and level of detail and shared by every figure ---------------------------------------

const cached = <K, V>(m: Map<K, V>, k: K, make: () => V): V => m.get(k) ?? (m.set(k, make()), m.get(k)!)
const bodies = new Map<string, THREE.BufferGeometry>()
const arms = new Map<string, THREE.BufferGeometry>()
const thighs = new Map<string, THREE.BufferGeometry>()
const shins = new Map<string, THREE.BufferGeometry>()
const geo = {
  body: (t: Team, l: Lod) => cached(bodies, `${t}${l}`, () => (l === 'near' ? nearBody(t) : farBody(t))),
  arm: (t: Team, sx: 1 | -1, l: Lod) => cached(arms, `${t}${sx}${l}`, () => (l === 'near' ? nearArm(t, sx) : farArm(t, sx))),
  thigh: (sx: 1 | -1, l: Lod) => cached(thighs, `${sx}${l}`, () => (l === 'near' ? nearThigh(sx) : farThigh(sx))),
  // left and right shins are separate cached copies (BL-98 asks for them): the near ones are built mirrored by their vertices, the far ones are one shape
  shin: (sx: 1 | -1, l: Lod) => cached(shins, `${sx}${l}`, () => (l === 'near' ? nearShin(sx) : farShin())),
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
  material: THREE.MeshStandardMaterial
  detail: FigureDetail | null
  team: Team
  lod: Lod
  wasAlive: boolean
}

export interface ActorViews {
  group: THREE.Group
  /** Advances each figure's swing phase by `dtSec` (default 0) and poses every figure from `state`. */
  update(state: SimState, dtSec?: number): void
  /** Swing phase of an actor in cycles (0 for an actor never seen walking). */
  swingPhase(id: number): number
  /** Puts a new environment map on every figure material (after a lost WebGL context, BL-104). */
  setEnvMap(envMap: THREE.Texture | null): void
}

/** The geometries of the seven body parts at a level of detail; the gun is set every update. */
function setLod(v: View, lod: Lod): void {
  v.lod = lod
  const set: [PartName, THREE.BufferGeometry][] = [
    ['body', geo.body(v.team, lod)],
    ['armL', geo.arm(v.team, -1, lod)],
    ['armR', geo.arm(v.team, 1, lod)],
    ['thighL', geo.thigh(-1, lod)],
    ['thighR', geo.thigh(1, lod)],
    ['shinL', geo.shin(-1, lod)],
    ['shinR', geo.shin(1, lod)],
  ]
  for (const [name, g] of set) v.parts[name].geometry = g
  for (const m of Object.values(v.parts)) m.userData.lod = lod
  detailUniform(v.material).value = lod === 'near' && v.detail !== null ? 1 : 0 // the detail normals are drawn on near figures only (BL-107)
}

function create(id: number, team: Team, lod: Lod, envMap: THREE.Texture | null, detail: FigureDetail | null): View {
  const material = figureMaterial(team, envMap, detail)
  const mesh = (name: PartName): THREE.Mesh => {
    const o = new THREE.Mesh(new THREE.BufferGeometry(), material)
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
    body: mesh('body'),
    armL: mesh('armL'),
    armR: mesh('armR'),
    thighL: mesh('thighL'),
    thighR: mesh('thighR'),
    shinL: mesh('shinL'),
    shinR: mesh('shinR'),
    gun: mesh('gun'),
  }
  // the upper group's origin is the hip; the body geometry is in figure coordinates, so it is moved down by the hip height
  parts.body.position.y = -HIP
  parts.gun.rotation.order = 'YXZ'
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
  const v: View = { root, tilt, rig, upper, hip, knee, shoulder, parts, material, detail, team, lod, wasAlive: true }
  setLod(v, lod)
  return v
}

/** Knee bend (rad, never below 0) of a leg whose swing sine is `s`: a small bend while it is forward, a big one while it is back. */
function kneeBend(s: number, back: number): number {
  return s >= 0 ? KNEE_FRONT.base + KNEE_FRONT.gain * s : back * -s
}

export function createActorViews(envMap: THREE.Texture | null = null, detail: FigureDetail | null = null): ActorViews {
  const group = new THREE.Group()
  const views = new Map<number, View>()
  const phases = new Map<number, number>()
  let env = envMap

  return {
    group,
    swingPhase: (id) => phases.get(id) ?? 0,
    setEnvMap(map) {
      env = map
      for (const v of views.values()) v.material.envMap = map
    },
    update(state, dtSec = 0) {
      for (const a of state.bots) {
        // level of detail (BL-103): the 3D distance from the player, always measured from `state.player.pos`
        const dist = Math.hypot(a.pos[0] - state.player.pos[0], a.pos[1] - state.player.pos[1], a.pos[2] - state.player.pos[2])
        let v = views.get(a.id)
        if (!v) {
          v = create(a.id, a.team, dist <= LOD_START ? 'near' : 'far', env, detail)
          views.set(a.id, v)
          group.add(v.root)
        } else if (a.alive) {
          // a figure that was dead picks its level fresh (the start rule); a living one keeps it between 14.5 and 15.5 m; a dead one keeps the level it died with
          const level: Lod = !v.wasAlive ? (dist <= LOD_START ? 'near' : 'far') : dist > LOD_FAR_ABOVE ? 'far' : dist < LOD_NEAR_BELOW ? 'near' : v.lod
          if (level !== v.lod) setLod(v, level)
        }
        v.wasAlive = a.alive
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
        const gun = v.parts.gun
        if (gun.userData.gunClass !== gunClass || gun.userData.gunLod !== v.lod) { // only when the class or the level changed
          const mount = GUN_MOUNT[gunClass]
          gun.userData.gunClass = gunClass
          gun.userData.gunLod = v.lod
          gun.geometry = gunGeometry(gunClass, v.lod)
          gun.position.set(...mount.pos)
          gun.rotation.set(mount.pitch, mount.yaw, 0, 'YXZ')
        }
      }
    },
  }
}
