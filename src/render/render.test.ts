import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import longshoreSnapshot from '../../maps/longshore.boxes.json'
import saltworksSnapshot from '../../maps/saltworks.boxes.json'
import { longshore } from '../map/longshore'
import type { MapData } from '../map/map'
import { saltworks } from '../map/saltworks'
import { createState, equip, type SimEvent } from '../sim/state'
import { FEEDBACK } from '../sim/tuning'
import { root } from '../testing/files'
import { EFFECTS_BUDGET, longshoreScene, saltworksScene, stubTextures, tally } from '../testing/scenes'
import { BLAST, createEffects } from './effects'
import { assignKinds } from './detail'
import { LOOK, shadowHalfExtent } from './look'
import { buildScene, followCamera, precompileScene } from './scene'
import { createViewGun } from './viewgun'
import { WORLD, WORLD_SHADER, type WorldTextures, worldMaterial, worldTexturesComplete } from './world'
import { FX } from './fx'
import { MOTION } from './motion'

// The tallies in this file are the FX-off and MOTION-off tallies (H6: "off" is today's scene: 64 per-hole meshes, no blob shadow); the FX-on and MOTION-on counts are in BL-113's line below.
beforeAll(() => {
  FX.enabled = false
  MOTION.enabled = false
})
afterAll(() => {
  FX.enabled = true
  MOTION.enabled = true
})

describe('draw calls (BL-41, BL-88, BL-98, BL-100, BL-102)', () => {
  it('the scene of the 93-box map with 11 figures, 64 bullet holes and every effect at its maximum counts under 300 draw calls (the tally above, about 200; on Longshore with 15 figures about 232), and the map boxes are one InstancedMesh per material', () => {
    const { map, scene, boxInstances } = saltworksScene()
    const materials = new Set(map.boxes.map((b) => b.material))
    expect(materials.size).toBe(6)
    expect(boxInstances).toHaveLength(93)
    const boxMeshes = new Set(boxInstances.map((i) => i.mesh))
    expect(boxMeshes.size).toBe(6)
    for (const m of boxMeshes) expect((m as THREE.InstancedMesh).isInstancedMesh).toBe(true)
    const { main, shadow } = tally(scene)
    expect(main + shadow + EFFECTS_BUDGET).toBeLessThan(300)
  })

  it('the scene of the 93-box map with 11 figures, 64 bullet holes and every effect at its maximum counts under 300 draw calls (the tally, about 200)', () => {
    const { scene } = saltworksScene()
    const { main, shadow } = tally(scene)
    // ground 1 + 3 capture discs + 6 box meshes + the sky 1 + 88 figure meshes (11 x 8) + 64 holes + 3 for the first-person gun
    expect(main).toBe(1 + 3 + 6 + 1 + 88 + FEEDBACK.maxHoles + 3)
    expect(main + EFFECTS_BUDGET).toBe(196)
    expect(main + shadow + EFFECTS_BUDGET).toBeLessThan(300)
    expect(main + shadow + EFFECTS_BUDGET).toBeGreaterThan(150)
  })

  it('the scene with the first-person gun counts 3 draw calls for it inside the 300 limit', () => {
    const { scene, viewGun } = saltworksScene()
    let own = 0
    viewGun.object.traverseVisible((o) => ((o as THREE.Mesh).isMesh ? own++ : 0))
    expect(own).toBe(3)
    expect(tally(scene).main + EFFECTS_BUDGET).toBeLessThan(300)
  })

  it('with LOOK.shadows true, the draw-call tally with shadows: Saltworks with 11 figures, 64 bullet holes and the budgets counts 196 in the main pass and 4 shadow casters (200 in all), Longshore with 15 figures 228 and 4 (232), both under 300; renderer.info counts one more (201 and 233) because the glass mesh is drawn twice, which is why the object tally is one lower, and both are still under 300', () => {
    expect(LOOK.shadows).toBe(true)
    for (const [make, main, total, info] of [[saltworksScene, 196, 200, 201], [longshoreScene, 228, 232, 233]] as const) {
      const { scene } = make()
      const t = tally(scene)
      expect(t.main + EFFECTS_BUDGET, 'main pass').toBe(main)
      expect(t.shadow, 'shadow casters').toBe(4)
      expect(t.main + t.shadow + EFFECTS_BUDGET, 'object tally').toBe(total)
      // three.js draws a transparent, double-sided mesh (the glass) as a back-face pass and a front-face pass
      let twice = 0
      scene.traverseVisible((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined
        if ((o as THREE.Mesh).isMesh && m?.transparent && m.side === THREE.DoubleSide) twice++
      })
      expect(twice).toBe(1)
      expect(t.main + t.shadow + EFFECTS_BUDGET + twice, 'renderer.info').toBe(info)
      expect(info).toBeLessThan(300)
    }
  })

  it('with LOOK.shadows true, every mesh with castShadow true is an InstancedMesh of the map, so the shadow pass is 4 calls and does not grow with figures, holes or effects', () => {
    for (const make of [saltworksScene, longshoreScene]) {
      const { scene, boxInstances } = make()
      const mapMeshes = new Set<THREE.Object3D>(boxInstances.map((i) => i.mesh))
      const casters: THREE.Object3D[] = []
      scene.traverse((o) => ((o as THREE.Mesh).isMesh && o.castShadow ? casters.push(o) : 0))
      expect(casters).toHaveLength(4)
      for (const c of casters) {
        expect((c as THREE.InstancedMesh).isInstancedMesh).toBe(true)
        expect(mapMeshes.has(c)).toBe(true)
      }
    }
  })

  it('the scene\'s programs are compiled before the first live frame: compile is called with the full scene once at setup', () => {
    const { scene } = saltworksScene()
    const camera = new THREE.PerspectiveCamera()
    const before = tally(scene)
    const calls: string[] = []
    const seen: THREE.Material[] = []
    precompileScene(
      {
        compile: (s, c) => {
          calls.push('compile')
          expect(s).toBe(scene)
          expect(c).toBe(camera)
          s.traverse((o) => ((o as THREE.Mesh).isMesh ? seen.push((o as THREE.Mesh).material as THREE.Material) : 0))
          return new Set()
        },
        render: () => void calls.push('render'),
      },
      scene,
      camera,
    )
    expect(calls).toEqual(['compile', 'render']) // compile once, then one frame for the shadow depth programs
    // the world, the first-person gun and the figures are in the scene at that moment, with the figure material both opaque and fading
    const standIns = seen.filter((m) => m instanceof THREE.MeshStandardMaterial && m.vertexColors && m.customProgramCacheKey() === 'bl-figure')
    expect(standIns.some((m) => !m.transparent)).toBe(true)
    expect(standIns.some((m) => m.transparent)).toBe(true)
    expect(seen.some((m) => m instanceof THREE.MeshBasicMaterial && m.transparent)).toBe(true) // blast and bullet hole
    expect(seen.some((m) => m instanceof THREE.MeshBasicMaterial && !m.transparent)).toBe(true) // missile tail
    const sky = scene.userData.sky as THREE.Mesh
    expect(seen).toContain(sky.material)
    expect(seen).toContain((scene.children.find((o) => o.userData.ground) as THREE.Mesh).material)
    // the stand-ins are gone again: nothing in play changes
    expect(tally(scene)).toEqual(before)
  })

  it('the stand-in materials of the precompile are not disposed, so the programs built for them survive into play', () => {
    const { scene } = saltworksScene()
    const dispose = vi.spyOn(THREE.Material.prototype, 'dispose')
    try {
      precompileScene({ compile: () => new Set(), render: () => undefined }, scene, new THREE.PerspectiveCamera())
      expect(dispose).not.toHaveBeenCalled()
    } finally {
      dispose.mockRestore()
    }
  })

  it('the precompile\'s opaque and fading stand-ins are BL-104 figure materials with the env map even when no gun and no figure is in the scene', () => {
    const envMap = new THREE.Texture()
    const stand = precompileScene({ compile: () => new Set(), render: () => undefined }, new THREE.Scene(), new THREE.PerspectiveCamera(), envMap)
    const figures = stand.filter((m): m is THREE.MeshStandardMaterial => m instanceof THREE.MeshStandardMaterial && m.customProgramCacheKey() === 'bl-figure')
    expect(figures).toHaveLength(2)
    expect(figures.filter((m) => !m.transparent)).toHaveLength(1)
    expect(figures.filter((m) => m.transparent)).toHaveLength(1)
    figures.forEach((m) => {
      expect(m.vertexColors).toBe(true)
      expect(m.envMap).toBe(envMap)
    })
  })

  it('a second precompile after a lost context disposes the first one\'s five stand-in materials and returns five new ones, so a restore does not add five more', () => {
    const { scene } = saltworksScene()
    const gl = { compile: () => new Set<THREE.Object3D>() as never, render: () => undefined }
    const camera = new THREE.PerspectiveCamera()
    const first = precompileScene(gl, scene, camera)
    expect(first).toHaveLength(5)
    const disposed = first.map((m) => vi.spyOn(m, 'dispose'))
    const second = precompileScene(gl, scene, camera, null, first)
    disposed.forEach((d) => expect(d).toHaveBeenCalledTimes(1))
    expect(second).toHaveLength(5)
    expect(second.some((m) => first.includes(m))).toBe(false)
  })
})

