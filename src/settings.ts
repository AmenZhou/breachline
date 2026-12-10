// Settings module with defaults (C2, BL-72). The settings UI and saving arrive in M5.

export interface Settings {
  sensitivity: number // 1.0 = 0.1 degrees per mouse pixel
  fov: number // horizontal degrees
  volume: number // percent
  reducedShake: boolean
}

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1.0, fov: 90, volume: 80, reducedShake: false }

export const FOV_RANGE = { min: 70, max: 110 } as const
export const SENSITIVITY_RANGE = { min: 0.1, max: 5.0 } as const
const DEG_PER_PIXEL = 0.1

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

export const clampFov = (fov: number): number => clamp(fov, FOV_RANGE.min, FOV_RANGE.max)

/** Radians of turn per mouse pixel at a sensitivity. */
export const radiansPerPixel = (sensitivity: number): number =>
  (clamp(sensitivity, SENSITIVITY_RANGE.min, SENSITIVITY_RANGE.max) * DEG_PER_PIXEL * Math.PI) / 180

/** Horizontal FOV while aimed: the setting divided by the gun's zoom (BL-76). The zoomed value is not clamped to the setting range. */
export const adsFov = (fov: number, zoom: number): number => clampFov(fov) / zoom

/** Widest aspect the horizontal FOV setting is measured at; a wider window keeps this vertical FOV and sees more at the sides (C3). */
const MAX_FOV_ASPECT = 16 / 9

/** Horizontal FOV in degrees (divided by an ADS `zoom`) to the vertical FOV three.js wants, from the aspect ratio (capped at 16:9). */
export function verticalFov(horizontalDeg: number, aspect: number, zoom = 1): number {
  const h = (adsFov(horizontalDeg, zoom) * Math.PI) / 180
  return (2 * Math.atan(Math.tan(h / 2) / Math.min(aspect, MAX_FOV_ASPECT)) * 180) / Math.PI
}
