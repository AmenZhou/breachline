// In-game HUD as a plain HTML/CSS overlay (BL-25 to BL-27, BL-29). It reads state through selectors and reacts
// to sim events for one-shot effects; it never writes the sim (BL-R4).
import type { MapData, Vec3 } from '../map/map'
import { actorName, clockText, crosshairGap, mapBoxModel, radarModel, resultOf, scopeShown, type MapBoxModel, type RadarModel } from '../sim/selectors'
import type { Actor, SimEvent, SimState } from '../sim/state'
import { FX } from '../render/fxflag'
import { MOTION } from '../render/motion'
import { FEEDBACK, GUN_NAMES, HEALTH, HEALTH_BAR, KILL_FEED } from '../sim/tuning'

export interface Hud {
  root: HTMLElement
  /** Call once per rendered frame with the events of the ticks since the last call and the frame time in ms. */
  update(state: SimState, events: SimEvent[], dtMs: number): void
  /** Shows or hides the scoreboard (BL-47). */
  setScoreboard(open: boolean): void
  /** The sound status word (BL-112): 'starting', 'on', 'blocked' or 'muted', shown small and always. Passed in by main.ts (the HUD imports no audio). */
  setSound(status: string): void
}

interface Arc {
  source: Vec3
  ageMs: number
  el: HTMLElement
}

/** BL-116 C7 (proposed): the vignette under 35 hp (edge alpha `low` plus or minus `swing`, period in ms) and the pulse of a hit (alpha, ms). */
export const VIGNETTE = { low: 0.2, swing: 0.05, periodMs: 1000, hurt: 0.55, hurtMs: 400 }

const RESULT_TEXT = { win: 'Victory', loss: 'Defeat', draw: 'Draw' } as const

const ABS = 'position:absolute;'
const MAPBOX_W = 240
const MAPBOX_H = 180
const RADAR_PX = 170

function el(doc: Document, parent: HTMLElement, test: string, css: string, text = ''): HTMLElement {
  const e = doc.createElement('div')
  e.dataset.test = test
  e.style.cssText = ABS + css
  e.textContent = text
  parent.appendChild(e)
  return e
}

/** Bearing of a point relative to the view in degrees: 0 ahead, 90 right, 180 behind, 270 left (yaw 0 faces -z, C3). */
export function arcAngle(player: { pos: Vec3; aimYaw: number }, source: Vec3): number {
  const dx = source[0] - player.pos[0]
  const dz = source[2] - player.pos[2]
  const forward = dx * -Math.sin(player.aimYaw) + dz * -Math.cos(player.aimYaw)
  const right = dx * Math.cos(player.aimYaw) + dz * -Math.sin(player.aimYaw)
  return (((Math.atan2(right, forward) * 180) / Math.PI) % 360 + 360) % 360
}

