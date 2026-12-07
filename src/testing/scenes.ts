// Full scenes for the render tests (BL-41, BL-88, BL-102): the world with its figures, bullet holes and first-person gun, as the game draws it.
import type * as THREE from 'three'
import { longshore } from '../map/longshore'
import type { MapData } from '../map/map'
import { saltworks } from '../map/saltworks'
import { createBotBrains, spawnBots } from '../sim/bots'
import { createActor, createState, type SimEvent } from '../sim/state'
import { FEEDBACK } from '../sim/tuning'
import { createActorViews } from '../render/actors'
import { createDecals } from '../render/decals'
import { buildScene } from '../render/scene'
import { createViewGun } from '../render/viewgun'

/** Draw calls the BL-88 way: visible Mesh and InstancedMesh objects (main pass) plus the visible ones that cast shadows (shadow pass); not renderer.info. */
export function tally(scene: THREE.Scene): { main: number; shadow: number } {
  let main = 0
  let shadow = 0
  scene.traverseVisible((o) => {
    if (!(o as THREE.Mesh).isMesh) return
    main++
    if (o.castShadow) shadow++
  })
  return { main, shadow }
}

/** Not in these scenes: muzzle flashes (up to 12), blasts (up to 8) and missiles, grenades, shells and the drone (up to 10); budgeted by the tests. */
export const EFFECTS_BUDGET = 12 + 8 + 10

/** A map's scene with 64 bullet holes (the maximum), the first-person gun and `figures` figures, 8 meshes each. */
export function fullScene(map: MapData, figures: number) {
  const { scene, boxInstances } = buildScene(map)
  const state = createState(map, { mode: 'tdm', difficulty: 'regular', seed: 1 })
  if (map === saltworks) spawnBots(state, createBotBrains(1), saltworks)
  else for (let i = 0; i < figures; i++) state.bots.push(createActor(2 + i, i % 2 ? 'A' : 'B', map.spawns[i]!.pos, 0))
  const actors = createActorViews()
  actors.update(state)
  scene.add(actors.group)
  const decals = createDecals()
  decals.onEvents(Array.from({ length: FEEDBACK.maxHoles + 10 }, () => ({ type: 'hit', tick: 0, pos: [1, 1, 1], normal: [0, 1, 0] }) as SimEvent))
  scene.add(decals.group)
  const viewGun = createViewGun()
  viewGun.update(state)
  scene.add(viewGun.object)
  return { map, scene, boxInstances, state, actors, decals, viewGun }
}

export const saltworksScene = () => fullScene(saltworks, 11)
export const longshoreScene = () => fullScene(longshore, 15)
