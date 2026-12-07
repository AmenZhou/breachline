import { describe, expect, it } from 'vitest'
import { type Held, arena, sim } from '../testing/helpers'
import { actorBox, canFire, yawVectors } from './movement'
import { createActor } from './state'
import { step } from './step'
import { BODY, HEALTH, MOVE, ticks } from './tuning'

const SLIDE_TICKS = ticks(MOVE.slideDuration)
const FIRE_LOCK = ticks(MOVE.sprintFireDelay)
const W = { moveZ: 1 }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** A player running at sprint speed, ready for the next input. */
function sprinter() {
  const s = sim(arena())
  s.tick(1, { ...W, buttons: ['sprintToggle'] })
  s.tick(20, W)
  return s
}

describe('ground speeds (BL-5)', () => {
  it('walk reaches 4.5 m/s', () => {
    const s = sim(arena())
    expect(s.tick(20, W).at(-1)).toBeCloseTo(MOVE.walk, 6)
  })
  it('sprint 6.5', () => {
    const s = sprinter()
    expect(s.speed()).toBeCloseTo(MOVE.sprint, 6)
    expect(s.state.player.sprinting).toBe(true)
  })
  it('crouch 2.2', () => {
    const s = sim(arena())
    expect(s.tick(20, { ...W, buttons: ['crouch'] }).at(-1)).toBeCloseTo(MOVE.crouch, 6)
    expect(s.state.player.stance).toBe('crouch')
  })
  it('ADS walk 2.7', () => {
    const s = sim(arena())
    expect(s.tick(20, { ...W, buttons: ['ads'] }).at(-1)).toBeCloseTo(MOVE.adsWalk, 6)
    expect(s.state.player.ads).toBe(true)
  })
  it('ground acceleration is 40 m/s² and deceleration 50 m/s²; walk reaches 4.5 m/s in 7 ticks (±1) and sprint 6.5 m/s in 10 ticks (±1)', () => {
    const walk = sim(arena())
    const speeds = walk.tick(20, W)
    expect(speeds[0]).toBeCloseTo(MOVE.groundAccel / 60, 6)
    const walkTicks = speeds.findIndex((v) => v >= MOVE.walk - 1e-9) + 1
    expect(Math.abs(walkTicks - Math.ceil((MOVE.walk / MOVE.groundAccel) * 60))).toBeLessThanOrEqual(1)

    const sprint = sim(arena())
    const sprintSpeeds = [...sprint.tick(1, { ...W, buttons: ['sprintToggle'] }), ...sprint.tick(20, W)]
    const sprintTicks = sprintSpeeds.findIndex((v) => v >= MOVE.sprint - 1e-9) + 1
    expect(Math.abs(sprintTicks - Math.ceil((MOVE.sprint / MOVE.groundAccel) * 60))).toBeLessThanOrEqual(1)

    const before = walk.speed()
    expect(before - walk.tick(1)[0]!).toBeCloseTo(MOVE.groundDecel / 60, 6)
  })
  it('diagonal input is no faster than straight input', () => {
    const s = sim(arena())
    expect(s.tick(20, { moveX: 1, moveZ: 1 }).at(-1)).toBeCloseTo(MOVE.walk, 6)
  })
  it('air acceleration is 30% of ground acceleration', () => {
    const ground = sim(arena())
    const g = ground.tick(1, W)[0]!
    const air = sim(arena())
    air.state.player.pos[1] = 5
    air.state.player.grounded = false
    const a = air.tick(1, W)[0]!
    expect(a / g).toBeCloseTo(MOVE.airAccelFactor, 6)
  })
  it('crouch hitbox is smaller than the standing hitbox', () => {
    const p = createActor(1, 'A', [50, 0, 50], 0)
    const stand = actorBox(p, 'stand')
    const crouch = actorBox(p, 'crouch')
    expect(crouch.max[1] - crouch.min[1]).toBe(BODY.crouchHeight)
    expect(stand.max[1] - stand.min[1]).toBe(BODY.standHeight)
    expect(crouch.max[1]).toBeLessThan(stand.max[1])
  })
})

