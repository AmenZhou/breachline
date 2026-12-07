// One sim tick (BL-1, BL-R1): step(state, frames, map) -> events. Pure: no clock, no keyboard, no Math.random.
import type { MapData } from '../map/map'
import { EVENT_LOG_CAP, type InputFrame, type SimEvent, type SimState, allActors } from './state'
import { linkDeath, regenerate } from './damage'
import { checkMatchEnd, respawnAll } from './match'
import { stepMissiles } from './missiles'
import { stepMovement } from './movement'
import { tickTimers, weaponControls, weaponFire } from './weapons'

/**
 * Advances the state by one tick (1/60 s) and returns the events of that tick. Does nothing unless phase is `live`.
 * `frames` holds one InputFrame per actor id; a missing frame repeats that actor's previous frame (C5).
 * The map is static data passed in, not part of the world state.
 */
export function step(state: SimState, frames: Record<number, InputFrame>, map: MapData): SimEvent[] {
  const events: SimEvent[] = []
  if (state.phase !== 'live') return events
  state.tick += 1
  if (state.timeLeft > 0) state.timeLeft -= 1
  respawnAll(state, map, events)
  const actors = allActors(state)
  stepMissiles(state, actors, map, events) // before the actor loop: a missile launched in tick L first moves in L + 1 (BL-83)
  for (const a of actors) {
    if (!a.alive) continue
    const frame = frames[a.id] ?? a.input
    const prev = a.input.buttons
    tickTimers(a)
    weaponControls(state, a, frame, prev, events)
    stepMovement(a, frame, actors, map)
    weaponFire(state, a, frame, prev, actors, map, events)
  }
  linkDeath(state, events) // BL-91
  for (const a of actors) regenerate(state, a)
  checkMatchEnd(state, events)
  if (events.length > 0) state.events.push(...events)
  if (state.events.length > EVENT_LOG_CAP) state.events.splice(0, state.events.length - EVENT_LOG_CAP)
  return events
}
