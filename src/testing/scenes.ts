// Full scenes for the render tests (BL-41, BL-88, BL-102): the world with its figures, bullet holes and first-person gun, as the game draws it.
import * as THREE from 'three'
import { longshore } from '../map/longshore'
import type { MapData } from '../map/map'
import { saltworks } from '../map/saltworks'
import { createBotBrains, spawnBots } from '../sim/bots'
import { createActor, createState, type SimEvent } from '../sim/state'
import { FEEDBACK } from '../sim/tuning'
import { createActorViews } from '../render/actors'
import { createDecals } from '../render/decals'
import { createFx, FX } from '../render/fx'
import { buildScene } from '../render/scene'
import { createViewGun } from '../render/viewgun'
import { type FigureDetail, WORLD_MATERIALS, type WorldTextures } from '../render/world'

/**
 * A set of 1 x 1 data textures in the place of the 15 files (BL-105), so a scene can be built textured without a network or a file. With `withSky`
 * the set also holds a 1 x 1 sky picture (BL-108): the scene then has the photographed sky's light and fog and the backdrop of BL-109.
 */
export function stubTextures(withSky = false): WorldTextures {
  const t = (): THREE.Texture => {
    const texture = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1)
    texture.needsUpdate = true
    return texture
  }
  const maps = Object.fromEntries(WORLD_MATERIALS.map((m) => [m, { diff: t(), nor: t(), arm: t() }]))
  return { ...maps, ...(withSky ? { sky: t() } : {}) } as unknown as WorldTextures
}

/** A set of five 1 x 1 data textures in the place of the figure detail files (BL-107), so a figure can be built with detail on without a network or a file. */
export function stubDetail(): FigureDetail {
  const t = (): THREE.Texture => {
    const texture = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1)
    texture.needsUpdate = true
    return texture
  }
  return { fab: t(), web: t(), lea: t(), poly: t(), met: t() }
}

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

/** Not in these scenes with FX off: muzzle flashes (up to 12), blasts (up to 8) and missiles, grenades, shells and the drone (up to 10); budgeted by the tests. */
export const EFFECTS_BUDGET = 12 + 8 + 10
/** With FX on the flashes, tracers, particles, casings and blasts are built and counted in the scene; missiles, grenades, shells and the drone (up to 10) are still budgeted. */
export const MISSILE_BUDGET = 10

/** A map's scene with 64 bullet holes (the maximum), the first-person gun and `figures` figures, 8 meshes each. */
export function fullScene(map: MapData, figures: number, textures: WorldTextures | null = null) {
  const { scene, boxInstances } = buildScene(map, textures)
  const state = createState(map, { mode: 'tdm', difficulty: 'regular', seed: 1 })
  if (map === saltworks) spawnBots(state, createBotBrains(1), saltworks)
  else for (let i = 0; i < figures; i++) state.bots.push(createActor(2 + i, i % 2 ? 'A' : 'B', map.spawns[i]!.pos, 0))
  const actors = createActorViews()
  actors.update(state)
  scene.add(actors.group)
  const decals = createDecals({ boxes: map.boxes })
  decals.onEvents(Array.from({ length: FEEDBACK.maxHoles + 10 }, (_, i) => ({ type: 'hit', tick: i, pos: [1, 1, 1], normal: [0, 1, 0] }) as SimEvent))
  scene.add(decals.group)
  const fx = createFx({ muzzle: () => null, boxes: map.boxes })
  scene.add(fx.group)
  if (FX.enabled) scene.add(fx.playerFlash) // a child of the camera in the game, counted here
  const viewGun = createViewGun()
  viewGun.update(state)
  scene.add(viewGun.object)
  return { map, scene, boxInstances, state, actors, decals, viewGun, fx }
}

export const saltworksScene = (textures: WorldTextures | null = null) => fullScene(saltworks, 11, textures)
export const longshoreScene = (textures: WorldTextures | null = null) => fullScene(longshore, 15, textures)
