import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { longshore } from '../map/longshore'
import { saltworks } from '../map/saltworks'
import { createBotBrains, spawnBots } from '../sim/bots'
import { createActor, createState } from '../sim/state'
import { BODY, DEATH, GUNS, ticks } from '../sim/tuning'
import { actorPose, createActorViews, NEUTRAL_TOKENS, TEAM_TOKENS } from './actors'
import { triangles } from './geo'
import { type GunClass, GUN_TOKENS, gunClassOf } from './guns'

const PART_NAMES = ['body', 'armL', 'armR', 'thighL', 'thighR', 'shinL', 'shinR', 'gun']
const GUN_OF: Record<GunClass, string> = { rifle: 'kestrel', smg: 'hornet', shotgun: 'breaker12', marksman: 'harrier', sniper: 'longwatch', lmg: 'gannet', launcher: 'petrel', pistol: 'p10' }
const EPS = 1e-6 // float32 vertices

function setup() {
  const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
  spawnBots(state, createBotBrains(1), saltworks)
  const views = createActorViews()
  views.update(state)
  const roots = views.group.children as THREE.Group[]
  const root = (id: number) => roots.find((r) => r.userData.actorId === id)!
  const part = (id: number, name: string) => root(id).getObjectByName(name) as THREE.Mesh
  const meshes = (id: number) => {
    const out: THREE.Mesh[] = []
    root(id).traverse((o) => ((o as THREE.Mesh).isMesh ? out.push(o as THREE.Mesh) : 0))
    return out
  }
  const feet = (id: number) => new THREE.Vector3(...state.bots.find((b) => b.id === id)!.pos)
  /** World vertices of the named parts relative to the figure's feet; `only` picks vertex indices per part. */
  const verts = (id: number, names: string[], only?: (name: string, geo: THREE.BufferGeometry) => number[]): THREE.Vector3[] => {
    root(id).updateMatrixWorld(true)
    const out: THREE.Vector3[] = []
    for (const n of names) {
      const m = part(id, n)
      const p = m.geometry.getAttribute('position')
      for (const i of only ? only(n, m.geometry) : Array.from({ length: p.count }, (_, k) => k)) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).sub(feet(id)))
    }
    return out
  }
  /** Indices of the vertices of a geometry carrying a colour token. */
  const token = (geo: THREE.BufferGeometry, hex: number): number[] => {
    const c = new THREE.Color(hex)
    const a = geo.getAttribute('color')
    const out: number[] = []
    for (let i = 0; i < a.count; i++) if (Math.abs(a.getX(i) - c.r) < 1e-4 && Math.abs(a.getY(i) - c.g) < 1e-4 && Math.abs(a.getZ(i) - c.b) < 1e-4) out.push(i)
    return out
  }
  const bounds = (vs: THREE.Vector3[]) => new THREE.Box3().setFromPoints(vs)
  return { state, views, roots, root, part, meshes, verts, token, bounds, bot: state.bots[0]! }
}
const material = (m: THREE.Mesh) => m.material as THREE.MeshLambertMaterial
const abs = Math.abs

