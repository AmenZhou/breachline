// BL-105: the 15 image files of the world (what is on disk, its licence file, its size and graphics memory), the numbers of `WORLD`, and the loader
// (an injected loader and a short limit, so nothing here needs a network, a clock or a browser).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saltworks } from '../map/saltworks'
import { root } from '../testing/files'
import { stubTextures } from '../testing/scenes'
import { longshore } from '../map/longshore'
import { ATLAS } from './gentex'
import { contactGrid } from './detail'
import { buildScene } from './scene'
import { MK } from './surface'
import { FIGURE_DETAIL, loadFigureDetail, loadWorldTextures, resetTextureCache, WORLD, type WorldTextures } from './world'

const WORLD_DIR = path.join(root, 'public/textures/world')

/** The 15 files of the spec's table: path under `public/textures/world/`, size in bytes and sha256 (from the Poly Haven download manifest). */
const FILES: [string, number, string][] = [
  ['plastered_wall_04/plastered_wall_04_diff_1k.jpg', 299230, '52d789111bbe93d311c22e49d28b56256593c8f84c75742642403da857a36503'],
  ['plastered_wall_04/plastered_wall_04_nor_gl_1k.jpg', 427268, 'c0a41dc06e33072ec1156d89f3bd4b481a479616791d4e9df6c5ee7b3283db82'],
  ['plastered_wall_04/plastered_wall_04_arm_1k.jpg', 212525, '9ffc6cc7b58f95972361ac887df92fdf3e6d86b96ecadcac17cbc2676cb8617d'],
  ['corrugated_iron_03/corrugated_iron_03_diff_1k.jpg', 479372, 'd1378cbe96c625f79180147873c586bfc653ef5a66ea7a4a58cd5b18701f2bb4'],
  ['corrugated_iron_03/corrugated_iron_03_nor_gl_1k.jpg', 524530, '4d53371c5d615b0c60a6eb5c1944d85fc640c433d1468490bd01c4caa6a80bae'],
  ['corrugated_iron_03/corrugated_iron_03_arm_1k.jpg', 322655, 'a1c6282f54fc1f4469af18dd2ae3b9d1fbe038963e5c118ffce162fa6ceadfb6'],
  ['blue_metal_plate/blue_metal_plate_diff_1k.jpg', 395923, 'a0162bffce47d4a35613a12af22571b28c18412dc5805cbb69eac343554ef750'],
  ['blue_metal_plate/blue_metal_plate_nor_gl_1k.jpg', 238025, '970f0273c9e2e3b4fc8338bfd58a28c413b70ac4d1734d9dc8a136724bde56e6'],
  ['blue_metal_plate/blue_metal_plate_arm_1k.jpg', 419910, '9321b539fe9cf0136ea04c3405b95ae82383f31c258b9c0e37ff8a1e577b637f'],
  ['wood_planks_grey/wood_planks_grey_diff_1k.jpg', 228279, 'd758be23e8fe7bfbd73bc4ab257cfd59406e1835f6557c12a67cd4fdb15de0d8'],
  ['wood_planks_grey/wood_planks_grey_nor_gl_1k.jpg', 157419, '5e570e57d688b016b217b9e8e0592f9a8b3364406e22bf6cd775da990452bdb6'],
  ['wood_planks_grey/wood_planks_grey_arm_1k.jpg', 155198, '0464853147811dd6dcf9f286ca3753fb63fa654d081ae708070fbf0fd4614d97'],
  ['dry_ground_01/dry_ground_01_diff_1k.jpg', 604799, '75222fc97a82b635a09cf8f2891dd58bc42e49599b9fda920b2c50193fe85e9f'],
  ['dry_ground_01/dry_ground_01_nor_gl_1k.jpg', 243523, '8faf30f0656721f861dba573006c3f90e38fcda8dad481d2369145b114c6b45e'],
  ['dry_ground_01/dry_ground_01_arm_1k.jpg', 184324, 'e6627e56850bf5021162081bbd886fbb38465850dbcee854b9b5deedfb2c3fed'],
]
/** The 12 files of the four new sets (BL-110, BL-111): path under `public/textures/world/`, size in bytes and sha256 (from the Poly Haven download manifest of 2026-12-10). */
const NEW_FILES: [string, number, string][] = [
  ['red_brick_03/red_brick_03_diff_1k.jpg', 694500, '9c58254c099b2d211478f50a427fcdde622af24249ff2e94da41fb836f8c857f'],
  ['red_brick_03/red_brick_03_nor_gl_1k.jpg', 955430, '9bfd45e24720d851017c1e1678b70219c72239b2ac6b25e11d57d458bdab8503'],
  ['red_brick_03/red_brick_03_arm_1k.jpg', 162734, '31d8d33a9c44af49cd082eae8f49016aaca6d55f2fd80be2183e2ba9185bd8cf'],
  ['yellow_plaster/yellow_plaster_diff_1k.jpg', 376961, '5e67931012314b632569864200881850b67337360059f995e487f94f594c9353'],
  ['yellow_plaster/yellow_plaster_nor_gl_1k.jpg', 522586, '785d8a69535fbae8c38aa80f086c3963f22fbff014638b122368bd7b0aa491ee'],
  ['yellow_plaster/yellow_plaster_arm_1k.jpg', 113469, '36f50193778527dc668989724250198870ce03de08b8c7d1abfc96f07bea9a3c'],
  ['asphalt_02/asphalt_02_diff_1k.jpg', 731707, '1aa5ce99f58a625c71d48cfc3e68b65ca85ccb00f39e045c0a928608a0ea25ed'],
  ['asphalt_02/asphalt_02_nor_gl_1k.jpg', 1240122, '42a1c381b53204e83a982db2864479a30bc127bbdeebb1006f8ee51bff099df3'],
  ['asphalt_02/asphalt_02_arm_1k.jpg', 296770, '56bd8e591a3db579846fcb5185f60b0651e0bd4ea85c3529c339e6746243c9cf'],
  ['concrete_floor_worn_001/concrete_floor_worn_001_diff_1k.jpg', 118806, '6e40c0fc908f4d66431836f5abe203f3a4eb064e88824378a91a46a26e2f464c'],
  ['concrete_floor_worn_001/concrete_floor_worn_001_nor_gl_1k.jpg', 110906, '523bd94a1be5dd2f11c2ae2b7d7c77445cf5bd9e41604db515a7c8364dcba067'],
  ['concrete_floor_worn_001/concrete_floor_worn_001_arm_1k.jpg', 152919, 'b21e63637d04b969894bd40a45df185d77671ed74b8955cd6e403c34ed465043'],
]
const NEW_PACK_BYTES: Record<string, number> = { red_brick_03: 1_812_664, yellow_plaster: 1_013_016, asphalt_02: 2_268_599, concrete_floor_worn_001: 382_631 }
/** BL-108: the sky picture, the one Radiance file: path under `public/textures/world/`, size in bytes and sha256 (from the download manifest). */
const SKY_FILE = ['kloofendal_48d_partly_cloudy_puresky/kloofendal_48d_partly_cloudy_puresky_1k.hdr', 1_435_119, 'fd94c84997b8a3c353b62c2125a9b44e19509956986a126e472684432a02d798'] as const
/** Bytes of the 3 files of each material, as the table of the spec gives them. */
const PACK_BYTES: Record<string, number> = { plastered_wall_04: 939_023, corrugated_iron_03: 1_326_557, blue_metal_plate: 1_053_858, wood_planks_grey: 540_896, dry_ground_01: 1_032_646 }

