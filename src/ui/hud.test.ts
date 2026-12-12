// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saltworks } from '../map/saltworks'
import { crosshairGap } from '../sim/selectors'
import { createActor, createState, equip, type SimEvent, type SimState } from '../sim/state'
import { FEEDBACK } from '../sim/tuning'
import { sim } from '../testing/helpers'
import { FX } from '../render/fx'
import { arcAngle, createHud, type Hud } from './hud'

let state: SimState
let hud: Hud
const q = (test: string): HTMLElement => document.querySelector(`[data-test="${test}"]`) as HTMLElement
const arcs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-test="damage-arc"]')]
const ME = 1

beforeEach(() => {
  document.body.innerHTML = ''
  state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
  state.bots.push(createActor(2, 'B', [state.player.pos[0], 0, state.player.pos[2] + 10], 0)) // 10 m behind (south of) the player
  hud = createHud(document, saltworks)
})

const hit = (over: Partial<SimEvent> = {}): SimEvent => ({ type: 'hit', tick: 1, actorId: ME, targetId: 2, pos: [0, 1, 0], weapon: 'kestrel', zone: 'body', damage: 30, ...over })

describe('sound status (BL-112)', () => {
  it('the HUD shows the sound status word and follows a change', () => {
    expect(q('sound-status').textContent).toBe('Sound starting')
    for (const s of ['on', 'blocked', 'muted', 'starting']) {
      hud.setSound(s)
      expect(q('sound-status').textContent).toBe(`Sound ${s}`)
    }
    hud.update(state, [], 16)
    expect(q('sound-status').textContent).toBe('Sound starting') // an update leaves it alone
  })
})

describe('crosshair and ammo (BL-29)', () => {
  it('crosshair gap grows with the spread value', () => {
    hud.update(state, [], 16)
    const hip = Number(q('crosshair').dataset.gap)
    expect(hip).toBeCloseTo(crosshairGap(state), 9)
    state.player.adsT = 1
    hud.update(state, [], 16)
    const ads = Number(q('crosshair').dataset.gap)
    state.player.adsT = 0
    state.player.grounded = false
    hud.update(state, [], 16)
    const air = Number(q('crosshair').dataset.gap)
    expect(ads).toBeLessThan(hip)
    expect(air).toBeGreaterThan(hip)
    expect(q('crosshair-right').style.transform).toBe(`translate(${air}px,0px)`)
    expect(q('crosshair-top').style.transform).toBe(`translate(0px,${-air}px)`)
  })
  it('ammo text equals state().player.mag and shows no reserve', () => {
    hud.update(state, [], 16)
    expect(q('ammo').textContent).toBe(String(state.player.mag))
    state.player.mag = 7
    hud.update(state, [], 16)
    expect(q('ammo').textContent).toBe('7')
    expect(q('ammo').textContent).not.toMatch(/[/|]/)
  })
  it('with slot 2 or 3 in hand the ammo line shows the mag of that gun, not the stowed mags[slot] (BL-90)', () => {
    state.player.mags = [11, 22, 33] // stowed values that must never show for the slot in hand
    for (const [slot, mag] of [[1, 5], [2, 9]] as const) {
      state.player.slot = slot
      state.player.mag = mag
      hud.update(state, [], 16)
      expect(q('ammo').textContent).toBe(String(mag))
    }
  })
})

describe('hitmarker and kill marker (BL-25)', () => {
  it('hit event shows the hitmarker class; kill event shows the kill-X class', () => {
    hud.update(state, [], 16)
    expect(q('hitmarker').className).toBe('')
    hud.update(state, [hit()], 16)
    expect(q('hitmarker').className).toBe('hit')
    hud.update(state, [hit(), { type: 'kill', tick: 1, actorId: ME, targetId: 2, weapon: 'kestrel', zone: 'body' }], 16)
    expect(q('hitmarker').className).toBe('kill')
    expect(q('hitmarker').textContent).not.toBe('×')
  })
  it('the marker goes away after its time; a hit does not replace a kill marker that is showing', () => {
    hud.update(state, [hit()], 16)
    hud.update(state, [], FEEDBACK.hitmarker * 1000)
    expect(q('hitmarker').className).toBe('')
    hud.update(state, [{ type: 'kill', tick: 1, actorId: ME, targetId: 2, weapon: 'kestrel', zone: 'body' }], 16)
    hud.update(state, [hit()], 16)
    expect(q('hitmarker').className).toBe('kill')
  })
  it("only the player's own hits count: a hit by a bot on the player shows no marker", () => {
    hud.update(state, [hit({ actorId: 2, targetId: ME })], 16)
    expect(q('hitmarker').className).toBe('')
    hud.update(state, [hit({ targetId: undefined })], 16) // a bullet on a wall
    expect(q('hitmarker').className).toBe('')
  })
})

