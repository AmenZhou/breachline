// Keyboard and mouse to InputFrame (BL-11, BL-R1). The only place key and mouse events become a frame.
// Tab and Esc are UI-only and map to no bit (C5).
import { radiansPerPixel } from './settings'
import { type ButtonName, type InputFrame, buttonMask } from './sim/state'
import { MOVE } from './sim/tuning'

/** KeyboardEvent.code to the button bit it sets (M0 keys plus the later ones, which the sim ignores until they arrive). */
export const KEY_BUTTONS: Record<string, ButtonName> = {
  ShiftLeft: 'sprintToggle',
  ShiftRight: 'sprintToggle',
  KeyC: 'crouch',
  Space: 'jump',
  KeyR: 'reload',
  KeyG: 'grenade',
  Digit1: 'weapon1',
  Digit2: 'weapon2',
  Digit3: 'weapon3',
  Digit4: 'reward3',
  Digit5: 'reward4',
  Digit6: 'reward5',
}
/** MouseEvent.button to its bit. */
export const MOUSE_BUTTONS: Record<number, ButtonName> = { 0: 'fire', 2: 'ads' }

const AXIS_KEYS = { KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right' } as const

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/**
 * Held input and look angles. A key tapped between two samples is latched so the sim still sees the press.
 * Yaw 0 faces -z and a positive yaw turns left, so moving the mouse right lowers yaw.
 */
export class InputState {
  yaw = 0
  pitch = 0
  seq = 0
  sensitivity = 1
  /** Current ADS zoom divisor, set every frame by runFrame in game.ts: the mouse turns this many times less per pixel (BL-78). */
  zoom = 1
  private held = 0
  private latched = 0
  private axes = { forward: false, back: false, left: false, right: false }

  setKey(code: string, down: boolean): void {
    const axis = AXIS_KEYS[code as keyof typeof AXIS_KEYS]
    if (axis) {
      this.axes[axis] = down
      return
    }
    const name = KEY_BUTTONS[code]
    if (name) this.setButton(name, down)
  }

  setMouseButton(button: number, down: boolean): void {
    const name = MOUSE_BUTTONS[button]
    if (name) this.setButton(name, down)
  }

  private setButton(name: ButtonName, down: boolean): void {
    const mask = buttonMask(name)
    if (down) {
      this.held |= mask
      this.latched |= mask
    } else this.held &= ~mask
  }

  look(dx: number, dy: number): void {
    const k = radiansPerPixel(this.sensitivity) / this.zoom
    this.yaw -= dx * k
    this.pitch = clamp(this.pitch - dy * k, -MOVE.maxPitch, MOVE.maxPitch)
  }

  /** Forget held keys, e.g. when the pointer lock is lost. */
  releaseAll(): void {
    this.held = 0
    this.latched = 0
    this.axes = { forward: false, back: false, left: false, right: false }
  }

  sample(id: number): InputFrame {
    const buttons = this.held | this.latched
    this.latched = 0
    return {
      id,
      seq: ++this.seq,
      buttons,
      moveX: Number(this.axes.right) - Number(this.axes.left),
      moveZ: Number(this.axes.forward) - Number(this.axes.back),
      yaw: this.yaw,
      pitch: this.pitch,
    }
  }
}

/** Attaches the DOM listeners that feed an InputState. Returns a function that removes them. */
export function attachInput(input: InputState, target: Window, isLocked: () => boolean): () => void {
  const onKey = (down: boolean) => (e: KeyboardEvent) => {
    if (!isLocked()) return
    if (e.code === 'Tab') e.preventDefault()
    input.setKey(e.code, down)
  }
  const keydown = onKey(true)
  const keyup = onKey(false)
  const mousedown = (e: MouseEvent) => isLocked() && input.setMouseButton(e.button, true)
  const mouseup = (e: MouseEvent) => input.setMouseButton(e.button, false)
  const mousemove = (e: MouseEvent) => isLocked() && input.look(e.movementX, e.movementY)
  const contextmenu = (e: Event) => isLocked() && e.preventDefault() // right mouse is ADS, not a menu
  target.addEventListener('keydown', keydown)
  target.addEventListener('keyup', keyup)
  target.addEventListener('mousedown', mousedown)
  target.addEventListener('mouseup', mouseup)
  target.addEventListener('mousemove', mousemove)
  target.addEventListener('contextmenu', contextmenu)
  return () => {
    target.removeEventListener('keydown', keydown)
    target.removeEventListener('keyup', keyup)
    target.removeEventListener('mousedown', mousedown)
    target.removeEventListener('mouseup', mouseup)
    target.removeEventListener('mousemove', mousemove)
    target.removeEventListener('contextmenu', contextmenu)
  }
}

/** Tab is UI-only (C5) and has no InputFrame bit: a keydown shows the scoreboard, a keyup hides it. No pointer lock needed (the robot has none). */
export function attachScoreboardKey(target: Window, setOpen: (open: boolean) => void): () => void {
  const onKey = (open: boolean) => (e: KeyboardEvent) => {
    if (e.code !== 'Tab') return
    e.preventDefault()
    setOpen(open)
  }
  const down = onKey(true)
  const up = onKey(false)
  target.addEventListener('keydown', down)
  target.addEventListener('keyup', up)
  return () => {
    target.removeEventListener('keydown', down)
    target.removeEventListener('keyup', up)
  }
}

/** BL-112: calls `fn` on every click and key press on the page (a user gesture that may resume a blocked audio context). It never throws and never rejects unhandled. */
export function onGesture(target: Window, fn: () => Promise<void> | void): () => void {
  const run = (): void => {
    try {
      void Promise.resolve(fn()).catch(() => {})
    } catch {
      // a throwing callback never reaches the page
    }
  }
  target.addEventListener('pointerdown', run)
  target.addEventListener('keydown', run)
  return () => {
    target.removeEventListener('pointerdown', run)
    target.removeEventListener('keydown', run)
  }
}

/** Asks for the pointer lock. Chromium returns a promise that rejects when the lock is refused (an automated browser, a lost gesture); that is one console.warn, never an uncaught error. Browsers that return undefined are fine. */
export function lockPointer(el: { requestPointerLock(): Promise<void> | void }): void {
  const warn = (e: unknown): void => console.warn(`pointer lock refused: ${e instanceof Error ? e.message : String(e)}`)
  try {
    void Promise.resolve(el.requestPointerLock()).catch(warn)
  } catch (e) {
    warn(e)
  }
}