const FIGURES_DIR = path.join(root, 'public/textures/figures')
/** Height of each figure file in pixels (all are 1024 wide): stretch_poplin and bi_stretch are not square as delivered. */
const HEIGHT: Record<string, number> = { stretch_poplin: 988, bi_stretch: 1023, weathered_pvc_tank: 1024, fabric_leather_02: 1024 }
/** The 4 new figure files of BL-107's table: path under `public/textures/figures/`, size in bytes and sha256 (from the Poly Haven download manifest). */
const FIGURE_FILES: [string, number, string][] = [
  ['stretch_poplin/stretch_poplin_nor_gl_1k.jpg', 582698, 'a94ae78f3e4726bc6ce7d4eee75dc6c54af270579ab26405a972814789fbe4cf'],
  ['bi_stretch/bi_stretch_nor_gl_1k.jpg', 640580, 'b282a065f0fc027e375c2cfe35a6344b18d9e7154f3f7b3604ab9c7fdf6e6b1a'],
  ['weathered_pvc_tank/weathered_pvc_tank_nor_gl_1k.jpg', 487219, 'c851714fc6fc44cddea2e60e435f1fa71af2752100c07a76c46850b6e6c35154'],
  ['fabric_leather_02/fabric_leather_02_nor_gl_1k.jpg', 170918, '2652ece55bd2780be1e16fb5ebc4171b139da45bcf9839a161b9ae236534e471'],
]

const sha256 = (file: string): string => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

/** Width, height and bits per sample of a JPEG, read from its start-of-frame marker. */
function jpegFrame(file: string): { width: number; height: number; bits: number } {
  const b = fs.readFileSync(file)
  let i = 2 // after FFD8
  while (i < b.length) {
    if (b[i] !== 0xff) throw new Error(`${file}: no marker at ${i}`)
    const marker = b[i + 1]!
    const len = b.readUInt16BE(i + 2)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { bits: b[i + 4]!, height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) }
    i += 2 + len
  }
  throw new Error(`${file}: no start-of-frame marker`)
}

