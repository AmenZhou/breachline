// WebGL glue: draws the scene from the camera pose. Thin on purpose; the logic is in scene.ts, camera.ts and decals.ts.
import * as THREE from 'three'
import type { MapData } from '../map/map'
import type { Settings } from '../settings'
import { adsZoom } from '../sim/selectors'
import type { SimEvent, SimState } from '../sim/state'
import { createActorViews } from './actors'
import { applyCamera, cameraPose, decayKick, fovOf, makeFeel, onKickEvents, type Kick } from './camera'
import { createDecals } from './decals'
import { createEffects } from './effects'
import { applyRendererLook } from './look'
import { createFx, fitPlayerFlash, FX } from './fx'
import { createFootfall } from './motion'
import { buildScene, followCamera, precompileScene } from './scene'
import { figureEnvironment } from './surface'
import { createViewGun } from './viewgun'
import { FIGURE_DETAIL, type FigureDetail, figureDetailList, WORLD, type WorldTextures, worldSky, worldTextureList, worldTexturesComplete } from './world'

export interface Renderer {
  canvas: HTMLCanvasElement
  /** Draws one frame. `events` are those since the last frame (bullet holes, camera kick); `dtSeconds` is the frame time. */
  render(state: SimState, events: SimEvent[], dtSeconds: number): void
  resize(): void
  /** The WebGL renderer and the scene, for the browser test (`info.programs`, the shadow map); the game does not use them. */
  three: THREE.WebGLRenderer
  scene: THREE.Scene
}

/**
 * `textures` is the set of BL-105 (`loadWorldTextures`); null or absent, or `WORLD.enabled` false, gives BL-102's look. Its 27 files, the sky, the contact
 * grid and the decal atlas are uploaded once here, before the precompile, and again after a lost context, so no upload and no compile happens during play.
 * `detail` is the set of BL-107's five figure normal maps (`loadFigureDetail`); null or absent, or `FIGURE_DETAIL.enabled` false, draws the figures without bumps.
 */
export function createRenderer(container: HTMLElement, map: MapData, settings: Settings, textures: WorldTextures | null = null, detailSet: FigureDetail | null = null): Renderer {
  const detail = FIGURE_DETAIL.enabled ? detailSet : null
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  applyRendererLook(renderer)
  const sky = worldSky(textures) // BL-108: the sky picture, or null for BL-102's gradient
  const envMap = figureEnvironment(renderer, false, sky) // the sky sheen of the figure and gun materials (BL-104), baked from the same sky shader; scene.environment stays null
  container.appendChild(renderer.domElement)
  const { scene, contactTexture, decalAtlas } = buildScene(map, textures)
  // 27 world files and the sky, the contact grid, the decal atlas and the 4 figure files (the fifth figure file is one of the 15, so it is uploaded once)
  const decals = createDecals({ boxes: map.boxes })
  scene.add(decals.group)
  const actors = createActorViews(envMap, detail)
  scene.add(actors.group)
  const fx = createFx({ muzzle: (id, out) => actors.muzzleWorld(id, out), boxes: map.boxes })
  scene.add(fx.group)
  const uploads = new Set<THREE.Texture>([...(worldTexturesComplete(textures) && WORLD.enabled ? [...worldTextureList(textures), ...(contactTexture ? [contactTexture] : []), ...(decalAtlas ? [decalAtlas] : [])] : []), ...(detail ? figureDetailList(detail) : []), ...actors.uploads, ...decals.uploads, ...fx.uploads])
  const uploadTextures = (): void => uploads.forEach((t) => renderer.initTexture(t))
  const effects = createEffects()
  scene.add(effects.group)
  const kick: Kick = { pitch: 0 }
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 300)
  const footfall = createFootfall() // the player's own footfall phase, shared by the camera bob and the gun's bob (BL-114, BL-116)
  const feel = makeFeel(settings, footfall)
  const viewGun = createViewGun(envMap, detail, { boxes: map.boxes, settings, footfall })
  // After a restore three.js builds a new shadow map and copies the old flags, but needsUpdate was already false: ask for the one draw again.
  // The environment map lived in a render target of the lost context: build a new one for the figure and gun materials, the first-person gun's too (BL-104).
  let standIns: THREE.Material[] = [] // the precompile's stand-in materials; a restore replaces them
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    applyRendererLook(renderer)
    const fresh = figureEnvironment(renderer, true, sky)
    actors.setEnvMap(fresh)
    viewGun.setEnvMap(fresh)
    uploadTextures() // the textures lived in the lost context too: upload them before the precompile, so the first live frame uploads nothing
    standIns = precompileScene(renderer, scene, camera, fresh, standIns, detail) // new stand-ins with the new map, so no program compiles during play after a restore (BL-104)
  })
  camera.add(viewGun.object)
  camera.add(fx.playerFlash) // the player's muzzle flash: two crossed additive quads at the gun's muzzle in camera space (BL-113)
  scene.add(camera) // the gun is a child of the camera, so the camera has to be in the scene
  let zoom = 1
  let rise = 0
  const applyFov = (): void => {
    camera.fov = fovOf(settings.fov, camera.aspect, zoom, feel)
    camera.updateProjectionMatrix()
  }
  const resize = (): void => {
    const w = window.innerWidth
    const h = window.innerHeight
    renderer.setSize(w, h)
    camera.aspect = w / h
    fx.resize(h)
    applyFov()
  }
  resize()
  uploadTextures()
  fx.playerFlash.visible = true // compiled with the rest, then hidden until the first player shot
  standIns = precompileScene(renderer, scene, camera, envMap, [], detail)
  fx.playerFlash.visible = false
  return {
    canvas: renderer.domElement,
    render(state, events, dtSeconds) {
      decals.onEvents(events)
      decals.update(dtSeconds)
      actors.update(state, dtSeconds, events)
      effects.update(state, events, dtSeconds)
      feel?.update(state, events, dtSeconds)
      viewGun.update(state, dtSeconds, events)
      fx.update(state, events, dtSeconds)
      if (FX.enabled) {
        fitPlayerFlash(fx.playerFlash, viewGun.object.visible, adsZoom(state, state.player.id))
        viewGun.muzzleCamera(fx.playerFlash.position)
        viewGun.pulse(fx.playerFlash.visible ? 1 : 0)
      }
      onKickEvents(kick, events, state.player.id, settings.reducedShake)
      decayKick(kick, dtSeconds)
      const z = adsZoom(state, state.player.id)
      const r = feel?.fovRiseDeg ?? 0
      if (z !== zoom || r !== rise) {
        zoom = z
        rise = r
        applyFov()
      }
      applyCamera(camera, cameraPose(state.player, kick.pitch, feel ?? undefined))
      followCamera(scene, camera)
      renderer.render(scene, camera)
    },
    resize,
    three: renderer,
    scene,
  }
}
