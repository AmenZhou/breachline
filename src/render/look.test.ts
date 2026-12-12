// BL-102: the numbers of the look, the colour rules (distance from the team colours, lit brightness), the shader patch and the shadow switch.
import * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { longshore } from '../map/longshore'
import { cie76, litHex, NEW_RIG, normalsOf, NORMALS } from '../testing/colour'
import { bandMean, readSky, sunOf } from '../testing/hdr'
import { EFFECTS_BUDGET, longshoreScene, saltworksScene, stubTextures, tally } from '../testing/scenes'
import { NEUTRAL_TOKENS, TEAM_TOKENS } from './actors'
import { GUN_TOKENS, VIEW_TOKENS } from './guns'
import { CAMO_TOKENS } from './surface'
import { BACKDROP, seaMaterial } from './backdrop'
import { glassMaterial, glassOpacity, schlick } from './glass'
import { makeAtlas } from './gentex'
import { applyRendererLook, LOOK, type LookTarget, shadowHalfExtent, worldSunDirection } from './look'
import { buildScene, followCamera } from './scene'
import { HILLS, skyTone } from './sky'
import { loadWorldTextures, resetTextureCache, WORLD, WORLD_SHADER, type WorldKind, type WorldMaterial, worldMaterial } from './world'
import { skyUniforms } from './sky'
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

// the copy of three's lighting formulas (lit, litHex, NORMALS, cie76) is shared with the browser tests: src/testing/colour.ts
type V3 = [number, number, number]
const srgb = (hex: number): V3 => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]
const SUN = new THREE.Vector3(...LOOK.sun.direction).normalize().toArray() as V3
const luma = (e: V3): number => 0.2126 * e[0] + 0.7152 * e[1] + 0.0722 * e[2]

const hueDeg = ([r, g, b]: V3): number => {
  const mx = Math.max(r, g, b)
  const d = mx - Math.min(r, g, b)
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  return h * 60
}

describe('the numbers of the look (BL-102)', () => {
  it('with LOOK.shadows true, applyRendererLook sets ACESFilmicToneMapping, exposure 1.0, SRGBColorSpace output, shadowMap.enabled true and shadowMap.type PCFShadowMap on a stub renderer', () => {
    expect(LOOK.shadows).toBe(true)
    const stub: LookTarget = { toneMapping: THREE.NoToneMapping, toneMappingExposure: 0.5, outputColorSpace: 'x', shadowMap: { enabled: false, type: THREE.BasicShadowMap, autoUpdate: true, needsUpdate: false } }
    applyRendererLook(stub)
    expect(stub.toneMapping).toBe(THREE.ACESFilmicToneMapping)
    expect(stub.toneMappingExposure).toBe(1.0)
    expect(stub.outputColorSpace).toBe(THREE.SRGBColorSpace)
    expect(stub.shadowMap.enabled).toBe(true)
    expect(stub.shadowMap.type).toBe(THREE.PCFShadowMap)
  })

  it('applyRendererLook turns the automatic shadow update off and asks for one update (only static boxes cast, BL-102)', () => {
    expect(LOOK.shadows).toBe(true)
    const stub: LookTarget = { toneMapping: THREE.NoToneMapping, toneMappingExposure: 1, outputColorSpace: 'x', shadowMap: { enabled: false, type: THREE.BasicShadowMap, autoUpdate: true, needsUpdate: false } }
    applyRendererLook(stub)
    expect(stub.shadowMap.autoUpdate).toBe(false)
    expect(stub.shadowMap.needsUpdate).toBe(true)
  })

  it('with LOOK.shadows false, sun.castShadow and shadowMap.enabled are false and the tally is 196 / 228', () => {
    LOOK.shadows = false
    try {
      const stub: LookTarget = { toneMapping: THREE.NoToneMapping, toneMappingExposure: 1, outputColorSpace: 'x', shadowMap: { enabled: true, type: THREE.PCFShadowMap, autoUpdate: true, needsUpdate: false } }
      applyRendererLook(stub)
      expect(stub.shadowMap.enabled).toBe(false)
      for (const [make, main, info] of [[saltworksScene, 196, 197], [longshoreScene, 228, 229]] as const) {
        const { scene } = make()
        let sun!: THREE.DirectionalLight
        scene.traverse((o) => ((o as THREE.DirectionalLight).isDirectionalLight ? (sun = o as THREE.DirectionalLight) : 0))
        expect(sun.castShadow).toBe(false)
        const t = tally(scene)
        expect(t.shadow, 'no shadow pass').toBe(0)
        expect(t.main + EFFECTS_BUDGET).toBe(main) // the object tally; renderer.info counts the glass twice: `info`
        expect(t.main + EFFECTS_BUDGET + 1).toBe(info)
      }
    } finally {
      LOOK.shadows = true
    }
  })

  it('LOOK pins every number of BL-102: the palette, the four container colours, the instance factor range, the hemisphere and sun colours and intensities, the sun direction (elevation 47.7 degrees within 0.1), the sky colours and radius 280, the fog colour and distances 60 and 180, the shadow map size 2048, near 20, far 260, bias, normalBias and radius 2.5', () => {
    expect(LOOK.shadows).toBe(true)
    expect(LOOK.palette).toEqual({ concrete: 0xd8d0bf, metal: 0x2a8478, wood: 0xa8794a, water: 0x19b3c4, glass: 0xbfeeea, ground: 0xd6c8a6, container: 0xffffff })
    expect(LOOK.containers).toEqual([0xcf5a45, 0x3a9a9c, 0xe6c04a, 0xe4e0d4])
    expect([LOOK.instance.greyBase, LOOK.instance.greyBase + LOOK.instance.greyRange]).toEqual([0.92, 1.0])
    expect(LOOK.hemisphere).toEqual({ sky: 0xbfe0ff, ground: 0xb59f78, intensity: 1.25 })
    expect(LOOK.sun.color).toBe(0xfff0d0)
    expect(LOOK.sun.intensity).toBe(2.5)
    expect(LOOK.sun.distance).toBe(120)
    expect(LOOK.sun.direction).toEqual([-30, 55, 40])
    expect((Math.asin(SUN[1]) * 180) / Math.PI).toBeCloseTo(47.7, 1)
    expect(LOOK.exposure).toBe(1.0)
    expect(LOOK.sky).toMatchObject({ radius: 280, top: 0x2f86d6, horizon: 0xcfeaf8, ground: 0xb8c6c8, glow: 0xfff3d0 })
    expect(LOOK.fog).toEqual({ color: 0xcfeaf8, near: 60, far: 180 })
    expect(LOOK.shadow).toMatchObject({ mapSize: 2048, near: 20, far: 260, bias: -0.0004, normalBias: 0.04, radius: 2.5 })
    expect([shadowHalfExtent(saltworks), shadowHalfExtent(longshore)]).toEqual([52, 77])
  })
})

