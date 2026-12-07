import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { createBotBrains, spawnBots } from '../sim/bots'
import { createState } from '../sim/state'
import { GUNS } from '../sim/tuning'
import { createActorViews } from './actors'
import { triangles } from './geo'
import { GUN_CLASS, GUN_LENGTH, type GunClass, gunClassOf, gunGeometry, silhouette } from './guns'

const CLASSES: GunClass[] = ['rifle', 'smg', 'shotgun', 'marksman', 'sniper', 'lmg', 'launcher', 'pistol']
const GUN_OF: Record<GunClass, string> = { rifle: 'kestrel', smg: 'hornet', shotgun: 'breaker12', marksman: 'harrier', sniper: 'longwatch', lmg: 'gannet', launcher: 'petrel', pistol: 'p10' }
const TRI_RANGE: Record<GunClass, [number, number]> = { pistol: [40, 60], smg: [60, 100], rifle: [90, 150], shotgun: [80, 120], marksman: [90, 140], sniper: [100, 160], lmg: [130, 200], launcher: [70, 110] }
const LENGTH: Record<GunClass, number> = { pistol: 0.18, smg: 0.45, rifle: 0.7, shotgun: 0.72, marksman: 0.72, sniper: 0.72, lmg: 0.72, launcher: 0.7 }

/** 1 minus intersection over union of two cell sets. */
function difference(a: Set<string>, b: Set<string>): number {
  let both = 0
  for (const k of a) if (b.has(k)) both++
  return 1 - both / (a.size + b.size - both)
}
const sil = (c: GunClass, view: 'side' | 'top', cell = 0.02): Set<string> => silhouette([gunGeometry(c)], view, cell)

/** World z extent of the `gun` mesh of a figure holding `weapon`, relative to the figure's feet; `pose` edits the actor first, `sway` the upper-body lean. */
function mountedMinZ(weapon: string, pose: (bot: ReturnType<typeof setup>['bot']) => void, sway = 0): number {
  const { state, bot, views } = setup()
  bot.weapon = weapon
  pose(bot)
  views.update(state)
  const root = views.group.children.find((r) => r.userData.actorId === bot.id)!
  const upper = root.getObjectByName('upper')!
  if (sway) upper.rotation.x = sway
  root.updateMatrixWorld(true)
  const gun = root.getObjectByName('gun') as THREE.Mesh
  return new THREE.Box3().setFromObject(gun, true).min.z - bot.pos[2]
}
function setup() {
  const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
  spawnBots(state, createBotBrains(1), saltworks)
  const views = createActorViews()
  return { state, views, bot: state.bots[0]! }
}