describe('the world image files (BL-105)', () => {
  it('public/textures/world holds exactly the 15 files of the table (and the 12 of BL-110 and the sky), CREDITS.md lists each with its source page, direct URL, size and sha256, and every size and sha256 matches the file on disk', () => {
    const onDisk = (fs.readdirSync(WORLD_DIR, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(WORLD_DIR, f)).isFile()).sort()
    expect(onDisk).toEqual([...FILES.map(([f]) => f), ...NEW_FILES.map(([f]) => f), SKY_FILE[0], 'CREDITS.md'].sort()) // the 15 jpg, the 12 of BL-110, the one HDR (BL-108) and the licence file
    const credits = fs.readFileSync(path.join(WORLD_DIR, 'CREDITS.md'), 'utf8')
    expect(credits).toContain('CC0')
    expect(credits).toContain('https://polyhaven.com/license')
    const perPack: Record<string, number> = {}
    for (const [file, bytes, hash] of FILES) {
      const pack = file.split('/')[0]!
      const row = credits.split('\n').find((l) => l.includes(`world/${file}`))
      expect(row, `${file} is listed in CREDITS.md`).toBeDefined()
      expect(row, `${file} source page`).toContain(`https://polyhaven.com/a/${pack}`)
      expect(row, `${file} direct URL`).toContain(`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${file}`)
      expect(row, `${file} size`).toContain(`| ${bytes} |`)
      expect(row, `${file} sha256`).toContain(hash)
      const disk = path.join(WORLD_DIR, file)
      expect(fs.statSync(disk).size, `${file} size on disk`).toBe(bytes)
      expect(sha256(disk), `${file} sha256 on disk`).toBe(hash)
      perPack[pack] = (perPack[pack] ?? 0) + bytes
    }
    expect(perPack).toEqual(PACK_BYTES)
  })

  it('every jpg is a 1024 x 1024 8-bit JPEG (read from the SOF marker), the hdr a 1024 x 512 Radiance file, and the sum of the files under public/textures/world and public/audio is at most 13,000,000 bytes (now 11,805,009 with no audio yet)', () => {
    let sum = 0
    for (const [file, bytes] of [...FILES, ...NEW_FILES]) {
      expect(jpegFrame(path.join(WORLD_DIR, file)), file).toEqual({ width: 1024, height: 1024, bits: 8 })
      sum += bytes
    }
    expect(sum).toBe(4_892_980 + 5_476_910)
    expect(Object.values(PACK_BYTES).reduce((a, b) => a + b, 0) + Object.values(NEW_PACK_BYTES).reduce((a, b) => a + b, 0)).toBe(sum)
    const audio = path.join(root, 'public/audio')
    const audioBytes = fs.existsSync(audio) ? (fs.readdirSync(audio, { recursive: true }) as string[]).reduce((n, f) => n + (fs.statSync(path.join(audio, f)).isFile() ? fs.statSync(path.join(audio, f)).size : 0), 0) : 0
    const download = sum + SKY_FILE[1] + audioBytes
    expect(download).toBe(11_805_009 + audioBytes)
    expect(download).toBeLessThanOrEqual(13_000_000)
  })

  it('graphics memory of the world textures of BL-105 to BL-111, from the headers for the 27 maps and from the code constants for the sky, the decal atlas and the contact grid, is 159,065,451 bytes on Longshore and at most 167,772,160', () => {
    let bytes = 0
    for (const [file] of [...FILES, ...NEW_FILES]) {
      const { width, height } = jpegFrame(path.join(WORLD_DIR, file))
      bytes += width * height * 4 * (4 / 3)
    }
    expect(Math.round(bytes), 'the 27 maps with mips').toBe(150_994_944)
    const grid = contactGrid(longshore)
    const sky = 1024 * 512 * 8 // half-float RGBA, no mips
    const atlas = Math.round(ATLAS.size[0] * ATLAS.size[1] * 4 * (4 / 3)) // RGBA8 with mips
    const total = Math.round(bytes) + sky + atlas + grid.w * grid.h // R8 contact grid, no mips
    expect([sky, atlas, grid.w * grid.h]).toEqual([4_194_304, 2_796_203, 1_080_000])
    expect(total).toBe(159_065_451)
    expect(total).toBeLessThanOrEqual(167_772_160)
  })

  it('public/textures/world holds the 12 new jpg files of the table and CREDITS.md lists each with source page, direct URL, size and sha256, each size and sha256 matches the file on disk, each is a 1024 x 1024 8-bit JPEG', () => {
    const credits = fs.readFileSync(path.join(WORLD_DIR, 'CREDITS.md'), 'utf8')
    expect(NEW_FILES).toHaveLength(12)
    expect(credits).toContain('Rob Tuytel')
    for (const [file, bytes, hash] of NEW_FILES) {
      const pack = file.split('/')[0]!
      const row = credits.split('\n').find((l) => l.includes(`world/${file}`))
      expect(row, `${file} is listed in CREDITS.md`).toBeDefined()
      expect(row, `${file} source page`).toContain(`https://polyhaven.com/a/${pack}`)
      expect(row, `${file} direct URL`).toContain(`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${file}`)
      expect(row, `${file} size`).toContain(`| ${bytes} |`)
      expect(row, `${file} sha256`).toContain(hash)
      const disk = path.join(WORLD_DIR, file)
      expect(fs.statSync(disk).size, `${file} size on disk`).toBe(bytes)
      expect(sha256(disk), `${file} sha256 on disk`).toBe(hash)
      expect(jpegFrame(disk), file).toEqual({ width: 1024, height: 1024, bits: 8 })
    }
  })
})

describe('the sky file (BL-108)', () => {
  it('the HDR file is a Radiance file ("#?RADIANCE" header, 1024 x 512), its size (1,435,119) and sha256 (the full value in "File" above) are pinned in the test and match the CREDITS.md of the folder', () => {
    const [file, bytes, hash] = SKY_FILE
    const disk = path.join(WORLD_DIR, file)
    const head = fs.readFileSync(disk).subarray(0, 120).toString('latin1')
    expect(head.startsWith('#?RADIANCE')).toBe(true)
    expect(head).toContain('FORMAT=32-bit_rle_rgbe')
    expect(head).toContain('-Y 512 +X 1024') // 1024 x 512
    expect(fs.statSync(disk).size).toBe(bytes)
    expect(sha256(disk)).toBe(hash)
    expect(WORLD.sky).toEqual({ pack: 'kloofendal_48d_partly_cloudy_puresky', file: 'kloofendal_48d_partly_cloudy_puresky_1k.hdr' })
    expect(file).toBe(`${WORLD.sky.pack}/${WORLD.sky.file}`)
    const credits = fs.readFileSync(path.join(WORLD_DIR, 'CREDITS.md'), 'utf8')
    const row = credits.split('\n').find((l) => l.includes(`world/${file}`))
    expect(row, 'the HDR is listed in CREDITS.md').toBeDefined()
    expect(row).toContain('https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky')
    expect(row).toContain('https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloofendal_48d_partly_cloudy_puresky_1k.hdr')
    expect(row).toContain(`| ${bytes} |`)
    expect(row).toContain(hash)
    expect(credits).toContain('Greg Zaal')
    expect(credits).toContain('Jarod Guest')
    // 1024 x 512 half-float RGBA: 8 bytes a texel, no mips
    expect(1024 * 512 * 8).toBe(4_194_304)
  })
})

