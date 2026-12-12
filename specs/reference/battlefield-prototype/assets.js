// Prototype assets: the 4 new texture sets (13 approved downloads), the HDR sky, the game's own 15 world files, and the numbers computed from them.
import * as THREE from 'three'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'

const srgb2lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
const LUT = Float32Array.from({ length: 256 }, (_, i) => srgb2lin(i / 255))

function configure(t, srgb) {
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = 8
  return t
}
const loadJpg = (url, srgb) => new THREE.TextureLoader().loadAsync(url).then((t) => configure(t, srgb))

/** mean (linear) of the diffuse map, and norm = mean of pow(t / mean, contrast), per channel, like BL-105's constants. */
export function constants(tex, contrast) {
  const img = tex.image
  const c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(img, 0, 0)
  const d = g.getImageData(0, 0, c.width, c.height).data
  const n = c.width * c.height
  const mean = [0, 0, 0]
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mean[k] += LUT[d[i * 4 + k]]
  for (let k = 0; k < 3; k++) mean[k] /= n
  const norm = [0, 0, 0]
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) norm[k] += Math.pow(Math.max(LUT[d[i * 4 + k]] / mean[k], 0.02), contrast)
  for (let k = 0; k < 3; k++) norm[k] /= n
  // the 5th-95th percentile spread of the luminance (BL-105 texel band) as a plain number for the report
  const lum = new Float32Array(n)
  for (let i = 0; i < n; i++) lum[i] = 0.2126 * LUT[d[i * 4]] + 0.7152 * LUT[d[i * 4 + 1]] + 0.0722 * LUT[d[i * 4 + 2]]
  lum.sort()
  return { mean, norm, p5: lum[Math.floor(n * 0.05)], p95: lum[Math.floor(n * 0.95)] }
}

/** Tile (m) and contrast of each new set; `pack` is the folder under downloads/. */
export const NEW_SETS = {
  brick: { pack: 'red_brick_03', tile: 1.2, contrast: 1.25, ao: 0.9 },
  plaster: { pack: 'yellow_plaster', tile: 2.0, contrast: 1.5, ao: 0.9 },
  asphalt: { pack: 'asphalt_02', tile: 3.0, contrast: 1.35, ao: 0.8 },
  apron: { pack: 'concrete_floor_worn_001', tile: 3.0, contrast: 1.5, ao: 0.8 },
}

export async function loadNewSets() {
  const out = {}
  for (const [k, s] of Object.entries(NEW_SETS)) {
    const base = `/tex/${s.pack}/${s.pack}`
    const [diff, nor, arm] = await Promise.all([loadJpg(`${base}_diff_1k.jpg`, true), loadJpg(`${base}_nor_gl_1k.jpg`, false), loadJpg(`${base}_arm_1k.jpg`, false)])
    out[k] = { diff, nor, arm, ...s, ...constants(diff, s.contrast) }
  }
  return out
}

/** The HDR sky: half-float RGBA 1024 x 512, plus its numbers (sun pixel, elevation, azimuth, horizon and zenith colour). */
export async function loadSky() {
  const f = await new HDRLoader().setDataType(THREE.FloatType).loadAsync('/tex/kloofendal_48d_partly_cloudy_puresky/kloofendal_48d_partly_cloudy_puresky_1k.hdr')
  const { width: W, height: H, data } = f.image
  const lum = (i) => 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]
  let best = -1, bi = 0
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    let s = 0
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += lum((y + dy) * W + x + dx)
    if (s > best) { best = s; bi = y * W + x }
  }
  const bx = bi % W, by = Math.floor(bi / W)
  // data row 0 is the top row of the picture (flipY true), so the elevation of row y is 90 - (y + 0.5) / H * 180
  const elev = 90 - ((by + 0.5) / H) * 180
  const phi = ((bx + 0.5) / W - 0.5) * 2 * Math.PI // three's equirect: u = atan2(z, x) / 2pi + 0.5
  // mean colour of a band of rows (linear, after a clamp at 8 so the sun does not skew it)
  const band = (e0, e1) => {
    let r = 0, g = 0, b = 0, n = 0
    for (let y = 0; y < H; y++) {
      const e = 90 - ((y + 0.5) / H) * 180
      if (e < e0 || e >= e1) continue
      for (let x = 0; x < W; x++) { const i = y * W + x; r += Math.min(8, data[i * 4]); g += Math.min(8, data[i * 4 + 1]); b += Math.min(8, data[i * 4 + 2]); n++ }
    }
    return [r / n, g / n, b / n]
  }
  // the half-float copy that goes to the GPU (the loader's default type): 1024 x 512 x 8 B
  const half = new Uint16Array(W * H * 4)
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(data[i], 60000))
  const tex = new THREE.DataTexture(half, W, H, THREE.RGBAFormat, THREE.HalfFloatType)
  tex.flipY = true
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.minFilter = tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = false
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return { tex, W, H, sunPixel: [bx, by], sunElevDeg: elev, sunAzimuthRad: phi, horizonBand: band(0.5, 4), midBand: band(20, 45), zenithBand: band(70, 90), upper: band(0, 90) }
}

export const linToHex = (c, gain = 1) => {
  const enc = (v) => { v = Math.max(0, Math.min(1, v * gain)); return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255) }
  return (enc(c[0]) << 16) | (enc(c[1]) << 8) | enc(c[2])
}

/** mean of the R (occlusion) and G (roughness) channels of an ARM map, 0..1 (raw values, not linearised) */
export function armMean(tex) {
  const img = tex.image
  const c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(img, 0, 0)
  const d = g.getImageData(0, 0, c.width, c.height).data
  let r = 0, gg = 0
  const n = c.width * c.height
  for (let i = 0; i < n; i++) { r += d[i * 4]; gg += d[i * 4 + 1] }
  return { r: +(r / n / 255).toFixed(3), g: +(gg / n / 255).toFixed(3) }
}