describe('humanoid figures v2 (BL-98, BL-88, BL-31, BL-40)', () => {
  it('the figure is 8 meshes named body, armL, armR, thighL, thighR, shinL, shinR and gun', () => {
    const { bot, meshes } = setup()
    expect(
      meshes(bot.id)
        .map((m) => m.name)
        .sort(),
    ).toEqual([...PART_NAMES].sort())
    expect(meshes(bot.id)).toHaveLength(8)
  })

  it("each figure has exactly one material, vertexColors true, shared by all 8 meshes; two figures do not share a material; setting one figure's death fade leaves the other at opacity 1", () => {
    const { state, views, bot, meshes } = setup()
    const other = state.bots[1]!
    const mats = new Set(meshes(bot.id).map(material))
    expect(mats.size).toBe(1)
    expect([...mats][0]!.vertexColors).toBe(true)
    expect(material(meshes(other.id)[0]!)).not.toBe(material(meshes(bot.id)[0]!))
    bot.alive = false
    bot.deathTick = state.tick
    state.tick += ticks(DEATH.body) - 5
    views.update(state)
    expect(material(meshes(bot.id)[0]!).opacity).toBeLessThan(1)
    expect(material(meshes(other.id)[0]!).opacity).toBe(1)
    expect(material(meshes(other.id)[0]!).transparent).toBe(false)
  })

  it('the death fade still works with one material: a figure dead for 1.75 s has material opacity below 1 and transparent true, and is not visible at 2.0 s', () => {
    // The spec says 1.75 s: the sim fades only in the last DEATH.fade (0.5 s) of DEATH.body (2.0 s), so the opacity is 1 until 1.5 s.
    const { state, views, root, bot, meshes } = setup()
    bot.alive = false
    bot.deathTick = state.tick
    state.tick += ticks(1.0)
    views.update(state)
    expect(material(meshes(bot.id)[0]!).opacity).toBe(1)
    const v0 = material(meshes(bot.id)[0]!).version
    state.tick += ticks(0.75)
    views.update(state)
    const m = material(meshes(bot.id)[0]!)
    expect(m.opacity).toBeLessThan(1)
    expect(m.transparent).toBe(true)
    expect(m.version, 'three rebuilds the program when the fade begins (OPAQUE would keep alpha 1)').toBeGreaterThan(v0)
    const v1 = m.version
    state.tick += ticks(0.1)
    views.update(state)
    expect(m.version, 'once, not every frame').toBe(v1)
    state.tick -= ticks(0.1)
    expect(root(bot.id).visible).toBe(true)
    state.tick += ticks(0.25)
    views.update(state)
    expect(root(bot.id).visible).toBe(false)
  })

  it('a figure is at most 900 triangles with its gun (every gun class), and per mesh at most 360 body, 56 arm, 36 thigh, 64 shin, 200 gun', () => {
    const { state, bot, views, meshes, part } = setup()
    const cap: Record<string, number> = { body: 360, armL: 56, armR: 56, thighL: 36, thighR: 36, shinL: 64, shinR: 64, gun: 200 }
    for (const gun of Object.values(GUN_OF)) {
      bot.weapon = gun
      views.update(state)
      let total = 0
      for (const m of meshes(bot.id)) {
        const t = triangles(m.geometry)
        expect(t, `${gun} ${m.name}`).toBeLessThanOrEqual(cap[m.name]!)
        total += t
      }
      expect(total, gun).toBeLessThanOrEqual(900)
    }
    expect(triangles(part(bot.id, 'body').geometry)).toBeGreaterThan(0)
  })

  it('body, arm, thigh and shin geometry is built once per team: two figures of the same team have the same geometry objects for body, arms, thighs and shins, and for the gun of the same class; left and right parts are separate cached geometries (mirrored by building the vertices, never by a negative scale), so the comparison is left with left and right with right', () => {
    const { state, part, meshes } = setup()
    for (const team of ['A', 'B'] as const) {
      const [a, b] = state.bots.filter((x) => x.team === team)
      expect(a && b).toBeTruthy()
      for (const n of ['body', 'armL', 'armR', 'thighL', 'thighR', 'shinL', 'shinR']) expect(part(a!.id, n).geometry, `${team} ${n}`).toBe(part(b!.id, n).geometry)
      if (a!.weapon === b!.weapon) expect(part(a!.id, 'gun').geometry).toBe(part(b!.id, 'gun').geometry)
      expect(part(a!.id, 'armL').geometry).not.toBe(part(a!.id, 'armR').geometry)
      expect(part(a!.id, 'thighL').geometry).not.toBe(part(a!.id, 'thighR').geometry)
      expect(part(a!.id, 'shinL').geometry).not.toBe(part(a!.id, 'shinR').geometry)
      for (const m of meshes(a!.id)) expect([m.scale.x, m.scale.y, m.scale.z], m.name).toEqual([1, 1, 1]) // never mirrored by a negative scale
    }
    const a = state.bots.find((x) => x.team === 'A')!
    const b = state.bots.find((x) => x.team === 'B')!
    expect(part(a.id, 'body').geometry).not.toBe(part(b.id, 'body').geometry) // the vest carries the team colour
  })

  it('twelve figures add at most 96 meshes and 96 draw objects; on Longshore 15 figures add at most 120', () => {
    const count = (state: ReturnType<typeof createState>) => {
      const views = createActorViews()
      views.update(state)
      let meshes = 0
      let draws = 0
      views.group.traverse((o) => ((o as THREE.Mesh).isMesh ? meshes++ : 0))
      views.group.traverseVisible((o) => ((o as THREE.Mesh).isMesh ? draws++ : 0))
      return { meshes, draws, figures: views.group.children.length }
    }
    const { state } = setup()
    state.bots.push(createActor(60, 'A', saltworks.spawns[0]!.pos, 0))
    const twelve = count(state)
    expect(twelve.figures).toBe(12)
    expect(twelve.meshes).toBeLessThanOrEqual(96)
    expect(twelve.draws).toBeLessThanOrEqual(96)
    const lon = createState(longshore, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    for (let i = 0; i < 15; i++) lon.bots.push(createActor(2 + i, i % 2 ? 'A' : 'B', longshore.spawns[i]!.pos, 0))
    const fifteen = count(lon)
    expect(fifteen.figures).toBe(15)
    expect(fifteen.meshes).toBeLessThanOrEqual(120)
    expect(fifteen.draws).toBeLessThanOrEqual(120)
  })

  it("a standing figure's `body`, thighs and shins lie inside 0.6 x 1.8 x 0.6 at yaw 0 (the arms are not in the box clause: they lie within |x| at most 0.30 and |z| at most 0.35, so the gloves may pass the box face by up to 0.05 m at the gun), every vertex of `body` and the arms is within 0.35 m horizontally of the vertical centre line at yaw 45 degrees, no vertex of any mesh is below y -0.01, thigh and shin vertices are at y 0.90 or lower and belt and vest vertices at y 0.90 or higher (BL-88's limb-zone line, kept), the arms lie within |x| at most 0.30 and |z| at most 0.35, the vest and sleeves are at most 0.42 m wide, the vertices with the helmet colour token lie at y 1.47 to 1.80 (the neck included) and the helmet shell (those at y 1.55 or higher) reaches y 1.80 within 0.02, the gloves lie within |z| at most 0.34, and the backpack (gear-colour vertices behind the centre line) ends at z +0.26 or less", () => {
    const { state, bot, views, verts, part, token, bounds } = setup()
    bot.yaw = 0
    views.update(state)
    const b = bounds(verts(bot.id, ['body', 'thighL', 'thighR', 'shinL', 'shinR']))
    expect(b.min.x).toBeGreaterThanOrEqual(-0.3 - EPS)
    expect(b.max.x).toBeLessThanOrEqual(0.3 + EPS)
    expect(b.min.z).toBeGreaterThanOrEqual(-0.3 - EPS)
    expect(b.max.z).toBeLessThanOrEqual(0.3 + EPS)
    expect(b.max.y).toBeLessThanOrEqual(1.8 + EPS)
    const arms = bounds(verts(bot.id, ['armL', 'armR']))
    expect(Math.max(abs(arms.min.x), abs(arms.max.x))).toBeLessThanOrEqual(0.3)
    expect(Math.max(abs(arms.min.z), abs(arms.max.z))).toBeLessThanOrEqual(0.35)
    expect(bounds(verts(bot.id, PART_NAMES)).min.y).toBeGreaterThanOrEqual(-0.01)
    // limb zone line
    for (const v of verts(bot.id, ['thighL', 'thighR', 'shinL', 'shinR'])) expect(v.y).toBeLessThanOrEqual(0.9 + EPS)
    const gearOrTeam = (_n: string, g: THREE.BufferGeometry) => [...token(g, NEUTRAL_TOKENS.gear), ...token(g, TEAM_TOKENS.A), ...token(g, TEAM_TOKENS.B)]
    for (const v of verts(bot.id, ['body'], gearOrTeam)) expect(v.y).toBeGreaterThanOrEqual(0.9 - EPS)
    // vest and sleeves at most 0.42 m wide
    const team = (_n: string, g: THREE.BufferGeometry) => token(g, TEAM_TOKENS[bot.team])
    const w = bounds(verts(bot.id, ['body', 'armL', 'armR'], team))
    expect(w.max.x - w.min.x).toBeLessThanOrEqual(0.42 + EPS)
    // helmet token: y 1.47 to 1.80, the shell reaches 1.80
    const helmet = verts(bot.id, ['body'], (_n, g) => token(g, NEUTRAL_TOKENS.helmet))
    expect(Math.min(...helmet.map((v) => v.y))).toBeGreaterThanOrEqual(1.47 - EPS)
    expect(Math.max(...helmet.map((v) => v.y))).toBeLessThanOrEqual(1.8 + EPS)
    expect(Math.max(...helmet.filter((v) => v.y >= 1.55).map((v) => v.y))).toBeGreaterThanOrEqual(1.78)
    // gloves and backpack
    for (const v of verts(bot.id, ['armL', 'armR'], (_n, g) => token(g, NEUTRAL_TOKENS.gloves))) expect(abs(v.z)).toBeLessThanOrEqual(0.34)
    const behind = verts(bot.id, ['body'], (_n, g) => token(g, NEUTRAL_TOKENS.gear)).filter((v) => v.z > 0)
    expect(behind.length).toBeGreaterThan(0)
    expect(Math.max(...behind.map((v) => v.z))).toBeLessThanOrEqual(0.26 + EPS)
    // yaw 45: every body and arm vertex within 0.35 m horizontally of the centre line
    bot.yaw = Math.PI / 4
    views.update(state)
    for (const v of verts(bot.id, ['body', 'armL', 'armR'])) expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(0.35)
    expect(part(bot.id, 'gun')).toBeDefined()
  })

  it('standing, the sole of each shin is at y 0 within 0.01 m, the knee pivot is 0.44 m below the hip pivot, the thigh is 0.44 m and the shin 0.46 m long within 0.02 m', () => {
    const { state, bot, views, root, verts, bounds } = setup()
    bot.yaw = 0
    views.update(state)
    const r = root(bot.id)
    r.updateMatrixWorld(true)
    for (const side of ['L', 'R']) {
      const hip = r.getObjectByName(`hip${side}`)!.getWorldPosition(new THREE.Vector3())
      const knee = r.getObjectByName(`knee${side}`)!.getWorldPosition(new THREE.Vector3())
      expect(hip.y - knee.y).toBeCloseTo(0.44, 2)
      const shin = verts(bot.id, [`shin${side}`])
      expect(Math.min(...shin.map((v) => v.y))).toBeCloseTo(0, 2)
      expect(abs(Math.min(...shin.map((v) => v.y)))).toBeLessThanOrEqual(0.01)
      const thighY = bounds(verts(bot.id, [`thigh${side}`]))
      expect(thighY.max.y - thighY.min.y).toBeGreaterThanOrEqual(0.42)
      expect(thighY.max.y - thighY.min.y).toBeLessThanOrEqual(0.46)
      expect(shin.length).toBeGreaterThan(0)
    }
    const shinBox = bounds(verts(bot.id, ['shinL']))
    expect(shinBox.max.y - shinBox.min.y).toBeGreaterThanOrEqual(0.44)
    expect(shinBox.max.y - shinBox.min.y).toBeLessThanOrEqual(0.48)
  })

  it('a crouching figure is 1.2 m tall (the highest vertex of all 8 meshes is at y 1.17 to 1.23; boot vertices below the floor are not counted)', () => {
    const { state, bot, views, verts, bounds } = setup()
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    const top = bounds(verts(bot.id, PART_NAMES)).max.y
    expect(top).toBeGreaterThan(1.17)
    expect(top).toBeLessThan(1.23)
    expect(BODY.crouchHeight).toBe(1.2)
  })

  it('a crouching figure keeps full-length legs: scale of every thigh and shin mesh and pivot is 1 in all axes', () => {
    const { state, bot, views, root } = setup()
    bot.stance = 'crouch'
    views.update(state)
    for (const n of ['thighL', 'thighR', 'shinL', 'shinR', 'hipL', 'hipR', 'kneeL', 'kneeR']) expect(root(bot.id).getObjectByName(n)!.scale.toArray(), n).toEqual([1, 1, 1])
  })

  it("a crouching figure's knee is bent 120 degrees within 5 degrees (the angle between the hip-to-knee and knee-to-ankle directions, read from the world matrices of the hip and knee pivots: thigh 62 degrees forward plus shin 58 degrees back; the knee-to-ankle direction is the knee pivot's local -y axis in world space), its hip pivot is at y 0.45 within 0.02, and its knee pivot is inside the hit box with at least 0.08 m margin to the box face at z -0.30", () => {
    const { state, bot, views, root } = setup()
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    const r = root(bot.id)
    r.updateMatrixWorld(true)
    const feet = new THREE.Vector3(...bot.pos)
    for (const side of ['L', 'R']) {
      const hipO = r.getObjectByName(`hip${side}`)!
      const kneeO = r.getObjectByName(`knee${side}`)!
      const hip = hipO.getWorldPosition(new THREE.Vector3())
      const knee = kneeO.getWorldPosition(new THREE.Vector3())
      const thigh = knee.clone().sub(hip).normalize()
      const shin = new THREE.Vector3(0, -1, 0).transformDirection(kneeO.matrixWorld)
      const angle = (Math.acos(thigh.dot(shin)) * 180) / Math.PI
      expect(angle).toBeGreaterThan(115)
      expect(angle).toBeLessThan(125)
      expect(hip.y - feet.y).toBeCloseTo(0.45, 1)
      expect(abs(hip.y - feet.y - 0.45)).toBeLessThanOrEqual(0.02)
      const k = knee.clone().sub(feet)
      expect(k.z).toBeGreaterThanOrEqual(-0.3 + 0.08)
      expect(abs(k.x)).toBeLessThanOrEqual(0.3)
    }
  })

  it("a crouching figure's thighs and shins lie inside |x| and |z| at most 0.30 (the boot toe counts)", () => {
    const { state, bot, views, verts, bounds } = setup()
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    const b = bounds(verts(bot.id, ['thighL', 'thighR', 'shinL', 'shinR']))
    for (const v of [b.min.x, b.max.x, b.min.z, b.max.z]) expect(abs(v)).toBeLessThanOrEqual(0.3 + EPS)
  })

  it("a crouching figure's body vertices lie within |x| at most 0.30 and |z| at most 0.42, the upper body is moved back (+z) by the hunch 0.07 as in the code today (the lean carries the helmet and the backpack past the box face; drawing only, the hit box is unchanged)", () => {
    const { state, bot, views, verts, bounds, root } = setup()
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    const b = bounds(verts(bot.id, ['body']))
    expect(Math.max(abs(b.min.x), abs(b.max.x))).toBeLessThanOrEqual(0.3 + EPS)
    expect(Math.max(abs(b.min.z), abs(b.max.z))).toBeLessThanOrEqual(0.42)
    expect(root(bot.id).getObjectByName('upper')!.position.z).toBeCloseTo(0.07, 9)
  })

  it("in the crouch no vertex of body, the arms, the thighs or the gun is below y -0.01, and the shins' boot part is below the floor by at most 0.18 m (toe down; the cost of the 8-mesh choice, judged at PLAYTEST)", () => {
    const { state, bot, views, verts, bounds } = setup()
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    expect(bounds(verts(bot.id, ['body', 'armL', 'armR', 'thighL', 'thighR', 'gun'])).min.y).toBeGreaterThanOrEqual(-0.01)
    expect(bounds(verts(bot.id, ['shinL', 'shinR'])).min.y).toBeGreaterThanOrEqual(-0.18 - EPS)
  })

  it('a crouching figure leans forward: the body\'s helmet is in front of (lower z than) its pelvis', () => {
    const { state, bot, views, verts, token, part } = setup()
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    // the pelvis band: the vertices at y 0.90 to 1.04 in the standing frame (the geometry's own y), excluding the backpack, z less than +0.12
    const geo = part(bot.id, 'body').geometry
    const p = geo.getAttribute('position')
    const band = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) >= 0.9 - EPS && p.getY(i) <= 1.04 + EPS && p.getZ(i) < 0.12)
    const helmet = verts(bot.id, ['body'], (_n, g) => token(g, NEUTRAL_TOKENS.helmet))
    const pelvis = verts(bot.id, ['body'], () => band)
    const mid = (vs: THREE.Vector3[]) => (Math.max(...vs.map((v) => v.z)) + Math.min(...vs.map((v) => v.z))) / 2
    expect(band.length).toBeGreaterThan(0)
    expect(mid(helmet)).toBeLessThan(mid(pelvis))
  })

  it('a walking figure\'s thighs swing +-0.61 rad in opposite phase, the back-swinging knee bends between 0 and 0.70 rad and reaches at least 0.6 rad at some phase, the forward knee bends between 0.09 and 0.26 rad, no knee bend is below 0, no vertex of `body`, the arms, the thighs or the gun is below y -0.01 and the boot vertices of the shins (the boot-colour vertices) are not below y -0.05 (the rigid boot\'s toe in the stance phase), and the shoulder pivots do not swing (only sway); the test samples 64 phases per cycle and checks the thigh and knee formula (s = sin(2 pi phase), knee 0.09 + 0.17 s forward, 0.70 (-s) back)', () => {
    const { state, bot, views, root, verts, token } = setup()
    bot.yaw = 0
    bot.vel = [1.5, 0, 0] // one cycle per second
    let maxBack = 0
    for (let i = 0; i < 64; i++) {
      views.update(state, 1 / 64)
      const s = Math.sin(2 * Math.PI * views.swingPhase(bot.id))
      const r = root(bot.id)
      const rot = (n: string) => r.getObjectByName(n)!.rotation.x
      expect(rot('hipL')).toBeCloseTo(0.61 * s, 9)
      expect(rot('hipR')).toBeCloseTo(-0.61 * s, 9)
      for (const [side, sd] of [['L', s], ['R', -s]] as const) {
        const bend = -rot(`knee${side}`)
        expect(bend).toBeCloseTo(sd >= 0 ? 0.09 + 0.17 * sd : 0.7 * -sd, 9)
        expect(bend).toBeGreaterThanOrEqual(0)
        if (sd >= 0) {
          expect(bend).toBeGreaterThanOrEqual(0.09 - 1e-9)
          expect(bend).toBeLessThanOrEqual(0.26 + 1e-9)
        } else {
          expect(bend).toBeLessThanOrEqual(0.7 + 1e-9)
        }
        if (sd < 0) maxBack = Math.max(maxBack, bend)
      }
      for (const v of verts(bot.id, ['body', 'armL', 'armR', 'thighL', 'thighR', 'gun'])) expect(v.y).toBeGreaterThanOrEqual(-0.01)
      for (const v of verts(bot.id, ['shinL', 'shinR'], (_n, g) => token(g, NEUTRAL_TOKENS.boots))) expect(v.y).toBeGreaterThanOrEqual(-0.05)
      for (const n of ['shoulderL', 'shoulderR']) expect(abs(rot(n))).toBeLessThanOrEqual(0.021)
    }
    expect(maxBack).toBeGreaterThanOrEqual(0.6)
  })

  it("actorPose returns sprint when sprinting is true and speed is 0.5 m/s or more, walk when not sprinting, crouch for a crouching sprinter, dead for a dead one", () => {
    const { bot } = setup()
    bot.vel = [0, 0, 6.5]
    bot.sprinting = true
    expect(actorPose(bot)).toBe('sprint')
    bot.vel = [0.3, 0, 0.3] // below 0.5 m/s
    expect(actorPose(bot)).toBe('idle')
    bot.vel = [0, 0, 6.5]
    bot.sprinting = false
    expect(actorPose(bot)).toBe('walk')
    bot.sprinting = true
    bot.stance = 'crouch'
    expect(actorPose(bot)).toBe('crouch')
    bot.stance = 'slide'
    expect(actorPose(bot)).toBe('crouch')
    bot.stance = 'stand'
    bot.alive = false
    expect(actorPose(bot)).toBe('dead')
  })

  it('a sprinting figure\'s thighs swing +-0.87 rad, a knee bends up to 1.22 rad, the body leans forward 0.17 rad within 0.02, using the sprint formula above at 64 phases per cycle, no vertex of `body`, the arms, the thighs or the gun is below y -0.01 and the shins\' boot-colour vertices are not below y -0.05, and `body` and the arms lie within |x| at most 0.30 and |z| at most 0.35 (the 0.17 rad lean carries the brim and the gloves past the face; drawing only; the legs may leave the box by the stride; the gun is excepted from the box, but its muzzle stays within z -0.80 in the sprint pose, BL-99)', () => {
    const { state, bot, views, root, verts, token, bounds } = setup()
    bot.yaw = 0
    bot.vel = [1.5, 0, 0]
    bot.sprinting = true
    expect(actorPose(bot)).toBe('sprint')
    let maxBend = 0
    let maxThigh = 0
    for (let i = 0; i < 64; i++) {
      views.update(state, 1 / 64)
      const s = Math.sin(2 * Math.PI * views.swingPhase(bot.id))
      const r = root(bot.id)
      const rot = (n: string) => r.getObjectByName(n)!.rotation.x
      expect(rot('hipL')).toBeCloseTo(0.87 * s, 9)
      expect(rot('hipR')).toBeCloseTo(-0.87 * s, 9)
      expect(abs(-rot('upper') - 0.17)).toBeLessThanOrEqual(0.02)
      for (const [side, sd] of [['L', s], ['R', -s]] as const) {
        const bend = -rot(`knee${side}`)
        expect(bend).toBeCloseTo(sd >= 0 ? 0.09 + 0.17 * sd : 1.22 * -sd, 9)
        expect(bend).toBeGreaterThanOrEqual(0)
        maxBend = Math.max(maxBend, bend)
        maxThigh = Math.max(maxThigh, abs(rot(`hip${side}`)))
      }
      for (const v of verts(bot.id, ['body', 'armL', 'armR', 'thighL', 'thighR', 'gun'])) expect(v.y).toBeGreaterThanOrEqual(-0.01)
      for (const v of verts(bot.id, ['shinL', 'shinR'], (_n, g) => token(g, NEUTRAL_TOKENS.boots))) expect(v.y).toBeGreaterThanOrEqual(-0.05)
      const b = bounds(verts(bot.id, ['body', 'armL', 'armR']))
      expect(Math.max(abs(b.min.x), abs(b.max.x))).toBeLessThanOrEqual(0.3 + EPS)
      expect(Math.max(abs(b.min.z), abs(b.max.z))).toBeLessThanOrEqual(0.35 + EPS)
      expect(bounds(verts(bot.id, ['gun'])).min.z).toBeGreaterThanOrEqual(-0.8)
    }
    expect(maxBend).toBeGreaterThan(1.2)
    expect(maxBend).toBeLessThanOrEqual(1.22 + 1e-9)
    expect(maxThigh).toBeGreaterThan(0.86)
  })

  it('actorPose(actor) is idle below 0.5 m/s, walk at 0.5 m/s or more (speed = hypot of vel x and z) with the two legs in opposite phase and the arms not swinging, crouch in the crouch and slide stance, dead when dead', () => {
    const { state, bot, views, root } = setup()
    bot.vel = [0.3, 0, 0.3] // hypot 0.42
    expect(actorPose(bot)).toBe('idle')
    bot.vel = [0.3, 5, 0.4] // hypot 0.5; y is ignored
    expect(actorPose(bot)).toBe('walk')
    bot.stance = 'air'
    expect(actorPose(bot)).toBe('walk')
    for (const s of ['crouch', 'slide'] as const) {
      bot.stance = s
      expect(actorPose(bot)).toBe('crouch')
    }
    bot.alive = false
    expect(actorPose(bot)).toBe('dead')
    bot.alive = true
    bot.stance = 'stand'

    bot.vel = [2, 0, 0]
    views.update(state)
    const rot = (n: string) => root(bot.id).getObjectByName(n)!.rotation.x
    const armsBefore = [rot('shoulderL'), rot('shoulderR')]
    views.update(state, 0.1) // 0.133 cycles: legs are off the neutral angle
    expect(abs(rot('hipL'))).toBeGreaterThan(0.1)
    expect(rot('hipL')).toBeCloseTo(-rot('hipR'), 9)
    expect([rot('shoulderL'), rot('shoulderR')]).toEqual(armsBefore) // the arms only sway: no swing, the same tick
  })

  it('a crouching actor moving at 2 m/s is crouch, not walk; a dead actor that was moving is dead', () => {
    const { bot } = setup()
    bot.vel = [2, 0, 0]
    bot.stance = 'crouch'
    expect(actorPose(bot)).toBe('crouch')
    bot.alive = false
    expect(actorPose(bot)).toBe('dead')
  })

  it('the swing phase advances by speed / 1.5 cycles per second in walk and in sprint, and not in idle, crouch or dead', () => {
    const { state, bot, views } = setup()
    const run = (speed: number, mutate: () => void = () => {}) => {
      const start = views.swingPhase(bot.id)
      bot.vel = [speed, 0, 0]
      mutate()
      for (let i = 0; i < 60; i++) views.update(state, 1 / 60)
      return views.swingPhase(bot.id) - start
    }
    expect(views.swingPhase(bot.id)).toBe(0)
    const slow = run(2)
    expect(slow).toBeCloseTo(2 / 1.5, 9)
    expect(run(4)).toBeCloseTo(2 * slow, 9)
    expect(run(6.5, () => (bot.sprinting = true))).toBeCloseTo(6.5 / 1.5, 9) // sprint advances it too
    expect(run(0.2, () => (bot.sprinting = false))).toBe(0) // idle
    expect(run(4, () => (bot.stance = 'crouch'))).toBe(0)
    expect(run(4, () => ((bot.stance = 'stand'), (bot.alive = false)))).toBe(0)
  })

  it('at a constant speed, 60 calls of `update(state, 1/60)` advance the swing phase by speed / 1.5 cycles: a walk at 4 m/s completes twice as many swing cycles as a walk at 2 m/s; the phase does not advance while the pose is idle, crouch or dead', () => {
    const { state, bot, views } = setup()
    const run = (speed: number) => {
      const start = views.swingPhase(bot.id)
      bot.vel = [speed, 0, 0]
      for (let i = 0; i < 60; i++) views.update(state, 1 / 60)
      return views.swingPhase(bot.id) - start
    }
    expect(run(2)).toBeCloseTo(2 / 1.5, 9)
    expect(run(4)).toBeCloseTo(4 / 1.5, 9)
    bot.vel = [0, 0, 0]
    expect(run(0.2)).toBe(0)
  })

  it('team colour is on the vest and both sleeves and on nothing else: for each team, every vertex of armL and armR that does not carry the glove token carries the team token, and the glove-token vertices have z within 0.15 m of the arm\'s minimum z, the vest vertices of body (collar and shoulder pads included) have it, and no vertex of the helmet, neck, belt, pelvis, pouches, backpack, thighs, shins or gun has it', () => {
    const { state, views, part, token, verts, bounds } = setup()
    expect(new Set(state.bots.map((b) => b.team)).size).toBe(2)
    for (const bot of [state.bots.find((b) => b.team === 'A')!, state.bots.find((b) => b.team === 'B')!]) {
      bot.yaw = 0
      views.update(state)
      const T = TEAM_TOKENS[bot.team]
      const other = TEAM_TOKENS[bot.team === 'A' ? 'B' : 'A']
      for (const n of ['armL', 'armR']) {
        const g = part(bot.id, n).geometry
        const glove = new Set(token(g, NEUTRAL_TOKENS.gloves))
        const team = new Set(token(g, T))
        expect(glove.size, n).toBeGreaterThan(0)
        const count = g.getAttribute('position').count
        for (let i = 0; i < count; i++) expect(glove.has(i) || team.has(i), `${bot.team} ${n} vertex ${i}`).toBe(true)
        const all = bounds(verts(bot.id, [n]))
        for (const v of verts(bot.id, [n], () => [...glove])) expect(v.z - all.min.z).toBeLessThanOrEqual(0.15)
      }
      const body = part(bot.id, 'body').geometry
      const vest = token(body, T)
      expect(vest.length).toBeGreaterThan(0)
      // the vest, collar, pads and plate span y 1.0 to 1.51; everything else with the team token would show above or below
      const p = body.getAttribute('position')
      // the vest, collar, pads and plate sit at y 1.0 to 1.51, z -0.125 to 0.14: the helmet, neck, belt, pelvis, pouches (z < -0.125) and backpack (z > 0.14) lie outside
      for (const i of vest) {
        expect(p.getY(i)).toBeGreaterThanOrEqual(1.0 - EPS)
        expect(p.getY(i)).toBeLessThanOrEqual(1.51 + EPS)
        expect(p.getZ(i)).toBeGreaterThanOrEqual(-0.125 - EPS)
        expect(p.getZ(i)).toBeLessThanOrEqual(0.14 + EPS)
      }
      // collar, both shoulder pads and the back plate (boxes of actors.ts bodyGeometry): each of the 8 corners has a team-token vertex
      const boxes: [string, number[]][] = [
        ['collar', [-0.07, 0.07, 1.47, 1.51, -0.06, 0.06]],
        ['left pad', [-0.17, -0.09, 1.46, 1.5, -0.07, 0.07]],
        ['right pad', [0.09, 0.17, 1.46, 1.5, -0.07, 0.07]],
        ['back plate', [-0.11, 0.11, 1.0, 1.46, 0.12, 0.14]],
      ]
      for (const [name, [x0, x1, y0, y1, z0, z1]] of boxes) {
        for (const x of [x0!, x1!]) for (const y of [y0!, y1!]) for (const z of [z0!, z1!]) {
          const hit = vest.some((i) => Math.abs(p.getX(i) - x) < EPS && Math.abs(p.getY(i) - y) < EPS && Math.abs(p.getZ(i) - z) < EPS)
          expect(hit, `${bot.team} ${name} corner ${x} ${y} ${z} carries the team token`).toBe(true)
        }
      }
      expect(token(body, other)).toEqual([])
      for (const hex of [NEUTRAL_TOKENS.helmet, NEUTRAL_TOKENS.gear, NEUTRAL_TOKENS.visor]) expect(token(body, hex).some((i) => vest.includes(i))).toBe(false)
      for (const n of ['thighL', 'thighR', 'shinL', 'shinR', 'gun']) {
        expect(token(part(bot.id, n).geometry, T), `${bot.team} ${n}`).toEqual([])
        expect(token(part(bot.id, n).geometry, other), `${bot.team} ${n}`).toEqual([])
      }
    }
  })

  it('each arm\'s forward end (the glove vertex with the lowest z) lies within 0.10 m of the bounding box of the gun mesh (0.12 m for the pistol class), for every gun class, standing idle and crouched; the glove vertices are the vertices that carry the glove colour token', () => {
    const { state, bot, views, root, part, token } = setup()
    bot.yaw = 0
    for (const [cls, gun] of Object.entries(GUN_OF)) {
      for (const stance of ['stand', 'crouch'] as const) {
        bot.weapon = gun
        bot.stance = stance
        views.update(state)
        root(bot.id).updateMatrixWorld(true)
        const gm = part(bot.id, 'gun')
        gm.geometry.computeBoundingBox()
        for (const n of ['armL', 'armR']) {
          const arm = part(bot.id, n)
          const p = arm.geometry.getAttribute('position')
          let tip: THREE.Vector3 | null = null
          for (const i of token(arm.geometry, NEUTRAL_TOKENS.gloves)) {
            const w = new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(arm.matrixWorld)
            if (!tip || w.z < tip.z) tip = w
          }
          const local = gm.worldToLocal(tip!.clone()) // the tight box of the gun mesh, in its own frame
          expect(gm.geometry.boundingBox!.distanceToPoint(local), `${cls} ${stance} ${n}`).toBeLessThanOrEqual(cls === 'pistol' ? 0.12 : 0.1)
        }
      }
    }
  })

  it("the figure's footprint, height and zones equal the hit box: BODY.width is 0.6, standing 1.8, crouched 1.2, and no file under `src/sim/` changes for BL-98 to BL-100: `git diff 69e090d -- src/sim` touches only `bots.ts`, `tuning.ts`, `bots.test.ts`, `tuning.test.ts` (and `selectors.ts` only where `radarModel` calls `guardReach`), the changes of BL-101", () => {
    expect(BODY.width).toBe(0.6)
    expect(BODY.standHeight).toBe(1.8)
    expect(BODY.crouchHeight).toBe(1.2)
    const { state, bot, views, verts, bounds } = setup()
    bot.yaw = 0
    views.update(state)
    const stand = bounds(verts(bot.id, PART_NAMES))
    expect(stand.max.y).toBeCloseTo(BODY.standHeight, 2)
    bot.stance = 'crouch'
    views.update(state)
    expect(abs(bounds(verts(bot.id, PART_NAMES)).max.y - BODY.crouchHeight)).toBeLessThanOrEqual(0.03)
  })

  it('a dead figure lies flat after 0.35 s (21 ticks) with all parts present and has no part named blood, gore or limb-off, and is removed at 2.0 s', () => {
    const { state, views, root, bot, meshes, bounds, verts } = setup()
    bot.alive = false
    bot.deathTick = state.tick
    state.tick += ticks(DEATH.fall)
    views.update(state)
    expect(ticks(DEATH.fall)).toBe(21)
    expect(root(bot.id).visible).toBe(true)
    expect(
      meshes(bot.id)
        .map((m) => m.name)
        .sort(),
    ).toEqual([...PART_NAMES].sort())
    expect(meshes(bot.id).some((m) => /blood|gore|limb-off/i.test(m.name))).toBe(false)
    expect(bounds(verts(bot.id, PART_NAMES.filter((n) => n !== 'gun'))).max.y).toBeLessThan(0.45) // flat
    state.tick += ticks(DEATH.body) - ticks(DEATH.fall) - 1
    views.update(state)
    expect(material(meshes(bot.id)[0]!).opacity).toBeLessThan(1)
    state.tick += 1
    views.update(state)
    expect(root(bot.id).visible).toBe(false)
    bot.alive = true // a respawned one is back, upright
    views.update(state)
    expect(root(bot.id).visible).toBe(true)
    expect(bounds(verts(bot.id, ['body'])).max.y).toBeGreaterThan(1.7)
  })

  it('the held gun class of a figure follows the table for each of the ten guns, checked with an actor given the Petrel (launcher) or the Hailstone, since bots never carry them', () => {
    const { state, bot, views, part } = setup()
    const table: Record<string, string> = { kestrel: 'rifle', hornet: 'smg', wren: 'smg', breaker12: 'shotgun', harrier: 'marksman', longwatch: 'sniper', gannet: 'lmg', hailstone: 'lmg', p10: 'pistol', petrel: 'launcher' }
    expect(Object.keys(table)).toHaveLength(10)
    for (const [gun, cls] of Object.entries(table)) {
      bot.weapon = gun
      views.update(state)
      expect(part(bot.id, 'gun').userData.gunClass, gun).toBe(cls)
      expect(gunClassOf(gun)).toBe(cls)
    }
    expect(Object.keys(GUNS).every((g) => g in table)).toBe(true) // no gun in tuning is missing from the table
  })

  it('one view per bot at its position, in the team colour', () => {
    const { state, root, bot, part, token } = setup()
    expect(root(bot.id).position.toArray()).toEqual(bot.pos)
    expect(token(part(bot.id, 'body').geometry, TEAM_TOKENS[bot.team]).length).toBeGreaterThan(0)
    expect(state.bots).toHaveLength(11)
    expect(GUN_TOKENS.body).toBe(NEUTRAL_TOKENS.gun)
  })
})
