// The in-page helpers of the textured-world browser tests (BL-105, BL-106; `look.browser.test.ts`): module source for a page that runs in
// headless Chromium. It loads the 27 files and the sky through the game's own loader, builds the game's own scene (`buildScene`) for a map and draws one
// frame with the game's look, so the tests read real pixels of the real shader. Not game code: only the browser tests import it.
export const WORLD_PAGE_LIB = /* js */ `
import * as THREE from 'three'
import { buildScene, followCamera } from 'https://breach.local/src/render/scene'
import { applyRendererLook } from 'https://breach.local/src/render/look'
import { loadWorldTextures, worldMaterial, WORLD } from 'https://breach.local/src/render/world'
import { contactGrid } from 'https://breach.local/src/render/detail'

window.THREE = THREE
window.textures = await loadWorldTextures()
if (!window.textures) throw new Error('the world files did not load')
const canvas = document.createElement('canvas')
document.body.appendChild(canvas)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
applyRendererLook(renderer)
const gl = renderer.getContext()
window.renderer = renderer

/** A bare map around some boxes (no spawns, no waypoints): enough for buildScene. */
window.mkMap = (boxes, max = [30, 12, 30], extra = {}) => ({
  id: 'test', bounds: { min: [0, 0, 0], max }, materials: [...new Set(boxes.map((b) => b.material))],
  boxes, spawns: [], waypoints: [], edges: [], coverPoints: [], capturePoints: [], ...extra,
})

/**
 * Draws one frame. o: map, textured (default true), w, h, fov (vertical, degrees), pos, target, white (every instance colour white, so the
 * per-box grey factor of BL-102 does not tell two scenes apart), hideTrim.
 */
window.shoot = (o) => {
  // noSky: the 15 maps without the sky picture, so the scene has BL-102's light and sky (BL-108 is not in it)
  const built = buildScene(o.map, o.textured === false ? null : o.noSky ? { ...window.textures, sky: undefined } : window.textures)
  // wallKind: the concrete boxes are drawn with the material of one of the new wall sets (a test map is not an authored map, so it has no kinds of its own)
  if (o.wallKind) {
    for (const c of built.scene.children) if (c.isInstancedMesh && c.userData.material === 'concrete') { c.material = worldMaterial(o.wallKind, 'box', window.textures); if (o.white) c.material.color.setHex(0xffffff) }
  }
  // zones: the ground is drawn with this zone list ([{ kind, r: [x0, z0, x1, z1] }]) over the whole map
  if (o.zones) {
    const g = built.scene.children.find((c) => c.userData.ground)
    const grid = contactGrid(o.map)
    g.material = worldMaterial('ground', 'ground', window.textures, { texture: built.contactTexture, rect: grid.rect }, null, { zones: o.zones, skyRefl: 0xc2d2e7, palettes: [0xd6c8a6, o.asphaltColour ?? 0x8c8780, 0xaaa59a] })
  }
  if (o.white) {
    for (const inst of built.boxInstances) inst.mesh.setColorAt(inst.instanceId, new THREE.Color(1, 1, 1))
    for (const inst of built.boxInstances) inst.mesh.instanceColor.needsUpdate = true
  }
  if (o.hideTrim) built.scene.children.filter((c) => c.userData.trim).forEach((c) => { c.visible = false })
  renderer.setSize(o.w, o.h, false)
  const cam = new THREE.PerspectiveCamera(o.fov, o.w / o.h, 0.1, 300)
  cam.position.set(...o.pos)
  cam.lookAt(...o.target)
  cam.updateMatrixWorld(true)
  followCamera(built.scene, cam)
  renderer.shadowMap.needsUpdate = true
  renderer.render(built.scene, cam)
  window.last = { cam, w: o.w, h: o.h, built }
  return true
}

/** Pixels of the last frame, rows from the top: [r, g, b, r, g, b, ...] of the rectangle (x, y) of size w x h. */
window.read = (x, y, w = 1, h = 1) => {
  const { h: H } = window.last
  const a = new Uint8Array(w * h * 4)
  gl.readPixels(x, H - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a)
  const out = []
  for (let r = h - 1; r >= 0; r--) for (let c = 0; c < w; c++) out.push(a[(r * w + c) * 4], a[(r * w + c) * 4 + 1], a[(r * w + c) * 4 + 2])
  return out
}

/** The pixel (x from the left, y from the top) of a world point in the last frame. */
window.project = (p) => {
  const { cam, w, h } = window.last
  const v = new THREE.Vector3(...p).project(cam)
  return [Math.round((v.x * 0.5 + 0.5) * w - 0.5), Math.round((1 - (v.y * 0.5 + 0.5)) * h - 0.5)]
}

/** The continuous pixel coordinate (a pixel i covers i to i + 1, x from the left, y from the top) of a world point in the last frame. */
window.projectF = (p) => {
  const { cam, w, h } = window.last
  const v = new THREE.Vector3(...p).project(cam)
  return [(v.x * 0.5 + 0.5) * w, (1 - (v.y * 0.5 + 0.5)) * h]
}

/** The mean luminance (0.2126 r + 0.7152 g + 0.0722 b of the 8-bit values) of each pixel column over the rows r0 to r1 (inclusive). */
window.columns = (r0, r1) => {
  const { w } = window.last
  const px = window.read(0, r0, w, r1 - r0 + 1)
  const rows = r1 - r0 + 1
  const out = new Array(w).fill(0)
  for (let r = 0; r < rows; r++) for (let c = 0; c < w; c++) out[c] += 0.2126 * px[(r * w + c) * 3] + 0.7152 * px[(r * w + c) * 3 + 1] + 0.0722 * px[(r * w + c) * 3 + 2]
  return out.map((v) => v / rows)
}

/** The mean of 8-bit pixel values of the whole last frame, per channel. */
window.meanColour = () => {
  const { w, h } = window.last
  const px = window.read(0, 0, w, h)
  const m = [0, 0, 0]
  for (let i = 0; i < px.length; i += 3) for (let k = 0; k < 3; k++) m[k] += px[i + k]
  return m.map((v) => v / (px.length / 3))
}

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }

/** The decoded diffuse map of a material as linear RGB, 1024 x 1024 x 3 (a canvas decode of the loaded image). */
function decode(name) {
  const img = window.textures[name].diff.image
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(img, 0, 0)
  const d = g.getImageData(0, 0, 1024, 1024).data
  const out = new Float32Array(1024 * 1024 * 3)
  const table = new Float32Array(256).map((_, i) => lin(i))
  for (let i = 0; i < 1024 * 1024; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = table[d[i * 4 + k]]
  return out
}

/** The mean of each channel of a decoded map. */
function meanOf(t) {
  const m = [0, 0, 0]
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) m[k] += t[i + k]
  return m.map((v) => v / (t.length / 3))
}

/** The map sampled at mip level 'level' (blocks of 2^level x 2^level texels), bilinear with wrap: what textureLod(tDiff, uv, level) returns at each pixel centre. */
function blurred(t, level = 5) {
  const size = 1 << level
  const B = 1024 >> level
  const blocks = new Float32Array(B * B * 3)
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) for (let k = 0; k < 3; k++) blocks[((y >> level) * B + (x >> level)) * 3 + k] += t[(y * 1024 + x) * 3 + k] / (size * size)
  const out = new Float32Array(t.length)
  for (let y = 0; y < 1024; y++) {
    const fy = (y + 0.5) / size - 0.5
    const y0 = Math.floor(fy), ty = fy - y0
    for (let x = 0; x < 1024; x++) {
      const fx = (x + 0.5) / size - 0.5
      const x0 = Math.floor(fx), tx = fx - x0
      for (let k = 0; k < 3; k++) {
        const at = (xx, yy) => blocks[(((yy + B) % B) * B + ((xx + B) % B)) * 3 + k]
        out[(y * 1024 + x) * 3 + k] = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty
      }
    }
  }
  return out
}

/**
 * For a material: the linear mean of its diffuse map, and the colour factor f = pow(max(t / d, 0.02), c) / norm of BL-105 for each pixel,
 * where d is the map's own blurred copy (concrete and ground, uFlatten 5) or its mean. Returns the mean of f over the map and the factor at
 * every 16th pixel in x and y (4,096 samples).
 */
window.factors = (name) => {
  const cfg = WORLD.materials[name]
  const t = decode(name)
  const mean = meanOf(t)
  const blur = cfg.flatten > 0 ? blurred(t, cfg.flatten) : null
  const f = new Float32Array(t.length)
  const meanF = [0, 0, 0]
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) {
    const d = blur ? blur[i + k] : mean[k]
    f[i + k] = Math.pow(Math.max(t[i + k] / d, 0.02), cfg.contrast) / cfg.norm[k]
    meanF[k] += f[i + k]
  }
  const samples = []
  for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
    const p = (j * 16 * 1024 + i * 16) * 3
    samples.push([f[p], f[p + 1], f[p + 2]])
  }
  return { mean, factorMean: meanF.map((v) => v / (t.length / 3)), samples }
}
`
