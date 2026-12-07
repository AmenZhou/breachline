import { describe, expect, it } from 'vitest'
import { addEnemy, arena, sim } from '../testing/helpers'
import { launchMissile } from './missiles'

describe('missile against the spawn shield (BL-83, BL-84)', () => {
  it("a missile still bursts at a shielded actor's box and deals it no damage", () => {
    const s = sim(arena())
    const foe = addEnemy(s, 10) // box faces the player at z 40.3
    foe.protectedUntil = 1000
    launchMissile(s.state, s.state.player, [50, 1.2, 50], [0, 0, -1])
    s.tick(60)
    const boom = s.events.find((e) => e.type === 'explosion')!
    expect(boom.pos![2]).toBeGreaterThan(40.3)
    expect(boom.pos![2]).toBeLessThan(40.7) // at the box face, not beyond the actor
    expect(s.state.projectiles).toHaveLength(0)
    expect(foe.hp).toBe(100)
    expect(s.events.some((e) => e.type === 'hit' || e.type === 'kill')).toBe(false)
  })
})
