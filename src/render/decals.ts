// Bullet holes (BL-28): one small dark quad per bullet `hit` on a map box, capped; the oldest goes first.
import * as THREE from 'three'
import type { SimEvent } from '../sim/state'
import { FEEDBACK } from '../sim/tuning'

const HOLE_SIZE = 0.12
const LIFT = 0.01 // keeps the quad off the wall surface

export interface Decals {
  group: THREE.Group
  onEvents(events: SimEvent[]): void
}

export function createDecals(): Decals {
  const group = new THREE.Group()
  const geometry = new THREE.PlaneGeometry(HOLE_SIZE, HOLE_SIZE)
  const material = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.85 })
  return {
    group,
    onEvents(events) {
      for (const ev of events) {
        // A hit on a box has no targetId (C6).
        if (ev.type !== 'hit' || ev.targetId !== undefined || !ev.pos || !ev.normal) continue
        const hole = new THREE.Mesh(geometry, material)
        hole.position.set(ev.pos[0] + ev.normal[0] * LIFT, ev.pos[1] + ev.normal[1] * LIFT, ev.pos[2] + ev.normal[2] * LIFT)
        hole.lookAt(ev.pos[0] + ev.normal[0], ev.pos[1] + ev.normal[1], ev.pos[2] + ev.normal[2])
        group.add(hole)
        while (group.children.length > FEEDBACK.maxHoles) group.remove(group.children[0]!)
      }
    },
  }
}
