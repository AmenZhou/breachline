import { describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { addEnemy, arena, bury, mask, pitchAt, sim } from '../testing/helpers'
import { adsZoom, spread } from './selectors'
import { type SimEvent, emptyFrame, equip } from './state'
import { actorBox } from './movement'
import { raycastBoxes } from './raycast'
import { falloffDamage, zoneMultiplier } from './damage'
import { step } from './step'
import { aimLineAngles, firePellets, magSize, pelletDirections, recoilGate, zoomOf } from './weapons'
import { random } from './state'
import type { Vec3 } from '../map/map'
import { ADS_ZOOM, DT, GUNS, MOVE, RECOIL, SPREAD, SWITCH_TIME, fireInterval, ticks } from './tuning'

type Sim = ReturnType<typeof sim>
const shotTicks = (s: Sim): number[] => s.events.filter((e) => e.type === 'shot').map((e) => e.tick)
const shotCount = (s: Sim): number => shotTicks(s).length
const rad = (deg: number): number => (deg * Math.PI) / 180
/** A small seeded stream of numbers in [0, 1) for the pure seam tests. */
const lcg = (seed: number) => {
  let x = seed
  return (): number => (x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296
}
const lineDir = (yaw: number, pitch: number): Vec3 => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]
const angleBetween = (a: Vec3, b: Vec3): number => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))

/** A duel set-up: an enemy `distance` m away, the player fully aimed at its body centre, so every bullet is a body hit. */
function duel(distance: number, primary = 'kestrel', secondary = 'p10') {
  const s = sim(arena())
  equip(s.state.player, primary, secondary)
  const enemy = addEnemy(s, distance)
  s.state.player.adsT = 1
  return { s, enemy, hold: { buttons: ['ads' as const], pitch: pitchAt(distance, 1.2) } }
}

/** Holds fire until `n` shots have been fired (automatic guns), then lets go. */
function fireShots(d: ReturnType<typeof duel>, n: number): void {
  while (shotCount(d.s) < n) d.s.tick(1, { ...d.hold, buttons: ['ads', 'fire'] })
  d.s.tick(1, d.hold)
}

/** Taps fire n times, 9 ticks apart (semi-auto guns). */
function tapShots(d: ReturnType<typeof duel>, n: number): void {
  for (let i = 0; i < n; i++) {
    d.s.tick(1, { ...d.hold, buttons: ['ads', 'fire'] })
    d.s.tick(8, d.hold)
  }
}

describe('fire rate, magazine and reload (BL-16)', () => {
  it('Kestrel fires 750 RPM: 5 ticks between shots', () => {
    const s = sim(arena())
    s.tick(60, { buttons: ['fire'] })
    const t = shotTicks(s)
    expect(fireInterval(GUNS.kestrel!)).toBe(5)
    expect(t.length).toBe(12)
    for (let i = 1; i < t.length; i++) expect(t[i]! - t[i - 1]!).toBe(fireInterval(GUNS.kestrel!))
  })
  it('the magazine holds the gun size and counts down', () => {
    const s = sim(arena())
    expect(s.state.player.mag).toBe(GUNS.kestrel!.mag)
    s.tick(5, { buttons: ['fire'] })
    expect(s.state.player.mag).toBe(GUNS.kestrel!.mag - 1)
    s.tick(300, { buttons: ['fire'] })
    expect(shotCount(s)).toBeGreaterThanOrEqual(GUNS.kestrel!.mag) // the player never runs dry (instant refill, below)
  })
  it("the human player's empty magazine refills in the same tick, to the effective size (45 with Extended mag on the Kestrel); a bot's does not; the rule follows the instantRefill flag: an actor with the flag set refills and one without does not, whatever its id", () => {
    const x = sim(arena())
    expect(x.state.player.instantRefill).toBe(true)
    x.state.player.attachment = 'extmag'
    x.state.player.mag = 1
    x.tick(1, { buttons: ['fire'] })
    expect(x.state.player.mag).toBe(45)

    const f = sim(arena())
    f.state.player.instantRefill = false // the human id without the flag does not refill
    f.state.player.mag = 1
    f.tick(1, { buttons: ['fire'] })
    expect(f.state.player.mag).toBe(0)
    const flagged = sim(arena())
    const flaggedBot = addEnemy(flagged, 20)
    equip(flaggedBot, 'kestrel', 'p10')
    flaggedBot.instantRefill = true // a bot id with the flag does refill
    flaggedBot.mag = 1
    step(flagged.state, { [flaggedBot.id]: { ...emptyFrame(flaggedBot.id, flaggedBot.yaw), buttons: mask('fire') } }, flagged.map)
    expect(flaggedBot.mag).toBe(GUNS.kestrel!.mag)

    const s = sim(arena())
    s.state.player.mag = 1
    s.tick(1, { buttons: ['fire'] })
    expect(shotCount(s)).toBe(1)
    expect(s.state.player.mag).toBe(GUNS.kestrel!.mag)
    expect(s.state.player.reloading).toBe(false)
    expect(s.events.filter((e) => e.type === 'reload')).toEqual([])

    const b = sim(arena())
    const bot = addEnemy(b, 20)
    equip(bot, 'kestrel', 'p10')
    bot.mag = 1
    step(b.state, { [bot.id]: { ...emptyFrame(bot.id, bot.yaw), buttons: mask('fire') } }, b.map)
    expect(bot.mag).toBe(0)
  })
  it('an empty magazine does not fire', () => {
    const s = sim(arena())
    s.state.player.mag = 0
    s.tick(30, { buttons: ['fire'] })
    expect(shotCount(s)).toBe(0)
    expect(s.state.player.mag).toBe(0)
  })
  it('Kestrel reload takes 2.2 s (132 ticks), emits reload start and done, and refills the magazine', () => {
    const s = sim(arena())
    s.state.player.mag = 10
    s.tick(1, { buttons: ['reload'] })
    s.tick(200, {})
    const reloads = s.events.filter((e) => e.type === 'reload')
    expect(reloads.map((e) => e.done)).toEqual([false, true])
    expect(reloads[1]!.tick - reloads[0]!.tick).toBe(ticks(GUNS.kestrel!.reload))
    expect(ticks(GUNS.kestrel!.reload)).toBe(132)
    expect(s.state.player.mag).toBe(GUNS.kestrel!.mag)
    expect(s.state.player.reloading).toBe(false)
  })
  it('a full magazine does not start a reload', () => {
    const s = sim(arena())
    s.tick(5, { buttons: ['reload'] })
    expect(s.events.filter((e) => e.type === 'reload')).toEqual([])
  })
  it('switching weapon cancels the reload and keeps each gun its own magazine', () => {
    const s = sim(arena())
    s.state.player.mag = 10
    s.tick(1, { buttons: ['reload'] })
    s.tick(10, {})
    expect(s.state.player.reloading).toBe(true)
    s.tick(1, { buttons: ['weapon3'] })
    expect(s.state.player).toMatchObject({ weapon: 'p10', reloading: false, mag: GUNS.p10!.mag })
    expect(s.state.player.mags[0]).toBe(10)
    s.tick(200, {})
    expect(s.events.filter((e) => e.type === 'reload' && e.done)).toEqual([])
    expect(s.state.player.mags[0]).toBe(10)
  })
  it('a reload can be started while ADS; it ends ADS, and ADS resumes after the reload if the button is still held', () => {
    const s = sim(arena())
    s.tick(20, { buttons: ['ads'] })
    expect(s.state.player.ads).toBe(true)
    s.state.player.mag = 10
    s.tick(1, { buttons: ['ads', 'reload'] })
    expect(s.state.player.reloading).toBe(true)
    expect(s.state.player.ads).toBe(false)
    s.tick(100, { buttons: ['ads'] })
    expect(s.state.player.ads).toBe(false)
    s.tick(40, { buttons: ['ads'] })
    expect(s.state.player.reloading).toBe(false)
    expect(s.state.player.ads).toBe(true)
  })
  it.each(['kestrel', 'hornet', 'p10', 'longwatch'])('a fire press during a reload does nothing (%s)', (gun) => {
    const s = sim(arena())
    equip(s.state.player, gun, 'p10')
    s.state.player.mag = GUNS[gun]!.mag - 1
    s.tick(1, { buttons: ['reload'] })
    s.tick(1, { buttons: ['fire'] })
    s.tick(ticks(GUNS[gun]!.reload) - 3, {})
    expect(shotCount(s)).toBe(0)
    expect(s.state.player.mag).toBe(GUNS[gun]!.mag - 1)
    s.tick(5, {})
    expect(s.state.player.mag).toBe(GUNS[gun]!.mag)
  })
})

