// Every tunable number of the game (BL-4, C2). Pinned as literals by tuning.test.ts.
// Durations are in seconds; the sim converts with ticks() (C1).

export const TICK_RATE = 60
/** Cost of one sim step in the loop accumulator, which holds microseconds x 60 (C1). */
export const STEP_COST = 1_000_000
export const MAX_STEPS_PER_FRAME = 5
export const DT = 1 / TICK_RATE

/** Seconds to ticks (C1). */
export const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE)

// DESIGN.md section 6, C3, C4
export const MOVE = {
  walk: 4.5,
  sprint: 6.5,
  crouch: 2.2,
  adsWalk: 2.7,
  groundAccel: 40,
  groundDecel: 50,
  airAccelFactor: 0.3,
  slideMinSpeed: 6,
  slideStartSpeed: 8.0,
  slideEndSpeed: 2.2,
  slideDuration: 0.6,
  slideCooldown: 1,
  sprintFireDelay: 0.15,
  jumpSpeed: 6.32,
  gravity: 20,
  stepUp: 0.35,
  maxPitch: 1.5,
} as const

export const BODY = {
  width: 0.6,
  standHeight: 1.8,
  crouchHeight: 1.2,
  eyeStand: 1.65,
  eyeCrouch: 1.05,
  headZone: 0.25,
  limbZoneStand: 0.9,
} as const

// DESIGN.md section 7 (used from M1)
export const HEALTH = { max: 100, regenDelay: 4, regenFull: 2 } as const
/** Health bar cues (BL-77): below `lowHp` the bar is marked low; damage and regeneration classes last `cueSec`. */
export const HEALTH_BAR = { lowHp: 35, cueSec: 0.3 } as const
export const ZONE_MULTIPLIER = { head: 1.5, headSniper: 2, body: 1.0, limb: 0.85 } as const

export interface GunSpec {
  damageNear: number
  damageFar: number
  rangeNear: number
  rangeFar: number
  rpm: number // 0 = semi-auto
  mag: number
  reload: number
  ads: number // seconds
  pellets?: number
  coneDeg?: number // pellet cone, FULL angle in degrees (BL-53)
  missile?: boolean // fires a missile, not a ray (BL-83); loops over the hitscan guns skip it
}
export const GUNS: Record<string, GunSpec> = {
  kestrel: { damageNear: 30, damageFar: 22, rangeNear: 25, rangeFar: 45, rpm: 750, mag: 30, reload: 2.2, ads: 0.25 },
  hornet: { damageNear: 25, damageFar: 16, rangeNear: 12, rangeFar: 25, rpm: 900, mag: 32, reload: 1.9, ads: 0.18 },
  breaker12: { damageNear: 18, damageFar: 8, rangeNear: 6, rangeFar: 12, rpm: 70, mag: 6, reload: 0.5, ads: 0.22, pellets: 8, coneDeg: 6 },
  longwatch: { damageNear: 100, damageFar: 100, rangeNear: 0, rangeFar: 0, rpm: 45, mag: 5, reload: 3.0, ads: 0.45 },
  p10: { damageNear: 34, damageFar: 25, rangeNear: 10, rangeFar: 20, rpm: 0, mag: 12, reload: 1.4, ads: 0.15 },
  harrier: { damageNear: 48, damageFar: 40, rangeNear: 30, rangeFar: 60, rpm: 300, mag: 15, reload: 2.4, ads: 0.3 },
  gannet: { damageNear: 28, damageFar: 21, rangeNear: 20, rangeFar: 40, rpm: 500, mag: 60, reload: 4.2, ads: 0.35 },
  wren: { damageNear: 26, damageFar: 16, rangeNear: 15, rangeFar: 30, rpm: 620, mag: 20, reload: 1.6, ads: 0.12 },
  // One-hit machine gun, not in the bots' random pool (BL-89, BL-31); the bodyguard may carry it (BL-91). 120 flat: body 120, head 180, limb 102, all over 100 hp.
  hailstone: { damageNear: 120, damageFar: 120, rangeNear: 40, rangeFar: 80, rpm: 900, mag: 100, reload: 3.0, ads: 0.25 },
  // The launcher: its missile and blast rules are in missiles.ts and damage.ts (BL-83, BL-84).
  petrel: { damageNear: 200, damageFar: 0, rangeNear: 0, rangeFar: 7, rpm: 18, mag: 2, reload: 3.0, ads: 0.35, missile: true },
}

/** Radar constants (BL-96); `guardReach` below is the radar's range, shared with the bodyguard's reach (BL-101). */
export const RADAR = { cell: 3, defaultRange: 20, minRange: 20, maxRange: 80, wallTop: 1.5, wallThick: 0.5 }

/** Radar range of a held gun (BL-96) and the bodyguard's reach (BL-101): `rangeFar` clamped to 20..80 m, 80 for 0, 20 for no gun or an unknown id. */
export function guardReach(weapon: string | null): number {
  const far = weapon === null ? undefined : GUNS[weapon]?.rangeFar
  return far === undefined ? RADAR.defaultRange : far === 0 ? RADAR.maxRange : Math.min(RADAR.maxRange, Math.max(RADAR.minRange, far))
}

