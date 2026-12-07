import raw from '../../maps/saltworks.json'
import { type MapData, validateMap } from './map'

/** The bundled map, validated against the C8 schema. */
export const saltworks: MapData = validateMap(raw)
