// @vitest-environment happy-dom
import * as THREE from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { createGame, debugState, startMatch, stepTicks, takeEvents } from '../game'
import { saltworks } from '../map/saltworks'
import { createActor, createState, equip, type SimEvent, type SimState } from '../sim/state'
import { BODY } from '../sim/tuning'
import { arena } from '../testing/helpers'
import { createHud } from '../ui/hud'
import { createDecals } from './decals'
import { createEffects } from './effects'
import { createFx, fitPlayerFlash, FX, PALETTE, type Fx, zoneMiddle } from './fx'

afterEach(() => void (FX.enabled = true))

const BOXES = [
  { min: [10, 0, 10] as [number, number, number], max: [12, 3, 12] as [number, number, number], material: 'concrete' },
  { min: [20, 0, 10] as [number, number, number], max: [22, 3, 12] as [number, number, number], material: 'metal' },
  { min: [30, 0, 10] as [number, number, number], max: [32, 3, 12] as [number, number, number], material: 'wood' },
]
const world = (): SimState => {
  const s = createState(arena(BOXES), { mode: 'tdm', difficulty: 'regular', seed: 1 })
  s.player.pos = [50, 0, 50]
  const bot = createActor(2, 'B', [50, 0, 30], 0)
  equip(bot, 'kestrel', 'p10')
  bot.aimYaw = 0
  s.bots.push(bot)
  const target = createActor(3, 'B', [55, 0, 25], 0)
  s.bots.push(target)
  return s
}
const MUZZLE = [50, 1.4, 29.4] as const
const fx = (): Fx => createFx({ muzzle: (id, out) => (id === 2 ? out.set(...MUZZLE) : null), boxes: BOXES })
const shot = (o: Partial<SimEvent> = {}): SimEvent => ({ type: 'shot', tick: 1, actorId: 2, pos: [50, 1.65, 30], weapon: 'kestrel', suppressed: false, ...o })
const hit = (o: Partial<SimEvent> = {}): SimEvent => ({ type: 'hit', tick: 1, actorId: 2, pos: [11, 1, 11], normal: [0, 0, 1], weapon: 'kestrel', ...o })
const kinds = (f: Fx): string[] => [...new Set(f.stats().particles.map((p) => p.kind))].sort()

