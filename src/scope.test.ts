import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { filesUnder, isTest, read, rel, root, stripComments } from './testing/files'

const sources = filesUnder('src', /\.ts$/).filter((f) => !isTest(f) && !f.includes(`${path.sep}testing${path.sep}`))
const pkg = JSON.parse(read(path.join(root, 'package.json'))) as { dependencies?: object; devDependencies?: object }
const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })

describe('v1 is single-player vs bots (BL-14)', () => {
  it('source has no WebSocket, no XHR or fetch except same-origin static assets, and no account code', () => {
    for (const f of sources) {
      const src = stripComments(read(f))
      expect(src, rel(f)).not.toMatch(/\b(WebSocket|XMLHttpRequest|EventSource|RTCPeerConnection|sendBeacon)\b/)
      expect(src, rel(f)).not.toMatch(/\b(login|logout|signup|signin|password|oauth)\b/i)
      for (const m of src.matchAll(/\bfetch\(\s*([^)]*)\)/g)) expect(m[1], `${rel(f)} fetch`).toMatch(/^['"`]\.?\//)
    }
  })
  it('package.json has no ws dependency in v1', () => {
    expect(deps).not.toContain('ws')
    expect(deps.filter((d) => /^(socket\.io|peerjs|colyseus)/.test(d))).toEqual([])
  })
})

describe('maps are bundled (BL-97)', () => {
  it('the maps are static imports, no fetch', () => {
    const index = stripComments(read(path.join(root, 'src/map/index.ts')))
    expect(index).toMatch(/^import \{ longshore \} from '\.\/longshore'$/m)
    expect(index).toMatch(/^import \{ saltworks \} from '\.\/saltworks'$/m)
    expect(index).not.toMatch(/\b(fetch|import)\s*\(/)
    const main = stripComments(read(path.join(root, 'src/main.ts')))
    expect(main).not.toMatch(/map\/saltworks|\bfetch\(/)
  })
})

describe('no physics engine (BL-8)', () => {
  it('package.json has no physics-engine dependency', () => {
    expect(deps.filter((d) => /(cannon|rapier|ammo|matter-js|oimo|planck|box2d|havok|jolt)/i.test(d))).toEqual([])
  })
})