describe('Kestrel (BL-17)', () => {
  it('4 body hits at 5 m kill in 15 ticks (+-1)', () => {
    const d = duel(5)
    fireShots(d, 4)
    const hits = d.s.events.filter((e) => e.type === 'hit')
    const kill = d.s.events.find((e) => e.type === 'kill')!
    expect(hits.length).toBe(4)
    expect(hits.every((h) => h.zone === 'body')).toBe(true)
    expect(Math.abs(kill.tick - hits[0]!.tick - 15)).toBeLessThanOrEqual(1)
    expect(d.enemy.alive).toBe(false)
  })
  it('3 body hits do not kill', () => {
    const d = duel(5)
    fireShots(d, 3)
    expect(d.s.events.filter((e) => e.type === 'hit').length).toBe(3)
    expect(d.enemy.alive).toBe(true)
    expect(d.enemy.hp).toBe(10)
  })
  it('ADS time is 250 ms (15 ticks)', () => {
    expect(ticks(GUNS.kestrel!.ads)).toBe(15)
  })
})

describe('P-10 (BL-18)', () => {
  it('3 body hits at 5 m kill; 2 do not', () => {
    const two = duel(5, 'p10', 'kestrel')
    tapShots(two, 2)
    expect(two.enemy.alive).toBe(true)
    const three = duel(5, 'p10', 'kestrel')
    tapShots(three, 3)
    expect(three.enemy.alive).toBe(false)
  })
  it('holding the trigger fires one shot', () => {
    const d = duel(5, 'p10', 'kestrel')
    d.s.tick(60, { ...d.hold, buttons: ['ads', 'fire'] })
    expect(shotCount(d.s)).toBe(1)
  })
  it('shot presses 8 ticks apart fire once; 9 ticks apart fire twice', () => {
    const eight = sim(arena())
    equip(eight.state.player, 'p10', 'kestrel')
    eight.tick(1, { buttons: ['fire'] })
    eight.tick(7, {})
    eight.tick(1, { buttons: ['fire'] })
    eight.tick(20, {})
    expect(shotCount(eight)).toBe(1)
    const nine = sim(arena())
    equip(nine.state.player, 'p10', 'kestrel')
    nine.tick(1, { buttons: ['fire'] })
    nine.tick(8, {})
    nine.tick(1, { buttons: ['fire'] })
    nine.tick(20, {})
    expect(shotCount(nine)).toBe(2)
  })
  it('mag 12, reload 1.4 s, ADS 150 ms', () => {
    expect(GUNS.p10).toMatchObject({ mag: 12 })
    expect(ticks(GUNS.p10!.reload)).toBe(84)
    expect(ticks(GUNS.p10!.ads)).toBe(9)
    const s = sim(arena())
    equip(s.state.player, 'p10', 'kestrel')
    expect(s.state.player.mag).toBe(GUNS.p10!.mag)
  })
})

describe('other guns (BL-16: the rate follows the tuning)', () => {
  it.each(['hornet', 'longwatch'])('%s fires at fireInterval ticks', (gun) => {
    const s = sim(arena())
    equip(s.state.player, gun, 'p10')
    s.tick(200, { buttons: ['fire'] })
    const t = shotTicks(s)
    expect(t.length).toBeGreaterThan(1)
    for (let i = 1; i < t.length; i++) expect(t[i]! - t[i - 1]!).toBe(fireInterval(GUNS[gun]!))
  })
})

describe('recoil (BL-22)', () => {
  /** Recoil after each of the first n Kestrel shots. */
  function burst(seed: number, n: number): { yaw: number; pitch: number }[] {
    const s = sim(arena(), seed)
    const after: { yaw: number; pitch: number }[] = []
    while (after.length < n) {
      const before = shotCount(s)
      s.tick(1, { buttons: ['fire'] })
      if (shotCount(s) > before) after.push({ ...s.state.player.recoil })
    }
    return after
  }
  it('the first 10 Kestrel shots follow the pattern within the wobble limit', () => {
    const path = burst(1, 10)
    const r = RECOIL.guns.kestrel!
    let prev = { yaw: 0, pitch: 0 }
    path.forEach((p, i) => {
      const [kickYaw, kickPitch] = r.pattern[i]!
      expect(Math.abs(p.yaw - prev.yaw - rad(kickYaw))).toBeLessThanOrEqual(rad(r.wobbleDeg) + 1e-12)
      expect(Math.abs(p.pitch - prev.pitch - rad(kickPitch))).toBeLessThanOrEqual(rad(r.wobbleDeg) + 1e-12)
      prev = p
    })
    expect(path[9]!.pitch).toBeGreaterThan(path[0]!.pitch) // it climbs
  })
  it('the same seed and inputs give the same recoil path; another seed gives another wobble', () => {
    expect(burst(7, 10)).toEqual(burst(7, 10))
    expect(burst(7, 10)).not.toEqual(burst(8, 10))
  })
  it('Kestrel first-shot recoil pitch is at most 0.3 degrees and the 10-shot pattern (yaw and pitch) is 0.7 x the old pattern', () => {
    const old = [[0, 0.4], [0.05, 0.4], [-0.05, 0.38], [0.1, 0.36], [0.15, 0.34], [0.1, 0.32], [-0.1, 0.3], [-0.2, 0.3], [-0.15, 0.28], [0.1, 0.28]]
    const now = RECOIL.guns.kestrel!.pattern
    expect(now[0]![1]).toBeLessThanOrEqual(0.3)
    expect(now).toHaveLength(10)
    now.forEach(([yaw, pitch], i) => {
      expect(yaw).toBeCloseTo(old[i]![0]! * 0.7, 9)
      expect(pitch).toBeCloseTo(old[i]![1]! * 0.7, 9)
    })
  })
  it('recoil offset recovers toward 0 at the tuning rate when not firing; player.recoil shows it', () => {
    const s = sim(arena())
    s.tick(45, { buttons: ['fire'] })
    s.tick(10, {}) // past the fire interval: recovery has begun
    const a = s.state.player.recoil.pitch
    s.tick(1, {})
    const b = s.state.player.recoil.pitch
    expect(a).toBeGreaterThan(rad(0.5))
    expect(a - b).toBeCloseTo(rad(RECOIL.recoverDegPerSec) * DT, 12)
    s.tick(400, {})
    expect(s.state.player.recoil).toEqual({ yaw: 0, pitch: 0 })
  })
  it('recoil does not recover while firing, and the aim angles include it while the input angles do not', () => {
    const s = sim(arena())
    s.tick(20, { buttons: ['fire'], pitch: 0.1 })
    const p = s.state.player
    expect(p.pitch).toBe(0.1)
    expect(p.aimPitch).toBeCloseTo(0.1 + p.recoil.pitch, 12)
    expect(p.recoil.pitch).toBeGreaterThan(rad(1))
  })
  it('the pattern restarts after a pause', () => {
    const s = sim(arena())
    s.tick(25, { buttons: ['fire'] })
    expect(s.state.player.burst).toBe(5)
    s.tick(30, {})
    expect(s.state.player.burst).toBe(0)
  })
})

