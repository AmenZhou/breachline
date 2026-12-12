// CIE76 distance of each prototype colour from the two team colours (limit 20 lit, 16 in shade: the BL-102 proxy of the research, section 2.5)
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4) }
function lab(hex, m = 1) {
  const r = lin(((hex >> 16) & 255) * m), g = lin(((hex >> 8) & 255) * m), b = lin((hex & 255) * m)
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}
const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const teams = { Meridian: 0x5b8db8, Ashfall: 0xd9822b }
const cands = {
  'sand concrete (today)': 0xd8d0bf, 'cracked earth (today)': 0xd6c8a6,
  'brick wall': 0xb4614f, 'yellow plaster': 0xd8c08a, 'plaster+ (Saltworks perimeter)': 0xe9e3d0,
  'asphalt': 0x8c8780, 'worn concrete apron': 0xaaa59a,
  'perim container brick': 0xa8483a, 'perim container mustard': 0xc9a23c, 'perim container off-white': 0xd2cebf, 'perim container olive': 0x5d6b4a,
  'water deep (Longshore)': 0x1b4f58, 'water shallow (Longshore)': 0x2f7a78, 'lagoon deep (Saltworks)': 0x3a7a76, 'lagoon shallow (Saltworks)': 0x6aa59a,
  'lane paint yellow': 0xc7a828, 'tyre/oil dark': 0x202020,
  'skyline salt mound': 0xe4e2d8, 'skyline crane grey': 0xb4b8ba, 'skyline chimney red': 0x8a3a30,
}
for (const [n, h] of Object.entries(cands)) {
  const row = Object.entries(teams).map(([t, th]) => { const up = d(lab(h), lab(th)), sh = d(lab(h, 0.68), lab(th, 0.68)); return `${t} up ${up.toFixed(1)} shade ${sh.toFixed(1)} ${up >= 20 && sh >= 16 ? 'ok' : 'FAIL'}` }).join(' | ')
  console.log(n.padEnd(34), row)
}
