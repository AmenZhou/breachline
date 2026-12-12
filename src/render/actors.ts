// Soldiers as real-looking figures in plain sand gear with the team colour on two armbands, a chest patch and a back panel (BL-98, BL-103,
// BL-104, BL-88, BL-31, BL-40). Reads state only; the swing phase of each figure lives here, not in the sim. Eight meshes per figure:
// body, armL, armR, thighL, thighR, shinL, shinR, gun, on plain pivot groups (hips, knees, shoulders), with ONE patched standard material per
// figure (surface.ts) so the death fade (BL-40) works. Each part has a near geometry (soldier.ts, the round-3 soldier) and a far one (farfigure.ts,
// today's, BL-103); a figure swaps between them by its distance from the player. A dead soldier falls over and fades out; no blood, no pieces.
// Drawing only: the hit box and zones are the sim's.
import * as THREE from 'three'
import type { Vec3 } from '../map/map'
import { bodyAlpha, fallProgress } from '../sim/selectors'
import type { Actor, SimEvent, SimState, Team } from '../sim/state'
import { TICK_RATE } from '../sim/tuning'
import { farArm, farBody, farShin, farThigh } from './farfigure'
import { makeBlobTexture } from './gentex'
import { GUN_LENGTH, type GunLod, gunClassOf, gunGeometry } from './guns'
import { approach, MOTION, smooth, stride } from './motion'
import { nearArm, nearBody, nearShin, nearThigh } from './soldier'
import { detailUniform, figureMaterial } from './surface'
import { GUN_MOUNT, NEUTRAL_TOKENS, TEAM_TOKENS } from './tokens'
import type { FigureDetail } from './world'

export { GUN_MOUNT, NEUTRAL_TOKENS, TEAM_TOKENS }

export type Pose = 'idle' | 'walk' | 'sprint' | 'crouch' | 'dead'
export type Lod = GunLod

const WALK_SPEED = 0.5 // m/s from which a figure walks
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

/**
 * BL-115 (all proposed numbers): the weapon pivot at the chest, the gait extras, the hit flinch and the blob shadow. `lowReady`: the pivot pitched down from
 * the shoulder pose; `shoulderSec`: how long after a shot the gun stays at the shoulder; `ease`: each change takes this long; `reload`: lowered (m) and
 * pitched down (rad); `sprint`: yawed across the chest and pitched down; `bounce` (m) at walking and sprint speed; `lean` (rad) at sprint speed;
 * `flinch`: rad and seconds; `blob`: side (m), alpha, count and lift.
 */
export const AIM = {
  lowReady: 0.35,
  shoulderSec: 1.0,
  ease: 0.15,
  reload: { drop: 0.1, pitch: 0.5 },
  sprint: { yaw: 0.6, pitch: 0.5 },
  bounce: { walk: 0.005, sprint: 0.01 },
  lean: 0.17,
  flinch: { rad: 0.1, sec: 0.1 },
  kick: { back: 0.04, rate: 25 },
  blob: { side: 0.9, alpha: 0.45, count: 16, lift: 0.01 },
} as const
const PIVOT_Y = SHOULDER_Y - HIP // the chest, in the upper group
const _m = new THREE.Matrix4()
const _e = new THREE.Euler()
const _p = new THREE.Vector3()
const _axis = new THREE.Vector3()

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
  pivot: THREE.Group // BL-115 S1: the arms and the gun move rigidly under it (a matrix about the chest; the identity is today's pose)
  mem: { low: number; reload: number; sprint: number; flinch: number; flinchSign: number; fall: number | null }
  material: THREE.MeshStandardMaterial
  detail: FigureDetail | null
  team: Team
  lod: Lod
  wasAlive: boolean
}