describe('the figure image files (BL-107)', () => {
  it('public/textures/figures holds exactly the 4 files of the table, CREDITS.md lists each with source page, direct URL, size and sha256, every size and sha256 matches the file on disk, each is a JPEG of 1024 x 1024 except stretch_poplin (1024 x 988) and bi_stretch (1024 x 1023), the sum is at most 2,097,152 bytes (now 1,881,415)', () => {
    const onDisk = (fs.readdirSync(FIGURES_DIR, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(FIGURES_DIR, f)).isFile()).sort()
    expect(onDisk).toEqual([...FIGURE_FILES.map(([f]) => f), 'CREDITS.md'].sort())
    const credits = fs.readFileSync(path.join(FIGURES_DIR, 'CREDITS.md'), 'utf8')
    expect(credits).toContain('CC0')
    expect(credits).toContain('https://polyhaven.com/license')
    let sum = 0
    for (const [file, bytes, hash] of FIGURE_FILES) {
      const pack = file.split('/')[0]!
      const row = credits.split('\n').find((l) => l.includes(`figures/${file}`))
      expect(row, `${file} is listed in CREDITS.md`).toBeDefined()
      expect(row, `${file} source page`).toContain(`https://polyhaven.com/a/${pack}`)
      expect(row, `${file} direct URL`).toContain(`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${file}`)
      expect(row, `${file} size`).toContain(`| ${bytes} |`)
      expect(row, `${file} sha256`).toContain(hash)
      const disk = path.join(FIGURES_DIR, file)
      expect(fs.statSync(disk).size, `${file} size on disk`).toBe(bytes)
      expect(sha256(disk), `${file} sha256 on disk`).toBe(hash)
      // Two of the approved files are not square (owner decision 2026-12-09, picture gate: the real sizes are accepted): the test pins what is on disk.
      expect(jpegFrame(disk), file).toEqual({ width: 1024, height: HEIGHT[pack]!, bits: 8 })
      expect(HEIGHT[pack]!, `${file} is at most 1024 high, so the graphics memory of 1024 x 1024 maps is an upper bound`).toBeLessThanOrEqual(1024)
      sum += bytes
    }
    expect(sum).toBe(1_881_415)
    expect(sum).toBeLessThanOrEqual(2_097_152)
    // the fifth figure file is the world's own: one copy on disk, and not listed in this folder's table
    expect(credits).not.toContain('figures/blue_metal_plate')
    expect(fs.existsSync(path.join(WORLD_DIR, 'blue_metal_plate/blue_metal_plate_nor_gl_1k.jpg'))).toBe(true)
  })
})

