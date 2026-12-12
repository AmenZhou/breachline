// The throwaway prototype: takes the game's own built scene (a9625d5, textures on) and swaps in the battlefield set. Render only: no box, map, sim or collision
// is touched. Every item can be turned off on its own (the `items` object) so each one's cost can be measured alone.
import * as THREE from 'three'
import { contactGrid, contactTexture, buildTrims } from '/src/render/detail'
import { LOOK } from '/src/render/look'
import { WORLD } from '/src/render/world'
import { protoSky, skyNumbers, SKY_CFG } from './sky.js'
import { assignKinds, wallMaterial } from './walls.js'
import { buildDecals, groundMaterial, makeAtlas, ZONES } from './ground.js'
import { apronMaterial, buildApron, buildSkyline, seaGeometry, waterMaterial } from './skyline.js'
import { buildDressing } from './details.js'
import { constants } from './assets.js'

export const ALL = { sky: true, light: true, apron: true, skyline: true, perim: true, kinds: true, grime: true, details: true, ground: true, decals: true, water: true, skyLast: true }
export const NONE = Object.fromEntries(Object.keys(ALL).map((k) => [k, false]))

/** The numbers the report quotes (sun, fill, fog): one place. */
export function lightNumbers(sky) {
  const n = skyNumbers(sky)
  const az = Math.atan2(40, -30) // the game's sun azimuth is kept (from the south-west)
  const elev = (40 * Math.PI) / 180
  return {
    azimuth: az,
    elevationDeg: 40,
    dir: new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev)),
    sunColor: 0xffe2b4,
    sunIntensity: 2.8,
    hemiSky: n.upperMeanHex,
    hemiGround: 0xa8946e,
    hemiIntensity: 1.5,
    fogHex: n.fogHex,
    fogLinear: n.fogLinear,
    fogNear: 45,
    fogFar: 285,
    midHex: n.midHex,
  }
}

const cache = new WeakMap()
function shadowHalfExtent(map, dir) {
  const { min, max } = map.bounds
  const centre = new THREE.Vector3((min[0] + max[0]) / 2, 0, (min[2] + max[2]) / 2)
  const z = dir.clone().normalize()
  const x = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), z).normalize()
  const y = new THREE.Vector3().crossVectors(z, x)
  let v = 0
  const p = new THREE.Vector3()
  for (const cx of [min[0], max[0]]) for (const cy of [min[1], max[1]]) for (const cz of [min[2], max[2]]) { p.set(cx, cy, cz).sub(centre); v = Math.max(v, Math.abs(p.dot(x)), Math.abs(p.dot(y))) }
  return Math.ceil(v - 1e-6) + LOOK.shadow.margin
}

/**
 * ctx: { sky (loadSky), sets (loadNewSets), world (the game's WorldTextures), atlas? }. Returns the stats the report quotes.
 */
