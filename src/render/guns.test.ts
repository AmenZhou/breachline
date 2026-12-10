import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { createBotBrains, spawnBots } from '../sim/bots'
import { createState } from '../sim/state'
import { GUNS } from '../sim/tuning'
import { createActorViews } from './actors'
import { triangles } from './geo'
import { GUN_CLASS, GUN_LENGTH, type GunClass, type GunLod, gunClassOf, gunGeometry, silhouette, viewGunGeometry } from './guns'
import { MK } from './surface'

const CLASSES: GunClass[] = ['rifle', 'smg', 'shotgun', 'marksman', 'sniper', 'lmg', 'launcher', 'pistol']
const GUN_OF: Record<GunClass, string> = { rifle: 'kestrel', smg: 'hornet', shotgun: 'breaker12', marksman: 'harrier', sniper: 'longwatch', lmg: 'gannet', launcher: 'petrel', pistol: 'p10' }
/** The triangle ranges of the table of BL-99 (2026-12-09): near and far, for the one merged mesh of a class. */
const NEAR_RANGE: Record<GunClass, [number, number]> = { pistol: [300, 700], smg: [1000, 1800], rifle: [2000, 2800], shotgun: [800, 1600], marksman: [1600, 2600], sniper: [1500, 2400], lmg: [1500, 2700], launcher: [800, 1600] }
const FAR_RANGE: Record<GunClass, [number, number]> = { pistol: [100, 200], smg: [200, 450], rifle: [300, 500], shotgun: [200, 450], marksman: [250, 500], sniper: [250, 500], lmg: [250, 500], launcher: [100, 300] }
const LENGTH: Record<GunClass, number> = { pistol: 0.18, smg: 0.45, rifle: 0.7, shotgun: 0.72, marksman: 0.72, sniper: 0.72, lmg: 0.72, launcher: 0.7 }
const LEVELS: GunLod[] = ['near', 'far']

/** 1 minus intersection over union of two cell sets. */
function difference(a: Set<string>, b: Set<string>): number {
  let both = 0
  for (const k of a) if (b.has(k)) both++
  return 1 - both / (a.size + b.size - both)
}
const sil = (c: GunClass, view: 'side' | 'top', cell = 0.02, level: GunLod = 'near'): Set<string> => silhouette([gunGeometry(c, level)], view, cell)

/** The vertices of a geometry that have a material kind of BL-104. */
function ofKind(g: THREE.BufferGeometry, kind: number): THREE.Vector3[] {
  const mk = g.getAttribute('mk')
  const p = g.getAttribute('position')
  return Array.from({ length: p.count }, (_, i) => i).filter((i) => mk.getX(i) === kind).map((i) => new THREE.Vector3().fromBufferAttribute(p, i))
}

/**
 * World z extent of the `gun` mesh of a figure holding `weapon` at its class pocket, relative to the figure's feet; `pose` edits the actor first,
 * `sway` the upper-body lean; the player stands 5 m (near) or 20 m (far) away, so the mesh holds that level of the gun.
 */
function mountedMinZ(weapon: string, level: GunLod, pose: (bot: ReturnType<typeof setup>['bot']) => void, sway = 0): number {
  const { state, bot, views } = setup()
  bot.weapon = weapon
  pose(bot)
  state.player.pos = [bot.pos[0] + (level === 'near' ? 5 : 20), bot.pos[1], bot.pos[2]]
  views.update(state)
  const root = views.group.children.find((r) => r.userData.actorId === bot.id)!
  const upper = root.getObjectByName('upper')!
  if (sway) upper.rotation.x = sway
  root.updateMatrixWorld(true)
  const gun = root.getObjectByName('gun') as THREE.Mesh
  expect(gun.userData.lod).toBe(level)
  return new THREE.Box3().setFromObject(gun, true).min.z - bot.pos[2]
}
function setup() {
  const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
  spawnBots(state, createBotBrains(1), saltworks)
  const views = createActorViews()
  return { state, views, bot: state.bots[0]! }
}

