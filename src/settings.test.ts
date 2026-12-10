import { describe, expect, it } from 'vitest'
import { ADS_ZOOM } from './sim/tuning'
import { DEFAULT_SETTINGS, adsFov, clampFov, radiansPerPixel, verticalFov } from './settings'

describe('settings (C2, BL-72)', () => {
  it('defaults: sensitivity 1.0, FOV 90, volume 80, reduced shake off', () => {
    expect(DEFAULT_SETTINGS).toEqual({ sensitivity: 1.0, fov: 90, volume: 80, reducedShake: false })
  })
  it('FOV below 70 or above 110 is clamped', () => {
    expect(clampFov(30)).toBe(70)
    expect(clampFov(200)).toBe(110)
    expect(clampFov(90)).toBe(90)
  })
  it('sensitivity scales look delta linearly; at 1.0, 10 px turn 1.0°', () => {
    expect((10 * radiansPerPixel(1.0) * 180) / Math.PI).toBeCloseTo(1.0, 9)
    expect(radiansPerPixel(2.0)).toBeCloseTo(2 * radiansPerPixel(1.0), 12)
  })
  it('a window wider than 16:9 keeps the 16:9 vertical FOV', () => {
    expect(verticalFov(90, 3840 / 992)).toBeCloseTo(verticalFov(90, 16 / 9), 9)
    expect(verticalFov(90, 21 / 9, 1.25)).toBeCloseTo(verticalFov(90, 16 / 9, 1.25), 9) // ADS zoom still applies
    expect(verticalFov(90, 4 / 3)).toBeCloseTo(73.74, 2) // narrower windows unchanged
  })

  it('horizontal FOV converts to the three.js vertical FOV from the aspect ratio', () => {
    expect(verticalFov(90, 1)).toBeCloseTo(90, 9)
    expect(verticalFov(90, 16 / 9)).toBeCloseTo(58.716, 2)
    expect(verticalFov(300, 1)).toBeCloseTo(110, 9) // clamped first
  })
  it('the default FOV is 90 and ADS FOV = FOV / zoom (BL-76); at FOV 90 the Longwatch ADS FOV is 15 and the Kestrel 45 (BL-78)', () => {
    expect(DEFAULT_SETTINGS.fov).toBe(90)
    expect(adsFov(DEFAULT_SETTINGS.fov, ADS_ZOOM.kestrel!)).toBeCloseTo(45, 12)
    expect(adsFov(DEFAULT_SETTINGS.fov, ADS_ZOOM.longwatch!)).toBeCloseTo(15, 12) // below the 70 setting range: not clamped
    expect(adsFov(300, 1)).toBe(110) // the setting itself is clamped before it is divided
    expect(verticalFov(90, 1, 3)).toBeCloseTo(30, 9)
    expect(verticalFov(90, 16 / 9, 1.25)).toBeCloseTo(verticalFov(72, 16 / 9), 9)
  })
})
