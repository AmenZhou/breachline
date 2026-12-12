// Bullet holes (BL-28). With FX.enabled (BL-113): one InstancedMesh (64 holes and 8 explosion scorches), a textured crater with a chip halo tinted by the material of the
// box that was hit, a random rotation and a size of 0.08 to 0.16 m, a polygon offset in place of the lift, opaque for 25 s, fading to nothing by 30 s; the oldest goes
// first. With FX.enabled false (H6): today's one small dark quad per hit, capped, the oldest first.
import * as THREE from 'three'
import type { Vec3 } from '../map/map'
import { raycastBoxes, type RayBox } from '../sim/raycast'
import type { SimEvent } from '../sim/state'
import { FEEDBACK } from '../sim/tuning'
import { cellUv, FX_ATLAS, sharedFxAtlas } from './gentex'
import { hash } from './look'
import { FX } from './fx'

const HOLE_SIZE = 0.12
const LIFT = 0.01 // keeps the quad off the wall surface (the fallback only)

/** The holes of BL-113: sizes (m), the age at which a hole starts to fade and the age it is gone (s), the scorch cap and size. */
export const HOLES = { size: [0.08, 0.16] as [number, number], fadeFrom: 25, gone: 30, scorches: 8, scorchSize: 3 }
const TINT: Record<string, [number, number, number]> = { concrete: [0.33, 0.32, 0.3], metal: [0.07, 0.08, 0.09], wood: [0.3, 0.21, 0.12], container: [0.07, 0.08, 0.09], ground: [0.22, 0.18, 0.13] }

export interface HoleInfo {
  kind: 'hole' | 'scorch'
  size: number
  rotation: number
  tint: [number, number, number]
  alpha: number
  age: number
  material: string
}

export interface Decals {
  group: THREE.Group
  onEvents(events: SimEvent[]): void
  /** Ages the holes by `dtSec` and draws them (FX.enabled only). */
  update(dtSec: number): void
  /** The generated texture to upload before the precompile (the effects atlas); none with FX.enabled false. */
  uploads: THREE.Texture[]
  /** The live holes and scorches, oldest first. */
  holes(): HoleInfo[]
}

const VS = /* glsl */ `
attribute vec4 aTint; attribute vec4 aCell; varying vec2 vUv; varying vec4 vTint;
void main() { vUv = aCell.xy + uv * aCell.zw; vTint = aTint; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`
const FS = /* glsl */ `
uniform sampler2D tAtlas; varying vec2 vUv; varying vec4 vTint;
void main() { float a = texture2D(tAtlas, vUv).a * vTint.a; gl_FragColor = vec4(vTint.rgb * a, a); }`

interface Held extends HoleInfo {
  pos: Vec3
  normal: Vec3
}

export function createDecals(opts: { boxes?: RayBox[] } = {}): Decals {
  const group = new THREE.Group()
  if (!FX.enabled) {
    const geometry = new THREE.PlaneGeometry(HOLE_SIZE, HOLE_SIZE)
    const material = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.85 })
    return {
      group,
      uploads: [],
      holes: () => [],
      update() {},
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
  const atlas = sharedFxAtlas()
  const capacity = FEEDBACK.maxHoles + HOLES.scorches
  const geometry = new THREE.PlaneGeometry(1, 1)
  const aTint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  const aCell = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  geometry.setAttribute('aTint', aTint)
  geometry.setAttribute('aCell', aCell)
  const material = new THREE.ShaderMaterial({ uniforms: { tAtlas: { value: atlas } }, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const mesh = new THREE.InstancedMesh(geometry, material, capacity)
  mesh.name = 'holes'
  mesh.frustumCulled = false
  mesh.count = 0
  group.add(mesh)
  const held: Held[] = []
  const cells = FX_ATLAS.hole.map((c) => cellUv(c))
  const scorchCell = cellUv(FX_ATLAS.puff)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const spin = new THREE.Quaternion()
  const materialAt = (pos: Vec3): string => {
    for (const b of opts.boxes ?? []) {
      const near = (i: number): boolean => pos[i]! >= b.min[i]! - 0.05 && pos[i]! <= b.max[i]! + 0.05
      if (near(0) && near(1) && near(2)) return b.material ?? 'concrete'
    }
    return 'ground'
  }
  const push = (h: Held): void => {
    const same = held.filter((x) => x.kind === h.kind)
    const cap = h.kind === 'hole' ? FEEDBACK.maxHoles : HOLES.scorches
    if (same.length >= cap) held.splice(held.indexOf(same[0]!), 1) // the oldest of its own kind goes: a hole never evicts a scorch
    held.push(h)
  }
  const draw = (): void => {
    held.forEach((h, i) => {
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...h.normal))
      spin.setFromAxisAngle(new THREE.Vector3(...h.normal), h.rotation)
      m.compose(new THREE.Vector3(...h.pos), spin.multiply(q), new THREE.Vector3(h.size, h.size, 1))
      mesh.setMatrixAt(i, m)
      aTint.setXYZW(i, h.tint[0], h.tint[1], h.tint[2], h.alpha)
      const c = h.kind === 'scorch' ? scorchCell : cells[Math.floor(hash(h.rotation * 1000) * cells.length)]!
      aCell.setXYZW(i, c[0], c[1], c[2], c[3])
    })
    mesh.count = held.length
    mesh.instanceMatrix.needsUpdate = aTint.needsUpdate = aCell.needsUpdate = true
  }
  return {
    group,
    uploads: [atlas],
    holes: () => held.map(({ pos: _p, normal: _n, ...info }) => info),
    onEvents(events) {
      for (const ev of events) {
        const seed = ev.tick * 131 + (ev.actorId ?? 0) * 17 + (ev.pos ? ev.pos[0] * 7 + ev.pos[2] * 3 : 0)
        if (ev.type === 'hit' && ev.targetId === undefined && ev.pos && ev.normal) {
          const material = materialAt(ev.pos)
          push({ kind: 'hole', pos: ev.pos, normal: ev.normal, size: HOLES.size[0] + (HOLES.size[1] - HOLES.size[0]) * hash(seed), rotation: hash(seed + 1) * Math.PI * 2, tint: TINT[material] ?? TINT.concrete!, alpha: 1, age: 0, material })
        } else if (ev.type === 'explosion' && ev.pos && ev.pos[1] < 3) {
          // a ground scorch under a blast near the ground, in the same buffer with its own cap
          // B5 (review 2): on the first box top under the blast within 3 m (a crate, a landing), else on the ground
          const under = raycastBoxes(ev.pos, [0, -1, 0], opts.boxes ?? [], 3, 'solid')
          const y = (under ? ev.pos[1] - under.t : 0) + 0.02
          push({ kind: 'scorch', pos: [ev.pos[0], y, ev.pos[2]], normal: [0, 1, 0], size: HOLES.scorchSize, rotation: hash(seed + 2) * Math.PI * 2, tint: [0.03, 0.03, 0.03], alpha: 0.6, age: 0, material: 'ground' })
        }
      }
      draw()
    },
    update(dt) {
      for (let i = held.length - 1; i >= 0; i--) {
        const h = held[i]!
        h.age += dt
        if (h.age >= HOLES.gone) {
          held.splice(i, 1)
          continue
        }
        const base = h.kind === 'scorch' ? 0.6 : 1
        h.alpha = h.age <= HOLES.fadeFrom ? base : base * (1 - (h.age - HOLES.fadeFrom) / (HOLES.gone - HOLES.fadeFrom))
      }
      draw()
    },
  }
}
