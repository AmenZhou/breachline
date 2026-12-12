// The world scene built from the same box list as the collision world (BL-9): one instance per box. The look (palette, light, sky,
// fog, surface detail, shadows) is BL-102; its numbers are in look.ts.
import * as THREE from 'three'
import type { MapData } from '../map/map'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { assignKinds, buildDressing, buildTrims, contactGrid, contactTexture, groundGeometry, seamMasks } from './detail'
import { BACKDROP, backdropKind, buildBackdrop, seaMaterial } from './backdrop'
import { glassMaterial } from './glass'
import { makeAtlas } from './gentex'
import { applySurfaceDetail, createSky, hash, LOOK, sunDirection, shadowHalfExtent, worldSunDirection } from './look'
import { createHdrSky, skyUniforms } from './sky'
import { buildDecals } from './staticdecals'
import { figureMaterial } from './surface'
import { type FigureDetail, WORLD, type WorldMaterial, type WorldTextures, worldMaterial, worldSky, worldTexturesComplete } from './world'
import { zonesOf } from './zones'

const POINT_COLORS = { A: 0x5b8db8, B: 0xd8d8d8, C: 0xd9822b }

/** One map box as drawn: instance `instanceId` of `mesh` (BL-9, BL-88). `matrix` places the unit cube on the box. */
export interface BoxInstance {
  boxIndex: number
  material: string
  mesh: THREE.InstancedMesh
  instanceId: number
  matrix: THREE.Matrix4
}

export interface BuiltScene {
  scene: THREE.Scene
  /** One instance per map box, in the same order as `map.boxes` (entry i is box i). One InstancedMesh per material. */
  boxInstances: BoxInstance[]
  /** The baked ground-contact grid of BL-106, which `createRenderer` uploads with the 27 files; null without textures. */
  contactTexture: THREE.DataTexture | null
  /** The decal atlas of BL-111 (drawn in code), uploaded with the files; null when the map has no decals. */
  decalAtlas: THREE.Texture | null
}

/** Puts the sky dome on the camera. Called once per frame after `applyCamera` and before `renderer.render`. */
export function followCamera(scene: THREE.Scene, camera: THREE.Camera): void {
  const sky = scene.userData.sky as THREE.Object3D | undefined
  if (sky) sky.position.copy(camera.position)
}

/**
 * Builds every shader program the match can show before the first live frame, so none compiles during play (BL-102). A program
 * depends on the material and the object kind, not on the geometry, so one stand-in per material kind that is not in the scene
 * yet covers every team and gun class: the figure material (opaque and fading, BL-40, made by `figureMaterial` with the same `envMap`
 * as the figures, because a program with an environment map differs from one without it), the missile body and tail, and the
 * blast and bullet-hole material. `compile` prepares every material in the scene; it does not build the shadow depth programs,
 * so one frame is drawn as well. The stand-ins are removed again and their materials are returned: after a lost context the
 * caller passes them back as `previous`, which are disposed first (their programs died with the context), so a restore replaces
 * the five materials instead of adding five more.
 */
export function precompileScene(
  gl: Pick<THREE.WebGLRenderer, 'compile' | 'render'>,
  scene: THREE.Scene,
  camera: THREE.Camera,
  envMap: THREE.Texture | null = null,
  previous: THREE.Material[] = [],
  detail: FigureDetail | null = null,
): THREE.Material[] {
  previous.forEach((m) => m.dispose())
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  const count = geometry.getAttribute('position').count
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3))
  geometry.setAttribute('mk', new THREE.Float32BufferAttribute(new Float32Array(count), 1))
  geometry.setAttribute('bao', new THREE.Float32BufferAttribute(new Float32Array(count).fill(1), 1))
  const materials = [
    figureMaterial('A', envMap, detail), // a figure, a gun
    Object.assign(figureMaterial('A', envMap, detail), { transparent: true, opacity: 0.5 }), // a figure fading out
    new THREE.MeshLambertMaterial({ color: 0x2a2d31 }), // missile body
    new THREE.MeshBasicMaterial({ color: 0xe07a2b }), // missile tail
    new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.8, depthWrite: false }), // blast, bullet hole
  ]
  const standIns = materials.map((m) => new THREE.Mesh(geometry, m))
  scene.add(...standIns)
  gl.compile(scene, camera)
  gl.render(scene, camera)
  scene.remove(...standIns)
  geometry.dispose()
  // Not disposed here: Material.dispose() destroys a program nobody else uses, which would undo the compile for the fading figure,
  // the missile and the blast. The five small materials live until the next restore, which replaces them.
  return materials
}