describe('muzzle flash (BL-27), the CSS flash with FX.enabled false (H6)', () => {
  beforeEach(() => {
    FX.enabled = false
    document.body.innerHTML = ''
    hud = createHud(document, saltworks)
  })
  afterEach(() => void (FX.enabled = true))
  const shot = (suppressed: boolean, actorId = ME): SimEvent => ({ type: 'shot', tick: 1, actorId, pos: [0, 1, 0], weapon: 'kestrel', suppressed })
  it('a shot event with suppressed true shows no muzzle flash; with suppressed false it does', () => {
    hud.update(state, [shot(true)], 1)
    expect(q('muzzle-flash').classList.contains('on')).toBe(false)
    hud.update(state, [shot(false)], 1)
    expect(q('muzzle-flash').classList.contains('on')).toBe(true)
  })
  it("the flash is short, and another actor's shot does not show it", () => {
    hud.update(state, [shot(false)], 1)
    hud.update(state, [], FEEDBACK.muzzleFlash * 1000)
    expect(q('muzzle-flash').classList.contains('on')).toBe(false)
    hud.update(state, [shot(false, 2)], 1)
    expect(q('muzzle-flash').classList.contains('on')).toBe(false)
  })
})

describe('damage direction arcs (BL-26)', () => {
  it('a hit from behind shows the arc at 180 degrees (+-15) relative to view', () => {
    hud.update(state, [hit({ actorId: 2, targetId: ME })], 16)
    expect(arcs().length).toBe(1)
    expect(Math.abs(Number(arcs()[0]!.dataset.angle) - 180)).toBeLessThanOrEqual(15)
  })
  it('the arc follows the view: after turning right by 90 degrees a source behind is on the right', () => {
    hud.update(state, [hit({ actorId: 2, targetId: ME })], 16)
    state.player.aimYaw = -Math.PI / 2 // turn right
    hud.update(state, [], 16)
    expect(Number(arcs()[0]!.dataset.angle)).toBeCloseTo(90, 6)
  })
  it('arcAngle: ahead 0, right 90, behind 180, left 270', () => {
    const p = { pos: [0, 0, 0] as [number, number, number], aimYaw: 0 }
    expect(arcAngle(p, [0, 0, -5])).toBeCloseTo(0, 9)
    expect(arcAngle(p, [5, 0, 0])).toBeCloseTo(90, 9)
    expect(arcAngle(p, [0, 0, 5])).toBeCloseTo(180, 9)
    expect(arcAngle(p, [-5, 0, 0])).toBeCloseTo(270, 9)
  })
  it('arcs fade out over 1.0 s and are removed', () => {
    hud.update(state, [hit({ actorId: 2, targetId: ME })], 0)
    expect(Number(arcs()[0]!.style.opacity)).toBe(1)
    hud.update(state, [], 500)
    expect(Number(arcs()[0]!.style.opacity)).toBeCloseTo(0.5, 9)
    hud.update(state, [], 500)
    expect(arcs().length).toBe(0)
  })
  it('eight pellets that hit the player in one tick from one source add one damage arc', () => {
    state.bots.push(createActor(3, 'B', [state.player.pos[0] + 10, 0, state.player.pos[2]], 0))
    const pellets = Array.from({ length: 8 }, () => hit({ actorId: 2, targetId: ME, weapon: 'breaker12' }))
    hud.update(state, pellets, 16)
    expect(arcs().length).toBe(1)
    hud.update(state, [...pellets, hit({ actorId: 3, targetId: ME, weapon: 'breaker12' })], 16) // a second shooter in the same tick makes a second arc
    expect(arcs().length).toBe(3)
  })
  it('a self-hit shows no arc; an explosion or shell hit (no zone) points to the blast position', () => {
    hud.update(state, [hit({ actorId: ME, targetId: ME })], 16)
    expect(arcs().length).toBe(0)
    const east: SimEvent = { type: 'hit', tick: 1, actorId: 2, targetId: ME, pos: [state.player.pos[0] + 8, 0, state.player.pos[2]], weapon: 'frag', damage: 50 }
    hud.update(state, [east], 16)
    expect(Number(arcs()[0]!.dataset.angle)).toBeCloseTo(90, 6)
  })
})