export interface ActorViews {
  group: THREE.Group
  /** Advances each figure's swing phase by `dtSec` (default 0) and poses every figure from `state`. */
  update(state: SimState, dtSec?: number, events?: SimEvent[]): void
  /** Swing phase of an actor in cycles (0 for an actor never seen walking). */
  swingPhase(id: number): number
  /** The weapon pivot of an actor's figure (BL-115 S1), or undefined for an actor never seen. */
  weaponPivot(id: number): THREE.Group | undefined
  /** The generated textures the figures need uploaded before the precompile (the blob shadow's, BL-115 S7); none with MOTION off. */
  uploads: THREE.Texture[]
  /** The muzzle of an actor's gun in the world (BL-113): the gun's `localToWorld((0, 0, -GUN_LENGTH[class]))`; null for an actor never seen. */
  muzzleWorld(id: number, out: THREE.Vector3): THREE.Vector3 | null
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
  // the weapon pivot (BL-115 S1): the shoulders and the gun are its children with their old local positions; its matrix is set about the chest each update
  const weapon = new THREE.Group()
  weapon.name = 'weaponPivot'
  weapon.matrixAutoUpdate = false
  weapon.add(...shoulder, parts.gun)
  const upper = new THREE.Group()
  upper.name = 'upper'
  upper.position.y = HIP
  upper.add(parts.body, weapon)
  const hip: View['hip'] = [pivot('hipL', -0.09, HIP), pivot('hipR', 0.09, HIP)]
  for (const h of hip) h.rotation.order = 'YXZ' // the strafe turn (S2) is outside the swing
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
  tilt.rotation.order = 'YXZ'
  const v: View = { root, tilt, rig, upper, hip, knee, shoulder, parts, pivot: weapon, mem: { low: 0, reload: 0, sprint: 0, flinch: 0, flinchSign: 1, fall: null }, material, detail, team, lod, wasAlive: true }
  setLod(v, lod)
  return v
}

/** Knee bend (rad, never below 0) of a leg whose swing sine is `s`: a small bend while it is forward, a big one while it is back. */
function kneeBend(s: number, back: number): number {
  return s >= 0 ? KNEE_FRONT.base + KNEE_FRONT.gain * s : back * -s
}

/** The blob shadow (S7): one InstancedMesh of 16 flat quads, a 32 x 32 radial R8 texture as alpha, no depth write, a polygon offset; compact, never stretched. */
function createBlobs(): THREE.InstancedMesh {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { tBlob: { value: makeBlobTexture() }, uAlpha: { value: AIM.blob.alpha } },
    vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tBlob;\nuniform float uAlpha;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = vec4(0.0, 0.0, 0.0, texture2D(tBlob, vUv).r * uAlpha); }',
  })
  const geometry = new THREE.PlaneGeometry(AIM.blob.side, AIM.blob.side)
  geometry.rotateX(-Math.PI / 2) // flat, facing up
  const mesh = new THREE.InstancedMesh(geometry, material, AIM.blob.count)
  mesh.name = 'blobs'
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  return mesh
}

/** True when the direction to a point is within 90 degrees of the figure's facing: a frontal hit (BL-115 S5, S6). */
const isFrontal = (a: Actor, from: Vec3): boolean => (from[0] - a.pos[0]) * -Math.sin(a.yaw) + (from[2] - a.pos[2]) * -Math.cos(a.yaw) > 0

/** The swing legs' yaw and sign for a move direction (S2): the legs turn toward the velocity, up to 90 degrees; backing up reverses the swing. */
function legTurn(a: Actor): { yaw: number; sign: 1 | -1 } {
  let rel = Math.atan2(-a.vel[0], -a.vel[2]) - a.yaw
  rel = Math.atan2(Math.sin(rel), Math.cos(rel))
  return Math.abs(rel) > Math.PI / 2 ? { yaw: rel - Math.sign(rel) * Math.PI, sign: -1 } : { yaw: rel, sign: 1 }
}