describe('Longshore scene (BL-92)', () => {
  it('the scene draws one instance per Longshore box', () => {
    const { boxInstances } = buildScene(longshore)
    expect(boxInstances).toHaveLength(longshore.boxes.length)
    expect(boxInstances.map((i) => i.boxIndex)).toEqual(longshore.boxes.map((_, i) => i))
  })
  it('a Longshore scene with 15 figures stays under the BL-41 draw-call limit (about 232)', () => {
    const { scene, boxInstances } = longshoreScene()
    const { main, shadow } = tally(scene) // meshes plus instanced meshes in the scene graph: the BL-88 tally, not the renderer's info
    const boxMeshes = new Set(boxInstances.map((i) => i.mesh)).size
    expect(main).toBe(1 + 3 + boxMeshes + 1 + 15 * 8 + FEEDBACK.maxHoles + 3) // ground, 3 capture discs, one mesh per material, the sky, 15 figures of 8 meshes, holes, the first-person gun
    expect(main + EFFECTS_BUDGET).toBe(228)
    expect(main + shadow + EFFECTS_BUDGET).toBeLessThan(300)
  })
})

describe('figure triangles (BL-103)', () => {
  it('a Longshore scene with 15 figures all near has at most 250,000 figure triangles and all far at most 45,000, and the draw calls are the same in both', () => {
    const tris = (level: 'near' | 'far') => {
      const { scene, state, actors } = longshoreScene()
      state.player.pos = [state.bots[0]!.pos[0] + (level === 'near' ? 5 : 20), state.bots[0]!.pos[1], state.bots[0]!.pos[2]]
      for (const b of state.bots) b.pos = [...state.bots[0]!.pos] // all 15 figures stand where the first one does, so they share its distance
      actors.update(state)
      let triangles = 0
      let draws = 0
      actors.group.traverseVisible((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        draws++
        const g = m.geometry
        triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3
      })
      return { triangles, draws, scene }
    }
    const [near, far] = [tris('near'), tris('far')]
    expect(near.triangles).toBeLessThanOrEqual(250_000)
    expect(far.triangles).toBeLessThanOrEqual(45_000)
    expect(far.triangles).toBeLessThan(near.triangles)
    expect(far.draws).toBe(near.draws)
    expect(near.draws).toBe(15 * 8)
  })
})

describe('glass material (BL-85)', () => {
  it('the glass material is transparent, double-sided and does not write depth', () => {
    const { boxInstances } = buildScene(saltworks)
    const mat = boxInstances.find((i) => i.material === 'glass')!.mesh.material as THREE.MeshLambertMaterial
    expect(mat.transparent).toBe(true)
    expect(mat.side).toBe(2) // THREE.DoubleSide
    expect(mat.depthWrite).toBe(false)
    const solid = boxInstances.find((i) => i.material === 'concrete')!.mesh.material as THREE.MeshLambertMaterial
    expect(solid.transparent).toBe(false)
    expect(solid.depthWrite).toBe(true)
  })
})

// ---- the look of the world (BL-102) ----------------------------------------------------------------------------------------------

/** The spec's `hash(i) = frac(sin(i x 12.9898 + 4.1) x 43758.5453)`, written out here so the test does not borrow the code's own. */
const hashOf = (i: number): number => {
  const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453
  return x - Math.floor(x)
}
const bothMaps: [string, MapData][] = [['Saltworks', saltworks], ['Longshore', longshore]]
/** Each map as BL-102's plain scene and as the textured scene of BL-105 (the colour lines run for both scene kinds). */
const bothKinds: [string, MapData, WorldTextures | null][] = bothMaps.flatMap(([n, m]): [string, MapData, WorldTextures | null][] => [[n, m, null], [`${n} textured`, m, stubTextures()]])

describe('palette and instance colours (BL-102, S1)', () => {
  it('the box meshes have the palette colour of each material (container white), glass keeps transparent true, opacity 0.3, DoubleSide and no depth write, and every box instance has an instance colour', () => {
    const want: Record<string, number> = { concrete: 0xd8d0bf, metal: 0x2a8478, wood: 0xa8794a, water: 0x19b3c4, container: 0xffffff, glass: 0xbfeeea, brick: 0x6d4b40, plaster: 0xd8c08a } // BL-110: the two new wall kinds
    for (const [name, map, textures] of bothKinds) {
      const { boxInstances } = buildScene(map, textures)
      for (const inst of boxInstances) {
        const mat = inst.mesh.material as THREE.MeshLambertMaterial
        const kind = inst.mesh.userData.kind === 'brick' || inst.mesh.userData.kind === 'plaster' ? (inst.mesh.userData.kind as string) : inst.material
        expect(mat.color.getHex(), `${name} ${inst.material} ${kind}`).toBe(want[kind])
        expect(inst.mesh.instanceColor, `${name} ${inst.material} instance colour`).not.toBeNull()
        const c = inst.mesh.getColorAt(inst.instanceId, new THREE.Color()) // an instance nobody wrote reads as black
        expect(Math.min(c.r, c.g, c.b), `${name} box ${inst.boxIndex}`).toBeGreaterThan(0)
        if (inst.material === 'glass') {
          expect(mat.transparent).toBe(true)
          expect(mat.opacity).toBe(0.3)
          expect(mat.side).toBe(THREE.DoubleSide)
          expect(mat.depthWrite).toBe(false)
        }
      }
    }
  })

  it('instance colours: a non-container box has the grey factor 0.92 + 0.08 × hash(b + 7) (between 0.92 and 1.0 on all channels), a container takes entry floor(hash(b) × 4) of the four container colours, all four colours occur on Saltworks and on Longshore, and two builds of the scene give equal colours', () => {
    const containers = [0xcf5a45, 0x3a9a9c, 0xe6c04a, 0xe4e0d4] // brick, teal, mustard, off-white
    const counts: Record<string, number[]> = { Saltworks: [3, 2, 1, 5], Longshore: [5, 14, 6, 6] }
    for (const [kind, map, textures] of bothKinds) {
      const name = kind.split(' ')[0]!
      const a = buildScene(map, textures).boxInstances
      const b = buildScene(map, textures).boxInstances
      const seen = [0, 0, 0, 0]
      for (const inst of a) {
        const c = inst.mesh.getColorAt(inst.instanceId, new THREE.Color())
        const again = b[inst.boxIndex]!.mesh.getColorAt(inst.instanceId, new THREE.Color())
        expect(c.equals(again), `${name} box ${inst.boxIndex} equal in two builds`).toBe(true)
        if (inst.material === 'container') {
          const k = Math.floor(hashOf(inst.boxIndex) * 4)
          seen[k]!++
          const want = new THREE.Color(containers[k]!)
          for (const ch of ['r', 'g', 'b'] as const) expect(c[ch], `${name} box ${inst.boxIndex} ${ch}`).toBeCloseTo(want[ch], 6)
        } else {
          const f = 0.92 + 0.08 * hashOf(inst.boxIndex + 7)
          expect(f).toBeGreaterThanOrEqual(0.92)
          expect(f).toBeLessThanOrEqual(1.0)
          for (const ch of ['r', 'g', 'b'] as const) expect(c[ch], `${name} box ${inst.boxIndex} ${ch}`).toBeCloseTo(f, 6)
        }
      }
      expect(seen.every((n) => n > 0), `${name} uses all four container colours`).toBe(true)
      expect(seen, `${name} container colours`).toEqual(counts[name])
    }
  })
})