describe('match HUD (BL-46)', () => {
  const kill = (killer: number, victim: number): SimEvent => ({ type: 'kill', tick: 1, actorId: killer, targetId: victim, weapon: 'kestrel', zone: 'body' })
  const lines = (): string[] => [...document.querySelectorAll('[data-test="kill-line"]')].map((l) => l.textContent ?? '')
  const addBots = (): void => {
    state.bots.length = 0
    state.bots.push(createActor(2, 'A', [0, 0, 0], 0), createActor(3, 'B', [0, 0, 0], 0), createActor(4, 'B', [0, 0, 0], 0))
  }

  it('timer shows 10:00 at tick 0 and 9:59 at tick 60', () => {
    hud.update(state, [], 16)
    expect(q('timer').textContent).toBe('10:00')
    state.tick = 60
    state.timeLeft = 36000 - 60
    hud.update(state, [], 16)
    expect(q('timer').textContent).toBe('9:59')
    state.timeLeft = 59 * 60 + 1
    hud.update(state, [], 16)
    expect(q('timer').textContent).toBe('1:00')
    state.timeLeft = 0
    hud.update(state, [], 16)
    expect(q('timer').textContent).toBe('0:00')
  })
  it('the score shows both teams', () => {
    state.score = { A: 12, B: 7 }
    hud.update(state, [], 16)
    expect(q('score').textContent).toBe('12 – 7')
  })
  it('a kill event adds a kill-feed line naming killer and victim (the player is "You")', () => {
    addBots()
    hud.update(state, [kill(ME, 3), kill(4, 2)], 16)
    expect(lines()).toEqual(['You ▸ Ashfall-1 [Kestrel]', 'Ashfall-2 ▸ Meridian-2 [Kestrel]'])
    hud.update(state, [kill(2, ME)], 16)
    expect(lines()[2]).toBe('Meridian-2 ▸ You [Kestrel]')
  })
  it('the kill feed shows "Bodyguard fell with you" for a link death', () => {
    addBots()
    state.bots[0]!.guardOf = ME
    hud.update(state, [{ type: 'kill', tick: 1, targetId: 2, weapon: 'link' }], 16)
    expect(lines()).toEqual(['Bodyguard fell with you'])
    hud.update(state, [kill(3, 2)], 16)
    expect(lines()[1]).toBe('Ashfall-1 ▸ Bodyguard [Kestrel]') // his own death is an ordinary kill line
  })
  it('a kill-feed line reads "killer ▸ victim [Gun name]" with the display name of the weapon; frag, barrage and wasp show the capitalised id; a self-kill reads "victim died"', () => {
    addBots()
    const by = (weapon: string): SimEvent => ({ ...kill(ME, 3), weapon })
    hud.update(state, [by('breaker12'), by('p10'), by('frag'), by('barrage'), by('wasp')], 16)
    expect(lines()).toEqual(['You ▸ Ashfall-1 [Breaker-12]', 'You ▸ Ashfall-1 [P-10]', 'You ▸ Ashfall-1 [Frag]', 'You ▸ Ashfall-1 [Barrage]', 'You ▸ Ashfall-1 [Wasp]'])
    hud.update(state, [{ ...kill(3, 3), weapon: 'harrier' }], 16)
    expect(lines().slice(-1)).toEqual(['Ashfall-1 died'])
  })
  it('the kill feed line of a kill with each new gun shows its display name', () => {
    addBots()
    const names: [string, string][] = [['harrier', 'Harrier'], ['gannet', 'Gannet'], ['wren', 'Wren'], ['petrel', 'Petrel'], ['hailstone', 'Hailstone']]
    for (const [id, name] of names) {
      document.querySelectorAll('[data-test="kill-line"]').forEach((l) => l.remove())
      hud.update(state, [{ ...kill(ME, 3), weapon: id }], 16)
      expect(lines()).toEqual([`You ▸ Ashfall-1 [${name}]`])
    }
  })
  it('a self-kill reads as a death', () => {
    addBots()
    hud.update(state, [kill(3, 3)], 16)
    expect(lines()).toEqual(['Ashfall-1 died'])
  })
  it('the feed keeps the last 5 kills', () => {
    addBots()
    hud.update(state, [kill(ME, 3), kill(ME, 4), kill(2, 3), kill(2, 4), kill(3, 2), kill(4, ME)], 16)
    expect(lines()).toEqual(['You ▸ Ashfall-2 [Kestrel]', 'Meridian-2 ▸ Ashfall-1 [Kestrel]', 'Meridian-2 ▸ Ashfall-2 [Kestrel]', 'Ashfall-1 ▸ Meridian-2 [Kestrel]', 'Ashfall-2 ▸ You [Kestrel]'])
  })
  it('each line fades and is gone after 5 s', () => {
    addBots()
    hud.update(state, [kill(ME, 3)], 0)
    hud.update(state, [], 3900)
    expect(document.querySelector<HTMLElement>('[data-test="kill-line"]')!.style.opacity).toBe('1')
    hud.update(state, [], 600) // 4.5 s
    expect(Number(document.querySelector<HTMLElement>('[data-test="kill-line"]')!.style.opacity)).toBeCloseTo(0.5, 5)
    hud.update(state, [], 500) // 5.0 s
    expect(lines()).toEqual([])
  })
  it('a kill by the player still shows the kill marker and adds a line', () => {
    addBots()
    hud.update(state, [kill(ME, 3)], 16)
    expect(q('hitmarker').className).toBe('kill')
    expect(lines()).toHaveLength(1)
  })
})

describe('scoreboard (BL-47)', () => {
  const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-test="score-row"]')]
  const fullTeams = (): void => {
    state.bots.length = 0
    for (let i = 0; i < 5; i++) state.bots.push(createActor(2 + i, 'A', [0, 0, 0], 0))
    for (let i = 0; i < 6; i++) state.bots.push(createActor(7 + i, 'B', [0, 0, 0], 0))
  }
  it('is hidden until opened and has the data-test name screen-scoreboard', () => {
    hud.update(state, [], 16)
    expect(q('screen-scoreboard').style.display).toBe('none')
    hud.setScoreboard(true)
    expect(q('screen-scoreboard').style.display).toBe('block')
    hud.setScoreboard(false)
    expect(q('screen-scoreboard').style.display).toBe('none')
  })
  it('has 12 rows; the player row is marked', () => {
    fullTeams()
    hud.setScoreboard(true)
    hud.update(state, [], 16)
    expect(rows()).toHaveLength(12)
    const mine = rows().filter((r) => r.dataset.me === 'true')
    expect(mine).toHaveLength(1)
    expect(mine[0]!.textContent).toContain('You')
  })
  it('values equal match state', () => {
    fullTeams()
    state.player.kills = 4
    state.player.deaths = 2
    state.player.assists = 1
    state.bots[6]!.kills = 9
    state.bots[6]!.deaths = 3
    state.bots[6]!.assists = 5
    hud.setScoreboard(true)
    hud.update(state, [], 16)
    const cells = (r: HTMLElement): string[] => [...r.querySelectorAll('span')].map((c) => c.textContent ?? '')
    const byName = new Map(rows().map((r) => [cells(r)[0]!, cells(r)]))
    expect(byName.get('You')).toEqual(['You', '4', '2', '1'])
    expect(byName.get('Ashfall-2')).toEqual(['Ashfall-2', '9', '3', '5'])
    expect(byName.get('Meridian-6')).toEqual(['Meridian-6', '0', '0', '0'])
  })
  it('an open scoreboard follows the state on the next update', () => {
    fullTeams()
    hud.setScoreboard(true)
    hud.update(state, [], 16)
    state.player.kills = 3
    hud.update(state, [], 16)
    expect(rows().find((r) => r.dataset.me)!.textContent).toContain('3')
  })
})