describe('axes (C3)', () => {
  it('W moves toward -z at yaw 0, A toward -x, D toward +x', () => {
    const w = sim(arena())
    w.tick(10, W)
    expect(w.state.player.pos[2]).toBeLessThan(50)
    expect(Math.abs(w.state.player.pos[0] - 50)).toBeLessThan(1e-9)
    const d = sim(arena())
    d.tick(10, { moveX: 1 })
    expect(d.state.player.pos[0]).toBeGreaterThan(50)
  })
  it('a positive yaw turns left: forward at +90° is -x', () => {
    const { forward, right } = yawVectors(Math.PI / 2)
    expect(forward[0]).toBeCloseTo(-1, 9)
    expect(right[1]).toBeCloseTo(-1, 9) // right is toward -z when facing -x
    const s = sim(arena())
    s.tick(10, { ...W, yaw: Math.PI / 2 })
    expect(s.state.player.pos[0]).toBeLessThan(50)
  })
})

describe('sprint rules (BL-5)', () => {
  it('a fire press while sprinting ends sprint and the first shot comes 9 ticks later', () => {
    const s = sprinter()
    s.tick(1, { ...W, buttons: ['fire'] })
    expect(s.state.player.sprinting).toBe(false)
    expect(canFire(s.state.player)).toBe(false)
    expect(s.events.filter((e) => e.type === 'shot')).toEqual([])
    let n = 0
    while (!s.events.some((e) => e.type === 'shot')) {
      s.tick(1, { ...W, buttons: ['fire'] })
      n++
    }
    expect(n).toBe(FIRE_LOCK)
  })
  it('fire is locked for 9 ticks after a sprint ends', () => {
    const s = sprinter()
    s.tick(1, { ...W, buttons: ['sprintToggle'] }) // a second Shift press ends it
    expect(s.state.player.sprinting).toBe(false)
    expect(s.state.player.fireLock).toBe(FIRE_LOCK)
    s.tick(FIRE_LOCK - 1, W)
    expect(canFire(s.state.player)).toBe(false)
    s.tick(1, W)
    expect(canFire(s.state.player)).toBe(true)
  })
  it('a fire press edge, an ADS press edge, move input 0 and reload start each end sprint', () => {
    const cases: [string, Held][] = [
      ['fire', { ...W, buttons: ['fire'] }],
      ['ads', { ...W, buttons: ['ads'] }],
      ['no input', {}],
      ['reload', { ...W, buttons: ['reload'] }],
    ]
    for (const [name, held] of cases) {
      const s = sprinter()
      if (name === 'reload') s.state.player.mag = 0 // a reload starts only with room in the magazine
      s.tick(1, held)
      expect(s.state.player.sprinting, name).toBe(false)
    }
  })
  it('sprint cannot start while ADS is held, in the air, or without move input', () => {
    const ads = sim(arena())
    ads.tick(1, { ...W, buttons: ['ads', 'sprintToggle'] })
    expect(ads.state.player.sprinting).toBe(false)
    const air = sim(arena())
    air.state.player.pos[1] = 5
    air.state.player.grounded = false
    air.tick(1, { ...W, buttons: ['sprintToggle'] })
    expect(air.state.player.sprinting).toBe(false)
    const still = sim(arena())
    still.tick(1, { buttons: ['sprintToggle'] })
    expect(still.state.player.sprinting).toBe(false)
  })
  it('a slide start is exempt from the 9-tick sprint-to-fire lock: fire works on the first tick of a slide', () => {
    const s = sprinter()
    s.tick(1, { ...W, buttons: ['crouch'] })
    expect(s.state.player.stance).toBe('slide')
    expect(s.state.player.sprinting).toBe(false)
    expect(canFire(s.state.player)).toBe(true)
  })
  it('crouch while sprinting below 6 m/s ends sprint with the fire lock and starts no slide', () => {
    const s = sim(arena())
    s.tick(1, { ...W, buttons: ['sprintToggle'] }) // 0.67 m/s, sprint on
    s.tick(1, { ...W, buttons: ['crouch'] })
    expect(s.state.player.stance).toBe('crouch')
    expect(s.state.player.fireLock).toBe(FIRE_LOCK)
  })
})

