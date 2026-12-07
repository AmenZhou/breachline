// The bundled maps (BL-97): static imports, no fetch.
import { longshore } from './longshore'
import type { MapData } from './map'
import { saltworks } from './saltworks'

export const MAP_IDS = ['saltworks', 'longshore'] as const
export type MapId = (typeof MAP_IDS)[number]

export const MAPS: Record<MapId, MapData> = { saltworks, longshore }

/** `?map=saltworks|longshore` (BL-97): anything else, or no parameter, gives Longshore. */
export function parseMapParam(search: string): MapId {
  const id = new URLSearchParams(search).get('map')
  return MAP_IDS.find((m) => m === id) ?? 'longshore'
}