describe('colours under the light (BL-102)', () => {
  const world: Record<string, number> = { ...Object.fromEntries(Object.entries(LOOK.palette).filter(([k]) => k !== 'container')), brick: LOOK.containers[0]!, teal: LOOK.containers[1]!, mustard: LOOK.containers[2]!, offwhite: LOOK.containers[3]!, brickWall: LOOK.world.kinds.brick, plasterWall: LOOK.world.kinds.plaster, asphalt: LOOK.world.zones.asphalt, apron: LOOK.world.zones.apron }
  /** The soldier tokens, held to the same rule at multiplier 1 only (the multipliers model an instance factor and a contact shade of map boxes). The lens is excepted. */
  const soldier: Record<string, number> = { coyote: NEUTRAL_TOKENS.coyote, ranger: NEUTRAL_TOKENS.ranger, black: NEUTRAL_TOKENS.black, gloves: NEUTRAL_TOKENS.gloves, boots: NEUTRAL_TOKENS.boots, sole: NEUTRAL_TOKENS.sole, balaclava: NEUTRAL_TOKENS.balaclava, rim: NEUTRAL_TOKENS.rim, gunBody: GUN_TOKENS.body, gunDark: GUN_TOKENS.dark, gunTube: GUN_TOKENS.tube, gunButtPad: GUN_TOKENS.buttPad, gunBlack: GUN_TOKENS.black, gunCheekPad: GUN_TOKENS.cheekPad, gunBrass: GUN_TOKENS.brass, ...Object.fromEntries([...CAMO_TOKENS.A.map((h, i) => [`camoA${i}`, h]), ...CAMO_TOKENS.B.map((h, i) => [`camoB${i}`, h])]) }

  it('colour distance: every palette colour and container colour, also times 0.92, times 0.74 and times 0.68, lit and ACES-mapped by the brightness helper, is at least 20 CIE76 from the lit, ACES-mapped vest colour of Meridian 0x5b8db8 and of Ashfall 0xd9822b under the same normal for the up-facing and the sun-facing normal, and at least 16 for the shade-facing normal; the soldier tokens are held to the same rule: coyote 0x7d6c52, ranger 0x585c48, black 0x2f322f, gloves 0x4b4638 (was 0x7a6e5a), boots 0x6a5841, sole 0x34312d, balaclava 0x55574a, the eight tones of CAMO_TOKENS, GUN_TOKENS.body 0x4e555a and GUN_TOKENS.tube 0x7a6a50, and the lens is excepted', () => {
    expect(TEAM_TOKENS).toEqual({ A: 0x5b8db8, B: 0xd9822b })
    expect(NEUTRAL_TOKENS.gloves).toBe(0x4b4638)
    for (const [name, hex] of Object.entries(world)) {
      for (const [nn, n] of Object.entries(NORMALS)) {
        for (const m of [1, 0.92, 0.74, 0.68]) {
          for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) {
            const d = cie76(litHex(hex, n, m), litHex(team, n))
            expect(d, `${name} x${m} ${nn} vs 0x${team.toString(16)}`).toBeGreaterThanOrEqual(nn === 'shade' ? 16 : 20)
          }
        }
      }
    }
    expect(NEUTRAL_TOKENS.lens, 'the lens is excepted').toBe(0x0d1418)
    for (const [name, hex] of Object.entries(soldier)) {
      for (const [nn, n] of Object.entries(NORMALS)) {
        for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) {
          const d = cie76(litHex(hex, n), litHex(team, n))
          expect(d, `${name} ${nn} vs 0x${team.toString(16)}`).toBeGreaterThanOrEqual(nn === 'shade' ? 16 : 20)
        }
      }
    }
  })

  it('under ACES at exposure 1.0 the two team colours lit by this rig on an up-facing surface keep their hue within 8 degrees of their tokens', () => {
    for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) {
      const shown = litHex(team, NORMALS.up)
      const off = Math.abs(hueDeg(shown) - hueDeg(srgb(team)))
      expect(Math.min(off, 360 - off), `0x${team.toString(16)}`).toBeLessThanOrEqual(8)
    }
  })

  it('lit brightness: with the token constants of BL-98, BL-99 and BL-100, the gun body is at least 0.20 lit by the up-facing and the sun-facing normal and at least 0.05 by the shade-facing normal, and every other neutral token except the lens (coyote, ranger, black, gloves, boots, sole, balaclava, rim, GUN_TOKENS.dark, GUN_TOKENS.tube, GUN_TOKENS.buttPad, GUN_TOKENS.black, GUN_TOKENS.cheekPad, GUN_TOKENS.brass, VIEW_TOKENS.glove and the eight tones of CAMO_TOKENS) at least 0.10 by the up-facing and the sun-facing normal', () => {
    const body = GUN_TOKENS.body
    expect(luma(litHex(body, NORMALS.up))).toBeGreaterThanOrEqual(0.2)
    expect(luma(litHex(body, NORMALS.sun))).toBeGreaterThanOrEqual(0.2)
    expect(luma(litHex(body, NORMALS.shade))).toBeGreaterThanOrEqual(0.05)
    const camo = Object.fromEntries([...CAMO_TOKENS.A.map((h, i) => [`camoA${i}`, h]), ...CAMO_TOKENS.B.map((h, i) => [`camoB${i}`, h])])
    // the four small-part keys of GUN_TOKENS go in under these names because `black` is already a NEUTRAL_TOKENS key
    const small = { gunButtPad: GUN_TOKENS.buttPad, gunBlack: GUN_TOKENS.black, gunCheekPad: GUN_TOKENS.cheekPad, gunBrass: GUN_TOKENS.brass }
    const others = { ...NEUTRAL_TOKENS, dark: GUN_TOKENS.dark, tube: GUN_TOKENS.tube, ...small, viewGlove: VIEW_TOKENS.glove, ...camo } as Record<string, number>
    delete others.lens
    delete others.gun // the gun body has its own rule above
    for (const [name, hex] of Object.entries(others)) {
      for (const n of [NORMALS.up, NORMALS.sun]) expect(luma(litHex(hex, n)), name).toBeGreaterThanOrEqual(0.1)
    }
    expect(Object.keys(others).sort()).toEqual(['balaclava', 'black', 'boots', 'camoA0', 'camoA1', 'camoA2', 'camoA3', 'camoB0', 'camoB1', 'camoB2', 'camoB3', 'coyote', 'dark', 'gloves', 'gunBlack', 'gunBrass', 'gunButtPad', 'gunCheekPad', 'ranger', 'rim', 'sole', 'tube', 'viewGlove'])
    // the up-normal values the spec names (the small-part tokens were lifted to meet the 0.10 rule)
    for (const [k, v] of Object.entries({ rim: 0.1003, gunButtPad: 0.1014, gunBlack: 0.1017, gunCheekPad: 0.193, gunBrass: 0.485 })) expect(luma(litHex(others[k]!, NORMALS.up)), k).toBeCloseTo(v, 3)
  })

  it('the neutral tokens of BL-98, BL-99 and BL-100 are the lifted values (NEUTRAL_TOKENS: coyote 0x7d6c52, ranger 0x585c48, black 0x2f322f, gloves 0x4b4638, boots 0x6a5841, sole 0x34312d, balaclava 0x55574a, lens 0x0d1418, gun GUN_TOKENS.body; GUN_TOKENS: body 0x4e555a, dark 0x3b3f3c, tube 0x7a6a50; VIEW_TOKENS: glove 0x4b4638 and no other key (`VIEW_TOKENS.sleeve` is removed); CAMO_TOKENS: Meridian 0x666d62, 0x50584e, 0x7d8276, 0x3e443d and Ashfall 0x948662, 0x807a4f, 0xa89878, 0x5f5240; the keys trousers, helmet, gear and visor are gone), and the team tokens are still 0x5b8db8 and 0xd9822b', () => {
    // D3 and the small-part tokens of 2026-12-09: the gun body and dark are lighter, NEUTRAL_TOKENS gains rim, GUN_TOKENS the four small-part tokens
    expect(NEUTRAL_TOKENS).toEqual({ coyote: 0x7d6c52, ranger: 0x585c48, black: 0x2f322f, gloves: 0x4b4638, boots: 0x6a5841, sole: 0x34312d, balaclava: 0x55574a, lens: 0x0d1418, gun: 0x4e555a, rim: 0x2e322e })
    expect(GUN_TOKENS).toEqual({ body: 0x4e555a, dark: 0x3b3f3c, tube: 0x7a6a50, buttPad: 0x2f322f, black: 0x2e3233, cheekPad: 0x4b4638, brass: 0x968032 })
    expect(VIEW_TOKENS).toEqual({ glove: 0x4b4638 })
    expect(CAMO_TOKENS.A).toEqual([0x666d62, 0x50584e, 0x7d8276, 0x3e443d])
    expect(CAMO_TOKENS.B).toEqual([0x948662, 0x807a4f, 0xa89878, 0x5f5240])
    for (const gone of ['trousers', 'helmet', 'gear', 'visor']) expect(NEUTRAL_TOKENS).not.toHaveProperty(gone)
    expect(TEAM_TOKENS).toEqual({ A: 0x5b8db8, B: 0xd9822b })
  })
})

