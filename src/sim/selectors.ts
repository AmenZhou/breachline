// Pure read-only helpers for render, ui and audio (C2).
import type { MapData } from '../map/map'
import type { SimState, Team } from './state'
import { allActors } from './state'
import { ADS_ZOOM, BOT, DEATH, FEEDBACK, RADAR, SCOPE_GUNS, WORLD, guardReach, ticks } from './tuning'
import { spreadRad, zoomOf } from './weapons'

/** Floor number (1 = ground) of a height y; the slab offset is a tolerance so a body just under a floor's top counts as that floor (BL-95). */
export const floorOf = (y: number): number => Math.floor((y + WORLD.slab) / WORLD.floorHeight) + 1

const actorById = (state: SimState, id: number) => allActors(state).find((a) => a.id === id)

/** Half-angle in radians of the cone an actor's next shot falls in (BL-23). 0 for an unknown or unarmed actor. */
export const spread = (state: SimState, actorId: number): number => {
  const a = actorById(state, actorId)
  return a ? spreadRad(a) : 0
}

/** Field-of-view divisor of an actor: 1 at the hip, the gun's zoom when aimed (BL-76). */
export const adsZoom = (state: SimState, actorId: number): number => {
  const a = actorById(state, actorId)
  return a?.alive ? zoomOf(a) : 1 // a dead actor's frozen ADS must not zoom the camera
}

/** True while the actor is aimed with a scoped gun at (nearly) full zoom: the HUD draws the scope and render hides the gun model (BL-79). */
export const scopeShown = (state: SimState, actorId: number): boolean => {
  const a = actorById(state, actorId)
  return !!a && a.alive && a.ads && a.weapon !== null && SCOPE_GUNS.includes(a.weapon) && zoomOf(a) >= 0.95 * ADS_ZOOM[a.weapon]!
}

/** Gap in pixels between the crosshair centre and its ticks; it opens up with the player's spread (BL-29). */
export const crosshairGap = (state: SimState): number => FEEDBACK.crosshairBasePx + spread(state, state.player.id) * FEEDBACK.crosshairPxPerRad

/** 1 while a body lies there, then 0 to 1 over the last `fade` seconds of `body`; 0 once removed. Alive actors are 1 (BL-40). */
export function bodyAlpha(state: SimState, actorId: number): number {
  const a = actorById(state, actorId)
  if (!a) return 0
  if (a.alive) return 1
  const left = ticks(DEATH.body) - (state.tick - a.deathTick)
  return left <= 0 ? 0 : Math.min(1, left / ticks(DEATH.fade))
}

/** 0 upright .. 1 fallen over, for the fall animation (BL-40). */
export function fallProgress(state: SimState, actorId: number): number {
  const a = actorById(state, actorId)
  return !a || a.alive ? 0 : Math.min(1, (state.tick - a.deathTick) / ticks(DEATH.fall))
}

const MINIMAP_SHOT_TICKS = 120

/** Ids of the actors a viewer's minimap may draw (C7): teammates, enemies while Echo runs or just after an unsuppressed shot. */
export function visibleOnMinimap(state: SimState, viewerId: number): number[] {
  const actors = allActors(state)
  const viewer = actors.find((a) => a.id === viewerId)
  if (!viewer) return []
  return actors
    .filter((a) => {
      if (a.id === viewerId || !a.alive) return false
      if (a.team === viewer.team) return true
      if (state.tick < state.echoUntilTick[viewer.team]) return true
      return a.lastShotTick > 0 && !a.lastShotSuppressed && state.tick - a.lastShotTick <= MINIMAP_SHOT_TICKS
    })
    .map((a) => a.id)
}

/** Display name (C9): the player is "You"; team A bots are Meridian-2..N and team B bots Ashfall-1..N (N up to 8 on Longshore), in spawn order. */
export function actorName(state: SimState, actorId: number): string {
  if (actorId === state.player.id) return 'You'
  const bot = state.bots.find((b) => b.id === actorId)
  if (!bot) return `#${actorId}`
  if (bot.guardOf !== null) return 'Bodyguard'
  const slot = state.bots.filter((b) => b.team === bot.team).indexOf(bot)
  return bot.team === 'A' ? `${BOT.nameA}-${slot + 2}` : `${BOT.nameB}-${slot + 1}`
}

