// Missiles in flight and blasts (BL-83, BL-84). Reads state and events only; never writes the sim. The one growing sphere is today's blast: it is drawn with
// FX.enabled false (H6); with it true the layered explosion of fx.ts replaces it.
import * as THREE from 'three'
import type { SimEvent, SimState } from '../sim/state'
import { FX } from './fx'

/** Blast picture: a translucent sphere that grows and fades, drawn for any `explosion` event (original look, no debris, no gore). */
export const BLAST = { life: 0.4, radius: 3.5, max: 8 } as const

export interface Effects {
  group: THREE.Group
  /** Syncs missiles with `state.projectiles`, adds a blast per explosion event and ages the blasts by `dtSeconds`. */
  update(state: SimState, events: SimEvent[], dtSeconds: number): void
}

export function createEffects(): Effects {
  const group = new THREE.Group()
  const body = new THREE.CylinderGeometry(0.06, 0.06, 0.5, 8) // along +y, turned to the flight direction below
  const tail = new THREE.ConeGeometry(0.05, 0.3, 8)
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0x2a2d31 })
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xe07a2b })
  const blastGeo = new THREE.SphereGeometry(1, 12, 8)
  const missiles = new Map<number, THREE.Group>()
  const blasts: { mesh: THREE.Mesh; age: number }[] = []
  const up = new THREE.Vector3(0, 1, 0)
  const dir = new THREE.Vector3()

  const makeMissile = (): THREE.Group => {
    const g = new THREE.Group()
    g.name = 'missile'
    const b = new THREE.Mesh(body, bodyMat)
    const t = new THREE.Mesh(tail, tailMat)
    t.position.y = -0.4 // a short tail behind the body
    t.rotation.x = Math.PI // the cone points back
    g.add(b, t)
    return g
  }

  return {
    group,
    update(state, events, dtSeconds) {
      const live = new Set<number>()
      for (const p of state.projectiles) {
        if (p.kind !== 'missile') continue
        live.add(p.id)
        let g = missiles.get(p.id)
        if (!g) {
          g = makeMissile()
          missiles.set(p.id, g)
          group.add(g)
        }
        g.position.set(p.pos[0], p.pos[1], p.pos[2])
        g.quaternion.setFromUnitVectors(up, dir.set(p.vel[0], p.vel[1], p.vel[2]).normalize())
      }
      for (const [id, g] of missiles) {
        if (live.has(id)) continue
        group.remove(g)
        missiles.delete(id)
      }
      for (const ev of events) {
        if (ev.type !== 'explosion' || !ev.pos || FX.enabled) continue // with FX on the layered blast of fx.ts is drawn instead (BL-113)
        const mesh = new THREE.Mesh(blastGeo, new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.8, depthWrite: false }))
        mesh.name = 'blast'
        mesh.position.set(ev.pos[0], ev.pos[1], ev.pos[2])
        group.add(mesh)
        blasts.push({ mesh, age: 0 })
        while (blasts.length > BLAST.max) {
          const old = blasts.shift()!.mesh
          group.remove(old)
          ;(old.material as THREE.Material).dispose()
        }
      }
      for (let i = blasts.length - 1; i >= 0; i--) {
        const b = blasts[i]!
        b.age += dtSeconds
        const k = Math.min(1, b.age / BLAST.life)
        if (k >= 1) {
          group.remove(b.mesh)
          ;(b.mesh.material as THREE.Material).dispose()
          blasts.splice(i, 1)
          continue
        }
        b.mesh.scale.setScalar(BLAST.radius * (0.2 + 0.8 * k))
        ;(b.mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k)
      }
    },
  }
}
