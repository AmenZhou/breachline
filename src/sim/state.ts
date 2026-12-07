// World state as plain data (BL-R5, BL-R6): numeric ids, JSON-serialisable, no classes or functions.
import type { MapData, Vec3 } from '../map/map'
import { ATTACHMENTS, GUNS, HEALTH, MATCH, ticks } from './tuning'

export type Team = 'A' | 'B'
export type Stance = 'stand' | 'crouch' | 'slide' | 'air'
export type Phase = 'menu' | 'loadout' | 'live' | 'paused' | 'ended'
export type Mode = 'tdm' | 'control'
export type Difficulty = 'recruit' | 'regular' | 'veteran'

/** Bit positions of the held-keys mask (C5). Tab and Esc are UI-only and have no bit. */
export const BUTTONS = {
  fire: 0,
  ads: 1,
  sprintToggle: 2,
  crouch: 3,
  jump: 4,
  reload: 5,
  grenade: 6,
  weapon1: 7,
  weapon2: 8,
  reward3: 9,
  reward4: 10,
  reward5: 11,
  weapon3: 12,
} as const
export type ButtonName = keyof typeof BUTTONS
export const BUTTON_NAMES = Object.keys(BUTTONS) as ButtonName[]
export const buttonMask = (name: ButtonName): number => 1 << BUTTONS[name]

export interface InputFrame {
  id: number
  seq: number
  buttons: number
  moveX: number
  moveZ: number
  yaw: number
  pitch: number
}

/** Events the sim emits (C6). Only the fields of the event's row are present. */
export interface SimEvent {
  type: 'shot' | 'hit' | 'kill' | 'spawn' | 'streak' | 'explosion' | 'shell' | 'reload' | 'match_end' | 'capture'
  tick: number
  actorId?: number
  ownerId?: number
  targetId?: number
  pos?: Vec3
  normal?: Vec3
  weapon?: string
  zone?: 'head' | 'body' | 'limb'
  damage?: number
  suppressed?: boolean
  used?: boolean
  done?: boolean
  winner?: 'A' | 'B' | 'draw'
  scores?: { A: number; B: number }
  point?: 'A' | 'B' | 'C'
  team?: Team
}

/** One soldier: the player or a bot. Fields below the line are movement bookkeeping. */
export interface Actor {
  id: number
  team: Team
  pos: Vec3 // feet
  vel: Vec3
  yaw: number // input values
  pitch: number
  aimYaw: number // include recoil
  aimPitch: number
  hp: number
  alive: boolean
  weapon: string | null // null before M1
  attachment: string | null
  mag: number
  stance: Stance
  sprinting: boolean
  ads: boolean
  recoil: { yaw: number; pitch: number }
  streak: number
  rewards: string[]
  grenades: number
  kills: number
  deaths: number
  assists: number
  lastShotTick: number
  lastShotSuppressed: boolean
  // ---- movement bookkeeping
  grounded: boolean
  slideTicks: number
  slideCooldown: number // ticks left
  slideDir: [number, number]
  fireLock: number // ticks until a shot is allowed
  switchLock: number // ticks of weapon switch left (M1)
  reloading: boolean
  reloadTicks: number // ticks left of the reload
  loadout: { primary: string; primary2: string | null; secondary: string } | null // slots 0, 1, 2 (BL-90)
  slot: 0 | 1 | 2 // the slot in hand
  mags: [number, number, number] // magazine of each stowed gun by slot; `mag` is the one in hand, so mags[slot] is not used
  instantRefill: boolean // an empty magazine refills in the same tick; true for the human player only (BL-16)
  adsT: number // 0 hip .. 1 fully aimed: the ADS interpolation (C4)
  triggerArmed: boolean // a semi-auto press waiting for the lock to end
  burst: number // consecutive shots, the index into the recoil pattern
  lastDamageTick: number // for health regeneration (BL-21)
  deathTick: number // tick of the last death (respawn timer, body fade; BL-31, BL-40)
  damageLog: { from: number; tick: number; amount: number }[] // damage taken in the last assist window, for assists (BL-45)
  protectedUntil: number // no bullet or blast damage while state.tick < this; set by `respawn` (BL-43, BL-44); 0 = none
  guardOf: number | null // the player's id for the bodyguard, null for everyone else (BL-91)
  input: InputFrame // the last frame used; missing frames repeat it (C5)
}

export interface SimState {
  tick: number
  phase: Phase
  mode: Mode
  difficulty: Difficulty
  seed: number
  mapId: string // `map.id` at `createState` (BL-97, C7), so a replay and a log say which map it ran on
  rng: number // gun RNG state, a plain number (BL-R2)
  score: { A: number; B: number }
  timeLeft: number // ticks
  player: Actor
  bots: Actor[]
  projectiles: { id: number; kind: 'frag' | 'shell' | 'missile'; ownerId: number; pos: Vec3; vel: Vec3; fuseTicks: number }[]
  drones: { id: number; ownerId: number; pos: Vec3; endTick: number }[]
  echoUntilTick: { A: number; B: number }
  points: { id: 'A' | 'B' | 'C'; owner: Team | null; capturingTeam: Team | null; progress: number; contested: boolean }[]
  events: SimEvent[] // debug log: the last 256 events
  nextId: number
  bodyguard: { primary: string; secondary: string } | null // the picks for actor 2, whom `spawnBots` tags; null: no bodyguard (BL-91)
}

export const PLAYER_ID = 1