export function createHud(doc: Document, map: MapData, parent: HTMLElement = doc.body, onContinue: () => void = () => {}): Hud {
  const root = doc.createElement('div')
  root.dataset.test = 'hud'
  root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;font:700 28px system-ui,sans-serif;color:#f2f2f2'
  parent.appendChild(root)

  const crosshair = el(doc, root, 'crosshair', 'left:50%;top:50%;width:0;height:0')
  const ticks = (['left', 'right', 'top', 'bottom'] as const).map((side) => {
    const horizontal = side === 'left' || side === 'right'
    return { side, e: el(doc, crosshair, `crosshair-${side}`, `background:#fff;box-shadow:0 0 2px #000;width:${horizontal ? 8 : 2}px;height:${horizontal ? 2 : 8}px;margin:${horizontal ? '-1px 0 0 -4px' : '-4px 0 0 -1px'}`) }
  })
  // Scope picture (BL-79): a dark ring around a round aperture of 80% of the screen height, a thin cross with a centre dot and ticks.
  const scope = el(doc, root, 'scope', 'inset:0;display:none;background:radial-gradient(circle at 50% 50%,#0000 0,#0000 39.8vh,#050607 40vh)')
  const reticleLine = (css: string): void => void el(doc, scope, 'scope-reticle', `background:#0c0d0e;${css}`)
  reticleLine('left:calc(50% - 40vh);width:80vh;top:calc(50% - 1px);height:2px') // horizontal hair
  reticleLine('top:calc(50% - 40vh);height:80vh;left:calc(50% - 1px);width:2px') // vertical hair
  reticleLine('left:calc(50% - 3px);top:calc(50% - 3px);width:6px;height:6px;border-radius:50%;background:#e02020') // centre dot
  for (const k of [-3, -2, -1, 1, 2, 3]) {
    reticleLine(`left:calc(50% + ${k * 5}vh - 1px);top:calc(50% - 6px);width:2px;height:12px`) // ticks on the horizontal hair
    reticleLine(`top:calc(50% + ${k * 5}vh - 1px);left:calc(50% - 6px);height:2px;width:12px`) // ticks on the vertical hair
  }
  // Health (BL-77): a fill bar and the number; the classes show a loss, a gain and low health.
  const health = el(doc, root, 'health', 'left:32px;bottom:24px;width:220px;height:22px;background:rgba(10,12,14,0.6);border:1px solid #000')
  const healthBar = el(doc, health, 'health-bar', 'left:0;top:0;height:100%;width:100%;background:#4fb86a')
  const healthValue = el(doc, health, 'health-value', 'left:8px;top:-2px;font-size:20px;text-shadow:0 0 4px #000', '100')
  const sound = el(doc, root, 'sound-status', 'right:12px;top:8px;font-size:12px;font-weight:400;opacity:0.7;text-shadow:0 0 3px #000', 'Sound starting')
  const ammo = el(doc, root, 'ammo', 'right:32px;bottom:24px;text-shadow:0 0 4px #000', '0')
  // Three slot labels above the ammo line (BL-90); `slot-active` marks the gun in hand.
  const slotLabels = [1, 2, 3].map((n) => el(doc, root, `slot-${n}`, `right:${32 + (3 - n) * 130}px;bottom:64px;font-size:16px;text-shadow:0 0 4px #000;opacity:0.6`))
  // BL-113: with FX on the muzzle flash is drawn in the world and on the gun, so the CSS blob is not made; with FX off it is today's
  const flash = FX.enabled ? null : el(doc, root, 'muzzle-flash', 'left:50%;bottom:0;width:160px;height:120px;margin-left:-80px;opacity:0;background:radial-gradient(#ffe9a0,#ffb04000 70%)')
  // BL-116 C7: a red edge vignette, a radial-gradient overlay div like the arcs (no CSS filter on the canvas, no desaturation), and a static corner darkening of 10 %
  // on #app (CSS, not a post pass). With MOTION off neither exists.
  const vignette = MOTION.enabled ? el(doc, root, 'damage-vignette', 'inset:0;opacity:0;background:radial-gradient(ellipse at center,rgba(224,32,32,0) 55%,rgba(224,32,32,1) 100%)') : null
  if (MOTION.enabled && !doc.querySelector('style[data-test="corner-darkening"]')) {
    const st = doc.createElement('style')
    st.dataset.test = 'corner-darkening'
    st.textContent = '#app::after{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,0.1) 100%)}'
    doc.head.appendChild(st)
  }
  const marker = el(doc, root, 'hitmarker', 'left:50%;top:50%;width:0;height:0;opacity:0;color:#fff;text-shadow:0 0 3px #000', '×')
  const arcs = el(doc, root, 'damage-arcs', 'left:50%;top:50%;width:0;height:0')
  const bar = el(doc, root, 'match-bar', 'left:50%;top:12px;transform:translateX(-50%);text-align:center;text-shadow:0 0 4px #000')
  const score = el(doc, bar, 'score', 'position:static;font-size:30px')
  const timer = el(doc, bar, 'timer', 'position:static;font-size:22px')
  // Map box (BL-95) and radar (BL-96): 2D canvases painted from the pure models; the nodes stay when hidden.
  const canvas = (test: string, css: string, w: number, h: number): HTMLCanvasElement => {
    const c = doc.createElement('canvas')
    c.dataset.test = test
    c.width = w
    c.height = h
    c.style.cssText = ABS + css
    root.appendChild(c)
    return c
  }
  const mapbox = canvas('mapbox', 'left:24px;top:12px;width:240px;height:180px;display:none;background:#1b2024;border:1px solid #000', MAPBOX_W, MAPBOX_H)
  const mapboxFloor = el(doc, root, 'mapbox-floor', 'left:30px;top:14px;font-size:14px;display:none;text-shadow:0 0 3px #000')
  const radar = canvas('radar', 'right:24px;top:160px;width:170px;height:170px;display:none;border-radius:50%;background:rgba(10,12,14,0.55);border:1px solid #000', RADAR_PX, RADAR_PX)
  const feed = el(doc, root, 'kill-feed', 'right:24px;top:12px;font-size:18px;text-align:right;text-shadow:0 0 3px #000')

  const board = el(doc, root, 'screen-scoreboard', 'left:50%;top:15%;transform:translateX(-50%);min-width:420px;padding:16px;display:none;background:rgba(10,12,14,0.8);font-size:18px')
  const end = el(doc, root, 'screen-end', 'inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:rgba(10,12,14,0.8);pointer-events:auto')
  const endResult = el(doc, end, 'end-result', 'position:static;font-size:56px')
  const endScore = el(doc, end, 'end-score', 'position:static;font-size:32px')
  const endContinue = doc.createElement('button')
  endContinue.dataset.test = 'end-continue'
  endContinue.textContent = 'Continue'
  endContinue.style.cssText = 'font:600 22px system-ui,sans-serif;padding:8px 28px;cursor:pointer'
  endContinue.addEventListener('click', () => onContinue())
  end.appendChild(endContinue)

  let flashMs = 0
  let clockMs = 0 // the HUD's own clock for the low-health pulse
  let hurtMs = 0 // time left of the hit pulse of the vignette
  let markerMs = 0
  let markerKind: 'hit' | 'kill' | '' = ''
  const live: Arc[] = []
  const lines: { ageMs: number; el: HTMLElement }[] = []
  let boardOpen = false
  // The HUD's own memory of the last health read (BL-77); the sim keeps none of it.
  let prevHp: number = HEALTH.max
  let prevAlive = true
  let damageMs = 0
  let regenMs = 0
  const CUE_MS = HEALTH_BAR.cueSec * 1000

  let lastPlayer: Actor | null = null

  const updateHealth = (player: Actor, dtMs: number): void => {
    const hp = player.alive && Number.isFinite(player.hp) ? Math.min(HEALTH.max, Math.max(0, player.hp)) : 0 // a non-finite hp reads as 0 (BL-77)
    if (player !== lastPlayer) {
      // a new match has a new player object: its first frame is not a gain over the last frame of the old one
      lastPlayer = player
      prevHp = hp
      prevAlive = player.alive
      damageMs = regenMs = 0
    }
    damageMs = Math.max(0, damageMs - dtMs)
    regenMs = Math.max(0, regenMs - dtMs)
    if (hp < prevHp) {
      damageMs = CUE_MS
      regenMs = 0
    } else if (hp > prevHp && player.alive && prevAlive) regenMs = CUE_MS // a respawn is not a gain
    if (player.alive && !prevAlive) damageMs = regenMs = 0
    prevHp = hp
    prevAlive = player.alive
    healthBar.style.width = `${(hp / HEALTH.max) * 100}%`
    // a dead player's bar stays visible: an amber frame and the word Dead (BL-77)
    healthValue.textContent = player.alive ? String(Math.round(hp)) : 'Dead'
    health.style.border = player.alive ? '1px solid #000' : '2px solid #e0a030'
    healthBar.classList.toggle('health-dead', !player.alive)
    const low = hp < HEALTH_BAR.lowHp
    healthBar.classList.toggle('health-low', low)
    healthBar.classList.toggle('health-damage', damageMs > 0)
    healthBar.classList.toggle('health-regen', regenMs > 0)
    healthBar.style.background = damageMs > 0 ? '#ff5a4a' : regenMs > 0 ? '#9af0aa' : low ? '#e0a030' : '#4fb86a'
  }

  let baseLayer: HTMLCanvasElement | null = null
  const paintMapbox = (state: SimState, model: MapBoxModel): void => {
    const g = mapbox.getContext('2d')
    if (!g) return
    const { min, max } = map.bounds
    const k = Math.min(MAPBOX_W / (max[0] - min[0]), MAPBOX_H / (max[2] - min[2]))
    const px = (x: number): number => (x - min[0]) * k
    const pz = (z: number): number => (z - min[2]) * k
    if (!baseLayer) {
      // the ground and the boxes never change: paint them once, then copy
      baseLayer = doc.createElement('canvas')
      baseLayer.width = MAPBOX_W
      baseLayer.height = MAPBOX_H
      const bg = baseLayer.getContext('2d')!
      bg.fillStyle = '#2a3036'
      bg.fillRect(0, 0, MAPBOX_W, MAPBOX_H)
      const topMax = Math.max(1, ...model.boxes.map((b) => b.top))
      for (const b of model.boxes) {
        const light = 28 + 40 * Math.min(1, b.top / topMax) // taller = lighter
        bg.fillStyle = b.material === 'water' ? '#2c6aa8' : b.material === 'glass' ? '#a9d4e6' : `hsl(30 8% ${light}%)`
        bg.fillRect(px(b.x0), pz(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k)
      }
    }
    g.drawImage(baseLayer, 0, 0)
    if (state.mode === 'control') {
      g.font = '700 12px system-ui,sans-serif'
      g.textAlign = 'center'
      for (const p of map.capturePoints) {
        g.strokeStyle = '#ffd24a'
        g.beginPath()
        g.arc(px(p.pos[0]), pz(p.pos[2]), p.radius * k, 0, Math.PI * 2)
        g.stroke()
        g.fillStyle = '#ffd24a'
        g.fillText(p.id, px(p.pos[0]), pz(p.pos[2]) + 4)
      }
    }
    for (const d of model.dots) {
      g.fillStyle = d.team === state.player.team ? '#3d8bff' : '#ff8a2a'
      g.beginPath()
      if (d.kind === 'self') {
        // an arrow along the facing; yaw 0 faces -z (C3)
        const fx = -Math.sin(d.yaw)
        const fz = -Math.cos(d.yaw)
        const x = px(d.x)
        const z = pz(d.z)
        g.moveTo(x + fx * 7, z + fz * 7)
        g.lineTo(x - fx * 4 - fz * 4, z - fz * 4 + fx * 4)
        g.lineTo(x - fx * 4 + fz * 4, z - fz * 4 - fx * 4)
        g.closePath()
        g.fill()
      } else {
        g.arc(px(d.x), pz(d.z), 3, 0, Math.PI * 2)
        g.fill()
        if (d.kind === 'guard') {
          g.strokeStyle = '#fff'
          g.beginPath()
          g.arc(px(d.x), pz(d.z), 5, 0, Math.PI * 2)
          g.stroke()
        }
      }
      if (d.label) {
        g.fillStyle = '#fff'
        g.font = '700 10px system-ui,sans-serif'
        g.textAlign = 'left'
        g.fillText(d.label, px(d.x) + 5, pz(d.z) - 4)
      }
    }
  }

  const paintRadar = (model: RadarModel, team: string): void => {
    const g = radar.getContext('2d')
    if (!g) return
    const c = RADAR_PX / 2
    const k = c / model.radius
    g.clearRect(0, 0, RADAR_PX, RADAR_PX)
    g.save()
    g.beginPath()
    g.arc(c, c, c, 0, Math.PI * 2)
    g.clip()
    g.fillStyle = '#6b7075'
    for (const w of model.walls) {
      g.beginPath()
      w.corners.forEach(([x, z], i) => (i ? g.lineTo(c + x * k, c + z * k) : g.moveTo(c + x * k, c + z * k)))
      g.closePath()
      g.fill()
    }
    for (const b of model.blips) {
      const a = (b.bearing * Math.PI) / 180
      const x = c + Math.sin(a) * b.dist * k
      const y = c - Math.cos(a) * b.dist * k
      g.globalAlpha = b.sameFloor ? 1 : 0.45
      g.fillStyle = b.team === team ? '#3d8bff' : '#ff8a2a'
      g.beginPath()
      g.arc(x, y, b.exact ? 2.5 : 5, 0, Math.PI * 2) // rough enemies are blobs, exact ones sharp dots
      g.fill()
      if (!b.sameFloor) {
        g.fillStyle = '#fff'
        g.font = '700 10px system-ui,sans-serif'
        g.fillText(String(b.floor), x + 5, y - 4)
      }
    }
    g.restore()
    g.fillStyle = '#fff'
    g.beginPath()
    g.moveTo(c, c - 6)
    g.lineTo(c - 4, c + 4)
    g.lineTo(c + 4, c + 4)
    g.closePath()
    g.fill()
  }

  const addKillLine = (ev: SimEvent, state: SimState): void => {
    if (ev.targetId === undefined) return
    if (ev.weapon === 'link') {
      // the bodyguard fell with the player (BL-91): nobody is credited
      const l = doc.createElement('div')
      l.dataset.test = 'kill-line'
      l.dataset.weapon = 'link'
      l.textContent = `${actorName(state, ev.targetId)} fell with you`
      feed.appendChild(l)
      lines.push({ ageMs: 0, el: l })
      while (lines.length > KILL_FEED.lines) lines.shift()!.el.remove()
      return
    }
    if (ev.actorId === undefined) return
    const killer = actorName(state, ev.actorId)
    const victim = actorName(state, ev.targetId)
    const e = doc.createElement('div')
    e.dataset.test = 'kill-line'
    e.dataset.weapon = ev.weapon ?? ''
    const w = ev.weapon ?? ''
    const gun = GUN_NAMES[w] ?? w.charAt(0).toUpperCase() + w.slice(1) // frag, barrage, wasp: the id, capitalised
    e.textContent = ev.actorId === ev.targetId ? `${victim} died` : `${killer} ▸ ${victim} [${gun}]`
    feed.appendChild(e)
    lines.push({ ageMs: 0, el: e })
    while (lines.length > KILL_FEED.lines) lines.shift()!.el.remove()
  }

  const fillBoard = (state: SimState): void => {
    const rows = [state.player, ...state.bots].sort((a: Actor, b: Actor) => (a.team === b.team ? b.kills - a.kills : a.team < b.team ? -1 : 1))
    const row = (test: string, cells: (string | number)[], me = false): HTMLElement => {
      const r = doc.createElement('div')
      r.dataset.test = test
      if (me) r.dataset.me = 'true'
      r.style.cssText = `display:flex;gap:12px;${me ? 'font-weight:900;color:#ffd24a' : ''}`
      cells.forEach((c, i) => {
        const cell = doc.createElement('span')
        cell.textContent = String(c)
        cell.style.cssText = i === 0 ? 'flex:1;text-align:left' : 'width:48px;text-align:right'
        r.appendChild(cell)
      })
      return r
    }
    board.replaceChildren(
      row('score-header', ['Player', 'K', 'D', 'A']),
      ...rows.map((a) => row('score-row', [actorName(state, a.id), a.kills, a.deaths, a.assists], a.id === state.player.id)),
    )
  }

  const showMarker = (kind: 'hit' | 'kill'): void => {
    if (kind === 'hit' && markerKind === 'kill' && markerMs > 0) return
    markerKind = kind
    markerMs = (kind === 'kill' ? FEEDBACK.killmarker : FEEDBACK.hitmarker) * 1000
  }

  const arcKeys = new Set<string>() // (tick, shooter) pairs that already made an arc in this update
  const addArc = (source: Vec3): void => {
    const e = el(doc, arcs, 'damage-arc', 'width:8px;height:120px;margin:-150px 0 0 -4px;border-radius:4px;background:#e02020;transform-origin:4px 150px')
    live.push({ source, ageMs: 0, el: e })
  }

  const onEvent = (ev: SimEvent, state: SimState): void => {
    const me = state.player.id
    if (ev.type === 'shot' && ev.actorId === me && !ev.suppressed && flash) flashMs = FEEDBACK.muzzleFlash * 1000
    else if (ev.type === 'hit' && ev.actorId === me && ev.targetId !== undefined && ev.targetId !== me) showMarker('hit')
    else if (ev.type === 'kill' && ev.actorId === me && ev.targetId !== me) showMarker('kill')
    if (ev.type === 'kill') addKillLine(ev, state)
    if (ev.type === 'hit' && ev.targetId === me && ev.actorId !== me) hurtMs = VIGNETTE.hurtMs
    if (ev.type === 'hit' && ev.targetId === me && ev.actorId !== me) {
      // A bullet points to the shooter; an explosion, shell or drone hit has no zone and points to the blast position (BL-26).
      const shooter = ev.zone ? state.bots.find((b) => b.id === ev.actorId) : undefined
      const source = shooter?.pos ?? ev.pos
      const key = `${ev.tick}:${ev.actorId}` // the 8 pellets of one shot are 8 hit events and make one arc (BL-53)
      if (source && !arcKeys.has(key)) {
        arcKeys.add(key)
        addArc(source)
      }
    }
  }

  return {
    root,
    setSound(status) {
      sound.textContent = `Sound ${status}`
    },
    setScoreboard(open) {
      boardOpen = open
      board.style.display = open ? 'block' : 'none'
    },
    update(state, events, dtMs) {
      arcKeys.clear()
      for (const ev of events) onEvent(ev, state)
      score.textContent = `${state.score.A} – ${state.score.B}`
      timer.textContent = clockText(state.timeLeft)
      const feedLife = KILL_FEED.life * 1000
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i]!
        line.ageMs += dtMs
        if (line.ageMs >= feedLife) {
          line.el.remove()
          lines.splice(i, 1)
        } else line.el.style.opacity = String(Math.min(1, (feedLife - line.ageMs) / 1000)) // full for 4 s, then fades
      }
      if (boardOpen) fillBoard(state)
      const ended = state.phase === 'ended'
      end.style.display = ended ? 'flex' : 'none'
      if (ended) {
        const result = resultOf(state.score)
        end.dataset.result = result
        endResult.textContent = RESULT_TEXT[result]
        endScore.textContent = `${state.score.A} – ${state.score.B}`
      }
      updateHealth(state.player, dtMs)
      const showMaps = state.phase === 'live' || state.phase === 'paused'
      mapbox.style.display = mapboxFloor.style.display = showMaps ? 'block' : 'none'
      const radarData = showMaps ? radarModel(state, map, state.player.id) : null
      radar.style.display = radarData ? 'block' : 'none'
      if (showMaps) {
        const boxModel = mapBoxModel(state, map)
        mapboxFloor.textContent = boxModel.floorLabel
        paintMapbox(state, boxModel)
        if (radarData) paintRadar(radarData, state.player.team)
      }
      const scoped = scopeShown(state, state.player.id)
      scope.style.display = scoped ? 'block' : 'none'
      crosshair.style.display = scoped ? 'none' : 'block'
      const gap = crosshairGap(state)
      crosshair.dataset.gap = String(gap)
      for (const { side, e } of ticks) {
        const dx = side === 'left' ? -gap : side === 'right' ? gap : 0
        const dy = side === 'top' ? -gap : side === 'bottom' ? gap : 0
        e.style.transform = `translate(${dx}px,${dy}px)`
      }
      ammo.textContent = String(state.player.mag)
      slotLabels.forEach((e, i) => {
        const l = state.player.loadout
        const gun = l && [l.primary, l.primary2, l.secondary][i]
        e.textContent = gun ? `${i + 1} ${GUN_NAMES[gun]}` : ''
        e.classList.toggle('slot-active', state.player.slot === i)
        e.style.opacity = state.player.slot === i ? '1' : '0.6'
      })

      flashMs = Math.max(0, flashMs - dtMs)
      if (flash) {
        flash.classList.toggle('on', flashMs > 0)
        flash.style.opacity = flashMs > 0 ? '1' : '0'
      }
      if (vignette) {
        clockMs += dtMs
        hurtMs = Math.max(0, hurtMs - dtMs)
        const hp = state.player.alive ? state.player.hp : 0
        const low = state.player.alive && hp < HEALTH_BAR.lowHp
        // edge alpha 0.2 under 35 hp, pulsing between 0.15 and 0.25 with a period of 1.0 s; a hit lights it up for a moment
        const base = low ? VIGNETTE.low + VIGNETTE.swing * Math.sin((2 * Math.PI * clockMs) / VIGNETTE.periodMs) : 0
        const alpha = Math.max(base, (hurtMs / VIGNETTE.hurtMs) * VIGNETTE.hurt)
        vignette.style.opacity = String(alpha)
        vignette.dataset.alpha = String(alpha)
      }

      markerMs = Math.max(0, markerMs - dtMs)
      if (markerMs === 0) markerKind = ''
      marker.className = markerKind
      marker.style.opacity = markerKind ? '1' : '0'
      marker.style.color = markerKind === 'kill' ? '#ff4040' : '#ffffff'
      marker.textContent = markerKind === 'kill' ? '✕' : '×'

      const life = FEEDBACK.arc * 1000
      for (let i = live.length - 1; i >= 0; i--) {
        const arc = live[i]!
        arc.ageMs += dtMs
        if (arc.ageMs >= life) {
          arc.el.remove()
          live.splice(i, 1)
          continue
        }
        const angle = arcAngle(state.player, arc.source)
        arc.el.dataset.angle = String(angle)
        arc.el.style.transform = `rotate(${angle}deg)`
        arc.el.style.opacity = String(1 - arc.ageMs / life)
      }
    },
  }
}