describe('WORLD and the loader (BL-105)', () => {
  beforeEach(() => resetTextureCache())
  afterEach(() => {
    WORLD.enabled = true
    FIGURE_DETAIL.enabled = true
    vi.restoreAllMocks()
  })

  it('WORLD pins pack, tile, contrast, AO strength, mean and norm of the 4 new sets (measured in the build from every pixel, linear light) and the BL-110 and BL-111 switches', () => {
    expect([WORLD.grime, WORLD.puddles]).toEqual([true, true])
    expect(WORLD.materials.brick).toMatchObject({ pack: 'red_brick_03', tile: 1.0, contrast: 1.25, ao: 0.9, mean: [0.15497, 0.09969, 0.08316], norm: [1.03, 1.068, 1.0849], flatten: 6 })
    expect(WORLD.materials.plaster).toMatchObject({ pack: 'yellow_plaster', tile: 2.0, contrast: 1.5, ao: 0.9, mean: [0.26052, 0.18881, 0.07453], norm: [1.0033, 1.0034, 1.0044], flatten: 5 })
    expect(WORLD.materials.asphalt).toMatchObject({ pack: 'asphalt_02', tile: 3.0, contrast: 1.35, ao: 0.8, mean: [0.11198, 0.11036, 0.09824], norm: [1.0696, 1.07, 1.0775] })
    expect(WORLD.materials.apron).toMatchObject({ pack: 'concrete_floor_worn_001', tile: 3.0, contrast: 1.5, ao: 0.8, mean: [0.09321, 0.09427, 0.08907], norm: [1.0028, 1.0029, 1.0034] })
    // the real tile sizes of the scans: brick 1 m, plaster 2 m, asphalt 3 m, worn concrete 3 m
    expect(['brick', 'plaster', 'asphalt', 'apron'].map((k) => WORLD.materials[k as 'brick'].tile)).toEqual([1, 2, 3, 3])
  })

  it('WORLD pins every number of BL-105 and BL-106: pack, tile, contrast, AO strength, mean and norm per material, the flatten level `uFlatten` (5 for concrete and ground, 0 for container, metal and wood), the 10 s limit, anisotropy 8, WORLD.enabled true', () => {
    const want = {
      concrete: { pack: 'plastered_wall_04', tile: 3.2, contrast: 1.5, ao: 0.9, flatten: 5, mean: [0.26636, 0.2554, 0.24444], norm: [1, 1, 1] },
      container: { pack: 'corrugated_iron_03', tile: 2.0, contrast: 1.6, ao: 0.8, flatten: 0, mean: [0.1521, 0.18247, 0.18158], norm: [1.009, 1.0032, 1.0023] },
      metal: { pack: 'blue_metal_plate', tile: 2.5, contrast: 1.5, ao: 0.8, flatten: 0, mean: [0.02339, 0.04937, 0.07362], norm: [1.0748, 1.0203, 1.0107] },
      wood: { pack: 'wood_planks_grey', tile: 1.5, contrast: 1.8, ao: 0.8, flatten: 0, mean: [0.06371, 0.06067, 0.0531], norm: [1.0975, 1.1009, 1.1174] },
      ground: { pack: 'dry_ground_01', tile: 4.0, contrast: 1.1, ao: 0.7, flatten: 5, mean: [0.23879, 0.19997, 0.14764], norm: [1.0048, 1.0048, 1.0047] },
      // BL-110 and BL-111 (measured in the build from every pixel, linear light: scratch script measure-sets.mjs; tiles are the real sizes of the scans)
      brick: { pack: 'red_brick_03', tile: 1.0, contrast: 1.25, ao: 0.9, flatten: 6, mean: [0.15497, 0.09969, 0.08316], norm: [1.03, 1.068, 1.0849] },
      plaster: { pack: 'yellow_plaster', tile: 2.0, contrast: 1.5, ao: 0.9, flatten: 5, mean: [0.26052, 0.18881, 0.07453], norm: [1.0033, 1.0034, 1.0044] },
      asphalt: { pack: 'asphalt_02', tile: 3.0, contrast: 1.35, ao: 0.8, flatten: 0, mean: [0.11198, 0.11036, 0.09824], norm: [1.0696, 1.07, 1.0775] },
      apron: { pack: 'concrete_floor_worn_001', tile: 3.0, contrast: 1.5, ao: 0.8, flatten: 0, mean: [0.09321, 0.09427, 0.08907], norm: [1.0028, 1.0029, 1.0034] },
    }
    for (const [name, w] of Object.entries(want)) expect(WORLD.materials[name as keyof typeof want], name).toMatchObject(w)
    expect(Object.keys(WORLD.materials)).toEqual(Object.keys(want))
    expect(WORLD.loadTimeoutMs).toBe(10_000)
    expect(WORLD.anisotropy).toBe(8)
    expect(WORLD.enabled).toBe(true)
    // BL-106: the seam tolerance, the contact grid, and the sizes of the trims
    expect(WORLD.detail.seamEpsilon).toBe(1e-3)
    expect(WORLD.detail.contact).toEqual({ cell: 0.1, maxMinY: 0.4, radiusCells: 5, rounds: 2, gain: 2.2, strength: 0.9 })
    expect(WORLD.detail.window).toEqual({ maxThin: 0.5, bar: 0.07, out: 0.03, sillExtra: 0.02, colour: 0xcfc8b8 })
    expect(WORLD.detail.door).toEqual({ top: 2.4, colour: 0xcfc8b8 })
    expect(WORLD.detail.plinth).toEqual({ height: 0.4, out: 0.03, maxMinY: 0.01, minMaxY: 3.0, maxThin: 0.35, minLong: 1.0, colour: 0x9a9488 })
    expect(WORLD.detail.cornice).toEqual({ height: 0.28, out: 0.045, colour: 0xcfc8b8 })
    expect(WORLD.detail.container).toEqual({ casting: [0.17, 0.12, 0.17], castingOut: 0.03, barWide: 0.04, barOut: 0.035, barInset: 0.2, barAt: [0.14, 0.38, 0.62, 0.86], colour: 0x5b574f })
  })

  /** A loader that returns a 1 x 1 data texture for every URL and remembers what it was asked for. */
  const recording = (): { loader: (url: string) => Promise<THREE.Texture>; urls: string[] } => {
    const urls: string[] = []
    return { urls, loader: (url) => (urls.push(url), Promise.resolve(new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1))) }
  }

  it('loadWorldTextures({ loader: stub }) gives 27 textures (diffuse SRGBColorSpace; normal and arm NoColorSpace; RepeatWrapping; mipmaps on; anisotropy 8), resolves null with exactly one console.warn when one file fails and when a never-resolving stub passes the limit (the test passes timeoutMs 20, so no fake timer is needed), and never throws; resetTextureCache() runs in beforeEach, and a second call without a reset asks the stub loader for no file twice', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const ok = recording()
    const set = (await loadWorldTextures({ loader: ok.loader }))!
    expect(set).not.toBeNull()
    expect(Object.keys(set)).toEqual(['concrete', 'container', 'metal', 'wood', 'ground', 'brick', 'plaster', 'asphalt', 'apron', 'sky']) // the sky picture of BL-108 is the 16th file
    const { sky, ...maps } = set
    // the sky: no mips, linear, repeats in the azimuth only
    expect([sky!.generateMipmaps, sky!.minFilter, sky!.magFilter, sky!.wrapS, sky!.wrapT]).toEqual([false, THREE.LinearFilter, THREE.LinearFilter, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping])
    for (const m of Object.values(maps)) {
      expect(m.diff.colorSpace).toBe(THREE.SRGBColorSpace)
      expect(m.nor.colorSpace).toBe(THREE.NoColorSpace)
      expect(m.arm.colorSpace).toBe(THREE.NoColorSpace)
      for (const t of [m.diff, m.nor, m.arm]) {
        expect([t.wrapS, t.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping])
        expect(t.generateMipmaps).toBe(true)
        expect(t.minFilter).toBe(THREE.LinearMipmapLinearFilter)
        expect(t.magFilter).toBe(THREE.LinearFilter)
        expect(t.anisotropy).toBe(8)
      }
    }
    expect(new Set(Object.values(maps).flatMap((m) => [m.diff, m.nor, m.arm])).size).toBe(27)
    expect(ok.urls).toHaveLength(28)
    // the same files again, no reset: the table answers, the loader is not asked for any file twice
    expect(await loadWorldTextures({ loader: ok.loader })).not.toBeNull()
    expect(ok.urls).toHaveLength(28)
    expect(new Set(ok.urls).size).toBe(28)
    expect(warn).not.toHaveBeenCalled()

    // one file fails: null and exactly one warning, no throw (the failed file leaves the table, so a later call asks again)
    resetTextureCache()
    const failing = recording()
    const failOne = (url: string): Promise<THREE.Texture> => (url.includes('wood_planks_grey_nor_gl') ? Promise.reject(new Error('404')) : failing.loader(url))
    expect(await loadWorldTextures({ loader: failOne })).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    // no reset: the 27 files that loaded were freed with the failed call (code review 2, C2), the rejected one left the table, so a later call asks for all 28
    const retry = recording()
    expect(await loadWorldTextures({ loader: retry.loader })).not.toBeNull()
    expect(retry.urls).toHaveLength(28)

    // nothing ever answers: null after the limit, one warning
    resetTextureCache()
    warn.mockClear()
    expect(await loadWorldTextures({ loader: () => new Promise<THREE.Texture>(() => undefined), timeoutMs: 20 })).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    // and a later call with a working loader loads (the pending files were removed from the table)
    expect(await loadWorldTextures({ loader: recording().loader })).not.toBeNull()
  })

  it('a load that fails or times out disposes the textures it loaded and that no returned set holds and drops them from the table, drops its files that never answered, and keeps a file that a returned set holds (the shared metal plate stays one Texture) (code review 2, C1, C2)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const disposed: string[] = []
    // a loader that answers every file at once, and tells when a texture it made is disposed
    const answering = (log: string[]) => (url: string): Promise<THREE.Texture> => {
      log.push(url)
      const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1)
      t.addEventListener('dispose', () => disposed.push(url))
      return Promise.resolve(t)
    }
    const plate = 'textures/world/blue_metal_plate/blue_metal_plate_nor_gl_1k.jpg'

    // the figures load first and hold the plate; the world then loses a file: its other files are disposed, the plate is not
    const first: string[] = []
    const figures = (await loadFigureDetail({ loader: answering(first) }))!
    const second: string[] = []
    const failWood = (url: string): Promise<THREE.Texture> => (url.includes('wood_planks_grey_nor_gl') ? Promise.reject(new Error('404')) : answering(second)(url))
    expect(await loadWorldTextures({ loader: failWood })).toBeNull()
    expect(disposed).not.toContain(plate)
    expect(disposed).toHaveLength(26) // 27 files answered (the sky among them), the plate was already in the table and held
    const third: string[] = []
    const world = (await loadWorldTextures({ loader: answering(third) }))!
    expect(third).toHaveLength(27) // all but the plate
    expect(third).not.toContain(plate)
    expect(world.metal.nor).toBe(figures.met)

    // a timeout: the files that answered and are not held are disposed, the ones that never answered leave the table
    resetTextureCache()
    disposed.length = 0
    const hang = (url: string): Promise<THREE.Texture> => (url.includes('wood_') ? new Promise<THREE.Texture>(() => undefined) : answering([])(url))
    expect(await loadWorldTextures({ loader: hang, timeoutMs: 20 })).toBeNull()
    expect(disposed).toHaveLength(25) // 28 files, 3 of wood never answered
    const retry: string[] = []
    expect(await loadWorldTextures({ loader: answering(retry) })).not.toBeNull()
    expect(retry).toHaveLength(28)
  })

  it('a call that fails because one file rejected, while another file is still pending, leaves the pending file in the table: it is not asked for again and is reused when it answers late (only a timeout clears pending files)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const pending = 'wood_planks_grey_diff'
    const rejected = 'wood_planks_grey_nor_gl'
    const tex = (): THREE.Texture => new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1)
    let answerLate: (t: THREE.Texture) => void = () => undefined
    const first = (url: string): Promise<THREE.Texture> => {
      if (url.includes(pending)) return new Promise<THREE.Texture>((resolve) => { answerLate = resolve })
      return url.includes(rejected) ? Promise.reject(new Error('404')) : Promise.resolve(tex())
    }
    expect(await loadWorldTextures({ loader: first })).toBeNull()
    answerLate(tex())
    await Promise.resolve()
    const second = recording()
    expect(await loadWorldTextures({ loader: second.loader })).not.toBeNull()
    expect(second.urls.filter((u) => u.includes(rejected))).toHaveLength(1) // the rejected file left the table by itself
    expect(second.urls.filter((u) => u.includes(pending))).toHaveLength(0) // the pending one stayed, and answered
  })

  it('the texture URLs: every URL the stub loader is asked for starts with `textures/world/` (BL-107: `textures/figures/`), has no leading slash and no `public/`, and, with its first `textures/` segment read as the folder `public/textures/`, names a file that exists (15 of 15 for the world, 4 of 4 for the figures)', async () => {
    const rec = recording()
    expect(await loadWorldTextures({ loader: rec.loader })).not.toBeNull()
    expect(rec.urls).toHaveLength(28) // the 27 maps and the sky file
    for (const url of rec.urls) {
      expect(url.startsWith('textures/world/'), url).toBe(true)
      expect(url.startsWith('/'), url).toBe(false)
      expect(url.includes('public/'), url).toBe(false)
      expect(fs.existsSync(path.join(root, 'public', url)), `${url} exists under public/`).toBe(true)
    }
    // the figures: 4 files under textures/figures/ (the fifth is the world's, asked for by its textures/world/ URL)
    resetTextureCache()
    const fig = recording()
    expect(await loadFigureDetail({ loader: fig.loader })).not.toBeNull()
    expect(fig.urls).toHaveLength(5)
    expect(fig.urls.filter((u) => u.startsWith('textures/figures/'))).toHaveLength(4)
    expect(fig.urls.filter((u) => u.startsWith('textures/world/'))).toEqual(['textures/world/blue_metal_plate/blue_metal_plate_nor_gl_1k.jpg'])
    for (const url of fig.urls) {
      expect(url.startsWith('/'), url).toBe(false)
      expect(url.includes('public/'), url).toBe(false)
      expect(fs.existsSync(path.join(root, 'public', url)), `${url} exists under public/`).toBe(true)
    }
  })

  it('FIGURE_DETAIL pins the tile sizes 3.57, 3.77, 1.015, 0.4 and 2.0 per metre, the strengths 1.0 and 0.7, the 10 s limit and enabled true', () => {
    expect(FIGURE_DETAIL.perMetre).toEqual({ fab: 3.57, web: 3.77, poly: 1.015, met: 0.4, lea: 2.0 })
    expect(FIGURE_DETAIL.strength).toEqual({ poly: 0.7, other: 1.0 })
    expect(FIGURE_DETAIL.loadTimeoutMs).toBe(10_000)
    expect(FIGURE_DETAIL.enabled).toBe(true)
  })

  it('FIGURE_DETAIL maps each kind to its file as the table says: camo (0) and fabric (1) to stretch_poplin, web (2) to bi_stretch, poly (3) to weathered_pvc_tank, leather (8) to fabric_leather_02, metal (4) and rail (7) to blue_metal_plate, lens (6) to none; with the tile sizes and strengths of the line above', () => {
    expect(MK).toMatchObject({ camo: 0, fabric: 1, web: 2, poly: 3, leather: 8, metal: 4, rail: 7, lens: 6 })
    expect(FIGURE_DETAIL.packOfKind).toEqual({ camo: 'stretch_poplin', fabric: 'stretch_poplin', web: 'bi_stretch', poly: 'weathered_pvc_tank', leather: 'fabric_leather_02', metal: 'blue_metal_plate', rail: 'blue_metal_plate', lens: null })
    expect(Object.keys(FIGURE_DETAIL.packOfKind).sort()).toEqual(Object.keys(MK).sort())
  })

  it('loadFigureDetail({ loader: stub }) gives the 5 textures (NoColorSpace, RepeatWrapping, mipmaps, anisotropy 8) and resolves null with one console.warn when one file fails or a never-resolving stub passes the limit (timeoutMs 20); it never throws; and with a shared stub loader, loadWorldTextures and loadFigureDetail called one after the other (after one resetTextureCache()) ask the loader for the file blue_metal_plate_nor_gl_1k.jpg once and hand back the same Texture object', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const ok = recording()
    const set = (await loadFigureDetail({ loader: ok.loader }))!
    expect(Object.keys(set)).toEqual(['fab', 'web', 'lea', 'poly', 'met'])
    for (const t of Object.values(set)) {
      expect(t.colorSpace).toBe(THREE.NoColorSpace)
      expect([t.wrapS, t.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping])
      expect(t.generateMipmaps).toBe(true)
      expect(t.minFilter).toBe(THREE.LinearMipmapLinearFilter)
      expect(t.anisotropy).toBe(8)
    }
    expect(new Set(Object.values(set)).size).toBe(5)
    expect(warn).not.toHaveBeenCalled()

    // one file fails: null and exactly one warning, no throw
    resetTextureCache()
    const failOne = (url: string): Promise<THREE.Texture> => (url.includes('bi_stretch') ? Promise.reject(new Error('404')) : recording().loader(url))
    expect(await loadFigureDetail({ loader: failOne })).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)

    // nothing ever answers: null after the limit, one warning
    resetTextureCache()
    warn.mockClear()
    expect(await loadFigureDetail({ loader: () => new Promise<THREE.Texture>(() => undefined), timeoutMs: 20 })).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)

    // both loaders, one shared stub: the metal plate normal map is asked for once and is the same Texture in both sets
    resetTextureCache()
    const shared = recording()
    const world = (await loadWorldTextures({ loader: shared.loader }))!
    const figures = (await loadFigureDetail({ loader: shared.loader }))!
    expect(shared.urls.filter((u) => u.endsWith('blue_metal_plate_nor_gl_1k.jpg'))).toHaveLength(1)
    expect(shared.urls).toHaveLength(28 + 4)
    expect(figures.met).toBe(world.metal.nor)
  })

  it('the Loading word is readable: the colour of `#app` in index.html has a contrast of at least 4.5 to the page background (`main.ts` writes the word into `#app`, which sets no colour of its own in the script)', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
    const hex = (rule: RegExp): number[] => {
      const m = html.match(rule)
      expect(m, `${rule} is in index.html`).not.toBeNull()
      const h = m![1]!.length === 3 ? m![1]!.replace(/./g, '$&$&') : m![1]!
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    }
    const luminance = ([r, g, b]: number[]): number => [r, g, b].map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0)
    const text = luminance(hex(/#app\s*\{[^}]*?[;{\s]color:\s*#([0-9a-f]{6}|[0-9a-f]{3})/i))
    const page = luminance(hex(/body\s*\{[^}]*background:\s*#([0-9a-f]{6}|[0-9a-f]{3})/i))
    expect((Math.max(text, page) + 0.05) / (Math.min(text, page) + 0.05)).toBeGreaterThanOrEqual(4.5)
  })

  it('the flags: with `WORLD.enabled` set to false (on the exported object, restored in `afterEach`) `loadWorldTextures({ loader: spy })` resolves `null` and the spy is not called; the same for `FIGURE_DETAIL.enabled` false and `loadFigureDetail`; and `buildScene(map, null)` is today\'s scene', async () => {
    const spy = vi.fn(() => Promise.resolve(new THREE.Texture()))
    WORLD.enabled = false
    expect(await loadWorldTextures({ loader: spy })).toBeNull()
    expect(spy).not.toHaveBeenCalled()
    FIGURE_DETAIL.enabled = false
    expect(await loadFigureDetail({ loader: spy })).toBeNull()
    expect(spy).not.toHaveBeenCalled()
    // a set that is handed over while the flag is false is not used either
    const stub: WorldTextures = stubTextures()
    for (const built of [buildScene(saltworks, null), buildScene(saltworks, stub)]) {
      expect(built.contactTexture).toBeNull()
      expect(built.scene.children.some((o) => o.userData.trim)).toBe(false)
      const ground = built.scene.children.find((o) => o.userData.ground) as THREE.Mesh
      expect(ground.geometry).toBeInstanceOf(THREE.PlaneGeometry)
      expect(ground.material).toBeInstanceOf(THREE.MeshLambertMaterial)
    }
    WORLD.enabled = true
    const today = buildScene(saltworks)
    expect(today.contactTexture).toBeNull()
    expect(today.scene.children.some((o) => o.userData.trim)).toBe(false)
  })
})

