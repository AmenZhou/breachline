// The player's gun in first-person view (BL-100): a group fixed to the camera with three vertex-coloured meshes, `gun`, `hands`
// and `spare`, drawn per gun class. Reads state only; hidden while the scope is shown (BL-79) and while the player is dead.
import * as THREE from 'three'
import { scopeShown } from '../sim/selectors'
import type { SimState } from '../sim/state'
import { type GunClass, gunClassOf, viewGunGeometry, VIEW_TOKENS } from './guns'
import { detailUniform, figureMaterial } from './surface'
import type { FigureDetail } from './world'

export { VIEW_TOKENS }

/** Group origin (the gun's rear end) in camera space: the lower right, a little further from the camera than the old block. */
const BASE: [number, number, number] = [0.18, -0.2, -0.2]
/** Per-class shift in camera space (at most 0.10 m per axis): up and forward so the grip, the magazine and the hands are in the picture, not under its edge. */
const OFFSET: Record<GunClass, [number, number, number]> = {
  pistol: [-0.06, 0.1, -0.1],
  // the six rifle-like classes sit 0.08 m further right than before (BL-100, owner 2026-12-08): the near stock then leaves the line of sight to the right glove
  smg: [0.05, 0.1, -0.1],
  rifle: [0.06, 0.1, -0.1],
  shotgun: [0.06, 0.1, -0.1],
  marksman: [0.06, 0.1, -0.1],
  sniper: [0.06, 0.1, -0.1],
  lmg: [0.05, 0.1, -0.1],
  launcher: [-0.04, 0.1, -0.1], // up as far as the others, so the flared rear end is in the picture as a ring
}

/** Launcher only (owner 2026-12-06, "smaller ring"): drawn at 0.42 scale, so the rear flare is 0.069 m across and the tube 0.049 m; its z offset is already at the 0.10 m limit. */
const LAUNCHER_SCALE = 0.42

export interface ViewGun {
  /** Add this to the camera. */
  object: THREE.Group
  update(state: SimState): void
  /** Puts a new environment map on the gun and hands materials (after a lost WebGL context, BL-104). */
  setEnvMap(envMap: THREE.Texture | null): void
}

/** The first-person materials are the patched standard material of BL-104; the player is always team A, so the sleeves take the Meridian camo and no team colour. */
export function createViewGun(envMap: THREE.Texture | null = null, detail: FigureDetail | null = null): ViewGun {
  const object = new THREE.Group()
  object.rotation.set(0.04, 0.08, 0, 'YXZ') // turned 0.08 rad to the left and 0.04 rad up, towards the centre
  const shared = figureMaterial('A', envMap, detail) // white by default: a later skin tint sets this colour only
  const handsMat = figureMaterial('A', envMap, detail)
  for (const m of [shared, handsMat]) detailUniform(m).value = detail !== null ? 1 : 0 // the first-person view always draws the bumps when it has them (BL-107)
  const mesh = (name: string, m: THREE.Material): THREE.Mesh => {
    const o = new THREE.Mesh(new THREE.BufferGeometry(), m)
    o.name = name
    object.add(o)
    return o
  }
  const gun = mesh('gun', shared)
  const hands = mesh('hands', handsMat)
  const spare = mesh('spare', shared)
  let shown: GunClass
  const show = (cls: GunClass): void => {
    shown = cls
    const g = viewGunGeometry(cls) // built once per class, then reused
    gun.geometry = g.gun
    spare.geometry = g.spare
    hands.geometry = g.hands
    object.scale.setScalar(cls === 'launcher' ? LAUNCHER_SCALE : 1)
    object.position.set(BASE[0] + OFFSET[cls][0], BASE[1] + OFFSET[cls][1], BASE[2] + OFFSET[cls][2])
  }
  show('rifle')
  return {
    object,
    setEnvMap(map) {
      shared.envMap = map
      handsMat.envMap = map
    },
    update(state) {
      const cls = gunClassOf(state.player.weapon)
      if (cls !== shown) show(cls)
      object.visible = state.player.alive && !scopeShown(state, state.player.id)
    },
  }
}