export function apply(scene, map, mapName, ctx, items = ALL) {
  const it = { ...NONE, ...items }
  const stats = { items: it }
  const L = lightNumbers(ctx.sky)
  const { min, max } = map.bounds
  const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2

  // ---- 2. light ----
  if (it.light) {
    const sun = scene.children.find((o) => o.isDirectionalLight)
    const hemi = scene.children.find((o) => o.isHemisphereLight)
    sun.color.setHex(L.sunColor)
    sun.intensity = L.sunIntensity
    sun.position.copy(L.dir).multiplyScalar(LOOK.sun.distance).add(new THREE.Vector3(cx, 0, cz))
    const half = shadowHalfExtent(map, L.dir)
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half })
    sun.shadow.camera.updateProjectionMatrix()
    hemi.color.setHex(L.hemiSky)
    hemi.groundColor.setHex(L.hemiGround)
    hemi.intensity = L.hemiIntensity
    stats.shadowHalf = half
  }

  // ---- 1. sky + haze ----
  let skyU = null
  if (it.sky) {
    const dome = scene.userData.sky
    dome.material.dispose()
    dome.material = protoSky(ctx.sky, L.azimuth, L.fogLinear, it.skyLast)
    dome.renderOrder = it.skyLast ? 100 : -1
    skyU = dome.material.uniforms
    scene.fog = new THREE.Fog(L.fogHex, L.fogNear, L.fogFar)
    ctx.skyU = skyU
  }
  const skyUniforms = skyU ?? ctx.skyU

  // ---- 3. outside ground, skyline, sea ----
  const sea = { longshore: { quay: 28, deep: 0x1b4f58, shallow: 0x2f7a78 }, saltworks: { quay: 12, deep: 0x3a7a76, shallow: 0x6aa59a } }[mapName]
  if (it.apron) {
    const rings = mapName === 'longshore' ? [[sea.quay, 0x6c6a64], [60, 0x8a8470], [220, 0x9a937c]] : [[sea.quay, 0xd2ceba], [60, 0xd6d2c2], [230, 0xcdc6b0]]
    const g = buildApron(map, rings, true, sea.quay)
    const apron = new THREE.Mesh(g, apronMaterial())
    apron.frustumCulled = false
    apron.name = 'apron'
    scene.add(apron)
    if (skyUniforms) {
      const seaMesh = new THREE.Mesh(seaGeometry(min[0] - 300, min[0] - sea.quay, min[2] - 300, max[2] + 300), waterMaterial(skyUniforms, { deep: sea.deep, shallow: sea.shallow, sun: L.dir, foam: 0 }))
      seaMesh.position.y = -0.4
      seaMesh.frustumCulled = false
      seaMesh.name = 'sea'
      scene.add(seaMesh)
    }
  }
  if (it.skyline) {
    const sk = buildSkyline(map, mapName)
    const mesh = new THREE.Mesh(sk.geometry, new THREE.MeshLambertMaterial({ vertexColors: true }))
    mesh.castShadow = false
    mesh.receiveShadow = false
    mesh.frustumCulled = false
    mesh.name = 'skyline'
    scene.add(mesh)
    stats.skylineTris = sk.triangles
  }

  // ---- 7. water ----
  if (it.water && skyUniforms) {
    const wm = scene.children.find((o) => o.isInstancedMesh && o.userData.material === 'water')
    if (wm) { wm.material.dispose(); wm.material = waterMaterial(skyUniforms, { deep: sea.deep, shallow: sea.shallow, sun: L.dir, foam: 1 }) }
  }

  // ---- 4 + 5. walls ----
  const wallsOn = it.perim || it.kinds || it.grime
  const C = WORLD.materials
  const gameSet = (k) => ({ ...ctx.world[k], tile: C[k].tile, contrast: C[k].contrast, ao: C[k].ao, mean: C[k].mean, norm: C[k].norm })
  if (wallsOn) {
    const orig = scene.children.find((o) => o.isInstancedMesh && o.userData.material === 'concrete')
    const { kinds, info } = assignKinds(map)
    stats.kinds = info
    const seam = orig.geometry.getAttribute('aSeam').array
    const concIdx = map.boxes.map((b, i) => (b.material === 'concrete' ? i : -1)).filter((i) => i >= 0)
    const grime = it.grime ? 1 : 0
    const perimSet = mapName === 'longshore' ? gameSet('container') : ctx.sets.plaster
    const mats = {
      plain: wallMaterial(gameSet('concrete'), { color: LOOK.palette.concrete, grime, flatten: C.concrete.flatten, rust: 0.2 }),
      brick: wallMaterial(ctx.sets.brick, { color: 0xb4614f, grime, rust: 0.1, roof: 1 }),
      plaster: wallMaterial(ctx.sets.plaster, { color: 0xd8c08a, grime, rust: 0.3, roof: 1 }),
      perimeter: wallMaterial(perimSet, { color: mapName === 'longshore' ? 0xffffff : 0xe9e3d0, mode: it.perim ? (mapName === 'longshore' ? 1 : 2) : 0, grime, rust: 0.2, containers: [0xa8483a, 0xc9a23c, 0xd2cebf, 0x5d6b4a] }),
    }
    // perimeter without the item is the plain wall
    const kindOf = (i) => { const k = kinds.get(i); if (k === 'perimeter') return it.perim ? 'perimeter' : 'plain'; return it.kinds ? k : 'plain' }
    const groups = {}
    concIdx.forEach((bi, inst) => (groups[kindOf(bi)] ??= []).push({ bi, inst }))
    const colour = new THREE.Color()
    stats.wallMeshes = {}
    for (const [kind, list] of Object.entries(groups)) {
      const geo = orig.geometry.clone()
      geo.setAttribute('aSeam', new THREE.InstancedBufferAttribute(Float32Array.from(list.map((l) => seam[l.inst])), 1))
      const mesh = new THREE.InstancedMesh(geo, mats[kind], list.length)
      const m4 = new THREE.Matrix4()
      list.forEach((l, k) => {
        orig.getMatrixAt(l.inst, m4)
        mesh.setMatrixAt(k, m4)
        if (kind === 'perimeter') colour.setRGB(1, 1, 1)
        else orig.getColorAt(l.inst, colour)
        mesh.setColorAt(k, colour)
      })
      mesh.instanceColor.needsUpdate = true
      mesh.castShadow = orig.castShadow
      mesh.receiveShadow = orig.receiveShadow
      mesh.userData.material = 'concrete'
      mesh.userData.kind = kind
      mesh.userData.boxes = list.map((l) => l.bi)
      mesh.frustumCulled = false
      scene.add(mesh)
      stats.wallMeshes[kind] = list.length
    }
    scene.remove(orig)
    orig.dispose()
    // containers: rust runs and edge dirt (mode 3), keeping their colours
    const cont = scene.children.find((o) => o.isInstancedMesh && o.userData.material === 'container')
    if (cont && it.grime) {
      cont.material.dispose()
      cont.material = wallMaterial(gameSet('container'), { color: LOOK.palette.container, mode: 3, grime, rust: 0 })
    }
  }

  // ---- 6. ground ----
  const ground = scene.children.find((o) => o.userData.ground)
  if (it.ground) {
    const grid = contactGrid(map)
    const contact = { texture: contactTexture(grid), rect: grid.rect }
    ground.material.dispose()
    ground.material = groundMaterial({
      earth: { ...gameSet('ground'), ...(ctx.earthK ??= constants(ctx.world.ground.diff, C.ground.contrast)) }, // the earth divides by its mean here (the game divides by a blurred copy: one fetch more)
      asphalt: ctx.sets.asphalt,
      apron: ctx.sets.apron,
      contact,
      zones: ZONES[mapName],
      palettes: [LOOK.palette.ground, 0x8c8780, 0xaaa59a],
      puddles: 1,
      skip: it.groundSkip ?? [],
      skyRefl: L.midHex,
    })
    stats.contactBytes = grid.w * grid.h
  }
  if (it.decals) {
    const atlas = ctx.atlas ?? (ctx.atlas = makeAtlas())
    const d = buildDecals(map, mapName, atlas)
    scene.add(d.mesh)
    stats.decals = { ...d.placed, tris: d.tris }
  }

  // ---- 5. flush dressing merged into the trim mesh ----
  if (it.details) {
    const trim = scene.children.find((o) => o.userData.trim)
    const dress = buildDressing(map, mapName)
    const old = trim.geometry
    trim.geometry = dress.merge(old)
    old.dispose()
    stats.dressing = { counts: dress.counts, placed: dress.placed, tris: dress.tris, maxOut: dress.maxOut }
  }
  return stats
}