describe('end-of-match screen (BL-48)', () => {
  it('is hidden while the match is live', () => {
    hud.update(state, [], 16)
    expect(q('screen-end').style.display).toBe('none')
  })
  it('the end screen shows the result and the final score', () => {
    state.phase = 'ended'
    state.score = { A: 50, B: 31 }
    hud.update(state, [], 16)
    expect(q('screen-end').style.display).toBe('flex')
    expect(q('end-result').textContent).toBe('Victory')
    expect(q('end-score').textContent).toBe('50 – 31')
    state.score = { A: 12, B: 12 }
    hud.update(state, [], 16)
    expect(q('end-result').textContent).toBe('Draw')
    state.score = { A: 2, B: 9 }
    hud.update(state, [], 16)
    expect(q('end-result').textContent).toBe('Defeat')
    expect(q('screen-end').dataset.result).toBe('loss')
  })
  it('end-continue calls the continue handler', () => {
    document.body.innerHTML = ''
    let n = 0
    createHud(document, saltworks, document.body, () => n++)
    q('end-continue').click()
    expect(n).toBe(1)
  })
})

describe('health bar (BL-77)', () => {
  const FRAME = 1000 / 60
  const width = (): number => parseFloat(q('health-bar').style.width)
  const has = (cls: string): boolean => q('health-bar').classList.contains(cls)
  /** A hit of `damage` taken now: the sim's own fields, so regeneration runs by the real step (BL-21). */
  const hurt = (s: ReturnType<typeof sim>, damage: number): void => {
    s.state.player.hp -= damage
    s.state.player.lastDamageTick = s.state.tick
  }
  /** One sim tick, then one HUD update of one frame. */
  const tickHud = (s: ReturnType<typeof sim>, n = 1): void => {
    for (let i = 0; i < n; i++) {
      s.tick(1)
      hud.update(s.state, [], FRAME)
    }
  }
  const world = (): ReturnType<typeof sim> => {
    const s = sim(saltworks)
    hud.update(s.state, [], FRAME)
    return s
  }

  it('the health bar shows 100 at the start, with the fill at full width (100, +-0.01, numeric)', () => {
    world()
    expect(q('health-value').textContent).toBe('100')
    expect(Math.abs(width() - 100)).toBeLessThanOrEqual(0.01)
    expect(has('health-damage') || has('health-regen') || has('health-low')).toBe(false)
  })
  it('after a hit of 40 the health value is 60, the fill is 60% wide and health-damage is set; the class is cleared after 18 updates of dtMs 1000/60 (+-1)', () => {
    const s = world()
    hurt(s, 40)
    hud.update(s.state, [], FRAME)
    expect(q('health-value').textContent).toBe('60')
    expect(Math.abs(width() - 60)).toBeLessThanOrEqual(0.01)
    expect(has('health-damage')).toBe(true)
    for (let i = 0; i < 17; i++) hud.update(s.state, [], FRAME)
    expect(has('health-damage')).toBe(true)
    for (let i = 0; i < 2; i++) hud.update(s.state, [], FRAME) // 19 updates after the one that saw the hit
    expect(has('health-damage')).toBe(false)
  })
  it('239 ticks after the hit the value is still 60 and health-regen is not set; at 240 ticks it is 61 (60.83), the fill is 60.83% wide and health-regen is set', () => {
    const s = world()
    hurt(s, 40)
    tickHud(s, 239)
    expect(q('health-value').textContent).toBe('60')
    expect(has('health-regen')).toBe(false)
    tickHud(s)
    expect(q('health-value').textContent).toBe('61')
    expect(Math.abs(width() - 60.83)).toBeLessThanOrEqual(0.01)
    expect(has('health-regen')).toBe(true)
  })
  it('the value reaches 100 at 287 ticks after the hit (+-1), and health-regen is cleared 18 updates of dtMs 1000/60 (+-1) after the last rise', () => {
    const s = world()
    hurt(s, 40)
    let full = 0
    for (let t = 1; t <= 400 && full === 0; t++) {
      tickHud(s)
      if (q('health-value').textContent === '100' && s.state.player.hp >= 100) full = t
    }
    expect(Math.abs(full - 287)).toBeLessThanOrEqual(1)
    expect(has('health-regen')).toBe(true)
    for (let i = 0; i < 17; i++) hud.update(s.state, [], FRAME)
    expect(has('health-regen')).toBe(true)
    for (let i = 0; i < 2; i++) hud.update(s.state, [], FRAME)
    expect(has('health-regen')).toBe(false)
  })
  it('a hit during regeneration sets health-damage and clears health-regen', () => {
    const s = world()
    hurt(s, 40)
    tickHud(s, 250)
    expect(has('health-regen')).toBe(true)
    hurt(s, 10)
    hud.update(s.state, [], FRAME)
    expect(has('health-damage')).toBe(true)
    expect(has('health-regen')).toBe(false)
  })
  it('health under 35 sets health-low; 35 does not', () => {
    const s = world()
    s.state.player.hp = 35
    hud.update(s.state, [], FRAME)
    expect(has('health-low')).toBe(false)
    s.state.player.hp = 34
    hud.update(s.state, [], FRAME)
    expect(has('health-low')).toBe(true)
  })
  it('health is compared unrounded (BL-77): 34.6 sets health-low; 35.0 and 35.4 do not', () => {
    const s = world()
    s.state.player.hp = 34.6
    hud.update(s.state, [], FRAME)
    expect(has('health-low')).toBe(true)
    for (const hp of [35, 35.4]) {
      s.state.player.hp = hp
      hud.update(s.state, [], FRAME)
      expect(has('health-low')).toBe(false)
    }
  })
  it('a dead player shows 0; after respawn (hp 0 to 100) it shows 100 with neither health-regen nor health-damage set, because the regen cue needs a rise while the player stays alive', () => {
    const s = world()
    s.state.player.hp = 0
    s.state.player.alive = false
    hud.update(s.state, [], FRAME)
    expect(q('health-value').textContent).toBe('Dead') // the 0 is shown as Dead since the 2026-12-09 decision
    expect(width()).toBe(0)
    for (let i = 0; i < 30; i++) hud.update(s.state, [], FRAME) // the death cue is over
    s.state.player.hp = 100
    s.state.player.alive = true
    hud.update(s.state, [], FRAME)
    expect(q('health-value').textContent).toBe('100')
    expect(has('health-regen')).toBe(false)
    expect(has('health-damage')).toBe(false)
  })
  /** The frame's border as the style holds it, with the colour in any notation reduced to lower-case hex. */
  const frameBorder = (): string => {
    const b = q('health').style.border.toLowerCase()
    return b.includes('rgb(224, 160, 48)') ? b.replace('rgb(224, 160, 48)', '#e0a030') : b
  }
  it("a dead player's health bar carries health-dead, keeps its frame visible, shows the text Dead and a 0% fill; after respawn health-dead is removed and the text is 100", () => {
    const s = world()
    expect(has('health-dead')).toBe(false)
    s.state.player.hp = 0
    s.state.player.alive = false
    hud.update(s.state, [], FRAME)
    expect(has('health-dead')).toBe(true)
    expect(q('health').style.display).not.toBe('none')
    expect(frameBorder()).toContain('2px')
    expect(frameBorder()).toContain('#e0a030')
    expect(q('health-value').textContent).toBe('Dead')
    expect(Math.abs(width())).toBeLessThanOrEqual(0.01)
    s.state.player.hp = 100
    s.state.player.alive = true
    hud.update(s.state, [], FRAME)
    expect(has('health-dead')).toBe(false)
    expect(q('health-value').textContent).toBe('100')
  })
  it('a NaN or undefined hp shows 0 or Dead with a numeric fill between 0 and 100, never the text NaN', () => {
    const s = world()
    for (const bad of [NaN, undefined, Infinity] as unknown as number[]) {
      s.state.player.hp = bad
      hud.update(s.state, [], FRAME)
      expect(['0', 'Dead']).toContain(q('health-value').textContent)
      expect(width()).toBeGreaterThanOrEqual(0)
      expect(width()).toBeLessThanOrEqual(100)
    }
  })
  it('the health bar never goes blank: in every state of a scripted match (full, hit, regen, low, dead, respawn) the fill is a percent from 0 to 100, the text is a whole number or Dead, and the frame has display block', () => {
    const s = world()
    const steps: [string, () => void][] = [
      ['full', () => {}],
      ['hit', () => hurt(s, 40)],
      ['regen', () => tickHud(s, 250)],
      ['low', () => { s.state.player.hp = 20 }],
      ['dead', () => { s.state.player.hp = 0; s.state.player.alive = false }],
      ['respawn', () => { s.state.player.hp = 100; s.state.player.alive = true }],
    ]
    for (const [name, act] of steps) {
      act()
      hud.update(s.state, [], FRAME)
      const text = q('health-value').textContent ?? ''
      expect(width(), name).toBeGreaterThanOrEqual(0)
      expect(width(), name).toBeLessThanOrEqual(100)
      expect(text === 'Dead' || /^\d+$/.test(text), `${name}: text ${text}`).toBe(true)
      const frame = q('health')
      expect(frame.ownerDocument.defaultView!.getComputedStyle(frame).display, name).toBe('block')
      if (name === 'dead') expect(text).toBe('Dead')
    }
  })
  it('a new match (tick 0, hp 100) after one that ended at 40 hp does not flash health-regen', () => {
    const s = world()
    s.state.player.hp = 40
    hud.update(s.state, [], FRAME)
    const next = sim(saltworks)
    hud.update(next.state, [], FRAME)
    expect(q('health-value').textContent).toBe('100')
    expect(has('health-regen')).toBe(false)
    expect(has('health-damage')).toBe(false)
  })
})

