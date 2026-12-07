import raw from '../../maps/longshore.json'
import { type MapData, validateMap } from './map'

/** The bundled Longshore map (BL-92), validated against the C8 schema. */
export const longshore: MapData = validateMap(raw)