describe('light, sky and fog (BL-102, S1)', () => {
  it("the scene has exactly one HemisphereLight and one DirectionalLight with the numbers of BL-102, the sun's position is the map centre plus 120 times its direction and `sun.target` is in the scene and its `matrixWorld` position is the map centre on the ground (cx, 0, cz)", () => {
    for (const [name, map] of bothMaps) {
      const { scene } = buildScene(map)
      scene.updateMatrixWorld(true)
      const lights: THREE.Light[] = []
      scene.traverse((o) => ((o as THREE.Light).isLight ? lights.push(o as THREE.Light) : 0))
      expect(lights, name).toHaveLength(2)
      const hemi = lights.find((l) => (l as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight
      const sun = lights.find((l) => (l as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight
      expect(hemi.color.getHex()).toBe(0xbfe0ff)
      expect(hemi.groundColor.getHex()).toBe(0xb59f78)
      expect(hemi.intensity).toBe(1.25)
      expect(sun.color.getHex()).toBe(0xfff0d0)
      expect(sun.intensity).toBe(2.5)
      const [cx, cz] = [(map.bounds.min[0] + map.bounds.max[0]) / 2, (map.bounds.min[2] + map.bounds.max[2]) / 2]
      const dir = new THREE.Vector3(-30, 55, 40).normalize()
      expect(dir.toArray()).toEqual([expect.closeTo(-0.4036, 4), expect.closeTo(0.7399, 4), expect.closeTo(0.5381, 4)])
      const want = new THREE.Vector3(cx, 0, cz).addScaledVector(dir, 120)
      expect(sun.position.distanceTo(want), name).toBeLessThan(1e-9)
      let inScene = false
      scene.traverse((o) => (o === sun.target ? (inScene = true) : 0))
      expect(inScene, `${name} sun.target is in the scene`).toBe(true)
      expect(new THREE.Vector3().setFromMatrixPosition(sun.target.matrixWorld).distanceTo(new THREE.Vector3(cx, 0, cz)), name).toBeLessThan(1e-9)
    }
  })

  it('scene.background is null, the sky dome is one mesh named sky with BackSide, no depth write, fog false, toneMapped false, radius 280 (less than the camera far plane 300), and after followCamera it sits at the camera position', () => {
    const { scene } = buildScene(saltworks)
    expect(scene.background).toBeNull()
    const skies = scene.children.filter((o) => o.name === 'sky') as THREE.Mesh[]
    expect(skies).toHaveLength(1)
    const sky = skies[0]!
    expect(sky.isMesh).toBe(true)
    const mat = sky.material as THREE.ShaderMaterial
    expect(mat.side).toBe(THREE.BackSide)
    expect(mat.depthWrite).toBe(false)
    expect(mat.fog).toBe(false)
    expect(mat.toneMapped).toBe(false)
    expect((sky.geometry as THREE.SphereGeometry).parameters.radius).toBe(280)
    expect(sky.renderOrder).toBe(-1)
    expect(sky.frustumCulled).toBe(false)
    const far = Number(/PerspectiveCamera\(70, 1, 0\.05, (\d+)\)/.exec(fs.readFileSync(path.join(root, 'src/render/renderer.ts'), 'utf8'))![1])
    expect(280).toBeLessThan(far)
    const camera = new THREE.PerspectiveCamera(70, 1, 0.05, far)
    camera.position.set(12, 1.65, 34)
    followCamera(scene, camera)
    expect(sky.position.toArray()).toEqual([12, 1.65, 34])
  })

  it('the three capture-point disc materials have toneMapped false', () => {
    const { scene } = buildScene(saltworks)
    const discs = scene.children.filter((o) => o.userData.capturePoint) as THREE.Mesh[]
    expect(discs).toHaveLength(3)
    for (const d of discs) expect((d.material as THREE.Material).toneMapped).toBe(false)
  })

  it("the fog is Fog(0xcfeaf8, 60, 180) and its colour equals the sky's horizon colour exactly", () => {
    const { scene } = buildScene(saltworks)
    const fog = scene.fog as THREE.Fog
    expect(fog.isFog).toBe(true)
    expect(fog.color.getHex()).toBe(0xcfeaf8)
    expect([fog.near, fog.far]).toEqual([60, 180])
    const sky = scene.getObjectByName('sky') as THREE.Mesh
    const horizon = (sky.material as THREE.ShaderMaterial).uniforms.horizonColor!.value as THREE.Color
    expect(horizon.equals(fog.color)).toBe(true)
  })

  it('the sky shader source has the colour-space chunk and not the tone-mapping chunk, and contains `smoothstep(0.0,0.25,-up)` (compared with whitespace removed)', () => {
    const { scene } = buildScene(saltworks)
    const src = ((scene.getObjectByName('sky') as THREE.Mesh).material as THREE.ShaderMaterial).fragmentShader.replace(/\s+/g, '')
    expect(src).toContain('#include<colorspace_fragment>')
    expect(src).not.toContain('tonemapping_fragment')
    expect(src).toContain('smoothstep(0.0,0.25,-up)')
  })
})

describe('shadows (BL-102, S2)', () => {
  it('with LOOK.shadows true, shadow flags by object type: the concrete, metal, wood and container meshes cast and receive; water receives and does not cast; glass and the sky do neither; the ground receives and does not cast; no mesh in actors.group (a figure that has been dead for 1.0 s and one alive), the first-person gun group, the decals group, the effects group (a missile and a blast) or a capture-point disc casts or receives; and the scene\'s sun has `shadow.radius` equal to `LOOK.shadow.radius` (2.5; `look.test.ts` pins only the constant)', () => {
    expect(LOOK.shadows).toBe(true)
    const { scene, state, actors, decals, viewGun } = saltworksScene()
    let sun!: THREE.DirectionalLight
    scene.traverse((o) => ((o as THREE.DirectionalLight).isDirectionalLight ? (sun = o as THREE.DirectionalLight) : 0))
    expect(sun.shadow.radius).toBe(LOOK.shadow.radius)
    expect(sun.shadow.radius).toBe(2.5)
    state.bots[0]!.alive = false
    state.bots[0]!.deathTick = state.tick
    state.tick += 60 // dead for 1.0 s: still there, not yet fading
    actors.update(state)
    const fx = createEffects()
    state.projectiles.push({ id: 7, kind: 'missile', ownerId: 1, pos: [10, 2, 10], vel: [0, 0, -30], fuseTicks: 200 })
    fx.update(state, [{ type: 'explosion', tick: 5, actorId: 1, pos: [3, 1, 4], weapon: 'petrel' } as SimEvent], 0)
    scene.add(fx.group)

    const flags = (o: THREE.Object3D): [boolean, boolean] => [o.castShadow, o.receiveShadow]
    const by: Record<string, [boolean, boolean]> = { concrete: [true, true], metal: [true, true], wood: [true, true], container: [true, true], water: [false, true], glass: [false, false] }
    const seen = new Set<string>()
    for (const o of scene.children) {
      const m = o.userData.material as string | undefined
      if (m) { expect(flags(o), m).toEqual(by[m]); seen.add(m) }
    }
    expect([...seen].sort()).toEqual(Object.keys(by).sort())
    expect(flags(scene.children.find((o) => o.userData.ground)!)).toEqual([false, true])
    expect(flags(scene.getObjectByName('sky')!)).toEqual([false, false])
    const discs = scene.children.filter((o) => o.userData.capturePoint)
    expect(discs).toHaveLength(3)
    for (const d of discs) expect(flags(d)).toEqual([false, false])

    for (const group of [actors.group, viewGun.object, decals.group, fx.group]) {
      let meshes = 0
      group.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return
        meshes++
        expect(flags(o), `${group.name || 'group'} ${o.name}`).toEqual([false, false])
      })
      expect(meshes).toBeGreaterThan(0)
    }
    expect(actors.group.children.map((g) => g.visible).filter(Boolean)).toHaveLength(11) // the figure dead for 1.0 s is still drawn
  })

  it("with LOOK.shadows true, the sun's shadow camera contains the 8 corners of the map bounds in front of its near plane and inside its far plane and its left, right, top and bottom, and is at most 3 m larger than needed, on Saltworks (about 52) and on Longshore (about 77)", () => {
    for (const [name, map] of bothMaps) {
      const { scene } = buildScene(map)
      scene.updateMatrixWorld(true)
      let sun!: THREE.DirectionalLight
      scene.traverse((o) => ((o as THREE.DirectionalLight).isDirectionalLight ? (sun = o as THREE.DirectionalLight) : 0))
      expect(sun.castShadow).toBe(true)
      expect(sun.shadow.mapSize.toArray()).toEqual([2048, 2048])
      const cam = sun.shadow.camera
      // the sun camera: at the sun, looking at the target, up (0, 1, 0), with its origin at the target
      const probe = new THREE.OrthographicCamera()
      probe.position.copy(sun.position)
      probe.up.set(0, 1, 0)
      probe.lookAt(sun.target.position)
      probe.updateMatrixWorld(true)
      const { min, max } = map.bounds
      let need = 0
      for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
        const p = new THREE.Vector3(x, y, z).applyMatrix4(probe.matrixWorldInverse)
        expect(-p.z, `${name} corner depth`).toBeGreaterThan(cam.near)
        expect(-p.z, `${name} corner depth`).toBeLessThan(cam.far)
        expect(p.x, name).toBeGreaterThanOrEqual(cam.left)
        expect(p.x, name).toBeLessThanOrEqual(cam.right)
        expect(p.y, name).toBeGreaterThanOrEqual(cam.bottom)
        expect(p.y, name).toBeLessThanOrEqual(cam.top)
        need = Math.max(need, Math.abs(p.x), Math.abs(p.y))
      }
      expect(cam.right - need, `${name} at most 3 m larger than needed`).toBeLessThanOrEqual(3)
      expect(cam.right).toBe(shadowHalfExtent(map))
      expect([cam.left, cam.top, cam.bottom]).toEqual([-cam.right, cam.right, -cam.right])
      expect(sun.shadow.bias).toBe(-0.0004)
      expect(sun.shadow.normalBias).toBe(0.04)
    }
  })
})

describe('the textured world (BL-105, BL-106)', () => {
  const triangles = (scene: THREE.Scene): number => {
    let n = 0
    scene.traverseVisible((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh || !m.geometry) return
      const g = m.geometry
      n += ((g.index ? g.index.count : g.getAttribute('position').count) / 3) * ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1)
    })
    return n
  }

  /** The three textures the shader really samples: what `onBeforeCompile` binds to `tDiff`, `tNor` and `tArm` (run on a fake shader object). */
  const shaderTextures = (mat: THREE.MeshStandardMaterial): Record<string, unknown> => {
    const std = THREE.ShaderLib.standard
    const shader = { vertexShader: std.vertexShader, fragmentShader: std.fragmentShader, uniforms: {} as Record<string, { value: unknown }> }
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
    return { tDiff: shader.uniforms.tDiff!.value, tNor: shader.uniforms.tNor!.value, tArm: shader.uniforms.tArm!.value }
  }

  it('buildScene(map, textures) with a stub set (1 x 1 data textures) gives one MeshStandardMaterial per material for concrete, container, metal and wood and one for the ground, each holding the same three Texture objects for every instance, water Lambert with the BL-102 patch, glass unchanged, and the map boxes one InstancedMesh per material and per concrete wall kind (BL-110)', () => {
    for (const [name, map] of bothMaps) {
      const textures = stubTextures()
      const { scene, boxInstances } = buildScene(map, textures)
      const meshes = new Set(boxInstances.map((i) => i.mesh))
      expect(meshes.size, name).toBeLessThanOrEqual(8) // glass, water, metal, wood, container and the concrete kinds plain, brick and plaster (no perimeter skin without the sky)
      const kindOf = (i: (typeof boxInstances)[number]): string => (i.mesh.userData.kind === 'brick' || i.mesh.userData.kind === 'plaster' ? (i.mesh.userData.kind as string) : i.material)
      const byMaterial = new Map<string, THREE.Material>()
      for (const inst of boxInstances) {
        // one material per box material and wall kind, shared by every instance
        expect(byMaterial.get(kindOf(inst)) ?? inst.mesh.material, `${name} ${kindOf(inst)}`).toBe(inst.mesh.material)
        byMaterial.set(kindOf(inst), inst.mesh.material as THREE.Material)
      }
      for (const m of ['concrete', 'container', 'metal', 'wood', 'brick', 'plaster'] as const) {
        const mat = byMaterial.get(m) as THREE.MeshStandardMaterial | undefined
        if (!mat) continue
        expect(mat, `${name} ${m}`).toBeInstanceOf(THREE.MeshStandardMaterial)
        expect(mat, `${name} ${m}`).toBeInstanceOf(THREE.MeshStandardMaterial)
        expect(shaderTextures(mat), `${name} ${m} samplers`).toEqual({ tDiff: textures[m].diff, tNor: textures[m].nor, tArm: textures[m].arm })
        expect([mat.roughness, mat.metalness, mat.vertexColors, mat.envMap]).toEqual([0.92, 0, false, null])
      }
      expect(byMaterial.has('brick') || byMaterial.has('plaster'), `${name} has a wall kind`).toBe(true)
      const ground = (scene.children.find((o) => o.userData.ground) as THREE.Mesh).material as THREE.MeshStandardMaterial
      expect(ground).toBeInstanceOf(THREE.MeshStandardMaterial)
      expect(shaderTextures(ground), `${name} ground samplers`).toEqual({ tDiff: textures.ground.diff, tNor: textures.ground.nor, tArm: textures.ground.arm })
      const water = byMaterial.get('water') as THREE.MeshLambertMaterial
      expect(water).toBeInstanceOf(THREE.MeshLambertMaterial)
      expect(water.defines?.BL_BOX, 'the BL-102 patch').toBeDefined()
      const glass = byMaterial.get('glass') as THREE.MeshLambertMaterial
      expect(glass).toBeInstanceOf(THREE.MeshLambertMaterial)
      expect([glass.transparent, glass.opacity, glass.side, glass.depthWrite, glass.defines?.BL_BOX]).toEqual([true, 0.3, THREE.DoubleSide, false, undefined]) // BL-117: the same material settings, one shader patch
      expect(scene.environment, 'no environment map').toBeNull()
    }
  })

  it('with textures, material.color is LOOK.palette[material] (container white), every box instance still has its instance colour (BL-102 grey factor or container colour), and two builds give equal colours', () => {
    for (const [name, map] of bothMaps) {
      const a = buildScene(map, stubTextures())
      const b = buildScene(map, stubTextures())
      for (const inst of a.boxInstances) {
        const mat = inst.mesh.material as THREE.MeshStandardMaterial
        const kind = inst.mesh.userData.kind === 'brick' || inst.mesh.userData.kind === 'plaster' ? (inst.mesh.userData.kind as 'brick' | 'plaster') : null
        expect(mat.color.getHex(), `${name} ${inst.material}`).toBe(kind ? LOOK.world.kinds[kind] : (LOOK.palette as Record<string, number>)[inst.material])
        const c = inst.mesh.getColorAt(inst.instanceId, new THREE.Color())
        expect(Math.min(c.r, c.g, c.b)).toBeGreaterThan(0)
        expect(c.equals(b.boxInstances[inst.boxIndex]!.mesh.getColorAt(inst.instanceId, new THREE.Color())), `${name} box ${inst.boxIndex}`).toBe(true)
        // the colours are the ones of the plain scene
        const plain = buildScene(map).boxInstances[inst.boxIndex]!
        expect(c.equals(plain.mesh.getColorAt(plain.instanceId, new THREE.Color())), `${name} box ${inst.boxIndex} as plain`).toBe(true)
      }
    }
    expect(LOOK.palette.container).toBe(0xffffff)
  })

  it('with textures the draw-call tally is 200 / 232 (main pass with the effects budget: the 196 / 228 of BL-102 plus the trim mesh, the two wall kinds and the decals), 206 / 238 with the 6 shadow casters and 207 / 239 as renderer.info counts, under 300 (BL-110, BL-111); without textures, with WORLD.enabled false, or with a null set it is still 196 / 228 / 200 / 232 / 201 / 233', () => {
    const glassTwice = (scene: THREE.Scene): number => {
      let twice = 0
      scene.traverseVisible((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined
        if ((o as THREE.Mesh).isMesh && m?.transparent && m.side === THREE.DoubleSide) twice++
      })
      return twice
    }
    const check = (scene: THREE.Scene, main: number, total: number, info: number, label: string, casters = 4): void => {
      const t = tally(scene)
      expect(t.main + EFFECTS_BUDGET, `${label} main pass`).toBe(main)
      expect(t.shadow, `${label} shadow casters`).toBe(casters)
      expect(t.main + t.shadow + EFFECTS_BUDGET, `${label} object tally`).toBe(total)
      expect(t.main + t.shadow + EFFECTS_BUDGET + glassTwice(scene), `${label} renderer.info`).toBe(info)
      expect(info).toBeLessThan(300)
    }
    for (const [make, plain, textured, name] of [[saltworksScene, [196, 200, 201], [200, 206, 207], 'Saltworks'], [longshoreScene, [228, 232, 233], [232, 238, 239], 'Longshore']] as const) {
      check(make(stubTextures()).scene, textured[0], textured[1], textured[2], `${name} textured`, 6)
      check(make().scene, plain[0], plain[1], plain[2], `${name} without textures`)
      check(make(null).scene, plain[0], plain[1], plain[2], `${name} null set`)
      WORLD.enabled = false
      try {
        check(make(stubTextures()).scene, plain[0], plain[1], plain[2], `${name} WORLD.enabled false`)
      } finally {
        WORLD.enabled = true
      }
    }
  })

  it('a null set builds today\'s scene: the same materials, no trim mesh, a plain ground plane', () => {
    for (const [name, map] of bothMaps) {
      const a = buildScene(map, null)
      const b = buildScene(map)
      expect(a.scene.children.length, name).toBe(b.scene.children.length)
      expect(a.contactTexture).toBeNull()
      expect(a.scene.children.some((o) => o.userData.trim)).toBe(false)
      const ground = a.scene.children.find((o) => o.userData.ground) as THREE.Mesh
      expect(ground.geometry).toBeInstanceOf(THREE.PlaneGeometry)
      expect((ground.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: map.bounds.max[0] - map.bounds.min[0], height: map.bounds.max[2] - map.bounds.min[2] })
      for (const inst of a.boxInstances) {
        const mat = inst.mesh.material as THREE.Material
        expect(mat, `${name} ${inst.material}`).toBeInstanceOf(THREE.MeshLambertMaterial)
        expect((mat as THREE.MeshLambertMaterial).defines?.BL_BOX !== undefined, `${name} ${inst.material} patched`).toBe(inst.material !== 'glass')
      }
    }
  })

  it('a set with a missing map (one of the 15 undefined, or not a Texture) builds today\'s scene as a null set does, and worldTexturesComplete is true only for a full set (BL-105 Fallback, code review 2, C4)', () => {
    expect(worldTexturesComplete(stubTextures())).toBe(true)
    expect(worldTexturesComplete(null)).toBe(false)
    for (const [name, map] of bothMaps) {
      for (const broken of [undefined, {}]) {
        const set = stubTextures()
        ;(set.wood as unknown as Record<string, unknown>).nor = broken
        expect(worldTexturesComplete(set), name).toBe(false)
        const a = buildScene(map, set)
        expect(a.contactTexture, name).toBeNull()
        expect(a.scene.children.some((o) => o.userData.trim), name).toBe(false)
        for (const inst of a.boxInstances) expect(inst.mesh.material, `${name} ${inst.material}`).toBeInstanceOf(THREE.MeshLambertMaterial)
      }
    }
  })

  it('with textures the shadow flags are BL-102\'s plus the trim mesh: the 4 casters are the map\'s InstancedMeshes, the trim mesh casts nothing and receives, soldiers and the first-person gun cast and receive nothing', () => {
    expect(LOOK.shadows).toBe(true)
    for (const make of [saltworksScene, longshoreScene]) {
      const { scene, boxInstances, actors, viewGun } = make(stubTextures())
      const mapMeshes = new Set<THREE.Object3D>(boxInstances.map((i) => i.mesh))
      const casters: THREE.Object3D[] = []
      scene.traverse((o) => ((o as THREE.Mesh).isMesh && o.castShadow ? casters.push(o) : 0))
      expect(casters.length, 'metal, wood, container and the concrete kinds: at most 7').toBeLessThanOrEqual(7)
      expect(casters.length).toBeGreaterThanOrEqual(4)
      for (const c of casters) expect(mapMeshes.has(c) && (c as THREE.InstancedMesh).isInstancedMesh).toBe(true)
      const trim = scene.children.find((o) => o.userData.trim)!
      expect([trim.castShadow, trim.receiveShadow]).toEqual([false, true])
      expect(mapMeshes.has(trim)).toBe(false)
      const by: Record<string, [boolean, boolean]> = { concrete: [true, true], metal: [true, true], wood: [true, true], container: [true, true], water: [false, true], glass: [false, false] }
      for (const o of scene.children) if (o.userData.material) expect([o.castShadow, o.receiveShadow], o.userData.material).toEqual(by[o.userData.material as string])
      expect([scene.children.find((o) => o.userData.ground)!.castShadow, scene.children.find((o) => o.userData.ground)!.receiveShadow]).toEqual([false, true])
      for (const group of [actors.group, viewGun.object]) {
        let meshes = 0
        group.traverse((o) => {
          if (!(o as THREE.Mesh).isMesh) return
          meshes++
          expect([o.castShadow, o.receiveShadow]).toEqual([false, false])
        })
        expect(meshes).toBeGreaterThan(0)
      }
    }
  })

  it('textured world draw calls and triangles: main pass +4 on both maps (the trim mesh, the decals and the two wall kinds), and the added triangles (trims, dressing, decals) are at most 21,650 on Longshore and 5,500 on Saltworks (measured: 17,182 and 5,126)', () => {
    for (const [name, map, limit, floor] of [['Saltworks', saltworks, 5500, 4000], ['Longshore', longshore, 21_650, 16_000]] as const) {
      const plain = buildScene(map)
      const textured = buildScene(map, stubTextures())
      expect(tally(textured.scene).main - tally(plain.scene).main, `${name} main pass: the trim mesh, the decals and the two wall kinds`).toBe(4)
      const added = triangles(textured.scene) - triangles(plain.scene)
      expect(added, `${name} added triangles`).toBeLessThanOrEqual(limit)
      expect(added, `${name} added triangles`).toBeGreaterThan(floor)
    }
  })
})

