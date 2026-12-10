// BL-104: the figure material, its shader patch and its tables (no browser; the checks that need a real GL context are in look.browser.test.ts).
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { cie76Hex } from '../testing/colour'
import { TEAM_TOKENS } from './actors'
import * as surface from './surface'
import { CAMO_TOKENS, figureMaterial, MK, MK_LOOK, WEBBING_PERIOD } from './surface'
import { stubDetail } from '../testing/scenes'
import { FIGURE_DETAIL } from './world'

const squash = (s: string): string => s.replace(/\s+/g, '')
/** Expands every `#include <chunk>` with three's chunk text, as the program build does. */
const expand = (src: string): string => {
  let out = src
  for (let i = 0; i < 12 && /#include <\w+>/.test(out); i++) out = out.replace(/#include <(\w+)>/g, (_m, name: string) => (THREE.ShaderChunk as Record<string, string>)[name] ?? '')
  return out
}
/** The vertex and fragment source of the standard material, before and after the patch of `material`, and the uniforms the patch adds. */
function patched(material: THREE.MeshStandardMaterial) {
  const std = THREE.ShaderLib.standard
  const shader = { vertexShader: std.vertexShader, fragmentShader: std.fragmentShader, uniforms: {} as Record<string, { value: THREE.Color & THREE.Texture & number }> }
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer)
  return { before: std, after: shader }
}

/** The lines the patch adds to `src`: the expanded patched source minus every line of the expanded stock source (the stock chunks use many of the same numbers and names). */
function added(before: { vertexShader: string; fragmentShader: string }, after: { vertexShader: string; fragmentShader: string }, src: 'vertexShader' | 'fragmentShader'): string {
  const stock = new Set(expand(before[src]).split('\n'))
  return expand(after[src])
    .split('\n')
    .filter((l) => !stock.has(l))
    .join('\n')
}

