// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import { actInput, createGame, leaveMatch, parseStartParams, runFrame, startMatch, stepTicks, takeEvents, type Game } from '../game'
import { createHud } from './hud'
import { MAPS, parseMapParam } from '../map'
import { saltworks } from '../map/saltworks'
import { magSize } from '../sim/weapons'
import { createUi, type Ui } from './overlays'

let game: Game
let requestLock: Mock<() => void>
const make = (search = ''): Ui => createUi(game, document, requestLock, search, () => 4242)
const shown = (el: HTMLElement) => el.style.display !== 'none'
const q = (test: string) => document.querySelector<HTMLElement>(`[data-test="${test}"]`)!

beforeEach(() => {
  document.body.innerHTML = ''
  game = createGame(saltworks)
  requestLock = vi.fn<() => void>()
})

describe('overlays before the M5 menus (BL-11, BL-71)', () => {
  it('without URL parameters the start overlay starts a TDM Regular match on click; after a pointer-lock loss the resume overlay resumes it', () => {
    const ui = make()
    expect(document.querySelector('[data-test="start-overlay"]')).toBe(ui.startOverlay)
    expect(game.state.phase).toBe('menu')
    expect(shown(ui.startOverlay)).toBe(true)
    ui.startOverlay.click()
    expect(game.state.phase).toBe('loadout') // the loadout screen sits between the start overlay and the match (BL-57)
    expect(shown(ui.loadoutScreen)).toBe(true)
    expect(requestLock).not.toHaveBeenCalled()
    q('loadout-start').click()
    expect(requestLock).toHaveBeenCalledTimes(1)
    expect(game.state.phase).toBe('live')
    expect(game.state).toMatchObject({ mode: 'tdm', difficulty: 'regular', seed: 4242 })
    expect(shown(ui.startOverlay)).toBe(false)
    expect(shown(ui.loadoutScreen)).toBe(false)

    ui.onLockChange(false)
    expect(game.state.phase).toBe('paused')
    expect(document.querySelector('[data-test="resume-overlay"]')).toBe(ui.resumeOverlay)
    expect(shown(ui.resumeOverlay)).toBe(true)
    ui.resumeOverlay.click()
    expect(requestLock).toHaveBeenCalledTimes(2)
    expect(game.state.phase).toBe('live')
    expect(shown(ui.resumeOverlay)).toBe(false)
  })
  it('a pointerlockchange to unlocked while live sets phase to paused', () => {
    const ui = make('?seed=1')
    ui.onLockChange(false)
    expect(game.state.phase).toBe('paused')
  })
  it('an unlocked event before any match (the lock was never taken) does not pause or start anything', () => {
    const ui = make()
    ui.onLockChange(false)
    expect(game.state.phase).toBe('menu')
  })
  it('a match started by the URL parameters is live with no pointer lock and does not pause', () => {
    make('?mode=tdm&difficulty=recruit&seed=3')
    expect(game.state.phase).toBe('live')
    expect(requestLock).not.toHaveBeenCalled()
    expect(stepTicks(game, 60)).toBe(60)
    expect(game.state.tick).toBe(60)
  })
  it('the URL parameters ?mode=control&difficulty=veteran&seed=7 start a Control match at Veteran', () => {
    make('?mode=control&difficulty=veteran&seed=7')
    expect(game.state).toMatchObject({ phase: 'live', mode: 'control', difficulty: 'veteran', seed: 7 })
  })
  it('a paused game does not advance, in realtime or by step', () => {
    const ui = make('?seed=1')
    ui.onLockChange(false)
    expect(stepTicks(game, 60)).toBe(0)
    expect(runFrame(game, 1_000_000)).toBe(0)
    expect(game.state.tick).toBe(0)
  })
})

