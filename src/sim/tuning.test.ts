// The one test that repeats the DESIGN.md numbers as literals (C2): a typo in tuning.ts fails here.
import { describe, expect, it } from 'vitest'
import { ADS_ZOOM, ATTACHMENTS, BODY, BOT, DEATH, FEEDBACK, FRAG, GUNS, GUN_NAMES, HEALTH, HEALTH_BAR, KILL_FEED, MATCH, MAX_STEPS_PER_FRAME, MOVE, RECOIL, SCOPE_GUNS, SEMI_MIN_INTERVAL, SPREAD, STREAKS, SWITCH_TIME, TICK_RATE, WORLD, XP, ZONE_MULTIPLIER, fireInterval, guardReach, ticks } from './tuning'
import { arena, botWorld } from '../testing/helpers'
import { radarModel } from './selectors'

describe('tuning.ts pins DESIGN.md numbers', () => {
  it('section 6: movement', () => {
    expect(TICK_RATE).toBe(60)
    expect(MAX_STEPS_PER_FRAME).toBe(5)
    expect(MOVE.walk).toBe(4.5)
    expect(MOVE.sprint).toBe(6.5)
    expect(MOVE.crouch).toBe(2.2)
    expect(MOVE.adsWalk).toBe(2.7)
    expect(MOVE.slideStartSpeed).toBe(8.0)
    expect(MOVE.slideEndSpeed).toBe(2.2)
    expect(MOVE.slideDuration).toBe(0.6)
    expect(MOVE.slideCooldown).toBe(1)
    expect(MOVE.sprintFireDelay).toBe(0.15)
    expect(MOVE.jumpSpeed).toBe(6.32)
    expect(MOVE.gravity).toBe(20)
    expect(MOVE.stepUp).toBe(0.35)
    expect(MOVE.groundAccel).toBe(40)
    expect(MOVE.groundDecel).toBe(50)
    expect(MOVE.airAccelFactor).toBe(0.3)
    expect(MOVE.slideMinSpeed).toBe(6)
    expect(ticks(MOVE.slideDuration)).toBe(36)
    expect(ticks(MOVE.slideCooldown)).toBe(60)
    expect(ticks(MOVE.sprintFireDelay)).toBe(9)
  })
  it('WORLD is floorHeight 3.4 and slab 0.2 (BL-92, BL-95)', () => {
    expect(WORLD).toEqual({ floorHeight: 3.4, slab: 0.2 })
  })
  it('C3: body and hit zones', () => {
    expect([BODY.width, BODY.standHeight, BODY.crouchHeight]).toEqual([0.6, 1.8, 1.2])
    expect([BODY.eyeStand, BODY.eyeCrouch]).toEqual([1.65, 1.05])
    expect([BODY.headZone, BODY.limbZoneStand]).toEqual([0.25, 0.9])
  })
  it('Breaker-12 has damageFar 8, 8 pellets and a pellet cone of 6 degrees full angle', () => {
    expect(GUNS.breaker12).toMatchObject({ damageNear: 18, damageFar: 8, pellets: 8, coneDeg: 6 })
  })
  it('section 7: health, zones, guns, grenade, attachments', () => {
    expect([HEALTH.max, HEALTH.regenDelay, HEALTH.regenFull]).toEqual([100, 4, 2])
    expect(ZONE_MULTIPLIER).toEqual({ head: 1.5, headSniper: 2, body: 1.0, limb: 0.85 })
    expect(GUNS.kestrel).toMatchObject({ damageNear: 30, damageFar: 22, rangeNear: 25, rangeFar: 45, rpm: 750, mag: 30, reload: 2.2, ads: 0.25 })
    expect(GUNS.hornet).toMatchObject({ damageNear: 25, damageFar: 16, rangeNear: 12, rangeFar: 25, rpm: 900, mag: 32, reload: 1.9, ads: 0.18 })
    expect(GUNS.breaker12).toMatchObject({ damageNear: 18, rangeNear: 6, rangeFar: 12, rpm: 70, mag: 6, reload: 0.5, ads: 0.22, pellets: 8 })
    expect(GUNS.longwatch).toMatchObject({ damageNear: 100, damageFar: 100, rpm: 45, mag: 5, reload: 3.0, ads: 0.45 })
    expect(GUNS.p10).toMatchObject({ damageNear: 34, damageFar: 25, rangeNear: 10, rangeFar: 20, mag: 12, reload: 1.4, ads: 0.15 })
    expect(FRAG).toEqual({ damageNear: 150, damageFar: 0, radius: 6, fuse: 2.5 })
    expect(ATTACHMENTS).toEqual({ extmagMag: 1.5, extmagAds: 1.15, suppressorRange: 0.85, foregripRecoil: 0.8, foregripAds: 1.1 })
    expect(Math.round(3600 / GUNS.kestrel!.rpm)).toBe(5)
  })
  it('the GUNS rows of harrier, gannet and wren equal the BL-81 table literals', () => {
    expect(GUNS.harrier).toEqual({ damageNear: 48, damageFar: 40, rangeNear: 30, rangeFar: 60, rpm: 300, mag: 15, reload: 2.4, ads: 0.3 })
    expect(GUNS.gannet).toEqual({ damageNear: 28, damageFar: 21, rangeNear: 20, rangeFar: 40, rpm: 500, mag: 60, reload: 4.2, ads: 0.35 })
    expect(GUNS.wren).toEqual({ damageNear: 26, damageFar: 16, rangeNear: 15, rangeFar: 30, rpm: 620, mag: 20, reload: 1.6, ads: 0.12 })
    expect([fireInterval(GUNS.harrier!), fireInterval(GUNS.gannet!), fireInterval(GUNS.wren!)]).toEqual([12, 7, 6])
  })
  it('harrier, gannet, wren and petrel each have a GUNS, ADS_ZOOM, SPREAD.hipDeg and RECOIL.guns row, with the recoil and spread literals', () => {
    for (const g of ['harrier', 'gannet', 'wren', 'petrel']) {
      expect(GUNS[g], g).toBeDefined()
      expect(ADS_ZOOM[g], g).toBeDefined()
      expect(SPREAD.hipDeg[g], g).toBeDefined()
      expect(RECOIL.guns[g], g).toBeDefined()
    }
    expect([SPREAD.hipDeg.harrier, SPREAD.hipDeg.gannet, SPREAD.hipDeg.wren, SPREAD.hipDeg.petrel]).toEqual([2.2, 2.8, 1.6, 1.0])
    expect(RECOIL.guns.harrier).toEqual({ wobbleDeg: 0.05, pattern: [[0, 0.5]] })
    expect(RECOIL.guns.gannet).toEqual({ wobbleDeg: 0.05, pattern: [[0, 0.2]] })
    expect(RECOIL.guns.wren).toEqual({ wobbleDeg: 0.04, pattern: [[0, 0.18]] })
    expect(RECOIL.guns.petrel).toEqual({ wobbleDeg: 0.06, pattern: [[0, 2.0]] })
    expect(GUNS.petrel).toMatchObject({ missile: true, mag: 2, reload: 3.0, rpm: 18 }) // the Petrel row alone; the launcher is BL-83
  })
  it('the GUNS, ADS_ZOOM, SPREAD.hipDeg, RECOIL.guns and GUN_NAMES rows of hailstone equal the BL-89 table literals', () => {
    expect(GUNS.hailstone).toEqual({ damageNear: 120, damageFar: 120, rangeNear: 40, rangeFar: 80, rpm: 900, mag: 100, reload: 3.0, ads: 0.25 })
    expect(fireInterval(GUNS.hailstone!)).toBe(4)
    expect(ADS_ZOOM.hailstone).toBe(1.8)
    expect(SPREAD.hipDeg.hailstone).toBe(2.0)
    expect(RECOIL.guns.hailstone).toEqual({ wobbleDeg: 0.05, pattern: [[0, 0.25]] })
    expect(GUN_NAMES.hailstone).toBe('Hailstone')
    expect(Object.keys(GUN_NAMES)).toHaveLength(10)
  })
  it('GUN_NAMES has a display name for each of the ten gun ids, with the new ones Harrier, Gannet, Wren, Petrel and Hailstone', () => {
    expect(GUN_NAMES).toEqual({
      kestrel: 'Kestrel', hornet: 'Hornet', breaker12: 'Breaker-12', longwatch: 'Longwatch', p10: 'P-10',
      harrier: 'Harrier', gannet: 'Gannet', wren: 'Wren', petrel: 'Petrel', hailstone: 'Hailstone',
    })
    expect(Object.keys(GUNS).sort()).toEqual(Object.keys(GUN_NAMES).sort())
  })
  it('M1: switch, semi-auto interval, ADS zoom (BL-18, BL-24, BL-76)', () => {
    expect([SWITCH_TIME, SEMI_MIN_INTERVAL]).toEqual([0.4, 0.15])
    expect([ticks(SWITCH_TIME), fireInterval(GUNS.p10!), fireInterval(GUNS.kestrel!), fireInterval(GUNS.hornet!)]).toEqual([24, 9, 5, 4])
    // BL-78 (gameplay pass)
    expect(ADS_ZOOM).toEqual({ kestrel: 2, hornet: 1.8, breaker12: 1.5, longwatch: 6, p10: 1.5, harrier: 3, gannet: 2, wren: 1.6, petrel: 1.5, hailstone: 1.8 })
  })
  it('BL-77: health bar cues', () => {
    expect(HEALTH_BAR).toEqual({ lowHp: 35, cueSec: 0.3 })
  })
  it('BL-79: the scoped guns are the Longwatch and the Harrier', () => {
    expect(SCOPE_GUNS).toEqual(['longwatch', 'harrier'])
  })
  it('M1 builder-proposed defaults: spread, recoil, feedback (BL-22, BL-23, BL-25 to BL-29)', () => {
    // BL-80 (gameplay pass): spread, ADS share, recoil kicks, wobble and recovery rate
    expect(SPREAD).toEqual({ hipDeg: { kestrel: 1.5, hornet: 1.8, breaker12: 2.4, longwatch: 3.0, p10: 1.1, harrier: 2.2, gannet: 2.8, wren: 1.6, petrel: 1.0, hailstone: 2.0 }, adsFactor: 0.03, airFactor: 3 })
    expect(RECOIL.guns.kestrel).toEqual({
      wobbleDeg: 0.04,
      pattern: [[0, 0.28], [0.035, 0.28], [-0.035, 0.266], [0.07, 0.252], [0.105, 0.238], [0.07, 0.224], [-0.07, 0.21], [-0.14, 0.21], [-0.105, 0.196], [0.07, 0.196]],
    })
    expect(RECOIL.guns.p10).toEqual({ wobbleDeg: 0.06, pattern: [[0, 0.8]] })
    expect(RECOIL.guns.hornet).toEqual({ wobbleDeg: 0.05, pattern: [[0.02, 0.2]] })
    expect(RECOIL.guns.breaker12).toEqual({ wobbleDeg: 0.07, pattern: [[0, 2]] })
    expect(RECOIL.guns.longwatch).toEqual({ wobbleDeg: 0.06, pattern: [[0, 1.7]] })
    expect([RECOIL.recoverDegPerSec, RECOIL.resetDelay]).toEqual([10, 0.3])
    expect(SPREAD.adsFactor).toBeLessThan(0.1) // BL-23
    expect(FEEDBACK).toEqual({
      hitmarker: 0.15, killmarker: 0.35, arc: 1.0, muzzleFlash: 0.05, maxHoles: 64,
      kickPitchDeg: 0.6, kickRecoverPerSec: 14, reducedShakeScale: 0.25, crosshairBasePx: 4, crosshairPxPerRad: 400,
    })
  })
  it('section 8: bots', () => {
    expect([BOT.viewCone, BOT.hearRange, BOT.retreatHp, BOT.seekTime]).toEqual([110, 40, 35, 5])
    expect(BOT.loseSightTicks).toBe(180) // BL-32: 3 s grace before ENGAGE goes to SEEK (owner 2026-12-07)
    expect(BOT.difficulty.recruit).toEqual({ reaction: 0.6, aimErrorDeg: 6, turnRateDeg: 90 })
    expect(BOT.difficulty.regular).toEqual({ reaction: 0.35, aimErrorDeg: 3.5, turnRateDeg: 180 })
    expect(BOT.difficulty.veteran).toEqual({ reaction: 0.2, aimErrorDeg: 1.5, turnRateDeg: 300 })
  })
  it('M2 builder defaults: bot numbers, death presentation (BL-31 to BL-40, C9)', () => {
    expect([BOT.nameA, BOT.nameB, BOT.secondary]).toEqual(['Meridian', 'Ashfall', 'p10'])
    expect(BOT).not.toHaveProperty('friendlyBots') // BL-94: the team size follows the map
    expect(BOT).not.toHaveProperty('enemyBots')
    expect(BOT.primaries).toEqual(['kestrel', 'hornet', 'breaker12', 'longwatch', 'harrier', 'gannet', 'wren']) // BL-31: every hitscan primary, never the Petrel or the Hailstone
    expect([BOT.adsDistance, BOT.coverRange, BOT.coverRadius, BOT.retargetTicks]).toEqual([10, 8, 1, 30])
    expect([BOT.strafeMin, BOT.strafeMax, BOT.aimShrinkTo, BOT.aimShrinkTime]).toEqual([1, 2, 0.3, 1.5])
    expect([BOT.fireAlignDeg, BOT.burstMin, BOT.burstMax, BOT.burstPauseMin, BOT.burstPauseMax]).toEqual([2, 4, 8, 0.25, 0.6])
    expect([BOT.arriveDist, BOT.holdDist, BOT.snapHeight, BOT.stuckTicks, BOT.sidestepTicks]).toEqual([0.7, 1.5, 0.9, 20, 30])
    expect([BOT.guardLeash, BOT.guardBack, BOT.guardSide, BOT.guardReplan, BOT.guardSprintDist, BOT.guardSprintStop, BOT.guardSprintHurt]).toEqual([12, 3, 2, 30, 8, 3, 1]) // BL-91
    expect(DEATH).toEqual({ body: 2, fade: 0.5, fall: 0.35 })
    expect(ticks(DEATH.body)).toBe(120)
  })
  it('the bodyguard numbers: guardLeash 12, guardThreatTime 4, guardWatchDeg 135; guardFightRange no longer exists', () => {
    expect([BOT.guardLeash, BOT.guardThreatTime, BOT.guardWatchDeg]).toEqual([12, 4, 135])
    expect(BOT).not.toHaveProperty('guardFightRange')
  })
  it('the threat time fits inside the damage log: guardThreatTime is at most MATCH.assistWindow', () => {
    // dealDamage prunes the player's damageLog to the assist window (damage.ts), and the bodyguard's threat reads that log
    expect(BOT.guardThreatTime).toBeLessThanOrEqual(MATCH.assistWindow)
  })
  it('radarModel(...).radius equals guardReach(w) for all ten guns and for null', () => {
    const w = botWorld(arena(), { bots: false })
    const ids = Object.keys(GUNS)
    expect(ids).toHaveLength(10)
    for (const id of [...ids, null]) {
      w.state.player.weapon = id
      expect(radarModel(w.state, w.map, w.state.player.id)!.radius, String(id)).toBe(guardReach(id))
    }
  })
  it('section 4: match', () => {
    expect(MATCH).toEqual({ duration: 600, tdmKills: 50, controlScore: 200, respawn: 3, captureRadius: 4, captureTime: 5, maxTeamSize: 8, spawnSafeRange: 15, assistDamage: 20, assistWindow: 5, spawnProtect: 3 })
    expect(KILL_FEED).toEqual({ lines: 5, life: 5 })
  })
  it('BOT.upstairsHold is 20 s', () => {
    expect(BOT.upstairsHold).toBe(20) // BL-94
  })

  it('MATCH.maxTeamSize is 8', () => {
    expect(MATCH.maxTeamSize).toBe(8)
    expect(MATCH).not.toHaveProperty('teamSize')
  })
  it('MATCH.spawnProtect is 3', () => {
    expect(MATCH.spawnProtect).toBe(3)
    expect(ticks(MATCH.spawnProtect)).toBe(180)
  })
  it('section 10: streaks', () => {
    expect(STREAKS.echo).toEqual({ kills: 3, duration: 20 })
    expect(STREAKS.barrage).toEqual({ kills: 5, shells: 4, duration: 3, damage: 120, radius: 5 })
    expect(STREAKS.wasp).toEqual({ kills: 7, duration: 30, damage: 15, shotsPerSecond: 4, range: 20 })
  })
  it('section 11: XP and levels', () => {
    expect(XP).toEqual({ kill: 100, headshot: 25, assist: 50, win: 500, loss: 200, streak: 50, perLevel: 1000, maxLevel: 20 })
  })
})