/** Game clock for the HUD: `m:ss` of the time left, rounded up to whole seconds (10:00 at tick 0, 9:59 at tick 60). */
export function clockText(timeLeft: number): string {
  const s = Math.ceil(timeLeft / ticks(1))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Result for the player's team (A) from the score: win, loss or draw (the same rule as `match_end`). */
export function resultOf(score: { A: number; B: number }): 'win' | 'loss' | 'draw' {
  return score.A > score.B ? 'win' : score.B > score.A ? 'loss' : 'draw'
}

export interface MapBoxDot {
  id: number
  team: Team
  x: number
  z: number
  floor: number
  label: string | null
  kind: 'self' | 'mate' | 'enemy' | 'guard'
  yaw: number
}
export interface MapBoxModel {
  boxes: { x0: number; z0: number; x1: number; z1: number; top: number; material: string }[]
  dots: MapBoxDot[]
  playerFloor: number
  floorLabel: string
}

/** Top view of the whole battlefield (BL-95): footprints ascending by top, one dot per living fighter at its exact position. */
const boxListCache = new WeakMap<MapData, MapBoxModel['boxes']>() // the map is static data, so the sorted list is built once per map
function sortedBoxes(map: MapData): MapBoxModel['boxes'] {
  let list = boxListCache.get(map)
  if (!list) boxListCache.set(map, (list = map.boxes.map((b) => ({ x0: b.min[0], z0: b.min[2], x1: b.max[0], z1: b.max[2], top: b.max[1], material: b.material })).sort((a, b) => a.top - b.top)))
  return list
}

export function mapBoxModel(state: SimState, map: MapData): MapBoxModel {
  const player = state.player
  const boxes = sortedBoxes(map)
  const dots = allActors(state)
    .filter((a) => a.alive)
    .map((a): MapBoxDot => {
      const floor = floorOf(a.pos[1])
      return {
        id: a.id,
        team: a.team,
        x: a.pos[0],
        z: a.pos[2],
        floor,
        label: floor >= 2 ? String(floor) : null,
        kind: a.id === player.id ? 'self' : a.team !== player.team ? 'enemy' : a.guardOf !== null ? 'guard' : 'mate',
        yaw: a.yaw,
      }
    })
  const playerFloor = floorOf(player.pos[1])
  return { boxes, dots, playerFloor, floorLabel: `Floor ${playerFloor}` }
}

export interface RadarBlip {
  id: number
  team: Team
  bearing: number
  dist: number
  floor: number
  exact: boolean
  sameFloor: boolean
}
export interface RadarModel {
  radius: number
  blips: RadarBlip[]
  walls: { corners: [number, number][] }[]
}

const wallCache = new WeakMap<MapData, [number, number, number, number][]>()
/** The footprints [x0, z0, x1, z1] of the boxes the radar draws as walls (BL-96): tall, thick, not glass, not part of a stair flight. Once per map. */
function wallBoxes(map: MapData): [number, number, number, number][] {
  let list = wallCache.get(map)
  if (!list) {
    const flights = (map.buildings ?? []).flatMap((b) => b.flights)
    list = []
    for (const b of map.boxes) {
      const [x0, y0, z0] = b.min
      const [x1, y1, z1] = b.max
      if (y1 < RADAR.wallTop || y1 - y0 < RADAR.wallThick || b.material === 'glass') continue
      if (flights.some((f) => x0 >= f.x0 && x1 <= f.x1 && z0 >= f.z0 && z1 <= f.z1)) continue
      list.push([x0, z0, x1, z1])
    }
    wallCache.set(map, list)
  }
  return list
}

/** Radar of the held gun's range (BL-96), turning with `yaw`; null for a dead viewer. Enemy blips snap to 3 m cell centres unless Echo Ping runs (BL-59). */
export function radarModel(state: SimState, map: MapData, viewerId: number): RadarModel | null {
  const viewer = actorById(state, viewerId)
  if (!viewer || !viewer.alive) return null
  const radius = guardReach(viewer.weapon)
  const [vx, vy, vz] = viewer.pos
  const sin = Math.sin(viewer.yaw)
  const cos = Math.cos(viewer.yaw)
  const echo = state.tick < state.echoUntilTick[viewer.team]
  const snap = (v: number): number => (Math.floor(v / RADAR.cell) + 0.5) * RADAR.cell
  const blips: RadarBlip[] = []
  for (const a of allActors(state)) {
    if (a.id === viewerId || !a.alive || Math.hypot(a.pos[0] - vx, a.pos[1] - vy, a.pos[2] - vz) > radius) continue
    const mate = a.team === viewer.team
    const exact = mate || echo
    const dx = (exact ? a.pos[0] : snap(a.pos[0])) - vx
    const dz = (exact ? a.pos[2] : snap(a.pos[2])) - vz
    const bearing = ((Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos) * 180) / Math.PI + 360) % 360
    const floor = floorOf(a.pos[1])
    blips.push({ id: a.id, team: a.team, bearing, dist: Math.hypot(dx, dz), floor, exact, sameFloor: floor === floorOf(vy) })
  }
  const walls: RadarModel['walls'] = []
  for (const [x0, z0, x1, z1] of wallBoxes(map)) {
    if (x1 < vx - radius || x0 > vx + radius || z1 < vz - radius || z0 > vz + radius) continue
    // offsets from the viewer: x to the right, z = -forward, so +forward is drawn up
    walls.push({
      corners: ([[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as [number, number][]).map(([x, z]): [number, number] => {
        const dx = x - vx
        const dz = z - vz
        return [dx * cos - dz * sin, dx * sin + dz * cos]
      }),
    })
  }
  return { radius, blips, walls }
}
