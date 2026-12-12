// Item 5, flush wall details: down-pipes, conduit, vents, AC panels, wall lamps and signs (invented numbers only), at most 5 cm proud of a wall, merged into
// the trim mesh (same draw call, same material, no shadow cast). A detail is placed only when (a) its volume touches no map box (the host wall's own
// face excluded), (b) every corner of its back plane lies inside a concrete box (so it never hangs over a doorway or a window), (c) it keeps 0.35 m clear
// of every doorway and glass box in the wall plane, and (d) it does not meet a stair run's clear volume. Deterministic (seeded).
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }
const OUT_MAX = 0.05

export const DRESS_RULES = { outMax: OUT_MAX, clearOpening: 0.35, backInset: 0.01, minHeightAboveFloor: 0.42, topClearOfCornice: 0.35 }

export function buildDressing(map, mapName) {
  const R = rng(mapName === 'longshore' ? 31 : 62)
  const boxes = map.boxes
  const conc = boxes.filter((b) => b.material === 'concrete')
  const openings = []
  for (const b of boxes) if (b.material === 'glass') openings.push({ min: b.min, max: b.max })
  for (const bd of map.buildings ?? []) for (const d of bd.doorways) openings.push({ min: [d.x0, 0, d.z0], max: [d.x1, 2.5, d.z1] })
  const flights = (map.buildings ?? []).flatMap((bd) => bd.flights.map((f) => ({ min: [f.x0, f.yBottom, f.z0], max: [f.x1, f.yTop + 1.8, f.z1] })))
  const pos = [], nor = [], col = [], idx = []
  const c = new THREE.Color()
  const counts = { pipe: 0, conduit: 0, vent: 0, ac: 0, lamp: 0, sign: 0, rejected: 0 }
  const placed = []

  const inConc = (x, y, z) => conc.some((b) => x > b.min[0] - 1e-4 && x < b.max[0] + 1e-4 && y > b.min[1] - 1e-4 && y < b.max[1] + 1e-4 && z > b.min[2] - 1e-4 && z < b.max[2] + 1e-4)
  const overlap = (lo, hi, o, pad = 0) => [0, 1, 2].every((k) => Math.min(hi[k], o.max[k] + pad) - Math.max(lo[k], o.min[k] - pad) > 1e-4)

  // a face: host box h, the axis a along the wall (0 = x, 2 = z), the thin axis t, the side s
  const faceOf = (h, side) => {
    const dx = h.max[0] - h.min[0], dz = h.max[2] - h.min[2]
    const a = dx >= dz ? 0 : 2
    const t = a === 0 ? 2 : 0
    return { a, t, side, plane: side > 0 ? h.max[t] : h.min[t], a0: h.min[a], a1: h.max[a], y1: h.max[1], y0: h.min[1] }
  }
  /** world AABB of a detail rect on a face: u0..u1 along, y0..y1, out o */
  const aabb = (f, u0, u1, y0, y1, o) => {
    const lo = [0, y0, 0], hi = [0, y1, 0]
    lo[f.a] = u0; hi[f.a] = u1
    if (f.side > 0) { lo[f.t] = f.plane + 0.002; hi[f.t] = f.plane + o } else { lo[f.t] = f.plane - o; hi[f.t] = f.plane - 0.002 }
    return { lo, hi }
  }
  const valid = (f, host, u0, u1, y0, y1, o) => {
    const { lo, hi } = aabb(f, u0, u1, y0, y1, o)
    if (u0 < f.a0 + 0.1 || u1 > f.a1 - 0.1) return false
    for (const b of boxes) if (b !== host && overlap(lo, hi, b)) return false
    for (const fl of flights) if (overlap(lo, hi, fl)) return false
    // the footprint on the face must be backed: the 4 corners just inside the wall plane lie in a concrete box
    const back = (u, y) => { const p = [0, y, 0]; p[f.a] = u; p[f.t] = f.plane - f.side * DRESS_RULES.backInset; return inConc(p[0], p[1], p[2]) }
    const um = (u0 + u1) / 2, ym = (y0 + y1) / 2
    for (const [u, y] of [[u0, y0], [u1, y0], [u0, y1], [u1, y1], [um, ym]]) if (!back(u, y)) return false
    // clear of openings in the wall plane (doorways, glass), including the frame bars
    const wide = { lo: lo.slice(), hi: hi.slice() }
    wide.lo[f.t] = f.plane - 0.6; wide.hi[f.t] = f.plane + 0.6
    for (const o of openings) if (overlap(wide.lo, wide.hi, o, DRESS_RULES.clearOpening)) return false
    return true
  }

  // ---- geometry writers ----
  const boxAt = (f, u0, u1, y0, y1, o0, o1, hex, shade = 1) => {
    // o0..o1: distance from the wall plane
    const lo = [0, y0, 0], hi = [0, y1, 0]
    lo[f.a] = u0; hi[f.a] = u1
    if (f.side > 0) { lo[f.t] = f.plane + o0; hi[f.t] = f.plane + o1 } else { lo[f.t] = f.plane - o1; hi[f.t] = f.plane - o0 }
    c.setHex(hex); c.multiplyScalar(shade)
    const F = [[[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]], [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]], [[0, -1, 0], [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]]], [[0, 0, 1], [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]]], [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]]]
    // the face against the wall is never seen: leave it out (10 triangles a box, not 12)
    const hidden = f.side > 0 ? [0, 0, 0] : [0, 0, 0]
    hidden[f.t] = -f.side
    for (const [n, vs] of F) {
      if (n[0] === hidden[0] && n[1] === hidden[1] && n[2] === hidden[2] && (hidden[0] || hidden[1] || hidden[2])) continue
      const base = pos.length / 3
      for (const v of vs) { pos.push(v[0] ? hi[0] : lo[0], v[1] ? hi[1] : lo[1], v[2] ? hi[2] : lo[2]); nor.push(...n); col.push(c.r, c.g, c.b) }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
  }
  /** a flat quad facing out of the wall, at distance o from the plane (a painted or printed mark) */
  const quadAt = (f, u0, u1, y0, y1, o, hex) => {
    c.setHex(hex)
    const base = pos.length / 3
    const n = [0, 0, 0]; n[f.t] = f.side
    const pts = [[u0, y0], [u1, y0], [u1, y1], [u0, y1]]
    const order = f.side * (f.a === 0 ? 1 : -1) > 0 ? pts : pts.slice().reverse()
    for (const [u, y] of order) { const p = [0, y, 0]; p[f.a] = u; p[f.t] = f.plane + f.side * o; pos.push(...p); nor.push(...n); col.push(c.r, c.g, c.b) }
    // wind so the front face looks out of the wall: counter-clockwise seen from outside
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const SEG = ['1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011']
  const digit = (f, u, y, w, h, d, o, hex) => {
    const t = w * 0.2
    const bits = SEG[d]
    // top, upper-left, upper-right, middle, lower-left, lower-right, bottom; the wall's u runs left to right for side*axis > 0, else reversed: mirror u so text reads correctly
    const flip = f.side * (f.a === 0 ? 1 : -1) < 0
    const U = (x0, x1) => (flip ? [u + w - x1, u + w - x0] : [u + x0, u + x1])
    const rects = [[0, w, h - t, h], [0, t, h / 2, h], [w - t, w, h / 2, h], [0, w, h / 2 - t / 2, h / 2 + t / 2], [0, t, 0, h / 2], [w - t, w, 0, h / 2], [0, w, 0, t]]
    rects.forEach((r, i) => { if (bits[i] === '1') { const [a, b] = U(r[0], r[1]); quadAt(f, a, b, y + r[2], y + r[3], o, hex) } })
  }

  const dressFace = (host, side) => {
    const f = faceOf(host, side)
    const len = f.a1 - f.a0
    const top = Math.min(f.y1 - DRESS_RULES.topClearOfCornice, 7.0)
    const place = (kind, u0, u1, y0, y1, o, draw) => {
      if (valid(f, host, u0, u1, y0, y1, o)) { draw(); counts[kind]++; placed.push({ kind, u0, u1, y0, y1, o, face: f }); return true }
      counts.rejected++
      return false
    }
    // down-pipes: one about every 7 m, from above the plinth to the cornice (the whole run must be backed)
    for (let u = f.a0 + 1.5 + R() * 6; u < f.a1 - 1.5; u += 11 + R() * 7) {
      const w = 0.09
      const y0 = DRESS_RULES.minHeightAboveFloor, y1 = Math.min(top, f.y0 + 5.2)
      if (y1 - y0 < 1.5) continue
      place('pipe', u, u + w, y0, y1, 0.045, () => {
        boxAt(f, u, u + w, y0, y1, 0.002, 0.045, 0x59615f)
        for (let y = y0 + 0.9; y < y1 - 0.3; y += 1.9) boxAt(f, u - 0.03, u + w + 0.03, y, y + 0.05, 0.002, 0.05, 0x3f4543)
      })
    }
    // conduit and cable runs: 1.5 to 4 m long, between 2.2 and 3.4 m
    const nCond = Math.floor(len / 16)
    for (let i = 0; i < nCond; i++) {
      const l = 1.5 + R() * 2.5
      const u = f.a0 + 0.6 + R() * Math.max(0.1, len - l - 1.2)
      const y = 2.2 + R() * 1.2
      place('conduit', u, u + l, y, y + 0.05, 0.045, () => {
        boxAt(f, u, u + l, y, y + 0.05, 0.002, 0.045, 0x2d3130)
      })
    }
    // vents and AC panels
    const nVent = Math.floor(len / 11)
    for (let i = 0; i < nVent; i++) {
      const ac = R() < 0.4
      const w = ac ? 0.8 : 0.5, h = ac ? 0.55 : 0.35
      const u = f.a0 + 0.6 + R() * Math.max(0.1, len - w - 1.2)
      const y = ac ? 2.2 + R() * 1.0 : 0.9 + R() * 2.2
      place(ac ? 'ac' : 'vent', u, u + w, y, y + h, ac ? 0.05 : 0.035, () => {
        boxAt(f, u, u + w, y, y + h, 0.002, ac ? 0.045 : 0.03, ac ? 0xaeb1ad : 0x474b49)
        const n = ac ? 4 : 3
        for (let k = 0; k < n; k++) {
          const yy = y + 0.07 + (k * (h - 0.14)) / n
          boxAt(f, u + 0.05, u + w - 0.05, yy, yy + (ac ? 0.025 : 0.02), ac ? 0.045 : 0.03, ac ? 0.05 : 0.035, ac ? 0x4a4e4c : 0x1d201f)
        }
      })
    }
    // wall lamps: a bracket and a small housing
    const nLamp = Math.floor(len / 16)
    for (let i = 0; i < nLamp; i++) {
      const u = f.a0 + 1 + R() * Math.max(0.1, len - 2)
      const y = 2.5 + R() * 0.6
      place('lamp', u, u + 0.2, y, y + 0.14, 0.05, () => {
        boxAt(f, u + 0.08, u + 0.12, y + 0.05, y + 0.09, 0.002, 0.03, 0x2b2e2d)
        boxAt(f, u, u + 0.2, y, y + 0.14, 0.03, 0.05, 0xcfcbbf)
      })
    }
  }

  for (const host of conc) {
    const dx = host.max[0] - host.min[0], dz = host.max[2] - host.min[2]
    if (Math.min(dx, dz) > 1.2 || Math.max(dx, dz) < 2.5 || host.max[1] - host.min[1] < 2.6 || host.min[1] > 0.1) continue
    dressFace(host, 1)
    dressFace(host, -1)
  }
  // signs beside the doorways (invented numbers): a plate and a numeral, both flat; one on each side of each doorway, on both wall faces
  const SW = 0.75, SH = 0.45
  for (const bd of map.buildings ?? []) {
    for (const d of bd.doorways) {
      const alongX = d.z1 - d.z0 < d.x1 - d.x0
      const a = alongX ? 0 : 2
      const lo = alongX ? d.x0 : d.z0, hi = alongX ? d.x1 : d.z1
      for (const u of [hi + 0.5 + R() * 0.3, lo - 0.5 - SW - R() * 0.3]) {
        const host = conc.find((b) => (alongX ? Math.abs(b.max[2] - d.z1) < 0.05 : Math.abs(b.max[0] - d.x1) < 0.05) && b.min[a] <= u && b.max[a] >= u + SW)
        if (!host) { counts.rejected++; continue }
        for (const side of [1, -1]) {
          const f = faceOf(host, side)
          const y = 1.7
          if (valid(f, host, u, u + SW, y, y + SH, 0.02)) {
            boxAt(f, u, u + SW, y, y + SH, 0.002, 0.02, [0x2f5d4a, 0xd5d2c4, 0x31363a][Math.floor(R() * 3)])
            digit(f, u + 0.12, y + 0.08, 0.2, 0.29, Math.floor(R() * 9) + 1, 0.0235, 0xe9e6d8)
            if (R() < 0.6) digit(f, u + 0.42, y + 0.08, 0.2, 0.29, Math.floor(R() * 10), 0.0235, 0xe9e6d8)
            counts.sign++
          } else counts.rejected++
        }
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  // the rule check the report quotes: the largest proud distance of any detail from its wall plane
  const maxOut = placed.reduce((m, p) => Math.max(m, p.o), 0)
  return { geometry: g, counts, placed: placed.length, tris: idx.length / 3, maxOut, merge: (trimGeo) => mergeGeometries([trimGeo, g], false) }
}