describe('gun models v2 (BL-99)', () => {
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

  it("each class's third-person gun is one merged geometry with at least 40 and at most 200 triangles, inside the class's own range in the table", () => {
    for (const c of CLASSES) {
      const g = gunGeometry(c)
      expect(g.getAttribute('color'), c).toBeDefined() // one merged, vertex-coloured geometry
      const t = triangles(g)
      expect(t, c).toBeGreaterThanOrEqual(40)
      expect(t, c).toBeLessThanOrEqual(200)
      expect(t, c).toBeGreaterThanOrEqual(TRI_RANGE[c][0])
      expect(t, c).toBeLessThanOrEqual(TRI_RANGE[c][1])
    }
  })

  it("each class's gun is at most 0.72 m long and its bounding box does not go beyond z -0.80, both modelled (rear end at z 0, muzzle at z -length) and mounted at (0, 1.10, -0.05) on a standing figure at yaw 0, crouched at yaw 0, sprinting (the upper body leaned 0.17 rad about the hip, the gun at hip-local (0, 0.20, -0.05)) and at the extremes of the idle sway (+-0.012 rad about the hip, standing idle only); the bound is on the bounding box", () => {
    for (const c of CLASSES) {
      const g = gunGeometry(c)
      g.computeBoundingBox()
      expect(-g.boundingBox!.min.z, `${c} length`).toBeLessThanOrEqual(0.72 + 1e-6) // float32 vertices
      expect(g.boundingBox!.max.z, `${c} rear`).toBeLessThanOrEqual(1e-6)
      expect(-0.05 + g.boundingBox!.min.z, `${c} modelled`).toBeGreaterThanOrEqual(-0.8)
      const w = GUN_OF[c]
      expect(mountedMinZ(w, () => {}), `${c} standing`).toBeGreaterThanOrEqual(-0.8)
      expect(mountedMinZ(w, (b) => (b.stance = 'crouch')), `${c} crouched`).toBeGreaterThanOrEqual(-0.8)
      expect(mountedMinZ(w, (b) => ((b.sprinting = true), (b.vel = [0, 0, -6.5]))), `${c} sprinting`).toBeGreaterThanOrEqual(-0.8)
      expect(mountedMinZ(w, () => {}, 0.012), `${c} sway +`).toBeGreaterThanOrEqual(-0.8)
      expect(mountedMinZ(w, () => {}, -0.012), `${c} sway -`).toBeGreaterThanOrEqual(-0.8)
    }
  })

  it('each gun length is the table value minus 0.03 m up to the table value, never above it (so 0.72 never becomes 0.75) (pistol 0.18, smg 0.45, rifle 0.70, shotgun 0.72, marksman 0.72, sniper 0.72, lmg 0.72, launcher 0.70)', () => {
    for (const c of CLASSES) {
      const g = gunGeometry(c)
      g.computeBoundingBox()
      const len = -g.boundingBox!.min.z
      expect(len, c).toBeLessThanOrEqual(LENGTH[c] + 1e-6)
      expect(len, c).toBeGreaterThanOrEqual(LENGTH[c] - 0.03 - 1e-6)
      expect(GUN_LENGTH[c]).toBe(LENGTH[c])
    }
  })

  it('all 8 classes can be told apart by outline: the side silhouettes (the geometry projected onto the z-y plane, rasterised as filled triangles in 0.02 m cells by the test) differ pairwise by at least 25% of the union of their cells (1 minus intersection over union), and the same holds for the top silhouettes of the three pairs that are closest in side view', () => {
    const pairs: { name: string; a: GunClass; b: GunClass; side: number }[] = []
    for (let i = 0; i < CLASSES.length; i++) {
      for (let j = i + 1; j < CLASSES.length; j++) {
        const [a, b] = [CLASSES[i]!, CLASSES[j]!]
        pairs.push({ name: `${a}-${b}`, a, b, side: difference(sil(a, 'side'), sil(b, 'side')) })
      }
    }
    for (const p of pairs) expect(p.side, `side ${p.name}`).toBeGreaterThanOrEqual(0.25)
    for (const p of [...pairs].sort((x, y) => x.side - y.side).slice(0, 3)) expect(difference(sil(p.a, 'top'), sil(p.b, 'top')), `top ${p.name}`).toBeGreaterThanOrEqual(0.25)
  })

  it("the marksman is shorter than or as long as the sniper, and its scope is shorter than the sniper's scope; the lmg has vertices with y at most -0.08 in its front third (z at most -2/3 of its length); the rifle has none there (the bipod)", () => {
    const len = (c: GunClass): number => {
      const g = gunGeometry(c)
      g.computeBoundingBox()
      return -g.boundingBox!.min.z
    }
    // the scope: the vertices above the receiver and the cheek rest (y 0.055 or more)
    const scope = (c: GunClass): number => {
      const p = gunGeometry(c).getAttribute('position')
      const zs: number[] = []
      for (let i = 0; i < p.count; i++) if (p.getY(i) >= 0.055) zs.push(p.getZ(i))
      return Math.max(...zs) - Math.min(...zs)
    }
    expect(len('marksman')).toBeLessThanOrEqual(len('sniper'))
    expect(scope('marksman')).toBeLessThan(scope('sniper'))
    const low = (c: GunClass): number => {
      const p = gunGeometry(c).getAttribute('position')
      const third = (-2 / 3) * len(c)
      let n = 0
      for (let i = 0; i < p.count; i++) if (p.getY(i) <= -0.08 && p.getZ(i) <= third) n++
      return n
    }
    expect(low('lmg')).toBeGreaterThan(0)
    expect(low('rifle')).toBe(0)
  })

  it("each class's geometry is built once and reused: two calls for the same class return the same object", () => {
    for (const c of CLASSES) expect(gunGeometry(c), c).toBe(gunGeometry(c))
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
})