/**
 * The world scene. With the 27 textures of BL-105, BL-110 and BL-111 (and `WORLD.enabled`) the ground, concrete, container, metal and wood take the textured
 * material, the ground has a hole in each building footprint and the trim mesh of BL-106 is added; a null set, or none, gives BL-102's scene.
 */
export function buildScene(map: MapData, textures: WorldTextures | null = null): BuiltScene {
  const world = worldTexturesComplete(textures) && WORLD.enabled ? textures : null
  // BL-108: with the sky picture the dome, the light and the fog are the photographed sky's; without it BL-102's gradient look (H6)
  const skyTexture = worldSky(textures)
  const fog = skyTexture ? LOOK.world.fog : LOOK.fog
  const towardsSun = skyTexture ? worldSunDirection() : sunDirection()
  const scene = new THREE.Scene()
  scene.background = null // the sky dome draws the sky
  scene.fog = new THREE.Fog(fog.color, fog.near, fog.far)
  const skyU = skyTexture ? skyUniforms(skyTexture) : null
  const sky = skyTexture && skyU ? createHdrSky(skyTexture, skyU) : createSky()
  scene.userData.sky = sky
  scene.add(sky)

  const { min, max } = map.bounds
  const cx = (min[0] + max[0]) / 2
  const cz = (min[2] + max[2]) / 2
  const hemi = skyTexture ? LOOK.world.hemisphere : LOOK.hemisphere
  const sunLook = skyTexture ? LOOK.world.sun : LOOK.sun
  scene.add(new THREE.HemisphereLight(hemi.sky, hemi.ground, hemi.intensity))
  const sun = new THREE.DirectionalLight(sunLook.color, sunLook.intensity)
  sun.position.copy(towardsSun.clone().multiplyScalar(LOOK.sun.distance)).add(new THREE.Vector3(cx, 0, cz))
  sun.target.position.set(cx, 0, cz)
  scene.add(sun, sun.target) // a light's target outside the scene keeps its matrix at the origin
  if (LOOK.shadows) {
    const half = shadowHalfExtent(map, towardsSun)
    const sh = LOOK.shadow
    sun.castShadow = true
    sun.shadow.mapSize.set(sh.mapSize, sh.mapSize)
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: sh.near, far: sh.far })
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.bias = sh.bias
    sun.shadow.normalBias = sh.normalBias
    sun.shadow.radius = sh.radius
  }

  // the two authored maps (Longshore, Saltworks) take the realism pass of BL-110 and BL-111 (wall kinds, zones, decals, dressing); a test map keeps the plain textured look
  const authored = backdropKind(map) !== null
  const grid = world ? contactGrid(map) : null
  const contact = grid ? contactTexture(grid) : null
  let ground: THREE.Mesh
  if (world && grid && contact) {
    // the geometry is in world coordinates (a hole in each building footprint), so the mesh stays at the origin
    // BL-111: the zone list of the map (none for a map without a table: the ground is then the earth alone)
    const zones = authored ? (zonesOf(map.id) ?? []) : []
    ground = new THREE.Mesh(groundGeometry(map), worldMaterial('ground', 'ground', world, { texture: contact, rect: grid.rect }, null, { zones, skyRefl: LOOK.world.hemisphere.sky, palettes: [LOOK.palette.ground, LOOK.world.zones.asphalt, LOOK.world.zones.apron] }))
  } else {
    ground = new THREE.Mesh(new THREE.PlaneGeometry(max[0] - min[0], max[2] - min[2]), new THREE.MeshLambertMaterial({ color: LOOK.palette.ground }))
    applySurfaceDetail(ground.material as THREE.Material, 'ground')
    ground.rotation.x = -Math.PI / 2
    ground.position.set(cx, min[1], cz)
  }
  ground.userData.ground = true
  ground.receiveShadow = LOOK.shadows
  scene.add(ground)

  // One InstancedMesh per material (a unit cube scaled and placed per box), so 93 boxes cost 6 draw calls (BL-88).
  const unit = new THREE.BoxGeometry(1, 1, 1)
  // BL-109: the four perimeter boxes are an InstancedMesh of their own (key 'perimeter'), drawn with the perimeter skin; with the backdrop off they stay concrete
  const backdropOf = skyTexture && WORLD.skyline ? backdropKind(map) : null
  // BL-110: the concrete boxes are split by wall kind (plain, brick, plaster; the perimeter boxes are the perimeter skin when the backdrop is on, plain concrete otherwise)
  const kinds = world && authored ? assignKinds(map).kinds : null
  const keyOf = (i: number): string => {
    const k = kinds?.get(i)
    if (k === 'perimeter') return backdropOf ? 'perimeter' : 'concrete'
    return k && k !== 'plain' ? k : map.boxes[i]!.material
  }
  const waterOf = skyU ? backdropKind(map) : null
  const names = [...new Set(map.boxes.map((_, i) => keyOf(i)))]
  const masks = world ? seamMasks(map.boxes) : []
  const meshes = new Map(
    names.map((key) => {
      const isPerimeter = key === 'perimeter'
      const isKind = key === 'brick' || key === 'plaster'
      const name = isPerimeter ? 'concrete' : key
      const count = map.boxes.filter((_, i) => keyOf(i) === key).length
      const color = (isKind ? LOOK.world.kinds[key] : undefined) ?? (skyTexture ? (LOOK.world.palette as Record<string, number>)[name] : undefined) ?? (LOOK.palette as Record<string, number>)[name] ?? 0xff00ff
      // glass (BL-85): translucent, both faces, no depth write so the wall behind shows; no surface detail, never a shadow
      const glass = name === 'glass'
      const textured = world !== null && Object.hasOwn(WORLD.materials, name) && name !== 'ground'
      let mat: THREE.Material
      let geometry = unit
      if (textured) {
        mat = isPerimeter
          ? worldMaterial(backdropOf === 'longshore' ? 'container' : 'plaster', 'perimeter', world, null, BACKDROP.perimeter[backdropOf!])
          : worldMaterial(name as WorldMaterial, 'box', world)
        if (!isPerimeter) (mat as THREE.MeshStandardMaterial).color.setHex(color) // the palette of the look that is drawn (wood differs under the new light)
        // the flush-face mask of each instance goes on a clone of the unit box: the shared one would show it to every material
        geometry = unit.clone()
        const aSeam = map.boxes.flatMap((_, i) => (keyOf(i) === key ? [masks[i]!] : []))
        geometry.setAttribute('aSeam', new THREE.InstancedBufferAttribute(Float32Array.from(aSeam), 1))
      } else if (name === 'water' && world && skyU && waterOf) {
        // BL-111: the interior water takes the sea's shader (static ripple, sky by fresnel, a glint) with a foam line at the edge of the box
        mat = seaMaterial(skyU, BACKDROP[waterOf].deep, BACKDROP[waterOf].shallow, towardsSun, 1)
      } else {
        // BL-117: with the world on the glass gains the sky reflection, the tint and the dirt (one more program, no texture); off, it is today's material
        mat = glass
          ? world
            ? glassMaterial(color, fog.color)
            : new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
          : new THREE.MeshLambertMaterial({ color })
        if (!glass) applySurfaceDetail(mat, 'box')
      }
      const mesh = new THREE.InstancedMesh(geometry, mat, count)
      mesh.userData.material = isKind ? 'concrete' : name
      mesh.userData.kind = isPerimeter ? 'perimeter' : isKind ? key : name === 'concrete' ? 'plain' : name
      // who casts and who receives: only the world (a shadow never shows where a soldier stands); water and glass cast none, glass receives none
      mesh.castShadow = LOOK.shadows && !glass && name !== 'water'
      mesh.receiveShadow = LOOK.shadows && !glass && !(mat instanceof THREE.ShaderMaterial)
      scene.add(mesh)
      return [key, mesh] as const
    }),
  )
  const used = new Map<string, number>()
  const colour = new THREE.Color()
  const boxInstances = map.boxes.map((box, boxIndex): BoxInstance => {
    const key = keyOf(boxIndex)
    const mesh = meshes.get(key)!
    const instanceId = used.get(key) ?? 0
    used.set(key, instanceId + 1)
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3((box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2),
      new THREE.Quaternion(),
      new THREE.Vector3(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]),
    )
    mesh.setMatrixAt(instanceId, matrix)
    // per-box colour, no extra draw call: a container takes one of the four container colours (brick, teal, mustard, off-white),
    // every other box a grey factor (a linear value, so setRGB; the container hexes go through setHex, which converts them)
    if (key === 'perimeter') colour.setRGB(1, 1, 1)
    else if (box.material === 'container') colour.setHex(LOOK.containers[Math.floor(hash(boxIndex) * LOOK.containers.length)]!)
    else {
      const f = LOOK.instance.greyBase + LOOK.instance.greyRange * hash(boxIndex + LOOK.instance.greySeed)
      colour.setRGB(f, f, f)
    }
    mesh.setColorAt(instanceId, colour)
    return { boxIndex, material: box.material, mesh, instanceId, matrix }
  })
  for (const mesh of meshes.values()) mesh.instanceColor!.needsUpdate = true

  for (const p of map.capturePoints) {
    // the disc colours are the team colours by design: not tone mapped, so they show as written
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(p.radius, 32),
      new THREE.MeshBasicMaterial({ color: POINT_COLORS[p.id], transparent: true, opacity: 0.45, toneMapped: false }),
    )
    disc.rotation.x = -Math.PI / 2
    disc.position.set(p.pos[0], p.pos[1] + 0.03, p.pos[2])
    disc.userData.capturePoint = p.id
    scene.add(disc)
  }

  if (backdropOf && skyU) {
    // BL-109: the apron, the sea and the skyline, outside the bounds, drawn before the dome
    const b = buildBackdrop(map, backdropOf, skyU, towardsSun)
    scene.add(b.apron, b.sea, b.skyline)
  }
  let decalAtlas: THREE.Texture | null = null
  if (world && authored) {
    // BL-111: stains, tyre marks, lane dashes, bay numbers and scraps, 5 mm above the ground: one mesh, one more draw call
    decalAtlas = makeAtlas()
    scene.add(buildDecals(map, zonesOf(map.id) ?? [], decalAtlas).mesh)
  }
  if (world) {
    // BL-106: window and door frames, plinth, cornice, container castings and bars, and the indoor floors: one mesh, one draw call, never in
    // boxInstances and never in the sim. It receives shadows and casts none. BL-110: the flush wall dressing is merged into it (same draw call).
    const trims = buildTrims(map).geometry
    const trim = new THREE.Mesh(authored ? mergeGeometries([trims, buildDressing(map).geometry], false) : trims, worldMaterial('concrete', 'trim', world))
    trim.castShadow = false
    trim.receiveShadow = LOOK.shadows
    trim.userData.trim = true
    scene.add(trim)
  }
  return { scene, boxInstances, contactTexture: contact, decalAtlas }
}