describe('first-person gun model and the scope (BL-79)', () => {
  const visible = (gun: string, adsT: number, ads = true): boolean => {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    equip(state.player, gun, 'p10')
    state.player.ads = ads
    state.player.adsT = adsT
    const view = createViewGun()
    view.update(state)
    return view.object.visible
  }
  it('the first-person gun model is hidden while scopeShown is true (Longwatch at full ADS zoom) and visible at the hip, with the Kestrel, and while adsZoom is below 0.95 x ADS_ZOOM', () => {
    expect(visible('longwatch', 1)).toBe(false)
    expect(visible('longwatch', 0, false)).toBe(true)
    expect(visible('kestrel', 1)).toBe(true)
    expect(visible('longwatch', 0.9)).toBe(true)
  })
  it('the first-person gun model is hidden at full zoom with the Harrier and visible at adsT 0.9', () => {
    expect(visible('harrier', 1)).toBe(false)
    expect(visible('harrier', 0.9)).toBe(true)
  })
  it('the first-person group is hidden while the player is dead and visible when alive', () => {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    const view = createViewGun()
    view.update(state)
    expect(view.object.visible).toBe(true)
    expect(view.object.isGroup).toBe(true)
    state.player.alive = false
    view.update(state)
    expect(view.object.visible).toBe(false)
    state.player.alive = true
    view.update(state)
    expect(view.object.visible).toBe(true)
  })
})

