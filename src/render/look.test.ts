// BL-102: the numbers of the look, the colour rules (distance from the team colours, lit brightness), the shader patch and the shadow switch.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { longshore } from '../map/longshore'
import { cie76, litHex, NORMALS } from '../testing/colour'
import { EFFECTS_BUDGET, longshoreScene, saltworksScene, stubTextures, tally } from '../testing/scenes'
import { NEUTRAL_TOKENS, TEAM_TOKENS } from './actors'
import { GUN_TOKENS, VIEW_TOKENS } from './guns'
import { CAMO_TOKENS } from './surface'
import { applyRendererLook, LOOK, type LookTarget, shadowHalfExtent } from './look'
import { buildScene } from './scene'
import { WORLD, type WorldKind, type WorldMaterial, worldMaterial } from './world'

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
  const world: Record<string, number> = { ...Object.fromEntries(Object.entries(LOOK.palette).filter(([k]) => k !== 'container')), brick: LOOK.containers[0]!, teal: LOOK.containers[1]!, mustard: LOOK.containers[2]!, offwhite: LOOK.containers[3]! }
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
      for (const token of ['uFlatten', 'textureLod', '0.74']) expect(all, `${label} ${token}`).toContain(token)
      // the roughness and occlusion statements in full: a bare 0.55 or 0.6 is also in the grime and mottle lines
      for (const statement of [
        'roughnessFactor*=mix(0.55,1.0,texture2D(tArm,vBuv).g);',
        'reflectedLight.directDiffuse*=mix(1.0,ao,0.6);',
        'reflectedLight.indirectDiffuse*=ao;',
        'floatao=mix(1.0,texture2D(tArm,vBuv).r,uAo);',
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
        expect(squash(shader.fragmentShader).includes('ao*=1.0-uConS*ct;'), 'the strength is a uniform in the source').toBe(true)
      }
    } finally {
      WORLD.detail.contact.strength = strength
    }
  })
})