describe('spread (BL-23)', () => {
  it('ADS spread is under 10% of hip spread', () => {
    const s = sim(arena())
    const hip = spread(s.state, 1)
    s.state.player.adsT = 1
    expect(hip).toBeCloseTo(rad(SPREAD.hipDeg.kestrel!), 12)
    expect(spread(s.state, 1)).toBeLessThan(hip * 0.1)
  })
  it('the hip spread half-angle of each gun equals the BL-80 table (fails on the old 2.5 for the Kestrel)', () => {
    const table: Record<string, number> = { kestrel: 1.5, hornet: 1.8, breaker12: 2.4, longwatch: 3.0, p10: 1.1 }
    for (const [gun, deg] of Object.entries(table)) {
      const s = sim(arena())
      equip(s.state.player, gun, 'p10')
      expect(spread(s.state, 1), gun).toBeCloseTo(rad(deg), 12)
    }
  })
  it('ADS spread is 3% of hip spread', () => {
    for (const gun of ['kestrel', 'hornet', 'breaker12', 'longwatch', 'p10']) {
      const s = sim(arena())
      equip(s.state.player, gun, 'p10')
      const hip = spread(s.state, 1)
      s.state.player.adsT = 1
      expect(spread(s.state, 1) / hip, gun).toBeCloseTo(0.03, 12)
    }
  })
  it('on ADS release the zoom and the spread blend back over the ADS time: between hip and ADS after 5 ticks, at the hip after 15 (BL-76, BL-23)', () => {
    const s = sim(arena())
    const hip = spread(s.state, 1)
    s.state.player.adsT = 1
    s.tick(5, {})
    const mid = s.state.player.adsT
    expect(mid).toBeGreaterThan(0.5)
    expect(mid).toBeLessThan(1)
    expect(adsZoom(s.state, 1)).toBeGreaterThan(1)
    expect(adsZoom(s.state, 1)).toBeLessThan(ADS_ZOOM.kestrel!)
    expect(spread(s.state, 1)).toBeGreaterThan(hip * 0.03)
    expect(spread(s.state, 1)).toBeLessThan(hip)
    s.tick(ticks(GUNS.kestrel!.ads) - 5, {})
    expect(s.state.player.adsT).toBeCloseTo(0, 9)
    expect(adsZoom(s.state, 1)).toBeCloseTo(1, 9)
    expect(spread(s.state, 1)).toBeCloseTo(hip, 12)
  })
  it('Breaker-12 aim-line offset is within 2.4 degrees hip and 0.072 degrees ADS when the pellet cone is zero', () => {
    const worst = (adsT: number): number => {
      const a = sim(arena()).state.player
      equip(a, 'breaker12', 'p10')
      a.adsT = adsT
      a.aimYaw = 0.3
      a.aimPitch = -0.1
      const line = lineDir(a.aimYaw, a.aimPitch)
      const next = lcg(11)
      let max = 0
      for (let i = 0; i < 2000; i++) {
        const { yaw, pitch } = aimLineAngles(a, [next(), next()])
        for (const d of pelletDirections(yaw, pitch, 0, Array.from({ length: 16 }, next))) max = Math.max(max, angleBetween(d, line))
      }
      return (max * 180) / Math.PI
    }
    expect(worst(0)).toBeLessThanOrEqual(2.4 + 1e-9)
    expect(worst(0)).toBeGreaterThan(2.0) // it does use the spread
    expect(worst(1)).toBeLessThanOrEqual(0.072 + 1e-9)
  })
  it('Breaker-12 pellets lie within 2.4 + 3 degrees of the crosshair hip and 0.072 + 3 degrees ADS', () => {
    const worst = (adsT: number): number => {
      const a = sim(arena()).state.player
      equip(a, 'breaker12', 'p10')
      a.adsT = adsT
      a.aimYaw = -0.5
      a.aimPitch = 0.2
      const line = lineDir(a.aimYaw, a.aimPitch)
      const next = lcg(5)
      let max = 0
      for (let i = 0; i < 2000; i++) {
        const { yaw, pitch } = aimLineAngles(a, [next(), next()])
        for (const d of pelletDirections(yaw, pitch, rad(GUNS.breaker12!.coneDeg! / 2), Array.from({ length: 16 }, next))) max = Math.max(max, angleBetween(d, line))
      }
      return (max * 180) / Math.PI
    }
    expect(worst(0)).toBeLessThanOrEqual(5.4 + 1e-9)
    expect(worst(0)).toBeGreaterThan(4.5)
    expect(worst(1)).toBeLessThanOrEqual(3.072 + 1e-9)
  })
  it('airborne spread is 3.0 x grounded spread', () => {
    const s = sim(arena())
    const grounded = spread(s.state, 1)
    s.state.player.grounded = false
    expect(spread(s.state, 1) / grounded).toBeCloseTo(3, 12)
  })
  it('a shot in the air really lands wider: the same gun RNG draws give a 3x larger offset on a wall', () => {
    const offset = (airborne: boolean): number => {
      const s = sim(arena([{ min: [20, 0, 29], max: [80, 20, 30] }]), 5)
      if (airborne) {
        s.state.player.grounded = false
        s.state.player.pos[1] = 10
      }
      s.tick(1, { buttons: ['fire'] })
      const from = s.events.find((e) => e.type === 'shot')!.pos!
      const at = s.events.find((e) => e.type === 'hit')!.pos!
      return Math.hypot(at[0] - from[0], at[1] - from[1])
    }
    expect(offset(true) / offset(false)).toBeGreaterThan(2.9)
    expect(offset(true) / offset(false)).toBeLessThan(3.2)
  })
  it('spread is 0 for an unknown actor id', () => {
    expect(spread(sim(arena()).state, 99)).toBe(0)
  })
})

describe('weapon switch (BL-24)', () => {
  it('keys 1, 2 and 3 select slot 1, slot 2 and slot 3; the key of the gun in hand does nothing (BL-90)', () => {
    const s = sim(arena())
    const p = s.state.player
    expect([p.slot, p.weapon]).toEqual([0, 'kestrel'])
    s.tick(1, { buttons: ['weapon2'] })
    expect([p.slot, p.weapon]).toEqual([1, 'hornet'])
    s.tick(1, {})
    s.tick(1, { buttons: ['weapon3'] })
    expect([p.slot, p.weapon]).toEqual([2, 'p10'])
    s.tick(1, {})
    s.tick(1, { buttons: ['weapon1'] })
    expect([p.slot, p.weapon]).toEqual([0, 'kestrel'])
    s.tick(1, {})
    const lock = p.switchLock
    s.tick(1, { buttons: ['weapon1'] })
    expect(p.switchLock).toBe(Math.max(0, lock - 1))
    expect(p.weapon).toBe('kestrel')
  })
  it('each gun keeps its own magazine while stowed; slots 2 and 3 are full at match start (BL-90)', () => {
    const s = sim(arena())
    const p = s.state.player
    expect([p.mag, p.mags[1], p.mags[2]]).toEqual([GUNS.kestrel!.mag, GUNS.hornet!.mag, GUNS.p10!.mag])
    p.mag = GUNS.kestrel!.mag - 5 // five rounds fired, set directly so the test does not depend on the fire rate
    s.tick(1, {})
    s.tick(1, { buttons: ['weapon2'] })
    expect(p.mag).toBe(GUNS.hornet!.mag)
    s.tick(40, {})
    s.tick(1, { buttons: ['weapon1'] })
    expect(p.weapon).toBe('kestrel')
    expect(p.mag).toBe(GUNS.kestrel!.mag - 5)
    expect(p.mags[1]).toBe(GUNS.hornet!.mag)
  })
  it('the switch time, fire lock, reload cancel and ADS end hold for every pair of slots (BL-90)', () => {
    const keys = ['weapon1', 'weapon2', 'weapon3'] as const
    for (let from = 0; from < 3; from++)
      for (let to = 0; to < 3; to++) {
        if (from === to) continue
        const s = sim(arena())
        const p = s.state.player
        s.tick(1, { buttons: [keys[from]!] })
        s.tick(30, {})
        expect(p.slot).toBe(from)
        p.mag = 1
        s.tick(1, { buttons: ['reload'] })
        s.tick(3, {})
        expect(p.reloading).toBe(true)
        s.tick(1, { buttons: [keys[to]!, 'ads'] })
        const press = s.state.tick
        expect([p.slot, p.reloading, p.switchLock, p.ads], `${from}->${to}`).toEqual([to, false, 24, false])
        s.tick(40, { buttons: ['fire'] })
        expect(shotTicks(s)[0]! - press, `${from}->${to}`).toBe(24)
      }
  })
  it('a switch starts the new gun from the hip: no leftover ADS blend zooms the Longwatch (BL-24, BL-76)', () => {
    const s = sim(arena())
    const p = s.state.player
    equip(p, 'kestrel', 'p10', 'longwatch')
    p.adsT = 1
    s.tick(1, { buttons: ['weapon2', 'ads'] })
    expect([p.weapon, p.adsT, zoomOf(p)]).toEqual(['longwatch', 0, 1])
    s.tick(5, { buttons: ['ads'] }) // ADS is blocked for the switch time
    expect(zoomOf(p)).toBe(1)
  })
  it('the key of an empty slot does nothing (BL-90)', () => {
    const s = sim(arena())
    equip(s.state.player, 'kestrel', 'p10')
    s.tick(1, { buttons: ['weapon2'] })
    expect([s.state.player.slot, s.state.player.weapon, s.state.player.switchLock]).toEqual([0, 'kestrel', 0])
  })
  it('every slot keeps its magazine across a trip to each other slot and back, slot 3 included (BL-90)', () => {
    const keys = ['weapon1', 'weapon2', 'weapon3'] as const
    for (let from = 0; from < 3; from++)
      for (let to = 0; to < 3; to++) {
        if (from === to) continue
        const s = sim(arena())
        const p = s.state.player
        s.tick(1, { buttons: [keys[from]!] })
        s.tick(30, {})
        p.mag = 7 // distinct from every full magazine
        s.tick(1, { buttons: [keys[to]!] })
        s.tick(30, {})
        expect(p.mags[from], `${from}->${to} stowed`).toBe(7)
        expect(p.mag, `${from}->${to} new`).toBe(GUNS[p.weapon!]!.mag)
        s.tick(1, { buttons: [keys[from]!] })
        expect([p.slot, p.mag], `${from}->${to}->${from}`).toEqual([from, 7])
      }
  })
  it('instant refill fires for the gun in hand in every slot when its magazine runs empty (BL-90)', () => {
    for (const slot of [0, 1, 2] as const) {
      const s = sim(arena())
      const p = s.state.player
      s.tick(1, { buttons: [(['weapon1', 'weapon2', 'weapon3'] as const)[slot]] })
      s.tick(30, {})
      p.mag = 1
      s.tick(1, { buttons: ['fire'] })
      expect(p.slot).toBe(slot)
      expect(p.mag, `slot ${slot + 1}`).toBe(GUNS[p.weapon!]!.mag)
      expect(p.reloading).toBe(false)
    }
  })
  it('player.weapon changes at the key press and fire is locked for 24 ticks', () => {
    const s = sim(arena())
    s.tick(1, { buttons: ['weapon3'] })
    const press = s.state.tick
    expect(s.state.player.weapon).toBe('p10')
    s.tick(40, { buttons: ['fire'] })
    expect(ticks(SWITCH_TIME)).toBe(24)
    expect(shotTicks(s)[0]! - press).toBe(24)
  })
  it('pressing the key of the gun in hand does nothing', () => {
    const s = sim(arena())
    s.tick(1, { buttons: ['weapon1'] })
    expect(s.state.player.switchLock).toBe(0)
  })
})