describe('slide (BL-6)', () => {
  function slide() {
    const s = sprinter()
    const speeds = [s.tick(1, { ...W, buttons: ['crouch'] })[0]!]
    for (let i = 1; i < SLIDE_TICKS; i++) speeds.push(s.tick(1, { ...W, buttons: ['crouch'] })[0]!)
    return { s, speeds }
  }
  it('slide decays 8.0→2.2 m/s over 0.6 s', () => {
    const { speeds } = slide()
    expect(speeds[0]).toBeCloseTo(MOVE.slideStartSpeed, 6)
    expect(speeds.at(-1)!).toBeLessThan(MOVE.slideEndSpeed + 0.2)
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeLessThan(speeds[i - 1]!)
  })
  it('slide decay is linear (speed at 18 ticks is the mean of 8.0 and 2.2, ±1 tick)', () => {
    const { speeds } = slide()
    const mean = (MOVE.slideStartSpeed + MOVE.slideEndSpeed) / 2
    const step = (MOVE.slideStartSpeed - MOVE.slideEndSpeed) / SLIDE_TICKS
    expect(Math.abs(speeds[18]! - mean)).toBeLessThanOrEqual(step + 1e-9)
    expect(speeds[18]).toBeCloseTo(lerp(MOVE.slideStartSpeed, MOVE.slideEndSpeed, 18 / SLIDE_TICKS), 6)
  })
  it('slide ends in crouch', () => {
    const { s } = slide()
    expect(s.state.player.stance).toBe('slide')
    s.tick(1, { ...W, buttons: ['crouch'] })
    expect(s.state.player.stance).toBe('crouch')
  })
  it('second slide within 1 s is refused', () => {
    const { s } = slide()
    s.tick(1, { ...W, buttons: ['crouch'] }) // slide ends here; cooldown starts
    s.tick(1, W) // release C: stand up
    s.tick(1, { ...W, buttons: ['sprintToggle'] })
    s.tick(10, W) // back above 6 m/s well inside the cooldown
    expect(s.speed()).toBeGreaterThan(MOVE.slideMinSpeed)
    s.tick(1, { ...W, buttons: ['crouch'] })
    expect(s.state.player.stance).toBe('crouch')
    // after the cooldown a slide works again
    s.tick(1, W)
    s.tick(ticks(MOVE.slideCooldown) + 2, W)
    s.tick(1, { ...W, buttons: ['sprintToggle'] })
    s.tick(15, W)
    s.tick(1, { ...W, buttons: ['crouch'] })
    expect(s.state.player.stance).toBe('slide')
  })
  it('slide direction stays locked while the view turns; jump ends the slide', () => {
    const s = sprinter()
    s.tick(1, { ...W, buttons: ['crouch'] })
    s.tick(10, { ...W, buttons: ['crouch'], yaw: 1.2 })
    expect(Math.abs(s.state.player.vel[0])).toBeLessThan(1e-9)
    expect(s.state.player.vel[2]).toBeLessThan(0)
    s.tick(1, { ...W, buttons: ['crouch', 'jump'], yaw: 1.2 })
    expect(s.state.player.stance).toBe('air')
    expect(s.state.player.slideCooldown).toBeGreaterThan(0)
  })
  it('releasing C ends the slide: stand with headroom, crouch under a low box', () => {
    const open = sprinter()
    open.tick(1, { ...W, buttons: ['crouch'] })
    open.tick(1, W)
    expect(open.state.player.stance).toBe('stand')

    const beam = arena([{ min: [40, 1.3, 0], max: [60, 3, 100] }]) // too low to stand under, high enough to crouch
    const low = sim(beam)
    low.state.player.pos = [50, 0, 80]
    low.tick(1, { ...W, buttons: ['sprintToggle'] })
    low.tick(20, W)
    low.tick(1, { ...W, buttons: ['crouch'] })
    expect(low.state.player.stance).toBe('slide')
    low.tick(1, W)
    expect(low.state.player.stance).toBe('crouch')
  })
  it('a slide uses the crouch hitbox; an airborne player uses the standing hitbox', () => {
    const s = sprinter()
    s.tick(1, { ...W, buttons: ['crouch'] })
    const hs = actorBox(s.state.player)
    expect(hs.max[1] - hs.min[1]).toBe(BODY.crouchHeight)
    s.tick(1, { ...W, buttons: ['crouch', 'jump'] })
    const ha = actorBox(s.state.player)
    expect(ha.max[1] - ha.min[1]).toBe(BODY.standHeight)
  })
})