/** BL-94: players per team on a map: the smaller of `MATCH.maxTeamSize` and the spawns of either team (Saltworks 6, Longshore 8). */
export const teamSize = (map: MapData): number =>
  Math.min(MATCH.maxTeamSize, map.spawns.filter((s) => s.team === 'A').length, map.spawns.filter((s) => s.team === 'B').length)
export const EVENT_LOG_CAP = 256

export function emptyFrame(id: number, yaw = 0): InputFrame {
  return { id, seq: 0, buttons: 0, moveX: 0, moveZ: 0, yaw, pitch: 0 }
}

export function createActor(id: number, team: Team, pos: Vec3, yaw: number): Actor {
  return {
    id,
    team,
    pos: [...pos],
    vel: [0, 0, 0],
    yaw,
    pitch: 0,
    aimYaw: yaw,
    aimPitch: 0,
    hp: HEALTH.max,
    alive: true,
    weapon: null,
    attachment: null,
    mag: 0,
    stance: 'stand',
    sprinting: false,
    ads: false,
    recoil: { yaw: 0, pitch: 0 },
    streak: 0,
    rewards: [],
    grenades: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    lastShotTick: 0,
    lastShotSuppressed: false,
    grounded: true,
    slideTicks: 0,
    slideCooldown: 0,
    slideDir: [0, 0],
    fireLock: 0,
    switchLock: 0,
    reloading: false,
    reloadTicks: 0,
    loadout: null,
    slot: 0,
    mags: [0, 0, 0],
    instantRefill: false,
    adsT: 0,
    triggerArmed: false,
    burst: 0,
    lastDamageTick: 0,
    deathTick: 0,
    damageLog: [],
    protectedUntil: 0,
    guardOf: null,
    input: emptyFrame(id, yaw),
  }
}

/** Magazine size of `gun` for this actor: Extended mag (+50%, rounded down, C11) applies to the primary only. */
export const magFor = (a: Actor, gun: string): number => {
  const mag = GUNS[gun]!.mag
  return a.attachment === 'extmag' && a.loadout?.primary === gun ? Math.floor(mag * ATTACHMENTS.extmagMag) : mag
}

/** The gun of a slot, or null when the slot is empty. */
export const slotGun = (a: Actor, slot: number): string | null =>
  a.loadout ? [a.loadout.primary, a.loadout.primary2, a.loadout.secondary][slot] ?? null : null

/** Gives an actor its guns (BL-90), slot 1 in hand, every magazine full. `primary2` is null for a bot. */
export function equip(a: Actor, primary: string, secondary: string, primary2: string | null = null): void {
  a.loadout = { primary, primary2, secondary }
  a.slot = 0
  a.weapon = primary
  a.mag = magFor(a, primary)
  a.mags = [0, primary2 ? magFor(a, primary2) : 0, magFor(a, secondary)]
}

export interface StartOptions {
  mode: Mode
  difficulty: Difficulty
  seed: number
  /** The player's guns (BL-57, BL-90); Kestrel, Hornet and P-10 when absent, so a match is a function of (map, options, frames). */
  loadout?: { primary: string; secondary: string; primary2?: string | null }
  /** The guns of the player's bodyguard (BL-91); null or absent: no bodyguard, so every existing call is unaffected. */
  bodyguard?: { primary: string; secondary: string } | null
}

/** A fresh match state: the player on the first team A spawn (C9: the player is Meridian slot 1). */
export function createState(map: MapData, opts: StartOptions, phase: Phase = 'live'): SimState {
  const spawn = map.spawns.find((s) => s.team === 'A')
  if (!spawn) throw new Error('map has no team A spawn')
  const player = createActor(PLAYER_ID, 'A', spawn.pos, spawn.yaw)
  const primary = opts.loadout?.primary ?? 'kestrel'
  const primary2 = opts.loadout?.primary2 !== undefined ? opts.loadout.primary2 : primary === 'hornet' ? 'kestrel' : 'hornet'
  equip(player, primary, opts.loadout?.secondary ?? 'p10', primary2)
  player.instantRefill = true
  return {
    tick: 0,
    phase,
    mode: opts.mode,
    difficulty: opts.difficulty,
    seed: opts.seed,
    mapId: map.id,
    rng: opts.seed >>> 0,
    score: { A: 0, B: 0 },
    timeLeft: ticks(MATCH.duration),
    player,
    bots: [],
    projectiles: [],
    drones: [],
    echoUntilTick: { A: 0, B: 0 },
    points: [],
    events: [],
    nextId: PLAYER_ID + 1,
    bodyguard: opts.bodyguard
      ? { primary: hitscan(opts.bodyguard.primary) ? opts.bodyguard.primary : 'kestrel', secondary: hitscan(opts.bodyguard.secondary) ? opts.bodyguard.secondary : 'p10' } // a pick the bot brain cannot use falls back (BL-91)
      : null,
  }
}

/** A gun that exists and is not the missile launcher: the bot brain cannot aim a missile. */
const hitscan = (id: string): boolean => Object.hasOwn(GUNS, id) && !GUNS[id]!.missile

/** Seeded RNG (mulberry32) whose whole state is the number `rng` in the state object. Returns [0, 1). */
export function random(holder: { rng: number }): number {
  holder.rng = (holder.rng + 0x6d2b79f5) >>> 0
  let t = holder.rng
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export const allActors = (s: SimState): Actor[] => [s.player, ...s.bots]
