import { describe, expect, it, vi } from 'vitest'
import { attachScoreboardKey, InputState, lockPointer, onGesture, KEY_BUTTONS, MOUSE_BUTTONS } from './input'
import { saltworks } from './map/saltworks'
import { BUTTONS, buttonMask, createState, type ButtonName } from './sim/state'
import { step } from './sim/step'
import { MOVE } from './sim/tuning'
import { filesUnder, isTest, read, rel, stripComments } from './testing/files'

const SIM_KEYS: [string, ButtonName][] = [
  ['ShiftLeft', 'sprintToggle'],
  ['KeyC', 'crouch'],
  ['Space', 'jump'],
  ['KeyR', 'reload'],
  ['KeyG', 'grenade'],
  ['Digit1', 'weapon1'],
  ['Digit2', 'weapon2'],
  ['Digit3', 'weapon3'],
  ['Digit4', 'reward3'],
  ['Digit5', 'reward4'],
  ['Digit6', 'reward5'],
]

describe('input to InputFrame (BL-11, BL-R1)', () => {
  it('each sim key and button in §5 maps to one InputFrame bit or axis (C5); Tab and Esc map to none', () => {
    for (const [code, name] of SIM_KEYS) {
      const i = new InputState()
      i.setKey(code, true)
      expect(i.sample(1).buttons, code).toBe(buttonMask(name))
    }
    const m = new InputState()
    m.setMouseButton(0, true)
    m.setMouseButton(2, true)
    expect(m.sample(1).buttons).toBe(buttonMask('fire') | buttonMask('ads'))
    const none = new InputState()
    none.setKey('Tab', true)
    none.setKey('Escape', true)
    expect(none.sample(1).buttons).toBe(0)
    expect(KEY_BUTTONS.Tab).toBeUndefined()
    expect(KEY_BUTTONS.Escape).toBeUndefined()
    const used = [...Object.values(KEY_BUTTONS), ...Object.values(MOUSE_BUTTONS)]
    expect(new Set(used).size).toBe(Object.keys(BUTTONS).length) // every bit has exactly one key
  })
  it('the bit table in C5 matches the keys of §5', () => {
    expect(BUTTONS).toEqual({ fire: 0, ads: 1, sprintToggle: 2, crouch: 3, jump: 4, reload: 5, grenade: 6, weapon1: 7, weapon2: 8, reward3: 9, reward4: 10, reward5: 11, weapon3: 12 })
  })
  it('keys 3, 4, 5, 6 map to weapon3, reward3, reward4, reward5 (bits 12, 9, 10, 11)', () => {
    expect(KEY_BUTTONS.Digit3).toBe('weapon3')
    expect([KEY_BUTTONS.Digit4, KEY_BUTTONS.Digit5, KEY_BUTTONS.Digit6]).toEqual(['reward3', 'reward4', 'reward5'])
    expect([BUTTONS.weapon3, BUTTONS.reward3, BUTTONS.reward4, BUTTONS.reward5]).toEqual([12, 9, 10, 11])
  })
  it('WASD set moveX and moveZ; opposite keys cancel', () => {
    const i = new InputState()
    i.setKey('KeyW', true)
    i.setKey('KeyD', true)
    expect(i.sample(1)).toMatchObject({ moveX: 1, moveZ: 1 })
    i.setKey('KeyS', true)
    i.setKey('KeyA', true)
    expect(i.sample(1)).toMatchObject({ moveX: 0, moveZ: 0 })
  })
  it('mouse look: 10 px turn 1.0° at sensitivity 1.0; moving right turns right (yaw falls); pitch clamps', () => {
    const i = new InputState()
    i.look(10, 0)
    expect(i.yaw).toBeCloseTo((-1 * Math.PI) / 180, 9)
    i.look(0, -100000)
    expect(i.pitch).toBe(MOVE.maxPitch)
    i.look(0, 100000)
    expect(i.pitch).toBe(-MOVE.maxPitch)
  })
  it('with zoom 6 the same mouse move turns yaw and pitch one sixth as far as with zoom 1; with zoom 1 at sensitivity 1.0, 10 px turn 1.0°', () => {
    const hip = new InputState()
    hip.look(10, -10)
    expect(hip.yaw).toBeCloseTo((-1 * Math.PI) / 180, 9)
    const aimed = new InputState()
    aimed.zoom = 6
    aimed.look(10, -10)
    expect(aimed.yaw).toBeCloseTo(hip.yaw / 6, 12)
    expect(aimed.pitch).toBeCloseTo(hip.pitch / 6, 12)
  })
  it('a key tapped between two samples is still seen once', () => {
    const i = new InputState()
    i.setKey('Space', true)
    i.setKey('Space', false)
    expect(i.sample(1).buttons).toBe(buttonMask('jump'))
    expect(i.sample(1).buttons).toBe(0)
  })
  it('Shift sends a toggle edge; the sim turns sprint on and off', () => {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    const i = new InputState()
    i.setKey('KeyW', true)
    const tick = () => step(state, { 1: i.sample(1) }, saltworks)
    tick()
    i.setKey('ShiftLeft', true)
    tick()
    i.setKey('ShiftLeft', false)
    tick()
    expect(state.player.sprinting).toBe(true)
    i.setKey('ShiftLeft', true)
    tick()
    expect(state.player.sprinting).toBe(false)
  })
  it('the sim derives a press from a bit that goes 0 → 1: a held jump does not jump again after landing', () => {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    const i = new InputState()
    i.setKey('Space', true)
    let jumps = 0
    let wasGrounded = true
    for (let t = 0; t < 120; t++) {
      step(state, { 1: i.sample(1) }, saltworks)
      if (wasGrounded && !state.player.grounded) jumps++
      wasGrounded = state.player.grounded
    }
    expect(jumps).toBe(1)
  })
  it('W at yaw 0 through InputState and the sim moves toward -z', () => {
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    const i = new InputState()
    i.setKey('KeyW', true)
    for (let t = 0; t < 30; t++) step(state, { 1: i.sample(1) }, saltworks)
    expect(state.player.pos[2]).toBeLessThan(55)
    expect(state.player.vel[2]).toBeLessThan(0)
  })
  it('input.ts is the only place that turns key and mouse events into an InputFrame', () => {
    const offenders = filesUnder('src')
      .filter((f) => !isTest(f) && !/src\/input\.ts$/.test(f))
      .filter((f) => /['"](keydown|keyup|mousedown|mouseup|mousemove|wheel)['"]/.test(stripComments(read(f))))
    expect(offenders.map(rel)).toEqual([])
  })
})

describe('Tab scoreboard key (BL-11, BL-47)', () => {
  const press = (target: EventTarget, type: 'keydown' | 'keyup', code: string): Event => {
    const e = Object.assign(new Event(type, { cancelable: true }), { code })
    target.dispatchEvent(e)
    return e
  }
  it('a Tab keydown and keyup on window opens and closes the scoreboard', () => {
    const win = new EventTarget()
    const calls: boolean[] = []
    attachScoreboardKey(win as Window, (open) => calls.push(open))
    expect(press(win, 'keydown', 'Tab').defaultPrevented).toBe(true)
    press(win, 'keyup', 'Tab')
    expect(calls).toEqual([true, false])
  })
  it('other keys do nothing, and detaching stops it', () => {
    const win = new EventTarget()
    const calls: boolean[] = []
    const detach = attachScoreboardKey(win as Window, (open) => calls.push(open))
    press(win, 'keydown', 'KeyW')
    press(win, 'keydown', 'Escape')
    expect(calls).toEqual([])
    detach()
    press(win, 'keydown', 'Tab')
    expect(calls).toEqual([])
  })
  it('Tab opens it with no pointer lock, and the sim never sees the key', () => {
    const i = new InputState()
    i.setKey('Tab', true)
    expect(i.sample(1).buttons).toBe(0)
  })
})

describe('pointer lock request (BL-112 Start regression)', () => {
  it('a requestPointerLock that rejects, throws or returns undefined is at most one console.warn and never an unhandled rejection', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    lockPointer({ requestPointerLock: () => Promise.reject(new Error('The root document of this element is not valid for pointer lock.')) })
    lockPointer({ requestPointerLock: () => { throw new Error('sync') } })
    lockPointer({ requestPointerLock: () => undefined })
    await new Promise((r) => setTimeout(r, 0))
    expect(warn).toHaveBeenCalledTimes(2)
    expect(unhandled).not.toHaveBeenCalled()
    process.off('unhandledRejection', unhandled)
    warn.mockRestore()
  })
})

describe('click and key press resume (BL-112 sound)', () => {
  it('onGesture calls back on pointerdown and keydown, swallows a throw and a rejection, and the remover stops it', async () => {
    const t = new EventTarget() as unknown as Window
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    let n = 0
    const off = onGesture(t, () => {
      n++
      if (n === 2) throw new Error('sync')
      return n === 3 ? Promise.reject(new Error('async')) : undefined
    })
    for (const type of ['pointerdown', 'keydown', 'pointerdown']) t.dispatchEvent(new Event(type))
    await new Promise((r) => setTimeout(r, 0))
    expect(n).toBe(3)
    expect(unhandled).not.toHaveBeenCalled()
    off()
    t.dispatchEvent(new Event('keydown'))
    expect(n).toBe(3)
    process.off('unhandledRejection', unhandled)
  })
})
