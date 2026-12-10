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