describe('gun models v3 (BL-99)', () => {
  it('the near shotgun has its ventilated rib and rear sight: a part reaches y 0.05 (the rear sight, above the 0.045 bead sight) and one lies along the barrel top, 0.37 to 0.69 m ahead of the receiver; the far one has neither', () => {
    const rib = (g: THREE.BufferGeometry): number => {
      const p = g.getAttribute('position')
      return Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) > 0.0365 && p.getY(i) < 0.0375 && p.getZ(i) < -0.4 && p.getZ(i) > -0.65).length
    }
    const near = gunGeometry('shotgun', 'near')
    expect(near.boundingBox!.max.y).toBeGreaterThanOrEqual(0.049)
    expect(rib(near)).toBeGreaterThan(0)
    expect(gunGeometry('shotgun', 'far').boundingBox!.max.y).toBeLessThan(0.049)
  })

  it('GUN_CLASS has a row for every gun id in GUNS and for no other id, and the classes used are exactly the 8 names: rifle, smg, shotgun, marksman, sniper, lmg, launcher, pistol', () => {
    expect(Object.keys(GUN_CLASS).sort()).toEqual(Object.keys(GUNS).sort())
    expect([...new Set(Object.values(GUN_CLASS))].sort()).toEqual([...CLASSES].sort())
  })

  it('the class of each of the ten guns follows the table above (kestrel rifle, hornet and wren smg, breaker12 shotgun, harrier marksman, longwatch sniper, gannet and hailstone lmg, p10 pistol, petrel launcher), and gunClassOf(null) and gunClassOf(\'nope\') are rifle', () => {
    const table: Record<string, GunClass> = { kestrel: 'rifle', hornet: 'smg', wren: 'smg', breaker12: 'shotgun', harrier: 'marksman', longwatch: 'sniper', gannet: 'lmg', hailstone: 'lmg', p10: 'pistol', petrel: 'launcher' }
    expect(Object.keys(table)).toHaveLength(10)
    for (const [id, cls] of Object.entries(table)) expect(gunClassOf(id), id).toBe(cls)
    expect(gunClassOf(null)).toBe('rifle')
    expect(gunClassOf('nope')).toBe('rifle')
    expect(gunClassOf('constructor')).toBe('rifle') // a prototype key is no gun
  })

  it("each class's third-person gun is one merged geometry with the near triangle count of its row in the table above, and its far geometry (BL-103) has the far count of its row", () => {
    for (const c of CLASSES) {
      for (const [level, range] of [['near', NEAR_RANGE[c]], ['far', FAR_RANGE[c]]] as const) {
        const g = gunGeometry(c, level)
        expect(g.getAttribute('color'), `${c} ${level}`).toBeDefined() // one merged, vertex-coloured geometry
        const t = triangles(g)
        expect(t, `${c} ${level}`).toBeGreaterThanOrEqual(range[0])
        expect(t, `${c} ${level}`).toBeLessThanOrEqual(range[1])
      }
    }
  })

  it("each class's gun is at most 0.72 m long and its bounding box does not go beyond z -0.80, both modelled and mounted at its class pocket (GUN_MOUNT[cls]), standing, crouched, sprinting and at the extremes of the idle sway, for the near and the far geometry", () => {
    for (const level of LEVELS) {
      for (const c of CLASSES) {
        const g = gunGeometry(c, level)
        g.computeBoundingBox()
        expect(-g.boundingBox!.min.z, `${c} ${level} length`).toBeLessThanOrEqual(0.72 + 1e-6) // float32 vertices
        expect(g.boundingBox!.max.z, `${c} ${level} rear`).toBeLessThanOrEqual(1e-6)
        expect(g.boundingBox!.min.z, `${c} ${level} modelled`).toBeGreaterThanOrEqual(-0.8)
        const w = GUN_OF[c]
        expect(mountedMinZ(w, level, () => {}), `${c} ${level} standing`).toBeGreaterThanOrEqual(-0.8)
        expect(mountedMinZ(w, level, (b) => (b.stance = 'crouch')), `${c} ${level} crouched`).toBeGreaterThanOrEqual(-0.8)
        expect(mountedMinZ(w, level, (b) => ((b.sprinting = true), (b.vel = [0, 0, -6.5]))), `${c} ${level} sprinting`).toBeGreaterThanOrEqual(-0.8)
        expect(mountedMinZ(w, level, () => {}, 0.012), `${c} ${level} sway +`).toBeGreaterThanOrEqual(-0.8)
        expect(mountedMinZ(w, level, () => {}, -0.012), `${c} ${level} sway -`).toBeGreaterThanOrEqual(-0.8)
      }
    }
  })

  it('each gun length is the table value minus 0.03 m up to the table value, never above it (so 0.72 never becomes 0.75) (pistol 0.18, smg 0.45, rifle 0.70, shotgun 0.72, marksman 0.72, sniper 0.72, lmg 0.72, launcher 0.70)', () => {
    for (const level of LEVELS) {
      for (const c of CLASSES) {
        const g = gunGeometry(c, level)
        g.computeBoundingBox()
        const len = -g.boundingBox!.min.z
        expect(len, `${c} ${level}`).toBeLessThanOrEqual(LENGTH[c] + 1e-6)
        expect(len, `${c} ${level}`).toBeGreaterThanOrEqual(LENGTH[c] - 0.03 - 1e-6)
        expect(GUN_LENGTH[c]).toBe(LENGTH[c])
      }
    }
  })

  it('all 8 classes can be told apart by outline: the side silhouettes (the geometry projected onto the z-y plane, rasterised as filled triangles in 0.02 m cells by the test) differ pairwise by at least 25% of the union of their cells (1 minus intersection over union), and the same holds at 15 % (owner decision D2, option A) for the top silhouettes of the three pairs that are closest in side view', () => {
    const pairs: { name: string; a: GunClass; b: GunClass; side: number }[] = []
    for (let i = 0; i < CLASSES.length; i++) {
      for (let j = i + 1; j < CLASSES.length; j++) {
        const [a, b] = [CLASSES[i]!, CLASSES[j]!]
        pairs.push({ name: `${a}-${b}`, a, b, side: difference(sil(a, 'side'), sil(b, 'side')) })
      }
    }
    for (const p of pairs) expect(p.side, `side ${p.name}`).toBeGreaterThanOrEqual(0.25)
    for (const p of [...pairs].sort((x, y) => x.side - y.side).slice(0, 3)) expect(difference(sil(p.a, 'top'), sil(p.b, 'top')), `top ${p.name}`).toBeGreaterThanOrEqual(0.15)
  })

  it("the marksman is shorter than or as long as the sniper, and its scope is shorter than the sniper's scope; the lmg has vertices with y at most -0.08 in its front third (z at most -2/3 of its length); the rifle has none there (the bipod)", () => {
    const len = (c: GunClass): number => {
      const g = gunGeometry(c, 'near')
      g.computeBoundingBox()
      return -g.boundingBox!.min.z
    }
    // the scope: the z range of the lens-kind vertices (a lens at each end of the sight)
    const scope = (c: GunClass): number => {
      const zs = ofKind(gunGeometry(c, 'near'), MK.lens).map((v) => v.z)
      expect(zs.length, `${c} has lens-kind vertices`).toBeGreaterThan(0)
      return Math.max(...zs) - Math.min(...zs)
    }
    expect(len('marksman')).toBeLessThanOrEqual(len('sniper'))
    expect(scope('marksman')).toBeLessThan(scope('sniper'))
    expect(scope('marksman')).toBeGreaterThan(0.15) // about 0.20 long
    expect(scope('sniper')).toBeGreaterThan(0.22) // about 0.26 long
    const low = (c: GunClass): number => {
      const p = gunGeometry(c, 'near').getAttribute('position')
      const third = (-2 / 3) * len(c)
      let n = 0
      for (let i = 0; i < p.count; i++) if (p.getY(i) <= -0.08 && p.getZ(i) <= third) n++
      return n
    }
    expect(low('lmg')).toBeGreaterThan(0)
    expect(low('rifle')).toBe(0)
  })

  it("each class's geometry is built once and reused: two calls for the same class return the same object", () => {
    for (const level of LEVELS) for (const c of CLASSES) expect(gunGeometry(c, level), `${c} ${level}`).toBe(gunGeometry(c, level))
    for (const c of CLASSES) {
      expect(gunGeometry(c), `${c} default is near`).toBe(gunGeometry(c, 'near'))
      expect(gunGeometry(c, 'far'), `${c} far is its own geometry`).not.toBe(gunGeometry(c, 'near'))
    }
  })

  it('no gun file or constant of src/sim/ changed: the GUNS rows of the ten guns equal the literals of BL-17, BL-81, BL-83 and BL-89', () => {
    const rows = {
      kestrel: { damageNear: 30, damageFar: 22, rangeNear: 25, rangeFar: 45, rpm: 750, mag: 30, reload: 2.2, ads: 0.25 },
      hornet: { damageNear: 25, damageFar: 16, rangeNear: 12, rangeFar: 25, rpm: 900, mag: 32, reload: 1.9, ads: 0.18 },
      breaker12: { damageNear: 18, damageFar: 8, rangeNear: 6, rangeFar: 12, rpm: 70, mag: 6, reload: 0.5, ads: 0.22, pellets: 8, coneDeg: 6 },
      longwatch: { damageNear: 100, damageFar: 100, rangeNear: 0, rangeFar: 0, rpm: 45, mag: 5, reload: 3.0, ads: 0.45 },
      p10: { damageNear: 34, damageFar: 25, rangeNear: 10, rangeFar: 20, rpm: 0, mag: 12, reload: 1.4, ads: 0.15 },
      harrier: { damageNear: 48, damageFar: 40, rangeNear: 30, rangeFar: 60, rpm: 300, mag: 15, reload: 2.4, ads: 0.3 },
      gannet: { damageNear: 28, damageFar: 21, rangeNear: 20, rangeFar: 40, rpm: 500, mag: 60, reload: 4.2, ads: 0.35 },
      wren: { damageNear: 26, damageFar: 16, rangeNear: 15, rangeFar: 30, rpm: 620, mag: 20, reload: 1.6, ads: 0.12 },
      hailstone: { damageNear: 120, damageFar: 120, rangeNear: 40, rangeFar: 80, rpm: 900, mag: 100, reload: 3.0, ads: 0.25 },
      petrel: { damageNear: 200, damageFar: 0, rangeNear: 0, rangeFar: 7, rpm: 18, mag: 2, reload: 3.0, ads: 0.35, missile: true },
    }
    expect(GUNS).toEqual(rows)
  })

  it('the far geometry of each class has a side silhouette that differs from the near one by at most 15 % of the union (0.02 m cells)', () => {
    for (const c of CLASSES) expect(difference(sil(c, 'side', 0.02, 'near'), sil(c, 'side', 0.02, 'far')), c).toBeLessThanOrEqual(0.15)
  })

  it('every vertex of a third-person gun has an mk attribute, and the cue kinds exist: the rifle has rail-kind vertices on top and lens-kind vertices in its optic; the shotgun and the lmg have none that are lens kind', () => {
    const kinds = new Set<number>(Object.values(MK))
    for (const level of LEVELS) {
      for (const c of CLASSES) {
        const g = gunGeometry(c, level)
        const mk = g.getAttribute('mk')
        expect(mk, `${c} ${level} has mk`).toBeDefined()
        expect(mk.count, `${c} ${level}`).toBe(g.getAttribute('position').count)
        for (let i = 0; i < mk.count; i++) expect(kinds.has(mk.getX(i)), `${c} ${level} vertex ${i} has a kind of BL-104`).toBe(true)
      }
      const rifle = gunGeometry('rifle', level)
      const rails = ofKind(rifle, MK.rail)
      expect(rails.length, `rifle ${level} rail`).toBeGreaterThan(0)
      expect(rails.filter((v) => v.y >= 0.03).length, `rifle ${level} has rail-kind vertices on top`).toBeGreaterThan(0)
      const lens = ofKind(rifle, MK.lens)
      expect(lens.length, `rifle ${level} optic`).toBeGreaterThan(0)
      expect(Math.min(...lens.map((v) => v.y)), `rifle ${level} optic is above the receiver`).toBeGreaterThanOrEqual(0.05)
      for (const c of ['shotgun', 'lmg'] as const) expect(ofKind(gunGeometry(c, level), MK.lens).length, `${c} ${level} has no lens-kind vertex`).toBe(0)
    }
  })

  /**
   * The tooth rule of BL-99: the rail-kind vertices with |x| at most 0.02 and y from 0.03 to 0.07, the highest y level among them (rounded to 0.0005 m),
   * the distinct z values at that level (rounded to 0.0005 m), sorted; taken two by two they are the teeth (start and end of each top face); a run is a
   * chain of teeth whose gap to the next tooth is at most one tooth's own length. Returns the distinct z values and the teeth of the longest run.
   */
  function teethOf(geometries: THREE.BufferGeometry[]): { zs: number[]; longest: number } {
    const round = (v: number): number => Math.round(v / 0.0005)
    const verts = geometries.flatMap((g) => ofKind(g, MK.rail)).filter((v) => Math.abs(v.x) <= 0.02 && v.y >= 0.03 && v.y <= 0.07)
    if (!verts.length) return { zs: [], longest: 0 }
    const top = Math.max(...verts.map((v) => round(v.y)))
    const zs = [...new Set(verts.filter((v) => round(v.y) === top).map((v) => round(v.z) * 0.0005))].sort((a, b) => a - b)
    let longest = 0
    let run = 0
    for (let k = 0; k + 1 < zs.length; k += 2) {
      const len = zs[k + 1]! - zs[k]!
      const gap = k + 2 < zs.length ? zs[k + 2]! - zs[k + 1]! : Infinity
      run++
      longest = Math.max(longest, run)
      if (gap > len + 1e-9) run = 0
    }
    return { zs, longest }
  }

  it('the far geometry has no more than 500 triangles and no rail teeth (the rail is one flat box)', () => {
    for (const c of CLASSES) {
      const g = gunGeometry(c, 'far')
      expect(triangles(g), `${c} far triangles`).toBeLessThanOrEqual(500)
      expect(teethOf([g]).zs.length, `${c} far rail: at most 2 distinct top-level z values, that is at most 1 tooth`).toBeLessThanOrEqual(2)
    }
  })

  it('rail teeth are geometry: the rifle and the smg, the two classes with a toothed top rail in the near view, have 8 to 10 teeth in the longest run of their near geometry and 14 to 18 in their first-person gun and spare meshes together (prototype: rifle 10 and 18, smg 8 and 14, the `n` argument of `comb`, `gun.js` lines 177 and 218)', () => {
    for (const [c, near, fp] of [['rifle', 10, 18], ['smg', 8, 14]] as const) {
      const n = teethOf([gunGeometry(c, 'near')]).longest
      expect(n, `${c} near teeth`).toBeGreaterThanOrEqual(8)
      expect(n, `${c} near teeth`).toBeLessThanOrEqual(10)
      expect(n, `${c} near teeth: the prototype's count`).toBe(near)
      const v = viewGunGeometry(c)
      const m = teethOf([v.gun, v.spare]).longest
      expect(m, `${c} first-person teeth`).toBeGreaterThanOrEqual(14)
      expect(m, `${c} first-person teeth`).toBeLessThanOrEqual(18)
      expect(m, `${c} first-person teeth: the prototype's count`).toBe(fp)
    }
  })

  it('every vertex of every third-person gun, near and far, has the attribute bao (BL-107)', () => {
    for (const level of LEVELS) {
      for (const c of CLASSES) {
        const g = gunGeometry(c, level)
        const bao = g.getAttribute('bao')
        expect(bao, `${c} ${level} has bao`).toBeDefined()
        expect([bao.itemSize, bao.count], `${c} ${level}`).toEqual([1, g.getAttribute('position').count])
        for (let i = 0; i < bao.count; i++) {
          const v = bao.getX(i)
          if (!(Number.isFinite(v) && v >= 0.3 - 1e-6 && v <= 1)) throw new Error(`${c} ${level} vertex ${i}: bao ${v}`)
        }
      }
    }
  })

  it('a third-person gun is built with no occlusion proxies, so its bao is exactly 1 on every vertex (the prototype\'s buildThird passes none), near and far', () => {
    for (const level of LEVELS) {
      for (const c of CLASSES) {
        const bao = gunGeometry(c, level).getAttribute('bao')
        for (let i = 0; i < bao.count; i++) if (bao.getX(i) !== 1) throw new Error(`${c} ${level} vertex ${i}: bao ${bao.getX(i)}`)
      }
    }
  })
})