describe('figure surface (BL-104)', () => {
  it('figureMaterial returns a new MeshStandardMaterial with vertexColors true and a constant customProgramCacheKey on each call; two figures of different teams have materials with different camo uniforms and the same program cache key', () => {
    const a = figureMaterial('A', null)
    const b = figureMaterial('B', null)
    expect(a).not.toBe(figureMaterial('A', null))
    for (const m of [a, b]) {
      expect(m).toBeInstanceOf(THREE.MeshStandardMaterial)
      expect(m.vertexColors).toBe(true)
    }
    const key = a.customProgramCacheKey()
    expect(key).toBe(a.customProgramCacheKey())
    expect(b.customProgramCacheKey()).toBe(key)
    const [ua, ub] = [patched(a).after.uniforms, patched(b).after.uniforms]
    for (let i = 0; i < 4; i++) {
      expect(ua[`camo${i}`]!.value.getHex()).not.toBe(ub[`camo${i}`]!.value.getHex())
      expect(ua[`camo${i}`]!.value.equals(new THREE.Color(CAMO_TOKENS.A[i]!))).toBe(true)
    }
  })

  it('figureMaterial sets envMapIntensity 0.45', () => {
    expect(figureMaterial('A', null).envMapIntensity).toBe(0.45)
  })

  it('the patch finds its chunks: applied to the standard vertex and fragment sources of three.js it changes common (both), begin_vertex (vertex), color_fragment, roughnessmap_fragment, metalnessmap_fragment and normal_fragment_maps (fragment), and the patched fragment source still contains the original diffuseColor *= vColor, compared with whitespace removed', () => {
    const { before, after } = patched(figureMaterial('A', null))
    const chunk = THREE.ShaderChunk
    // each chunk's text is kept and extended: the patched source contains the stock chunk followed by more
    for (const [src, name] of [['vertexShader', 'common'], ['fragmentShader', 'common'], ['vertexShader', 'begin_vertex'], ['fragmentShader', 'color_fragment'], ['fragmentShader', 'roughnessmap_fragment'], ['fragmentShader', 'metalnessmap_fragment'], ['fragmentShader', 'normal_fragment_maps']] as const) {
      expect(before[src], `${name} is in the stock ${src}`).toContain(`#include <${name}>`)
      expect(after[src], `${name} is changed in ${src}`).not.toContain(`#include <${name}>`)
      expect(squash(after[src]), `${name} text kept in ${src}`).toContain(squash((chunk as Record<string, string>)[name]!))
    }
    expect(after.vertexShader).toContain('attribute float mk;')
    expect(after.fragmentShader).toContain('blPerturb(')
    expect(squash(expand(after.fragmentShader))).toContain('diffuseColor*=vColor')
  })

  it('the camo is drawn in object space: the strings that the patch adds (the text each chunk replacement appends to the stock chunk; the stock shader is not scanned, because it uses these names itself) read the camo position from the position attribute (varying vBlO or its name in the code) and do not contain vWorldPosition, modelMatrix or a time uniform; the patch adds no time uniform', () => {
    const { before, after } = patched(figureMaterial('A', null))
    const [vertex, fragment] = [added(before, after, 'vertexShader'), added(before, after, 'fragmentShader')]
    expect(vertex).toContain('vBlO = position')
    expect(fragment).toContain('vBlO')
    for (const text of [vertex, fragment]) {
      expect(text).not.toContain('vWorldPosition')
      expect(text).not.toContain('modelMatrix')
      expect(text.toLowerCase()).not.toMatch(/utime|time/)
    }
    // BL-107 adds the five detail samplers and uDetail; there is still no time uniform
    expect(Object.keys(patched(figureMaterial('A', null)).after.uniforms).sort()).toEqual(['camo0', 'camo1', 'camo2', 'camo3', 'tFab', 'tLea', 'tMet', 'tPoly', 'tWeb', 'uDetail'])
  })

  it('CAMO_TOKENS has four tones per team as listed in BL-98, the two palettes differ, and every tone is at least 20 CIE76 from both team tokens', () => {
    expect(CAMO_TOKENS.A).toEqual([0x666d62, 0x50584e, 0x7d8276, 0x3e443d])
    expect(CAMO_TOKENS.B).toEqual([0x948662, 0x807a4f, 0xa89878, 0x5f5240])
    expect(CAMO_TOKENS.A).not.toEqual(CAMO_TOKENS.B)
    for (const tone of [...CAMO_TOKENS.A, ...CAMO_TOKENS.B]) for (const team of [TEAM_TOKENS.A, TEAM_TOKENS.B]) expect(cie76Hex(tone, team), `0x${tone.toString(16)}`).toBeGreaterThanOrEqual(20)
  })

  it('MK_LOOK and the periods have the numbers of the shader table: MK_LOOK gives (roughness, metalness) camo 0.92 and 0, fabric 0.92 and 0, web 0.92 and 0, poly 0.62 and 0, metal 0.42 and 0.55, lens 0.08 and 0, rail 0.45 and 0.55; WEBBING_PERIOD is 0.038 and RAIL_PERIOD is not exported', () => {
    expect(MK_LOOK).toEqual({
      camo: { roughness: 0.92, metalness: 0 },
      fabric: { roughness: 0.92, metalness: 0 },
      web: { roughness: 0.92, metalness: 0 },
      poly: { roughness: 0.62, metalness: 0 },
      metal: { roughness: 0.42, metalness: 0.55 },
      lens: { roughness: 0.08, metalness: 0 },
      rail: { roughness: 0.45, metalness: 0.55 },
      leather: { roughness: 0.78, metalness: 0 },
    })
    expect(Object.keys(MK_LOOK).sort()).toEqual(Object.keys(MK).sort())
    expect(WEBBING_PERIOD).toBe(0.038)
    expect('RAIL_PERIOD' in surface).toBe(false)
  })

  it('MK has leather 8 and MK_LOOK gives it roughness 0.78 and metalness 0', () => {
    expect(MK.leather).toBe(8)
    expect(MK_LOOK.leather).toEqual({ roughness: 0.78, metalness: 0 })
  })

  it('the shader\'s kind-to-map choice is built from FIGURE_DETAIL.packOfKind: for every kind of MK, the sampler that blSampleK takes and the tile frequency that blScale gives are those of the kind\'s pack (the lens has none), a changed table changes the generated GLSL, and the patched fragment source contains it', () => {
    const SAMPLER: Record<string, string> = { stretch_poplin: 'tFab', bi_stretch: 'tWeb', weathered_pvc_tank: 'tPoly', fabric_leather_02: 'tLea', blue_metal_plate: 'tMet' }
    const PER_KEY: Record<string, 'fab' | 'web' | 'poly' | 'lea' | 'met'> = { stretch_poplin: 'fab', bi_stretch: 'web', weathered_pvc_tank: 'poly', fabric_leather_02: 'lea', blue_metal_plate: 'met' }
    /** Runs the generated GLSL for kind value `k`: the first `if (k < x)` line of blSampleK that holds, and the first arm of the blScale chain. */
    const run = (glsl: string, k: number): { sampler: string; scale: number } => {
      let sampler = 'none'
      for (const m of glsl.slice(glsl.indexOf('vec3 blSampleK')).matchAll(/if \(k < ([\d.]+)\) return (?:textureGrad\((\w+),|vec3)/g)) {
        if (k < Number(m[1])) {
          sampler = m[2] ?? 'none'
          break
        }
      }
      const chain = glsl.match(/float blScale\(float k\) \{ return (.*); \}/)![1]!
      let scale = Number.NaN
      for (const arm of chain.split(' : ')) {
        const m = arm.match(/^k < ([\d.]+) \? (.+)$/)
        if (!m) scale = Number(arm)
        else if (k < Number(m[1])) scale = Number(m[2])
        if (!Number.isNaN(scale)) break
      }
      return { sampler, scale }
    }
    const glsl = surface.detailKindGlsl()
    for (const [kind, k] of Object.entries(MK) as [keyof typeof MK, number][]) {
      const pack = FIGURE_DETAIL.packOfKind[kind]
      expect(run(glsl, k), kind).toEqual({ sampler: pack ? SAMPLER[pack]! : 'none', scale: pack ? FIGURE_DETAIL.perMetre[PER_KEY[pack]!] : 0 })
    }
    // the table is what the GLSL is built from: leather taken from the web pack gives the web sampler and frequency
    expect(run(surface.detailKindGlsl({ ...FIGURE_DETAIL.packOfKind, leather: 'bi_stretch' }), MK.leather)).toEqual({ sampler: 'tWeb', scale: FIGURE_DETAIL.perMetre.web })
    expect(squash(patched(figureMaterial('A', null)).after.fragmentShader).includes(squash(glsl)), 'the material uses it').toBe(true)
  })

  it('the patched fragment source carries the numbers of MK_LOOK and the periods: in the lines the patch adds to the standard fragment source of three.js (not the stock chunks, which hold 0.6274, 0.0880, 0.429043 and 0.5538 themselves), compared with whitespace removed, it contains the literals 0.92, 0.62, 0.42, 0.55, 0.08 and 0.78 (the roughness and metalness numbers of MK_LOOK) and the period 0.038 (the shader writes the second with its trailing zero), and no rail tooth period', () => {
    const { before, after } = patched(figureMaterial('A', null))
    const frag = squash(added(before, after, 'fragmentShader'))
    for (const token of ['0.92', '0.62', '0.42', '0.55', '0.08', '0.78', '0.038']) expect(frag, token).toContain(token)
    expect(frag).not.toContain('railteeth')
    expect(frag).not.toContain('0.010')
  })

  it('the patched figure shader contains the tokens uDetail, textureGrad, vBao and bao and the five sampler names tFab, tWeb, tLea, tPoly and tMet, and with a null set the material still builds with flat 1 x 1 textures and uDetail 0', () => {
    const { after } = patched(figureMaterial('A', null))
    const all = squash(`${after.vertexShader}\n${after.fragmentShader}`)
    for (const token of ['uDetail', 'textureGrad', 'vBao', 'bao', 'tFab', 'tWeb', 'tLea', 'tPoly', 'tMet']) expect(all, token).toContain(token)
    expect(after.vertexShader).toContain('attribute float bao;')
    // a null set: the five samplers are bound to 1 x 1 flat-normal data textures, uDetail is 0 and exists before the first compile
    const m = figureMaterial('A', null)
    expect(m.userData.uDetail.value).toBe(0)
    const u = patched(m).after.uniforms
    for (const name of ['tFab', 'tWeb', 'tLea', 'tPoly', 'tMet']) {
      const t = u[name]!.value as unknown as THREE.DataTexture
      expect(t, name).toBeInstanceOf(THREE.DataTexture)
      expect([t.image.width, t.image.height], name).toEqual([1, 1])
      expect(Array.from(t.image.data as Uint8Array).slice(0, 3), name).toEqual([128, 128, 255])
    }
    expect(u.uDetail).toBe(m.userData.uDetail) // the shader's uniform IS the material's object, so setting it needs no compile
    // with a set, the five samplers are the set's textures
    const d = stubDetail()
    const withSet = patched(figureMaterial('B', null, d)).after.uniforms
    expect([withSet.tFab!.value, withSet.tWeb!.value, withSet.tLea!.value, withSet.tPoly!.value, withSet.tMet!.value]).toEqual([d.fab, d.web, d.lea, d.poly, d.met])
  })

  it('blDetailNormal takes all four screen derivatives (dFdx and dFdy of q and of viewPos) before its early return for a kind without a pack, so no derivative runs after a divergent return (code review 2, C3)', () => {
    const { before, after } = patched(figureMaterial('A', null))
    const frag = squash(added(before, after, 'fragmentShader'))
    const ret = frag.indexOf('if(s<=0.0)returnN;')
    expect(ret, 'the early return exists').toBeGreaterThan(-1)
    for (const call of ['dFdx(q)', 'dFdy(q)', 'dFdx(viewPos)', 'dFdy(viewPos)']) {
      const at = frag.indexOf(call)
      expect(at, call).toBeGreaterThan(-1)
      expect(at, `${call} before the return`).toBeLessThan(ret)
    }
  })

  it('the bao and edge-wear numbers are in the patched fragment source (whitespace removed, in the lines the patch adds): the occlusion terms indirectDiffuse, indirectSpecular and the literal mix(1.0,vBao,0.5) for direct diffuse, and the edge wear literals vec3(0.5,0.5,0.48), 0.4 (40 % towards it on kinds metal and rail) and 0.45 (+45 % on polymer)', () => {
    const { before, after } = patched(figureMaterial('A', null))
    const frag = squash(added(before, after, 'fragmentShader'))
    for (const token of ['reflectedLight.indirectDiffuse*=vBao', 'reflectedLight.indirectSpecular*=vBao', 'mix(1.0,vBao,0.5)', 'vec3(0.5,0.5,0.48)', '0.4*ew', '1.0+0.45*ew', 'smoothstep(0.035,0.14,length(fwidth(vNormal)))']) expect(frag, token).toContain(token)
  })
})
