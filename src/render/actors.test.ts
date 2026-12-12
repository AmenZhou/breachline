import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { longshore } from '../map/longshore'
import { saltworks } from '../map/saltworks'
import { createBotBrains, spawnBots } from '../sim/bots'
import { createActor, createState } from '../sim/state'
import { BODY, DEATH, GUNS, ticks } from '../sim/tuning'
import { cie76Hex } from '../testing/colour'
import { MOTION, stride } from './motion'
import { actorPose, AIM, createActorViews, GUN_MOUNT, NEUTRAL_TOKENS, TEAM_TOKENS } from './actors'
import { triangles } from './geo'
import { type GunClass, GUN_TOKENS, gunClassOf, gunGeometry, silhouette } from './guns'
import { cap, finish } from './kit'
import { CAMO_TOKENS, MK } from './surface'
import { stubDetail } from '../testing/scenes'
import type { FigureDetail } from './world'

type Level = 'near' | 'far'
/** Runs `fn` with MOTION.enabled set (the fallback of H6 for the BL-88 lines that BL-115 amends), and puts it back. */
const withMotion = (on: boolean, fn: () => void): void => {
  const was = MOTION.enabled
  MOTION.enabled = on
  try {
    fn()
  } finally {
    MOTION.enabled = was
  }
}
const PART_NAMES = ['body', 'armL', 'armR', 'thighL', 'thighR', 'shinL', 'shinR', 'gun']
const GUN_OF: Record<GunClass, string> = { rifle: 'kestrel', smg: 'hornet', shotgun: 'breaker12', marksman: 'harrier', sniper: 'longwatch', lmg: 'gannet', launcher: 'petrel', pistol: 'p10' }
/** The class caps of the gun mesh: the upper ends of the near and far rows of the table of BL-99. */
const NEAR_GUN_CAP: Record<GunClass, number> = { pistol: 700, smg: 1800, rifle: 2800, shotgun: 1600, marksman: 2600, sniper: 2400, lmg: 2700, launcher: 1600 }
const FAR_GUN_CAP: Record<GunClass, number> = { pistol: 200, smg: 450, rifle: 500, shotgun: 450, marksman: 500, sniper: 500, lmg: 500, launcher: 300 }
const EPS = 1e-6 // float32 vertices
const abs = Math.abs
const material = (m: THREE.Mesh) => m.material as THREE.MeshStandardMaterial

/** A saltworks state with its bots; the player stands 5 m (near) or 20 m (far) from the first bot, which is the one the tests read. */
function setup(level: Level = 'near', detail: FigureDetail | null = null) {
  const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
  spawnBots(state, createBotBrains(1), saltworks)
  const views = createActorViews(null, detail)
  const roots = views.group.children as THREE.Group[]
  const root = (id: number) => roots.find((r) => r.userData.actorId === id)!
  const part = (id: number, name: string) => root(id).getObjectByName(name) as THREE.Mesh
  const meshes = (id: number) => {
    const out: THREE.Mesh[] = []
    root(id).traverse((o) => ((o as THREE.Mesh).isMesh ? out.push(o as THREE.Mesh) : 0))
    return out
  }
  const bot = state.bots[0]!
  const feet = (id: number) => new THREE.Vector3(...state.bots.find((b) => b.id === id)!.pos)
  /** Puts the player `d` m from a bot (default 5 m near, 20 m far) and updates the views. */
  const place = (b = bot, d = level === 'near' ? 5 : 20) => {
    state.player.pos = [b.pos[0] + d, b.pos[1], b.pos[2]]
  }
  place()
  views.update(state)
  expect(meshes(bot.id).every((m) => m.userData.lod === level), `the figure is at the ${level} level`).toBe(true)
  /** World vertices of the named parts relative to the figure's feet; `only` picks vertex indices per part. */
  const verts = (id: number, names: string[], only?: (name: string, geo: THREE.BufferGeometry) => number[]): THREE.Vector3[] => {
    root(id).updateMatrixWorld(true)
    const out: THREE.Vector3[] = []
    const f = feet(id)
    for (const n of names) {
      const m = part(id, n)
      const p = m.geometry.getAttribute('position')
      for (const i of only ? only(n, m.geometry) : Array.from({ length: p.count }, (_, k) => k)) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).sub(f))
    }
    return out
  }
  /** Indices of the vertices of a geometry carrying a colour token. */
  const token = (geo: THREE.BufferGeometry, hex: number): number[] => {
    const c = new THREE.Color(hex)
    const a = geo.getAttribute('color')
    const out: number[] = []
    for (let i = 0; i < a.count; i++) if (abs(a.getX(i) - c.r) < 1e-4 && abs(a.getY(i) - c.g) < 1e-4 && abs(a.getZ(i) - c.b) < 1e-4) out.push(i)
    return out
  }
  /** Indices of the vertices of a geometry of a material kind. */
  const kind = (geo: THREE.BufferGeometry, mk: number): number[] => {
    const a = geo.getAttribute('mk')
    return Array.from({ length: a.count }, (_, i) => i).filter((i) => a.getX(i) === mk)
  }
  const bounds = (vs: THREE.Vector3[]) => new THREE.Box3().setFromPoints(vs)
  return { state, views, roots, root, part, meshes, verts, token, kind, bounds, bot, place }
}

/** A line that runs at the near level, and again at the far level when BL-103 asks for it. */
function both(title: string, fn: (level: Level) => void, farToo = true): void {
  it(title, () => fn('near'))
  if (farToo) it(`${title} [far level, BL-103]`, () => fn('far'))
}

/** The team-mark area of BL-98 "Team colour": triangles of the team token that face away from the figure (arm cap discs excluded). */
function markArea(g: THREE.BufferGeometry, hex: number, axis?: THREE.Vector3, only?: (c: THREE.Vector3) => boolean): number {
  const p = g.getAttribute('position')
  const col = new THREE.Color(hex)
  const c = g.getAttribute('color')
  const is = (i: number) => abs(c.getX(i) - col.r) < 1e-4 && abs(c.getY(i) - col.g) < 1e-4 && abs(c.getZ(i) - col.b) < 1e-4
  let area = 0
  const [a, b, d] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  for (let t = 0; t < p.count; t += 3) {
    if (!(is(t) && is(t + 1) && is(t + 2))) continue
    a.fromBufferAttribute(p, t)
    b.fromBufferAttribute(p, t + 1)
    d.fromBufferAttribute(p, t + 2)
    const n = new THREE.Vector3().crossVectors(b.clone().sub(a), d.clone().sub(a))
    const ar = n.length() / 2
    if (ar < 1e-12) continue
    n.normalize()
    const cen = a.clone().add(b).add(d).divideScalar(3)
    if (only && !only(cen)) continue
    if (!axis) {
      if (n.dot(new THREE.Vector3(cen.x, 0, cen.z)) > 0) area += ar
    } else {
      const ax = axis.clone().normalize()
      if ((Math.acos(Math.min(1, abs(n.dot(ax)))) * 180) / Math.PI < 30) continue // a cap disc
      if (n.dot(cen.clone().sub(ax.clone().multiplyScalar(cen.dot(ax)))) > 0) area += ar
    }
  }
  return area
}