describe('jump (BL-7)', () => {
  it('jump apex is 1.0 m (±0.05)', () => {
    const s = sim(arena())
    s.tick(1, { buttons: ['jump'] })
    let apex = s.state.player.pos[1]
    for (let i = 0; i < 60; i++) {
      s.tick(1)
      apex = Math.max(apex, s.state.player.pos[1])
    }
    expect(apex).toBeGreaterThan(1.0 - 0.05)
    expect(apex).toBeLessThan(1.0 + 0.05)
    expect(s.state.player.grounded).toBe(true)
  })
  it('no second jump in the air', () => {
    const s = sim(arena())
    s.tick(1, { buttons: ['jump'] })
    let apex = 0
    for (let i = 0; i < 60; i++) {
      s.tick(1, { buttons: i % 2 === 0 ? [] : ['jump'] }) // presses all through the flight
      apex = Math.max(apex, s.state.player.pos[1])
      if (s.state.player.grounded) break
    }
    expect(apex).toBeLessThan(1.05)
  })
})

describe('AABB collision (BL-8)', () => {
  const wall = arena([{ min: [0, 0, 44], max: [100, 4, 46] }])

  it('player cannot enter a box', () => {
    const s = sim(wall)
    s.tick(120, W)
    expect(s.state.player.pos[2]).toBeGreaterThanOrEqual(46 + BODY.width / 2 - 1e-6)
  })
  it('player slides along a wall, not stuck', () => {
    const s = sim(wall)
    s.tick(120, { moveX: 1, moveZ: 1 })
    expect(s.state.player.pos[2]).toBeGreaterThanOrEqual(46 + BODY.width / 2 - 1e-6)
    expect(s.state.player.pos[0]).toBeGreaterThan(55)
  })
  it('fast slide does not tunnel through a thin wall', () => {
    const thin = arena([{ min: [0, 0, 40], max: [100, 4, 40.02] }])
    const s = sim(thin)
    s.tick(1, { ...W, buttons: ['sprintToggle'] })
    s.tick(20, W)
    for (let i = 0; i < 40; i++) s.tick(1, { ...W, buttons: ['crouch'] })
    s.tick(60, W)
    expect(s.state.player.pos[2]).toBeGreaterThanOrEqual(40.02 + BODY.width / 2 - 1e-6)
  })
  it('a 0.35 m box is stepped onto and a 0.4 m box is not', () => {
    const low = sim(arena([{ min: [0, 0, 20], max: [100, MOVE.stepUp, 46] }]))
    low.tick(60, W)
    expect(low.state.player.pos[2]).toBeLessThan(46)
    expect(low.state.player.pos[1]).toBeCloseTo(MOVE.stepUp, 9)
    const high = sim(arena([{ min: [0, 0, 20], max: [100, 0.4, 46] }]))
    high.tick(120, W)
    expect(high.state.player.pos[2]).toBeGreaterThanOrEqual(46 + BODY.width / 2 - 1e-6)
    expect(high.state.player.pos[1]).toBe(0)
  })
  it('a step-up is refused when there is no headroom above the step', () => {
    const s = sim(arena([{ min: [0, 0, 44], max: [100, MOVE.stepUp, 46] }, { min: [0, 1.0, 44], max: [100, 4, 46] }]))
    s.tick(40, W)
    expect(s.state.player.pos[1]).toBe(0)
  })
  it('a jump lands on a box top', () => {
    const s = sim(arena([{ min: [40, 0, 44], max: [60, 0.6, 47] }]))
    s.state.player.pos[2] = 48.2
    s.state.player.vel[2] = -MOVE.walk
    s.tick(1, { ...W, buttons: ['jump'] })
    for (let i = 0; i < 60 && !s.state.player.grounded; i++) s.tick(1, W)
    expect(s.state.player.pos[1]).toBeCloseTo(0.6, 9)
    expect(s.state.player.grounded).toBe(true)
  })
  it('walking off a box edge makes the player fall back to the ground', () => {
    const s = sim(arena([{ min: [40, 0, 44], max: [60, 0.6, 47] }]))
    s.state.player.pos = [50, 0.6, 46]
    s.tick(60, W)
    expect(s.state.player.pos[1]).toBe(0)
    expect(s.state.player.grounded).toBe(true)
  })
  it('hitting a box underside stops upward velocity', () => {
    const s = sim(arena([{ min: [0, 2.2, 0], max: [100, 4, 100] }]))
    s.tick(1, { buttons: ['jump'] })
    let apex = 0
    for (let i = 0; i < 60; i++) {
      s.tick(1)
      apex = Math.max(apex, s.state.player.pos[1])
    }
    expect(apex + BODY.standHeight).toBeLessThanOrEqual(2.2 + 1e-6)
    expect(apex).toBeGreaterThan(0.3)
  })
  it('actors block each other (box vs box), teammates included', () => {
    const s = sim(arena())
    const mate = createActor(2, 'A', [50, 0, 48], 0)
    s.state.bots.push(mate)
    s.tick(120, W)
    expect(s.state.player.pos[2]).toBeGreaterThanOrEqual(48 + BODY.width - 1e-6)
    expect(mate.pos[2]).toBe(48)
  })
  it('a dead actor is removed from collision', () => {
    const s = sim(arena())
    const corpse = createActor(2, 'A', [50, 0, 48], 0)
    corpse.alive = false
    s.state.bots.push(corpse)
    s.tick(120, W)
    expect(s.state.player.pos[2]).toBeLessThan(47)
  })
  it('a 100 ms frame spike (5 consecutive steps at sprint speed) cannot pass a thin wall', () => {
    const thin = arena([{ min: [0, 0, 40], max: [100, 4, 40.02] }])
    const s = sim(thin)
    s.state.player.pos[2] = 40.5
    s.state.player.vel[2] = -MOVE.slideStartSpeed
    s.tick(5, W)
    expect(s.state.player.pos[2]).toBeGreaterThanOrEqual(40.02 + BODY.width / 2 - 1e-6)
  })
})