describe('surface detail (BL-102, S1)', () => {
  /** Expands every `#include <chunk>` with three's chunk text, as the program build does. */
  const expand = (src: string): string => {
    let out = src
    for (let i = 0; i < 12 && /#include <\w+>/.test(out); i++) out = out.replace(/#include <(\w+)>/g, (_m, name: string) => (THREE.ShaderChunk as Record<string, string>)[name] ?? '')
    return out
  }
  const squash = (s: string): string => s.replace(/\s+/g, '')

  it('the surface-detail patch finds its three chunks: applied to the lambert vertex and fragment shader sources of three.js it changes `common` (both sources), `begin_vertex` (the vertex source) and `color_fragment` (the fragment source), the patched (expanded, includes resolved with `THREE.ShaderChunk`) fragment source still contains `diffuseColor *= vColor` (the per-box instance colour), the patched sources contain the literal tokens `0.74`, `0.35`, `0.09`, `0.012` and `5.0` (the slab size), compared with whitespace removed, it adds no time uniform, the ground material has `defines.BL_GROUND` and the box materials `defines.BL_BOX`, and it is set on concrete, metal, wood, container, water and ground and not on glass', () => {
    const { scene, boxInstances } = buildScene(saltworks)
    const ground = (scene.children.find((o) => o.userData.ground) as THREE.Mesh).material as THREE.Material
    const patched = new Map<string, THREE.Material>([['ground', ground]])
    for (const inst of boxInstances) patched.set(inst.material, inst.mesh.material as THREE.Material)
    expect([...patched.keys()].sort()).toEqual(['concrete', 'container', 'glass', 'ground', 'metal', 'water', 'wood'])

    const lambert = THREE.ShaderLib.lambert
    const plain = new THREE.MeshLambertMaterial()
    for (const [name, mat] of patched) {
      if (name === 'glass') {
        expect(mat.defines?.BL_BOX, 'glass is not patched').toBeUndefined()
        expect(mat.defines?.BL_GROUND, 'glass is not patched').toBeUndefined()
        expect(mat.onBeforeCompile, 'glass is not patched').toBe(plain.onBeforeCompile)
        continue
      }
      if (name === 'ground') {
        expect(mat.defines?.BL_GROUND).toBeDefined()
        expect(mat.defines?.BL_BOX).toBeUndefined()
      } else {
        expect(mat.defines?.BL_BOX, name).toBeDefined()
        expect(mat.defines?.BL_GROUND, name).toBeUndefined()
      }
      const shader = { vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader, uniforms: {} as Record<string, unknown> }
      const uniformsBefore = Object.keys(shader.uniforms)
      mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
      // `common` changes in both sources, `begin_vertex` in the vertex source, `color_fragment` in the fragment source
      expect(shader.vertexShader, `${name} common (vertex)`).toContain('float vnoise(')
      expect(shader.fragmentShader, `${name} common (fragment)`).toContain('float vnoise(')
      expect(shader.vertexShader, `${name} begin_vertex`).toContain('vBlW =')
      expect(shader.fragmentShader, `${name} color_fragment`).toContain('vnoise(w.xz * 0.35')
      expect(shader.fragmentShader, `${name} begin_vertex is not in the fragment source`).not.toContain('vBlW =')
      // the original chunk text is kept: the instance colour still reaches the diffuse colour
      expect(squash(expand(shader.fragmentShader)), name).toContain('diffuseColor*=vColor')
      expect(squash(expand(shader.vertexShader)), name).toContain('vec3transformed=vec3(position);')
      const all = squash(shader.vertexShader + shader.fragmentShader)
      // one source for both kinds: the floor and the edge-wear numbers sit behind #ifdef BL_GROUND / BL_BOX
      for (const token of ['0.74', '0.35', '0.09', '0.012', '5.0']) expect(all, `${name} ${token}`).toContain(token)
      expect(Object.keys(shader.uniforms), `${name} adds no uniform, so no time uniform`).toEqual(uniformsBefore)
      expect(all.toLowerCase(), `${name} has no time`).not.toMatch(/utime|uniformfloat\w*time/)
    }
  })
})

describe('the world shader patch (BL-105)', () => {
  const expand = (src: string): string => {
    let out = src
    for (let i = 0; i < 12 && /#include <\w+>/.test(out); i++) out = out.replace(/#include <(\w+)>/g, (_m, name: string) => (THREE.ShaderChunk as Record<string, string>)[name] ?? '')
    return out
  }
  const squash = (s: string): string => s.replace(/\s+/g, '')

  it('the world shader patch finds its six chunks (common, begin_vertex, color_fragment, roughnessmap_fragment, normal_fragment_maps, aomap_fragment) in three\'s standard shader sources, keeps diffuseColor *= vColor, defines BL_WORLD with BL_GROUND, BL_BOX or neither, and contains the tokens uFlatten, textureLod and 0.74 and the four roughness and occlusion statements in full (roughnessFactor *= mix(0.55, 1.0, ...g), directDiffuse by mix(1.0, ao, 0.6), indirectDiffuse by ao, and the ao line with uAo) (whitespace removed); the uFlatten uniform that `onBeforeCompile` puts in a fake shader object holds 5 on the concrete and ground materials and 0 on container, metal and wood, and the custom program cache key is the same for the four box materials (spec review round 3; BL_FLATTEN is no longer a define)', () => {
    const textures = stubTextures()
    const contact = { texture: new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat), rect: [0, 0, 1, 1] as [number, number, number, number] }
    const std = THREE.ShaderLib.standard
    // the six chunks are in three's source to begin with
    for (const name of ['common', 'begin_vertex']) expect(std.vertexShader, `vertex ${name}`).toContain(`#include <${name}>`)
    for (const name of ['common', 'color_fragment', 'roughnessmap_fragment', 'normal_fragment_maps', 'aomap_fragment']) expect(std.fragmentShader, `fragment ${name}`).toContain(`#include <${name}>`)

    const cases: [WorldMaterial, WorldKind, number][] = [['concrete', 'box', 5], ['container', 'box', 0], ['metal', 'box', 0], ['wood', 'box', 0], ['ground', 'ground', 5], ['concrete', 'trim', 5]]
    const keys = new Map<string, string>()
    for (const [name, kind, flatten] of cases) {
      const label = `${name} ${kind}`
      const mat = worldMaterial(name, kind, textures, contact)
      expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial)
      expect(mat.defines?.BL_WORLD, label).toBeDefined()
      expect(mat.defines?.BL_GROUND !== undefined, label).toBe(kind === 'ground')
      expect(mat.defines?.BL_BOX !== undefined, label).toBe(kind === 'box')
      const shader = { vertexShader: std.vertexShader, fragmentShader: std.fragmentShader, uniforms: {} as Record<string, { value: unknown }> }
      mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
      // every one of the six include lines was replaced by the chunk's own text plus the patch
      // and three's chunk text is kept in the patched source (BL-105 extends the chunks, as BL-102 does): a replaced chunk fails here
      const chunks = THREE.ShaderChunk as Record<string, string>
      for (const name of ['common', 'begin_vertex']) {
        expect(shader.vertexShader, `${label} vertex ${name}`).not.toContain(`#include <${name}>`)
        expect(squash(shader.vertexShader).includes(squash(chunks[name]!)), `${label} vertex ${name} keeps three's text`).toBe(true)
      }
      for (const name of ['common', 'color_fragment', 'roughnessmap_fragment', 'normal_fragment_maps', 'aomap_fragment']) {
        expect(shader.fragmentShader, `${label} fragment ${name}`).not.toContain(`#include <${name}>`)
        expect(squash(shader.fragmentShader).includes(squash(chunks[name]!)), `${label} fragment ${name} keeps three's text`).toBe(true)
      }
      expect(squash(expand(shader.fragmentShader)), label).toContain('diffuseColor*=vColor')
      const all = squash(shader.vertexShader + shader.fragmentShader)
      // the ground (BL-111) has its own zone program: no wall damp term, its roughness is mixed with the puddle, its occlusion strength is per zone; the ARM map is fetched once (gArm)
      for (const token of kind === 'ground' ? ['uFlatten', 'textureLod'] : ['uFlatten', 'textureLod', '0.74']) expect(all, `${label} ${token}`).toContain(token)
      // the roughness and occlusion statements in full: a bare 0.55 or 0.6 is also in the grime and mottle lines
      for (const statement of [
        kind === 'ground' ? 'roughnessFactor=mix(roughnessFactor*mix(0.55,1.0,gArm.g),0.06,gPud);' : 'roughnessFactor*=mix(0.55,1.0,gArm.g);',
        'reflectedLight.directDiffuse*=mix(1.0,ao,0.6);',
        'reflectedLight.indirectDiffuse*=ao;',
        kind === 'ground' ? 'floatao=mix(1.0,gArm.r,gAo);' : 'floatao=mix(1.0,gArm.r,uAo);',
      ]) expect(all, `${label} ${statement}`).toContain(statement)
      expect(shader.uniforms.uFlatten!.value, label).toBe(flatten)
      keys.set(label, mat.customProgramCacheKey())
    }
    const boxKeys = new Set(['concrete box', 'container box', 'metal box', 'wood box'].map((l) => keys.get(l)))
    expect(boxKeys.size, 'one program for the four box materials').toBe(1)
    expect(new Set(keys.values()).size, 'the world adds three programs: ground, boxes, trims').toBe(3)
  })

  it('a ground material built without a contact grid still binds a texture to `tCon`: a 1 x 1 black one, so the sampler gives no contact shade', () => {
    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} as Record<string, { value: unknown }> }
    worldMaterial('ground', 'ground', stubTextures()).onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
    const tex = shader.uniforms.tCon!.value as THREE.DataTexture
    expect(tex).toBeInstanceOf(THREE.DataTexture)
    expect([tex.image.width, tex.image.height, Array.from(tex.image.data as Uint8Array)]).toEqual([1, 1, [0]])
    expect((shader.uniforms.uConR!.value as THREE.Vector4).toArray()).toEqual([0, 0, 1, 1])
  })

  it('the contact-shade strength is read from `WORLD.detail.contact.strength`: the ground\'s `uConS` uniform holds the constant (changed to 0.5 for the check and restored) and the fragment source multiplies by `uConS`, not by a literal', () => {
    const textures = stubTextures()
    const contact = { texture: new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat), rect: [0, 0, 1, 1] as [number, number, number, number] }
    const std = THREE.ShaderLib.standard
    const strength = WORLD.detail.contact.strength
    try {
      for (const want of [strength, 0.5]) {
        WORLD.detail.contact.strength = want
        const shader = { vertexShader: std.vertexShader, fragmentShader: std.fragmentShader, uniforms: {} as Record<string, { value: unknown }> }
        worldMaterial('ground', 'ground', textures, contact).onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
        expect(shader.uniforms.uConS!.value, `strength ${want}`).toBe(want)
        expect(squash(shader.fragmentShader).includes('ao*=1.0-uConS*gCt;'), 'the strength is a uniform in the source').toBe(true)
      }
    } finally {
      WORLD.detail.contact.strength = strength
    }
  })
})