/** BL-112: the 9 BigSoundBank files of `public/audio/`: name, size in bytes and sha256 (the download manifest of 2026-12-10). The 45 Kenney clips are not here yet. */
const AUDIO_DIR = path.join(root, 'public/audio')
const AUDIO_FILES: [string, number, string][] = [
  ['shot_rifle.ogg', 56599, '5ec1e7d51215f208690efeaa1142ed759f211cff097d7ad117da1f1cbaccfaae'],
  ['shot_smg.ogg', 56399, 'd6c7335eee9ad3c686c6a659d402c21fcdc33dc5cdedf0ceec6f8bfffede8799'],
  ['shot_pistol.ogg', 52698, 'ab2231339d7e718d73093f3bfe6141b490f7bf7967c1b66cf0678b36f51b0bb9'],
  ['shot_shotgun.ogg', 11211, 'cc567a0d02eb03b50844f27ab1bdc290bd5b4e7cce3e9a149bfeaa77f07d4e3e'],
  ['blast_near.ogg', 11257, '391364c45297eabf75e25932435f48c4635e19c22668fc4fbd2823d6d864b55c'],
  ['blast_far.ogg', 21163, '8d3f0a80ccb6e9ae547e4df36bd9b4f596274769342cbce5feb52d6a9de5094e'],
  ['mag_in.ogg', 21900, 'ae73d0dd9a102f855f68657a8a70642bb6419f676969cd00c58b3f2713685df0'],
  ['bolt.ogg', 20039, '5b6b23f76c7ac5c62eb51fcfbb729306b0ed098d74854fa851b81bf7ceeb3dee'],
  ['casing.ogg', 19197, '0bdca12480aae9bc5c5ee4dde337a723cd2b82f8fc18f7a04d0f97f862f20e8d'],
]

