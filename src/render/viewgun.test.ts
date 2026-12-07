import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { createState, equip } from '../sim/state'
import { triangles } from './geo'
import { GUN_LENGTH, GUN_TOKENS, type GunClass, gunClassOf, gunGeometry, silhouette, viewGunGeometry } from './guns'
import { createViewGun, VIEW_TOKENS } from './viewgun'

const CLASSES: GunClass[] = ['rifle', 'smg', 'shotgun', 'marksman', 'sniper', 'lmg', 'launcher', 'pistol']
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

  it("for each of the 8 classes (reached through the ten guns, the Petrel and the Hailstone included) the group's triangles total at most 1 000, gun 300 to 600, hands 150 to 250, spare 12 to 150", () => {
    const seen = new Set<GunClass>()
    for (const id of TEN) {
      const { view } = viewWith(id)
      const [g, h, s] = ['gun', 'hands', 'spare'].map((n) => triangles(mesh(view, n).geometry))
      expect(g, `${id} gun`).toBeGreaterThanOrEqual(300)
      expect(g, `${id} gun`).toBeLessThanOrEqual(600)
      expect(h, `${id} hands`).toBeGreaterThanOrEqual(150)
      expect(h, `${id} hands`).toBeLessThanOrEqual(250)
      expect(s, `${id} spare`).toBeGreaterThanOrEqual(12)
      expect(s, `${id} spare`).toBeLessThanOrEqual(150)
      expect(g! + h! + s!, id).toBeLessThanOrEqual(1000)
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

  it('the hands mesh is gloved and sleeved: per class, `hands` has glove-token vertices in two non-empty clusters (the glove-token vertices with x < 0 and with x > 0 in model space); each cluster lies within 0.10 m of the `gun` or `spare` bounding box in model space; every non-glove `hands` vertex carries the Meridian token; no `hands` vertex is nearer than 0.10 m to the camera', () => {
    for (const cls of CLASSES) {
      const { gun, spare, hands } = viewGunGeometry(cls)
      const p = hands.getAttribute('position')
      const glove = tokenIndices(hands, VIEW_TOKENS.glove)
      const sleeve = new Set(tokenIndices(hands, VIEW_TOKENS.sleeve))
      const left = glove.filter((i) => p.getX(i) < 0)
      const right = glove.filter((i) => p.getX(i) > 0)
      expect(left.length, `${cls} left glove`).toBeGreaterThan(0)
      expect(right.length, `${cls} right glove`).toBeGreaterThan(0)
      const boxes = [bbox(gun), bbox(spare)]
      for (const i of glove) {
        const v = new THREE.Vector3().fromBufferAttribute(p, i)
        expect(Math.min(...boxes.map((b) => b.distanceToPoint(v))), `${cls} glove vertex ${i}`).toBeLessThanOrEqual(0.1)
      }
      const glovesSet = new Set(glove)
      for (let i = 0; i < p.count; i++) expect(glovesSet.has(i) || sleeve.has(i), `${cls} vertex ${i} is a glove or a Meridian sleeve`).toBe(true)
      // camera distance: the group's own matrix places the model in camera space
      const { view } = viewWith({ rifle: 'kestrel', smg: 'hornet', shotgun: 'breaker12', marksman: 'harrier', sniper: 'longwatch', lmg: 'gannet', launcher: 'petrel', pistol: 'p10' }[cls])
      view.object.updateMatrix()
      for (const v of sample(hands)) expect(v.applyMatrix4(view.object.matrix).length(), cls).toBeGreaterThanOrEqual(0.1)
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

  it('the gun and spare meshes share one material whose colour is white by default, and the hands mesh has a material of its own', () => {
    const { view } = viewWith('kestrel')
    const [g, s, h] = ['gun', 'spare', 'hands'].map((n) => mesh(view, n).material as THREE.MeshLambertMaterial)
    expect(g).toBe(s)
    expect(g!.color.getHex()).toBe(0xffffff)
    expect(g!.vertexColors).toBe(true)
    expect(h).not.toBe(g)
    expect(h!.vertexColors).toBe(true)
  })
})