describe('aim down sights (BL-76)', () => {
  it('ADS zoom of every gun equals the BL-78 table (fails on the old 1.25 and 3 values)', () => {
    const table: Record<string, number> = { kestrel: 2, hornet: 1.8, breaker12: 1.5, longwatch: 6, p10: 1.5 }
    for (const [gun, zoom] of Object.entries(table)) {
      const s = sim(arena())
      equip(s.state.player, gun, 'p10')
      s.state.player.adsT = 1
      expect(adsZoom(s.state, 1), gun).toBe(zoom)
      expect(ADS_ZOOM[gun], gun).toBe(zoom)
      s.state.player.adsT = 0
      expect(adsZoom(s.state, 1), gun).toBe(1)
    }
  })
  it('a dead actor has no zoom: the camera does not stay scoped while the player waits to respawn', () => {
    const s = sim(arena())
    equip(s.state.player, 'longwatch', 'p10')
    s.state.player.adsT = 1
    expect(adsZoom(s.state, 1)).toBe(6)
    s.state.player.alive = false
    expect(adsZoom(s.state, 1)).toBe(1)
  })
  it("ADS reaches full zoom after the gun's ADS time (+-1 tick)", () => {
    for (const gun of ['kestrel', 'p10', 'longwatch']) {
      const s = sim(arena())
      equip(s.state.player, gun, 'p10')
      const n = ticks(GUNS[gun]!.ads)
      s.tick(n - 2, { buttons: ['ads'] })
      expect(adsZoom(s.state, 1), gun).toBeLessThan(ADS_ZOOM[gun]!)
      s.tick(2, { buttons: ['ads'] })
      expect(adsZoom(s.state, 1), gun).toBeCloseTo(ADS_ZOOM[gun]!, 9)
      s.tick(n, {}) // and back on release
      expect(adsZoom(s.state, 1), gun).toBeCloseTo(1, 9)
    }
  })
  it('sprint cannot coexist with ADS; reload start ends ADS; a fire or ADS press edge ends sprint', () => {
    const s = sim(arena())
    s.state.player.sprinting = true
    s.tick(1, { buttons: ['ads'], moveZ: 1 }) // the ADS press edge ends sprint, so ADS is active at once
    expect(s.state.player.sprinting).toBe(false)
    expect(s.state.player.ads).toBe(true)
    const forced = sim(arena())
    forced.state.player.sprinting = true
    forced.state.player.input = { ...forced.state.player.input, buttons: 2 } // ADS already held: no press edge
    forced.tick(1, { buttons: ['ads'], moveZ: 1 })
    expect(forced.state.player.sprinting).toBe(true)
    expect(forced.state.player.ads).toBe(false) // ADS active = held && !sprinting
    const fire = sim(arena())
    fire.state.player.sprinting = true
    fire.tick(1, { buttons: ['fire'], moveZ: 1 })
    expect(fire.state.player.sprinting).toBe(false)
    const reload = sim(arena())
    reload.state.player.sprinting = true
    reload.state.player.mag = 5
    reload.tick(1, { buttons: ['reload'], moveZ: 1 })
    expect(reload.state.player.sprinting).toBe(false)
  })
  it('player.ads is true on the press when the conditions hold; spread and move speed interpolate over the ADS time', () => {
    const s = sim(arena())
    const hip = spread(s.state, 1)
    s.tick(1, { buttons: ['ads'] })
    expect(s.state.player.ads).toBe(true)
    const spreads = [spread(s.state, 1)]
    for (let i = 0; i < 14; i++) {
      s.tick(1, { buttons: ['ads'] })
      spreads.push(spread(s.state, 1))
    }
    expect(spreads[0]).toBeLessThan(hip)
    for (let i = 1; i < spreads.length; i++) expect(spreads[i]!).toBeLessThan(spreads[i - 1]!)
    expect(spreads.at(-1)).toBeCloseTo(hip * SPREAD.adsFactor, 12)
    const walk = sim(arena())
    const speeds = walk.tick(30, { buttons: ['ads'], moveZ: 1 })
    expect(speeds[7]!).toBeGreaterThan(MOVE.adsWalk) // still on the way down at tick 8
    expect(speeds.at(-1)).toBeCloseTo(MOVE.adsWalk, 6)
  })
})

describe('glass (BL-86)', () => {
  const window = { min: [48, 1, 40] as [number, number, number], max: [52, 2.4, 41] as [number, number, number], material: 'glass' }
  /** One Kestrel shot at an enemy 30 m away, the map having the glass box in between or not. */
  function oneShot(boxes: (typeof window)[]) {
    const s = sim(arena(boxes))
    equip(s.state.player, 'kestrel', 'p10')
    const enemy = addEnemy(s, 30)
    s.state.player.adsT = 1
    const hold = { buttons: ['ads' as const, 'fire' as const], pitch: pitchAt(30, 1.2) }
    while (!s.events.some((e) => e.type === 'shot')) s.tick(1, hold)
    return { s, enemy }
  }
  it('a bullet fired through a window damages the enemy behind it, with falloff from the full distance and no hit event or hole on the glass', () => {
    const through = oneShot([window])
    const open = oneShot([])
    const hits = through.s.events.filter((e) => e.type === 'hit')
    expect(hits).toHaveLength(1) // only the enemy: no hit event (so no bullet hole) on the glass
    expect(hits[0]!.targetId).toBe(through.enemy.id)
    expect(hits[0]!.damage).toBeGreaterThan(0)
    expect(hits[0]!.damage).toBe(open.s.events.find((e) => e.type === 'hit')!.damage) // same falloff as with no glass: the full 30 m counts
    expect(through.enemy.hp).toBe(open.enemy.hp)
  })
  it('a solid wall of the same size still stops the bullet and makes a hole', () => {
    const wall = oneShot([{ ...window, material: 'concrete' }])
    const hits = wall.s.events.filter((e) => e.type === 'hit')
    expect(hits).toHaveLength(1)
    expect(hits[0]!.targetId).toBeUndefined()
    expect(wall.enemy.hp).toBe(100)
  })
  it.todo('a grenade bounces off a glass box (BL-86, M4 grenade)')
  it('ray modes: the solid ray stops at a glass box, the sight ray passes it', () => {
    // Grenades are not in the sim yet (M5): a grenade travels the solid ray, which stops at the glass; a bullet's sight ray does not.
    const boxes = [window]
    expect(raycastBoxes([50, 1.5, 50], [0, 0, -1], boxes, Infinity, 'solid')).toEqual({ index: 0, t: 9 })
    expect(raycastBoxes([50, 1.5, 50], [0, 0, -1], boxes, Infinity, 'sight')).toBeNull()
  })
})

