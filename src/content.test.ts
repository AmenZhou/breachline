import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { GUN_NAMES } from './sim/tuning'
import { filesUnder, isTest, read, rel, root } from './testing/files'

// C13: whole words, case-insensitive. "Rust" is on the list, so the Ashfall orange is called "orange" in code.
const BANNED = [
  'Call of Duty', 'Modern Warfare', 'Black Ops', 'Warzone', 'Infinity Ward', 'Treyarch', 'Activision', 'UAV', 'Care Package',
  'Chopper Gunner', 'Juggernaut', 'Nuke', 'Nuketown', 'Shipment', 'Shoot House', 'Killhouse', 'Rust', 'Gunfight', 'Pick 10',
  'Ghost', 'Soap', 'Price', 'Gaz', 'Makarov',
]

describe('original content (BL-13)', () => {
  it('no word of the banned list (C13) appears, case-insensitive whole word, in src/, maps/, index.html or public/', () => {
    const files = [...filesUnder('src', /\.(ts|json|html|css)$/), ...filesUnder('maps', /\.json$/), ...filesUnder('public', /.*/), path.join(root, 'index.html')]
      .filter((f) => !isTest(f))
    const hits: string[] = []
    for (const f of files) {
      const text = read(f)
      for (const word of BANNED) if (new RegExp(`\\b${word.replace(/ /g, '\\s+')}\\b`, 'i').test(text)) hits.push(`${rel(f)}: ${word}`)
    }
    expect(hits).toEqual([])
    expect(files.length).toBeGreaterThan(10)
  })
  it('no image, texture or font file is added: src/render and public contain no .png, .jpg, .jpeg, .webp, .hdr, .exr, .svg, .woff, .woff2 or .ttf file (an absent or empty public folder passes), and no TextureLoader, CanvasTexture or image URL is used in src/render', () => {
    const assets = [...filesUnder('src/render', /.*/), ...filesUnder('public', /.*/)].filter((f) => /\.(png|jpe?g|webp|hdr|exr|svg|woff2?|ttf)$/i.test(f))
    expect(assets.map(rel)).toEqual([])
    for (const f of filesUnder('src/render', /\.ts$/).filter((f) => !isTest(f))) {
      const text = read(f)
      expect(text, rel(f)).not.toMatch(/TextureLoader|CanvasTexture|ImageLoader|\.(png|jpe?g|webp|hdr|exr|svg)\b|https?:\/\//i)
    }
  })
  it('no banned name (C13) in the new gun names: Harrier, Gannet, Wren, Petrel and Hailstone', () => {
    const names = ['harrier', 'gannet', 'wren', 'petrel', 'hailstone'].map((id) => GUN_NAMES[id])
    expect(names).toEqual(['Harrier', 'Gannet', 'Wren', 'Petrel', 'Hailstone'])
    for (const name of Object.values(GUN_NAMES)) for (const word of BANNED) expect(new RegExp(`\\b${word.replace(/ /g, '\\s+')}\\b`, 'i').test(name), `${name} / ${word}`).toBe(false)
  })
})