describe('the audio files (BL-112)', () => {
  it('the 9 BigSoundBank files are on disk (names without a brand), every size and sha256 matches the table pinned here (the credits carry none), the 9 sum to 270,463 bytes, each starts with the Ogg capture pattern', () => {
    const onDisk = (fs.readdirSync(AUDIO_DIR) as string[]).filter((f) => f.endsWith('.ogg')).sort()
    expect(onDisk).toEqual(AUDIO_FILES.map(([f]) => f).sort())
    let sum = 0
    for (const [file, bytes, hash] of AUDIO_FILES) {
      const disk = path.join(AUDIO_DIR, file)
      expect(fs.statSync(disk).size, `${file} size`).toBe(bytes)
      expect(sha256(disk), `${file} sha256`).toBe(hash)
      expect(fs.readFileSync(disk).subarray(0, 4).toString('latin1'), file).toBe('OggS')
      sum += bytes
    }
    expect(sum).toBe(270_463)
  })
  // waits for the owner's Kenney zip: the 45 clips, their official sizes and sha256 are pinned here when the files are dropped in
  it.todo("public/audio holds exactly the 54 files, every size and sha256 matches the table pinned in the test (the credits carry none), the sum is 627,873 bytes unless the official Kenney sizes differ (then the new sum) (waits for the owner's Kenney zip)")
})