describe('stairs: stepping down (BL-93)', () => {
  /** A flight of 10 risers of 0.34 m (9 treads of 0.4 m, then the floor at 3.4 m) rising to the north, from z 48 to 44.4. */
  const flight = () => {
    const boxes = Array.from({ length: 9 }, (_, k) => ({ min: [40, 0, 48 - 0.4 * (k + 1)] as [number, number, number], max: [60, 0.34 * (k + 1), 48 - 0.4 * k] as [number, number, number] }))
    boxes.push({ min: [40, 0, 0], max: [60, 3.4, 44.4] })
    return arena(boxes)
  }
  /** Walks south (+z) from `z` standing on `y`, returns the per-tick grounded flag, stance and speed. */
  const walkSouth = (s: ReturnType<typeof sim>, ticksToRun: number) => {
    const log: { grounded: boolean; stance: string; speed: number; y: number }[] = []
    for (let i = 0; i < ticksToRun; i++) {
      s.tick(1, { moveZ: 1, yaw: Math.PI })
      const p = s.state.player
      log.push({ grounded: p.grounded, stance: p.stance, speed: s.speed(), y: p.pos[1] })
    }
    return log
  }

  it('walking down a flight of 10 risers of 0.34 m keeps the actor grounded on every tick and never in the air stance, and the horizontal speed stays within 5 % of the walk speed after the first 10 ticks', () => {
    const s = sim(flight())
    s.state.player.pos = [50, 3.4, 40]
    const log = walkSouth(s, 160)
    expect(log.every((l) => l.grounded && l.stance !== 'air')).toBe(true)
    expect(log.at(-1)!.y).toBe(0) // all the way down
    for (const l of log.slice(10)) expect(Math.abs(l.speed - MOVE.walk) / MOVE.walk).toBeLessThan(0.05)
  })
  it('walking up the same flight reaches the top floor at its full height without a jump', () => {
    const s = sim(flight())
    s.state.player.pos = [50, 0, 52]
    for (let i = 0; i < 120; i++) {
      s.tick(1, { moveZ: 1, yaw: 0 })
      expect(s.state.player.stance).not.toBe('air')
    }
    expect(s.state.player.pos[1]).toBeCloseTo(3.4, 9)
    expect(s.state.player.pos[2]).toBeLessThan(44.4)
  })
  it('a drop of 0.4 m is still a fall', () => {
    const s = sim(arena([{ min: [40, 0, 40], max: [60, 0.4, 48] }]))
    s.state.player.pos = [50, 0.4, 46]
    const log = walkSouth(s, 90)
    expect(log.some((l) => !l.grounded && l.stance === 'air')).toBe(true)
    expect(log.at(-1)).toMatchObject({ grounded: true, y: 0 })
  })
  it('a drop of exactly 0.35 m stays grounded with vel y 0', () => {
    const s = sim(arena([{ min: [40, 0, 40], max: [60, 0.35, 48] }]))
    s.state.player.pos = [50, 0.35, 46]
    const log = walkSouth(s, 90)
    expect(log.every((l) => l.grounded && l.stance !== 'air')).toBe(true)
    expect(log.at(-1)!.y).toBe(0)
    expect(s.state.player.vel[1]).toBe(0)
  })
  /** A player on the top floor, sprinting south (yaw PI) until its z reaches `z`; returns the sim. */
  const sprintTo = (z: number) => {
    const s = sim(flight())
    s.state.player.pos = [50, 3.4, 30]
    s.tick(1, { moveZ: 1, yaw: Math.PI, buttons: ['sprintToggle'] })
    for (let i = 0; i < 400 && s.state.player.pos[2] < z; i++) s.tick(1, { moveZ: 1, yaw: Math.PI })
    return s
  }
  it('sprinting down the flight stays sprinting and grounded on every step', () => {
    const s = sprintTo(43)
    const log: { sprinting: boolean; grounded: boolean; y: number }[] = []
    for (let i = 0; i < 70; i++) {
      s.tick(1, { moveZ: 1, yaw: Math.PI })
      const p = s.state.player
      log.push({ sprinting: p.sprinting, grounded: p.grounded, y: p.pos[1] })
    }
    expect(log.some((l) => l.y < 1)).toBe(true) // really went down
    expect(log.every((l) => l.sprinting && l.grounded)).toBe(true)
  })
  it('a slide down 3 steps keeps the slide stance and stays grounded', () => {
    const s = sprintTo(43.4)
    const log: { stance: string; grounded: boolean; y: number }[] = []
    s.tick(1, { moveZ: 1, yaw: Math.PI, buttons: ['crouch'] })
    for (let i = 0; i < ticks(MOVE.slideDuration) - 2; i++) {
      s.tick(1, { moveZ: 1, yaw: Math.PI, buttons: ['crouch'] })
      const p = s.state.player
      log.push({ stance: p.stance, grounded: p.grounded, y: p.pos[1] })
    }
    expect(log.some((l) => l.y <= 3.4 - 3 * 0.34 + 1e-9)).toBe(true) // at least 3 steps down
    expect(log.every((l) => l.stance === 'slide' && l.grounded)).toBe(true)
  })
  it('a jump at the edge of a 0.3 m ledge is the air stance', () => {
    const s = sim(arena([{ min: [40, 0, 40], max: [60, 0.3, 48] }]))
    s.state.player.pos = [50, 0.3, 47.5]
    s.tick(1, { moveZ: 1, yaw: Math.PI, buttons: ['jump'] })
    expect(s.state.player.grounded).toBe(false)
    expect(s.state.player.stance).toBe('air')
  })
  it('a 3.4 m drop deals no damage', () => {
    const s = sim(arena([{ min: [40, 0, 40], max: [60, 3.4, 48] }]))
    s.state.player.pos = [50, 3.4, 46]
    walkSouth(s, 120)
    expect(s.state.player.pos[1]).toBe(0)
    expect(s.state.player.grounded).toBe(true)
    expect(s.state.player.hp).toBe(HEALTH.max)
  })
})

describe('step on a dead or paused world', () => {
  it('step does nothing unless the phase is live', () => {
    const s = sim(arena())
    s.state.phase = 'paused'
    const events = step(s.state, {}, s.map)
    expect(events).toEqual([])
    expect(s.state.tick).toBe(0)
  })
})