describe('slot labels (BL-90)', () => {
  const active = (): string[] => [1, 2, 3].filter((n) => q(`slot-${n}`).classList.contains('slot-active')).map(String)
  it('the three slot labels show the gun names and exactly one has slot-active, the one in hand', () => {
    hud.update(state, [], 16)
    expect([1, 2, 3].map((n) => q(`slot-${n}`).textContent)).toEqual(['1 Kestrel', '2 Hornet', '3 P-10'])
    expect(active()).toEqual(['1'])
    const s = sim(saltworks)
    s.tick(1, { buttons: ['weapon3'] })
    hud.update(s.state, [], 16)
    expect(active()).toEqual(['3'])
    s.tick(1, {})
    s.tick(1, { buttons: ['weapon2'] })
    hud.update(s.state, [], 16)
    expect(active()).toEqual(['2'])
  })
  it('a slot with no gun shows no name', () => {
    equip(state.player, 'kestrel', 'p10')
    hud.update(state, [], 16)
    expect(q('slot-2').textContent).toBe('')
    expect(q('slot-3').textContent).toBe('3 P-10')
  })
})

describe('scope overlay (BL-79)', () => {
  const display = (test: string): string => q(test).style.display
  const aimed = (gun: string, adsT: number, ads = true): SimState => {
    const s = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    equip(s.player, gun, 'p10')
    s.player.ads = ads
    s.player.adsT = adsT
    return s
  }

  it('the scope overlay is shown with the Longwatch at full ADS zoom (data-test="scope")', () => {
    hud.update(aimed('longwatch', 1), [], 16)
    expect(display('scope')).toBe('block')
  })
  it('the scope overlay follows the Harrier too: shown at full zoom, hidden at adsT 0.9', () => {
    hud.update(aimed('harrier', 1), [], 16)
    expect(display('scope')).toBe('block')
    hud.update(aimed('harrier', 0.9), [], 16)
    expect(display('scope')).toBe('none')
  })
  it("the scope overlay is not shown at hip, with the Kestrel, or while adsZoom is below 0.95 x the gun's ADS_ZOOM", () => {
    hud.update(aimed('longwatch', 0, false), [], 16)
    expect(display('scope')).toBe('none')
    hud.update(aimed('kestrel', 1), [], 16)
    expect(display('scope')).toBe('none')
    hud.update(aimed('longwatch', 0.9), [], 16)
    expect(display('scope')).toBe('none')
  })
  it('the scope overlay hides the crosshair and both return when ADS ends', () => {
    hud.update(aimed('longwatch', 1), [], 16)
    expect(display('crosshair')).toBe('none')
    hud.update(aimed('longwatch', 0, false), [], 16)
    expect(display('scope')).toBe('none')
    expect(display('crosshair')).toBe('block')
  })
  it('a reload while aimed with the Longwatch hides the scope', () => {
    const s = sim(saltworks)
    equip(s.state.player, 'longwatch', 'p10')
    s.state.player.mag = 3
    s.tick(60, { buttons: ['ads'] })
    hud.update(s.state, [], 16)
    expect(display('scope')).toBe('block')
    s.tick(1, { buttons: ['ads', 'reload'] })
    hud.update(s.state, [], 16)
    expect(s.state.player.reloading).toBe(true)
    expect(display('scope')).toBe('none')
    expect(display('crosshair')).toBe('block')
  })
})

