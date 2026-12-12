import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { filesUnder, isTest, read, rel, root, stripComments } from './testing/files'

const simFiles = filesUnder('src/sim', /\.ts$/).filter((f) => !isTest(f))
const code = (f: string) => stripComments(read(f))

/** Every import in a file: the specifier and whether it is a type-only import. */
function imports(src: string): { spec: string; typeOnly: boolean }[] {
  return [...src.matchAll(/import\s+(type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g)].map((m) => ({ spec: m[2]!, typeOnly: Boolean(m[1]) }))
}

describe('sim/ is pure (BL-3, BL-R1 to BL-R3)', () => {
  it('no file under src/sim imports three, or uses document or window', () => {
    for (const f of simFiles) {
      const src = code(f)
      expect(imports(src).filter((i) => i.spec === 'three' || i.spec.startsWith('three/')), rel(f)).toEqual([])
      expect(src, rel(f)).not.toMatch(/\b(document|window)\b/)
    }
  })
  it('no file under src/sim imports from src/render, src/ui or src/audio.ts (H1, code review 2 F3)', () => {
    const own = path.join(root, 'src')
    for (const f of simFiles) {
      for (const { spec } of imports(code(f))) {
        if (!spec.startsWith('.')) continue
        const target = path.relative(own, path.resolve(path.dirname(f), spec))
        expect(/^(render|ui)(\/|$)|^audio(\.ts)?$/.test(target), `${rel(f)} imports ${spec}`).toBe(false)
      }
    }
  })
  it('no file under src/sim references KeyboardEvent, MouseEvent, document or navigator', () => {
    for (const f of simFiles) expect(code(f), rel(f)).not.toMatch(/\b(KeyboardEvent|MouseEvent|document|navigator)\b/)
  })
  it('no Math.random under src/sim', () => {
    for (const f of simFiles) expect(code(f), rel(f)).not.toMatch(/Math\.random/)
  })
  it('no Date.now or performance.now under src/sim', () => {
    for (const f of simFiles) expect(code(f), rel(f)).not.toMatch(/Date\.now|performance\.now|new Date\b/)
  })
  it('sim step signature takes a Record of InputFrame by id', () => {
    expect(code(path.join(root, 'src/sim/step.ts'))).toMatch(/export function step\(state: SimState, frames: Record<number, InputFrame>,/)
  })
})

describe('loop.ts has no DOM (BL-1)', () => {
  it('src/loop.ts imports no DOM types and uses no DOM globals', () => {
    const src = code(path.join(root, 'src/loop.ts'))
    expect(src).not.toMatch(/\b(document|window|HTMLElement|requestAnimationFrame|performance|navigator|addEventListener|localStorage)\b/)
    expect(imports(src).every((i) => i.spec.startsWith('./'))).toBe(true)
  })
})

describe('what render, ui and audio may import from sim (BL-R4, C2)', () => {
  const allowedValueModules = new Set(['tuning', 'selectors', 'progression', 'raycast']) // raycast: the pure read-only ray test (sound occlusion, BL-112; the gun's wall lowering, BL-114)
  const consumers = [...filesUnder('src/render', /\.ts$/), ...filesUnder('src/ui', /\.ts$/), ...filesUnder('src', /audio\.ts$/)].filter((f) => !isTest(f))
  it('they exist to check', () => {
    expect(consumers.length).toBeGreaterThan(0)
  })
  it('the render files import no sim mutation: they import from src/sim only sim types, tuning, selectors and the pure read functions of progression; never step', () => {
    for (const f of consumers) {
      for (const { spec, typeOnly } of imports(code(f))) {
        if (!spec.startsWith('.')) continue
        const target = path.relative(path.join(root, 'src'), path.resolve(path.dirname(f), spec))
        if (!target.startsWith('sim')) continue
        const name = path.basename(target)
        expect(typeOnly || allowedValueModules.has(name), `${rel(f)} imports ${spec}`).toBe(true)
        expect(name, `${rel(f)} imports ${spec}`).not.toMatch(/^(step|movement|weapons|damage|match|bots|streaks|save)$/)
      }
    }
  })
})
