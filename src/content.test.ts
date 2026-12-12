import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { GUN_NAMES } from './sim/tuning'
import { filesUnder, isTest, read, rel, root } from './testing/files'

// C13: whole words, case-insensitive. "Rust" is on the list, so the Ashfall orange is called "orange" in code.
const BANNED = [
  'Call of Duty', 'Modern Warfare', 'Black Ops', 'Warzone', 'Infinity Ward', 'Treyarch', 'Activision', 'UAV', 'Care Package',
  'Chopper Gunner', 'Juggernaut', 'Nuke', 'Nuketown', 'Shipment', 'Shoot House', 'Killhouse', 'Rust', 'Gunfight', 'Pick 10',
  'Ghost', 'Soap', 'Price', 'Gaz', 'Makarov',
]

/** The extensions of image, texture and font files: a texture or font in any of these formats counts as an image file (BL-105). */
const IMAGE_EXT = 'png|jpe?g|webp|avif|bmp|tga|tiff?|dds|ktx2?|basis|hdr|exr|svg|gif|ico|woff2?|ttf|otf|eot'
const IMAGE = new RegExp(`\\.(${IMAGE_EXT})$`, 'i')
/** The extensions of audio files (BL-112): allowed only under public/audio/, and binary for the banned-word scan. */
const AUDIO_EXT = 'ogg|mp3|wav|m4a|flac|opus|aac'
const AUDIO_FILE = new RegExp(`\\.(${AUDIO_EXT})$`, 'i')
/** The files the banned-word scan reads as text: src/, maps/, index.html and public/, without the test files and without the image and audio files (binary). */
const scanned = (): string[] =>
  [...filesUnder('src', /\.(ts|json|html|css)$/), ...filesUnder('maps', /\.json$/), ...filesUnder('public', /.*/), path.join(root, 'index.html')].filter((f) => !isTest(f) && !IMAGE.test(f) && !AUDIO_FILE.test(f))

/** Every file of the repo (not node_modules, dist, ai-agent/logs or .git) that is an image, texture or font by its extension. */
function filesInRepo(re: RegExp): string[] {
  const skip = (dir: string): boolean => ['node_modules', 'dist', '.git'].includes(path.basename(dir)) || dir === path.join(root, 'ai-agent', 'logs')
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) (skip(p) ? undefined : walk(p))
      else if (re.test(e.name)) out.push(p)
    }
  }
  walk(root)
  return out
}

const imagesInRepo = (): string[] => filesInRepo(IMAGE)