/** Display names for the kill feed (BL-46, BL-81). */
export const GUN_NAMES: Record<string, string> = {
  kestrel: 'Kestrel', hornet: 'Hornet', breaker12: 'Breaker-12', longwatch: 'Longwatch', p10: 'P-10',
  harrier: 'Harrier', gannet: 'Gannet', wren: 'Wren', petrel: 'Petrel', hailstone: 'Hailstone',
}
/** A semi-auto gun (rpm 0) may fire again after this many seconds (BL-18, default). */
export const SEMI_MIN_INTERVAL = 0.15
/** Weapon switch: `player.weapon` changes at the press and fire is locked for this long (C4). */
export const SWITCH_TIME = 0.4
/** Ticks between two shots of a gun. */
export const fireInterval = (g: GunSpec): number => (g.rpm > 0 ? Math.round(3600 / g.rpm) : ticks(SEMI_MIN_INTERVAL))

/** ADS zoom divisor of the field of view (BL-76). */
export const ADS_ZOOM: Record<string, number> = { kestrel: 2, hornet: 1.8, breaker12: 1.5, longwatch: 6, p10: 1.5, harrier: 3, gannet: 2, wren: 1.6, petrel: 1.5, hailstone: 1.8 }

/** Guns that show the scope overlay when fully aimed (BL-79). */
export const SCOPE_GUNS: readonly string[] = ['longwatch', 'harrier']

// Spread: half-angle of the hip cone in degrees (BL-23). Builder-proposed defaults; the owner judges the feel at PLAYTEST.
export const SPREAD = {
  hipDeg: { kestrel: 1.5, hornet: 1.8, breaker12: 2.4, longwatch: 3.0, p10: 1.1, harrier: 2.2, gannet: 2.8, wren: 1.6, petrel: 1.0, hailstone: 2.0 } as Record<string, number>,
  adsFactor: 0.03, // ADS spread is this share of the hip spread (under 10%)
  airFactor: 3, // shots fired in the air spread 3x wider (DESIGN.md section 6)
} as const

// Recoil (BL-22): a fixed pattern of [yaw, pitch] kicks in degrees per consecutive shot (yaw positive = left, pitch positive = up)
// plus a seeded wobble of at most +-wobbleDeg on each axis. Builder-proposed defaults; the owner judges the feel at PLAYTEST.
export const RECOIL = {
  guns: {
    kestrel: {
      wobbleDeg: 0.04,
      pattern: [[0, 0.28], [0.035, 0.28], [-0.035, 0.266], [0.07, 0.252], [0.105, 0.238], [0.07, 0.224], [-0.07, 0.21], [-0.14, 0.21], [-0.105, 0.196], [0.07, 0.196]],
    },
    hornet: { wobbleDeg: 0.05, pattern: [[0.02, 0.2]] },
    breaker12: { wobbleDeg: 0.07, pattern: [[0, 2]] },
    longwatch: { wobbleDeg: 0.06, pattern: [[0, 1.7]] },
    p10: { wobbleDeg: 0.06, pattern: [[0, 0.8]] },
    harrier: { wobbleDeg: 0.05, pattern: [[0, 0.5]] },
    gannet: { wobbleDeg: 0.05, pattern: [[0, 0.2]] },
    wren: { wobbleDeg: 0.04, pattern: [[0, 0.18]] },
    petrel: { wobbleDeg: 0.06, pattern: [[0, 2.0]] },
    hailstone: { wobbleDeg: 0.05, pattern: [[0, 0.25]] },
  } as Record<string, { wobbleDeg: number; pattern: [number, number][] }>,
  recoverDegPerSec: 10, // recovery toward 0 when not firing
  resetDelay: 0.3, // seconds without a shot before the pattern starts again
} as const

// Feedback (BL-25 to BL-29): durations in seconds, camera kick and crosshair numbers. Render and HUD read these only.
export const FEEDBACK = {
  hitmarker: 0.15,
  killmarker: 0.35,
  arc: 1.0, // damage arcs last 1.0 s and fade out (BL-26)
  muzzleFlash: 0.05,
  maxHoles: 64, // bullet holes (BL-28)
  kickPitchDeg: 0.6, // render-only camera kick per shot
  kickRecoverPerSec: 14,
  reducedShakeScale: 0.25, // the reduced-shake setting scales only the kick (BL-73)
  crosshairBasePx: 4,
  crosshairPxPerRad: 400,
} as const

export const FRAG = { damageNear: 150, damageFar: 0, radius: 6, fuse: 2.5 } as const
/** Petrel missile (BL-83, BL-84): speed in m/s, fuse in ticks, muzzle distance in front of the eye, blast back-off along the path, owner's share of blast damage. */
export const MISSILE = { speed: 30, fuseTicks: 300, muzzle: 0.5, backOff: 0.1, selfScale: 0.5 } as const
export const ATTACHMENTS = { extmagMag: 1.5, extmagAds: 1.15, suppressorRange: 0.85, foregripRecoil: 0.8, foregripAds: 1.1 } as const

