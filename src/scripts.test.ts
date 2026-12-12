// The hand-check scripts of BL-105 and BL-107 (scripts/world-frame-cost.mjs, scripts/figure-frame-cost.mjs) start a browser when they run, so the tests here
// read their text and run their static file server (`under`, `isFile`, `serve`, cut out of the file) on its own: no browser, no network.
import fs from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { read, root } from './testing/files'

type Answer = { body: string | Buffer; type: string } | null

/** The static server of a script: the text from `const under =` to the end of `function serve`, run with the free names the script has. */
function loadServe(script: string): (url: string, html: string) => Answer {
  const text = read(path.join(root, 'scripts', script))
  const fn = text.indexOf('function serve(')
  const code = text.slice(text.indexOf('const under ='), text.indexOf('\n}\n', fn) + 3)
  return new Function('fs', 'path', 'stripTypeScriptTypes', 'today', 'root', `${code}\nreturn serve`)(fs, path, stripTypeScriptTypes, root, root)
}

describe('the frame-cost hand-check scripts (BL-105, BL-107)', () => {
  it('the static server of each script answers a path outside its base, a missing file and a directory with null (the request fails, nothing throws) and a real file with its bytes', () => {
    for (const script of ['world-frame-cost.mjs', 'figure-frame-cost.mjs']) {
      const serve = loadServe(script)
      for (const host of ['today.local', 'new.local']) {
        for (const p of ['/src/..%2F..%2F..%2F..%2Fetc%2Fpasswd', '/maps/..%2F..%2Fpackage.json', '/maps/nope.json', '/three/..%2F..%2Fpackage.json', '/textures/nope.jpg', '/src/render', '/src/nope', '/nothing', '/src/%E0%A4%A', '/maps/%']) {
          expect(serve(`https://${host}${p}`, ''), `${script} ${host} ${p}`).toBeNull()
        }
        expect(serve(`https://${host}/src/render/world`, '')?.type, `${script} ${host} a source file`).toBe('application/javascript')
        expect(String(serve(`https://${host}/src/render/world.ts`, '')?.body), `${script} ${host} types stripped`).toContain('export const WORLD')
        expect(serve(`https://${host}/maps/saltworks.json`, '')?.type, `${script} ${host} a map`).toBe('application/json')
        expect(serve(`https://${host}/textures/world/plastered_wall_04/plastered_wall_04_diff_1k.jpg`, '')?.type, `${script} ${host} a texture file`).toBe('image/jpeg')
      }
      expect(serve('https://elsewhere.local/index.html', ''), `${script} an unknown host`).toBeNull()
    }
  })

  it('the static server of each browser test (look.browser.test.ts, hud.browser.test.ts) answers a missing file, a directory, a path outside the base and a malformed % code with null, and a real file with its bytes', () => {
    for (const file of ['render/look.browser.test.ts', 'ui/hud.browser.test.ts']) {
      const text = read(path.join(root, 'src', file))
      const code = text.slice(text.indexOf('const under ='), text.indexOf('\n}\n', text.indexOf('function serve(')) + 3)
      const serve = new Function('fs', 'path', 'stripTypeScriptTypes', 'root', `${stripTypeScriptTypes(code, { mode: 'strip' })}\nreturn serve`)(fs, path, stripTypeScriptTypes, root) as (html: string, url: string) => Answer
      for (const p of ['/textures/nope.jpg', '/maps/nope.json', '/maps', '/src/render', '/src/nope', '/src/..%2F..%2F..%2Fetc%2Fpasswd', '/src/%E0%A4%A', '/textures/%', '/nothing']) {
        expect(serve('', `https://breach.local${p}`), `${file} ${p}`).toBeNull()
      }
      expect(serve('', 'https://breach.local/src/render/world')?.type, `${file} a source file`).toBe('application/javascript')
      expect(serve('', 'https://breach.local/maps/saltworks.json')?.type, `${file} a map`).toBe('application/json')
      expect(serve('', 'https://breach.local/textures/world/plastered_wall_04/plastered_wall_04_diff_1k.jpg')?.type, `${file} a texture file`).toBe('image/jpeg')
    }
  })

  it('world-frame-cost.mjs measures the street view with no first-person gun on either side, and the 16-soldier scene with the figure set as the game passes it (code review 2, F1, F2)', () => {
    const text = read(path.join(root, 'scripts/world-frame-cost.mjs'))
    expect(text.includes("cam.remove(cam.children.find((o) => o.children.some((c) => c.name === 'gun')))"), 'the gun comes off the camera').toBe(true)
    expect(text.includes("${scene.soldiers ? '' : `"), 'only in the scene without soldiers').toBe(true)
    expect(text.includes("await loadWorldTextures(), await loadFigureDetail()"), 'the new side passes the figure set').toBe(true)
  })

  it('both frame-cost scripts aim the camera with aimYaw and aimPitch, which the camera reads, not only yaw and pitch (code review 1 F3), and the header names the 27 files and the sky (A2)', () => {
    expect(read(path.join(root, 'src/render/camera.ts')).includes('player.aimYaw'), 'the camera reads aimYaw').toBe(true)
    for (const script of ['world-frame-cost.mjs', 'figure-frame-cost.mjs']) {
      const text = read(path.join(root, 'scripts', script))
      expect(/state\.player\.aimYaw = /.test(text), `${script} sets aimYaw`).toBe(true)
      expect(/state\.player\.aimPitch = /.test(text), `${script} sets aimPitch`).toBe(true)
    }
    expect(read(path.join(root, 'scripts/world-frame-cost.mjs')).includes('with the 15\n// textures'), 'the old file count is gone').toBe(false)
  })

  it('world-frame-cost.mjs checks a ceiling on the Longshore street view only (3.5): the combined 16-soldier scene has none, and the header no longer says the figure code of the two sides is the same', () => {
    const text = read(path.join(root, 'scripts/world-frame-cost.mjs'))
    expect(/'Longshore street view': \{[^}]*ceiling: 3\.5 \}/.test(text), 'the street view has the ceiling 3.5 (owner, 2026-12-10, BL-105 amended)').toBe(true)
    expect(/'16 soldiers \(Saltworks\)': \{[^}]*ceiling: null \}/.test(text), 'the 16-soldier scene has no ceiling').toBe(true)
    expect(text.includes('measured, no ceiling'), 'it prints "measured, no ceiling"').toBe(true)
    expect(text.includes('so the script measures the world only'), 'the old header sentence is gone').toBe(false)
  })
})