describe('original content (BL-13)', () => {
  it('no word of the banned list (C13) appears, case-insensitive whole word, in src/, maps/, index.html or public/', () => {
    const files = scanned()
    const hits: string[] = []
    for (const f of files) {
      const text = read(f)
      for (const word of BANNED) if (new RegExp(`\\b${word.replace(/ /g, '\\s+')}\\b`, 'i').test(text)) hits.push(`${rel(f)}: ${word}`)
    }
    expect(hits).toEqual([])
    expect(files.length).toBeGreaterThan(10)
  })
  it('no non-test .ts file under src/ switches type checking off with a ts-nocheck comment (the ported figure and gun files are typed)', () => {
    const files = filesUnder('src', /\.ts$/).filter((f) => !isTest(f))
    expect(files.filter((f) => /^\s*\/\/\s*@ts-nocheck/m.test(read(f))).map(rel)).toEqual([])
    expect(files.length).toBeGreaterThan(30)
  })
  it('image files exist only under public/textures/world/ and public/textures/figures/ and every one is listed in the CREDITS.md of its folder (an image, texture or font anywhere else in the repo outside node_modules, dist and ai-agent/logs fails; BL-105 and BL-107)', () => {
    const worldDir = path.join(root, 'public/textures/world')
    const figuresDir = path.join(root, 'public/textures/figures')
    const all = imagesInRepo()
    expect(all.filter((f) => !f.startsWith(worldDir + path.sep) && !f.startsWith(figuresDir + path.sep)).map(rel)).toEqual([])
    for (const [dir, name] of [[worldDir, 'world'], [figuresDir, 'figures']] as const) {
      const credits = read(path.join(dir, 'CREDITS.md'))
      for (const f of all.filter((x) => x.startsWith(dir + path.sep))) expect(credits, rel(f)).toContain(`${name}/${path.relative(dir, f).split(path.sep).join('/')}`)
    }
    expect(all.filter((f) => f.startsWith(worldDir + path.sep)).length, 'the 27 files of BL-105 and BL-110 and the sky file of BL-108').toBe(28)
    expect(all.filter((f) => f.startsWith(figuresDir + path.sep)).length, 'the 4 files of BL-107').toBe(4)
  })
  it('TextureLoader appears only in src/render/world.ts among the non-test .ts files under src/render/ (the scope of BL-105\'s line), whose image names are exactly 32 distinct names: the 15 of BL-105, the 12 of BL-110 and the sky and the 4 figure files (the 5 figure files are those 4 and one of the 15); CanvasTexture appears also in src/render/gentex.ts (the decal atlas, drawn in code, no file); no other file there names an image, a canvas texture, an image loader or a URL', () => {
    const banned = new RegExp(`TextureLoader|CanvasTexture|ImageLoader|[\\w-]+\\.(${IMAGE_EXT})\\b|https?:\\/\\/`, 'i')
    const credits = read(path.join(root, 'public/textures/world/CREDITS.md')) + read(path.join(root, 'public/textures/figures/CREDITS.md'))
    const listed = new Set([...credits.matchAll(/(?:world|figures)\/[\w-]+\/([\w-]+\.(?:jpg|hdr))/g)].map((m) => m[1]))
    expect(listed.size).toBe(32) // the 31 jpg names (15 + 12 + 4) and the sky file (BL-108)
    const files = filesUnder('src/render', /\.ts$/).filter((f) => !isTest(f))
    expect(files.map(rel)).toContain('src/render/world.ts')
    for (const f of files) {
      const text = read(f)
      if (path.basename(f) === 'gentex.ts') {
        // the decal atlas is drawn on a canvas in code: a CanvasTexture is allowed here and nowhere else; no image name, loader or URL
        expect(text, rel(f)).toMatch(/CanvasTexture/)
        expect(text, rel(f)).not.toMatch(new RegExp(`TextureLoader|ImageLoader|[\\w-]+\\.(${IMAGE_EXT})\\b|https?:\\/\\/`, 'i'))
        continue
      }
      if (path.basename(f) !== 'world.ts') {
        expect(text, rel(f)).not.toMatch(banned)
        continue
      }
      expect(text).toMatch(/TextureLoader/)
      const names = [...text.matchAll(/[\w-]+\.(?:png|jpe?g|webp|hdr|exr|svg)\b/gi)].map((m) => m[0])
      expect(new Set(names), 'the image names of world.ts').toEqual(listed)
    }
  })
  it('the image-file rules know the common image, texture and font extensions: .avif, .bmp, .tga, .tif, .dds, .ktx, .ktx2, .basis, .otf and .eot as well as the old ones, and a .ts or .md name is not one (code review 2, C8)', () => {
    for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'tga', 'tif', 'tiff', 'dds', 'ktx', 'ktx2', 'basis', 'hdr', 'exr', 'svg', 'gif', 'ico', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'JPG']) expect(IMAGE.test(`a.${ext}`), ext).toBe(true)
    for (const name of ['a.ts', 'a.md', 'a.json', 'a.jpg.md', 'ktx2']) expect(IMAGE.test(name), name).toBe(false)
    // the TextureLoader line of src/render uses the same list for the names inside the code
    expect(new RegExp(`[\\w-]+\\.(${IMAGE_EXT})\\b`, 'i').test('load("x.ktx2")')).toBe(true)
  })
  it('the banned-word scan skips the listed image files', () => {
    // a random byte run of a binary file must not be able to match a banned word, so the scan never reads them
    const files = scanned()
    const worldFiles = filesUnder('public/textures/world', /\.jpg$/)
    const figureFiles = filesUnder('public/textures/figures', /\.jpg$/)
    expect(worldFiles).toHaveLength(27)
    expect(filesUnder('public/textures/world', /\.hdr$/).every((f) => !files.includes(f))).toBe(true)
    expect(figureFiles).toHaveLength(4)
    for (const f of [...worldFiles, ...figureFiles]) expect(files, rel(f)).not.toContain(f)
    expect(files.some((f) => /\.jpg$/.test(f))).toBe(false)
    expect(files.map(rel)).toContain('public/textures/world/CREDITS.md') // the text files of the folders are still read
    expect(files.map(rel)).toContain('public/textures/figures/CREDITS.md')
  })
  it('audio files exist only under public/audio/, every one listed in its CREDITS.md by sound number or group, author, site and licence, none has a name from the banned list or a real brand, and AudioContext, decodeAudioData and the audio URLs appear only in src/audio.ts among the non-test .ts files', () => {
    const audioDir = path.join(root, 'public/audio')
    const all = filesInRepo(AUDIO_FILE)
    expect(all.filter((f) => !f.startsWith(audioDir + path.sep)).map(rel)).toEqual([])
    const credits = read(path.join(audioDir, 'CREDITS.md'))
    const rows = credits.split('\n').filter((l) => l.startsWith('| `audio/'))
    for (const f of all) {
      const name = `audio/${path.relative(audioDir, f).split(path.sep).join('/')}`
      const row = rows.find((r) => r.includes(`\`${name}\``))
      expect(row, name).toBeTruthy()
      const cells = row!.split('|').map((c) => c.trim()).filter(Boolean)
      expect(cells, name).toHaveLength(5) // file, number or group, author, site, licence: nothing else
      expect(cells[3], name).toMatch(/^(bigsoundbank\.com|kenney\.nl)$/)
      expect(cells[4], name).toBe('CC0')
      expect(credits, name).not.toMatch(/https?:\/\//) // a BigSoundBank page address carries a real gun maker's name
      for (const word of BANNED) expect(new RegExp(`\\b${word.replace(/ /g, '\\s+')}\\b`, 'i').test(path.basename(f)), `${name} / ${word}`).toBe(false)
      expect(path.basename(f), name).not.toMatch(/(ak47|ak-47|ar15|ar-15|glock|colt|beretta|remington|winchester|kalashnikov|m4a1|m16|uzi|mp5|desert.?eagle|barrett)/i)
    }
    const nonTest = filesUnder('src', /\.ts$/).filter((f) => !isTest(f))
    for (const f of nonTest) {
      const isAudio = rel(f) === 'src/audio.ts'
      const t = read(f)
      expect(/AudioContext|decodeAudioData/.test(t), rel(f)).toBe(isAudio)
      expect(/audio\/[\w/]*\.ogg|['"`]audio\//.test(t), rel(f)).toBe(isAudio)
    }
  })
  it('no non-test file in src/ contains import.meta.hot', () => {
    for (const f of filesUnder('src', /\.ts$/).filter((f) => !isTest(f))) expect(read(f).includes('import.meta' + '.hot'), rel(f)).toBe(false)
  })
  it('no banned name (C13) in the new gun names: Harrier, Gannet, Wren, Petrel and Hailstone', () => {
    const names = ['harrier', 'gannet', 'wren', 'petrel', 'hailstone'].map((id) => GUN_NAMES[id])
    expect(names).toEqual(['Harrier', 'Gannet', 'Wren', 'Petrel', 'Hailstone'])
    for (const name of Object.values(GUN_NAMES)) for (const word of BANNED) expect(new RegExp(`\\b${word.replace(/ /g, '\\s+')}\\b`, 'i').test(name), `${name} / ${word}`).toBe(false)
  })
})