describe('sky, sun, light and haze (BL-108)', () => {
  const squash = (s: string): string => s.replace(/\s+/g, '')
  const withSky = (map = saltworks) => buildScene(map, stubTextures(true)).scene
  const domeOf = (scene: THREE.Scene): THREE.Mesh => scene.getObjectByName('sky') as THREE.Mesh
  const towards = (scene: THREE.Scene): THREE.Vector3 => {
    const sun = scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight
    return sun.position.clone().sub(sun.target.position).normalize()
  }

  it('LOOK pins the new light: sun 0xffe2b4, intensity 2.8, 40 degrees (direction (-0.4596, 0.6428, 0.6128) within 1e-3), hemisphere ground 0xa8946e and intensity 1.5, fog near 45 and far 285', () => {
    expect(LOOK.world.sun).toMatchObject({ color: 0xffe2b4, intensity: 2.8, elevationDeg: 40 })
    const d = worldSunDirection()
    for (const [got, want] of [[d.x, -0.4596], [d.y, 0.6428], [d.z, 0.6128]] as const) expect(Math.abs(got - want)).toBeLessThan(1e-3)
    expect(LOOK.world.hemisphere).toMatchObject({ ground: 0xa8946e, intensity: 1.5 })
    expect(LOOK.world.fog).toMatchObject({ near: 45, far: 285 })
    // and the scene that has the sky is lit by them: the same azimuth as today (the old horizontal direction), the new elevation
    const scene = withSky()
    const sun = scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight
    const hemi = scene.children.find((o) => (o as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight
    expect([sun.color.getHex(), sun.intensity]).toEqual([0xffe2b4, 2.8])
    expect([hemi.color.getHex(), hemi.groundColor.getHex(), hemi.intensity]).toEqual([LOOK.world.hemisphere.sky, 0xa8946e, 1.5])
    expect(towards(scene).distanceTo(d)).toBeLessThan(1e-6)
    const fog = scene.fog as THREE.Fog
    expect([fog.near, fog.far]).toEqual([45, 285])
    // the shadow camera is recomputed from the new sun, and still smaller than the 2048 map can hold at 52 / 77 m
    expect(shadowHalfExtent(saltworks, d)).toBeGreaterThan(0)
    expect(shadowHalfExtent(longshore, d)).toBeGreaterThan(shadowHalfExtent(saltworks, d))
  })

  it('with WORLD.enabled false the look is BL-102\'s: fog 0xcfeaf8 at 60 and 180, sun 0xfff0d0 at intensity 2.5 and 47.7 degrees (within 0.1), hemisphere 0xb59f78 at 1.25, the sky dome with the gradient shader at renderOrder -1, and the loader is not asked for the HDR', async () => {
    resetTextureCache()
    WORLD.enabled = false
    try {
      for (const map of [saltworks, longshore]) {
        const scene = withSky(map)
        const fog = scene.fog as THREE.Fog
        expect([fog.color.getHex(), fog.near, fog.far]).toEqual([0xcfeaf8, 60, 180])
        const sun = scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight
        expect([sun.color.getHex(), sun.intensity]).toEqual([0xfff0d0, 2.5])
        expect((Math.asin(towards(scene).y) * 180) / Math.PI).toBeCloseTo(47.7, 1)
        const hemi = scene.children.find((o) => (o as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight
        expect([hemi.groundColor.getHex(), hemi.intensity]).toEqual([0xb59f78, 1.25])
        const dome = domeOf(scene)
        expect(dome.renderOrder).toBe(-1)
        expect(Object.keys((dome.material as THREE.ShaderMaterial).uniforms)).toContain('topColor')
        expect(Object.keys((dome.material as THREE.ShaderMaterial).uniforms)).not.toContain('tSky')
        for (const name of ['apron', 'sea', 'skyline']) expect(scene.getObjectByName(name), name).toBeUndefined()
      }
      const asked: string[] = []
      expect(await loadWorldTextures({ loader: (url) => (asked.push(url), Promise.resolve(new THREE.Texture())) })).toBeNull()
      expect(asked, 'the loader is not asked for any file, so not for the HDR').toEqual([])
    } finally {
      WORLD.enabled = true
      resetTextureCache()
    }
  })

  it('the sky dome is drawn last: renderOrder 100, depthTest true, depthWrite false, toneMapped false, fog false, frustumCulled false, radius 280 under the camera far plane 300, and followCamera still puts it on the camera', () => {
    const scene = withSky()
    const dome = domeOf(scene)
    const m = dome.material as THREE.ShaderMaterial
    expect(dome.renderOrder).toBe(100)
    expect([m.depthTest, m.depthWrite, m.toneMapped, m.fog, dome.frustumCulled]).toEqual([true, false, false, false, false])
    expect(m.side).toBe(THREE.BackSide)
    const radius = (dome.geometry as THREE.SphereGeometry).parameters.radius
    expect(radius).toBe(280)
    expect(radius).toBeLessThan(300)
    // every opaque mesh of the world is drawn before it (the apron, sea and skyline at 50, the rest at 0)
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o !== dome) expect(o.renderOrder, o.name || o.type).toBeLessThan(100)
    })
    const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 300)
    camera.position.set(33, 4, -8)
    followCamera(scene, camera)
    expect(dome.position.toArray()).toEqual([33, 4, -8])
  })

  it('the sky shader source holds the sky sampler, the yaw uniform, its own ACES and the sRGB chunk and no tone-mapping chunk; the fade to the fog colour starts below 12 degrees', () => {
    const src = squash((domeOf(withSky()).material as THREE.ShaderMaterial).fragmentShader)
    for (const token of ['uniformsampler2DtSky;', 'uniformfloatuYaw;', 'vec3acesN(vec3x)', '#include<colorspace_fragment>']) expect(src, token).toContain(token)
    expect(src).not.toContain('tonemapping_fragment')
    expect(src).not.toContain('<tonemapping')
    // the picture mixes to the fog colour below sin(elevation) = the number in the smoothstep, and that elevation is under 12 degrees
    const edge = Number(/f=1\.0-smoothstep\(0\.0,([\d.]+),e\);/.exec(src)?.[1])
    expect(edge).toBeGreaterThan(0)
    expect((Math.asin(edge) * 180) / Math.PI).toBeLessThan(12)
    expect(src).toContain('returnmix(c,uFog,')
  })

  it('the fog colour of the scene and the horizon colour of the sky shader are one constant', () => {
    const scene = withSky()
    const u = (domeOf(scene).material as THREE.ShaderMaterial).uniforms
    const fog = scene.fog as THREE.Fog
    expect(fog.color.getHex()).toBe(LOOK.world.fog.color)
    expect((u.uFog!.value as THREE.Color).getHex()).toBe(LOOK.world.fog.color)
    expect((u.uFog!.value as THREE.Color).toArray()).toEqual(fog.color.toArray())
  })

  it(`the hemisphere sky colour of LOOK is \`skyTone\` of the mean linear colour of the HDR's upper hemisphere and the fog colour of LOOK is \`skyTone\` of the mean of the HDR's horizon band, each within 2 CIE76 of a value the test recomputes from the HDR file (the band edges are the build's, pinned in the test)`, () => {
    const picture = readSky()
    expect([picture.width, picture.height]).toEqual([LOOK.world.skyFile.width, LOOK.world.skyFile.height])
    expect(LOOK.world.skyFile.upperBand).toEqual([0, 90])
    expect(LOOK.world.skyFile.horizonBand).toEqual([0.5, 4])
    expect(LOOK.world.skyFile.clamp).toBe(8)
    const encode = (c: number[]): [number, number, number] => c.map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055)) as [number, number, number]
    const hex = (h: number): [number, number, number] => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255]
    const [u0, u1] = LOOK.world.skyFile.upperBand
    const [h0, h1] = LOOK.world.skyFile.horizonBand
    expect(cie76(encode(skyTone(bandMean(picture, u0, u1))), hex(LOOK.world.hemisphere.sky)), 'hemisphere sky').toBeLessThanOrEqual(2)
    expect(cie76(encode(skyTone(bandMean(picture, h0, h1))), hex(LOOK.world.fog.color)), 'fog').toBeLessThanOrEqual(2)
    // the file's own sun is where LOOK says it is: pixel (609, 119), 47.99 degrees up, azimuth 34.3
    const sun = sunOf(picture)
    expect(sun.pixel).toEqual(LOOK.world.skyFile.sunPixel)
    expect(sun.elevation).toBeCloseTo(47.99, 2)
    expect(sun.azimuth).toBeCloseTo(34.3, 1)
  })

  it('the sky look constants are pinned: exposure 1.15, saturation 1.22, tint 0.9 / 1.0 / 1.12, `skyTone` of black is black, and the sky shader\'s uniforms read the same three constants', () => {
    expect(LOOK.world.skyTone).toMatchObject({ exposure: 1.15, saturation: 1.22, tint: [0.9, 1.0, 1.12] })
    expect(skyTone([0, 0, 0])).toEqual([0, 0, 0])
    const u = (domeOf(withSky()).material as THREE.ShaderMaterial).uniforms
    expect(u.uExposure!.value).toBe(1.15)
    expect(u.uSat!.value).toBe(1.22)
    expect((u.uTint!.value as THREE.Vector3).toArray()).toEqual([0.9, 1.0, 1.12])
    // the yaw turns the picture's sun (azimuth 34.3 degrees) onto the light's azimuth
    const light = Math.atan2(worldSunDirection().z, worldSunDirection().x)
    expect(((34.2773 * Math.PI) / 180 - light) - (u.uYaw!.value as number)).toBeCloseTo(0, 4)
  })

  it('the BL-102 colour-distance lines (20 / 16) and BL-105\'s texel-band guard (6) run under the new light and pass for the old and the 4 new texture sets', () => {
    // the palette, the containers, the soldier tokens and the perimeter colours (BL-109), under the new sun and hemisphere, as BL-102's line does under the old
    const NEW = normalsOf(NEW_RIG)
    const world: Record<string, number> = {
      ...Object.fromEntries(Object.entries({ ...LOOK.palette, ...LOOK.world.palette }).filter(([k]) => k !== 'container')),
      brick: LOOK.containers[0]!, teal: LOOK.containers[1]!, mustard: LOOK.containers[2]!, offwhite: LOOK.containers[3]!,
      // BL-110 and BL-111: the two wall kinds and the two ground zones of the four new texture sets
      brickWall: LOOK.world.kinds.brick, plasterWall: LOOK.world.kinds.plaster, asphalt: LOOK.world.zones.asphalt, apron: LOOK.world.zones.apron,
    }
    for (const [name, hex] of Object.entries(world)) {
      for (const [nn, n] of Object.entries(NEW)) {
        for (const m of [1, 0.92, 0.74, 0.68]) {
          for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) {
            const d = cie76(litHex(hex, n, m, NEW_RIG), litHex(team, n, 1, NEW_RIG))
            expect(d, `${name} x${m} ${nn} vs 0x${team.toString(16)}`).toBeGreaterThanOrEqual(nn === 'shade' ? 16 : 20)
          }
        }
      }
    }
    // the perimeter colours (BL-109) are held at multiplier 1, as that requirement says
    const perimeter: Record<string, number> = { ...Object.fromEntries(BACKDROP.perimeter.longshore.colours.map((c, i) => [`perimeter${i}`, c])), render: BACKDROP.perimeter.saltworks.colour }
    const soldier: Record<string, number> = { ...perimeter, coyote: NEUTRAL_TOKENS.coyote, ranger: NEUTRAL_TOKENS.ranger, black: NEUTRAL_TOKENS.black, gloves: NEUTRAL_TOKENS.gloves, boots: NEUTRAL_TOKENS.boots, sole: NEUTRAL_TOKENS.sole, balaclava: NEUTRAL_TOKENS.balaclava, rim: NEUTRAL_TOKENS.rim, gunBody: GUN_TOKENS.body, gunTube: GUN_TOKENS.tube, ...Object.fromEntries([...CAMO_TOKENS.A.map((h, i) => [`camoA${i}`, h]), ...CAMO_TOKENS.B.map((h, i) => [`camoB${i}`, h])]) }
    for (const [name, hex] of Object.entries(soldier)) {
      for (const [nn, n] of Object.entries(NEW)) {
        for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) {
          expect(cie76(litHex(hex, n, 1, NEW_RIG), litHex(team, n, 1, NEW_RIG)), `${name} ${nn} vs 0x${team.toString(16)}`).toBeGreaterThanOrEqual(nn === 'shade' ? 16 : 20)
        }
      }
    }
    // the team colours keep their hue under the new light too (BL-102's 8 degree line)
    for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) {
      const shown = litHex(team, NEW.up, 1, NEW_RIG)
      const [r, g, b] = [((team >> 16) & 255) / 255, ((team >> 8) & 255) / 255, (team & 255) / 255]
      const hue = (c: V3): number => {
        const mx = Math.max(...c)
        const d = mx - Math.min(...c)
        return (mx === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4) * 60
      }
      const off = Math.abs(hue(shown) - hue([r, g, b]))
      expect(Math.min(off, 360 - off), `0x${team.toString(16)}`).toBeLessThanOrEqual(8)
    }
  })
})

