// BL-111: the flat decals of the ground and the atlas that is drawn in code.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { longshore } from '../map/longshore'
import type { MapData } from '../map/map'
import { saltworks } from '../map/saltworks'
import { ATLAS, type AtlasCanvas, type AtlasContext, makeAtlas } from './gentex'
import { buildDecals, DECALS } from './staticdecals'
import { zonesOf } from './zones'

const MAPS: [string, MapData][] = [['saltworks', saltworks], ['longshore', longshore]]

/** A canvas that records what is drawn on it, so the atlas can be checked without a browser. */
function recordingCanvas(): { canvas: AtlasCanvas; calls: Record<string, number> } {
  const calls: Record<string, number> = {}
  const count = (name: string) => (): void => void (calls[name] = (calls[name] ?? 0) + 1)
  const ctx: AtlasContext = {
    clearRect: count('clearRect'), fillRect: count('fillRect'), beginPath: count('beginPath'), arc: count('arc'), fill: count('fill'), moveTo: count('moveTo'), lineTo: count('lineTo'),
    closePath: count('closePath'), save: count('save'), restore: count('restore'), rect: count('rect'), clip: count('clip'),
    createRadialGradient: () => ({ addColorStop: count('addColorStop') }),
    fillStyle: '',
  }
  return { canvas: { width: 0, height: 0, getContext: () => ctx }, calls }
}

const verts = (g: THREE.BufferGeometry): THREE.Vector3[] => {
  const p = g.getAttribute('position')
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i))
}

describe('the static decals (BL-111)', () => {
  it('decals are quads 5 mm (within 1e-4) above the ground, none within 0.3 m of the footprint of a box with min y < 0.2 (water boxes excluded) or inside a building, at most 650 triangles (the prototype\'s counts give 303 quads, 606 triangles), one mesh, castShadow false, receiveShadow false, the material has `polygonOffset` true with factor -1 and units -4, and the atlas is generated in code (no image file)', () => {
    const { canvas } = recordingCanvas()
    for (const [id, map] of MAPS) {
      const atlas = makeAtlas(() => canvas)
      const d = buildDecals(map, zonesOf(id)!, atlas)
      const floor = map.bounds.min[1]
      const g = d.mesh.geometry
      expect(d.triangles, `${id} triangles`).toBeLessThanOrEqual(650)
      expect(d.triangles).toBe(g.index!.count / 3)
      console.log(`decals ${id}: ${JSON.stringify(d.placed)}, ${d.triangles} triangles`)
      expect(d.mesh, `${id} one mesh`).toBeInstanceOf(THREE.Mesh)
      expect([d.mesh.castShadow, d.mesh.receiveShadow]).toEqual([false, false])
      const m = d.mesh.material as THREE.MeshLambertMaterial
      expect([m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits, m.map]).toEqual([true, -1, -4, atlas])
      const v = verts(g)
      expect(v.length, `${id} quads: 4 vertices each`).toBe((d.triangles / 2) * 4)
      for (const p of v) expect(Math.abs(p.y - (floor + 0.005)), `${id} 5 mm above the ground`).toBeLessThan(1e-4)
      const foot = map.boxes.filter((b) => b.min[1] < 0.2 && b.material !== 'water')
      for (const p of v) {
        for (const b of foot) {
          const near = p.x > b.min[0] - 0.3 + 1e-6 && p.x < b.max[0] + 0.3 - 1e-6 && p.z > b.min[2] - 0.3 + 1e-6 && p.z < b.max[2] + 0.3 - 1e-6
          expect(near, `${id} vertex (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) within 0.3 m of a footprint`).toBe(false)
        }
        for (const b of map.buildings ?? []) expect(p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1, `${id} vertex inside building ${b.id}`).toBe(false)
      }
    }
    // the atlas is drawn in code: a 1024 x 512 canvas, anisotropy 1, and the canvas received draw calls (no image is loaded)
    const rec = recordingCanvas()
    const atlas = makeAtlas(() => rec.canvas)
    expect(atlas).toBeInstanceOf(THREE.CanvasTexture)
    expect([rec.canvas.width, rec.canvas.height]).toEqual(ATLAS.size)
    expect(atlas.anisotropy).toBe(1)
    expect(rec.calls.fillRect, 'digits, solid and tyre tracks are rectangles').toBeGreaterThan(100)
    expect(rec.calls.arc, 'stains are soft blobs').toBe(78)
    expect(DECALS.maxTriangles).toBe(650)
  })

  it('the bay and lane text is digits only', () => {
    for (const [id, map] of MAPS) {
      const d = buildDecals(map, zonesOf(id)!, makeAtlas(() => recordingCanvas().canvas))
      expect(d.digits.length, `${id} bay numbers`).toBeGreaterThan(0)
      for (const text of d.digits) expect(text, `${id} bay number`).toMatch(/^[0-9]{1,2}$/)
      // the atlas holds seven-segment digits 0 to 9 and nothing that spells a word: ten digit cells
      expect(ATLAS.digit).toHaveLength(10)
    }
  })

  it('is deterministic: two builds give the same quads', () => {
    for (const [id, map] of MAPS) {
      const a = buildDecals(map, zonesOf(id)!, makeAtlas(() => recordingCanvas().canvas))
      const b = buildDecals(map, zonesOf(id)!, makeAtlas(() => recordingCanvas().canvas))
      expect(Array.from(a.mesh.geometry.getAttribute('position').array)).toEqual(Array.from(b.mesh.geometry.getAttribute('position').array))
    }
  })

  it('without a canvas (Node) the atlas is a 1 x 1 white texture with the same settings, so a scene still builds', () => {
    const t = makeAtlas(() => null)
    expect(t).toBeInstanceOf(THREE.DataTexture)
    expect([t.anisotropy, t.colorSpace]).toEqual([1, THREE.SRGBColorSpace])
  })
})