describe('shot visuals (BL-113)', () => {
  it("a shot event of a bot that is not suppressed shows one flash instance at the gun's muzzle for 40 to 60 ms; a suppressed shot, and a player shot with suppressed true, shows none; with FX.enabled true the HUD has no CSS flash element any more", () => {
    const s = world()
    const f = fx()
    f.update(s, [shot()], 0)
    const flashes = f.stats().flashes
    expect(flashes).toHaveLength(1)
    expect(flashes[0]!.pos).toEqual([...MUZZLE])
    expect(flashes[0]!.life).toBeGreaterThanOrEqual(0.04)
    expect(flashes[0]!.life).toBeLessThanOrEqual(0.06)
    f.update(s, [], 0.07)
    f.update(s, [], 0.01)
    expect(f.stats().flashes).toHaveLength(0)
    f.update(s, [shot({ suppressed: true })], 0)
    expect(f.stats().flashes).toHaveLength(0)
    // the player's own shot: the gun's flash shows for FEEDBACK.muzzleFlash, and a suppressed one shows none
    f.update(s, [shot({ actorId: 1, pos: [50, 1.65, 50] })], 0)
    expect(f.playerFlash.visible).toBe(true)
    f.update(s, [], 0.06)
    expect(f.playerFlash.visible).toBe(false)
    f.update(s, [shot({ actorId: 1, suppressed: true })], 0)
    expect(f.playerFlash.visible).toBe(false)
    // the HUD has no CSS flash with FX on
    document.body.innerHTML = ''
    createHud(document, saltworks)
    expect(document.querySelector('[data-test="muzzle-flash"]')).toBeNull()
  })

  it("the tracer of a hit on a soldier ends at the target's x and z from state and at the height of the zone's middle (standing head 1.675, body 1.225, limb 0.45; crouched 1.075, 0.775, 0.3; an explosion hit 0.9 and 0.6) within 1e-6, and the cloth-dust puff starts there", () => {
    const want: [string, 'head' | 'body' | 'limb' | undefined, number][] = [
      ['stand', 'head', 1.675], ['stand', 'body', 1.225], ['stand', 'limb', 0.45],
      ['crouch', 'head', 1.075], ['crouch', 'body', 0.775], ['crouch', 'limb', 0.3],
      ['stand', undefined, 0.9], ['crouch', undefined, 0.6],
    ]
    for (const [stance, zone, height] of want) {
      const s = world()
      s.bots[1]!.stance = stance as 'stand' | 'crouch'
      expect(zoneMiddle(stance as 'stand' | 'crouch', zone), `${stance} ${zone}`).toBeCloseTo(height, 9)
      const f = fx()
      f.update(s, [shot(), hit({ targetId: 3, zone, pos: [0, 0, 0], damage: 20 })], 0)
      const t = f.stats().tracers[0]!
      const target = s.bots[1]!
      expect(Math.abs(t.b[0] - target.pos[0]), `${stance} ${zone} x`).toBeLessThan(1e-6)
      expect(Math.abs(t.b[2] - target.pos[2]), `${stance} ${zone} z`).toBeLessThan(1e-6)
      expect(Math.abs(t.b[1] - (target.pos[1] + height)), `${stance} ${zone} y`).toBeLessThan(1e-6)
      if (zone) {
        const puff = f.stats().particles.find((p) => p.kind === 'cloth')!
        expect(puff.pos[0]).toBeCloseTo(t.b[0], 6)
        expect(puff.pos[1]).toBeCloseTo(t.b[1], 6)
        expect(puff.pos[2]).toBeCloseTo(t.b[2], 6)
      }
    }
    expect(BODY.standHeight).toBe(1.8)
  })

  it("with FX.enabled false a player shot shows today's CSS flash (none when suppressed), the holes are the per-hole meshes capped at 64 as BL-28 says today, a Petrel blast is the one growing sphere, and the module adds no InstancedMesh, no particle pool and no tracer", () => {
    FX.enabled = false
    const s = world()
    const f = fx()
    f.update(s, [shot(), hit({ targetId: 3, zone: 'body' }), { type: 'explosion', tick: 1, actorId: 1, pos: [3, 1, 4], weapon: 'petrel' }, hit()], 0.1)
    let instanced = 0
    let points = 0
    f.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) instanced++
      if ((o as THREE.Points).isPoints) points++
    })
    expect(f.group.children).toHaveLength(0)
    expect([instanced, points]).toEqual([0, 0])
    expect(f.stats().tracers).toEqual([])
    const decals = createDecals({ boxes: BOXES })
    decals.onEvents(Array.from({ length: 100 }, (_, i) => hit({ tick: i })))
    expect(decals.group.children).toHaveLength(64)
    expect(decals.group.children.every((c) => (c as THREE.Mesh).isMesh && !(c as THREE.InstancedMesh).isInstancedMesh)).toBe(true)
    const effects = createEffects()
    effects.update(s, [{ type: 'explosion', tick: 1, actorId: 1, pos: [3, 1, 4], weapon: 'petrel' }], 0)
    expect(effects.group.children).toHaveLength(1)
    expect((effects.group.children[0] as THREE.Mesh).geometry.type).toBe('SphereGeometry')
    // the CSS flash of the HUD is today's
    document.body.innerHTML = ''
    const hud = createHud(document, saltworks)
    hud.update(s, [shot({ actorId: 1, suppressed: true })], 1)
    expect(document.querySelector('[data-test="muzzle-flash"]')!.classList.contains('on')).toBe(false)
    hud.update(s, [shot({ actorId: 1, suppressed: false })], 1)
    expect(document.querySelector('[data-test="muzzle-flash"]')!.classList.contains('on')).toBe(true)
  })

  it('a shot followed by hit events of the same tick and actor gives one tracer per hit endpoint (shotgun up to 8) and a miss gives a tracer 80 m long along aimYaw and aimPitch; the cadence of SMG and LMG is every third shot, and a launcher shot shows no tracer', () => {
    const s = world()
    const f = fx()
    f.update(s, [shot({ weapon: 'breaker12' }), ...Array.from({ length: 10 }, (_, i) => hit({ pos: [11 + i * 0.01, 1, 11] }))], 0)
    expect(f.stats().tracers).toHaveLength(8) // up to 8 pellets
    const g = fx()
    g.update(s, [shot({ weapon: 'kestrel' }), hit({ pos: [21, 1, 11] })], 0)
    expect(g.stats().tracers).toHaveLength(1)
    expect(g.stats().tracers[0]!.b).toEqual([21, 1, 11])
    // a miss: 80 m along the actor's aim
    const bot = s.bots[0]!
    bot.aimYaw = 0.5
    bot.aimPitch = 0.1
    const h = fx()
    h.update(s, [shot({ weapon: 'kestrel' })], 0)
    const t = h.stats().tracers[0]!
    expect(Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1], t.b[2] - t.a[2])).toBeCloseTo(80, 6)
    const dir = [-Math.sin(0.5) * Math.cos(0.1), Math.sin(0.1), -Math.cos(0.5) * Math.cos(0.1)]
    for (let i = 0; i < 3; i++) expect((t.b[i]! - t.a[i]!) / 80).toBeCloseTo(dir[i]!, 9)
    // SMG and LMG: every third shot; the launcher none; a suppressed shot none
    for (const weapon of ['hornet', 'gannet']) {
      const k = fx()
      for (let n = 0; n < 6; n++) k.update(s, [shot({ weapon, tick: n + 1 })], 0)
      expect(k.stats().tracers, weapon).toHaveLength(2)
    }
    const l = fx()
    for (let n = 0; n < 6; n++) l.update(s, [shot({ weapon: 'petrel', tick: n + 1 })], 0)
    expect(l.stats().tracers).toHaveLength(0)
    const q = fx()
    q.update(s, [shot({ suppressed: true })], 0)
    expect(q.stats().tracers).toHaveLength(0)
  })

  it('a hit on concrete, metal, wood and ground emits the particle kinds of the table; a hit on a soldier emits only the cloth-dust kind and nothing red', () => {
    const s = world()
    const run = (pos: [number, number, number], extra: Partial<SimEvent> = {}): string[] => {
      const f = fx()
      f.update(s, [hit({ pos, ...extra })], 0)
      return kinds(f)
    }
    expect(run([11, 1, 11])).toEqual(['chip', 'dust'])
    expect(run([21, 1, 11])).toEqual(['ember', 'spark'])
    expect(run([31, 1, 11])).toEqual(['splinter'])
    expect(run([70, 0, 70], { normal: [0, 1, 0] })).toEqual(['dust'])
    const f = fx()
    f.update(s, [hit({ targetId: 3, zone: 'body', pos: [55, 1, 25] })], 0)
    expect(kinds(f)).toEqual(['cloth'])
    const [r, g, b] = PALETTE.cloth
    expect(r - g).toBeLessThan(0.2)
    expect(r - b).toBeLessThan(0.3) // tan, not red
  })

  it('the particle pool never holds more than 256 and a blast never more than BLAST.max (8)', () => {
    const s = world()
    const f = fx()
    for (let i = 0; i < 100; i++) f.update(s, [hit({ tick: i, pos: [21, 1, 11] }), { type: 'explosion', tick: i, actorId: 1, pos: [3 + i, 1, 4], weapon: 'petrel' }], 0)
    expect(f.stats().particles.length).toBeLessThanOrEqual(256)
    expect(f.stats().particles.length).toBe(256)
    expect(f.stats().blasts).toBeLessThanOrEqual(8)
    expect(f.stats().blasts).toBe(8)
    expect(FX.particles).toBe(256)
    expect(FX.blast.max).toBe(8)
  })

  it("casings are at most 16, rest within 3.5 s, and a bot's casings appear only within 15 m", () => {
    const s = world()
    const f = fx()
    for (let i = 0; i < 40; i++) f.update(s, [shot({ actorId: 1, pos: [50, 1.65, 50], tick: i + 1 })], 0)
    expect(f.stats().casings.length).toBeLessThanOrEqual(16)
    expect(f.stats().casings.length).toBe(16)
    for (let i = 0; i < 4 * 60; i++) f.update(s, [], 1 / 60) // 4 s
    expect(f.stats().casings).toHaveLength(0) // gone by 3.5 s
    // at rest by 3 s: the position no longer changes
    const g = fx()
    g.update(s, [shot({ actorId: 1, pos: [50, 1.65, 50] })], 0)
    for (let i = 0; i < 3.1 * 60; i++) g.update(s, [], 1 / 60)
    const before = g.stats().casings[0]!.pos.slice()
    g.update(s, [], 1 / 60)
    expect(g.stats().casings[0]!.pos).toEqual(before)
    // a bot at 14.9 m has casings, one at 15.1 m has none
    const near = world()
    near.bots[0]!.pos = [50, 0, 50 - 14.9]
    const far = world()
    far.bots[0]!.pos = [50, 0, 50 - 15.1]
    const a = fx()
    a.update(near, [shot()], 0)
    const b = fx()
    b.update(far, [shot()], 0)
    expect(a.stats().casings).toHaveLength(1)
    expect(b.stats().casings).toHaveLength(0)
  })

  it('the effects use only render-local randomness and write no state: a seeded match is equal with fx attached and not', () => {
    const run = (attach: boolean): string => {
      const game = createGame(saltworks)
      startMatch(game, { mode: 'tdm', difficulty: 'regular', seed: 9 })
      const f = createFx({ muzzle: () => new THREE.Vector3(0, 1.4, 0), boxes: saltworks.boxes })
      const decals = createDecals({ boxes: saltworks.boxes })
      for (let i = 0; i < 100; i++) {
        stepTicks(game, 6)
        const events = takeEvents(game)
        if (attach) {
          f.update(game.state, events, 0.1)
          decals.onEvents(events)
          decals.update(0.1)
        }
      }
      return JSON.stringify(debugState(game))
    }
    const a = run(false)
    expect(JSON.parse(a).tick).toBe(600)
    expect(run(true)).toBe(a)
  })

  it('a Petrel blast lasts 2 to 3 s and none of its objects is named blood, gore or limb', () => {
    const s = world()
    const f = fx()
    f.update(s, [{ type: 'explosion', tick: 1, actorId: 1, pos: [3, 1, 4], weapon: 'petrel' }], 0)
    expect(f.stats().blasts).toBe(1)
    let life = 0
    while (f.stats().blasts > 0 && life < 4) {
      f.update(s, [], 1 / 60)
      life += 1 / 60
    }
    expect(life).toBeGreaterThanOrEqual(2)
    expect(life).toBeLessThanOrEqual(3 + 1 / 60)
    f.group.traverse((o) => expect(o.name).not.toMatch(/blood|gore|limb/i))
  })

  it('on a slow frame (dt 0.1 s, slower than the flash and the tracer life) the shot frame still draws the player flash and a tracer segment of non-zero length, the next update removes them, and at dt 1/60 they last about their stated life', () => {
    const s = world()
    const f = fx()
    f.update(s, [shot({ actorId: 1, pos: [50, 1.65, 50] })], 0.1)
    expect(f.playerFlash.visible).toBe(true)
    const tracerMesh = f.group.getObjectByName('tracers') as THREE.InstancedMesh
    expect(tracerMesh.count).toBe(1)
    const seg = tracerMesh.geometry.getAttribute('aSeg') as THREE.BufferAttribute
    expect(seg.getY(0) - seg.getX(0)).toBeGreaterThan(0)
    f.update(s, [], 0.1)
    expect(f.playerFlash.visible).toBe(false)
    expect(f.stats().tracers).toHaveLength(0)
    expect(tracerMesh.count).toBe(0)
    // at 60 fps the flash lasts FEEDBACK.muzzleFlash (0.05 s: 3 updates) and the tracer its 40 to 80 ms
    const g = fx()
    g.update(s, [shot({ actorId: 1, pos: [50, 1.65, 50] })], 1 / 60)
    let flashFrames = 1
    let tracerFrames = 1
    for (let i = 0; i < 12; i++) {
      g.update(s, [], 1 / 60)
      if (g.playerFlash.visible) flashFrames++
      if (g.stats().tracers.length) tracerFrames++
    }
    expect(flashFrames).toBeGreaterThanOrEqual(2)
    expect(flashFrames).toBeLessThanOrEqual(4)
    expect(tracerFrames).toBeGreaterThanOrEqual(3)
    expect(tracerFrames).toBeLessThanOrEqual(6)
  })

  it('metal sparks fall: a spark\'s upward speed drops by about gravity times the time (verify round 3, BL-113)', () => {
    const s = world()
    const f = fx()
    f.update(s, [hit({ pos: [21, 1, 11] })], 0) // the metal box
    const spark = f.stats().particles.find((p) => p.kind === 'spark')!
    expect(spark).toBeDefined()
    const before = spark.vel[1]
    f.update(s, [], 0.05)
    expect(before - spark.vel[1]).toBeGreaterThan(0.5) // 12 m/s^2 over 0.05 s is 0.6
  })

  it('the player flash is divided by the ADS zoom and hidden with the gun, so a zoom-6 scope shot never fills the screen (code review 1 B1, BL-113)', () => {
    const s = world()
    const f = fx()
    f.update(s, [shot({ actorId: 1, pos: [50, 1.65, 50] })], 0)
    const size = f.playerFlash.userData.size as number
    fitPlayerFlash(f.playerFlash, true, 1)
    expect(f.playerFlash.scale.x).toBeCloseTo(size, 9) // at the hip: its own size
    fitPlayerFlash(f.playerFlash, true, 6)
    expect(f.playerFlash.scale.x).toBeCloseTo(size / 6, 9) // zoom 6: a sixth, so the same size on the screen
    expect(f.playerFlash.visible).toBe(true)
    fitPlayerFlash(f.playerFlash, false, 6) // the gun is hidden (the scope, a dead player)
    expect(f.playerFlash.visible).toBe(false)
  })

  it('a missile leaves the same number of smoke points per second at 30, 60 and 144 fps, and the pool holds the other effects (code review 1 B3, BL-113)', () => {
    const count = (fps: number): number => {
      const s = world()
      s.projectiles.push({ id: 7, kind: 'missile', ownerId: 2, pos: [40, 2, 40], vel: [0, 0, -20], fuseTicks: 600 })
      const f = fx()
      let n = 0
      for (let i = 0; i < fps; i++) {
        const before = f.stats().particles.length
        f.update(s, [], 1 / fps)
        n += Math.max(0, f.stats().particles.length - before)
      }
      return n
    }
    for (const fps of [30, 60, 144]) expect(Math.abs(count(fps) - FX.blast.trail), `${fps} fps`).toBeLessThanOrEqual(1)
  })

  it("a crouched or sliding player's tracer starts at the crouched eye, not above the head (code review 1 F5, BL-113)", () => {
    const s = world()
    s.player.stance = 'crouch'
    const f = fx()
    f.update(s, [shot({ actorId: 1, pos: [50, 1.05, 50] })], 0)
    expect(f.stats().tracers[0]!.a[1]).toBeCloseTo(BODY.eyeCrouch - 0.1, 9)
  })
})
