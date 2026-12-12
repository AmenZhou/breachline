// BL-111: the ground zones of each map, a small render-only table. The ground is one mesh with one program; its shader reads this list (at most 6
// rectangles per map, `x0 z0 x1 z1`) and takes the asphalt, the worn concrete or, outside every rectangle, the cracked earth. Nothing here is in `map.boxes`
// or the sim. Source: specs/reference/battlefield-prototype/ground.js (`ZONES`).

/** `kind` 0 asphalt, 1 worn concrete apron. `r` is [x0, z0, x1, z1] in metres. */
export interface Zone {
  kind: 0 | 1
  r: [number, number, number, number]
}

export const MAX_ZONES = 6

export const ZONES: Record<string, Zone[]> = {
  longshore: [
    { kind: 1, r: [6, 1, 15, 89] }, // the quay apron
    { kind: 1, r: [15, 1, 119, 15] }, // north container yard
    { kind: 1, r: [15, 75, 119, 89] }, // south container yard
    { kind: 0, r: [15, 33, 119, 57] }, // the avenue
    { kind: 0, r: [37, 15, 49, 75] }, // cross street 1
    { kind: 0, r: [71, 15, 88, 75] }, // cross street 2
  ],
  saltworks: [
    { kind: 1, r: [6, 4, 40, 56] }, // the processing yard
    { kind: 1, r: [48, 4, 79, 56] }, // the stacking yard
    { kind: 0, r: [6, 26, 79, 34] }, // the haul road
    { kind: 0, r: [40, 4, 48, 56] }, // cross road
  ],
}

/** The footstep surface of each zone kind (BL-112): asphalt and worn concrete give the concrete steps, the cracked earth gives the earth steps. */
export const ZONE_STEPS = { asphalt: 'concrete', apron: 'concrete', earth: 'earth' } as const

/** The zones of a map by its id, or null for a map without a table (a test map): the ground is then the earth alone. */
export const zonesOf = (mapId: string): Zone[] | null => ZONES[mapId] ?? null

/** The zone kind at a point: 0 asphalt, 1 apron, -1 the earth (the last rectangle that holds the point wins, as in the shader). */
export function zoneAt(zones: Zone[], x: number, z: number): -1 | 0 | 1 {
  let k: -1 | 0 | 1 = -1
  for (const q of zones) if (x > q.r[0] && x < q.r[2] && z > q.r[1] && z < q.r[3]) k = q.kind
  return k
}
