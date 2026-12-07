import { describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { scopeShown } from './selectors'
import { createState, equip } from './state'
import { ADS_ZOOM } from './tuning'

describe('scopeShown (BL-79)', () => {
  const aimed = (gun: string, adsT: number, ads = true) => {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    equip(state.player, gun, 'p10')
    state.player.ads = ads
    state.player.adsT = adsT
    return state
  }
  it('is false at the hip, false with the Kestrel, false below 0.95 x ADS_ZOOM, true at full zoom with the Longwatch', () => {
    expect(scopeShown(aimed('longwatch', 0, false), 1)).toBe(false) // hip
    expect(scopeShown(aimed('longwatch', 1, false), 1)).toBe(false) // adsT not yet fallen but ADS released
    expect(scopeShown(aimed('kestrel', 1), 1)).toBe(false) // not a scoped gun
    expect(scopeShown(aimed('longwatch', 0.9), 1)).toBe(false) // zoom 1 + 5 x 0.9 = 5.5 < 5.7
    expect(scopeShown(aimed('longwatch', 1), 1)).toBe(true)
    // the threshold is on the zoom divisor: 0.95 x 6 = 5.7, reached at adsT 0.94
    expect(scopeShown(aimed('longwatch', 0.94), 1)).toBe(true)
    expect(ADS_ZOOM.longwatch! * 0.95).toBeCloseTo(5.7, 12)
    // the Harrier (zoom 3) is a scoped gun too: threshold 0.95 x 3 = 2.85
    expect(scopeShown(aimed('harrier', 1), 1)).toBe(true)
    expect(scopeShown(aimed('harrier', 0.9), 1)).toBe(false) // zoom 1 + 2 x 0.9 = 2.8 < 2.85
    expect(scopeShown(aimed('longwatch', 1), 99)).toBe(false) // unknown actor
    const dead = aimed('longwatch', 1)
    dead.player.alive = false
    expect(scopeShown(dead, 1)).toBe(false) // a dead actor never shows the scope
  })
})
