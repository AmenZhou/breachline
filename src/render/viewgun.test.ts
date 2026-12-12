import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { createState, equip } from '../sim/state'
import { NEUTRAL_TOKENS, TEAM_TOKENS } from './actors'
import { triangles } from './geo'
import { glove } from './hands'
import { GUN_LENGTH, GUN_TOKENS, type GunClass, gunClassOf, gunGeometry, silhouette, viewGunGeometry } from './guns'
import { CAMO_TOKENS, MK } from './surface'
import { createViewGun, VIEW_TOKENS } from './viewgun'
import { DEFAULT_SETTINGS, verticalFov } from '../settings'
import { stubDetail } from '../testing/scenes'

const CLASSES: GunClass[] = ['rifle', 'smg', 'shotgun', 'marksman', 'sniper', 'lmg', 'launcher', 'pistol']
const GUN_OF: Record<GunClass, string> = { rifle: 'kestrel', smg: 'hornet', shotgun: 'breaker12', marksman: 'harrier', sniper: 'longwatch', lmg: 'gannet', launcher: 'petrel', pistol: 'p10' }

/** The uniforms that the patch of `material` adds to the standard shader of three.js (the camo tones of the palette). */
function patchedUniforms(material: THREE.MeshStandardMaterial): Record<string, { value: THREE.Color }> {
  const std = THREE.ShaderLib.standard
  const shader = { vertexShader: std.vertexShader, fragmentShader: std.fragmentShader, uniforms: {} as Record<string, { value: THREE.Color }> }
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
  return shader.uniforms
}
/** One gun id per class; the ten guns include the Petrel and the Hailstone, which bots never carry. */
const TEN = ['kestrel', 'hornet', 'wren', 'breaker12', 'harrier', 'longwatch', 'gannet', 'hailstone', 'p10', 'petrel']

/** A view gun showing the class of `gun`, as the player's weapon. */
function viewWith(gun: string) {
  const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
  equip(state.player, gun, 'p10')
  const view = createViewGun()
  view.update(state)
  return { state, view }
}
const mesh = (view: ReturnType<typeof createViewGun>, name: string) => view.object.getObjectByName(name) as THREE.Mesh
const sample = (g: THREE.BufferGeometry): THREE.Vector3[] => {
  const p = g.getAttribute('position')
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i))
}
const tokenIndices = (g: THREE.BufferGeometry, hex: number): number[] => {
  const c = new THREE.Color(hex)
  const a = g.getAttribute('color')
  return Array.from({ length: a.count }, (_, i) => i).filter((i) => Math.abs(a.getX(i) - c.r) < 1e-4 && Math.abs(a.getY(i) - c.g) < 1e-4 && Math.abs(a.getZ(i) - c.b) < 1e-4)
}
const bbox = (g: THREE.BufferGeometry): THREE.Box3 => new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute)