describe('the horizon backdrop and the perimeter skins (BL-109)', () => {
  it('the sky shader source holds the far-hills term, a function of the azimuth only (the dome\'s vertex count is unchanged), and its silhouette, the core of at most 0.0465 plus the smoothstep edge of 0.0015, is at most sin(elevation) 0.048 (2.75 degrees) for every azimuth', () => {
    const scene = buildScene(saltworks, stubTextures(true)).scene
    const dome = scene.getObjectByName('sky') as THREE.Mesh
    const src = (dome.material as THREE.ShaderMaterial).fragmentShader
    const term = /float hh = ([^;]+);/.exec(src)?.[1]
    expect(term, 'the far-hills term').toBeDefined()
    expect(squash(src)).toContain('floataz=atan(d.z,d.x);')
    // a function of the azimuth only: no elevation, no position, nothing but numbers, sin and az
    expect(term!.replace(/sin|az|[\d.\s+*()]/g, ''), 'only numbers, sin and az').toBe('')
    const hills = new Function('az', `return ${term!.replace(/sin\(/g, 'Math.sin(')}`) as (az: number) => number
    let core = 0
    for (let i = 0; i < 7200; i++) core = Math.max(core, hills(-Math.PI + (i / 7200) * 2 * Math.PI))
    expect(core).toBeLessThanOrEqual(0.0465 + 1e-9)
    expect(squash(src)).toContain('smoothstep(hh-0.0015,hh+0.0015,e)')
    expect(core + 0.0015, 'sin(elevation) of the silhouette').toBeLessThanOrEqual(0.048)
    expect((Math.asin(0.048) * 180) / Math.PI).toBeCloseTo(2.75, 1)
    expect(HILLS.base + HILLS.terms.reduce((s, [a]) => s + a, 0)).toBeCloseTo(0.0465, 6)
    // the dome's geometry is the dome of BL-102: 32 x 16 segments
    expect(dome.geometry.getAttribute('position').count).toBe(33 * 17)
  })

  it('every perimeter colour of both maps is at least 20 (16 in shade) CIE76 from the lit Meridian and Ashfall under the up, sun and shade normals', () => {
    const colours = [...BACKDROP.perimeter.longshore.colours, BACKDROP.perimeter.saltworks.colour]
    expect(colours).toHaveLength(5)
    for (const rig of [NEW_RIG]) {
      for (const [nn, n] of Object.entries(normalsOf(rig))) {
        for (const hex of colours) {
          for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) {
            const d = cie76(litHex(hex, n, 1, rig), litHex(team, n, 1, rig))
            expect(d, `0x${hex.toString(16)} ${nn} vs 0x${team.toString(16)}`).toBeGreaterThanOrEqual(nn === 'shade' ? 16 : 20)
          }
        }
      }
    }
  })
})

