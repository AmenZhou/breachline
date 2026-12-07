// WebGL glue: draws the scene from the camera pose. Thin on purpose; the logic is in scene.ts, camera.ts and decals.ts.
import * as THREE from 'three'
import type { MapData } from '../map/map'
import { type Settings, verticalFov } from '../settings'
import { adsZoom } from '../sim/selectors'
import type { SimEvent, SimState } from '../sim/state'
import { createActorViews } from './actors'
import { applyCamera, cameraPose, decayKick, onKickEvents, type Kick } from './camera'
import { createDecals } from './decals'
import { createEffects } from './effects'
import { applyRendererLook } from './look'
import { buildScene, followCamera, precompileScene } from './scene'
import { createViewGun } from './viewgun'

export interface Renderer {
  canvas: HTMLCanvasElement
  /** Draws one frame. `events` are those since the last frame (bullet holes, camera kick); `dtSeconds` is the frame time. */
  render(state: SimState, events: SimEvent[], dtSeconds: number): void
  resize(): void
  /** The WebGL renderer and the scene, for the browser test (`info.programs`, the shadow map); the game does not use them. */
  three: THREE.WebGLRenderer
  scene: THREE.Scene
}

export function createRenderer(container: HTMLElement, map: MapData, settings: Settings): Renderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  applyRendererLook(renderer)
  // After a restore three.js builds a new shadow map and copies the old flags, but needsUpdate was already false: ask for the one draw again
  renderer.domElement.addEventListener('webglcontextrestored', () => applyRendererLook(renderer))
  container.appendChild(renderer.domElement)
  const { scene } = buildScene(map)
  const decals = createDecals()
  scene.add(decals.group)
  const actors = createActorViews()
  scene.add(actors.group)
  const effects = createEffects()
  scene.add(effects.group)
  const kick: Kick = { pitch: 0 }
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 300)
  const viewGun = createViewGun()
  camera.add(viewGun.object)
  scene.add(camera) // the gun is a child of the camera, so the camera has to be in the scene
  let zoom = 1
  const applyFov = (): void => {
    camera.fov = verticalFov(settings.fov, camera.aspect, zoom)
    camera.updateProjectionMatrix()
  }
  const resize = (): void => {
    const w = window.innerWidth
    const h = window.innerHeight
    renderer.setSize(w, h)
    camera.aspect = w / h
    applyFov()
  }
  resize()
  precompileScene(renderer, scene, camera)
  return {
    canvas: renderer.domElement,
    render(state, events, dtSeconds) {
      decals.onEvents(events)
      actors.update(state, dtSeconds)
      effects.update(state, events, dtSeconds)
      viewGun.update(state)
      onKickEvents(kick, events, state.player.id, settings.reducedShake)
      decayKick(kick, dtSeconds)
      const z = adsZoom(state, state.player.id)
      if (z !== zoom) {
        zoom = z
        applyFov()
      }
      applyCamera(camera, cameraPose(state.player, kick.pitch))
      followCamera(scene, camera)
      renderer.render(scene, camera)
    },
    resize,
    three: renderer,
    scene,
  }
}