describe('loadout screen (BL-57, BL-82, C14)', () => {
  const selected = (slot: 'primary' | 'primary2' | 'secondary' | 'guard-primary' | 'guard-secondary') =>
    [...document.querySelectorAll<HTMLElement>(`[data-test^="loadout-${slot}-"]`)].filter((b) => b.dataset.selected === 'true').map((b) => b.dataset.test)
  const pick = (test: string) => q(test).click()
  const open = () => {
    const ui = make()
    ui.startOverlay.click()
    return ui
  }

  it('the default selection is the Kestrel, the Hornet and the P-10', () => {
    open()
    expect(selected('primary')).toEqual(['loadout-primary-kestrel'])
    expect(selected('primary2')).toEqual(['loadout-primary2-hornet'])
    expect(selected('secondary')).toEqual(['loadout-secondary-p10'])
  })
  it('the loadout screen has loadout-primary2-<gunId> for every primary, between the primary and secondary rows (BL-90)', () => {
    open()
    const ids = [...document.querySelectorAll<HTMLElement>('[data-test^="loadout-primary-"]')].map((b) => b.dataset.test!.slice('loadout-primary-'.length))
    expect(ids).toHaveLength(9)
    for (const id of ids) expect(q(`loadout-primary2-${id}`), id).toBeTruthy()
    const order = [...document.querySelectorAll<HTMLElement>('[data-test^="loadout-"]')].map((b) => b.dataset.test!)
    expect(order.indexOf('loadout-primary-kestrel')).toBeLessThan(order.indexOf('loadout-primary2-kestrel'))
    expect(order.indexOf('loadout-primary2-petrel')).toBeLessThan(order.indexOf('loadout-secondary-p10'))
  })
  it('picking in slot 2 the gun of slot 1 swaps them, and the same the other way round (BL-90)', () => {
    open()
    pick('loadout-primary2-kestrel')
    expect([selected('primary'), selected('primary2')]).toEqual([['loadout-primary-hornet'], ['loadout-primary2-kestrel']])
    pick('loadout-primary-kestrel')
    expect([selected('primary'), selected('primary2')]).toEqual([['loadout-primary-kestrel'], ['loadout-primary2-hornet']])
    pick('loadout-primary2-longwatch')
    expect([selected('primary'), selected('primary2')]).toEqual([['loadout-primary-kestrel'], ['loadout-primary2-longwatch']])
  })
  it('loadout-start starts a match with the three picks, slot 1 in hand and the other magazines full (BL-90)', () => {
    open()
    pick('loadout-primary-gannet')
    pick('loadout-primary2-wren')
    q('loadout-start').click()
    const p = game.state.player
    expect(p.loadout).toEqual({ primary: 'gannet', primary2: 'wren', secondary: 'p10' })
    expect([p.slot, p.weapon, p.mag, p.mags[1], p.mags[2]]).toEqual([0, 'gannet', 60, 20, 12])
    actInput(game, { buttons: { weapon2: true } })
    stepTicks(game, 1)
    expect(p.weapon).toBe('wren')
  })
  it('the loadout screen has loadout-guard-primary-<gunId> for every hitscan primary and not the Petrel, defaults Kestrel and P-10, and loadout-start passes them', () => {
    open()
    const ids = [...document.querySelectorAll<HTMLElement>('[data-test^="loadout-guard-primary-"]')].map((b) => b.dataset.test!.slice('loadout-guard-primary-'.length))
    expect(ids).toEqual(['kestrel', 'hornet', 'breaker12', 'longwatch', 'harrier', 'gannet', 'wren', 'hailstone'])
    expect(document.querySelector('[data-test="loadout-guard-primary-petrel"]')).toBeNull()
    expect(document.querySelectorAll('[data-test^="loadout-guard-secondary-"]')).toHaveLength(1)
    expect(selected('guard-primary')).toEqual(['loadout-guard-primary-kestrel'])
    expect(selected('guard-secondary')).toEqual(['loadout-guard-secondary-p10'])
    pick('loadout-guard-primary-hailstone')
    expect(selected('guard-primary')).toEqual(['loadout-guard-primary-hailstone'])
    expect(selected('primary')).toEqual(['loadout-primary-kestrel']) // the player's rows are not touched
    q('loadout-start').click()
    expect(game.state.bodyguard).toEqual({ primary: 'hailstone', secondary: 'p10' })
    const guard = game.state.bots.find((b) => b.guardOf !== null)!
    expect([guard.id, guard.weapon, guard.loadout]).toEqual([2, 'hailstone', { primary: 'hailstone', primary2: null, secondary: 'p10' }])
  })
  it('startMatch gives the picked bodyguard unless the options say null (__game.start and the robot, BL-91)', () => {
    startMatch(game, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    expect(game.state.bodyguard).toEqual({ primary: 'kestrel', secondary: 'p10' })
    startMatch(game, { mode: 'tdm', difficulty: 'regular', seed: 1, bodyguard: null })
    expect(game.state.bodyguard).toBeNull()
    expect(game.state.bots.every((b) => b.guardOf === null)).toBe(true)
  })
  it('the picked gun looks different from the others, not only in a data attribute', () => {
    open()
    const look = (id: string) => q(`loadout-primary-${id}`).style.background
    expect(look('kestrel')).not.toBe(look('hornet'))
    pick('loadout-primary-hornet')
    expect(look('hornet')).not.toBe(look('kestrel'))
    expect(look('kestrel')).toBe(look('longwatch'))
  })
  it('the new guns, the Petrel and the Hailstone included, are selectable at level 1 without any unlock', () => {
    open()
    for (const id of ['kestrel', 'hornet', 'breaker12', 'longwatch', 'harrier', 'gannet', 'wren', 'petrel', 'hailstone']) {
      expect(q(`loadout-primary-${id}`).hasAttribute('disabled'), id).toBe(false)
    }
    expect(q('loadout-secondary-p10').hasAttribute('disabled')).toBe(false)
  })
  it('a match started from the screen with the Petrel picked: one missile shot kills two enemy bots standing together (BL-83, BL-84)', () => {
    open()
    pick('loadout-primary-petrel')
    q('loadout-start').click()
    const p = game.state.player
    expect(p).toMatchObject({ weapon: 'petrel', mag: 2, loadout: { primary: 'petrel', secondary: 'p10' } })
    const [a, b, ...rest] = game.state.bots.filter((x) => x.team !== p.team)
    // Two Ashfall bots standing together in front of the player, 5 m away; the rest of the match is moved far off and out of the fight.
    const fwd = [-Math.sin(p.yaw), -Math.cos(p.yaw)] as const
    const place = (bot: typeof a, ahead: number, side: number) => {
      bot!.pos = [p.pos[0] + fwd[0] * ahead - fwd[1] * side, p.pos[1], p.pos[2] + fwd[1] * ahead + fwd[0] * side]
    }
    place(a, 5, 0)
    place(b, 5.7, 0.4)
    for (const x of [...rest, ...game.state.bots.filter((x) => x.team === p.team)]) {
      x.alive = false
      x.deathTick = 1e9
    }
    actInput(game, { buttons: { fire: true } })
    stepTicks(game, 1)
    actInput(game, { buttons: { fire: false } })
    stepTicks(game, 60)
    const ev = takeEvents(game)
    expect(ev.filter((e) => e.type === 'explosion' && e.weapon === 'petrel')).toHaveLength(1)
    expect([a!.alive, b!.alive]).toEqual([false, false])
    expect(ev.filter((e) => e.type === 'kill' && e.weapon === 'petrel' && e.actorId === p.id)).toHaveLength(2)
  })
  it.each([['harrier', 15], ['gannet', 60], ['wren', 20], ['hailstone', 100]] as const)('a match started from the screen with %s picked gives the player that gun, full magazine, and shots with it', (gun, mag) => {
    open()
    pick(`loadout-primary-${gun}`)
    expect(selected('primary')).toEqual([`loadout-primary-${gun}`])
    q('loadout-start').click()
    const p = game.state.player
    expect(game.state.phase).toBe('live')
    expect(p).toMatchObject({ weapon: gun, mag, instantRefill: true, loadout: { primary: gun, secondary: 'p10' } })
    expect(magSize(p)).toBe(mag)
    actInput(game, { buttons: { fire: true } })
    stepTicks(game, 30)
    const shots = takeEvents(game).filter((e) => e.type === 'shot' && e.actorId === p.id)
    expect(shots.length).toBeGreaterThan(0)
    expect(shots.every((e) => e.weapon === gun)).toBe(true)
    actInput(game, { buttons: { fire: false, weapon3: true } })
    stepTicks(game, 1)
    expect(p.weapon).toBe('p10') // the secondary is still reachable
  })
  it('the pick is stored in the player loadout, which a respawn re-equips (match.ts)', () => {
    open()
    pick('loadout-primary-wren')
    q('loadout-start').click()
    expect(game.state.player.loadout).toEqual({ primary: 'wren', primary2: 'hornet', secondary: 'p10' })
  })
  it('a match started without the screen (URL parameters or __game.start) has the default loadout and the instant refill flag', () => {
    make('?seed=5')
    expect(game.state.player).toMatchObject({ weapon: 'kestrel', mag: 30, instantRefill: true, loadout: { primary: 'kestrel', secondary: 'p10' } })
    startMatch(game, { mode: 'tdm', difficulty: 'regular', seed: 6 })
    expect(game.state.player).toMatchObject({ weapon: 'kestrel', instantRefill: true })
  })
})

describe('end of match (BL-48, C14)', () => {
  it('end-continue returns to the start overlay, and the next click starts a new match', () => {
    const ui = make('?seed=1')
    game.state.phase = 'ended'
    const hud = createHud(document, saltworks, document.body, () => leaveMatch(game))
    hud.update(game.state, [], 16)
    expect(document.querySelector<HTMLElement>('[data-test="screen-end"]')!.style.display).toBe('flex')
    document.querySelector<HTMLElement>('[data-test="end-continue"]')!.click()
    expect(game.state.phase).toBe('menu')
    expect(shown(ui.startOverlay)).toBe(true)
    ui.startOverlay.click()
    q('loadout-start').click()
    expect(game.state.phase).toBe('live')
    expect(game.state.tick).toBe(0)
    expect(game.state.score).toEqual({ A: 0, B: 0 })
  })
  it('leaveMatch does nothing unless the match has ended', () => {
    make('?seed=1')
    leaveMatch(game)
    expect(game.state.phase).toBe('live')
  })
  it('__game.step stops after the tick that ends the match and then returns 0 (BL-12)', () => {
    make('?seed=1')
    game.state.timeLeft = 5
    expect(stepTicks(game, 60)).toBe(5)
    expect(game.state.phase).toBe('ended')
    expect(game.state.tick).toBe(5)
    expect(stepTicks(game, 60)).toBe(0)
  })
  it('the match_end event reaches the pending events of the HUD', () => {
    make('?seed=1')
    game.state.timeLeft = 1
    stepTicks(game, 1)
    expect(takeEvents(game).filter((e) => e.type === 'match_end')).toHaveLength(1)
  })
})

describe('parseStartParams', () => {
  it('is null with no game parameter, fills defaults, and ignores bad values', () => {
    expect(parseStartParams('')).toBeNull()
    expect(parseStartParams('?x=1')).toBeNull()
    expect(parseStartParams('?mode=control', () => 9)).toEqual({ mode: 'control', difficulty: 'regular', seed: 9 })
    expect(parseStartParams('?mode=zzz&difficulty=hard&seed=abc', () => 5)).toEqual({ mode: 'tdm', difficulty: 'regular', seed: 5 })
  })
  it('parseStartParams is unchanged: ?map= alone does not auto-start a match', () => {
    expect(parseStartParams('?map=saltworks')).toBeNull()
    expect(parseStartParams('?map=')).toBeNull()
    make('?map=longshore')
    expect(game.state.phase).toBe('menu')
    expect(shown(q('start-overlay'))).toBe(true)
  })
  it('?map=saltworks&seed=1 starts a match on Saltworks', () => {
    const search = '?map=saltworks&seed=1'
    game = createGame(MAPS[parseMapParam(search)])
    make(search)
    expect(game.state.phase).toBe('live')
    expect(game.state.mapId).toBe('saltworks')
  })
})

describe('the Start click with sound (BL-112)', () => {
  it('the loadout Start handler reaches requestLock and startMatch with audio enabled, and also when the audio throws (one console.warn, never a blocked match)', () => {
    const ok = { startAudio: vi.fn(() => Promise.resolve()), uiTick: vi.fn() }
    createUi(game, document, requestLock, '', () => 4242, ok)
    document.querySelector<HTMLElement>('[data-test="start-overlay"]')!.click()
    q('loadout-start').click()
    expect(ok.startAudio).toHaveBeenCalled()
    expect(ok.uiTick).toHaveBeenCalled()
    expect(requestLock).toHaveBeenCalledTimes(1)
    expect(game.state.phase).toBe('live')
    // a sound that throws
    document.body.innerHTML = ''
    game = createGame(saltworks)
    requestLock = vi.fn<() => void>()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const bad = { startAudio: vi.fn(() => Promise.resolve()), uiTick: vi.fn(() => { throw new Error('InvalidStateError') }) }
    createUi(game, document, requestLock, '', () => 4242, bad)
    document.querySelector<HTMLElement>('[data-test="start-overlay"]')!.click()
    q('loadout-start').click()
    expect(requestLock).toHaveBeenCalledTimes(1)
    expect(game.state.phase).toBe('live')
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('the loadout Start handler reaches requestLock and startMatch when startAudio throws at once and when it rejects: one console.warn per audio call, no unhandled rejection (code review 1 F4, BL-112)', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const cases = [
      () => { throw new Error('sync throw') },
      () => Promise.reject(new Error('rejected')),
    ]
    for (const startAudio of cases) {
      document.body.innerHTML = ''
      game = createGame(saltworks)
      requestLock = vi.fn<() => void>()
      warn.mockClear()
      createUi(game, document, requestLock, '', () => 4242, { startAudio, uiTick: vi.fn() })
      document.querySelector<HTMLElement>('[data-test="start-overlay"]')!.click()
      q('loadout-start').click()
      await new Promise((r) => setTimeout(r, 0))
      expect(requestLock).toHaveBeenCalledTimes(1)
      expect(game.state.phase).toBe('live')
      expect(warn).toHaveBeenCalledTimes(2) // one per click that starts the audio: the start overlay and the loadout Start
    }
    expect(unhandled).not.toHaveBeenCalled()
    process.off('unhandledRejection', unhandled)
    warn.mockRestore()
  })
})
