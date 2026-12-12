// Textures generated in code (no image file, no licence question): the decal atlas of BL-111 (BL-113 adds the fx atlas and the blob here). One 1024 x 512
// canvas, white with alpha, drawn once at start; the vertex colours of the decal mesh tint it. Source: specs/reference/battlefield-prototype/ground.js (`makeAtlas`).
import * as THREE from 'three'

/** The cells of the atlas in pixels, [x, y, w, h]: a solid, three stains, the tyre pair, hazard stripes, ten seven-segment digits, four scraps and an arrow. */
export const ATLAS = {
  size: [1024, 512] as [number, number],
  solid: [0, 0, 32, 32] as Cell,
  stain: [[32, 0, 224, 224], [256, 0, 224, 224], [480, 0, 224, 224]] as Cell[],
  tyre: [32, 240, 480, 64] as Cell,
  hazard: [512, 240, 256, 48] as Cell,
  digit: Array.from({ length: 10 }, (_, i): Cell => [704 + (i % 5) * 64, Math.floor(i / 5) * 112, 56, 104]),
  debris: [[0, 330, 64, 64], [72, 330, 64, 64], [144, 330, 64, 64], [216, 330, 64, 64]] as Cell[],
  arrow: [288, 330, 96, 128] as Cell,
}
type Cell = [number, number, number, number]

/** The seven segments of each digit 0 to 9: top, upper-left, upper-right, middle, lower-left, lower-right, bottom. */
export const SEGMENTS = ['1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011']