describe('map box and radar (BL-95, BL-96)', () => {
  const style = (test: string): CSSStyleDeclaration => q(test).style
  const texts = (state: SimState): string[] => {
    // happy-dom has no canvas: a recording stand-in for the 2D context
    const drawn: string[] = []
    const ctx = new Proxy({}, { get: (_t, name) => (name === 'fillText' ? (t: string) => drawn.push(t) : () => {}), set: () => true })
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    document.body.innerHTML = ''
    createHud(document, saltworks).update(state, [], 16)
    spy.mockRestore()
    return drawn
  }

  /** Paints one frame and returns the 2D calls of the map box and the radar, in order; `['fillStyle', value]` records a colour set. */
  const paint = (state: SimState): { mapbox: unknown[][]; radar: unknown[][] } => {
    const log = { mapbox: [] as unknown[][], radar: [] as unknown[][] }
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const calls = log[this.dataset.test as 'mapbox' | 'radar'] ?? []
      return new Proxy({}, { get: (_t, name) => (...args: unknown[]) => calls.push([name, ...args]), set: (_t, name, value) => !!calls.push([name, value]) }) as unknown as CanvasRenderingContext2D
    } as never)
    document.body.innerHTML = ''
    createHud(document, saltworks).update(state, [], 16)
    spy.mockRestore()
    return log
  }

  it('the map box has north up, a self arrow along the yaw and team colours', () => {
    const { min, max } = saltworks.bounds
    const k = Math.min(240 / (max[0] - min[0]), 180 / (max[2] - min[2])) // MAPBOX_W x MAPBOX_H canvas pixels
    state.phase = 'live'
    const me = state.player
    me.pos = [min[0] + 20, 0, min[2] + 5]
    me.yaw = 0
    state.bots.length = 0
    state.bots.push(createActor(3, 'A', [min[0] + 20, 0, min[2] + 30], 0)) // 25 m south of the player
    const north = paint(state).mapbox
    const [tx, ty] = north.find((c) => c[0] === 'moveTo')!.slice(1) as number[]
    expect(tx).toBeCloseTo(20 * k, 6) // x east
    expect(ty).toBeCloseTo(5 * k - 7, 6) // facing north (-z): the tip is above the centre, and a player near the north edge is near the top
    me.yaw = -Math.PI / 2 // facing east (+x)
    const [ex, ey] = paint(state).mapbox.find((c) => c[0] === 'moveTo')!.slice(1) as number[]
    expect(ex).toBeCloseTo(20 * k + 7, 6)
    expect(ey).toBeCloseTo(5 * k, 6)
    // the mate is a blue dot below (south of) the player: the first arc after the colour is set
    const colours = north.filter((c) => c[0] === 'fillStyle').map((c) => c[1])
    expect(colours).toContain('#3d8bff')
    const arc = north.find((c) => c[0] === 'arc' && c[3] === 3)!
    expect(arc[2] as number).toBeCloseTo(30 * k, 6) // z 30 m from the north edge: lower on the canvas than the player's 5 m
  })
  it('the radar draws an enemy straight ahead above its centre', () => {
    state.phase = 'live'
    state.player.yaw = 0
    state.player.weapon = 'longwatch' // 80 m
    state.player.pos = [saltworks.bounds.min[0] + 40, 0, saltworks.bounds.min[2] + 40]
    state.echoUntilTick.A = 100
    state.bots.length = 0
    state.bots.push(createActor(2, 'B', [state.player.pos[0], 0, state.player.pos[2] - 20], 0)) // 20 m ahead (north)
    const calls = paint(state).radar
    const c = 85 // RADAR_PX / 2, from the style 170 px
    const dot = calls.filter((x) => x[0] === 'arc')[1]! // arc 0 is the clip circle
    expect(dot[1] as number).toBeCloseTo(c, 6)
    expect(dot[2] as number).toBeCloseTo(c - (20 / 80) * c, 6)
  })
  it('the HUD has a mapbox with style left:24px; top:12px; width:240px; height:180px while the phase is live or paused', () => {
    for (const phase of ['live', 'paused'] as const) {
      state.phase = phase
      hud.update(state, [], 16)
      expect(style('mapbox').cssText).toContain('left: 24px')
      expect(style('mapbox').cssText).toContain('top: 12px')
      expect(style('mapbox').cssText).toContain('width: 240px')
      expect(style('mapbox').cssText).toContain('height: 180px')
      expect(style('mapbox').display).toBe('block')
    }
  })
  it('the HUD has a radar (data-test radar) with style right:24px; top:160px; width:170px; height:170px, which does not cover the kill feed', () => {
    hud.update(state, [], 16)
    const s = style('radar')
    expect([s.right, s.top, s.width, s.height]).toEqual(['24px', '160px', '170px', '170px'])
    expect(s.display).toBe('block')
    // the kill feed is at top 12 px with 5 lines of 18 px = 102 px: it ends above 160 px
    expect(12 + 5 * 18).toBeLessThan(160)
  })
  it('map box and radar are hidden outside live and paused', () => {
    for (const phase of ['menu', 'loadout', 'ended'] as const) {
      state.phase = phase
      hud.update(state, [], 16)
      expect(style('mapbox').display).toBe('none')
      expect(style('radar').display).toBe('none')
      expect(style('mapbox-floor').display).toBe('none')
      expect(q('mapbox')).not.toBeNull() // the node is kept
    }
  })
  it('the radar node is kept with display none while the player is dead', () => {
    state.player.alive = false
    hud.update(state, [], 16)
    expect(q('radar')).not.toBeNull()
    expect(style('radar').display).toBe('none')
    expect(style('mapbox').display).toBe('block') // the map box stays
  })
  it('the map box has a mapbox-floor text element that reads "Floor N" for the player\'s floor', () => {
    hud.update(state, [], 16)
    expect(q('mapbox-floor').textContent).toBe('Floor 1')
    state.player.pos = [state.player.pos[0], 3.6, state.player.pos[2]]
    hud.update(state, [], 16)
    expect(q('mapbox-floor').textContent).toBe('Floor 2')
  })
  it('the map box canvas attributes are 240 by 180 and equal its CSS width and height', () => {
    const c = q('mapbox') as HTMLCanvasElement
    expect([c.width, c.height]).toEqual([240, 180])
    expect([c.style.width, c.style.height]).toEqual(['240px', '180px'])
  })
  it("a map with bounds from (10, 5) to (110, 55) and a 2:1 aspect is drawn letterboxed: every filled pixel of the base layer lies inside 0..240 by 0..180 and a box at the map's min corner is drawn at (0, 0)", () => {
    const map = {
      ...saltworks,
      bounds: { min: [10, 0, 5], max: [110, 10, 55] },
      boxes: [
        { min: [10, 0, 5], max: [20, 3, 15], material: 'concrete' },
        { min: [100, 0, 45], max: [110, 3, 55], material: 'concrete' },
      ],
      capturePoints: [],
    } as unknown as typeof saltworks
    const rects: number[][] = []
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const base = !this.dataset.test // the base layer is the canvas the HUD makes without a data-test
      return new Proxy({}, { get: (_t, name) => (...args: number[]) => (base && name === 'fillRect' ? rects.push(args) : 0), set: () => true }) as unknown as CanvasRenderingContext2D
    } as never)
    document.body.innerHTML = ''
    state.phase = 'live'
    createHud(document, map).update(state, [], 16)
    spy.mockRestore()
    expect(rects.length).toBe(3) // the ground and the two boxes
    for (const [x, y, w, h] of rects) {
      expect(x!).toBeGreaterThanOrEqual(0)
      expect(y!).toBeGreaterThanOrEqual(0)
      expect(x! + w!).toBeLessThanOrEqual(240 + 1e-9)
      expect(y! + h!).toBeLessThanOrEqual(180 + 1e-9)
    }
    expect(rects[1]!.slice(0, 2)).toEqual([0, 0]) // the box at the min corner
    expect(rects[2]![0]! + rects[2]![2]!).toBeCloseTo(240, 6) // the far box ends at the box edge: k = 2.4
    expect(rects[2]![1]! + rects[2]![3]!).toBeCloseTo(120, 6)
  })
  it('the map box draws the capture points from map.capturePoints in Control only, and its node is kept with display none when hidden', () => {
    expect(saltworks.capturePoints.length).toBeGreaterThan(0)
    state.mode = 'tdm'
    expect(texts(state)).not.toContain('A')
    state.mode = 'control'
    expect(texts(state)).toEqual(expect.arrayContaining(saltworks.capturePoints.map((p) => p.id)))
    state.phase = 'menu'
    document.body.innerHTML = ''
    createHud(document, saltworks).update(state, [], 16)
    expect(q('mapbox').style.display).toBe('none')
  })
})

