// BL-102: the numbers of the look, the colour rules (distance from the team colours, lit brightness), the shader patch and the shadow switch.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { longshore } from '../map/longshore'
import { EFFECTS_BUDGET, longshoreScene, saltworksScene, tally } from '../testing/scenes'
import { NEUTRAL_TOKENS, TEAM_TOKENS } from './actors'
import { GUN_TOKENS, VIEW_TOKENS } from './guns'
import { applyRendererLook, LOOK, type LookTarget, shadowHalfExtent } from './look'
import { buildScene } from './scene'

// ---- a copy of three's formulas: lit brightness in linear light, ACES at exposure 1.0, sRGB, luma; and sRGB to Lab (D65) ------------

const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const enc = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)
type V3 = [number, number, number]
const srgb = (hex: number): V3 => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]
const dot = (a: number[], b: number[]): number => a.reduce((s, v, i) => s + v * b[i]!, 0)
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a)
  return [a[0] / l, a[1] / l, a[2] / l]
}
const SUN = unit(LOOK.sun.direction)
/** The three normals of the rules: up-facing, facing the sun, and horizontal facing away from the sun (shade). */
const NORMALS: Record<'up' | 'sun' | 'shade', V3> = { up: [0, 1, 0], sun: SUN, shade: unit([-SUN[0], 0, -SUN[2]]) }
const ACES_IN = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]]
const ACES_OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]]
const mulV = (m: number[][], v: number[]): V3 => m.map((r) => dot(r, v)) as V3
const aces = (c: number[]): V3 =>
  mulV(ACES_OUT, mulV(ACES_IN, c.map((x) => x / 0.6)).map((x) => (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081))).map((x) => Math.min(1, Math.max(0, x))) as V3

/** The sRGB-encoded colour a Lambert surface of linear albedo `albedo` shows under this rig for a normal: sun and hemisphere, ACES, sRGB. */
function lit(albedo: V3, n: V3): V3 {
  const sun = srgb(LOOK.sun.color).map(lin)
  const sky = srgb(LOOK.hemisphere.sky).map(lin)
  const ground = srgb(LOOK.hemisphere.ground).map(lin)
  const cos = Math.max(dot(n, SUN), 0)
  const w = 0.5 + 0.5 * n[1]
  const out = albedo.map((a, i) => (a * (LOOK.sun.intensity * sun[i]! * cos + (ground[i]! + (sky[i]! - ground[i]!) * w) * LOOK.hemisphere.intensity)) / Math.PI)
  return aces(out.map((x) => x * LOOK.exposure)).map(enc) as V3
}
const litHex = (hex: number, n: V3, multiplier = 1): V3 => lit(srgb(hex).map((v) => lin(v * multiplier)) as V3, n) // the multiplier acts on the sRGB channels, the stricter case
const luma = (e: V3): number => 0.2126 * e[0] + 0.7152 * e[1] + 0.0722 * e[2]

function lab(e: V3): V3 {
  const [r, g, b] = e.map(lin) as V3
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b
  const Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}
const cie76 = (a: V3, b: V3): number => Math.hypot(...(lab(a).map((v, i) => v - lab(b)[i]!) as V3))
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

  it('LOOK pins every number of BL-102: the palette, the four container colours, the instance factor range, the hemisphere and sun colours and intensities, the sun direction (elevation 47.7 degrees within 0.1), the sky colours and radius 280, the fog colour and distances 60 and 180, the shadow map size 2048, near 20, far 260, bias and normalBias', () => {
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
    expect(LOOK.shadow).toMatchObject({ mapSize: 2048, near: 20, far: 260, bias: -0.0004, normalBias: 0.04 })
    expect([shadowHalfExtent(saltworks), shadowHalfExtent(longshore)]).toEqual([52, 77])
  })
})

describe('colours under the light (BL-102)', () => {
  const world: Record<string, number> = { ...Object.fromEntries(Object.entries(LOOK.palette).filter(([k]) => k !== 'container')), brick: LOOK.containers[0]!, teal: LOOK.containers[1]!, mustard: LOOK.containers[2]!, offwhite: LOOK.containers[3]!, glove: NEUTRAL_TOKENS.gloves }

  it('colour distance: every palette colour and container colour, also times 0.92, times 0.74 and times 0.68, lit and ACES-mapped by the brightness helper, is at least 20 CIE76 from the lit, ACES-mapped vest colour of Meridian 0x5b8db8 and of Ashfall 0xd9822b under the same normal for the up-facing and the sun-facing normal, and at least 16 for the shade-facing normal; the glove token 0x7a6e5a is held to the same rule', () => {
    expect(TEAM_TOKENS).toEqual({ A: 0x5b8db8, B: 0xd9822b })
    expect(NEUTRAL_TOKENS.gloves).toBe(0x7a6e5a)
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
  })

  it('under ACES at exposure 1.0 the two team colours lit by this rig on an up-facing surface keep their hue within 8 degrees of their tokens', () => {
    for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) {
      const shown = litHex(team, NORMALS.up)
      const off = Math.abs(hueDeg(shown) - hueDeg(srgb(team)))
      expect(Math.min(off, 360 - off), `0x${team.toString(16)}`).toBeLessThanOrEqual(8)
    }
  })

  it('lit brightness: with the token constants of BL-98, BL-99 and BL-100, the gun body is at least 0.20 lit by the up-facing and the sun-facing normal and at least 0.05 by the shade-facing normal, and every other neutral token except the visor at least 0.10 by the up-facing and the sun-facing normal', () => {
    const body = GUN_TOKENS.body
    expect(luma(litHex(body, NORMALS.up))).toBeGreaterThanOrEqual(0.2)
    expect(luma(litHex(body, NORMALS.sun))).toBeGreaterThanOrEqual(0.2)
    expect(luma(litHex(body, NORMALS.shade))).toBeGreaterThanOrEqual(0.05)
    const others = { ...NEUTRAL_TOKENS, dark: GUN_TOKENS.dark, tube: GUN_TOKENS.tube, viewGlove: VIEW_TOKENS.glove } as Record<string, number>
    delete others.visor
    delete others.gun // the gun body has its own rule above
    for (const [name, hex] of Object.entries(others)) {
      for (const n of [NORMALS.up, NORMALS.sun]) expect(luma(litHex(hex, n)), name).toBeGreaterThanOrEqual(0.1)
    }
    expect(Object.keys(others).sort()).toEqual(['boots', 'dark', 'gear', 'gloves', 'helmet', 'trousers', 'tube', 'viewGlove'])
  })

  it('the neutral tokens of BL-98, BL-99 and BL-100 are the lifted values (trousers 0x555d63, helmet and neck 0x5f6a58, gear 0x434a50, boots 0x3a4146, gloves 0x7a6e5a, visor 0x101820, gun 0x4a5258, darker gun parts 0x30373c), and the team tokens are still 0x5b8db8 and 0xd9822b', () => {
    expect(NEUTRAL_TOKENS).toEqual({ trousers: 0x555d63, helmet: 0x5f6a58, gear: 0x434a50, boots: 0x3a4146, gloves: 0x7a6e5a, visor: 0x101820, gun: 0x4a5258 })
    expect(GUN_TOKENS).toEqual({ body: 0x4a5258, dark: 0x30373c, tube: 0x434a50 })
    expect(VIEW_TOKENS).toEqual({ glove: 0x7a6e5a, sleeve: 0x5b8db8 })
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