export function createActorViews(envMap: THREE.Texture | null = null, detail: FigureDetail | null = null): ActorViews {
  const group = new THREE.Group()
  const views = new Map<number, View>()
  const phases = new Map<number, number>()
  const blobs = MOTION.enabled ? createBlobs() : null
  if (blobs) group.add(blobs)
  let env = envMap

  return {
    group,
    swingPhase: (id) => phases.get(id) ?? 0,
    weaponPivot: (id) => views.get(id)?.pivot,
    uploads: blobs ? [(blobs.material as THREE.ShaderMaterial).uniforms.tBlob!.value as THREE.Texture] : [],
    muzzleWorld(id, out) {
      const v = views.get(id)
      if (!v) return null
      const gun = v.parts.gun
      gun.updateWorldMatrix(true, false)
      return gun.localToWorld(out.set(0, 0, -GUN_LENGTH[gunClassOf(gun.userData.gunClass as string)]))
    },
    setEnvMap(map) {
      env = map
      for (const v of views.values()) v.material.envMap = map
    },
    update(state, dtSec = 0, events = []) {
      // BL-115 S5, S6: the hit flinch and the fall away from the shooter or the blast, from this frame's events and the state at its end
      const blasts = new Map<number, Vec3>()
      if (MOTION.enabled) for (const ev of events) if (ev.type === 'explosion' && ev.pos) blasts.set(ev.tick, ev.pos)
      const posOf = (id: number | undefined): Vec3 | null => (id === state.player.id ? state.player.pos : state.bots.find((b) => b.id === id)?.pos) ?? null
      if (MOTION.enabled) {
        for (const ev of events) {
          const target = ev.targetId === undefined ? undefined : state.bots.find((b) => b.id === ev.targetId)
          const view = target ? views.get(target.id) : undefined
          if (!target || !view) continue
          const from = (ev.type === 'kill' && ev.weapon === 'petrel' ? blasts.get(ev.tick) : undefined) ?? (ev.zone || ev.type === 'kill' ? posOf(ev.actorId) : ev.pos) ?? null
          if (ev.type === 'hit') {
            view.mem.flinch = AIM.flinch.sec
            view.mem.flinchSign = !from || isFrontal(target, from) ? 1 : -1
          } else if (ev.type === 'kill') {
            const dx = from ? target.pos[0] - from[0] : 0
            const dz = from ? target.pos[2] - from[2] : 0
            view.mem.fall = Math.hypot(dx, dz) < 0.1 ? null : Math.atan2(dx, dz) // the horizontal direction away; a blast right on the figure, backwards
          }
        }
      }
      let blobCount = 0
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
        if (pose === 'walk' || pose === 'sprint') phases.set(a.id, (phases.get(a.id) ?? 0) + (speed / stride(speed)) * dtSec)
        const s = Math.sin(2 * Math.PI * (phases.get(a.id) ?? 0)) // the left leg's swing sine; the right leg is -s
        const sway = Math.sin((state.tick / TICK_RATE) * 1.6) // breathing and shoulder sway read the tick, not the phase

        v.root.position.set(a.pos[0], a.pos[1], a.pos[2])
        v.root.rotation.y = a.yaw // yaw 0 faces -z and positive turns left, as in three.js
        const fall = fallProgress(state, a.id)
        const m = MOTION.enabled
        if (m) {
          // S6: the fall goes away from the shooter, eased in: the figure keeps its facing and tips about the horizontal axis at right angles to the fall direction
          // (in the figure's frame, with `rel` the fall direction relative to the facing), so a back hit lands face down and nothing turns in the frame of the kill
          if (a.alive) v.mem.fall = null
          const rel = v.mem.fall === null ? 0 : v.mem.fall - a.yaw
          v.tilt.quaternion.setFromAxisAngle(_axis.set(Math.cos(rel), 0, -Math.sin(rel)), fall * fall * (Math.PI / 2))
        } else v.tilt.rotation.z = fall * (Math.PI / 2)

        const crouch = pose === 'crouch'
        const moving = pose === 'walk' || pose === 'sprint'
        const ratio = Math.min(1, Math.max(0, (speed - MOTION.stride.walk) / (MOTION.stride.sprint - MOTION.stride.walk))) // 0 at walking speed, 1 at sprint speed (S3)
        v.rig.position.set(0, crouch ? -CROUCH_DROP : m && moving ? (AIM.bounce.walk + (AIM.bounce.sprint - AIM.bounce.walk) * ratio) * Math.abs(Math.sin(2 * Math.PI * (phases.get(a.id) ?? 0))) : 0, crouch ? CROUCH_BACK : 0)
        v.upper.position.z = crouch ? CROUCH_HUNCH : 0
        const lean = m ? (moving ? AIM.lean * ratio : 0) : pose === 'sprint' ? SPRINT.lean : 0
        const flinch = m ? v.mem.flinchSign * AIM.flinch.rad * Math.min(1, v.mem.flinch / AIM.flinch.sec) : 0 // the frame of the hit shows the full jolt
        v.mem.flinch = Math.max(0, v.mem.flinch - dtSec)
        v.upper.rotation.x = crouch ? -CROUCH_LEAN : pose === 'idle' ? 0.012 * sway + flinch : -lean + flinch
        const swing = pose === 'sprint' ? SPRINT : WALK
        const turn = m && moving ? legTurn(a) : { yaw: 0, sign: 1 as const } // S2
        for (const [i, sign] of [[0, 1], [1, -1]] as const) {
          const si = s * sign * turn.sign
          v.hip[i].rotation.y = turn.yaw
          v.hip[i].rotation.x = crouch ? CROUCH_THIGH : moving ? swing.thigh * si : 0
          v.knee[i].rotation.x = crouch ? -CROUCH_KNEE : moving ? -kneeBend(si, swing.back) : 0
          v.shoulder[i].rotation.x = 0.02 * sway // the baked arms hold the gun and only sway
        }

        // S1, S4: the weapon pivot: the shoulder pose, low-ready, reload and sprint, each reached in 0.15 s; the precedence is reload, sprint, shoulder, low-ready
        if (m) {
          const recent = a.lastShotTick > 0 && state.tick - a.lastShotTick <= AIM.shoulderSec * TICK_RATE
          const reloadOn = a.reloading
          const sprintOn = !reloadOn && pose === 'sprint'
          const mem = v.mem
          mem.reload = approach(mem.reload, reloadOn, dtSec, AIM.ease)
          mem.sprint = approach(mem.sprint, sprintOn, dtSec, AIM.ease)
          mem.low = approach(mem.low, !reloadOn && !sprintOn && !recent && !a.ads, dtSec, AIM.ease)
          const [lo, rl, sp] = [smooth(mem.low), smooth(mem.reload), smooth(mem.sprint)]
          const alive = a.alive
          const age = (state.tick - a.lastShotTick) / TICK_RATE
          const back = alive && a.lastShotTick > 0 && age >= 0 ? AIM.kick.back * Math.exp(-age * AIM.kick.rate) : 0 // a kick back on each shot
          _e.set(alive ? Math.max(-1.5, Math.min(1.5, a.aimPitch)) - AIM.lowReady * lo - AIM.reload.pitch * rl - AIM.sprint.pitch * sp : -(Math.PI / 2) * fall * fall, AIM.sprint.yaw * sp, 0, 'YXZ') // dead: the arms and the gun drop to the figure's side as it falls
          _p.set(0, alive ? -AIM.reload.drop * rl : 0, back)
          v.pivot.matrix.makeRotationFromEuler(_e)
          v.pivot.matrix.setPosition(_p.x, _p.y + PIVOT_Y, _p.z)
          _m.makeTranslation(0, -PIVOT_Y, 0)
          v.pivot.matrix.multiply(_m)
          v.pivot.matrixWorldNeedsUpdate = true
        } else v.pivot.matrix.identity()
        if (m && blobs && blobCount < AIM.blob.count && a.alive && a.grounded) {
          _m.makeTranslation(a.pos[0], a.pos[1] + AIM.blob.lift, a.pos[2])
          blobs.setMatrixAt(blobCount++, _m)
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
      if (blobs) {
        blobs.count = blobCount
        blobs.instanceMatrix.needsUpdate = true
      }
    },
  }
}