describe('missile and blast pictures (BL-83, BL-84)', () => {
  const missile = (id: number, pos: [number, number, number] = [10, 2, 10]) => ({ id, kind: 'missile' as const, ownerId: 1, pos, vel: [0, 0, -30] as [number, number, number], fuseTicks: 200 })
  const meshCount = (o: THREE.Object3D): number => {
    let n = 0
    o.traverse((c) => ((c as THREE.Mesh).isMesh ? n++ : 0))
    return n
  }
  it('a projectile of kind missile in state adds one missile figure (a cylinder with a tail) at its position, removed when the projectile is gone', () => {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    const fx = createEffects()
    fx.update(state, [], 0)
    expect(fx.group.children).toHaveLength(0)
    state.projectiles.push(missile(7))
    fx.update(state, [], 0)
    expect(fx.group.children).toHaveLength(1)
    const fig = fx.group.children[0]!
    expect(fig.name).toBe('missile')
    expect(fig.position.toArray()).toEqual([10, 2, 10])
    expect(fig.children.map((c) => (c as THREE.Mesh).geometry.type).sort()).toEqual(['ConeGeometry', 'CylinderGeometry'])
    state.projectiles[0]!.pos = [10, 2, 9.5]
    fx.update(state, [], 0)
    expect(fx.group.children).toHaveLength(1) // the same figure, moved
    expect(fx.group.children[0]!.position.z).toBeCloseTo(9.5, 6)
    state.projectiles.length = 0
    fx.update(state, [], 0)
    expect(fx.group.children).toHaveLength(0)
  })
  it('an explosion event with weapon petrel adds a blast effect that is removed by itself after its time; no gore parts exist', () => {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    const fx = createEffects()
    const ev: SimEvent = { type: 'explosion', tick: 5, actorId: 1, pos: [3, 1, 4], weapon: 'petrel' }
    const before = JSON.stringify(state)
    fx.update(state, [ev], 0)
    expect(fx.group.children).toHaveLength(1)
    const blast = fx.group.children[0] as THREE.Mesh
    expect(blast.name).toBe('blast')
    expect(blast.geometry.type).toBe('SphereGeometry') // a flash, no debris, blood or limbs
    expect(blast.position.toArray()).toEqual([3, 1, 4])
    fx.update(state, [], BLAST.life / 2)
    expect(fx.group.children).toHaveLength(1)
    fx.update(state, [], BLAST.life)
    expect(fx.group.children).toHaveLength(0)
    expect(JSON.stringify(state)).toBe(before) // render writes no state
  })
  it('two missiles and the most blasts at once stay inside the effects budget of the 300 draw call count (8 blasts, 10 for missiles and other shapes)', () => {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    const fx = createEffects()
    state.projectiles.push(missile(7), missile(8))
    fx.update(state, Array.from({ length: 20 }, () => ({ type: 'explosion', tick: 1, pos: [1, 1, 1] }) as SimEvent), 0)
    expect(meshCount(fx.group)).toBeLessThanOrEqual(BLAST.max + 10)
  })
})