describe('first-person gun per class (BL-100)', () => {
  it('the first-person model is a group of exactly 3 meshes named gun, hands and spare', () => {
    const { view } = viewWith('kestrel')
    expect(view.object.isGroup).toBe(true)
    const meshes: THREE.Mesh[] = []
    view.object.traverse((o) => ((o as THREE.Mesh).isMesh ? meshes.push(o as THREE.Mesh) : 0))
    expect(meshes.map((m) => m.name).sort()).toEqual(['gun', 'hands', 'spare'])
    expect(meshes).toHaveLength(3)
  })

  it("for each of the 8 classes the group's triangles total at most 9,000, gun 900 to 3,800, hands 2,000 to 3,000, spare 100 to 1,400", () => {
    // reached through the ten guns, the Petrel and the Hailstone included
    const seen = new Set<GunClass>()
    for (const id of TEN) {
      const { view } = viewWith(id)
      const [g, h, s] = ['gun', 'hands', 'spare'].map((n) => triangles(mesh(view, n).geometry))
      expect(g, `${id} gun`).toBeGreaterThanOrEqual(900)
      expect(g, `${id} gun`).toBeLessThanOrEqual(3800)
      expect(h, `${id} hands`).toBeGreaterThanOrEqual(2000)
      expect(h, `${id} hands`).toBeLessThanOrEqual(3000)
      expect(s, `${id} spare`).toBeGreaterThanOrEqual(100)
      expect(s, `${id} spare`).toBeLessThanOrEqual(1400)
      expect(g! + h! + s!, id).toBeLessThanOrEqual(9000)
      seen.add(gunClassOf(id))
    }
    expect([...seen].sort()).toEqual([...CLASSES].sort())
  })

  it("the model follows the player's weapon: after a weapon switch the gun mesh's geometry is the one of the new class, and two guns of the same class (Hornet and Wren; Gannet and Hailstone) have the same geometry object", () => {
    const { state, view } = viewWith('kestrel')
    expect(mesh(view, 'gun').geometry).toBe(viewGunGeometry('rifle').gun)
    equip(state.player, 'longwatch', 'p10')
    view.update(state)
    expect(mesh(view, 'gun').geometry).toBe(viewGunGeometry('sniper').gun)
    expect(mesh(view, 'spare').geometry).toBe(viewGunGeometry('sniper').spare)
    expect(mesh(view, 'hands').geometry).toBe(viewGunGeometry('sniper').hands)
    const geo = (id: string) => mesh(viewWith(id).view, 'gun').geometry
    expect(geo('hornet')).toBe(geo('wren'))
    expect(geo('gannet')).toBe(geo('hailstone'))
    expect(geo('hornet')).not.toBe(geo('kestrel'))
    // no rebuild per frame: the same update twice keeps the geometry
    const before = mesh(view, 'gun').geometry
    view.update(state)
    expect(mesh(view, 'gun').geometry).toBe(before)
    // an unknown weapon gives the rifle
    state.player.weapon = null
    view.update(state)
    expect(mesh(view, 'gun').geometry).toBe(viewGunGeometry('rifle').gun)
  })

  it('the 8 first-person classes can be told apart by outline', () => {
    const sil = (c: GunClass) => silhouette([viewGunGeometry(c).gun, viewGunGeometry(c).spare], 'side', 0.01)
    for (let i = 0; i < CLASSES.length; i++) {
      for (let j = i + 1; j < CLASSES.length; j++) {
        const [a, b] = [sil(CLASSES[i]!), sil(CLASSES[j]!)]
        let both = 0
        for (const k of a) if (b.has(k)) both++
        const diff = 1 - both / (a.size + b.size - both)
        expect(diff, `${CLASSES[i]}-${CLASSES[j]}`).toBeGreaterThanOrEqual(0.2)
      }
    }
  })

  it("the hands mesh is gloved and camo-sleeved: per class, hands has VIEW_TOKENS.glove vertices in two non-empty clusters (x below 0 and above 0 in model space), each within 0.10 m of the gun or spare bounding box, every non-glove hands vertex has the kind camo, and no hands vertex has the team token or is nearer than 0.10 m to the camera; the hands material's camo uniforms equal CAMO_TOKENS.A", () => {
    for (const cls of CLASSES) {
      const { gun, spare, hands } = viewGunGeometry(cls)
      const p = hands.getAttribute('position')
      const kinds = hands.getAttribute('mk')
      const glove = tokenIndices(hands, VIEW_TOKENS.glove)
      const left = glove.filter((i) => p.getX(i) < 0)
      const right = glove.filter((i) => p.getX(i) > 0)
      expect(left.length, `${cls} left glove`).toBeGreaterThan(0)
      expect(right.length, `${cls} right glove`).toBeGreaterThan(0)
      const boxes = [bbox(gun), bbox(spare)]
      for (const i of glove) {
        const v = new THREE.Vector3().fromBufferAttribute(p, i)
        expect(Math.min(...boxes.map((b) => b.distanceToPoint(v))), `${cls} glove vertex ${i}`).toBeLessThanOrEqual(0.1)
      }
      // every hands vertex is exactly one of (BL-100, round 3): a glove vertex (the glove token, kind leather), a sleeve vertex (white, kind camo), an elastic cuff
      // band vertex (GUN_TOKENS.dark, kind fabric), or a dark glove part: the knuckle plate and its ridges (NEUTRAL_TOKENS.black, kind poly) and the strap and tab (black, kind web);
      // the sleeves, the only camo-kind parts, are all of the other vertices; never a team token
      const glovesSet = new Set(glove)
      const team = TEAM_TOKENS.A
      expect(tokenIndices(hands, team).length, `${cls} hands vertices with the Meridian team token`).toBe(0)
      expect(tokenIndices(hands, TEAM_TOKENS.B).length, `${cls} hands vertices with the Ashfall team token`).toBe(0)
      const white = new Set(tokenIndices(hands, 0xffffff))
      const cuff = new Set(tokenIndices(hands, GUN_TOKENS.dark))
      const black = new Set(tokenIndices(hands, NEUTRAL_TOKENS.black))
      let sleeve = 0
      for (let i = 0; i < p.count; i++) {
        const k = kinds.getX(i)
        const roles = [glovesSet.has(i) && k === MK.leather, white.has(i) && k === MK.camo, cuff.has(i) && k === MK.fabric, black.has(i) && (k === MK.poly || k === MK.web)]
        expect(roles.filter(Boolean).length, `${cls} hands vertex ${i} is exactly one of glove, sleeve, cuff band, dark glove part`).toBe(1)
        if (k === MK.camo) sleeve++
      }
      expect(sleeve, `${cls} sleeve vertices`).toBeGreaterThan(200)
      // camera distance: the group's own matrix places the model in camera space
      const { view } = viewWith(GUN_OF[cls])
      view.object.updateMatrix()
      for (const v of sample(hands)) expect(v.applyMatrix4(view.object.matrix).length(), cls).toBeGreaterThanOrEqual(0.1)
      // the material patch carries the Meridian palette of the player (team A)
      const uniforms = patchedUniforms(mesh(view, 'hands').material as THREE.MeshStandardMaterial)
      for (let i = 0; i < 4; i++) expect(uniforms[`camo${i}`]!.value.equals(new THREE.Color(CAMO_TOKENS.A[i]!)), `${cls} camo${i}`).toBe(true)
    }
  })

  it('every vertex of the group is at least 0.10 m in front of the camera (z at most -0.10 in camera space) and at most 1.2 m from it, for every class', () => {
    for (const id of ['kestrel', 'hornet', 'breaker12', 'harrier', 'longwatch', 'gannet', 'petrel', 'p10']) {
      const { view } = viewWith(id)
      view.object.updateMatrix()
      for (const n of ['gun', 'hands', 'spare']) {
        for (const v of sample(mesh(view, n).geometry)) {
          const c = v.applyMatrix4(view.object.matrix)
          expect(c.z, `${id} ${n}`).toBeLessThanOrEqual(-0.1)
          expect(c.length(), `${id} ${n}`).toBeLessThanOrEqual(1.2)
        }
      }
    }
  })

  it('every first-person gun lies inside the view on a 3.9:1 window', () => {
    // Share of the gun mesh's vertices inside the picture at the default FOV. The grip may reach under the bottom edge by
    // design, so the share is compared with a 16:9 window: a wide window must show at least as much of each gun.
    const inView = (view: ReturnType<typeof createViewGun>, aspect: number): number => {
      const camera = new THREE.PerspectiveCamera(verticalFov(DEFAULT_SETTINGS.fov, aspect), aspect, 0.05, 2000)
      view.object.updateMatrix()
      const pts = sample(mesh(view, 'gun').geometry).map((v) => v.applyMatrix4(view.object.matrix).applyMatrix4(camera.projectionMatrix))
      return pts.filter((p) => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1).length / pts.length
    }
    for (const id of ['kestrel', 'hornet', 'breaker12', 'harrier', 'longwatch', 'gannet', 'petrel', 'p10']) {
      const { view } = viewWith(id)
      const normal = inView(view, 16 / 9)
      expect(normal, id).toBeGreaterThan(0.5)
      expect(inView(view, 3840 / 992), id).toBeGreaterThanOrEqual(normal)
    }
  })

  it("each class's first-person length is not more than 0.10 m longer than the third-person length of that class", () => {
    for (const c of CLASSES) {
      const g = viewGunGeometry(c)
      const fp = new THREE.Box3().union(bbox(g.gun)).union(bbox(g.spare))
      gunGeometry(c).computeBoundingBox()
      const third = -gunGeometry(c).boundingBox!.min.z
      expect(-fp.min.z, c).toBeLessThanOrEqual(third + 0.1)
      expect(GUN_LENGTH[c]).toBeGreaterThanOrEqual(third - 1e-6)
    }
  })

  it("every class's first-person offset is within 0.10 m and 0.05 rad", () => {
    const BASE = [0.18, -0.2, -0.2]
    for (const c of CLASSES) {
      const { view } = viewWith({ rifle: 'kestrel', smg: 'hornet', shotgun: 'breaker12', marksman: 'harrier', sniper: 'longwatch', lmg: 'gannet', launcher: 'petrel', pistol: 'p10' }[c])
      const p = view.object.position.toArray()
      for (let i = 0; i < 3; i++) expect(Math.abs(p[i]! - BASE[i]!), `${c} axis ${i}`).toBeLessThanOrEqual(0.1 + 1e-9)
      expect(Math.abs(view.object.rotation.x - 0.04), c).toBeLessThanOrEqual(0.05)
      expect(Math.abs(view.object.rotation.y - 0.08), c).toBeLessThanOrEqual(0.05)
    }
  })

  it("the launcher's first-person group has the uniform scale 0.42", () => {
    expect(viewWith('petrel').view.object.scale.toArray()).toEqual([0.42, 0.42, 0.42])
    expect(viewWith('kestrel').view.object.scale.toArray()).toEqual([1, 1, 1])
  })

  it('the first-person launcher is refined (owner 2026-12-06): its tube is at most 0.12 m wide, and the flared rear end is wider than the tube', () => {
    const g = viewGunGeometry('launcher').gun
    const p = sample(g)
    // the tube is the tube-coloured prism, from z -0.1 to the muzzle; the flare sits behind it at z > -0.1
    const tube = tokenIndices(g, GUN_TOKENS.tube).map((i) => p[i]!).filter((v) => v.z <= -0.1 + 1e-6)
    expect(tube.length).toBeGreaterThan(0)
    const tubeHalf = Math.max(...tube.map((v) => Math.abs(v.x)))
    expect(tubeHalf).toBeLessThanOrEqual(0.06)
    expect(Math.max(...p.filter((v) => v.z > -0.1).map((v) => Math.abs(v.x)))).toBeGreaterThan(Math.max(tubeHalf, 0.075))
  })

  it('the gun and spare meshes share one MeshStandardMaterial whose colour is white by default, and the hands mesh has a material of its own', () => {
    const { view } = viewWith('kestrel')
    const [g, s, h] = ['gun', 'spare', 'hands'].map((n) => mesh(view, n).material as THREE.MeshStandardMaterial)
    expect(g).toBe(s)
    expect(g).toBeInstanceOf(THREE.MeshStandardMaterial)
    expect(h).toBeInstanceOf(THREE.MeshStandardMaterial)
    expect(g!.color.getHex()).toBe(0xffffff)
    expect(g!.vertexColors).toBe(true)
    expect(h).not.toBe(g)
    expect(h!.vertexColors).toBe(true)
  })

  it('the first-person stock of the rifle-like classes is polymer and slim, and the right glove is seen: for the rifle, smg, marksman, sniper, lmg and shotgun every vertex of the gun mesh in the stock zone (model z at least -0.05 for the smg, at least -0.14 for the others) carries a polymer or fabric token (GUN_TOKENS.dark, GUN_TOKENS.buttPad, GUN_TOKENS.cheekPad, GUN_TOKENS.black) or is a metal-kind vertex of GUN_TOKENS.body (the rifle\'s sling stud), never GUN_TOKENS.tube, and lies within |x| 0.026 (0.05 m wide plus 0.001 m float margin), and for every class except the launcher at least 24 of the VIEW_TOKENS.glove vertices of hands with x above 0 are inside the 16:9 view and not hidden by the gun or spare mesh (a ray from the camera to the vertex meets neither mesh nearer than the vertex less 0.004 m)', () => {
    const stockEnd: Partial<Record<GunClass, number>> = { rifle: -0.14, smg: -0.05, shotgun: -0.14, marksman: -0.14, sniper: -0.14, lmg: -0.14 }
    const camera = new THREE.PerspectiveCamera(verticalFov(DEFAULT_SETTINGS.fov, 16 / 9), 16 / 9, 0.05, 2000)
    const ray = new THREE.Raycaster()
    for (const cls of CLASSES) {
      const { view } = viewWith(GUN_OF[cls])
      view.object.updateMatrixWorld(true) // the group sits in the camera frame, so its world matrix is the camera-space one
      const end = stockEnd[cls]
      if (end !== undefined) {
        const g = mesh(view, 'gun').geometry
        const p = g.getAttribute('position')
        const soft = new Set([GUN_TOKENS.dark, GUN_TOKENS.buttPad, GUN_TOKENS.cheekPad, GUN_TOKENS.black].flatMap((h) => tokenIndices(g, h)))
        const body = new Set(tokenIndices(g, GUN_TOKENS.body))
        const tube = new Set(tokenIndices(g, GUN_TOKENS.tube))
        // The first-person shotgun's side-saddle shells (z -0.10 to -0.153, half of them in the zone, and the widest |x| 0.025 is theirs) are allowed as metal-kind brass,
        // like the sling stud (owner decision 2026-12-09, picture gate; BL-100).
        const brass = new Set(tokenIndices(g, GUN_TOKENS.brass))
        const mk = g.getAttribute('mk')
        let inZone = 0
        for (let i = 0; i < p.count; i++) {
          if (p.getZ(i) < end) continue
          inZone++
          expect(tube.has(i), `${cls} stock vertex ${i} is not the tan tube token`).toBe(false)
          expect(soft.has(i) || ((body.has(i) || (cls === 'shotgun' && brass.has(i))) && mk.getX(i) === MK.metal), `${cls} stock vertex ${i} is polymer, fabric, a metal stud or a brass shell`).toBe(true)
          expect(Math.abs(p.getX(i)), `${cls} stock vertex ${i} width`).toBeLessThanOrEqual(0.026)
        }
        expect(inZone, `${cls} stock zone`).toBeGreaterThan(100)
      }
      if (cls === 'launcher') continue
      const h = mesh(view, 'hands').geometry.getAttribute('position')
      const glove = new Set(tokenIndices(mesh(view, 'hands').geometry, VIEW_TOKENS.glove))
      const blockers = [mesh(view, 'gun'), mesh(view, 'spare')]
      let seen = 0
      for (const i of glove) {
        if (h.getX(i) <= 0) continue
        const v = new THREE.Vector3().fromBufferAttribute(h, i).applyMatrix4(view.object.matrix)
        const ndc = v.clone().applyMatrix4(camera.projectionMatrix)
        if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue
        ray.set(new THREE.Vector3(), v.clone().normalize())
        const hit = ray.intersectObjects(blockers, false)[0]
        if (!hit || hit.distance >= v.length() - 0.004) seen++
      }
      expect(seen, `${cls} right glove vertices seen`).toBeGreaterThanOrEqual(24)
    }
  })

  it('every vertex of the gun mesh and of the spare mesh has an mk attribute (a finite number of the kinds of BL-104), for each of the 8 classes', () => {
    const kinds = new Set<number>(Object.values(MK))
    for (const cls of CLASSES) {
      const g = viewGunGeometry(cls)
      for (const [name, geo] of [['gun', g.gun], ['spare', g.spare]] as const) {
        const mk = geo.getAttribute('mk')
        expect(mk, `${cls} ${name} has mk`).toBeDefined()
        expect(mk.count, `${cls} ${name}`).toBe(geo.getAttribute('position').count)
        for (let i = 0; i < mk.count; i++) {
          expect(Number.isFinite(mk.getX(i)), `${cls} ${name} vertex ${i} finite`).toBe(true)
          expect(kinds.has(mk.getX(i)), `${cls} ${name} vertex ${i} is a kind of BL-104`).toBe(true)
        }
      }
    }
  })

  it('every vertex of the gun, spare and hands meshes has the attribute bao', () => {
    for (const cls of CLASSES) {
      const g = viewGunGeometry(cls)
      for (const [name, geo] of [['gun', g.gun], ['spare', g.spare], ['hands', g.hands]] as const) {
        const bao = geo.getAttribute('bao')
        expect(bao, `${cls} ${name} has bao`).toBeDefined()
        expect([bao.itemSize, bao.count], `${cls} ${name}`).toEqual([1, geo.getAttribute('position').count])
        for (let i = 0; i < bao.count; i++) {
          const v = bao.getX(i)
          if (!(Number.isFinite(v) && v >= 0.3 - 1e-6 && v <= 1)) throw new Error(`${cls} ${name} vertex ${i}: bao ${v}`)
        }
      }
    }
  })

  it('the first-person glove takes its colour from VIEW_TOKENS.glove: `glove(ts)` without a colour paints its leather with the token, also when the token is changed (changed for the check, restored), while a colour passed in wins (the third-person soldier\'s gloves)', () => {
    const colourOf = (g: THREE.BufferGeometry): THREE.Color => new THREE.Color().fromBufferAttribute(g.getAttribute('color'), 0)
    const tokens = VIEW_TOKENS as { glove: number }
    const original = tokens.glove
    try {
      for (const hex of [original, 0x123456]) {
        tokens.glove = hex
        expect(colourOf(glove(1)[0]!).getHex(), `token 0x${hex.toString(16)}`).toBe(new THREE.Color(hex).getHex())
      }
    } finally {
      tokens.glove = original
    }
    expect(colourOf(glove(1, NEUTRAL_TOKENS.gloves)[0]!).getHex()).toBe(new THREE.Color(NEUTRAL_TOKENS.gloves).getHex())
  })

  it('the occlusion bake happens on the first-person hands of every class: a minimum bao under 0.8 and at least 5 % of the vertices under 1 (a bake that does nothing leaves every vertex at 1)', () => {
    for (const cls of CLASSES) {
      const bao = viewGunGeometry(cls).hands.getAttribute('bao')
      let min = 1
      let shaded = 0
      for (let i = 0; i < bao.count; i++) {
        min = Math.min(min, bao.getX(i))
        if (bao.getX(i) < 1) shaded++
      }
      expect(min, `${cls} hands darkest vertex`).toBeLessThan(0.8)
      expect(shaded / bao.count, `${cls} hands share of vertices under 1`).toBeGreaterThanOrEqual(0.05)
    }
  })

  it('the first-person materials hold uDetail 1 with a stub FigureDetail and 0 with null: createViewGun(envMap, detail) gives the gun, spare and hands materials material.userData.uDetail.value equal to (detail !== null ? 1 : 0), read before any compile, and the same set is bound to the five sampler uniforms (read from a fake shader that onBeforeCompile fills)', () => {
    const detail = stubDetail()
    for (const set of [detail, null]) {
      const view = createViewGun(null, set)
      for (const n of ['gun', 'spare', 'hands']) {
        const m = mesh(view, n).material as THREE.MeshStandardMaterial
        expect(m.userData.uDetail.value, `${n} ${set ? 'with a set' : 'with null'}`).toBe(set !== null ? 1 : 0)
        const u = patchedUniforms(m) as unknown as Record<string, { value: THREE.Texture }>
        if (set) expect([u.tFab!.value, u.tWeb!.value, u.tLea!.value, u.tPoly!.value, u.tMet!.value], n).toEqual([set.fab, set.web, set.lea, set.poly, set.met])
        else for (const s of ['tFab', 'tWeb', 'tLea', 'tPoly', 'tMet']) expect(u[s]!.value, `${n} ${s} is a flat stand-in`).toBeInstanceOf(THREE.DataTexture)
      }
    }
  })
})