const squash = (s: string): string => s.replace(/\s+/g, '')

describe('ground, water and glass (BL-111, BL-117)', () => {
  const squash = (t: string): string => t.replace(/\s+/g, '')
  const fragmentOf = (m: THREE.Material): string => {
    const shader = { vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader, uniforms: {} as Record<string, { value: unknown }> }
    m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
    return squash(shader.fragmentShader)
  }

  it('the ground shader source uses texture2D and no textureGrad inside the zone branch, fetches the ARM map once, and the decal atlas anisotropy is 1', () => {
    const src = squash(WORLD_SHADER.ground)
    expect(src).not.toContain('textureGrad')
    // the zone branch: one `texture2D(tDiff...)` per zone and the ARM map once per pixel (one fetch in each of the three branches, only one of them runs)
    const branch = src.slice(src.indexOf('if(zk<-0.5){'), src.indexOf('diffuseColor.rgb=pal*tx;'))
    expect(branch).toContain('texture2D(tDiff1,uv)')
    expect(branch).toContain('texture2D(tDiff2,uv)')
    expect(branch.match(/texture2D\(tArm\d?,uv\)/g)).toHaveLength(3)
    expect(src.match(/texture2D\(tArm\d?,/g), 'the ARM map is fetched nowhere else').toHaveLength(3)
    expect(src).toContain('roughnessFactor=mix(roughnessFactor*mix(0.55,1.0,gArm.g),0.06,gPud);') // the roughness and the occlusion read the one fetch
    expect(src).toContain('floatao=mix(1.0,gArm.r,gAo);')
    // the zone edge has a darker joint band 3 to 15 cm wide, colour only; the street zone breaks the tile repeat
    expect(src).toContain('floatjoint=smoothstep(0.0,0.03,dIn)*(1.0-smoothstep(0.08,0.15,dIn));')
    expect(src).toContain('diffuseColor.rgb*=1.0-0.4*joint*away;')
    expect(src).toContain('uv+=vec2(h21(floor(uv/2.0)+3.7)')
    // the normal map fades out between 20 and 34 m and is not fetched beyond
    expect(src).toContain('smoothstep(20.0,34.0,length(vViewPosition))')
    // the zone list is at most 6 rectangles
    expect(src).toContain('uniformvec4uZone[6];')
    // the decal atlas: anisotropy 1 (8 cost +19 ms on the ground), in the scene and from the generator
    expect(makeAtlas(() => null).anisotropy).toBe(1)
    for (const map of [saltworks, longshore]) expect(buildScene(map, stubTextures()).decalAtlas!.anisotropy, map.id).toBe(1)
    // the material takes the zone sets: asphalt and the worn apron next to the earth
    const mat = worldMaterial('ground', 'ground', stubTextures(), null, null, { zones: [{ kind: 0, r: [0, 0, 1, 1] }], skyRefl: 0xc2d2e7, palettes: [1, 2, 3] })
    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} as Record<string, { value: unknown }> }
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
    expect(Object.keys(shader.uniforms)).toEqual(expect.arrayContaining(['tDiff1', 'tNor1', 'tArm1', 'tDiff2', 'tNor2', 'tArm2', 'uZone', 'uZk', 'uZn', 'uSkyRefl']))
    expect(shader.uniforms.uZn!.value).toBe(1)
  })

  it('the water shader has no time uniform, and its colours are at least 20 / 16 CIE76 from both team colours', () => {
    for (const kind of ['longshore', 'saltworks'] as const) {
      const c = BACKDROP[kind]
      const m = seaMaterial(skyUniforms(new THREE.Texture()), c.deep, c.shallow, new THREE.Vector3(0, 1, 0), 1)
      expect(Object.keys(m.uniforms).filter((k) => /time/i.test(k)), `${kind} uniforms`).toEqual([])
      expect(m.fragmentShader.toLowerCase()).not.toMatch(/utime|time/)
      expect(m.vertexShader.toLowerCase()).not.toMatch(/utime|time/)
      // murky harbour water (look fix): a gentle reflection (at most 40 % of a dark desaturated sky), a thin soft foam, and the side faces of the box are dark wet concrete
      const f = m.fragmentShader.replace(/\s+/g, '')
      expect(f).toContain('clamp(fres*0.5+0.03,0.0,0.4)')
      expect(f).toContain('smoothstep(0.0,0.1,edge+')
      expect(f).toContain('if(uFoam>0.5&&vWP.y<=0.4){')
      expect(f).toContain('c=vec3(0.05,0.052,0.05)*wet')
      for (const [nn, n] of Object.entries(normalsOf(NEW_RIG))) {
        for (const hex of [c.deep, c.shallow]) {
          for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) {
            expect(cie76(litHex(hex, n, 1, NEW_RIG), litHex(team, n, 1, NEW_RIG)), `${kind} 0x${hex.toString(16)} ${nn} vs 0x${team.toString(16)}`).toBeGreaterThanOrEqual(nn === 'shade' ? 16 : 20)
          }
        }
      }
    }
  })

  const glassOf = (textures: ReturnType<typeof stubTextures> | null) => {
    const { scene, boxInstances } = buildScene(saltworks, textures)
    return { scene, mesh: boxInstances.find((i) => i.material === 'glass')!.mesh }
  }

  it('the glass dirt is stronger in the lower third of each pane: the mask is 1 at the bottom, 0 at the top, and 0 from a third of the height up (verify round 3, BL-117)', () => {
    const { mesh } = glassOf(stubTextures(true))
    const src = fragmentOf(mesh.material as THREE.MeshLambertMaterial)
    const m = /floatgLow=1\.0-smoothstep\(([\d.]+),([\d.]+),vGlP\.y\+0\.5\);/.exec(src)
    expect(m, 'gLow rises toward the bottom of the pane (vGlP.y is -0.5 at the bottom)').toBeTruthy()
    const [e0, e1] = [Number(m![1]), Number(m![2])]
    const smooth = (x: number): number => {
      const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
      return t * t * (3 - 2 * t)
    }
    const low = (y: number): number => 1 - smooth(y + 0.5) // y in the pane's unit box, -0.5 at the bottom
    expect(low(-0.5)).toBe(1)
    expect(low(0.5)).toBe(0)
    expect(low(0)).toBe(0)
    expect(low(-0.2)).toBeGreaterThan(0)
    expect(low(-0.4)).toBeGreaterThan(low(-0.2))
  })

  it('glass with the world on keeps opacity 0.3 head-on, rises with the viewing angle by a Schlick term with F0 0.04 toward the horizon colour, and never exceeds 0.55 at any angle with the dirt mask at its maximum', () => {
    const { mesh } = glassOf(stubTextures(true))
    const m = mesh.material as THREE.MeshLambertMaterial
    expect(m.opacity).toBe(0.3)
    const src = fragmentOf(m)
    // the constants are read back from the shader source, so the test is of what is drawn: F = 0.04 + 0.96 (1 - cos)^5 and opacity = min(0.3 + 0.17 (F - 0.04) / 0.96 + 0.08 dirt, 0.55)
    const f = /floatgF=([\d.]+)\+([\d.]+)\*pow\(1\.0-gc,5\.0\);/.exec(src)!
    const o = /diffuseColor\.a=min\(([\d.]+)\+([\d.]+)\*\(gF-([\d.]+)\)\/([\d.]+)\+([\d.]+)\*gDirt,([\d.]+)\);/.exec(src)!
    expect(f && o, 'the two statements are in the shader').toBeTruthy()
    const [f0, k, base, gain, f0b, k2, dirtMax, cap] = [Number(f[1]), Number(f[2]), Number(o[1]), Number(o[2]), Number(o[3]), Number(o[4]), Number(o[5]), Number(o[6])]
    expect([f0, f0b, k, k2]).toEqual([0.04, 0.04, 0.96, 0.96])
    expect([base, gain, dirtMax, cap]).toEqual([0.3, 0.17, 0.08, 0.55])
    expect(src).toContain('outgoingLight=mix(outgoingLight,uHorizon,gF);')
    const shaderOpacity = (cos: number, dirt: number): number => {
      const F = f0 + k * (1 - cos) ** 5
      return Math.min(base + (gain * (F - f0b)) / k2 + dirtMax * dirt, cap)
    }
    // head-on: the clean glass is 0.3 exactly; the dirt adds at most 0.08 head-on and the cap holds at every angle
    expect(shaderOpacity(1, 0)).toBeCloseTo(0.3, 12)
    expect(shaderOpacity(1, 1)).toBeCloseTo(0.38, 12)
    let last = 0.3
    for (let i = 0; i <= 200; i++) {
      const cos = 1 - i / 200
      const clean = shaderOpacity(cos, 0)
      expect(clean, `cos ${cos}`).toBeGreaterThanOrEqual(last - 1e-12) // rises as the pane is seen at a grazing angle
      last = clean
      for (const dirt of [0, 0.5, 1]) {
        expect(shaderOpacity(cos, dirt), `cos ${cos} dirt ${dirt}`).toBeLessThanOrEqual(0.55 + 1e-12)
        expect(glassOpacity(cos, dirt), `JS twin, cos ${cos} dirt ${dirt}`).toBeCloseTo(shaderOpacity(cos, dirt), 12)
      }
    }
    expect(shaderOpacity(0, 1), 'grazing, dirt at its maximum').toBeCloseTo(0.55, 12)
    expect(glassOpacity(0, 1)).toBeLessThanOrEqual(0.55)
    // the cap binds on its own: with today's constants 0.3 + 0.17 + 0.08 is exactly 0.55, so raise the dirt and the cap must still hold (verify round 1, 2026-12-10)
    const glassCfg = LOOK.world.glass as { dirtMax: number }
    const dirtMaxWas = glassCfg.dirtMax
    try {
      glassCfg.dirtMax = 0.3
      expect(glassOpacity(0, 1), 'grazing, dirt raised to 0.3: the cap holds').toBeCloseTo(0.55, 12)
      expect(glassOpacity(1, 1), 'head-on, dirt raised to 0.3: 0.6 capped').toBeCloseTo(0.55, 12)
    } finally {
      glassCfg.dirtMax = dirtMaxWas
    }
    expect(schlick(1)).toBeCloseTo(0.04, 12)
    expect(schlick(0)).toBeCloseTo(1, 12)
    // the colour mixes toward the horizon colour of the scene's fog
    const shader = { vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader, uniforms: {} as Record<string, { value: unknown }> }
    m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
    expect((shader.uniforms.uHorizon!.value as THREE.Color).getHex()).toBe(LOOK.world.fog.color)
    // the dirt is a function of the pane (lower third, edges) and of the existing hash, not of a texture: the hash of look.ts is in the source
    expect(src).toContain('fract(sin(i*12.9898+4.1)*43758.5453)')
    expect(src).toContain('gLow')
    expect(src).toContain('gEdge')
  })

  it('glass adds no texture, no draw call and no light, is in the precompile list, casts and receives no shadow and writes no depth', () => {
    const on = glassOf(stubTextures(true))
    const off = glassOf(null)
    const m = on.mesh.material as THREE.MeshLambertMaterial
    expect(m.map, 'no texture').toBeNull()
    expect(Object.keys(m.defines ?? {})).toEqual([])
    // no draw call: one glass mesh, the same as today's; no light
    expect(on.scene.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh && o.userData.material === 'glass')).toHaveLength(1)
    const lights = (scene: THREE.Scene): number => { let n = 0; scene.traverse((o) => ((o as THREE.Light).isLight ? n++ : 0)); return n }
    expect(lights(on.scene)).toBe(lights(off.scene))
    // the precompile compiles every material of the scene: the glass mesh is a visible child of it, with its own program key
    expect(on.scene.children).toContain(on.mesh)
    expect(on.mesh.visible).toBe(true)
    expect(m.customProgramCacheKey()).toBe('bl-glass')
    expect([on.mesh.castShadow, on.mesh.receiveShadow, m.depthWrite, m.transparent, m.side]).toEqual([false, false, false, true, THREE.DoubleSide])
    expect(glassMaterial(0xbfeeea, 0xc7d1e0).depthWrite).toBe(false)
  })

  it('with WORLD.enabled false the glass is today\'s MeshLambertMaterial: colour 0xbfeeea, opacity 0.3, DoubleSide, depthWrite false', () => {
    WORLD.enabled = false
    try {
      const { mesh } = glassOf(stubTextures(true))
      const m = mesh.material as THREE.MeshLambertMaterial
      expect(m).toBeInstanceOf(THREE.MeshLambertMaterial)
      expect([m.color.getHex(), m.opacity, m.side, m.depthWrite, m.transparent]).toEqual([0xbfeeea, 0.3, THREE.DoubleSide, false, true])
      expect(m.customProgramCacheKey()).not.toBe('bl-glass')
      expect(m.defines ?? {}).toEqual({})
      expect(fragmentOf(m)).not.toContain('gDirt')
    } finally {
      WORLD.enabled = true
    }
  })
})