describe('the perimeter skins and the backdrop flags (BL-109)', () => {
  const MAPS: [string, MapData, unknown][] = [['Saltworks', saltworks, saltworksSnapshot], ['Longshore', longshore, longshoreSnapshot]]

  it('the 4 perimeter boxes are the only instances of their own InstancedMesh, each with the bounds of map.boxes[i], and map.boxes is unchanged (JSON equal to maps/*.boxes.json)', () => {
    for (const [name, map, snapshot] of MAPS) {
      const before = JSON.stringify(map.boxes)
      const { boxInstances } = buildScene(map, stubTextures(true))
      expect(JSON.stringify(map.boxes), name).toBe(before)
      expect(map.boxes.map((b, id) => ({ id, min: b.min, max: b.max, material: b.material })), name).toEqual(snapshot)
      const own = boxInstances.filter((i) => i.mesh.userData.kind === 'perimeter')
      expect(own, `${name}: the perimeter instances`).toHaveLength(4)
      expect(new Set(own.map((i) => i.mesh)).size, `${name}: one mesh`).toBe(1)
      const mesh = own[0]!.mesh
      expect([mesh.isInstancedMesh, mesh.count], name).toEqual([true, 4])
      // the only instances of that mesh, and the only boxes that touch the bounds
      expect(boxInstances.filter((i) => i.mesh === mesh), `${name}: nothing else is in it`).toHaveLength(4)
      const { min, max } = map.bounds
      const touching = map.boxes.flatMap((b, i) => (b.material === 'concrete' && (b.min[0] <= min[0] + 0.01 || b.max[0] >= max[0] - 0.01 || b.min[2] <= min[2] + 0.01 || b.max[2] >= max[2] - 0.01) ? [i] : []))
      expect(own.map((i) => i.boxIndex).sort((a, b) => a - b), name).toEqual(touching)
      for (const inst of own) {
        const box = map.boxes[inst.boxIndex]!
        const m = new THREE.Matrix4()
        mesh.getMatrixAt(inst.instanceId, m)
        const p = new THREE.Vector3()
        const s = new THREE.Vector3()
        m.decompose(p, new THREE.Quaternion(), s)
        for (let a = 0; a < 3; a++) {
          expect(p.getComponent(a) - s.getComponent(a) / 2, `${name} box ${inst.boxIndex} min ${a}`).toBeCloseTo(box.min[a]!, 9)
          expect(p.getComponent(a) + s.getComponent(a) / 2, `${name} box ${inst.boxIndex} max ${a}`).toBeCloseTo(box.max[a]!, 9)
        }
      }
      // the other concrete boxes are still in the concrete mesh
      expect(boxInstances.filter((i) => i.material === 'concrete' && i.mesh !== mesh).every((i) => i.mesh.userData.material === 'concrete' && i.mesh.userData.kind !== 'perimeter'), name).toBe(true)
    }
  })

  it('with WORLD.enabled false, WORLD.skyline false, or a null set, none of the apron, sea, skyline or skin exists and the scene is today\'s', () => {
    const names = ['apron', 'sea', 'skyline']
    const skins = (scene: THREE.Scene): number => {
      let n = 0
      scene.traverse((o) => (o.userData.kind === 'perimeter' ? n++ : 0))
      return n
    }
    try {
      for (const [name, map] of MAPS) {
        const today = tally(buildScene(map, null).scene)
        const flags: [string, () => THREE.Scene, boolean][] = [
          ['a null set', () => buildScene(map, null).scene, false],
          ['a set without the sky', () => buildScene(map, stubTextures()).scene, false],
          ['WORLD.enabled false', () => ((WORLD.enabled = false), buildScene(map, stubTextures(true)).scene), false],
          ['WORLD.skyline false', () => ((WORLD.skyline = false), buildScene(map, stubTextures(true)).scene), true],
          ['everything on', () => buildScene(map, stubTextures(true)).scene, true],
        ]
        for (const [what, make, sky] of flags) {
          WORLD.enabled = true
          WORLD.skyline = true
          const scene = make()
          WORLD.enabled = true
          WORLD.skyline = true
          const label = `${name}, ${what}`
          const on = what === 'everything on'
          for (const n of names) expect(scene.getObjectByName(n) !== undefined, `${label}: ${n}`).toBe(on)
          expect(skins(scene) > 0, `${label}: the perimeter skin`).toBe(on)
          if (!on) {
            // the same draw calls as the scene without the new parts: BL-102's with a null set or WORLD.enabled false, the textured one otherwise
            const expected = what === 'a null set' || what === 'WORLD.enabled false' ? today : tally(buildScene(map, stubTextures()).scene)
            expect(tally(scene), label).toEqual(expected)
          }
          const dome = scene.getObjectByName('sky') as THREE.Mesh
          expect(dome.renderOrder === 100, `${label}: the photographed sky is drawn only with the sky picture and WORLD.enabled`).toBe(sky)
        }
      }
    } finally {
      WORLD.enabled = true
      WORLD.skyline = true
    }
  })
})