describe('humanoid figures v3: real soldiers (BL-98, BL-88, BL-31, BL-40)', () => {
  it('the figure is 8 meshes named body, armL, armR, thighL, thighR, shinL, shinR and gun', () => {
    const { bot, meshes } = setup()
    expect(
      meshes(bot.id)
        .map((m) => m.name)
        .sort(),
    ).toEqual([...PART_NAMES].sort())
    expect(meshes(bot.id)).toHaveLength(8)
  })

  it('each figure has exactly one material, a MeshStandardMaterial with vertexColors true, shared by all 8 meshes; two figures do not share a material; setting one figure\'s death fade leaves the other at opacity 1', () => {
    const { state, views, bot, meshes } = setup()
    const other = state.bots[1]!
    views.update(state)
    const mats = new Set(meshes(bot.id).map(material))
    expect(mats.size).toBe(1)
    expect([...mats][0]!).toBeInstanceOf(THREE.MeshStandardMaterial)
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
    expect(root(bot.id).visible).toBe(true)
    state.tick += ticks(0.25)
    views.update(state)
    expect(root(bot.id).visible).toBe(false)
  })

  it('the near figure has 12,000 to 16,000 triangles with the rifle and at most 16,000 with every gun class, and per mesh at most 6,500 body, 1,600 an arm, 700 a thigh, 1,300 a shin and 2,800 the gun', () => {
    // near level: the figure stands within 10 m of the player; the gun is held to the class cap of its row in BL-99 (the upper end of the near range, at most 2,800)
    const { state, bot, views, part, meshes } = setup()
    const cap: Record<string, number> = { body: 6500, armL: 1600, armR: 1600, thighL: 700, thighR: 700, shinL: 1300, shinR: 1300 }
    for (const cls of Object.keys(GUN_OF) as GunClass[]) {
      bot.weapon = GUN_OF[cls]
      views.update(state)
      for (const [n, c] of Object.entries(cap)) expect(triangles(part(bot.id, n).geometry), `${cls} ${n}`).toBeLessThanOrEqual(c)
      expect(triangles(part(bot.id, 'gun').geometry), `${cls} gun`).toBeLessThanOrEqual(Math.min(2800, NEAR_GUN_CAP[cls]))
      const total = meshes(bot.id).reduce((t, m) => t + triangles(m.geometry), 0)
      expect(total, `${cls} total`).toBeLessThanOrEqual(16000)
      if (cls === 'rifle') {
        expect(total, 'rifle total').toBeGreaterThanOrEqual(12000)
        expect(total, 'rifle total').toBeLessThanOrEqual(16000)
      }
    }
  })

  it('body, arm, thigh and shin geometry is built once per team and level of detail (BL-103): two figures of the same team and level have the same geometry objects for body, arms, thighs and shins, and for the gun of the same class and level; left and right parts are separate cached geometries (mirrored by building the vertices, never by a negative scale), so the comparison is left with left and right with right', () => {
    const { state, part, meshes, views, place } = setup()
    for (const level of ['near', 'far'] as const) {
      for (const team of ['A', 'B'] as const) {
        const [a, b] = state.bots.filter((x) => x.team === team)
        expect(a && b).toBeTruthy()
        // one player position serves one figure at a time: the second figure stands where the first one does
        place(a!, level === 'near' ? 5 : 20)
        b!.pos = [...a!.pos]
        views.update(state)
        for (const n of ['body', 'armL', 'armR', 'thighL', 'thighR', 'shinL', 'shinR']) expect(part(a!.id, n).geometry, `${team} ${level} ${n}`).toBe(part(b!.id, n).geometry)
        b!.weapon = a!.weapon
        views.update(state)
        expect(part(a!.id, 'gun').geometry).toBe(part(b!.id, 'gun').geometry)
        expect(part(a!.id, 'armL').geometry).not.toBe(part(a!.id, 'armR').geometry)
        expect(part(a!.id, 'thighL').geometry).not.toBe(part(a!.id, 'thighR').geometry)
        expect(part(a!.id, 'shinL').geometry).not.toBe(part(a!.id, 'shinR').geometry)
        for (const m of meshes(a!.id)) expect([m.scale.x, m.scale.y, m.scale.z], m.name).toEqual([1, 1, 1]) // never mirrored by a negative scale
      }
    }
  })

  it('twelve figures add at most 96 meshes and 96 draw objects; on Longshore 15 figures add at most 120', () => {
    const count = (state: ReturnType<typeof createState>) => {
      const views = createActorViews()
      views.update(state)
      let meshes = 0
      let draws = 0
      views.group.traverse((o) => ((o as THREE.Mesh).isMesh && o.name !== 'blobs' ? meshes++ : 0)) // the blob shadow (BL-115 S7) is counted apart, +1 draw call
      views.group.traverseVisible((o) => ((o as THREE.Mesh).isMesh && o.name !== 'blobs' ? draws++ : 0))
      return { meshes, draws, figures: views.group.children.filter((c) => c.userData.actorId !== undefined).length }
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

  both('a standing figure\'s body, thighs and shins lie inside 0.6 x 1.8 x 0.6 at yaw 0, every vertex of body is within 0.35 m horizontally of the centre line at yaw 45 degrees and the arms within 0.55 m, no vertex of any mesh is below y -0.01, thigh and shin vertices are at y 0.90 or lower, the carrier and the belt at y 0.90 or higher, the arms lie within |x| 0.30 and |z| 0.55, the shoulder width is at most 0.44 m (the x extent of the coyote-coloured and camo-kind vertices of `body` above y 1.30 together with the vertices of both arms above y 1.30), the highest vertex of the helmet is at y 1.796 to 1.800, the gloves lie within |z| 0.52, the hydration pack ends at z +0.26 or less and the butt pack at z +0.15 or less', (level) => {
    const { state, bot, views, verts, part, token, kind, bounds } = setup(level)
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
    expect(Math.max(abs(arms.min.z), abs(arms.max.z))).toBeLessThanOrEqual(0.55)
    expect(bounds(verts(bot.id, PART_NAMES)).min.y).toBeGreaterThanOrEqual(-0.01)
    for (const v of verts(bot.id, ['thighL', 'thighR', 'shinL', 'shinR'])) expect(v.y).toBeLessThanOrEqual(0.9 + EPS)
    const carrierOrBelt = (_n: string, g: THREE.BufferGeometry) => {
      const web = new Set(kind(g, MK.web))
      return [...token(g, NEUTRAL_TOKENS.coyote), ...token(g, NEUTRAL_TOKENS.black).filter((i) => web.has(i))]
    }
    for (const v of verts(bot.id, ['body'], carrierOrBelt)) expect(v.y).toBeGreaterThanOrEqual(0.9 - EPS)
    // the shoulder width: coyote and camo-kind vertices of body above y 1.30 together with the vertices of both arms above y 1.30
    const wide = [
      ...verts(bot.id, ['body'], (_n, g) => [...new Set([...kind(g, MK.camo), ...token(g, NEUTRAL_TOKENS.coyote)])]),
      ...verts(bot.id, ['armL', 'armR']),
    ].filter((v) => v.y > 1.3)
    const xs = wide.map((v) => v.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(0.44)
    // the helmet is the camo-kind vertices of body above y 1.55
    const helmet = verts(bot.id, ['body'], (_n, g) => kind(g, MK.camo)).filter((v) => v.y > 1.55)
    expect(Math.max(...helmet.map((v) => v.y))).toBeGreaterThanOrEqual(1.796)
    expect(Math.max(...helmet.map((v) => v.y))).toBeLessThanOrEqual(1.8)
    for (const v of verts(bot.id, ['armL', 'armR'], (_n, g) => token(g, NEUTRAL_TOKENS.gloves))) expect(abs(v.z)).toBeLessThanOrEqual(0.52)
    const pack = verts(bot.id, ['body'], (_n, g) => token(g, NEUTRAL_TOKENS.coyote)).filter((v) => v.z > 0)
    expect(Math.max(...pack.map((v) => v.z))).toBeLessThanOrEqual(0.26 + EPS)
    const butt = pack.filter((v) => v.y < 1.02) // below the plate bags, which start at y 1.03
    expect(Math.max(...butt.map((v) => v.z))).toBeLessThanOrEqual(0.15 + EPS)
    // yaw 45: every body vertex within 0.35 m horizontally of the centre line, the arms within 0.55 m
    bot.yaw = Math.PI / 4
    views.update(state)
    for (const v of verts(bot.id, ['body'])) expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(0.35)
    for (const v of verts(bot.id, ['armL', 'armR'])) expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(0.55)
    expect(part(bot.id, 'gun')).toBeDefined()
  })

  both('standing, the sole of each shin is at y 0 within 0.01 m, the knee pivot is 0.44 m below the hip pivot, the thigh is 0.44 m and the shin 0.46 m long within 0.02 m', (level) => {
    const { state, bot, views, root, verts, bounds } = setup(level)
    bot.yaw = 0
    views.update(state)
    const r = root(bot.id)
    r.updateMatrixWorld(true)
    for (const side of ['L', 'R']) {
      const hip = r.getObjectByName(`hip${side}`)!.getWorldPosition(new THREE.Vector3())
      const knee = r.getObjectByName(`knee${side}`)!.getWorldPosition(new THREE.Vector3())
      expect(hip.y - knee.y).toBeCloseTo(0.44, 2)
      const shin = verts(bot.id, [`shin${side}`])
      expect(abs(Math.min(...shin.map((v) => v.y)))).toBeLessThanOrEqual(0.01)
      const thighY = bounds(verts(bot.id, [`thigh${side}`]))
      expect(thighY.max.y - thighY.min.y).toBeGreaterThanOrEqual(0.42)
      expect(thighY.max.y - thighY.min.y).toBeLessThanOrEqual(0.46)
    }
    const shinBox = bounds(verts(bot.id, ['shinL']))
    expect(shinBox.max.y - shinBox.min.y).toBeGreaterThanOrEqual(0.44)
    expect(shinBox.max.y - shinBox.min.y).toBeLessThanOrEqual(0.48)
  })

  both('a crouching figure is 1.2 m tall (the highest vertex of all 8 meshes is at y 1.17 to 1.23; boot vertices below the floor are not counted)', (level) => {
    const { state, bot, views, verts, bounds } = setup(level)
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    const top = bounds(verts(bot.id, PART_NAMES)).max.y
    expect(top).toBeGreaterThan(1.17)
    expect(top).toBeLessThan(1.23)
    expect(BODY.crouchHeight).toBe(1.2)
  })

  both('a crouching figure keeps full-length legs: scale of every thigh and shin mesh and pivot is 1 in all axes', (level) => {
    const { state, bot, views, root } = setup(level)
    bot.stance = 'crouch'
    views.update(state)
    for (const n of ['thighL', 'thighR', 'shinL', 'shinR', 'hipL', 'hipR', 'kneeL', 'kneeR']) expect(root(bot.id).getObjectByName(n)!.scale.toArray(), n).toEqual([1, 1, 1])
  })

  both('a crouching figure\'s knee is bent 120 degrees within 5 degrees (the angle between the hip-to-knee and knee-to-ankle directions, read from the world matrices of the hip and knee pivots: thigh 62 degrees forward plus shin 58 degrees back; the knee-to-ankle direction is the knee pivot\'s local -y axis in world space), its hip pivot is at y 0.45 within 0.02, and its knee pivot is inside the hit box with at least 0.08 m margin to the box face at z -0.30', (level) => {
    const { state, bot, views, root } = setup(level)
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
      expect(abs(hip.y - feet.y - 0.45)).toBeLessThanOrEqual(0.02)
      const k = knee.clone().sub(feet)
      expect(k.z).toBeGreaterThanOrEqual(-0.3 + 0.08)
      expect(abs(k.x)).toBeLessThanOrEqual(0.3)
    }
  })

  both('a crouching figure\'s thighs and shins lie inside |x| and |z| at most 0.30 (the boot toe counts)', (level) => {
    const { state, bot, views, verts, bounds } = setup(level)
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    const b = bounds(verts(bot.id, ['thighL', 'thighR', 'shinL', 'shinR']))
    for (const v of [b.min.x, b.max.x, b.min.z, b.max.z]) expect(abs(v)).toBeLessThanOrEqual(0.3 + EPS)
  })

  both('a crouching figure\'s body vertices lie within |x| at most 0.30 and |z| at most 0.42, the upper body is moved back (+z) by the hunch 0.07 as in the code today (the lean carries the helmet and the backpack past the box face; drawing only, the hit box is unchanged)', (level) => {
    const { state, bot, views, verts, bounds, root } = setup(level)
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    const b = bounds(verts(bot.id, ['body']))
    expect(Math.max(abs(b.min.x), abs(b.max.x))).toBeLessThanOrEqual(0.3 + EPS)
    expect(Math.max(abs(b.min.z), abs(b.max.z))).toBeLessThanOrEqual(0.42)
    expect(root(bot.id).getObjectByName('upper')!.position.z).toBeCloseTo(0.07, 9)
  })

  both('in the crouch no vertex of body, the arms, the thighs or the gun is below y -0.01, and the shins\' boot part is below the floor by at most 0.18 m (toe down; the cost of the 8-mesh choice, judged at PLAYTEST)', (level) => {
    const { state, bot, views, verts, bounds } = setup(level)
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    expect(bounds(verts(bot.id, ['body', 'armL', 'armR', 'thighL', 'thighR', 'gun'])).min.y).toBeGreaterThanOrEqual(-0.01)
    expect(bounds(verts(bot.id, ['shinL', 'shinR'])).min.y).toBeGreaterThanOrEqual(-0.18 - EPS)
  })

  both('a crouching figure leans forward: the body\'s helmet is in front of (lower z than) its pelvis', (level) => {
    const { state, bot, views, verts, kind, part } = setup(level)
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    // the pelvis band: the vertices at y 0.90 to 1.04 in the standing frame (the geometry's own y), excluding the backpack, z less than +0.12
    const geo = part(bot.id, 'body').geometry
    const p = geo.getAttribute('position')
    const band = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) >= 0.9 - EPS && p.getY(i) <= 1.04 + EPS && p.getZ(i) < 0.12)
    const helmet = verts(bot.id, ['body'], (_n, g) => kind(g, MK.camo).filter((i) => g.getAttribute('position').getY(i) > 1.55))
    const pelvis = verts(bot.id, ['body'], () => band)
    const mid = (vs: THREE.Vector3[]) => (Math.max(...vs.map((v) => v.z)) + Math.min(...vs.map((v) => v.z))) / 2
    expect(band.length).toBeGreaterThan(0)
    expect(mid(helmet)).toBeLessThan(mid(pelvis))
  })

  both('a crouching figure\'s arms and gloves lie within |x| at most 0.30 and |z| at most 0.45, and no vertex of them is below y -0.01', (level) => {
    const { state, bot, views, verts, bounds } = setup(level)
    bot.yaw = 0
    bot.stance = 'crouch'
    views.update(state)
    const b = bounds(verts(bot.id, ['armL', 'armR']))
    expect(Math.max(abs(b.min.x), abs(b.max.x))).toBeLessThanOrEqual(0.3)
    expect(Math.max(abs(b.min.z), abs(b.max.z))).toBeLessThanOrEqual(0.45)
    expect(b.min.y).toBeGreaterThanOrEqual(-0.01)
  })

  both('a walking figure\'s thighs swing +-0.61 rad in opposite phase, the back-swinging knee bends between 0 and 0.70 rad and reaches at least 0.6 rad at some phase, the forward knee bends between 0.09 and 0.26 rad, no knee bend is below 0, no vertex of `body`, the arms, the thighs or the gun is below y -0.01 and the boot-token and sole-token vertices of the shins are not below y -0.05 (the rigid boot\'s toe in the stance phase), and the shoulder pivots do not swing (only sway); the test samples 64 phases per cycle and checks the thigh and knee formula (s = sin(2 pi phase), knee 0.09 + 0.17 s forward, 0.70 (-s) back)', (level) => {
    const { state, bot, views, root, verts, token, bounds } = setup(level)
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
          maxBack = Math.max(maxBack, bend)
        }
      }
      expect(bounds(verts(bot.id, ['body', 'armL', 'armR', 'thighL', 'thighR', 'gun'])).min.y).toBeGreaterThanOrEqual(-0.01)
      expect(bounds(verts(bot.id, ['shinL', 'shinR'], (_n, g) => [...token(g, NEUTRAL_TOKENS.boots), ...token(g, NEUTRAL_TOKENS.sole)])).min.y).toBeGreaterThanOrEqual(-0.05)
      for (const n of ['shoulderL', 'shoulderR']) expect(abs(rot(n))).toBeLessThanOrEqual(0.021)
    }
    expect(maxBack).toBeGreaterThanOrEqual(0.6)
  })

  it('actorPose returns sprint when sprinting is true and speed is 0.5 m/s or more, walk when not sprinting, crouch for a crouching sprinter, dead for a dead one', () => {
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

  both('a sprinting figure\'s thighs swing +-0.87 rad, a knee bends up to 1.22 rad, the body leans forward 0.17 rad within 0.02, using the sprint formula above at 64 phases per cycle, no vertex of body, the arms, the thighs or the gun is below y -0.01 and the shins\' boot-token and sole-token vertices are not below y -0.05, body lies within |x| at most 0.30 and |z| at most 0.35, and the arms lie within |x| at most 0.30 and |z| at most 0.57', (level) => {
    const { state, bot, views, root, verts, token, bounds } = setup(level)
    bot.yaw = 0
    bot.vel = [6.5, 0, 0] // the sprint lean is reached at sprint speed (BL-115 S3)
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
      expect(bounds(verts(bot.id, ['body', 'armL', 'armR', 'thighL', 'thighR', 'gun'])).min.y).toBeGreaterThanOrEqual(-0.01)
      expect(bounds(verts(bot.id, ['shinL', 'shinR'], (_n, g) => [...token(g, NEUTRAL_TOKENS.boots), ...token(g, NEUTRAL_TOKENS.sole)])).min.y).toBeGreaterThanOrEqual(-0.05)
      const b = bounds(verts(bot.id, ['body']))
      expect(Math.max(abs(b.min.x), abs(b.max.x))).toBeLessThanOrEqual(0.3 + EPS)
      expect(Math.max(abs(b.min.z), abs(b.max.z))).toBeLessThanOrEqual(0.35 + EPS)
      const a = bounds(verts(bot.id, ['armL', 'armR']))
      expect(Math.max(abs(a.min.x), abs(a.max.x))).toBeLessThanOrEqual(0.3 + EPS)
      expect(Math.max(abs(a.min.z), abs(a.max.z))).toBeLessThanOrEqual(0.57)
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

  it('the swing phase advances by speed / 1.5 cycles per second in walk and in sprint, and not in idle, crouch or dead', () => withMotion(false, () => {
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
  }))

  it('at a constant speed, 60 calls of `update(state, 1/60)` advance the swing phase by speed / 1.5 cycles: a walk at 4 m/s completes twice as many swing cycles as a walk at 2 m/s; the phase does not advance while the pose is idle, crouch or dead', () => withMotion(false, () => {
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
  }))

  both('team colour is on both upper arms, the chest and the back and on nothing else: for each team the vertices of armL and armR that carry the team token form a band at least 0.075 m long between 0.25 and 0.55 of the way from shoulder to elbow; body has team-token vertices forming a chest patch at least 0.18 x 0.12 m on the front (z less than 0, at y 1.26 to 1.40 within 0.03) and a back panel at least 0.21 x 0.135 m on the back (z greater than 0); the back panel\'s outermost z is the largest z of any body vertex in its x and y rectangle (nothing covers it); the team-mark area (the sum of the areas of the team-token triangles that face away from the figure, as "Team colour" defines it: body marks by the normal\'s positive horizontal dot product with the centroid minus (0, centroid.y, 0), arm marks by normals pointing away from the arm axis, cap discs within 30 degrees of the arm axis excluded) is between 0.10 and 0.22 m2; placement: every team-token vertex of `body` lies in the chest-patch box (x -0.14 to 0.14, y 1.23 to 1.43, z -0.22 to -0.13) or in the back-panel box (x -0.14 to 0.14, y 1.22 to 1.43, z 0.12 to 0.27; wide in z because the build puts the panel on the hydration pack or moves the pack, see "Team colour"), every team-token vertex of an arm lies in that arm\'s armband band (0.25 to 0.55 of the way from shoulder pivot to elbow-pad centre, within 0.08 m of that axis; the prototype\'s band radius is 0.06), and the other team\'s token is absent from the whole figure', (level) => {
    const { state, views, part, token, verts, kind, place, root } = setup(level)
    expect(new Set(state.bots.map((b) => b.team)).size).toBe(2)
    for (const bot of [state.bots.find((b) => b.team === 'A')!, state.bots.find((b) => b.team === 'B')!]) {
      place(bot)
      bot.yaw = 0
      views.update(state)
      const T = TEAM_TOKENS[bot.team]
      const other = TEAM_TOKENS[bot.team === 'A' ? 'B' : 'A']
      // each arm: a band between 0.25 and 0.55 of the way from the shoulder pivot (the origin of the arm geometry) to the elbow-pad centre
      for (const n of ['armL', 'armR']) {
        const g = part(bot.id, n).geometry
        const p = g.getAttribute('position')
        const pad = new THREE.Vector3()
        const padIdx = token(g, NEUTRAL_TOKENS.ranger)
        for (const i of padIdx) pad.add(new THREE.Vector3().fromBufferAttribute(p, i))
        pad.divideScalar(padIdx.length)
        const ts: number[] = []
        for (const i of token(g, T)) {
          const v = new THREE.Vector3().fromBufferAttribute(p, i)
          const t = v.dot(pad) / pad.lengthSq()
          ts.push(t)
          expect(t, `${bot.team} ${n} band position`).toBeGreaterThanOrEqual(0.25)
          expect(t, `${bot.team} ${n} band position`).toBeLessThanOrEqual(0.55)
          expect(v.clone().sub(pad.clone().multiplyScalar(t)).length(), `${bot.team} ${n} band radius`).toBeLessThanOrEqual(0.08)
        }
        expect(ts.length, n).toBeGreaterThan(0)
        expect((Math.max(...ts) - Math.min(...ts)) * pad.length(), `${n} band length`).toBeGreaterThanOrEqual(0.075)
      }
      // body: a chest patch on the front, a back panel on the back, nothing covering the panel, every team-token vertex inside one of two boxes
      const body = part(bot.id, 'body').geometry
      const bp = body.getAttribute('position')
      const marks = token(body, T)
      const front = marks.filter((i) => bp.getZ(i) < 0)
      const back = marks.filter((i) => bp.getZ(i) > 0)
      expect(front.length + back.length).toBe(marks.length)
      const ext = (is: number[], a: 'getX' | 'getY') => Math.max(...is.map((i) => bp[a](i))) - Math.min(...is.map((i) => bp[a](i)))
      expect(ext(front, 'getX')).toBeGreaterThanOrEqual(0.18)
      expect(ext(front, 'getY')).toBeGreaterThanOrEqual(0.12)
      expect(ext(back, 'getX')).toBeGreaterThanOrEqual(0.21)
      expect(ext(back, 'getY')).toBeGreaterThanOrEqual(0.135)
      expect(Math.min(...front.map((i) => bp.getY(i)))).toBeGreaterThanOrEqual(1.26 - 0.03)
      expect(Math.max(...front.map((i) => bp.getY(i)))).toBeLessThanOrEqual(1.4 + 0.03)
      const [bx0, bx1] = [Math.min(...back.map((i) => bp.getX(i))), Math.max(...back.map((i) => bp.getX(i)))]
      const [by0, by1] = [Math.min(...back.map((i) => bp.getY(i))), Math.max(...back.map((i) => bp.getY(i)))]
      const behind = Array.from({ length: bp.count }, (_, i) => i).filter((i) => bp.getX(i) >= bx0 - EPS && bp.getX(i) <= bx1 + EPS && bp.getY(i) >= by0 - EPS && bp.getY(i) <= by1 + EPS)
      expect(Math.max(...back.map((i) => bp.getZ(i))), 'nothing covers the back panel').toBeGreaterThanOrEqual(Math.max(...behind.map((i) => bp.getZ(i))) - EPS)
      // the same rule on the surface, not only on the vertices: a ray from behind at five points of the panel first hits the panel
      views.update(state)
      root(bot.id).updateMatrixWorld(true)
      const ray = new THREE.Raycaster()
      const colour = body.getAttribute('color')
      const want = new THREE.Color(T)
      for (const [fx, fy] of [[0, 1.3], [0.05, 1.28], [-0.05, 1.34], [0.06, 1.33], [-0.06, 1.27]] as const) {
        ray.set(new THREE.Vector3(bot.pos[0] + fx, bot.pos[1] + fy, bot.pos[2] + 1), new THREE.Vector3(0, 0, -1))
        const face = ray.intersectObject(part(bot.id, 'body'))[0]!.face!
        const seen = [colour.getX(face.a), colour.getY(face.a), colour.getZ(face.a)]
        const off = Math.max(abs(seen[0]! - want.r), abs(seen[1]! - want.g), abs(seen[2]! - want.b))
        expect(off, `${bot.team} panel point ${fx}, ${fy} is seen from behind`).toBeLessThan(1e-4)
      }
      for (const i of marks) {
        const [x, y, z] = [bp.getX(i), bp.getY(i), bp.getZ(i)]
        const inChest = abs(x) <= 0.14 && y >= 1.23 && y <= 1.43 && z >= -0.22 && z <= -0.13
        const inBack = abs(x) <= 0.14 && y >= 1.22 && y <= 1.43 && z >= 0.12 && z <= 0.27
        expect(inChest || inBack, `${bot.team} team-token vertex ${i} is in a mark box`).toBe(true)
      }
      // the area of the marks that face away from the figure
      let area = markArea(body, T)
      for (const n of ['armL', 'armR']) {
        const g = part(bot.id, n).geometry
        const p = g.getAttribute('position')
        const pad = new THREE.Vector3()
        const padIdx = token(g, NEUTRAL_TOKENS.ranger)
        for (const i of padIdx) pad.add(new THREE.Vector3().fromBufferAttribute(p, i))
        area += markArea(g, T, pad.divideScalar(padIdx.length))
      }
      expect(area, `${bot.team} team-mark area`).toBeGreaterThanOrEqual(0.1)
      expect(area, `${bot.team} team-mark area`).toBeLessThanOrEqual(0.22)
      // the other team's token is nowhere, and the legs and the gun carry neither
      for (const n of PART_NAMES) expect(token(part(bot.id, n).geometry, other), `${bot.team} ${n}`).toEqual([])
      for (const n of ['thighL', 'thighR', 'shinL', 'shinR', 'gun']) expect(token(part(bot.id, n).geometry, T), `${bot.team} ${n}`).toEqual([])
      expect(verts(bot.id, ['body'], () => kind(body, MK.camo).filter((i) => marks.includes(i)))).toEqual([])
    }
  })

  both('the carrier is sand: every carrier vertex has exactly the colour `NEUTRAL_TOKENS.coyote` 0x7d6c52, the token is at least 20 CIE76 from both team tokens (unlit, computed 46.4 and 50.2), and the carrier token is at least 10 CIE76 (unlit) from every camo tone of both teams (computed: 11.0 or more, the Ashfall tones as moved in "Colours (tokens)")', (level) => {
    const { state, bot, views, part, token, kind, verts } = setup(level)
    bot.yaw = 0
    views.update(state)
    const g = part(bot.id, 'body').geometry
    const p = g.getAttribute('position')
    // the hydration pack's zip is the one other web part in the box (NEUTRAL_TOKENS.black, 0.0024 m thick); it is left out by its token (BL-98, round 2 of the spec review)
    const skip = new Set([...token(g, TEAM_TOKENS.A), ...token(g, TEAM_TOKENS.B), ...token(g, NEUTRAL_TOKENS.balaclava), ...token(g, NEUTRAL_TOKENS.black)])
    const cloth = new Set([...kind(g, MK.web), ...kind(g, MK.fabric)])
    const carrier = Array.from({ length: p.count }, (_, i) => i).filter((i) => cloth.has(i) && !skip.has(i) && abs(p.getX(i)) <= 0.23 && p.getY(i) >= 1.01 && p.getY(i) <= 1.48 && p.getZ(i) >= -0.22 && p.getZ(i) <= 0.23)
    expect(carrier.length).toBeGreaterThan(100)
    const coyote = new Set(token(g, NEUTRAL_TOKENS.coyote))
    for (const i of carrier) expect(coyote.has(i), `carrier vertex ${i} is coyote`).toBe(true)
    // read through the mesh matrices: the same vertices, world minus feet, lie in the carrier box
    const world = verts(bot.id, ['body'], () => carrier)
    expect(world).toHaveLength(carrier.length)
    for (const v of world) expect(Math.abs(v.x) <= 0.23 && v.y >= 1.01 && v.y <= 1.48 && v.z >= -0.22 && v.z <= 0.23, `carrier vertex at ${v.toArray().join()} is in the box`).toBe(true)
    for (const team of ['A', 'B'] as const) {
      expect(cie76Hex(NEUTRAL_TOKENS.coyote, TEAM_TOKENS[team])).toBeGreaterThanOrEqual(20)
      for (const tone of [...CAMO_TOKENS.A, ...CAMO_TOKENS.B]) expect(cie76Hex(NEUTRAL_TOKENS.coyote, tone), `camo 0x${tone.toString(16)}`).toBeGreaterThanOrEqual(10)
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

  it('GUN_MOUNT.rifle is pos (0.0837, 0.5125, -0.1108) within 0.005, pitch -0.45 and yaw 0.12 within 0.01', () => {
    const m = GUN_MOUNT.rifle
    // the derivation: the prototype's pocket (0.085, 0.49, -0.10) plus the carbine's rotation applied to the gun-frame offset (0, 0.025, 0)
    const rot = new THREE.Euler(m.pitch, m.yaw, 0, 'YXZ')
    const derived = new THREE.Vector3(0, 0.025, 0).applyEuler(rot).add(new THREE.Vector3(0.085, 0.49, -0.1))
    expect(derived.distanceTo(new THREE.Vector3(...m.pos))).toBeLessThanOrEqual(0.005)
    expect(abs(m.pos[0] - 0.0837)).toBeLessThanOrEqual(0.005)
    expect(abs(m.pos[1] - 0.5125)).toBeLessThanOrEqual(0.005)
    expect(abs(m.pos[2] + 0.1108)).toBeLessThanOrEqual(0.005)
    expect(abs(m.pitch + 0.45)).toBeLessThanOrEqual(0.01)
    expect(abs(m.yaw - 0.12)).toBeLessThanOrEqual(0.01)
  })

  both("the figure's footprint, height and zones equal the hit box: BODY.width is 0.6, standing 1.8, crouched 1.2, and no file under `src/sim/` changes for BL-98 to BL-100: `git diff 69e090d -- src/sim` touches only `bots.ts`, `tuning.ts`, `bots.test.ts`, `tuning.test.ts` (and `selectors.ts` only where `radarModel` calls `guardReach`), the changes of BL-101", (level) => {
    expect(BODY.width).toBe(0.6)
    expect(BODY.standHeight).toBe(1.8)
    expect(BODY.crouchHeight).toBe(1.2)
    const { bot, views, state, verts, bounds } = setup(level)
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

  // ---- the lines that are written for the near level only (BL-103 lists which lines run again at the far level) -------------------------

  /** The clauses of the no-skin line that run at both levels (BL-98, BL-103): the nose bump and the relief are near only. */
  function noSkin(level: Level): { bot: ReturnType<typeof setup>['bot']; g: THREE.BufferGeometry; bala: Set<number>; p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute } {
    const { bot, part, token, kind } = setup(level)
    for (const n of PART_NAMES) expect(part(bot.id, n).geometry.getAttribute('mk').count, n).toBeGreaterThan(0)
    for (const n of PART_NAMES) expect(kind(part(bot.id, n).geometry, 5), `${n} has no skin`).toEqual([])
    const g = part(bot.id, 'body').geometry
    const p = g.getAttribute('position')
    const bala = new Set(token(g, NEUTRAL_TOKENS.balaclava))
    // the head-and-neck region: the head ellipsoid grown by 0.03 m (centre (0, 1.66, 0.006), radii (0.116, 0.138, 0.130)) and the neck cylinder |x|, |z| at most 0.08, y 1.51 to 1.552
    const inRegion = (i: number): boolean => {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
      return (x / 0.116) ** 2 + ((y - 1.66) / 0.138) ** 2 + ((z - 0.006) / 0.13) ** 2 <= 1 || (abs(x) <= 0.08 && abs(z) <= 0.08 && y >= 1.51 && y <= 1.552)
    }
    for (const i of kind(g, MK.fabric)) if (inRegion(i)) expect(bala.has(i), `head or neck vertex ${i}`).toBe(true)
    const lens = new Set(token(g, NEUTRAL_TOKENS.lens))
    for (const i of kind(g, MK.lens)) expect(lens.has(i)).toBe(true)
    // no skin-like token (hue 20 to 40 degrees, saturation 0.25 to 0.6, lightness 0.35 to 0.7 in HSL: the balaclava, the camo, the coyote and the lens pass) and no balaclava cloth below y 1.50
    const c = g.getAttribute('color')
    const hsl = { h: 0, s: 0, l: 0 }
    const colour = new THREE.Color()
    for (let i = 0; i < c.count; i++) {
      colour.setRGB(c.getX(i), c.getY(i), c.getZ(i), THREE.LinearSRGBColorSpace).getHSL(hsl, THREE.SRGBColorSpace)
      const skinLike = hsl.h * 360 >= 20 && hsl.h * 360 <= 40 && hsl.s >= 0.25 && hsl.s <= 0.6 && hsl.l >= 0.35 && hsl.l <= 0.7
      if (skinLike) throw new Error(`vertex ${i} of body has a skin-like colour (h ${(hsl.h * 360).toFixed(0)}, s ${hsl.s.toFixed(2)}, l ${hsl.l.toFixed(2)})`)
    }
    for (const i of bala) expect(p.getY(i), `balaclava vertex ${i}`).toBeGreaterThanOrEqual(1.5 - EPS)
    return { bot, g, bala, p }
  }

  it('the figure has no skin: no vertex of any mesh has the kind skin, every vertex of `body` of kind fabric inside the head-and-neck region (defined in the note below) carries the balaclava token, every vertex of kind lens carries the lens token, and the head has a nose bump (a balaclava-token vertex of `body` with z less than -0.104 (0.010 m ahead of the head front); the highest relief on the head is at most 0.014), no vertex of `body` carries a skin-like token and no balaclava-token vertex of `body` lies below y 1.50', () => {
    const { bala, p } = noSkin('near')
    const nose = [...bala].filter((i) => p.getZ(i) < -0.104)
    expect(nose.length, 'a nose bump').toBeGreaterThan(0)
    // the relief of a head vertex: its distance outside the head ellipsoid along the ray from the ellipsoid's centre, |v - c| (1 - 1 / |u|), u the vertex in ellipsoid units
    const c = [0, 1.66, 0.006]
    const r = [0.086, 0.108, 0.1]
    let relief = 0
    let heads = 0
    for (const i of bala) {
      if (p.getY(i) < 1.6 || p.getY(i) > 1.77) continue
      heads++
      const d = [p.getX(i) - c[0]!, p.getY(i) - c[1]!, p.getZ(i) - c[2]!]
      const u = Math.hypot(d[0]! / r[0]!, d[1]! / r[1]!, d[2]! / r[2]!)
      relief = Math.max(relief, Math.hypot(...(d as [number, number, number])) * (1 - 1 / u))
    }
    expect(heads, 'head vertices').toBeGreaterThan(100)
    expect(relief, 'the highest relief on the head').toBeLessThanOrEqual(0.014)
  })
  it('the figure has no skin at the far level: no vertex of kind skin, the head and neck carry the balaclava token and the lens the lens token (the nose bump may be dropped, BL-103) [far level, BL-103]', () => {
    noSkin('far')
  })

  it('the neck is short and the collar is camo: the highest camo-kind vertex of the collar (the camo-kind vertices of body with |x| at most 0.10 and y from 1.50 to 1.55) is at y 1.532 to 1.55 (so the cloth between the collar\'s rolled edge and the chin, 1.552 less that height, is at most 0.02 m, tested directly), and the visible neck, the balaclava-token vertices of body from y 1.50 up to y 1.552 (the lowest head vertex), is not empty (at least 24 vertices; the old clause "spans at most 0.06 m" could not fail, see the note)', () => {
    const { bot, part, token, kind } = setup()
    const g = part(bot.id, 'body').geometry
    const p = g.getAttribute('position')
    const collar = kind(g, MK.camo).filter((i) => abs(p.getX(i)) <= 0.1 && p.getY(i) >= 1.5 && p.getY(i) <= 1.55)
    expect(collar.length, 'collar vertices').toBeGreaterThan(0)
    const top = Math.max(...collar.map((i) => p.getY(i)))
    expect(top).toBeGreaterThanOrEqual(1.532)
    expect(top).toBeLessThanOrEqual(1.55)
    expect(1.552 - top, 'the cloth between the collar and the chin').toBeLessThanOrEqual(0.02)
    const neck = token(g, NEUTRAL_TOKENS.balaclava).filter((i) => p.getY(i) >= 1.5 - EPS && p.getY(i) <= 1.552)
    expect(neck.length, 'the visible neck').toBeGreaterThanOrEqual(24)
  })

  it('the glasses read: the lens-kind vertices of body form a strip at least 0.17 m wide and 0.035 m tall at y 1.65 to 1.70, in front of the head (z below -0.04), and poly-kind rim vertices of token NEUTRAL_TOKENS.rim (0x2e322e) lie above and below it', () => {
    const { bot, part, token, kind } = setup()
    const g = part(bot.id, 'body').geometry
    const p = g.getAttribute('position')
    const lens = kind(g, MK.lens)
    expect(lens.length).toBeGreaterThan(0)
    const front = lens.filter((i) => p.getZ(i) < -0.04) // the strip in front of the head; its ends wrap round towards the ears
    const xs = front.map((i) => p.getX(i))
    const ys = lens.map((i) => p.getY(i))
    expect(Math.max(...xs) - Math.min(...xs), 'strip width').toBeGreaterThanOrEqual(0.17)
    expect(Math.max(...ys) - Math.min(...ys), 'strip height').toBeGreaterThanOrEqual(0.035)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(1.65 - EPS)
    expect(Math.max(...ys)).toBeLessThanOrEqual(1.7 + EPS)
    const poly = new Set(kind(g, MK.poly))
    const rim = token(g, NEUTRAL_TOKENS.rim).filter((i) => poly.has(i))
    expect(NEUTRAL_TOKENS.rim).toBe(0x2e322e)
    expect(rim.some((i) => p.getY(i) > Math.max(...ys)), 'a rim above the lens').toBe(true)
    expect(rim.some((i) => p.getY(i) < Math.min(...ys)), 'a rim below the lens').toBe(true)
  })

  it('gloves and boots are leather: every vertex of armL and armR that carries NEUTRAL_TOKENS.gloves has the kind 8 (leather), every boot-token vertex of shinL and shinR has the kind 8, and the sole-token vertices stay poly (3)', () => {
    const { bot, part, token } = setup()
    for (const n of ['armL', 'armR']) {
      const g = part(bot.id, n).geometry
      const mk = g.getAttribute('mk')
      const gloves = token(g, NEUTRAL_TOKENS.gloves)
      expect(gloves.length, `${n} glove vertices`).toBeGreaterThan(0)
      for (const i of gloves) expect(mk.getX(i), `${n} glove vertex ${i}`).toBe(8)
    }
    for (const n of ['shinL', 'shinR']) {
      const g = part(bot.id, n).geometry
      const mk = g.getAttribute('mk')
      const boots = token(g, NEUTRAL_TOKENS.boots)
      expect(boots.length, `${n} boot vertices`).toBeGreaterThan(0)
      for (const i of boots) expect(mk.getX(i), `${n} boot vertex ${i}`).toBe(8)
      const sole = token(g, NEUTRAL_TOKENS.sole)
      expect(sole.length, `${n} sole vertices`).toBeGreaterThan(0)
      for (const i of sole) expect(mk.getX(i), `${n} sole vertex ${i}`).toBe(3)
    }
  })

  both('camo and kinds: every vertex of every mesh has the attribute mk (material kind); camo-kind vertices have the vertex colour white; no camo-kind vertex is in the gun mesh or carries the glove, boot, sole or balaclava token; camo-kind vertices are present in body, both arms, both thighs and both shins', (level) => {
    const { bot, part, token, kind } = setup(level)
    const white = new THREE.Color(0xffffff)
    for (const n of PART_NAMES) {
      const g = part(bot.id, n).geometry
      expect(g.getAttribute('mk'), `${n} has mk`).toBeDefined()
      expect(g.getAttribute('mk').count).toBe(g.getAttribute('position').count)
      const camo = kind(g, MK.camo)
      const c = g.getAttribute('color')
      for (const i of camo) expect([c.getX(i), c.getY(i), c.getZ(i)], `${n} camo vertex is white`).toEqual([white.r, white.g, white.b])
      const banned = new Set([NEUTRAL_TOKENS.gloves, NEUTRAL_TOKENS.boots, NEUTRAL_TOKENS.sole, NEUTRAL_TOKENS.balaclava].flatMap((h) => token(g, h)))
      for (const i of camo) expect(banned.has(i), n).toBe(false)
      if (n === 'gun') expect(camo, 'no camo on the gun').toEqual([])
      else expect(camo.length, `${n} has camo`).toBeGreaterThan(0)
    }
  })

  it('the figure\'s parts exist: each part below has at least 24 vertices of its token or kind inside its box, the figure standing at yaw 0, boxes in the figure frame (feet at y 0, facing -z, vertices read through the mesh matrices as the other tests do)', () => {
    const { bot, state, views, verts, token, kind } = setup()
    bot.yaw = 0
    views.update(state)
    type Box = [number, number, number, number, number, number]
    const inBox = (v: THREE.Vector3, b: Box) => v.x >= b[0] && v.x <= b[1] && v.y >= b[2] && v.y <= b[3] && v.z >= b[4] && v.z <= b[5]
    const has = (name: string, b: Box, pick: (g: THREE.BufferGeometry) => number[], label: string): THREE.Vector3[] => {
      const vs = verts(bot.id, [name], (_n, g) => pick(g)).filter((v) => inBox(v, b))
      expect(vs.length, label).toBeGreaterThanOrEqual(24)
      return vs
    }
    const both2 = (g: THREE.BufferGeometry, mk: number, hex: number) => {
      const k = new Set(kind(g, mk))
      return token(g, hex).filter((i) => k.has(i))
    }
    const N = NEUTRAL_TOKENS
    has('body', [-0.157, 0.157, 1.668, 1.838, -0.159, 0.175], (g) => kind(g, MK.camo), 'helmet cover')
    has('body', [-0.148, -0.08, 1.573, 1.7, -0.063, 0.087], (g) => both2(g, MK.poly, N.black), 'left headset cup')
    has('body', [0.08, 0.148, 1.573, 1.7, -0.063, 0.087], (g) => both2(g, MK.poly, N.black), 'right headset cup')
    const antenna = has('body', [-0.215, -0.15, 1.24, 1.7, -0.01, 0.105], (g) => both2(g, MK.poly, N.black), 'antenna')
    expect(Math.max(...antenna.map((v) => v.y))).toBeLessThanOrEqual(1.66 + 0.001)
    has('body', [-0.119, 0.119, 1.626, 1.726, -0.129, -0.004], (g) => kind(g, MK.lens), 'lens')
    has('body', [-0.165, 0.165, 1.23, 1.44, -0.125, -0.09], (g) => both2(g, MK.web, N.coyote), 'front plate bag')
    has('body', [-0.165, 0.165, 1.23, 1.44, 0.09, 0.11], (g) => both2(g, MK.web, N.coyote), 'back plate bag')
    for (const x of [-0.088, 0, 0.088]) has('body', [x - 0.043, x + 0.043, 1.06, 1.285, -0.246, -0.19], (g) => token(g, N.coyote), `pouch at x ${x}`)
    has('body', [-0.23, -0.18, 1.05, 1.3, -0.065, 0.085], (g) => token(g, N.coyote), 'radio pouch')
    has('body', [0.18, 0.23, 1.05, 1.25, -0.06, 0.08], (g) => token(g, N.coyote), 'first-aid pouch')
    has('body', [-0.14, 0.14, 1.09, 1.45, 0.17, 0.255], (g) => token(g, N.coyote), 'hydration pack')
    has('body', [-0.19, 0.19, 0.92, 1.03, -0.145, 0.145], (g) => both2(g, MK.web, N.black), 'belt')
    has('body', [-0.163, 0.163, 1.662, 1.735, -0.166, 0.182], (g) => both2(g, MK.poly, N.ranger), 'helmet rim')
    has('body', [-0.054, 0.054, 1.705, 1.808, -0.172, -0.082], (g) => both2(g, MK.poly, N.black), 'helmet front mount')
    has('body', [0.076, 0.148, 1.705, 1.765, -0.09, 0.1], (g) => both2(g, MK.poly, N.black), 'right side rail')
    has('body', [-0.148, -0.076, 1.705, 1.765, -0.09, 0.1], (g) => both2(g, MK.poly, N.black), 'left side rail')
    has('body', [0.035, 0.16, 1.445, 1.505, -0.15, 0.15], (g) => both2(g, MK.web, N.coyote), 'right shoulder strap')
    has('body', [-0.16, -0.035, 1.445, 1.505, -0.15, 0.15], (g) => both2(g, MK.web, N.coyote), 'left shoulder strap')
    const collar = verts(bot.id, ['body'], (_n, g) => kind(g, MK.camo)).filter((v) => inBox(v, [-0.105, 0.105, 1.47, 1.53, -0.105, 0.105]))
    expect(collar.length, 'collar region keeps camo vertices').toBeGreaterThanOrEqual(24)
    has('thighL', [-0.228, -0.186, 0.57, 0.77, -0.088, 0.088], (g) => kind(g, MK.camo), 'left thigh pocket')
    has('thighR', [0.186, 0.228, 0.57, 0.77, -0.088, 0.088], (g) => kind(g, MK.camo), 'right thigh pocket')
    has('shinL', [-0.169, -0.011, -0.03, 0.055, -0.225, 0.085], (g) => both2(g, MK.poly, N.sole), 'left sole')
    has('shinR', [0.011, 0.169, -0.03, 0.055, -0.225, 0.085], (g) => both2(g, MK.poly, N.sole), 'right sole')
    has('shinL', [-0.168, -0.012, 0.34, 0.51, -0.125, -0.01], (g) => both2(g, MK.poly, N.ranger), 'left knee pad')
    has('shinR', [0.012, 0.168, 0.34, 0.51, -0.125, -0.01], (g) => both2(g, MK.poly, N.ranger), 'right knee pad')
    has('shinL', [-0.172, -0.008, -0.01, 0.21, -0.22, 0.085], (g) => token(g, N.boots), 'left boot')
    has('shinR', [0.008, 0.172, -0.01, 0.21, -0.22, 0.085], (g) => token(g, N.boots), 'right boot')
    has('armR', [-0.066, 0.194, 1.099, 1.359, -0.401, -0.141], (g) => token(g, N.gloves), 'right glove on the grip')
    has('armL', [-0.088, 0.172, 1.059, 1.319, -0.586, -0.326], (g) => token(g, N.gloves), 'left glove under the handguard')
  })

  it('each arm\'s fixed elbow has an interior angle of 65 to 135 degrees', () => {
    const { bot, part, token } = setup()
    const angles: Record<string, number> = {}
    for (const n of ['armL', 'armR']) {
      const g = part(bot.id, n).geometry
      const p = g.getAttribute('position')
      const centre = (hex: number) => {
        const idx = token(g, hex)
        return idx.reduce((s, i) => s.add(new THREE.Vector3().fromBufferAttribute(p, i)), new THREE.Vector3()).divideScalar(idx.length)
      }
      const elbow = centre(NEUTRAL_TOKENS.ranger)
      const toShoulder = new THREE.Vector3(0, 0, 0).sub(elbow).normalize() // the shoulder pivot is the origin of the arm geometry
      const toGlove = centre(NEUTRAL_TOKENS.gloves).sub(elbow).normalize()
      angles[n] = (Math.acos(toShoulder.dot(toGlove)) * 180) / Math.PI
      expect(angles[n], n).toBeGreaterThanOrEqual(65)
      expect(angles[n], n).toBeLessThanOrEqual(135)
    }
  })

  it('each boot is at most 0.28 m long and 0.20 m high: the boot-token and sole-token vertices of a shin, standing, span at most 0.28 m in z and at most 0.20 m in y', () => {
    const { bot, verts, token } = setup()
    for (const n of ['shinL', 'shinR']) {
      const vs = verts(bot.id, [n], (_n, g) => [...token(g, NEUTRAL_TOKENS.boots), ...token(g, NEUTRAL_TOKENS.sole)])
      const b = new THREE.Box3().setFromPoints(vs)
      expect(b.max.z - b.min.z, n).toBeLessThanOrEqual(0.28)
      expect(b.max.y - b.min.y, n).toBeLessThanOrEqual(0.2)
    }
  })

  it('the thigh pocket is at most 0.035 m proud of the thigh surface: in every 0.05 m band of y, the largest distance of a thigh vertex from the thigh axis (horizontal, in x) is at most 0.035 m more than the radius of the thigh profile read at the top of that band, by linear interpolation between the profile points named in the thigh row of the table (0.092 at +0.04, 0.095 at -0.04, 0.09 at -0.16, 0.08 at -0.30, 0.07 at -0.40, 0.066 at -0.45, heights about the hip pivot)', () => {
    const { bot, part } = setup()
    const profile: [number, number][] = [[-0.45, 0.066], [-0.4, 0.07], [-0.3, 0.08], [-0.16, 0.09], [-0.04, 0.095], [0.04, 0.092]]
    const radius = (y: number) => {
      for (let k = 0; k < profile.length - 1; k++) {
        const [y0, r0] = profile[k]!
        const [y1, r1] = profile[k + 1]!
        if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0)
      }
      return y < -0.45 ? 0.066 : 0.092
    }
    for (const n of ['thighL', 'thighR']) {
      const p = part(bot.id, n).geometry.getAttribute('position') // hip-pivot coordinates: the thigh axis is x 0
      for (let top = 0; top > -0.45; top -= 0.05) {
        let widest = 0
        for (let i = 0; i < p.count; i++) if (p.getY(i) <= top + EPS && p.getY(i) > top - 0.05) widest = Math.max(widest, abs(p.getX(i)))
        expect(widest, `${n} band at ${top.toFixed(2)}`).toBeLessThanOrEqual(radius(top) + 0.035)
      }
    }
  })

  // ---- the far version (BL-103) -----------------------------------------------------------------------------------------------------

  it("a figure 20 m from the player has the far geometry in all 8 meshes (mesh.userData.lod is 'far', and the gun mesh's geometry is gunGeometry(cls, 'far')) and one 10 m away the near geometry ('near'); the mesh names, the pivots and the material object are the same in both", () => {
    const { state, bot, views, root, meshes, place, part } = setup()
    const names = (id: number) => meshes(id).map((m) => m.name)
    const pivots = (id: number) => ['hipL', 'hipR', 'kneeL', 'kneeR', 'shoulderL', 'shoulderR', 'upper', 'rig'].map((n) => root(id).getObjectByName(n)!.position.toArray())
    for (const cls of Object.keys(GUN_OF) as GunClass[]) {
      bot.weapon = GUN_OF[cls]
      place(bot, 10)
      views.update(state)
      const m0 = material(meshes(bot.id)[0]!)
      const near = { names: names(bot.id), pivots: pivots(bot.id) }
      expect(meshes(bot.id)).toHaveLength(8)
      for (const m of meshes(bot.id)) expect(m.userData.lod, `${cls} ${m.name} near`).toBe('near')
      expect(part(bot.id, 'gun').geometry, `${cls} near gun`).toBe(gunGeometry(cls, 'near'))
      place(bot, 20)
      views.update(state)
      for (const m of meshes(bot.id)) expect(m.userData.lod, `${cls} ${m.name} far`).toBe('far')
      expect(part(bot.id, 'gun').geometry, `${cls} far gun`).toBe(gunGeometry(cls, 'far'))
      expect(names(bot.id)).toEqual(near.names)
      expect(pivots(bot.id)).toEqual(near.pivots)
      expect(material(meshes(bot.id)[0]!)).toBe(m0)
    }
  })

  it('the switch has hysteresis: a figure moved from 10 m to 15.4 m stays near, to 15.6 m becomes far, back to 14.6 m stays far, to 14.4 m becomes near; a new figure at 15.0 m starts near and one at 15.1 m starts far; the distance is measured from state.player.pos with the player alive and with the player dead', () => {
    for (const playerAlive of [true, false]) {
      const { state, bot, views, meshes, place } = setup()
      state.player.alive = playerAlive
      const lod = () => meshes(bot.id)[0]!.userData.lod
      for (const [d, want] of [[10, 'near'], [15.4, 'near'], [15.6, 'far'], [14.6, 'far'], [14.4, 'near']] as const) {
        place(bot, d)
        views.update(state)
        expect(lod(), `${d} m, player alive ${playerAlive}`).toBe(want)
      }
      // a new figure starts near at 15.0 m and far at 15.1 m; the distance is the 3D one from state.player.pos
      for (const [d, want] of [[15.0, 'near'], [15.1, 'far']] as const) {
        const fresh = setup()
        fresh.state.player.alive = playerAlive
        const p = fresh.state.player.pos
        fresh.state.bots.push(createActor(70, 'A', [p[0] + d, p[1], p[2]], 0))
        fresh.views.update(fresh.state)
        expect(fresh.meshes(70)[0]!.userData.lod, `new figure at ${d} m`).toBe(want)
      }
    }
  })

  it('the far version has 2,000 to 3,000 triangles with the rifle and at most 3,000 with every gun class, and per mesh at most 1,200 body, 200 arm, 120 thigh, 180 shin and the far cap of BL-99 for the gun', () => {
    // far level: the figure stands 20 m from the player
    const { state, bot, views, part, meshes } = setup('far')
    const cap: Record<string, number> = { body: 1200, armL: 200, armR: 200, thighL: 120, thighR: 120, shinL: 180, shinR: 180 }
    for (const cls of Object.keys(GUN_OF) as GunClass[]) {
      bot.weapon = GUN_OF[cls]
      views.update(state)
      for (const m of meshes(bot.id)) expect(m.userData.lod, `${cls} ${m.name}`).toBe('far')
      for (const [n, c] of Object.entries(cap)) expect(triangles(part(bot.id, n).geometry), `${cls} ${n}`).toBeLessThanOrEqual(c)
      expect(triangles(part(bot.id, 'gun').geometry), `${cls} gun`).toBeLessThanOrEqual(FAR_GUN_CAP[cls])
      const total = meshes(bot.id).reduce((t, m) => t + triangles(m.geometry), 0)
      expect(total, `${cls} total`).toBeLessThanOrEqual(3000)
      if (cls === 'rifle') {
        expect(total, 'rifle total').toBeGreaterThanOrEqual(2000)
        expect(total, 'rifle total').toBeLessThanOrEqual(3000)
      }
    }
  })
  it("the far version has the same bounds as the near one: the BL-98 lines listed under this line, by their exact titles as they read after this task, run again with the figure at 20 m (mesh.userData.lod 'far') and pass with the far numbers where they differ (the team-token area at least the near area; the triangle caps are the far numbers of this requirement and are tested by the far triangle line above, not by the near cap line), and the 0.5 m gun rule of BL-99 holds for the far gun geometry", () => {
    // the far runs of the BL-98 lines are the "[far level, BL-103]" tests above (their figures carry the far gun now); the gun rule: no gun goes beyond z -0.80
    // (0.5 m ahead of the hit box face at z -0.30), standing, crouched, sprinting and at the extremes of the idle sway
    for (const cls of Object.keys(GUN_OF) as GunClass[]) {
      const minZ = (pose: (b: ReturnType<typeof setup>['bot']) => void, sway = 0): number => {
        const { state, bot, views, root } = setup('far')
        bot.weapon = GUN_OF[cls]
        bot.yaw = 0
        pose(bot)
        views.update(state)
        const upper = root(bot.id).getObjectByName('upper')!
        if (sway) upper.rotation.x = sway
        root(bot.id).updateMatrixWorld(true)
        const gun = root(bot.id).getObjectByName('gun') as THREE.Mesh
        expect(gun.userData.lod, `${cls} far gun mesh`).toBe('far')
        expect(gun.geometry, `${cls} far gun geometry`).toBe(gunGeometry(cls, 'far'))
        return new THREE.Box3().setFromObject(gun, true).min.z - bot.pos[2]
      }
      expect(minZ(() => {}), `${cls} standing`).toBeGreaterThanOrEqual(-0.8)
      expect(minZ((b) => (b.stance = 'crouch')), `${cls} crouched`).toBeGreaterThanOrEqual(-0.8)
      expect(minZ((b) => ((b.sprinting = true), (b.vel = [0, 0, -6.5]))), `${cls} sprinting`).toBeGreaterThanOrEqual(-0.8)
      expect(minZ(() => {}, 0.012), `${cls} sway +`).toBeGreaterThanOrEqual(-0.8)
      expect(minZ(() => {}, -0.012), `${cls} sway -`).toBeGreaterThanOrEqual(-0.8)
    }
  })

  it('the far team marks are at least as large as the near ones: for each team, the armband vertices of each arm, the chest patch and the back panel of the far geometry cover at least the area (and the bounding width and height) of the same mark of the near geometry, the area measured as BL-98 "Team colour" defines it (the triangles that face away from the figure, the arm cap discs excluded)', () => {
    for (const team of ['A', 'B'] as const) {
      const T = TEAM_TOKENS[team]
      const marks = (level: Level) => {
        const { state, views, part, token, place } = setup(level)
        const bot = state.bots.find((b) => b.team === team)!
        place(bot)
        views.update(state)
        const out: Record<string, { area: number; w: number; h: number }> = {}
        const body = part(bot.id, 'body').geometry
        const bp = body.getAttribute('position')
        const box = (g: THREE.BufferGeometry, idx: number[], area: number) => {
          const p = g.getAttribute('position')
          const xs = idx.map((i) => p.getX(i))
          const ys = idx.map((i) => p.getY(i))
          return { area, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
        }
        const t = token(body, T)
        out.chest = box(body, t.filter((i) => bp.getZ(i) < 0), markArea(body, T, undefined, (c) => c.z < 0))
        out.back = box(body, t.filter((i) => bp.getZ(i) > 0), markArea(body, T, undefined, (c) => c.z > 0))
        for (const n of ['armL', 'armR']) {
          const g = part(bot.id, n).geometry
          const p = g.getAttribute('position')
          const pad = new THREE.Vector3()
          const idx = token(g, NEUTRAL_TOKENS.ranger)
          for (const i of idx) pad.add(new THREE.Vector3().fromBufferAttribute(p, i))
          out[n] = box(g, token(g, T), markArea(g, T, pad.divideScalar(idx.length)))
        }
        return out
      }
      const [near, far] = [marks('near'), marks('far')]
      let total = 0
      for (const k of Object.keys(near)) {
        expect(far[k]!.area, `${team} ${k} area`).toBeGreaterThanOrEqual(near[k]!.area - 1e-9)
        expect(far[k]!.w, `${team} ${k} width`).toBeGreaterThanOrEqual(near[k]!.w - 1e-4)
        expect(far[k]!.h, `${team} ${k} height`).toBeGreaterThanOrEqual(near[k]!.h - 1e-4)
        total += far[k]!.area
      }
      expect(total, `${team} far total`).toBeLessThanOrEqual(0.22)
    }
  })

  it('the far geometry carries the mk attribute: every vertex of every far mesh, the gun included, has an mk value, and the camo, fabric, web, poly, metal, lens and rail kinds of the near geometry that remain in the far one keep their kind', () => {
    const near = setup('near')
    const far = setup('far')
    for (const n of PART_NAMES) {
      const gn = near.part(near.bot.id, n).geometry
      const gf = far.part(far.bot.id, n).geometry
      expect(gf.getAttribute('mk'), `${n} far has mk`).toBeDefined()
      expect(gf.getAttribute('mk').count).toBe(gf.getAttribute('position').count)
      // a colour token keeps its kinds: every kind that a token has in the far mesh it also has in the near mesh
      const kinds = (g: THREE.BufferGeometry) => {
        const m = new Map<string, Set<number>>()
        const c = g.getAttribute('color')
        const k = g.getAttribute('mk')
        for (let i = 0; i < c.count; i++) {
          const key = `${c.getX(i).toFixed(4)},${c.getY(i).toFixed(4)},${c.getZ(i).toFixed(4)}`
          m.set(key, (m.get(key) ?? new Set()).add(k.getX(i)))
        }
        return m
      }
      const [kn, kf] = [kinds(gn), kinds(gf)]
      for (const [key, set] of kf) if (kn.has(key)) for (const k of set) expect(kn.get(key)!.has(k), `${n} ${key} kind ${k}`).toBe(true)
    }
  })

  it('the far silhouette of body, arms, thighs and shins together, in front, side and top view, differs from the near one by at most 15 % of the union (the shared helper `silhouette(geometries, view, cell)` in `guns.ts` gets the view \'front\')', () => {
    const world = (level: Level) => {
      const { state, bot, views, root, part, place } = setup(level)
      bot.yaw = 0
      place()
      views.update(state)
      root(bot.id).updateMatrixWorld(true)
      return ['body', 'armL', 'armR', 'thighL', 'thighR', 'shinL', 'shinR'].map((n) => {
        const m = part(bot.id, n)
        return m.geometry.clone().applyMatrix4(m.matrixWorld.clone().premultiply(new THREE.Matrix4().makeTranslation(-bot.pos[0], -bot.pos[1], -bot.pos[2])))
      })
    }
    const [near, far] = [world('near'), world('far')]
    for (const view of ['front', 'side', 'top'] as const) {
      const [a, b] = [silhouette(near, view, 0.02), silhouette(far, view, 0.02)]
      let both = 0
      for (const k of a) if (b.has(k)) both++
      const diff = 1 - both / (a.size + b.size - both)
      expect(diff, view).toBeLessThanOrEqual(0.15)
    }
  })

  it('a figure that dies at 20 m keeps the far geometry until removed, and one that dies at 10 m keeps near', () => {
    for (const [start, want] of [[20, 'far'], [10, 'near']] as const) {
      const { state, bot, views, meshes, place } = setup()
      place(bot, start)
      views.update(state)
      bot.alive = false
      bot.deathTick = state.tick
      state.tick += ticks(0.5)
      for (const d of [10, 20, 14, 16, 5, 40]) {
        place(bot, d)
        views.update(state)
        for (const m of meshes(bot.id)) expect(m.userData.lod, `dead, moved to ${d} m`).toBe(want)
      }
    }
  })

  it('a figure that respawns at 14.8 m starts near whatever its level before death', () => {
    const { state, bot, views, meshes, place } = setup()
    place(bot, 20)
    views.update(state)
    expect(meshes(bot.id)[0]!.userData.lod).toBe('far')
    bot.alive = false
    bot.deathTick = state.tick
    state.tick += ticks(DEATH.body) + 5
    views.update(state)
    place(bot, 14.8)
    bot.alive = true
    views.update(state)
    for (const m of meshes(bot.id)) expect(m.userData.lod, m.name).toBe('near')
  })
})

describe('figure detail normals, baked occlusion and the figure budget (BL-107, BL-103)', () => {
  it('every vertex of the 8 meshes of a near and a far figure has bao, finite, 0.3 to 1', () => {
    for (const level of ['near', 'far'] as const) {
      const { bot, meshes } = setup(level)
      for (const m of meshes(bot.id)) {
        const bao = m.geometry.getAttribute('bao')
        expect(bao, `${level} ${m.name} has bao`).toBeDefined()
        expect([bao.itemSize, bao.count], `${level} ${m.name}`).toEqual([1, m.geometry.getAttribute('position').count])
        for (let i = 0; i < bao.count; i++) {
          const v = bao.getX(i)
          if (!(Number.isFinite(v) && v >= 0.3 - EPS && v <= 1)) throw new Error(`${level} ${m.name} vertex ${i}: bao ${v}`)
        }
      }
    }
  })

  it('the occlusion bake happens on a near figure: its body, armL and armR each have a minimum bao under 0.8 and at least 5 % of their vertices under 1, so an occluded vertex is darker than an open one (a bake that does nothing leaves every vertex at 1)', () => {
    const { bot, meshes } = setup('near')
    for (const m of meshes(bot.id).filter((o) => ['body', 'armL', 'armR'].includes(o.name))) {
      const bao = m.geometry.getAttribute('bao')
      let min = 1
      let shaded = 0
      for (let i = 0; i < bao.count; i++) {
        min = Math.min(min, bao.getX(i))
        if (bao.getX(i) < 1) shaded++
      }
      expect(min, `${m.name} darkest vertex`).toBeLessThan(0.8)
      expect(shaded / bao.count, `${m.name} share of vertices under 1`).toBeGreaterThanOrEqual(0.05)
    }
  })

  it('the bake of `finish` on a fixture: a vertex whose normal faces a proxy capsule of another owner at one radius reads exactly the floor 0.3, and one at two radii reads 1 - 0.9 * 0.25 = 0.775 (floor 0.3, strength 0.9)', () => {
    const vertexAt = (x: number, r: number): number => {
      // one point at the origin with its normal on +x, the proxy sphere (a = b) of radius r at (x, 0, 0), another owner
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]), 3))
      const out = finish([{ g, owner: 1 }], [cap([x, 0, 0], [x, 0, 0], r, 2)])
      return out.getAttribute('bao').getX(0)
    }
    expect(vertexAt(1, 1)).toBeCloseTo(0.3, 6)
    expect(vertexAt(2, 1)).toBeCloseTo(0.775, 6)
  })

  it('a figure\'s material has uDetail 1 within 10 m and 0 at 20 m', () => {
    const detail = stubDetail()
    for (const [level, want] of [['near', 1], ['far', 0]] as const) {
      const { bot, meshes } = setup(level, detail)
      expect(material(meshes(bot.id)[0]!).userData.uDetail.value, `${level} with a set`).toBe(want)
      // with a null set, the second case of the line: 0 at both distances
      const none = setup(level, null)
      expect(material(none.meshes(none.bot.id)[0]!).userData.uDetail.value, `${level} with null`).toBe(0)
    }
    // the value follows the level when a figure crosses the band (14.5 to 15.5 m)
    const { state, bot, views, meshes, place } = setup('near', detail)
    place(bot, 15.6)
    views.update(state)
    expect(material(meshes(bot.id)[0]!).userData.uDetail.value).toBe(0)
    place(bot, 14.4)
    views.update(state)
    expect(material(meshes(bot.id)[0]!).userData.uDetail.value).toBe(1)
  })

  it('the far geometry carries the attribute bao on all 8 meshes, and a far figure\'s material has uDetail 0 and a near figure\'s 1', () => {
    const detail = stubDetail()
    const far = setup('far', detail)
    for (const m of far.meshes(far.bot.id)) expect(m.geometry.getAttribute('bao'), `far ${m.name}`).toBeDefined()
    expect(material(far.meshes(far.bot.id)[0]!).userData.uDetail.value).toBe(0)
    const near = setup('near', detail)
    expect(material(near.meshes(near.bot.id)[0]!).userData.uDetail.value).toBe(1)
  })
})

// ---- BL-115: soldier aim pose and gait -----------------------------------------------------------------------------------------
describe('soldier aim pose and gait (BL-115)', () => {
  const PIVOT = new THREE.Vector3(0, 0.57, 0) // the chest, in the upper group (SHOULDER_Y - HIP)
  const euler = (g: THREE.Group) => new THREE.Euler().setFromRotationMatrix(g.matrix, 'YXZ')
  /** The pivot's own offset: the translation of its matrix minus what a pure rotation about the chest gives. */
  const offset = (g: THREE.Group) => {
    const t = new THREE.Vector3().setFromMatrixPosition(g.matrix)
    const rot = new THREE.Vector3().copy(PIVOT).applyMatrix4(new THREE.Matrix4().extractRotation(g.matrix))
    return t.sub(PIVOT).add(rot)
  }
  const frames = (views: ReturnType<typeof setup>['views'], state: ReturnType<typeof setup>['state'], seconds: number, dt = 1 / 60): void => {
    for (let i = 0; i < Math.round(seconds / dt); i++) views.update(state, dt)
  }
  /** A figure at the shoulder pose (it fired just now): the reference for the S4 numbers. */
  const shoulder = (s: ReturnType<typeof setup>) => {
    s.state.tick = 100
    s.bot.lastShotTick = 100
    frames(s.views, s.state, 0.3)
    return euler(s.views.weaponPivot(s.bot.id)!)
  }

  it('the swing phase advances by speed / stride(speed) cycles per second in walk and sprint and not in idle, crouch or dead, stride(4.5) is 2.4 m and stride(6.5) is 3.8 m, stride(5.5) is 3.1 m (within 1e-9), stride(2.2) and stride(2.7) are 2.4 m and stride(7.0) is 3.8 m', () => {
    expect(stride(4.5)).toBeCloseTo(2.4, 9)
    expect(stride(6.5)).toBeCloseTo(3.8, 9)
    expect(stride(5.5)).toBeCloseTo(3.1, 9)
    expect(stride(2.2)).toBeCloseTo(2.4, 9)
    expect(stride(2.7)).toBeCloseTo(2.4, 9)
    expect(stride(7.0)).toBeCloseTo(3.8, 9)
    const { state, bot, views } = setup()
    const run = (speed: number, mutate: () => void = () => {}) => {
      const start = views.swingPhase(bot.id)
      bot.vel = [speed, 0, 0]
      mutate()
      for (let i = 0; i < 60; i++) views.update(state, 1 / 60)
      return views.swingPhase(bot.id) - start
    }
    expect(run(4.5)).toBeCloseTo(4.5 / 2.4, 9)
    expect(run(2.7)).toBeCloseTo(2.7 / 2.4, 9)
    expect(run(6.5, () => (bot.sprinting = true))).toBeCloseTo(6.5 / 3.8, 9)
    expect(run(0.2, () => (bot.sprinting = false))).toBe(0)
    expect(run(4, () => (bot.stance = 'crouch'))).toBe(0)
    expect(run(4, () => ((bot.stance = 'stand'), (bot.alive = false)))).toBe(0)
  })

  it('cadence is between 1.6 and 2.0 cycles/s at every speed from 4.5 to 6.5 m/s', () => {
    for (let v = 4.5; v <= 6.5 + 1e-9; v += 0.05) {
      const cadence = v / stride(v)
      expect(cadence, `${v} m/s`).toBeGreaterThanOrEqual(1.6)
      expect(cadence, `${v} m/s`).toBeLessThanOrEqual(2.0)
    }
  })

  it('walk thigh +-0.61 rad, sprint thigh +-0.87 rad and knee 1.22 rad, sprint lean 0.17 rad within 0.02, crouch pose: unchanged', () => {
    const { state, bot, views, root } = setup()
    const rot = (n: string) => root(bot.id).getObjectByName(n)!.rotation.x
    bot.yaw = 0
    bot.vel = [4.5, 0, 0]
    let top = 0
    for (let i = 0; i < 120; i++) {
      views.update(state, 1 / 60)
      top = Math.max(top, Math.abs(rot('hipL')))
    }
    expect(top).toBeCloseTo(0.61, 2)
    bot.vel = [6.5, 0, 0]
    bot.sprinting = true
    let knee = 0
    top = 0
    for (let i = 0; i < 120; i++) {
      views.update(state, 1 / 60)
      top = Math.max(top, Math.abs(rot('hipL')))
      knee = Math.max(knee, -rot('kneeL'), -rot('kneeR'))
    }
    expect(top).toBeCloseTo(0.87, 2)
    expect(knee).toBeCloseTo(1.22, 2)
    expect(Math.abs(-rot('upper') - 0.17)).toBeLessThanOrEqual(0.02)
    bot.sprinting = false
    bot.vel = [0, 0, 0]
    bot.stance = 'crouch'
    views.update(state, 1 / 60)
    expect(rot('hipL')).toBeCloseTo((62 * Math.PI) / 180, 9) // the crouch pose
    expect(rot('kneeL')).toBeCloseTo(-(120 * Math.PI) / 180, 9)
  })

  it("a figure aiming at a target 8 m above its feet and 10 m away horizontally tilts its weapon pivot up by the target's pitch, atan(8 / 10) = 38.7 degrees **(computed)**, within 2 degrees, and the gloves stay on the gun (the 3 parts move together)", () => {
    const s = setup()
    const { state, bot, views, root } = s
    state.tick = 100
    bot.lastShotTick = 100 // firing: the pivot is at the shoulder pose
    bot.aimPitch = 0
    frames(views, state, 0.3)
    const gun = root(bot.id).getObjectByName('gun')!
    const arm = root(bot.id).getObjectByName('armR')!
    const rel = (): THREE.Vector3 => {
      root(bot.id).updateMatrixWorld(true)
      return new THREE.Vector3().setFromMatrixPosition(gun.matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(arm.matrixWorld)).applyMatrix4(new THREE.Matrix4().extractRotation(views.weaponPivot(bot.id)!.matrixWorld).invert())
    }
    const before = rel()
    const level = euler(views.weaponPivot(bot.id)!).x
    bot.aimPitch = Math.atan2(8, 10)
    frames(views, state, 0.3)
    const up = ((euler(views.weaponPivot(bot.id)!).x - level) * 180) / Math.PI
    expect(Math.abs(up - 38.66)).toBeLessThanOrEqual(2)
    for (const name of ['shoulderL', 'shoulderR', 'gun']) expect(root(bot.id).getObjectByName(name)!.parent, name).toBe(views.weaponPivot(bot.id))
    expect(rel().distanceTo(before)).toBeLessThan(1e-6) // the gun and the glove keep their relative place in the pivot's frame
  })

  it("a figure moving sideways at 4 m/s has its legs turned toward the move direction (within 10 degrees of the velocity angle), and moving backwards reverses the swing sign", () => {
    const { state, bot, views, root } = setup()
    bot.yaw = 0
    bot.vel = [4, 0, 0] // to the right of a figure that faces -z: velocity angle -90 degrees
    views.update(state, 1 / 60)
    const turned = (root(bot.id).getObjectByName('hipL')!.rotation.y * 180) / Math.PI
    expect(Math.abs(turned - -90)).toBeLessThanOrEqual(10)
    bot.vel = [-4, 0, 0]
    views.update(state, 1 / 60)
    expect(Math.abs((root(bot.id).getObjectByName('hipL')!.rotation.y * 180) / Math.PI - 90)).toBeLessThanOrEqual(10)
    // forward and backward: same phase, opposite swing
    const swingAt = (vz: number) => {
      const s2 = setup()
      s2.bot.yaw = 0
      s2.bot.vel = [0, 0, vz]
      for (let i = 0; i < 10; i++) s2.views.update(s2.state, 1 / 60)
      return { x: s2.root(s2.bot.id).getObjectByName('hipL')!.rotation.x, yaw: s2.root(s2.bot.id).getObjectByName('hipL')!.rotation.y, phase: s2.views.swingPhase(s2.bot.id) }
    }
    const fwd = swingAt(-4)
    const back = swingAt(4)
    expect(fwd.phase).toBeCloseTo(back.phase, 9)
    expect(Math.abs(fwd.x)).toBeGreaterThan(0.1)
    expect(back.x).toBeCloseTo(-fwd.x, 9)
    expect(Math.abs(back.yaw)).toBeLessThan(1e-9) // backing up: the legs stay under the body, the swing is reversed
  })

  it("a hit on a bot moves its upper body by 0.1 rad away from the hit for 0.1 s and back; a figure killed by a frontal hit (under 90 degrees between its facing and the direction to the shooter) falls backwards, by a back hit (90 degrees or more) forwards, one killed by a Petrel blast falls away from the blast centre (horizontally), lies flat after 0.35 s and is removed at 2.0 s with every part present and no part named blood, gore or limb-off", () => {
    // the flinch
    {
      const { state, bot, views, root } = setup()
      bot.yaw = 0
      bot.pos = [10, 0, 10]
      const shooter = state.bots[1]!
      shooter.pos = [10, 0, 0] // in front (the figure faces -z)
      views.update(state, 1 / 60)
      const base = root(bot.id).getObjectByName('upper')!.rotation.x
      views.update(state, 1 / 60, [{ type: 'hit', tick: 1, actorId: shooter.id, targetId: bot.id, zone: 'body', damage: 20, pos: [10, 1, 10], weapon: 'kestrel' }])
      const jolt = root(bot.id).getObjectByName('upper')!.rotation.x - base
      expect(jolt).toBeCloseTo(0.1, 2) // away from the hit: back for a frontal one
      frames(views, state, 0.2)
      expect(Math.abs(root(bot.id).getObjectByName('upper')!.rotation.x - base)).toBeLessThan(0.02) // and back
      shooter.pos = [10, 0, 20] // behind
      views.update(state, 1 / 60, [{ type: 'hit', tick: 2, actorId: shooter.id, targetId: bot.id, zone: 'body', damage: 20, pos: [10, 1, 10], weapon: 'kestrel' }])
      expect(root(bot.id).getObjectByName('upper')!.rotation.x - base).toBeCloseTo(-0.1, 2)
    }
    // the fall: where the highest point of the body lands, relative to the feet
    const landing = (shooterAt: [number, number, number], kill: Partial<import('../sim/state').SimEvent> = {}, blast?: [number, number, number]) => {
      const s = setup()
      const { state, bot, views, verts } = s
      bot.yaw = 0
      bot.pos = [10, 0, 10]
      s.state.bots[1]!.pos = shooterAt
      views.update(state)
      const body = verts(bot.id, ['body'])
      const top = body.reduce((a, b) => (b.y > a.y ? b : a))
      bot.alive = false
      bot.deathTick = state.tick
      const events = [{ type: 'kill', tick: state.tick, actorId: s.state.bots[1]!.id, targetId: bot.id, weapon: 'kestrel', ...kill } as import('../sim/state').SimEvent]
      if (blast) events.push({ type: 'explosion', tick: state.tick, actorId: s.state.bots[1]!.id, pos: blast, weapon: 'petrel' })
      views.update(state, 0, events)
      state.tick += ticks(DEATH.fall)
      views.update(state, 0, [])
      const after = verts(bot.id, ['body'])
      const flat = verts(bot.id, PART_NAMES.filter((n) => n !== 'gun'))
      const headIdx = body.indexOf(top)
      return { head: after[headIdx]!, maxY: bounds(flat).max.y }
    }
    const bounds = (vs: THREE.Vector3[]) => new THREE.Box3().setFromPoints(vs)
    const front = landing([10, 0, 0]) // the shooter is in front (-z): the figure falls backwards, +z
    expect(front.head.z).toBeGreaterThan(0.5)
    expect(Math.abs(front.head.x)).toBeLessThan(0.1)
    expect(front.maxY).toBeLessThan(0.45)
    const behind = landing([10, 0, 20]) // the shooter is behind: forwards, -z
    expect(behind.head.z).toBeLessThan(-0.5)
    const side = landing([0, 0, 10]) // the shooter is to the left in the world (-x): away from it, +x
    expect(side.head.x).toBeGreaterThan(0.5)
    const blast = landing([10, 0, 0], { weapon: 'petrel' }, [14, 0, 10]) // a blast at +x: away from it, -x
    expect(blast.head.x).toBeLessThan(-0.5)
    // the fade and removal are the old ones (the dead-figure test above): nothing here named blood
    const { state, bot, views, meshes } = setup()
    bot.alive = false
    bot.deathTick = state.tick
    state.tick += ticks(DEATH.body)
    views.update(state, 0, [])
    expect(views.group.children.find((c) => c.userData.actorId === bot.id)!.visible).toBe(false)
    expect(meshes(bot.id).some((m) => /blood|gore|limb-off/i.test(m.name))).toBe(false)
  })

  it("a killed figure keeps its facing in the frame of the kill and a back hit lands it chest down, a frontal hit face up (code review 1 B4, BL-115 S6)", () => {
    const run = (shooterAt: [number, number, number]) => {
      const { state, bot, views, root } = setup()
      bot.yaw = 0
      bot.pos = [10, 0, 10]
      state.bots[1]!.pos = shooterAt
      views.update(state)
      const tilt = root(bot.id).children[0]!
      const facing = () => {
        root(bot.id).updateMatrixWorld(true)
        return new THREE.Vector3(0, 0, -1).transformDirection(tilt.matrixWorld)
      }
      const before = facing()
      bot.alive = false
      bot.deathTick = state.tick
      views.update(state, 0, [{ type: 'kill', tick: state.tick, actorId: state.bots[1]!.id, targetId: bot.id, weapon: 'kestrel' } as import('../sim/state').SimEvent])
      const first = facing()
      state.tick += ticks(DEATH.fall)
      views.update(state, 0, [])
      return { before, first, last: facing() }
    }
    const back = run([10, 0, 20]) // the shooter is behind the figure
    expect(back.first.distanceTo(back.before)).toBeLessThan(1e-6) // no turn in the kill frame
    expect(back.last.y).toBeLessThan(-0.9) // chest down
    const front = run([10, 0, 0])
    expect(front.first.distanceTo(front.before)).toBeLessThan(1e-6)
    expect(front.last.y).toBeGreaterThan(0.9) // face up
  })

  it('a figure kicks its weapon pivot back by AIM.kick.back right after its shot and the kick has died away 2 s later (verify round 3, BL-115 S1)', () => {
    const kick = AIM.kick as { back: number }
    const was = kick.back
    const z = (back: number, ageTicks: number): number => {
      kick.back = back
      const s = setup()
      s.bot.aimPitch = 0
      s.state.tick = 100 + ageTicks
      s.bot.lastShotTick = 100
      frames(s.views, s.state, 0.5)
      return s.views.weaponPivot(s.bot.id)!.matrix.elements[14]!
    }
    try {
      expect(was).toBeGreaterThan(0)
      expect(z(was, 0) - z(0, 0), 'at the shot').toBeCloseTo(was, 9)
      expect(Math.abs(z(was, 120) - z(0, 120)), '2 s later').toBeLessThan(0.1 * was)
    } finally {
      kick.back = was
    }
  })

  it("low-ready and shoulder: a figure that fired at tick t has its weapon pivot at the shoulder pose from t until t + 1.0 s, then eases to low-ready (pitched down 0.35 rad within 0.02) within 0.15 s, and a shot brings it back to the shoulder pose within 0.15 s", () => {
    const s = setup()
    const { state, bot, views } = s
    bot.aimPitch = 0
    const pitch = () => euler(views.weaponPivot(bot.id)!).x
    state.tick = 100
    bot.lastShotTick = 100
    frames(views, state, 0.2)
    expect(Math.abs(pitch())).toBeLessThan(1e-6) // the shoulder pose
    state.tick = 100 + 59 // 0.98 s after the shot
    frames(views, state, 0.1)
    expect(Math.abs(pitch())).toBeLessThan(1e-6)
    state.tick = 100 + 62 // 1.03 s: low-ready begins
    views.update(state, 1 / 60)
    expect(pitch()).toBeLessThan(0)
    for (let i = 0; i < 10; i++) views.update(state, 1 / 60) // 0.15 s later
    expect(Math.abs(pitch() + 0.35)).toBeLessThanOrEqual(0.02)
    state.tick = 300
    bot.lastShotTick = 300 // a shot
    for (let i = 0; i < 9; i++) views.update(state, 1 / 60)
    expect(Math.abs(pitch())).toBeLessThanOrEqual(0.02)
  })

  it('gait extras: the bounce peaks 0.5 cm at 4.5 m/s and 1.0 cm at 6.5 m/s (within 0.2 cm) and is 0 when idle; the lean is 0 at 4.5 m/s, 0.085 rad at 5.5 m/s and 0.17 rad at 6.5 m/s (within 0.02)', () => {
    const at = (speed: number) => {
      const { state, bot, views, root } = setup()
      bot.yaw = 0
      bot.vel = [speed, 0, 0]
      bot.sprinting = speed > 4.6
      let peak = 0
      for (let i = 0; i < 150; i++) {
        views.update(state, 1 / 60)
        peak = Math.max(peak, root(bot.id).getObjectByName('rig')!.position.y)
      }
      return { peak, lean: -root(bot.id).getObjectByName('upper')!.rotation.x }
    }
    expect(Math.abs(at(4.5).peak - 0.005)).toBeLessThanOrEqual(0.002)
    expect(Math.abs(at(6.5).peak - 0.01)).toBeLessThanOrEqual(0.002)
    expect(at(0).peak).toBe(0)
    expect(Math.abs(at(4.5).lean)).toBeLessThanOrEqual(0.02)
    expect(Math.abs(at(5.5).lean - 0.085)).toBeLessThanOrEqual(0.02)
    expect(Math.abs(at(6.5).lean - 0.17)).toBeLessThanOrEqual(0.02)
  })

  it("reload and sprint poses: a reloading figure's pivot is 0.10 m lower and pitched down 0.5 rad (within 0.02), a sprinting figure's pivot is yawed 0.6 rad and pitched down 0.5 rad (within 0.02), each measured from the shoulder pose and reached within 0.15 s of the change", () => {
    const ref = (() => {
      const s = setup()
      s.bot.aimPitch = 0
      const e = shoulder(s)
      return { pitch: e.x, yaw: e.y, y: offset(s.views.weaponPivot(s.bot.id)!).y }
    })()
    const r = setup()
    r.bot.aimPitch = 0
    r.state.tick = 100
    r.bot.lastShotTick = 100
    frames(r.views, r.state, 0.3)
    r.bot.reloading = true
    for (let i = 0; i < 10; i++) r.views.update(r.state, 1 / 60) // 0.15 s later
    const re = euler(r.views.weaponPivot(r.bot.id)!)
    expect(Math.abs(re.x - ref.pitch + 0.5)).toBeLessThanOrEqual(0.02)
    expect(Math.abs(offset(r.views.weaponPivot(r.bot.id)!).y - ref.y + 0.1)).toBeLessThanOrEqual(0.02)
    const sp = setup()
    sp.bot.aimPitch = 0
    sp.bot.yaw = 0
    sp.bot.vel = [6.5, 0, 0]
    sp.state.tick = 100
    sp.bot.lastShotTick = 100
    frames(sp.views, sp.state, 0.3)
    sp.bot.sprinting = true
    for (let i = 0; i < 10; i++) sp.views.update(sp.state, 1 / 60)
    const se = euler(sp.views.weaponPivot(sp.bot.id)!)
    expect(Math.abs(se.x - ref.pitch + 0.5)).toBeLessThanOrEqual(0.02)
    expect(Math.abs(se.y - ref.yaw - 0.6)).toBeLessThanOrEqual(0.02)
    // reload wins over sprint (the precedence), and sprint over low-ready
    sp.bot.reloading = true
    for (let i = 0; i < 10; i++) sp.views.update(sp.state, 1 / 60)
    expect(Math.abs(euler(sp.views.weaponPivot(sp.bot.id)!).y)).toBeLessThanOrEqual(0.02)
  })

  it("the figure still has 8 meshes and fits its box as BL-98 says (legs may leave it by the stride)", () => {
    const { state, bot, views, meshes, verts, bounds } = setup()
    bot.yaw = 0
    bot.vel = [6.5, 0, 0]
    bot.sprinting = true
    for (let i = 0; i < 40; i++) views.update(state, 1 / 60)
    expect(meshes(bot.id)).toHaveLength(8)
    const b = bounds(verts(bot.id, ['body']))
    expect(b.max.y).toBeLessThanOrEqual(1.8 + 1e-3)
    expect(Math.max(abs(b.min.x), abs(b.max.x))).toBeLessThanOrEqual(0.3 + 1e-3)
    expect(b.max.z).toBeLessThanOrEqual(0.35 + 0.2) // the carrier leans forward at sprint speed
  })
})