describe('damage vignette and corner darkening (BL-116 C7)', () => {
  const alpha = (): number => Number(q('damage-vignette').dataset.alpha)
  it('the static corner darkening is a CSS radial-gradient on #app whose darkest alpha is 0.08 to 0.12, with no CSS filter on the canvas or on #app', () => {
    const style = document.querySelector('style[data-test="corner-darkening"]')!
    expect(style).toBeTruthy()
    const css = style.textContent!
    expect(css).toMatch(/^#app::after\{/)
    expect(css).toContain('radial-gradient')
    const alphas = [...css.matchAll(/rgba\(0,0,0,([\d.]+)\)/g)].map((m) => Number(m[1]))
    expect(Math.max(...alphas)).toBeGreaterThanOrEqual(0.08)
    expect(Math.max(...alphas)).toBeLessThanOrEqual(0.12)
    expect(css).not.toMatch(/filter/i)
    const app = document.createElement('div')
    app.id = 'app'
    const canvas = document.createElement('canvas')
    app.appendChild(canvas)
    document.body.appendChild(app)
    expect(app.style.filter).toBe('')
    expect(canvas.style.filter).toBe('')
    for (const c of document.querySelectorAll('canvas')) expect((c as HTMLElement).style.filter).toBe('')
    expect(q('hud').style.cssText).not.toMatch(/filter/i)
  })

  it('a hit on the player shows the red vignette and under 35 hp it stays faint; the canvas has no CSS filter', () => {
    hud.update(state, [], 16)
    expect(alpha()).toBe(0)
    hud.update(state, [hit({ actorId: 2, targetId: ME, zone: 'body' })], 16)
    expect(alpha()).toBeGreaterThan(0.4) // a hit lights the edge up
    expect(q('damage-vignette').style.background).toContain('radial-gradient')
    expect(q('damage-vignette').style.background).toContain('224,32,32')
    for (let i = 0; i < 40; i++) hud.update(state, [], 16)
    expect(alpha()).toBe(0) // and it goes out again at full health
    // 35 hp is not low; 34 is
    state.player.hp = 35
    for (let i = 0; i < 70; i++) hud.update(state, [], 16)
    expect(alpha()).toBe(0)
    state.player.hp = 34
    const samples: number[] = []
    for (let i = 0; i < 400; i++) {
      hud.update(state, [], 10)
      samples.push(alpha())
    }
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(0.15 - 1e-9)
    expect(Math.max(...samples)).toBeLessThanOrEqual(0.25 + 1e-9)
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length
    expect(Math.abs(mean - 0.2)).toBeLessThan(0.02)
    // period 1.0 s: the upward crossings of 0.2 are 100 steps of 10 ms apart
    const ups = samples.flatMap((v, i) => (i > 0 && samples[i - 1]! < 0.2 && v >= 0.2 ? [i] : []))
    expect(ups.length).toBeGreaterThanOrEqual(3)
    expect(Math.abs((ups[2]! - ups[1]!) * 0.01 - 1.0)).toBeLessThanOrEqual(0.05)
    state.player.hp = 35 // one running at 35 stops
    hud.update(state, [], 10)
    expect(alpha()).toBe(0)
    expect(document.querySelectorAll('canvas').length).toBeGreaterThan(0)
    for (const c of document.querySelectorAll('canvas')) expect((c as HTMLElement).style.filter).toBe('')
  })
})