describe('Hailstone: one-hit machine gun (BL-89)', () => {
  /** One shot at `distance` m, ADS fully raised, aimed `aimY` m above the target's feet. */
  const oneShot = (distance: number, aimY: number) => {
    const d = duel(distance, 'hailstone')
    d.hold.pitch = pitchAt(distance, aimY)
    d.s.tick(1, { ...d.hold, buttons: ['ads', 'fire'] })
    const hit = d.s.events.find((e) => e.type === 'hit')
    const kill = d.s.events.find((e) => e.type === 'kill')
    return { d, hit, kill }
  }

  it('Hailstone: one body hit at 5 m kills a 100 HP target in the same tick; so do one head hit and one limb hit (102); one hit at the far range (80 m) kills', () => {
    for (const [aimY, zone, damage] of [[1.2, 'body', 120], [1.7, 'head', 180], [0.5, 'limb', 102]] as const) {
      for (const distance of [5, 80]) {
        const { d, hit, kill } = oneShot(distance, aimY)
        const label = `${zone} at ${distance} m`
        expect(hit, label).toMatchObject({ zone, damage })
        expect(kill, label).toBeDefined()
        expect(kill!.tick, label).toBe(hit!.tick)
        expect(d.enemy.alive, label).toBe(false)
      }
    }
    expect(falloffDamage('hailstone', 0)).toBe(120)
    expect(falloffDamage('hailstone', 60)).toBe(120)
    expect(falloffDamage('hailstone', 200)).toBe(120)
  })
  it('holding fire with the Hailstone fires every 4 ticks (900 RPM), mag 100, ADS 0.25 s; the human player\'s emptied magazine refills at once with no reload time', () => {
    const s = sim(arena())
    equip(s.state.player, 'hailstone', 'p10')
    expect(s.state.player.mag).toBe(100)
    s.tick(100, { buttons: ['fire'] })
    const t = shotTicks(s)
    expect(t.length).toBeGreaterThan(20)
    for (let i = 1; i < t.length; i++) expect(t[i]! - t[i - 1]!).toBe(4)
    expect(ticks(GUNS.hailstone!.ads)).toBe(15)

    // The 100th round: the magazine is full again in the same tick, and the next shot follows 4 ticks later.
    const x = sim(arena())
    equip(x.state.player, 'hailstone', 'p10')
    x.state.player.mag = 1
    x.tick(1, { buttons: ['fire'] })
    expect(x.state.player.mag).toBe(100)
    expect(x.state.player.reloading).toBe(false)
    x.tick(8, { buttons: ['fire'] })
    expect(shotCount(x)).toBe(3)

    // Extended mag 150; the R key on a part-full magazine still takes the 3.0 s reload.
    const e = sim(arena())
    equip(e.state.player, 'hailstone', 'p10')
    e.state.player.attachment = 'extmag'
    expect(magSize(e.state.player)).toBe(150)
    e.state.player.mag = 1
    e.tick(1, { buttons: ['reload'] })
    e.tick(ticks(GUNS.hailstone!.reload) + 2, {})
    expect(e.state.player.mag).toBe(150)
  })
})

describe('new guns: Harrier, Gannet, Wren (BL-81)', () => {
  /** Kill-time setup of BL-81: ADS fully raised before the first shot, aim line at `aimY` m above the target's feet, 5 m away. */
  const killRun = (gun: string, aimY: number, n: number) => {
    const d = duel(5, gun)
    d.hold.pitch = pitchAt(5, aimY)
    fireShots(d, n)
    const hits = d.s.events.filter((e) => e.type === 'hit')
    const kill = d.s.events.find((e) => e.type === 'kill')
    return { d, hits, kill }
  }

  it('Harrier: 3 body hits at 5 m kill (48 x 3 = 144 in 24 ticks, +-1), 2 do not (96); 2 head hits kill (72 x 2 = 144); body shots aim at y 1.2 m, head shots at y 1.7 m, ADS fully raised on the first shot; 12 ticks between shots; mag 15, reload 2.4 s, ADS 0.30 s', () => {
    const three = killRun('harrier', 1.2, 3)
    expect(three.hits.map((h) => [h.zone, h.damage])).toEqual([['body', 48], ['body', 48], ['body', 48]])
    expect(Math.abs(three.kill!.tick - three.hits[0]!.tick - 24)).toBeLessThanOrEqual(1)
    expect(three.d.enemy.alive).toBe(false)
    const two = killRun('harrier', 1.2, 2)
    expect(two.d.enemy.alive).toBe(true)
    expect(two.d.enemy.hp).toBe(4) // 100 - 96
    const head = killRun('harrier', 1.7, 2)
    expect(head.hits.map((h) => [h.zone, h.damage])).toEqual([['head', 72], ['head', 72]])
    expect(head.d.enemy.alive).toBe(false)
    const ticksBetween = head.hits[1]!.tick - head.hits[0]!.tick
    expect(ticksBetween).toBe(12)
    expect(fireInterval(GUNS.harrier!)).toBe(12)
    expect(GUNS.harrier).toMatchObject({ mag: 15, reload: 2.4, ads: 0.3 })
    expect(ticks(GUNS.harrier!.reload)).toBe(144)
    expect(ticks(GUNS.harrier!.ads)).toBe(18)
  })
  it('Gannet: 4 body hits at 5 m (aim y 1.2 m, ADS fully raised on the first shot) kill (28 x 4 = 112) in 21 ticks (+-1), 3 do not (84); mag 60, reload 4.2 s, ADS 0.35 s', () => {
    const four = killRun('gannet', 1.2, 4)
    expect(four.hits.map((h) => h.damage)).toEqual([28, 28, 28, 28])
    expect(Math.abs(four.kill!.tick - four.hits[0]!.tick - 21)).toBeLessThanOrEqual(1)
    const three = killRun('gannet', 1.2, 3)
    expect(three.d.enemy.alive).toBe(true)
    expect(three.d.enemy.hp).toBe(16) // 100 - 84
    expect(GUNS.gannet).toMatchObject({ mag: 60, reload: 4.2, ads: 0.35 })
    expect(ticks(GUNS.gannet!.reload)).toBe(252)
  })
  it('Wren: 4 body hits at 5 m (aim y 1.2 m, ADS fully raised on the first shot) kill (26 x 4 = 104) in 18 ticks (+-1), 3 do not (78); mag 20, reload 1.6 s, ADS 0.12 s', () => {
    const four = killRun('wren', 1.2, 4)
    expect(four.hits.map((h) => h.damage)).toEqual([26, 26, 26, 26])
    expect(Math.abs(four.kill!.tick - four.hits[0]!.tick - 18)).toBeLessThanOrEqual(1)
    const three = killRun('wren', 1.2, 3)
    expect(three.d.enemy.alive).toBe(true)
    expect(three.d.enemy.hp).toBe(22) // 100 - 78
    expect(GUNS.wren).toMatchObject({ mag: 20, reload: 1.6, ads: 0.12 })
    expect(ticks(GUNS.wren!.reload)).toBe(96)
    expect(ticks(GUNS.wren!.ads)).toBe(7)
  })
  it('damage falloff of Harrier, Gannet and Wren is 48/40, 28/21 and 26/16 at the near and far ranges and flat beyond', () => {
    for (const [gun, near, far, rNear, rFar] of [['harrier', 48, 40, 30, 60], ['gannet', 28, 21, 20, 40], ['wren', 26, 16, 15, 30]] as const) {
      expect(falloffDamage(gun, 0), gun).toBe(near)
      expect(falloffDamage(gun, rNear), gun).toBe(near)
      expect(falloffDamage(gun, (rNear + rFar) / 2), gun).toBeCloseTo((near + far) / 2, 9)
      expect(falloffDamage(gun, rFar), gun).toBe(far)
      expect(falloffDamage(gun, rFar + 50), gun).toBe(far)
    }
  })
  it('holding fire with the Harrier fires every 12 ticks; Extended mag gives Harrier 22, Gannet 90, Wren 30', () => {
    const s = sim(arena())
    equip(s.state.player, 'harrier', 'p10')
    s.tick(100, { buttons: ['fire'] })
    const t = shotTicks(s)
    expect(t.length).toBeGreaterThan(5)
    for (let i = 1; i < t.length; i++) expect(t[i]! - t[i - 1]!).toBe(12)
    for (const [gun, mag] of [['harrier', 22], ['gannet', 90], ['wren', 30]] as const) {
      const x = sim(arena())
      equip(x.state.player, gun, 'p10')
      x.state.player.attachment = 'extmag'
      expect(magSize(x.state.player), gun).toBe(mag)
      x.state.player.mag = 1
      x.tick(1, { buttons: ['reload'] }) // a part-full magazine: the R key reloads (instant refill only applies to firing the last round)
      x.tick(ticks(GUNS[gun]!.reload) + 2, {})
      expect(x.state.player.mag, gun).toBe(mag)
    }
  })
  it('Extended mag belongs to the primary: the P-10 in hand keeps 12, and equip fills the primary to the extended size', () => {
    const s = sim(arena())
    const p = s.state.player
    p.attachment = 'extmag'
    equip(p, 'kestrel', 'p10')
    expect(p.mag).toBe(45)
    expect(p.mags[2]).toBe(GUNS.p10!.mag)
    p.weapon = 'p10'
    expect(magSize(p)).toBe(GUNS.p10!.mag)
    p.weapon = 'kestrel'
    expect(magSize(p)).toBe(45)
  })
  it('Extended mag applies to slot 1 only: a slot-2 gun keeps its base size, also across a real switch and after instant refill (BL-90)', () => {
    const s = sim(arena())
    const p = s.state.player
    p.attachment = 'extmag'
    equip(p, 'kestrel', 'p10', 'hornet')
    expect([p.mag, p.mags[1], p.mags[2]]).toEqual([45, GUNS.hornet!.mag, GUNS.p10!.mag])
    s.tick(1, { buttons: ['weapon2'] })
    s.tick(30, {})
    expect([p.weapon, magSize(p)]).toEqual(['hornet', GUNS.hornet!.mag])
    p.mag = 1
    s.tick(1, { buttons: ['fire'] }) // instant refill gives the base size
    expect(p.mag).toBe(GUNS.hornet!.mag)
    s.tick(1, { buttons: ['weapon1'] })
    s.tick(30, {})
    expect([p.weapon, p.mag, magSize(p)]).toEqual(['kestrel', 45, 45])
    p.mag = 1
    s.tick(1, { buttons: ['reload'] })
    s.tick(ticks(GUNS.kestrel!.reload) + 2, {})
    expect(p.mag).toBe(45)
  })
  it('a reload started with the R key on a part-full magazine takes the table time for each new gun', () => {
    for (const gun of ['harrier', 'gannet', 'wren']) {
      const s = sim(arena())
      equip(s.state.player, gun, 'p10')
      s.state.player.mag = 1
      s.tick(1, { buttons: ['reload'] })
      s.tick(400, {})
      const r = s.events.filter((e) => e.type === 'reload')
      expect(r.map((e) => e.done), gun).toEqual([false, true])
      expect(r[1]!.tick - r[0]!.tick, gun).toBe(ticks(GUNS[gun]!.reload))
    }
  })
})