// ---- BL-114: first-person gun motion --------------------------------------------------------------------------------------------
import { createGame, debugState, startMatch, stepTicks, takeEvents } from '../game'
import { arena } from '../testing/helpers'
import { adsZoom } from '../sim/selectors'
import { GUNS, SWITCH_TIME, TICK_RATE } from '../sim/tuning'
import type { SimEvent } from '../sim/state'
import { MOTION } from './motion'
import { muzzleDistance, restPos, restScale, sightOf } from './viewgun'

describe('first-person gun motion (BL-114)', () => {
  const CLS: GunClass[] = ['pistol', 'smg', 'rifle', 'lmg', 'marksman', 'shotgun', 'sniper', 'launcher']
  const ID: Record<GunClass, string> = { rifle: 'kestrel', smg: 'hornet', shotgun: 'breaker12', marksman: 'harrier', sniper: 'longwatch', lmg: 'gannet', launcher: 'petrel', pistol: 'p10' }
  const fresh = (cls: GunClass, opts: Parameters<typeof createViewGun>[2] = {}) => {
    const state = createState(arena(), { mode: 'tdm', difficulty: 'regular', seed: 1 })
    state.player.pos = [0, 0, 0]
    state.player.aimYaw = 0
    equip(state.player, ID[cls], 'p10')
    const view = createViewGun(null, null, opts)
    view.update(state, 0)
    return { state, view }
  }
  const cam = (view: ReturnType<typeof createViewGun>, point: THREE.Vector3): THREE.Vector3 => {
    view.object.updateMatrix()
    return point.applyMatrix4(view.object.matrix)
  }
  const frames = (view: ReturnType<typeof createViewGun>, state: ReturnType<typeof createState>, n: number, events: SimEvent[] = []): void => {
    for (let i = 0; i < n; i++) view.update(state, 1 / 60, i === 0 ? events : [])
  }
  const shot = (tick = 1, actorId = 1): SimEvent => ({ type: 'shot', tick, actorId, weapon: 'kestrel', suppressed: false })

  it("at rest (not aiming, not moving, no shot, no reload) the group's position equals BL-100's rest pose, so the existing offset, length, 3.9:1 window and stock tests still hold", () => {
    // the pinned BL-100 numbers: group position (0.18, -0.20, -0.20) + the class offset
    expect(restPos('rifle')).toEqual([0.18 + 0.06, -0.2 + 0.1, -0.2 + -0.1])
    for (const [cls, want] of [['pistol', [0.12, -0.1, -0.3]], ['launcher', [0.14, -0.1, -0.3]]] as const) restPos(cls).forEach((v, i) => expect(v, cls).toBeCloseTo(want[i]!, 12))
    for (const cls of CLS) {
      const { state, view } = fresh(cls)
      frames(view, state, 120)
      expect(view.object.position.toArray(), cls).toEqual(restPos(cls))
      expect(view.object.scale.x, cls).toBe(restScale(cls))
    }
  })

  it("with adsT 1 the gun's centre line is on the screen centre within 0.01 m and its apparent size at zoom 3 is within 5 % of its size at zoom 1 (tolerance proposed)", () => {
    for (const cls of CLS) {
      const { state, view } = fresh(cls)
      const p = state.player
      p.ads = true
      p.adsT = 1
      frames(view, state, 2)
      const zoom = adsZoom(state, p.id)
      expect(zoom, cls).toBeGreaterThan(1)
      const S = sightOf(cls)
      const sight = cam(view, new THREE.Vector3(...S))
      expect(Math.hypot(sight.x, sight.y), `${cls} sight off the view axis`).toBeLessThan(0.01)
      const hip = fresh(cls)
      expect(Math.abs((view.object.scale.x * zoom) / hip.view.object.scale.x - 1), `${cls} apparent size`).toBeLessThan(0.05)
      // the sight keeps its camera-space depth
      expect(Math.abs(-sight.z - -cam(hip.view, new THREE.Vector3(...S)).z), `${cls} sight depth`).toBeLessThan(0.005)
    }
    // zoom 3 in particular (the marksman) and zoom 1 (hip) have the same apparent size
    const { state, view } = fresh('marksman')
    state.player.adsT = 1
    state.player.ads = true
    frames(view, state, 2)
    expect(adsZoom(state, 1)).toBe(3)
    expect(view.object.scale.x).toBeCloseTo(1 / 3, 9)
  })

  /** Every vertex of the three meshes in camera space. */
  const allVerts = (view: ReturnType<typeof createViewGun>): THREE.Vector3[] => {
    view.object.updateMatrix()
    return ['gun', 'hands', 'spare'].flatMap((n) => sample(mesh(view, n).geometry).map((v) => v.applyMatrix4(view.object.matrix)))
  }

  it('in every class, pose and zoom no vertex is nearer to the camera than 0.05 m', () => {
    const near = MOTION.near
    for (const cls of CLS) {
      const poses: { name: string; set: (s: ReturnType<typeof createState>) => void; boxes?: { min: [number, number, number]; max: [number, number, number] }[] }[] = [
        { name: 'rest', set: () => {} },
        { name: 'ads', set: (s) => ((s.player.ads = true), (s.player.adsT = 1)) },
        { name: 'half ads', set: (s) => ((s.player.ads = true), (s.player.adsT = 0.5)) },
        { name: 'sprint', set: (s) => (s.player.sprinting = true) },
        { name: 'reload', set: (s) => ((s.player.reloading = true), (s.player.reloadTicks = (GUNS[ID[cls]]!.reload * TICK_RATE) / 2)) },
        { name: 'switch', set: (s) => (s.player.switchLock = 12) },
        ...[0.05, 0.2, 0.5, 0.8].map((d) => ({ name: `wall at ${d}`, set: () => {}, boxes: [{ min: [-5, -5, -d - 0.5] as [number, number, number], max: [5, 5, -d] as [number, number, number] }] })),
      ]
      for (const pose of poses) {
        const { state, view } = fresh(cls, { boxes: pose.boxes })
        pose.set(state)
        frames(view, state, 30, [shot()])
        for (const v of allVerts(view)) expect(v.z, `${cls} ${pose.name}`).toBeLessThanOrEqual(-near + 1e-9)
      }
    }
  })

  it("in each of the 8 classes a shot event of the player moves the gun back by that class's row of the MOTION table (peak within 10 %) and pitches it up by the row's angle, and it returns to within 10 % of the kick within the row's time (0.4 s, or 0.6 s for shotgun, sniper and launcher); a bot's shot moves nothing", () => {
    // the first table of BL-114, pinned: kick back (cm), pitch up (degrees), time to return (s)
    const TABLE: Record<GunClass, [number, number, number]> = { pistol: [1.5, 1.5, 0.4], smg: [1.0, 0.8, 0.4], rifle: [1.5, 1.2, 0.4], lmg: [1.5, 1.0, 0.4], marksman: [2.0, 1.8, 0.4], shotgun: [3.0, 2.5, 0.6], sniper: [3.5, 3.0, 0.6], launcher: [4.0, 3.5, 0.6] }
    for (const cls of CLS) {
      const row = MOTION.kick[cls]
      expect(row.back * 100, `${cls} table back`).toBeCloseTo(TABLE[cls][0], 9)
      expect((row.pitch * 180) / Math.PI, `${cls} table pitch`).toBeCloseTo(TABLE[cls][1], 9)
      expect(row.settle, `${cls} table time`).toBe(TABLE[cls][2])
      const { state, view } = fresh(cls)
      const twin = fresh(cls) // the same view without the shot: the breathing drift is in both and cancels
      const step = (events: SimEvent[]): { back: number; pitch: number } => {
        view.update(state, 1 / 60, events)
        twin.view.update(twin.state, 1 / 60)
        return { back: view.object.position.z - twin.view.object.position.z, pitch: view.object.rotation.x - twin.view.object.rotation.x }
      }
      const bot = step([shot(1, 2)]) // a bot's shot
      expect(bot.back, `${cls} bot`).toBe(0)
      expect(bot.pitch, `${cls} bot`).toBe(0)
      let peak = 0
      let pitch = 0
      let n = 1
      for (let i = 0; i < 12; i++, n++) {
        const d = step(i === 0 ? [shot(2, 1)] : [])
        peak = Math.max(peak, d.back)
        pitch = Math.max(pitch, d.pitch)
      }
      expect(peak / row.back, `${cls} back`).toBeGreaterThan(0.9)
      expect(peak / row.back, `${cls} back`).toBeLessThan(1.1)
      expect(pitch / row.pitch, `${cls} pitch`).toBeGreaterThan(0.9)
      expect(pitch / row.pitch, `${cls} pitch`).toBeLessThan(1.1)
      expect([0.4, 0.6]).toContain(row.settle)
      // back to within 10 % of the kick after the row's time, counted from the shot
      let last = { back: 0, pitch: 0 }
      for (let i = 12; i < Math.round(row.settle * 60); i++) last = step([])
      expect(last.back, `${cls} returns`).toBeLessThan(0.1 * row.back)
      expect(last.pitch, `${cls} returns`).toBeLessThan(0.1 * row.pitch)
      void n
    }
    expect(['shotgun', 'sniper', 'launcher'].every((c) => MOTION.kick[c as GunClass].settle === 0.6)).toBe(true)
  })

  it("the frame of the player's shot draws the full kick row whatever the frame time is: at dt 0.1 s the peak is within 10 % of the row (code review 1 F1, BL-114 G3)", () => {
    for (const cls of ['rifle', 'sniper'] as const) {
      const row = MOTION.kick[cls]
      const { state, view } = fresh(cls)
      const twin = fresh(cls)
      view.update(state, 0.1)
      twin.view.update(twin.state, 0.1)
      view.update(state, 0.1, [shot(1, 1)])
      twin.view.update(twin.state, 0.1)
      const back = view.object.position.z - twin.view.object.position.z
      const pitch = view.object.rotation.x - twin.view.object.rotation.x
      expect(back / row.back, `${cls} back`).toBeGreaterThan(0.9)
      expect(pitch / row.pitch, `${cls} pitch`).toBeGreaterThan(0.9)
    }
  })

  it('a respawn at a new yaw does not swing the gun: the first frame after it has no turn lag (code review 2 B4, BL-114 G2)', () => {
    const { state, view } = fresh('rifle')
    for (let i = 0; i < 5; i++) view.update(state, 1 / 60)
    state.player.alive = false
    state.player.aimYaw = Math.PI // the death frames, then the respawn at the new yaw
    view.update(state, 1 / 60)
    state.player.alive = true
    view.update(state, 1 / 60)
    expect(view.object.rotation.y).toBeCloseTo(0.08, 9) // BL-100's rest yaw, nothing added
  })

  it('the sight point of a class is computed once, not on every frame (code review 1 C1)', () => {
    for (const cls of CLS) expect(sightOf(cls), cls).toBe(sightOf(cls))
  })

  it('the reload ends with a small slam: near u 0.95 of the reload the gun dips by the table\'s slam, near u 0.85 it does not (verify round 3, BL-114 G5)', () => {
    const reload = MOTION.reload as { slam: number }
    const slamWas = reload.slam
    const yAt = (u: number, slam: number): number => {
      reload.slam = slam
      const r = fresh('rifle')
      r.state.player.reloading = true
      r.state.player.reloadTicks = (1 - u) * GUNS.kestrel!.reload * TICK_RATE
      r.view.update(r.state, 1 / 60)
      return r.view.object.position.y
    }
    try {
      expect(slamWas).toBeGreaterThan(0)
      expect(yAt(0.95, 0) - yAt(0.95, slamWas), 'dip at u 0.95').toBeGreaterThanOrEqual(0.9 * slamWas)
      expect(Math.abs(yAt(0.85, 0) - yAt(0.85, slamWas)), 'no dip at u 0.85').toBeLessThan(1e-12)
    } finally {
      reload.slam = slamWas
    }
  })

  it("sprinting lowers the gun by an eased amount within 0.15 s; a reload moves it for GUNS[weapon].reload seconds; a switch drops and raises it over 0.4 s", () => {
    // sprint: at least 80 % of the row of the second MOTION table (4 cm down, 15 degrees of pitch, 20 degrees of roll)
    const s = fresh('rifle')
    const y0 = s.view.object.position.y
    const x0 = s.view.object.rotation.x
    s.state.player.sprinting = true
    frames(s.view, s.state, 3)
    const early = y0 - s.view.object.position.y
    expect(early).toBeGreaterThan(0) // eased: on its way
    expect(early).toBeLessThan(0.04) // and not there yet
    frames(s.view, s.state, 7) // 0.167 s in all
    expect(y0 - s.view.object.position.y).toBeGreaterThanOrEqual(0.8 * 0.04)
    expect(x0 - s.view.object.rotation.x).toBeGreaterThanOrEqual(0.8 * ((15 * Math.PI) / 180))
    expect(Math.abs(s.view.object.rotation.z)).toBeGreaterThanOrEqual(0.8 * ((20 * Math.PI) / 180))
    s.state.player.sprinting = false
    frames(s.view, s.state, 12)
    expect(s.view.object.position.y).toBeCloseTo(y0, 9)
    // reload: the dip and the tilt are held over the reload time, then the gun is back
    for (const id of ['kestrel', 'breaker12', 'longwatch']) {
      const cls = gunClassOf(id)
      const r = fresh(cls)
      const secs = GUNS[id]!.reload
      const base = r.view.object.position.y
      r.state.player.reloading = true
      let maxDip = 0
      let maxTilt = 0
      let moving = 0
      const total = Math.round(secs * TICK_RATE)
      for (let i = 0; i <= total; i++) {
        r.state.player.reloadTicks = total - i
        r.view.update(r.state, 1 / 60)
        maxDip = Math.max(maxDip, base - r.view.object.position.y)
        maxTilt = Math.max(maxTilt, Math.abs(r.view.object.rotation.z))
        if (Math.abs(r.view.object.position.y - base) > 1e-4) moving++
      }
      expect(maxDip, id).toBeGreaterThanOrEqual(0.8 * 0.06)
      expect(maxTilt, id).toBeGreaterThanOrEqual(0.8 * ((20 * Math.PI) / 180))
      expect(moving / total, id).toBeGreaterThan(0.8) // it moves for the reload time
      r.state.player.reloading = false
      frames(r.view, r.state, 3)
      expect(Math.abs(r.view.object.position.y - base), id).toBeLessThan(1e-9)
    }
    // switch: the old gun drops 15 cm and the new one rises, 0.4 s in all
    const w = fresh('rifle')
    const base = w.view.object.position.y
    const total = Math.round(SWITCH_TIME * TICK_RATE)
    equip(w.state.player, 'hornet', 'p10')
    let drop = 0
    let swapped = -1
    for (let i = 0; i <= total; i++) {
      w.state.player.switchLock = total - i
      w.view.update(w.state, 1 / 60)
      drop = Math.max(drop, base - restPos('rifle')[1] + restPos('rifle')[1] - w.view.object.position.y)
      if (swapped < 0 && mesh(w.view, 'gun').geometry === viewGunGeometry('smg').gun) swapped = i
    }
    expect(drop).toBeGreaterThanOrEqual(0.8 * 0.15)
    expect(swapped).toBeGreaterThan(total / 2 - 2) // the new gun appears at the bottom of the drop, after 0.2 s
    expect(swapped).toBeLessThan(total / 2 + 2)
    frames(w.view, w.state, 3)
    expect(w.view.object.position.toArray()).toEqual(restPos('smg'))
  })

  it("in each class, with a wall 0.1 m nearer than the rest-pose muzzle (rifle 0.90 m from the eye, pistol 0.38 m, smg 0.65 m, shotgun, marksman, sniper and lmg 0.92 m, launcher by the built group; the rest muzzle would be 0.1 m inside the wall) the muzzle is at least 0.05 m short of the wall (the wall-lowering pose), and 0.5 m beyond the trigger distance the pose equals the rest pose", () => {
    const expected: Partial<Record<GunClass, number>> = { rifle: 0.9, pistol: 0.38, smg: 0.65, shotgun: 0.92, marksman: 0.92, sniper: 0.92, lmg: 0.92 }
    for (const cls of CLS) {
      const muzzle = muzzleDistance(cls)
      if (expected[cls] !== undefined) expect(muzzle - 0.1, cls).toBeCloseTo(expected[cls]!, 9)
      const wallAt = (t: number) => [{ min: [-5, -5, -t - 0.5] as [number, number, number], max: [5, 5, -t] as [number, number, number] }]
      const { state, view } = fresh(cls, { boxes: wallAt(muzzle - 0.1) })
      frames(view, state, 3)
      const L = GUN_LENGTH[cls]
      const m = cam(view, new THREE.Vector3(0, 0, -L))
      expect(-m.z, `${cls} muzzle depth`).toBeLessThanOrEqual(muzzle - 0.1 - 0.05 + 1e-9)
      // 0.5 m beyond the trigger distance (muzzle + 0.3): the rest pose
      const far = fresh(cls, { boxes: wallAt(muzzle + 0.3 + 0.5) })
      frames(far.view, far.state, 3)
      expect(far.view.object.position.toArray(), cls).toEqual(restPos(cls))
      expect(Math.abs(far.view.object.rotation.x - 0.04), cls).toBeLessThanOrEqual(MOTION.sway.breath) // only the breathing drift
    }
  })

  it('G7: a glass box alone within the trigger distance gives no wall lowering (the pose equals the rest pose); the same box with a solid material lowers the gun; a glass box in front of a solid wall within the trigger distance still lowers it', () => {
    const muzzle = muzzleDistance('rifle')
    const pane = (t: number, material: string) => ({ min: [-5, -5, -t - 0.02] as [number, number, number], max: [5, 5, -t] as [number, number, number], material })
    const glass = fresh('rifle', { boxes: [pane(muzzle - 0.1, 'glass')] })
    frames(glass.view, glass.state, 3)
    expect(glass.view.object.position.toArray(), 'glass alone').toEqual(restPos('rifle'))
    const solid = fresh('rifle', { boxes: [pane(muzzle - 0.1, 'concrete')] })
    frames(solid.view, solid.state, 3)
    expect(solid.view.object.position.toArray(), 'the same box, solid').not.toEqual(restPos('rifle'))
    const both = fresh('rifle', { boxes: [pane(0.3, 'glass'), pane(muzzle - 0.1, 'concrete')] })
    frames(both.view, both.state, 3)
    expect(both.view.object.position.toArray(), 'glass in front of a near wall').not.toEqual(restPos('rifle'))
  })

  it('the G2 amplitudes (turn lag, bob, breathing drift, the sniper\'s extra weight) are the values of the one MOTION table, pinned in the test, and a walk at constant speed makes the bob peak equal the table\'s bob amplitude within 10 %', () => {
    // the table, pinned as literals (proposed values)
    expect(MOTION.bob).toEqual({ y: 0.008, x: 0.005, ads: 0.3 })
    expect(MOTION.sway).toEqual({ lagSec: 0.008, follow: 14, breath: 0.002, breathHz: 0.25, heavy: { sniper: 1.6 } })
    // the minimums: a table of zeros must not pass
    expect(MOTION.bob.y).toBeGreaterThanOrEqual(0.005)
    const { state, view } = fresh('rifle')
    state.player.vel = [0, 0, -4.5] // a walk at constant speed
    const y0 = view.object.position.y
    let peak = 0
    for (let i = 0; i < 240; i++) {
      state.player.pos[2] -= 4.5 / 60
      view.update(state, 1 / 60)
      peak = Math.max(peak, Math.abs(view.object.position.y - y0))
    }
    expect(Math.abs(peak / MOTION.bob.y - 1)).toBeLessThan(0.1)
    expect(peak).toBeGreaterThanOrEqual(0.005)
    // a turn of 90 degrees per second: the gun lags by at least 0.3 degrees
    const t = fresh('rifle')
    const yaw0 = t.view.object.rotation.y
    for (let i = 0; i < 60; i++) {
      t.state.player.aimYaw += (Math.PI / 2) / 60
      t.view.update(t.state, 1 / 60)
    }
    expect(((yaw0 - t.view.object.rotation.y) * 180) / Math.PI).toBeGreaterThanOrEqual(0.3)
    // the sniper is heavier: more lag for the same turn
    const sn = fresh('sniper')
    const sy0 = sn.view.object.rotation.y
    for (let i = 0; i < 60; i++) {
      sn.state.player.aimYaw += (Math.PI / 2) / 60
      sn.view.update(sn.state, 1 / 60)
    }
    expect(sy0 - sn.view.object.rotation.y).toBeGreaterThan((yaw0 - t.view.object.rotation.y) * 1.3)
  })

  it('aiming down the sights shrinks the walking bob to MOTION.bob.ads of the hip bob (within 10 %)', () => {
    // verify round 2 (2026-12-10): removing the ADS factor from the bob left every test green; this pins the "smaller in ADS" clause of G2
    const bobRange = (ads: number): number => {
      const { state, view } = fresh('rifle')
      state.player.adsT = ads
      state.player.vel = [0, 0, -4.5] // a walk at constant speed
      for (let i = 0; i < 30; i++) view.update(state, 1 / 60) // let the ADS pose settle
      let lo = Infinity
      let hi = -Infinity
      for (let i = 0; i < 240; i++) {
        state.player.pos[2] -= 4.5 / 60
        view.update(state, 1 / 60)
        lo = Math.min(lo, view.object.position.y)
        hi = Math.max(hi, view.object.position.y)
      }
      return hi - lo
    }
    const hip = bobRange(0)
    const aimed = bobRange(1)
    expect(hip).toBeGreaterThan(0)
    expect(Math.abs(aimed / hip / MOTION.bob.ads - 1)).toBeLessThan(0.1)
  })

  it('with settings.reducedShake true the G2 sway and bob and the G3 kick peaks are 0.25 of their values with it false (within 1e-6)', () => {
    const run = (reduced: boolean) => {
      const { state, view } = fresh('rifle', { settings: { reducedShake: reduced } })
      const base = view.object.position.clone()
      const baseRot = view.object.rotation.clone()
      state.player.vel = [0, 0, -4.5]
      let bob = 0
      let kickBack = 0
      let kickPitch = 0
      let sway = 0
      for (let i = 0; i < 120; i++) {
        state.player.aimYaw += 0.01
        view.update(state, 1 / 60, i === 0 ? [shot(1, 1)] : [])
        bob = Math.max(bob, Math.abs(view.object.position.y - base.y))
        sway = Math.max(sway, Math.abs(view.object.rotation.y - baseRot.y))
      }
      // the kick alone, from rest
      const k = fresh('rifle', { settings: { reducedShake: reduced } })
      const b = k.view.object.position.z
      const r = k.view.object.rotation.x
      k.view.update(k.state, 0, [shot(1, 1)])
      kickBack = k.view.object.position.z - b
      kickPitch = k.view.object.rotation.x - r
      return { bob, sway, kickBack, kickPitch }
    }
    const full = run(false)
    const quarter = run(true)
    for (const key of ['bob', 'sway', 'kickBack', 'kickPitch'] as const) {
      expect(full[key], key).toBeGreaterThan(0)
      expect(Math.abs(quarter[key] - 0.25 * full[key]), key).toBeLessThan(1e-6)
    }
  })

  it('the group is still exactly 3 meshes, and no motion writes state: a seeded match is equal with the viewgun attached and not', () => {
    const run = (attach: boolean): string => {
      const game = createGame(arena().boxes.length ? arena() : arena())
      startMatch(game, { mode: 'tdm', difficulty: 'regular', seed: 5 })
      const view = createViewGun(null, null, { boxes: game.map.boxes, settings: game.settings })
      for (let i = 0; i < 100; i++) {
        stepTicks(game, 6)
        const events = takeEvents(game)
        if (attach) {
          view.update(game.state, 0.1, events)
          const meshes: THREE.Mesh[] = []
          view.object.traverse((o) => ((o as THREE.Mesh).isMesh ? meshes.push(o as THREE.Mesh) : 0))
          expect(meshes).toHaveLength(3)
        }
      }
      return JSON.stringify(debugState(game))
    }
    const a = run(false)
    expect(JSON.parse(a).tick).toBe(600)
    expect(run(true)).toBe(a)
  })
})