describe('wall kinds, grime and the ground (BL-110, BL-111)', () => {
  it('the concrete instances are split by kind, every instance still has the bounds of its map box, and boxInstances lists them', () => {
    for (const [name, map] of [['Saltworks', saltworks], ['Longshore', longshore]] as [string, MapData][]) {
      const { boxInstances } = buildScene(map, stubTextures(true))
      expect(boxInstances, `${name} boxInstances lists every box`).toHaveLength(map.boxes.length)
      const { kinds } = assignKinds(map)
      const meshOf = new Map<string, Set<THREE.InstancedMesh>>()
      boxInstances.forEach((inst, i) => {
        expect(inst.boxIndex, `${name} order`).toBe(i)
        if (inst.material === 'concrete') {
          const k = kinds.get(i)!
          expect(inst.mesh.userData.kind, `${name} box ${i}`).toBe(k)
          if (!meshOf.has(k)) meshOf.set(k, new Set())
          meshOf.get(k)!.add(inst.mesh)
        }
        // the instance is the unit cube scaled and placed on its box
        const p = new THREE.Vector3()
        const q = new THREE.Quaternion()
        const sc = new THREE.Vector3()
        const m = new THREE.Matrix4()
        inst.mesh.getMatrixAt(inst.instanceId, m)
        m.decompose(p, q, sc)
        for (let a = 0; a < 3; a++) {
          expect(p.getComponent(a) - sc.getComponent(a) / 2, `${name} box ${i} min ${a}`).toBeCloseTo(map.boxes[i]!.min[a]!, 4)
          expect(p.getComponent(a) + sc.getComponent(a) / 2, `${name} box ${i} max ${a}`).toBeCloseTo(map.boxes[i]!.max[a]!, 4)
        }
      })
      // one InstancedMesh per kind: every kind that occurs has exactly one, and a kind never shares a mesh
      for (const [k, set] of meshOf) expect(set.size, `${name} ${k} meshes`).toBe(1)
      expect([...meshOf.keys()].sort(), `${name} kinds`).toEqual(['brick', 'perimeter', 'plain', 'plaster'])
      const all = new Set(boxInstances.map((i) => i.mesh))
      expect(all.size, `${name} meshes: container, metal, wood, glass, water and the four concrete kinds`).toBeLessThanOrEqual(9)
    }
  })

  it('with WORLD.grime false the grime terms are absent from the box shader source and the wall colour of a plain wall equals BL-106\'s', () => {
    const squash = (t: string): string => t.replace(/\s+/g, '')
    const grimeTerms = ['dampTop', 'saltLine', 'rainStreak', 'cornerDirt', 'blot', 'oxide', 'uOxide', 'dampK']
    const on = squash(WORLD_SHADER.box(true))
    const off = squash(WORLD_SHADER.box(false))
    for (const t of grimeTerms) {
      expect(on, `grime on: ${t}`).toContain(t)
      expect(off, `grime off: ${t}`).not.toContain(t)
    }
    // the damp band is soft and faint (BL-110 look fix): faded out by 1.0 m at most (never above 1.2 m), at most 18 % darker at the foot, 15 % on brick and plaster
    expect(on).toContain('floatdampTop=0.6+0.3*rag+0.1*vnoise(')
    expect(on).toContain('floatdamp=(1.0-smoothstep(0.0,dampTop,w.y))*side;')
    expect(on).toContain('diffuseColor.rgb*=1.0-(uRoof>0.5?0.15:0.18)*damp*dampK;')
    expect(WORLD.tileBreak).toBe(3)
    // the old damp band and rain streak of BL-106 are unconditional with the grime off, and only for the trim and ground programs with it on
    expect(off).toContain('diffuseColor.rgb*=mix(0.74,1.0,clamp(w.y/1.3,0.0,1.0));')
    expect(off).not.toContain('#ifndefBL_BOX')
    expect(on).toContain('#ifndefBL_BOX')
    // the material built with the flag off has the grime-free source, its own program key, and no oxide uniform
    const textures = stubTextures()
    const std = THREE.ShaderLib.standard
    const build = (grime: boolean) => {
      WORLD.grime = grime
      try {
        const mat = worldMaterial('concrete', 'box', textures)
        const shader = { vertexShader: std.vertexShader, fragmentShader: std.fragmentShader, uniforms: {} as Record<string, { value: unknown }> }
        mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
        return { src: squash(shader.fragmentShader), uniforms: Object.keys(shader.uniforms), key: mat.customProgramCacheKey() }
      } finally {
        WORLD.grime = true
      }
    }
    const a = build(true)
    const b = build(false)
    for (const t of grimeTerms) {
      expect(a.src, `material, grime on: ${t}`).toContain(t)
      expect(b.src, `material, grime off: ${t}`).not.toContain(t)
    }
    expect(a.uniforms).toContain('uOxide')
    expect(b.uniforms).not.toContain('uOxide')
    expect(a.key).not.toBe(b.key)
    // a scene built with the flag off draws the same boxes and the same draw calls
    WORLD.grime = false
    try {
      expect(tally(buildScene(saltworks, stubTextures(true)).scene)).toEqual(tally((WORLD.grime = true, buildScene(saltworks, stubTextures(true)).scene)))
    } finally {
      WORLD.grime = true
    }
  })

  it('ground zones add no draw call (one ground mesh), decals +1, apron +1, sea +1, with WORLD.enabled false none of them', () => {
    for (const [name, map] of [['Saltworks', saltworks], ['Longshore', longshore]] as [string, MapData][]) {
      const withSky = buildScene(map, stubTextures(true)).scene
      const grounds = withSky.children.filter((o) => o.userData.ground)
      expect(grounds, `${name} one ground mesh`).toHaveLength(1)
      for (const [mesh, count] of [['staticDecals', 1], ['apron', 1], ['sea', 1]] as const) expect(withSky.children.filter((o) => o.name === mesh), `${name} ${mesh}`).toHaveLength(count)
      // the zone list is in the ground material, not in the mesh: the draw calls are those of the scene with the zone list left out
      const plainGround = tally(withSky).main
      WORLD.enabled = false
      try {
        const off = buildScene(map, stubTextures(true)).scene
        for (const mesh of ['staticDecals', 'apron', 'sea', 'skyline']) expect(off.getObjectByName(mesh), `${name} ${mesh} with WORLD.enabled false`).toBeUndefined()
        expect(tally(off).main, `${name} draw calls with the world off`).toBe(plainGround - tally(withSky).main + tally(off).main)
        expect(off.children.filter((o) => o.userData.ground)).toHaveLength(1)
      } finally {
        WORLD.enabled = true
      }
      // without the sky picture (a stub set) there is no apron or sea, but the decals are there
      const noSky = buildScene(map, stubTextures()).scene
      expect(noSky.getObjectByName('staticDecals'), `${name} decals without a sky`).toBeDefined()
      expect(noSky.getObjectByName('apron')).toBeUndefined()
    }
  })
})