describe('Petrel missile launcher (BL-83)', () => {
  type V = [number, number, number]
  const EYE: V = [50, 1.65, 50]
  const near = (a: V, b: V, tol = 1e-6): void => a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThan(tol))
  /** A player with the Petrel, fully aimed (spread about 0.03°), in the given map. */
  const launcher = (map = arena()) => {
    const s = sim(map)
    equip(s.state.player, 'petrel', 'p10')
    s.state.player.adsT = 1
    return s
  }
  /** Taps fire for one tick (the launch tick L); returns L. */
  const launch = (s: ReturnType<typeof launcher>, pitch = 0, yaw?: number): number => {
    s.tick(1, { buttons: ['ads', 'fire'], pitch, yaw })
    return s.state.tick
  }
  const explosions = (s: ReturnType<typeof launcher>) => s.events.filter((e) => e.type === 'explosion')
  const hold = (pitch = 0) => ({ buttons: ['ads' as const], pitch })
  const dirOf = (s: ReturnType<typeof launcher>): V => {
    const v = s.state.projectiles[0]!.vel
    return [v[0] / 30, v[1] / 30, v[2] / 30]
  }

  it('a Petrel shot adds one projectile of kind missile with a numeric id, ownerId and fuseTicks 300 to state in the launch tick, at the muzzle point', () => {
    const s = launcher()
    launch(s)
    expect(s.state.projectiles).toHaveLength(1)
    const m = s.state.projectiles[0]!
    expect(m).toMatchObject({ kind: 'missile', ownerId: s.state.player.id, fuseTicks: 300 })
    expect(typeof m.id).toBe('number')
    const d = dirOf(s)
    near(m.pos, [EYE[0] + d[0] * 0.5, EYE[1] + d[1] * 0.5, EYE[2] + d[2] * 0.5])
    expect(Math.hypot(...m.vel)).toBeCloseTo(30, 9)
    expect(s.events.filter((e) => e.type === 'shot' && e.weapon === 'petrel')).toHaveLength(1)
  })
  it('the missile first moves in the tick after the launch: 0.5 m per tick along the aim line, fuseTicks 299 after tick L + 1', () => {
    const s = launcher()
    launch(s)
    const start = [...s.state.projectiles[0]!.pos] as V
    s.tick(1, hold())
    const m = s.state.projectiles[0]!
    expect(s.state.tick).toBe(2)
    near(m.pos, [start[0] + m.vel[0] / 60, start[1] + m.vel[1] / 60, start[2] + m.vel[2] / 60])
    expect(Math.hypot(m.pos[0] - start[0], m.pos[1] - start[1], m.pos[2] - start[2])).toBeCloseTo(0.5, 9)
    expect(m.fuseTicks).toBe(299)
    s.tick(1, hold())
    expect(s.state.projectiles[0]!.fuseTicks).toBe(298)
  })
  it('a missile explodes on a wall, on the ground and on glass at the first contact, and not before', () => {
    const wallAt = (material: string) => {
      const s = launcher(arena([{ min: [45, 0, 40], max: [55, 5, 41], material }]))
      const L = launch(s)
      s.tick(16, hold()) // after tick L + 16 the head is 8 m out: z 41.5 or more, no contact yet
      expect(s.state.projectiles).toHaveLength(1)
      expect(explosions(s)).toHaveLength(0)
      s.tick(3, hold())
      const e = explosions(s)
      expect(e).toHaveLength(1)
      expect(e[0]!.tick).toBeGreaterThanOrEqual(L + 17)
      expect(e[0]!.tick).toBeLessThanOrEqual(L + 18)
      expect(Math.abs(e[0]!.pos![2] - 41.1)).toBeLessThan(0.02) // the wall face z 41 plus the 0.1 m back-off
      expect(s.state.projectiles).toHaveLength(0)
    }
    wallAt('concrete')
    wallAt('glass')
    const g = launcher()
    const L = launch(g, -0.5) // 0.5 rad down: the head reaches y 0 after 3.44 m from the eye, 6 moves
    g.tick(5, hold(-0.5))
    expect(explosions(g)).toHaveLength(0)
    g.tick(1, hold(-0.5))
    const e = explosions(g)
    expect(e).toHaveLength(1)
    expect(e[0]!.tick).toBe(L + 6)
    expect(e[0]!.pos![1]).toBeGreaterThanOrEqual(0)
    expect(e[0]!.pos![1]).toBeLessThan(0.2)
  })
  it("a missile explodes on a living enemy actor's box, and passes through a teammate and through a dead enemy's box", () => {
    const s = launcher()
    const mate = addEnemy(s, 6, 3, 'A')
    const corpse = addEnemy(s, 10, 4, 'B')
    bury(corpse)
    const foe = addEnemy(s, 20, 5, 'B')
    launch(s)
    s.tick(60, hold())
    const e = explosions(s)
    expect(e).toHaveLength(1)
    expect(Math.abs(e[0]!.pos![2] - 30.4)).toBeLessThan(0.02) // the foe's near face z 30.3 plus the back-off
    expect(foe.hp).toBeLessThan(100)
    expect(mate.hp).toBe(100)
    expect(corpse.hp).toBe(100)
  })
  it('a missile at 30 m/s does not pass through a 0.3 m glass or wall box', () => {
    for (const material of ['glass', 'concrete']) {
      const s = launcher(arena([{ min: [40, 0, 39.7], max: [60, 5, 40], material }]))
      launch(s)
      s.tick(60, hold())
      const e = explosions(s)
      expect(e, material).toHaveLength(1)
      expect(Math.abs(e[0]!.pos![2] - 40.1), material).toBeLessThan(0.02)
    }
  })
  it('a Petrel fired with a wall 0.3 m in front of the eye explodes at that wall in tick L + 1 (the first segment is tested from the eye); one fired from inside a box explodes in tick L + 1 at the eye', () => {
    const s = launcher(arena([{ min: [40, 0, 49.6], max: [60, 5, 49.7] }])) // face 0.3 m in front of the eye (z 50), closer than the 0.5 m muzzle
    const L = launch(s)
    s.tick(1, hold())
    const e = explosions(s)
    expect(e).toHaveLength(1)
    expect(e[0]!.tick).toBe(L + 1)
    expect(Math.abs(e[0]!.pos![2] - 49.8)).toBeLessThan(0.02)
    const t = launcher()
    const L2 = launch(t)
    t.map.boxes.push({ min: [49.9, 1.5, 49.9], max: [50.1, 1.8, 50.1], material: 'concrete' }) // a box round the eye
    t.tick(1, hold())
    const e2 = explosions(t)
    expect(e2).toHaveLength(1)
    expect(e2[0]!.tick).toBe(L2 + 1)
    near(e2[0]!.pos! as V, EYE, 1e-3)
  })
  it('a Petrel that explodes beside its owner through the sim hurts the owner for 50% of the full-damage figure at that distance (BL-84)', () => {
    const s = launcher(arena([{ min: [40, 0, 49.6], max: [60, 5, 49.7] }])) // the wall 0.3 m in front of the eye: the blast is a metre from the owner
    launch(s)
    s.tick(1, hold())
    const centre = explosions(s)[0]!.pos!
    const b = actorBox(s.state.player)
    const d = Math.hypot(centre[0] - (b.min[0] + b.max[0]) / 2, centre[1] - (b.min[1] + b.max[1]) / 2, centre[2] - (b.min[2] + b.max[2]) / 2)
    const full = GUNS.petrel!.damageNear * (1 - d / GUNS.petrel!.rangeFar)
    const hit = s.events.find((e) => e.type === 'hit' && e.targetId === s.state.player.id)!
    expect(d).toBeLessThan(GUNS.petrel!.rangeFar)
    expect(hit.damage).toBeCloseTo(full / 2, 9)
  })
  it('on a synthetic test map with no boxes and bounds larger than 150 m (for example 400 × 12 × 60), a missile is still in state after tick L + 299 (fuseTicks 1) and explodes in tick L + 300 (explosion event with tick L + 300)', () => {
    const big = { ...arena(), bounds: { min: [0, 0, 0] as V, max: [400, 12, 60] as V } }
    const s = launcher(big)
    const L = launch(s, 0, -Math.PI / 2) // yaw -90°: along +x
    expect(dirOf(s)[0]).toBeGreaterThan(0.999)
    s.tick(298, hold())
    s.tick(1, hold())
    expect(s.state.tick).toBe(L + 299)
    expect(s.state.projectiles).toHaveLength(1)
    expect(s.state.projectiles[0]!.fuseTicks).toBe(1)
    expect(explosions(s)).toHaveLength(0)
    s.tick(1, hold())
    const e = explosions(s)
    expect(e).toHaveLength(1)
    expect(e[0]!.tick).toBe(L + 300)
    expect(e[0]!.pos![0]).toBeGreaterThan(50 + 149) // 300 moves of 0.5 m from the muzzle, no back-off at fuse expiry
    expect(s.state.projectiles).toHaveLength(0)
  })
  it('on Saltworks a missile that leaves the map bounds explodes at the last position inside them', () => {
    const s = launcher(saltworks)
    launch(s, 1.2) // steep up, out of the 12 m high bounds
    let last = [...s.state.projectiles[0]!.pos] as V
    for (let i = 0; i < 60 && explosions(s).length === 0; i++) {
      s.tick(1, hold(1.2))
      if (s.state.projectiles[0]) last = [...s.state.projectiles[0].pos] as V
    }
    const e = explosions(s)
    expect(e).toHaveLength(1)
    expect(e[0]!.pos![1]).toBeLessThanOrEqual(12)
    expect(e[0]!.pos![1]).toBeGreaterThan(11)
    near(e[0]!.pos! as V, last, 1e-9)
  })
  it('the missile never reaches tick 300 on Saltworks: every free line there is under 150 m (the longest is 100.7 m, 201 ticks)', () => {
    const [min, max] = [saltworks.bounds.min, saltworks.bounds.max]
    expect(Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2])).toBeLessThan(150)
    for (const dir of [0, 0.5, 1, 1.6, 2.4, 3.1, 4, 5]) {
      const s = launcher(saltworks)
      const L = launch(s, 0.05, dir)
      s.tick(299, hold(0.05))
      const e = explosions(s)
      expect(e, `yaw ${dir}`).toHaveLength(1)
      expect(e[0]!.tick, `yaw ${dir}`).toBeLessThan(L + 300)
    }
  })
  it('Petrel fire interval is 200 ticks even after the instant refill; mag 2, reload 3.0 s (the R key on a part-full magazine still takes 3.0 s, BL-16)', () => {
    expect(fireInterval(GUNS.petrel!)).toBe(200)
    expect(GUNS.petrel).toMatchObject({ mag: 2, reload: 3.0 })
    const s = launcher()
    expect(s.state.player.instantRefill).toBe(true)
    s.tick(650, { buttons: ['ads', 'fire'] })
    const t = shotTicks(s)
    expect(t).toHaveLength(4)
    for (let i = 1; i < t.length; i++) expect(t[i]! - t[i - 1]!).toBe(200)
    expect(s.state.player.mag).toBeGreaterThan(0) // the magazine refilled the moment the second missile left
    const r = launcher()
    r.state.player.mag = 1
    r.tick(1, { buttons: ['reload'] })
    r.tick(400, {})
    const ev = r.events.filter((e) => e.type === 'reload')
    expect(ev.map((e) => e.done)).toEqual([false, true])
    expect(ev[1]!.tick - ev[0]!.tick).toBe(180)
  })
  it('the recoil recovery gate does not scale with the Petrel 200-tick interval: it is capped at the longest other gun interval, so the second missile is not aimed 2 degrees high', () => {
    const others = Object.entries(GUNS).filter(([, g]) => !g.missile).map(([, g]) => fireInterval(g))
    expect(recoilGate(GUNS.petrel!)).toBe(Math.max(...others))
    expect(recoilGate(GUNS.petrel!)).toBe(80)
    expect(recoilGate(GUNS.kestrel!)).toBe(5)
    const s = launcher()
    const L = launch(s)
    expect(s.state.player.recoil.pitch).toBeGreaterThan(rad(1.9)) // the kick of 2.0° (± wobble)
    s.tick(199, hold())
    expect(s.state.tick).toBe(L + 199)
    expect(s.state.player.recoil.pitch).toBe(0)
    s.tick(1, { buttons: ['ads', 'fire'] })
    expect(shotTicks(s)).toEqual([L, L + 200])
    const second = s.state.projectiles.find((m) => m.fuseTicks === 300)!
    expect(second.vel[1] / 30).toBeLessThan(0.001) // flies level, not 2° up (sin 2° = 0.035)
  })
})