describe('the muzzle flash pulse of the gun (BL-113)', () => {
  it("the pulse brightens the gun body in its own hue (its base colour times 0.3 plus at most 0.01 of a warm tint), within 8 CIE76 of its normal colour; the hands and sleeves get none; it is off outside the flash", async () => {
    const { PULSE, pulseColor } = await import('./viewgun')
    const { cie76 } = await import('../testing/colour')
    expect(PULSE.factor).toBe(0.3)
    expect(PULSE.tint).toBeLessThanOrEqual(0.01)
    expect(PULSE.warm).toBe(0xffb060)
    const { view } = viewWith('kestrel')
    const gun = mesh(view, 'gun').material as THREE.MeshStandardMaterial
    const hands = mesh(view, 'hands').material as THREE.MeshStandardMaterial
    view.pulse(1)
    const base = new THREE.Color(PULSE.base)
    const warm = new THREE.Color(PULSE.warm)
    for (const [i, ch] of (['r', 'g', 'b'] as const).entries()) {
      void i
      expect(gun.emissive[ch], ch).toBeCloseTo(base[ch] * 0.3 + warm[ch] * PULSE.tint, 9)
    }
    expect(gun.emissiveIntensity).toBe(1)
    expect(hands.emissiveIntensity).toBe(0)
    const lit = [base.r + gun.emissive.r, base.g + gun.emissive.g, base.b + gun.emissive.b] as [number, number, number]
    expect(cie76([base.r, base.g, base.b], lit)).toBeLessThanOrEqual(8)
    expect(pulseColor(0).getHex()).toBe(0)
    view.pulse(0)
    expect(gun.emissive.getHex()).toBe(0)
  })
})