// DESIGN.md section 8
export const BOT = {
  viewCone: 110,
  hearRange: 40,
  retreatHp: 35,
  seekTime: 5,
  loseSightTicks: 180, // BL-32: ENGAGE goes on this long (3 s) with no enemy in sight before it goes to SEEK (owner 2026-12-07)
  // M2 builder defaults (BL-31 to BL-39, C9); the owner judges the feel at PLAYTEST.
  primaries: ['kestrel', 'hornet', 'breaker12', 'longwatch', 'harrier', 'gannet', 'wren'] as readonly string[], // every hitscan primary, never the Petrel (BL-31, BL-82)
  secondary: 'p10',
  nameA: 'Meridian',
  nameB: 'Ashfall',
  adsDistance: 10, // a bot aims down sights beyond this many metres
  coverRange: 8, // ENGAGE moves to a cover point within this many metres
  coverRadius: 1, // "in cover" = within this many metres of a cover point
  retargetTicks: 30, // ENGAGE re-picks the nearest visible enemy this often
  strafeMin: 1, // seconds before the strafe direction may switch
  strafeMax: 2,
  aimShrinkTo: 0.3, // aim error shrinks linearly to this share of its start...
  aimShrinkTime: 1.5, // ...over this many seconds of continuous tracking
  fireAlignDeg: 2, // a bot fires only when its aim is this close to the (error-shifted) target direction
  burstMin: 4, // shots per burst
  burstMax: 8,
  burstPauseMin: 0.25, // seconds between bursts
  burstPauseMax: 0.6,
  arriveDist: 0.7, // a waypoint counts as reached within this many metres
  holdDist: 1.5, // SEEK and ROAM goals count as reached within this many metres
  snapHeight: 0.9, // height of the sight line used by the waypoint snap rule (C8): an actor's or a waypoint's mid-body
  stuckTicks: 20, // ticks without moving before a bot jumps, re-plans and flips its strafe
  sidestepTicks: 30, // ticks after that a bot turns its walk direction a quarter turn to the right (BL-33)
  guardLeash: 12, // the bodyguard fights only within this many metres of the player and heads back when farther (BL-91)
  guardThreatTime: 4, // seconds a hit on the player makes his shooter the bodyguard's threat (BL-101)
  guardWatchDeg: 135, // while the player stands still he looks this many degrees off the player's yaw, to the back (BL-101)
  guardBack: 3, // his guard spot: this many metres behind the player's facing...
  guardSide: 2, // ...and this many to the right
  guardReplan: 30, // ticks between re-plans of the guard spot
  guardSprintDist: 8, // he starts a catch-up sprint when this far from his guard spot (BL-91)
  guardSprintStop: 3, // ...and stops within this many metres of it
  guardSprintHurt: 1, // ...but not for this many seconds after taking damage
  upstairsHold: 20, // an upstairs bot holds an upper-floor cover point this many seconds (BL-94)
  difficulty: {
    recruit: { reaction: 0.6, aimErrorDeg: 6, turnRateDeg: 90 },
    regular: { reaction: 0.35, aimErrorDeg: 3.5, turnRateDeg: 180 },
    veteran: { reaction: 0.2, aimErrorDeg: 1.5, turnRateDeg: 300 },
  },
} as const

/** Storey geometry (BL-92, BL-93, BL-95): a floor is 3.4 m high and its slab is 0.2 m thick. */
export const WORLD = { floorHeight: 3.4, slab: 0.2 } as const

// DESIGN.md section 4
export const MATCH = {
  duration: 600,
  tdmKills: 50,
  controlScore: 200,
  respawn: 3,
  captureRadius: 4,
  captureTime: 5,
  maxTeamSize: 8, // BL-94: the cap; a map's team size is min(this, spawns per team), `teamSize(map)` in state.ts
  spawnSafeRange: 15, // BL-44: no spawn within this many metres of a visible enemy
  assistDamage: 20, // BL-45: damage that earns an assist ...
  assistWindow: 5, // ... when dealt in the seconds before the kill
  spawnProtect: 3, // BL-43, BL-44: seconds a respawned actor takes no bullet or blast damage
} as const

// BL-46: the kill feed keeps the last 5 kills and each line fades out after 5 s.
export const KILL_FEED = { lines: 5, life: 5 } as const

/** A dead soldier falls, stays visible for `body` seconds in all and fades during the last `fade` seconds (BL-40). */
export const DEATH = { body: 2, fade: 0.5, fall: 0.35 } as const

// DESIGN.md section 10
export const STREAKS = {
  echo: { kills: 3, duration: 20 },
  barrage: { kills: 5, shells: 4, duration: 3, damage: 120, radius: 5 },
  wasp: { kills: 7, duration: 30, damage: 15, shotsPerSecond: 4, range: 20 },
} as const

// DESIGN.md section 11
export const XP = { kill: 100, headshot: 25, assist: 50, win: 500, loss: 200, streak: 50, perLevel: 1000, maxLevel: 20 } as const