describe('Breaker-12 pellets and per-shell reload (BL-53)', () => {
  const EYE: Vec3 = [50, 1.65, 50]
  const toward = (from: Vec3, to: Vec3): Vec3 => {
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
    const len = Math.hypot(d[0]!, d[1]!, d[2]!)
    return [d[0]! / len, d[1]! / len, d[2]! / len]
  }
  const breaker = (boxes: { min: Vec3; max: Vec3; material?: string }[] = [], seed = 1) => {
    const s = sim(arena(boxes), seed)
    equip(s.state.player, 'breaker12', 'p10')
    return s
  }
  const shotHits = (ev: SimEvent[], targetId: number): SimEvent[] => ev.filter((e) => e.type === 'hit' && e.targetId === targetId)

  it('at 6 m with 6, 7 and 8 body pellets the shot kills; with 5 body pellets it does not', () => {
    const onBody = toward(EYE, [50, 1.2, 44])
    const aside = toward(EYE, [51.3, 1.2, 44]) // 1 m beside the target's box
    for (const [n, dead] of [[8, true], [7, true], [6, true], [5, false]] as const) {
      const s = breaker()
      const enemy = addEnemy(s, 6)
      const ev: SimEvent[] = []
      firePellets(s.state, s.state.player, EYE, Array.from({ length: 8 }, (_, i) => (i < n ? onBody : aside)), [enemy], s.map, ev)
      expect(shotHits(ev, enemy.id).length, `${n} pellets`).toBe(Math.min(n, 6)) // the sixth kills; later body pellets pass the dead actor
      expect(enemy.alive, `${n} pellets`).toBe(!dead)
    }
  })
  it('pellet directions all lie inside the cone (half the full angle from the aim line)', () => {
    const half = rad(GUNS.breaker12!.coneDeg! / 2)
    const line = lineDir(0.7, -0.3)
    const next = lcg(3)
    let max = 0
    for (let i = 0; i < 2000; i++) for (const d of pelletDirections(0.7, -0.3, half, Array.from({ length: 16 }, next))) max = Math.max(max, angleBetween(d, line))
    expect(max).toBeLessThanOrEqual(half + 1e-9)
    expect(max).toBeGreaterThan(half * 0.95) // the cone is really used
  })
  it('aimed at y 1.2 m (inside the body zone) of a standing target at 6 m, in ADS, at least 90% of 1,000 seeded shots kill', () => {
    let kills = 0
    for (let seed = 1; seed <= 1000; seed++) {
      const s = breaker([], seed)
      const enemy = addEnemy(s, 6)
      s.state.player.adsT = 1
      s.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(6, 1.2) })
      if (!enemy.alive) kills++
    }
    expect(kills).toBeGreaterThanOrEqual(900)
  })
  it('each pellet gets its own seeded spread: a Breaker-12 shot draws 20 numbers from the gun RNG, every other gun 4', () => {
    const draws = (gun: string): number => {
      const s = sim(arena())
      equip(s.state.player, gun, 'p10')
      const ref = { rng: s.state.rng }
      s.tick(1, { buttons: ['fire'] })
      let n = 0
      while (ref.rng !== s.state.rng && n < 50) {
        random(ref)
        n++
      }
      return n
    }
    expect(draws('breaker12')).toBe(20)
    for (const gun of ['kestrel', 'hornet', 'longwatch', 'harrier', 'gannet', 'wren']) expect(draws(gun), gun).toBe(4)
    // the 8 pellets of one shot land in different places, and a different seed gives a different pattern
    const wall = [{ min: [20, 0, 29] as Vec3, max: [80, 20, 30] as Vec3 }]
    const spots = (seed: number): string[] => {
      const s = breaker(wall, seed)
      s.tick(1, { buttons: ['fire'] })
      return s.events.filter((e) => e.type === 'hit').map((e) => e.pos!.join(','))
    }
    const one = spots(1)
    expect(one.length).toBe(8)
    expect(new Set(one).size).toBe(8)
    expect(spots(2)).not.toEqual(one)
  })
  it('a Breaker-12 shot draws 2 aim-line numbers first, then 2 per pellet, then 2 for the recoil wobble (BL-53, BL-80)', () => {
    const s = breaker([{ min: [20, 0, 29], max: [80, 20, 30] }], 7)
    const p = s.state.player
    const ref = { rng: s.state.rng }
    const d = Array.from({ length: 20 }, () => random(ref))
    const line = aimLineAngles(p, [d[0]!, d[1]!])
    const dirs = pelletDirections(line.yaw, line.pitch, rad(GUNS.breaker12!.coneDeg! / 2), d.slice(2, 18))
    s.tick(1, { buttons: ['fire'] })
    const hits = s.events.filter((e) => e.type === 'hit')
    expect(hits.length).toBe(8)
    dirs.forEach((dir, i) => {
      const k = (EYE[2] - 30) / -dir[2] // the wall's near face is z = 30
      const at = hits[i]!.pos!
      expect(at[0], `pellet ${i} x`).toBeCloseTo(EYE[0] + dir[0] * k, 4)
      expect(at[1], `pellet ${i} y`).toBeCloseTo(EYE[1] + dir[1] * k, 4)
    })
    const wobble = rad(RECOIL.guns.breaker12!.wobbleDeg)
    expect(p.recoil.yaw).toBeCloseTo(wobble * (2 * d[18]! - 1), 9)
    expect(p.recoil.pitch).toBeCloseTo(rad(2) + wobble * (2 * d[19]! - 1), 9)
  })
  it('Breaker-12 damage per pellet falls from 18 at 6 m to 8 at 12 m', () => {
    const damageAt = (t: number): number => {
      const s = breaker()
      const enemy = addEnemy(s, t + 0.3) // the front face is `t` m from the muzzle
      const ev: SimEvent[] = []
      firePellets(s.state, s.state.player, [50, 1.2, 50], [[0, 0, -1]], [enemy], s.map, ev)
      return shotHits(ev, enemy.id)[0]!.damage!
    }
    expect(damageAt(3)).toBeCloseTo(18, 9)
    expect(damageAt(6)).toBeCloseTo(18, 9)
    expect(damageAt(9)).toBeCloseTo(13, 9)
    expect(damageAt(12)).toBeCloseTo(8, 9)
    expect(damageAt(20)).toBeCloseTo(8, 9)
  })
  it('the zone multiplier applies per pellet: a head pellet and a limb pellet of one shot deal their own zone damage (BL-53)', () => {
    const s = breaker()
    const enemy = addEnemy(s, 6)
    const ev: SimEvent[] = []
    firePellets(s.state, s.state.player, EYE, [toward(EYE, [50, 1.7, 44]), toward(EYE, [50, 0.3, 44]), toward(EYE, [50, 1.2, 44])], [enemy], s.map, ev)
    const hits = shotHits(ev, enemy.id)
    expect(hits.map((h) => h.zone)).toEqual(['head', 'limb', 'body'])
    expect(hits.map((h) => h.damage)).toEqual([18 * zoneMultiplier('breaker12', 'head'), 18 * zoneMultiplier('breaker12', 'limb'), 18 * zoneMultiplier('breaker12', 'body')])
    expect(new Set(hits.map((h) => h.damage)).size).toBe(3)
  })
  it('a Breaker-12 shot uses one magazine round, emits one shot event and one hit event per pellet that lands', () => {
    const s = breaker([{ min: [20, 0, 29], max: [80, 20, 30] }])
    s.tick(1, { buttons: ['fire'] })
    expect(s.state.player.mag).toBe(GUNS.breaker12!.mag - 1)
    expect(s.events.filter((e) => e.type === 'shot').length).toBe(1)
    expect(s.events.filter((e) => e.type === 'hit').length).toBe(8)
  })
  it('when the third pellet kills, the later pellets pass the dead actor and no second kill event is emitted', () => {
    const s = breaker()
    const first = addEnemy(s, 4)
    first.hp = 54
    const second = addEnemy(s, 6, 3)
    const ev: SimEvent[] = []
    firePellets(s.state, s.state.player, [50, 1.2, 50], Array.from({ length: 8 }, (): Vec3 => [0, 0, -1]), [first, second], s.map, ev)
    expect(ev.filter((e) => e.type === 'kill').length).toBe(1)
    expect(ev.find((e) => e.type === 'kill')!.targetId).toBe(first.id)
    expect(shotHits(ev, first.id).length).toBe(3)
    expect(shotHits(ev, second.id).length).toBe(5)
    expect(second.alive).toBe(true)
    expect(second.hp).toBe(10)
    expect(first.deaths).toBe(1)
  })
  it('Breaker-12 pellets pass through a glass box without a hit event', () => {
    const run = (material: string): SimEvent[] => {
      const s = breaker([{ min: [40, 0, 46], max: [60, 3, 47], material }])
      const enemy = addEnemy(s, 6.3)
      const ev: SimEvent[] = []
      firePellets(s.state, s.state.player, [50, 1.2, 50], Array.from({ length: 5 }, (): Vec3 => [0, 0, -1]), [enemy], s.map, ev) // 5 x 18 = 90: none kills
      return ev
    }
    const glass = run('glass')
    expect(glass.filter((e) => e.type === 'hit').length).toBe(5)
    expect(glass.every((e) => e.type !== 'hit' || e.targetId === 2)).toBe(true) // no hit on the glass itself
    expect(run('concrete').every((e) => e.type !== 'hit' || e.targetId === undefined)).toBe(true) // a solid box takes them all
  })

  it('Breaker-12 pellets pass through a protected actor to the enemy behind him (BL-53, BL-44)', () => {
    const s = breaker()
    const shielded = addEnemy(s, 3)
    shielded.protectedUntil = 1000
    const behind = addEnemy(s, 5, 3)
    s.state.player.adsT = 1
    s.tick(1, { buttons: ['ads', 'fire'], pitch: pitchAt(5, 1.2) })
    expect(behind.hp).toBeLessThan(100)
    expect(shielded.hp).toBe(100)
    expect(shotHits(s.events, shielded.id)).toHaveLength(0)
  })

  describe('reload, one shell at a time', () => {
    const start = (mag: number) => {
      const s = breaker()
      s.state.player.mag = mag
      s.tick(1, { buttons: ['reload'] }) // tick 0: the start
      return s
    }
    const reloadEvents = (s: ReturnType<typeof breaker>): boolean[] => s.events.filter((e) => e.type === 'reload').map((e) => e.done!)
    it('reload adds one shell every 30 ticks, an empty magazine of 6 is full after 180 ticks with one start event and one done event, and a held fire with at least 1 shell loaded ends the reload and shoots in the same tick without a done event', () => {
      const s = start(0)
      expect(s.state.player.reloading).toBe(true)
      for (let shell = 1; shell <= 6; shell++) {
        s.tick(29)
        expect(s.state.player.mag).toBe(shell - 1)
        s.tick(1)
        expect(s.state.player.mag).toBe(shell)
      }
      expect(s.state.player.reloading).toBe(false)
      expect(reloadEvents(s)).toEqual([false, true])
      // an Extended mag counts: 9 shells, 270 ticks
      const x = breaker()
      x.state.player.attachment = 'extmag'
      x.state.player.mag = 0
      x.tick(1, { buttons: ['reload'] })
      x.tick(269)
      expect(x.state.player.mag).toBe(8)
      x.tick(1)
      expect(x.state.player.mag).toBe(9)
      expect(x.state.player.reloading).toBe(false)
      // the interrupt: 2 shells loaded after 70 ticks, fire held shoots at once, keeps the 2 shells (one is spent), no done event
      const i = start(0)
      i.tick(69)
      expect(i.state.player.mag).toBe(2)
      i.tick(1, { buttons: ['fire'] })
      expect(i.state.player.reloading).toBe(false)
      expect(i.state.player.mag).toBe(1)
      expect(i.events.filter((e) => e.type === 'shot').length).toBe(1)
      expect(reloadEvents(i)).toEqual([false])
    })
    it('with 0 shells loaded a held fire does nothing and the reload goes on', () => {
      const s = start(0)
      s.tick(29, { buttons: ['fire'] })
      expect(s.events.filter((e) => e.type === 'shot').length).toBe(0)
      expect(s.state.player.reloading).toBe(true)
      expect(s.state.player.mag).toBe(0)
      s.tick(1, { buttons: ['fire'] }) // the first shell lands
      expect(s.state.player.mag).toBe(1)
      expect(s.state.player.reloading).toBe(true)
    })
    it('a weapon switch cancels the shell reload and keeps the shells loaded so far', () => {
      const s = start(0)
      s.tick(40)
      s.tick(1, { buttons: ['weapon3'] })
      expect(s.state.player.reloading).toBe(false)
      expect(s.state.player.mags[0]).toBe(1)
    })
    it('the other guns keep their one-timer reload', () => {
      const s = sim(arena())
      s.state.player.mag = 0
      s.tick(1, { buttons: ['reload'] })
      s.tick(ticks(GUNS.kestrel!.reload))
      expect(s.state.player.mag).toBe(GUNS.kestrel!.mag)
    })
  })
})