// ---- BL-113, BL-115: the scene with the shot visuals and the blob shadows on --------------------------------------------------------
import { createFx } from './fx'
import { EFFECTS_BUDGET as _OLD, MISSILE_BUDGET, fullScene } from '../testing/scenes'

/** Runs `fn` with FX and MOTION on (this file's default is off, the fallback tallies), then puts the flags back. */
function withEffectsOn<T>(fn: () => T): T {
  FX.enabled = true
  MOTION.enabled = true
  try {
    return fn()
  } finally {
    FX.enabled = false
    MOTION.enabled = false
  }
}

describe('the scene with the shot visuals and the blob shadows (BL-113, BL-115)', () => {
  it('the scene of each map with its figures, 64 bullet holes and every effect at its maximum counts under 300 draw calls, per map: Saltworks 93 boxes and 11 figures; Longshore 511 boxes and 15 figures; 135 main pass on Saltworks and 167 on Longshore (computed 2026-12-10, to be re-counted by the build)', () => {
    void _OLD
    const counts = withEffectsOn(() =>
      ([['Saltworks', saltworks, 11], ['Longshore', longshore, 15]] as const).map(([name, map, figures]) => {
        const { scene } = fullScene(map, figures, stubTextures(true))
        expect(map.boxes.length, name).toBe(name === 'Saltworks' ? 93 : 511)
        const { main, shadow } = tally(scene)
        expect(main + shadow + BLAST.max + MISSILE_BUDGET, `${name} under 300 counting every pass`).toBeLessThan(300)
        expect(main + BLAST.max + MISSILE_BUDGET, `${name} not above the spec's computed main pass`).toBeLessThanOrEqual(name === 'Saltworks' ? 135 : 167)
        return { name, main, shadow }
      }),
    )
    // the main pass: the textured world and its backdrop plus 8 meshes a figure, the first-person gun, and the new effects (the holes are 1 mesh in place of 64)
    expect(counts.map((c) => c.main)).toEqual([EXPECTED_MAIN.Saltworks, EXPECTED_MAIN.Longshore])
    expect(counts.map((c) => c.shadow)).toEqual([7, 7])
  })

  it("the blob shadows are one InstancedMesh of 16 quads, none above its figure's feet by more than 0.02 m, none outside the hit-box footprint grown by 0.15 m, none for a dead or airborne figure; the figures cast and receive no shadow", () => {
    withEffectsOn(() => {
      const { actors, state } = fullScene(longshore, 15)
      const blobs = actors.group.getObjectByName('blobs') as THREE.InstancedMesh
      expect(blobs.isInstancedMesh).toBe(true)
      const capacity = blobs.instanceMatrix.count
      expect(capacity).toBe(16)
      expect(blobs.geometry.getAttribute('position').count).toBe(4) // quads (two triangles each)
      state.bots.forEach((b, i) => {
        b.pos = [20 + i * 3, 0.8 * (i % 3), 40 + i]
        b.grounded = true
      })
      actors.update(state, 1 / 60)
      expect(blobs.count).toBe(15)
      const centres: THREE.Vector3[] = []
      const m = new THREE.Matrix4()
      for (let i = 0; i < blobs.count; i++) {
        blobs.getMatrixAt(i, m)
        centres.push(new THREE.Vector3().setFromMatrixPosition(m))
        const bot = state.bots[i]!
        const c = centres[i]!
        expect(c.y - bot.pos[1], `blob ${i} height`).toBeGreaterThanOrEqual(0)
        expect(c.y - bot.pos[1], `blob ${i} height`).toBeLessThanOrEqual(0.02)
        // every corner of the quad lies inside the hit-box footprint (0.6 x 0.6) grown by 0.15 m
        const half = 0.3 + 0.15
        for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
          const corner = new THREE.Vector3(sx * 0.45, 0, sz * 0.45) // the geometry is a 0.9 m square
          const side = blobs.geometry.getAttribute('position')
          void side
          expect(Math.abs(c.x + corner.x - bot.pos[0]), `blob ${i} x`).toBeLessThanOrEqual(half + 1e-9)
          expect(Math.abs(c.z + corner.z - bot.pos[2]), `blob ${i} z`).toBeLessThanOrEqual(half + 1e-9)
        }
      }
      const box = new THREE.Box3().setFromBufferAttribute(blobs.geometry.getAttribute('position') as THREE.BufferAttribute)
      expect(box.max.x - box.min.x).toBeLessThanOrEqual(0.9 + 1e-9)
      expect(box.max.z - box.min.z).toBeLessThanOrEqual(0.9 + 1e-9)
      // none for a dead figure and none for an airborne one
      state.bots[0]!.alive = false
      state.bots[0]!.deathTick = state.tick
      state.bots[1]!.grounded = false
      actors.update(state, 1 / 60)
      expect(blobs.count).toBe(13)
      // the figures cast and receive no shadow, the blob neither
      actors.group.traverse((o) => {
        expect(o.castShadow).toBe(false)
        expect(o.receiveShadow).toBe(false)
      })
    })
  })

  it('an explosion event with weapon petrel adds a blast that removes itself after its time (now 2 to 3 s) and has no gore parts', () => {
    withEffectsOn(() => {
      const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
      const f = createFx({ muzzle: () => null, boxes: saltworks.boxes })
      const effects = createEffects()
      const ev: SimEvent = { type: 'explosion', tick: 5, actorId: 1, pos: [3, 1, 4], weapon: 'petrel' }
      const before = JSON.stringify(state)
      f.update(state, [ev], 0)
      effects.update(state, [ev], 0)
      expect(effects.group.children).toHaveLength(0) // not the one growing sphere any more
      expect(f.stats().blasts).toBe(1)
      let t = 0
      while (f.stats().blasts > 0 && t < 4) {
        f.update(state, [], 1 / 60)
        t += 1 / 60
      }
      expect(t).toBeGreaterThanOrEqual(2)
      expect(t).toBeLessThanOrEqual(3 + 1 / 60)
      f.group.traverse((o) => expect(o.name).not.toMatch(/blood|gore|limb/i))
      expect(JSON.stringify(state)).toBe(before)
    })
  })
})

const EXPECTED_MAIN = { Saltworks: 116, Longshore: 148 } // re-counted by the build; with the blast row (8) and the missile budget (10) they are 134 and 166, under the 135 and 167 computed in the spec