/** The 2D context calls the atlas needs, so a test can pass a recording stand-in. */
export interface AtlasContext {
  clearRect(x: number, y: number, w: number, h: number): void
  fillRect(x: number, y: number, w: number, h: number): void
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): { addColorStop(o: number, c: string): void }
  beginPath(): void
  arc(x: number, y: number, r: number, a0: number, a1: number): void
  fill(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  closePath(): void
  save(): void
  restore(): void
  rect(x: number, y: number, w: number, h: number): void
  clip(): void
  fillStyle: unknown
}
export interface AtlasCanvas {
  width: number
  height: number
  getContext(kind: '2d'): AtlasContext | null
}

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Draws the atlas onto `g` (a 1024 x 512 context). Deterministic. */
export function drawAtlas(g: AtlasContext): void {
  g.clearRect(0, 0, 1024, 512)
  const R = rng(7)
  g.fillStyle = '#fff'
  g.fillRect(...ATLAS.solid)
  // stains: overlapping soft blobs, an irregular edge
  for (const [x, y, w, h] of ATLAS.stain) {
    for (let k = 0; k < 26; k++) {
      const px = x + w / 2 + (R() - 0.5) * w * 0.55
      const py = y + h / 2 + (R() - 0.5) * h * 0.55
      const rad = (0.12 + R() * 0.28) * w * 0.5
      const gr = g.createRadialGradient(px, py, 0, px, py, rad)
      gr.addColorStop(0, `rgba(255,255,255,${0.25 + R() * 0.3})`)
      gr.addColorStop(0.6, 'rgba(255,255,255,0.12)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr
      g.beginPath()
      g.arc(px, py, rad, 0, 7)
      g.fill()
    }
  }
  // tyre marks: two dark tracks, ragged, fading at both ends
  {
    const [x, y, w, h] = ATLAS.tyre
    for (const off of [0.28, 0.72]) {
      let wob = 0
      let amp = 0.8
      for (let i = 0; i < w; i += 1) {
        const f = Math.min(1, i / 70, (w - i) / 70)
        wob += (R() - 0.5) * 0.25
        amp += (R() - 0.5) * 0.06
        const a = Math.max(0, Math.min(1, 0.55 * f * (0.7 + 0.3 * Math.sin(i * 0.045 + off * 9)) * Math.max(0.3, Math.min(1.2, amp))))
        g.fillStyle = `rgba(255,255,255,${a})`
        g.fillRect(x + i, y + h * off - 5 + wob, 1, 10)
      }
    }
  }
  // hazard stripes: the yellow bands are white here, the black ones transparent
  {
    const [x, y, w, h] = ATLAS.hazard
    g.save()
    g.beginPath()
    g.rect(x, y, w, h)
    g.clip()
    g.fillStyle = '#fff'
    for (let i = -h; i < w + h; i += 40) {
      g.beginPath()
      g.moveTo(x + i, y + h)
      g.lineTo(x + i + 20, y + h)
      g.lineTo(x + i + 20 + h, y)
      g.lineTo(x + i + h, y)
      g.fill()
    }
    g.restore()
  }
  // painted numerals: seven segments, no font (digits 0 to 9 only)
  ATLAS.digit.forEach(([x, y, w, h], d) => {
    const t = 9
    const p = 4
    const bar = [[p, p, w - 2 * p, t], [p, p, t, h / 2 - p], [w - p - t, p, t, h / 2 - p], [p, h / 2 - t / 2, w - 2 * p, t], [p, h / 2, t, h / 2 - p], [w - p - t, h / 2, t, h / 2 - p], [p, h - p - t, w - 2 * p, t]] as Cell[]
    g.fillStyle = '#fff'
    bar.forEach((r, i) => {
      if (SEGMENTS[d]![i] === '1') g.fillRect(x + r[0], y + r[1], r[2], r[3])
    })
  })
  // flat scraps: a piece of paper, a leaf, a crumpled rag, a plastic strip
  ATLAS.debris.forEach(([x, y], i) => {
    g.fillStyle = '#fff'
    g.beginPath()
    const pts = i === 0 ? [[8, 14], [52, 8], [56, 44], [14, 52]] : i === 1 ? [[32, 4], [52, 24], [36, 58], [10, 30]] : i === 2 ? [[10, 20], [30, 8], [56, 22], [50, 50], [24, 56], [8, 40]] : [[4, 28], [58, 22], [60, 34], [6, 40]]
    pts.forEach(([px, py], k) => (k ? g.lineTo(x + px!, y + py!) : g.moveTo(x + px!, y + py!)))
    g.closePath()
    g.fill()
  })
  // a painted arrow
  {
    const [x, y, w, h] = ATLAS.arrow
    g.fillStyle = '#fff'
    g.beginPath()
    g.moveTo(x + w / 2, y + 4)
    g.lineTo(x + w - 6, y + 52)
    g.lineTo(x + w / 2 + 12, y + 52)
    g.lineTo(x + w / 2 + 12, y + h - 4)
    g.lineTo(x + w / 2 - 12, y + h - 4)
    g.lineTo(x + w / 2 - 12, y + 52)
    g.lineTo(x + 6, y + 52)
    g.closePath()
    g.fill()
  }
}

const documentCanvas = (): AtlasCanvas | null => (typeof document === 'undefined' ? null : (document.createElement('canvas') as unknown as AtlasCanvas))

/**
 * The decal atlas as a texture: drawn on a canvas (`createCanvas`, default a page canvas), sRGB, mipmaps, anisotropy 1 (8 cost +19 ms on the ground, BL-111).
 * Without a canvas (a test in Node) it is a 1 x 1 white texture of the same settings, so a scene still builds.
 */
export function makeAtlas(createCanvas: () => AtlasCanvas | null = documentCanvas): THREE.Texture {
  const c = createCanvas()
  const g = c?.getContext('2d') ?? null
  let t: THREE.Texture
  if (c && g) {
    c.width = ATLAS.size[0]
    c.height = ATLAS.size[1]
    drawAtlas(g)
    t = new THREE.CanvasTexture(c as unknown as HTMLCanvasElement)
  } else {
    t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    t.needsUpdate = true
  }
  t.colorSpace = THREE.SRGBColorSpace
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.anisotropy = 1
  return t
}

/** The blob shadow of BL-115 S7: a 32 x 32 R8 radial falloff (1,024 bytes, 1,365 with mips), white in the middle and 0 at the rim, used as alpha by the blob material. */
export function makeBlobTexture(): THREE.DataTexture {
  const n = 32
  const data = new Uint8Array(n * n)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.min(1, Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2)
      const k = Math.min(1, Math.max(0, (d - 0.3) / 0.7))
      data[y * n + x] = Math.round(255 * (1 - k * k * (3 - 2 * k)))
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat)
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

// ---- BL-113: the effects atlas (128 x 128 RGBA8, drawn in code, 65,536 bytes, 87,381 with mips, 0 download) -----------------------------------------

/** The cells of the effects atlas in pixels, [x, y, w, h]: a flash star, a dust puff, a spark dot and three bullet-hole variants. */
export const FX_ATLAS = {
  size: 128,
  star: [0, 0, 64, 64] as Cell,
  puff: [64, 0, 64, 64] as Cell,
  spark: [0, 64, 32, 32] as Cell,
  hole: [[32, 64, 32, 32], [64, 64, 32, 32], [96, 64, 32, 32]] as Cell[],
}

/** The uv rectangle [u, v, w, h] of a cell (v counted from the bottom, as a texture is). */
export const cellUv = ([x, y, w, h]: Cell, size = FX_ATLAS.size): [number, number, number, number] => [x / size, 1 - (y + h) / size, w / size, h / size]

/** Draws the effects atlas onto `g` (a 128 x 128 context). Deterministic, white with alpha: the shaders tint it. */
export function drawFxAtlas(g: AtlasContext): void {
  g.clearRect(0, 0, 128, 128)
  const R = rng(11)
  const blob = (cx: number, cy: number, r: number, a: number): void => {
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r)
    gr.addColorStop(0, `rgba(255,255,255,${a})`)
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.beginPath()
    g.arc(cx, cy, r, 0, 7)
    g.fill()
  }
  // the flash star: a hot core and four thin streaks (horizontal, vertical, two diagonals)
  {
    const [x, y, w, h] = FX_ATLAS.star
    blob(x + w / 2, y + h / 2, w * 0.3, 1)
    for (const [dx, dy] of [[1, 0], [0, 1], [0.7, 0.7], [0.7, -0.7]] as const) {
      for (let i = -9; i <= 9; i++) blob(x + w / 2 + dx * i * 3, y + h / 2 + dy * i * 3, 5 - Math.abs(i) * 0.4, 0.6 * (1 - Math.abs(i) / 10))
    }
  }
  // the dust puff: overlapping soft blobs with an irregular edge
  {
    const [x, y, w, h] = FX_ATLAS.puff
    for (let k = 0; k < 14; k++) blob(x + w / 2 + (R() - 0.5) * w * 0.4, y + h / 2 + (R() - 0.5) * h * 0.4, w * (0.16 + R() * 0.16), 0.35 + R() * 0.3)
  }
  // the spark dot
  blob(FX_ATLAS.spark[0] + 16, FX_ATLAS.spark[1] + 16, 14, 1)
  // three bullet-hole craters: a dark core and a ragged chip halo
  FX_ATLAS.hole.forEach(([x, y, w, h], i) => {
    blob(x + w / 2, y + h / 2, w * 0.46, 0.35)
    for (let k = 0; k < 7 + i * 2; k++) blob(x + w / 2 + (R() - 0.5) * w * 0.7, y + h / 2 + (R() - 0.5) * h * 0.7, 2 + R() * 3, 0.55)
    blob(x + w / 2, y + h / 2, w * 0.18, 1)
  })
}

/** The effects atlas as a texture: drawn on a canvas (a page canvas by default), sRGB, mipmaps; a 1 x 1 white texture where there is no canvas (a test in Node). */
let sharedFx: THREE.Texture | null = null
/** The one effects atlas of the page, made on first use and shared by the effects and the bullet holes. */
export const sharedFxAtlas = (): THREE.Texture => (sharedFx ??= makeFxAtlas())

export function makeFxAtlas(createCanvas: () => AtlasCanvas | null = documentCanvas): THREE.Texture {
  const c = createCanvas()
  const g = c?.getContext('2d') ?? null
  let t: THREE.Texture
  if (c && g) {
    c.width = c.height = FX_ATLAS.size
    drawFxAtlas(g)
    t = new THREE.CanvasTexture(c as unknown as HTMLCanvasElement)
  } else {
    t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    t.needsUpdate = true
  }
  t.colorSpace = THREE.SRGBColorSpace
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.anisotropy = 1
  return t
}
