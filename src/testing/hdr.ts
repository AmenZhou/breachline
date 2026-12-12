// The sky file of BL-108 read in Node (the Radiance decoder of three.js, 32-bit floats): for the tests that tie `LOOK.world` to the file.
import fs from 'node:fs'
import path from 'node:path'
import { FloatType } from 'three'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { LOOK } from '../render/look'
import { WORLD } from '../render/world'
import { root } from './files'

export const SKY_PATH = path.join(root, 'public', WORLD.folder, WORLD.sky.pack, WORLD.sky.file)

export interface SkyPicture {
  width: number
  height: number
  /** RGBA, row 0 is the top of the picture */
  data: Float32Array
}

export function readSky(): SkyPicture {
  const buf = fs.readFileSync(SKY_PATH)
  const f = new HDRLoader().setDataType(FloatType).parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
  return { width: f.width!, height: f.height!, data: f.data as Float32Array }
}

/** The mean linear colour of the rows between two elevations (degrees), every channel clamped at `clamp` so the sun does not skew it. */
export function bandMean(p: SkyPicture, from: number, to: number, clamp = LOOK.world.skyFile.clamp): [number, number, number] {
  const sum = [0, 0, 0]
  let n = 0
  for (let y = 0; y < p.height; y++) {
    const e = 90 - ((y + 0.5) / p.height) * 180
    if (e < from || e >= to) continue
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 4
      for (let k = 0; k < 3; k++) sum[k]! += Math.min(clamp, p.data[i + k]!)
      n++
    }
  }
  return sum.map((v) => v / n) as [number, number, number]
}

/** The brightest 3 x 3 block of the picture: its pixel, and its elevation and azimuth (degrees, three's equirect frame). */
export function sunOf(p: SkyPicture): { pixel: [number, number]; elevation: number; azimuth: number } {
  const lum = (x: number, y: number): number => {
    const i = (y * p.width + x) * 4
    return 0.2126 * p.data[i]! + 0.7152 * p.data[i + 1]! + 0.0722 * p.data[i + 2]!
  }
  let best = -1
  let at: [number, number] = [0, 0]
  for (let y = 1; y < p.height - 1; y++) {
    for (let x = 1; x < p.width - 1; x++) {
      let s = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += lum(x + dx, y + dy)
      if (s > best) {
        best = s
        at = [x, y]
      }
    }
  }
  return { pixel: at, elevation: 90 - ((at[1] + 0.5) / p.height) * 180, azimuth: ((at[0] + 0.5) / p.width - 0.5) * 360 }
}
