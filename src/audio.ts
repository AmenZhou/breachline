// Sound (BL-112): Web Audio with 54 CC0 recordings and synthesis. Reads state and events; never writes state (H2, H3). `createAudio({ ctx, loader })` is the
// seam: a test passes a fake context and a stub loader. No AudioContext exists before `startAudio()` (the Start click, a user gesture). Every number marked
// "proposed" in the spec is in `AUDIO`; the owner judges how it sounds at PLAYTEST. The only file with AudioContext, decodeAudioData and the audio URLs.
import type { MapData, Vec3 } from './map/map'
import { gunClassOf, type GunClass } from './render/guns'
import { stride } from './render/motion'
import { hash } from './render/look'
import { ZONE_STEPS, zoneAt, zonesOf } from './render/zones'
import { raycastBoxes, segmentClear } from './sim/raycast'
import { DEFAULT_SETTINGS, type Settings } from './settings'
import type { Actor, SimEvent, SimState } from './sim/state'
import { BODY, GUNS, HEALTH_BAR } from './sim/tuning'

/** The switch of H6: false is silence (no file is asked for, no context is made, nothing is logged). */
export const AUDIO = {
  enabled: true,
  speedOfSound: 343,
  maxVoices: 24,
  /** How many started voices `audio.voices` keeps for the tests and the console (the last ones). */
  recorded: 256,
  hrtfVoices: 6,
  panner: { refDistance: 4, rolloffFactor: 1.2 },
  fadeOut: 0.1,
  /** Muffling behind a solid box, a suppressor and a far shot (Hz, dB). */
  occluded: { hz: 900, db: -6 },
  suppressed: { hz: 2500, db: -10 },
  distant: { from: 40, hz: 4000, hzPerMetre: 25, minHz: 800, send: 0.4, nearSend: 0.15 },
  reverb: { outside: 1.0, inside: 0.4 },
  crackRadius: 2,
  casing: { delay: 0.35, range: 10 },
  footstepRange: 30,
  blast: { far: 40, ring: 8, ringSec: 1.5, lowpassSec: 1 },
  ambience: { thumpMin: 8, thumpMax: 25, thumpDb: -30, sea: { dbAtBounds: -12, silentAt: 60 } },
}

const BIG = ['shot_rifle', 'shot_smg', 'shot_pistol', 'shot_shotgun', 'blast_near', 'blast_far', 'mag_in', 'bolt', 'casing'] as const
const KENNEY = ['footstep_concrete', 'footstep_wood', 'footstep_grass', 'impact_metal_light', 'impact_mining', 'impact_wood_light', 'impact_soft_medium', 'impact_punch_medium', 'impact_plate_light'] as const
export type SoundName = (typeof BIG)[number] | `${(typeof KENNEY)[number]}_00${0 | 1 | 2 | 3 | 4}`
/** The 54 files: 9 recordings of BigSoundBank and 45 Kenney clips (relative to the page, like the textures). */
export const AUDIO_URLS: string[] = [...BIG.map((n) => `audio/${n}.ogg`), ...KENNEY.flatMap((n) => [0, 1, 2, 3, 4].map((i) => `audio/kenney/${n}_00${i}.ogg`))]

/** One class, one (file, playbackRate, gain) triple (range 0.8 to 1.1 proposed); the launcher has no file (synth whoosh). */
export const SHOT_SOUND: Record<GunClass, { file: (typeof BIG)[number] | null; rate: number; gain: number }> = {
  rifle: { file: 'shot_rifle', rate: 1, gain: 1 },
  marksman: { file: 'shot_rifle', rate: 0.92, gain: 1.05 },
  sniper: { file: 'shot_rifle', rate: 0.8, gain: 1.1 },
  lmg: { file: 'shot_rifle', rate: 0.96, gain: 0.9 },
  smg: { file: 'shot_smg', rate: 1, gain: 0.9 },
  pistol: { file: 'shot_pistol', rate: 1.1, gain: 0.8 },
  shotgun: { file: 'shot_shotgun', rate: 1, gain: 1.1 },
  launcher: { file: null, rate: 1, gain: 1 },
}
const CASING_RATE: Record<GunClass, number> = { pistol: 1.15, smg: 1.05, rifle: 1, lmg: 0.95, marksman: 0.9, shotgun: 0.8, sniper: 0.85, launcher: 1 }

/** The sea-wash gain by the listener's distance to the west bounds: -12 dB at 0 m, falling linearly to silence at 60 m (Longshore only). */
export function seaGain(distanceToWest: number): number {
  const s = AUDIO.ambience.sea
  return 10 ** (s.dbAtBounds / 20) * Math.max(0, 1 - distanceToWest / s.silentAt)
}
/** Delay in seconds of the n-th far thump, render-local (a hash, no sim random): 8 to 25 s. */
export const thumpDelay = (n: number): number => AUDIO.ambience.thumpMin + (AUDIO.ambience.thumpMax - AUDIO.ambience.thumpMin) * hash(n + 31)
const db = (x: number): number => 10 ** (x / 20)

/** What one started voice was, for the tests and the console (`audio.voices`). */
export interface Voice {
  kind: string
  file?: string
  rate: number
  gain: number
  at: number // start time (context seconds)
  end: number
  dist: number
  pos: Vec3 | null
  lowpass: number | null
  send: number
  hrtf: boolean
  pan: number
  cancelled: boolean
  bus: 'play' | 'ui'
  src: AudioScheduledSourceNode | null
}

export type SoundStatus = 'starting' | 'on' | 'blocked' | 'muted'

/** Output limiter between masterLp and the destination (proposed numbers, spec BL-112 "Limiter"). */
export const LIMITER = { threshold: -6, knee: 0, ratio: 20, attack: 0.001, release: 0.2 }

const leads = new WeakMap<AudioBuffer, number>()
/** Seconds of leading silence to skip: the first sample at or above 0.02 on any channel, minus 20 ms, never below 0 (0 when no sample is that loud). Cached per buffer. */
export function leadIn(buf: AudioBuffer): number {
  let lead = leads.get(buf)
  if (lead === undefined) {
    let first = Infinity
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch)
      for (let i = 0; i < d.length && i < first; i++) if (Math.abs(d[i]!) >= 0.02) first = i
    }
    lead = Number.isFinite(first) ? Math.max(0, first / buf.sampleRate - 0.02) : 0
    leads.set(buf, lead)
  }
  return lead
}

export interface AudioOptions {
  ctx?: AudioContext
  loader?: (url: string) => Promise<ArrayBuffer>
  map?: MapData
  settings?: Settings
}

export interface Audio {
  /** Fetches the 54 files as ArrayBuffers; decodes nothing (no context yet). Never throws; one console.warn when a file fails. */
  preload(): Promise<void>
  /** In the Start click: creates (or takes) the context, resumes it, builds the graph and decodes the fetched files. */
  startAudio(): Promise<void>
  /** Once per frame after `takeEvents`, with the same events and the game state. */
  update(state: SimState, events: SimEvent[], dtSec?: number): void
  /** A UI tick (any phase). */
  uiTick(): void
  skipped: number
  voices: Voice[]
  /** The live pieces the tests read. */
  readonly graph: { master: GainNode; play: GainNode; ui: GainNode; masterLp: BiquadFilterNode; limiter: DynamicsCompressorNode; reverbSeconds: number; running: Set<string>; sea: GainNode | null } | null
  /** What the HUD shows: starting (no graph or files yet), on, blocked (the context is not running after Start), muted (volume 0). */
  soundStatus(): SoundStatus
  readonly ctx: AudioContext | null
  readonly decoded: boolean
}

/** Fetches one file. A response that is not ok, is HTML (a dev server answers a missing path with its index page) or does not start with the Ogg pattern is a missing file. */
const defaultLoader = async (url: string): Promise<ArrayBuffer> => {
  const res = await fetch(`./${url}`) // same origin, resolved against the page like the textures
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  if (/text\/html/i.test(res.headers.get('content-type') ?? '')) throw new Error(`${url}: not an audio file`)
  const bytes = await res.arrayBuffer()
  if (new TextDecoder('latin1').decode(bytes.slice(0, 4)) !== 'OggS') throw new Error(`${url}: not an Ogg file`)
  return bytes
}

/** The footstep surface under a pair of feet: the box below them, else the ground zone of BL-111 (asphalt and worn concrete give the concrete steps, the cracked earth the earth sound). */
export function surfaceAt(map: MapData, pos: Vec3): 'concrete' | 'wood' | 'metal' | 'water' | 'earth' {
  const hit = raycastBoxes([pos[0], pos[1] + 0.3, pos[2]], [0, -1, 0], map.boxes, 0.6)
  if (hit) {
    const m = map.boxes[hit.index]!.material
    return m === 'wood' ? 'wood' : m === 'metal' || m === 'container' ? 'metal' : m === 'water' ? 'water' : 'concrete'
  }
  const zones = zonesOf(map.id)
  if (!zones) return 'earth'
  const k = zoneAt(zones, pos[0], pos[2])
  return k === 0 ? ZONE_STEPS.asphalt : k === 1 ? ZONE_STEPS.apron : ZONE_STEPS.earth
}

const eyeOf = (a: Actor): Vec3 => [a.pos[0], a.pos[1] + (a.stance === 'crouch' || a.stance === 'slide' ? BODY.eyeCrouch : BODY.eyeStand), a.pos[2]]
const dist3 = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const forwardOf = (yaw: number, pitch: number): Vec3 => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]
const actorOf = (s: SimState, id: number | undefined): Actor | undefined => (id === undefined ? undefined : s.player.id === id ? s.player : s.bots.find((b) => b.id === id))

export function createAudio(opts: AudioOptions = {}): Audio {
  const loader = opts.loader ?? defaultLoader
  const settings = opts.settings ?? DEFAULT_SETTINGS
  const map = opts.map
  const raw = new Map<string, ArrayBuffer>()
  const buffers = new Map<string, AudioBuffer>()
  let ctx: AudioContext | null = opts.ctx ?? null
  let g: Audio['graph'] = null
  let decoded = false
  let preloaded: Promise<void> | null = null
  const api = { skipped: 0, voices: [] as Voice[] }
  const active: Voice[] = []
  const pending: { actorId: number; v: Voice }[] = []
  const hurtKeys = new Set<string>() // tick:shooter pairs that have already sounded a hurt in this update
  let noise: AudioBuffer | null = null
  let convolver: ConvolverNode | null = null
  let irOut: AudioBuffer | null = null
  let irIn: AudioBuffer | null = null
  let sendIn = false
  let lastLive = false
  let lastSlot = -1
  let heart: { src: AudioBufferSourceNode; gain: GainNode } | null = null
  let wind = false
  let sea: GainNode | null = null
  let nextThump = 0
  let thumps = 0
  const prev = new Map<number, { phase: number; steps: number; grounded: boolean }>()
  const lastPos = { eye: [0, 0, 0] as Vec3 }

  const base = (): number => ctx!.currentTime

  // ---- loading ----------------------------------------------------------------------------------------------------------------
  const preload = (): Promise<void> => {
    if (!AUDIO.enabled) return Promise.resolve()
    preloaded ??= (async () => {
      const failed: string[] = []
      await Promise.all(
        AUDIO_URLS.map(async (url) => {
          try {
            raw.set(url, await loader(url))
          } catch {
            failed.push(url)
          }
        }),
      )
      if (failed.length > 0) console.warn(`audio: ${failed.length} of ${AUDIO_URLS.length} files not loaded and silent (${failed[0]}${failed.length > 1 ? ', ...' : ''})`)
    })()
    return preloaded
  }

  const makeNoise = (c: AudioContext): AudioBuffer => {
    const b = c.createBuffer(1, Math.floor(c.sampleRate * 2), c.sampleRate)
    const d = b.getChannelData(0)
    let s = 12345
    for (let i = 0; i < d.length; i++) {
      s = (s * 1664525 + 1013904223) >>> 0
      d[i] = (s / 2147483648 - 1) * 0.6
    }
    return b
  }
  /** The procedural room impulse response: noise with an exponential tail and a few early echoes at 60 to 150 ms. */
  const makeImpulse = (c: AudioContext, seconds: number): AudioBuffer => {
    const n = Math.floor(c.sampleRate * seconds)
    const b = c.createBuffer(2, n, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      let s = 777 + ch * 31
      for (let i = 0; i < n; i++) {
        s = (s * 1664525 + 1013904223) >>> 0
        d[i] = (s / 2147483648 - 1) * Math.exp((-6.9 * i) / n)
      }
      for (const [t, a] of [[0.06, 0.6], [0.09, 0.45], [0.15, 0.3]] as const) if (t * c.sampleRate < n) d[Math.floor(t * c.sampleRate)] += a
    }
    return b
  }

  const startAudio = async (): Promise<void> => {
    if (!AUDIO.enabled) return
    if (g) return void ctx?.resume().catch(() => {}) // a later click (resume) tries again
    if (!ctx) {
      const Ctor = (globalThis as unknown as { AudioContext?: new () => AudioContext; webkitAudioContext?: new () => AudioContext }).AudioContext ?? (globalThis as unknown as { webkitAudioContext?: new () => AudioContext }).webkitAudioContext
      if (!Ctor) return void console.warn('audio: this browser has no AudioContext; the game is silent') // C7 (review 2)
      ctx = new Ctor()
    }
    ctx.resume().catch(() => {}) // a refused resume (F4) is not a page error: the next click tries again
    const c = ctx
    setTimeout(() => {
      if (c.state !== undefined && c.state !== 'running') console.warn(`audio: the context is ${c.state} 1 s after Start; the game is silent until a click or key press resumes it`)
    }, 1000)
    const master = c.createGain()
    const masterLp = c.createBiquadFilter()
    masterLp.type = 'lowpass'
    masterLp.frequency.value = 22000
    const play = c.createGain()
    const ui = c.createGain()
    play.gain.value = 0 // only `live` is heard in play
    ui.gain.value = 1
    master.gain.value = settings.volume / 100
    play.connect(master)
    ui.connect(master)
    const limiter = c.createDynamicsCompressor()
    limiter.threshold.value = LIMITER.threshold
    limiter.knee.value = LIMITER.knee
    limiter.ratio.value = LIMITER.ratio
    limiter.attack.value = LIMITER.attack
    limiter.release.value = LIMITER.release
    master.connect(masterLp)
    masterLp.connect(limiter)
    limiter.connect(c.destination)
    noise = makeNoise(c)
    irOut = makeImpulse(c, AUDIO.reverb.outside)
    irIn = makeImpulse(c, AUDIO.reverb.inside)
    convolver = c.createConvolver()
    convolver.buffer = irOut
    convolver.connect(play)
    g = { master, play, ui, masterLp, limiter, reverbSeconds: AUDIO.reverb.outside, running: new Set(), sea: null }
    await preload()
    await Promise.all(
      [...raw].map(async ([url, bytes]) => {
        try {
          buffers.set(url, await c.decodeAudioData(bytes.slice(0)))
        } catch {
          console.warn(`audio: ${url} could not be decoded and is silent`)
        }
      }),
    )
    decoded = true
    raw.clear() // C3 (review 2): the fetched bytes are not needed once decoded
  }

  // ---- voices -----------------------------------------------------------------------------------------------------------------
  interface Spec {
    kind: string
    file?: string
    pos?: Vec3
    rate?: number
    gain?: number
    lowpass?: number
    highpass?: number
    send?: number
    delay?: number
    bus?: 'play' | 'ui'
    synth?: (c: AudioContext, out: AudioNode, t: number) => { dur: number; src: AudioScheduledSourceNode }
    owner?: number
  }
  const buffer = (name: string): AudioBuffer | null => buffers.get(name.includes('/') ? name : `audio/${name}.ogg`) ?? null

  /** Starts one voice: the buffer or the synth, an optional filter, a gain, a panner for a position, the shared reverb send and the bus. Returns null when dropped or skipped. */
  const start = (s: Spec): Voice | null => {
    const c = ctx!
    const now = c.currentTime
    const bus = s.bus ?? 'play'
    const d = s.pos ? dist3(lastPos.eye, s.pos) : 0
    const at = now + (s.delay ?? 0) + (s.pos ? d / AUDIO.speedOfSound : 0)
    let gain = s.gain ?? 1
    let lowpass = s.lowpass ?? null
    if (s.pos && !segmentClear(map?.boxes ?? [], lastPos.eye, s.pos, 'sight')) {
      lowpass = Math.min(lowpass ?? Infinity, AUDIO.occluded.hz)
      gain *= db(AUDIO.occluded.db)
    }
    const buf = s.file ? buffer(s.file) : null
    if (s.file && !buf) {
      api.skipped++
      return null
    }
    for (let i = active.length - 1; i >= 0; i--) if (active[i]!.end <= now) active.splice(i, 1)
    if (active.length >= AUDIO.maxVoices) {
      const far = active.reduce((a, b) => (b.dist > a.dist ? b : a))
      if (far.dist <= d) return null // the new voice is the farthest: dropped
      far.src?.stop()
      active.splice(active.indexOf(far), 1)
    }
    const out = c.createGain()
    out.gain.value = gain
    const chain: AudioNode[] = []
    if (lowpass !== null) {
      const f = c.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.value = lowpass
      chain.push(f)
    }
    if (s.highpass !== undefined) {
      const f = c.createBiquadFilter()
      f.type = 'highpass'
      f.frequency.value = s.highpass
      chain.push(f)
    }
    let panner: PannerNode | null = null
    if (s.pos) {
      panner = c.createPanner()
      panner.distanceModel = 'inverse'
      panner.refDistance = AUDIO.panner.refDistance
      panner.rolloffFactor = AUDIO.panner.rolloffFactor
      panner.panningModel = 'equalpower'
      panner.positionX.value = s.pos[0]
      panner.positionY.value = s.pos[1]
      panner.positionZ.value = s.pos[2]
    }
    for (let i = 0; i < chain.length; i++) chain[i]!.connect(chain[i + 1] ?? out)
    const entry = chain[0] ?? out
    let src: AudioScheduledSourceNode
    let dur: number
    let rate = s.rate ?? 1
    let lead = 0
    if (s.synth) {
      const r = s.synth(c, entry, at)
      src = r.src
      dur = r.dur
      rate = 1
    } else {
      const b = c.createBufferSource()
      b.buffer = buf
      b.playbackRate.value = rate
      src = b
      lead = buf ? leadIn(buf) : 0
      dur = ((buf?.duration ?? 0) - lead) / rate // the offset is in the file's own seconds; the rate scales only the time it takes
      b.connect(entry)
    }
    const head: AudioNode = panner ?? out
    if (panner) out.connect(panner)
    const sendGain = c.createGain()
    const send = s.send ?? (d >= AUDIO.distant.from ? AUDIO.distant.send : AUDIO.distant.nearSend)
    sendGain.gain.value = send
    head.connect(bus === 'ui' ? g!.ui : g!.play)
    if (bus === 'play') {
      head.connect(sendGain)
      sendGain.connect(convolver!)
    }
    if (s.synth) src.start(at)
    else (src as AudioBufferSourceNode).start(at, lead)
    if (s.synth) src.stop(at + dur) // a synthesised source is stopped after its length; a recording ends by itself
    const v: Voice = { kind: s.kind, file: s.file, rate, gain, at, end: at + dur, dist: d, pos: s.pos ? ([...s.pos] as Vec3) : null, lowpass, send: bus === 'play' ? send : 0, hrtf: false, pan: 0, cancelled: false, bus, src }
    active.push(v) // B2 (review 2): every voice counts toward the cap of 24; a voice with no position has distance 0, so it evicts the farthest and is evicted last
    if (panner) {
      const near = active.filter((a) => voicePanner.has(a) || a === v).sort((a, b) => a.dist - b.dist).slice(0, AUDIO.hrtfVoices)
      for (const a of active) a.hrtf = near.includes(a)
      panner.panningModel = v.hrtf ? 'HRTF' : 'equalpower'
      voicePanner.set(v, panner)
      for (const a of active) {
        const p = voicePanner.get(a)
        if (p) p.panningModel = a.hrtf ? 'HRTF' : 'equalpower'
      }
    }
    api.voices.push(v)
    if (api.voices.length > AUDIO.recorded) api.voices.splice(0, api.voices.length - AUDIO.recorded) // B2: a bounded record for the tests and the console
    if (s.owner !== undefined) pending.push({ actorId: s.owner, v })
    // B2: a finished voice lets go of its nodes and leaves `active` and `pending`
    const nodes: AudioNode[] = [src, out, sendGain, ...chain, ...(panner ? [panner] : [])]
    src.onended = () => {
      for (const n of nodes) n.disconnect()
      const a = active.indexOf(v)
      if (a >= 0) active.splice(a, 1)
      const p = pending.findIndex((x) => x.v === v)
      if (p >= 0) pending.splice(p, 1)
    }
    return v
  }
  const voicePanner = new WeakMap<Voice, PannerNode>()

  // ---- synthesised sounds (0 bytes) -------------------------------------------------------------------------------------------
  const osc = (type: OscillatorType, f0: number, f1: number, dur: number, peak = 1): Spec['synth'] => (c, out, t) => {
    const o = c.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.linearRampToValueAtTime(f1, t + dur)
    const e = c.createGain()
    e.gain.setValueAtTime(peak, t)
    e.gain.linearRampToValueAtTime(0, t + dur)
    o.connect(e)
    e.connect(out)
    return { dur, src: o } // start() starts and stops every source, once
  }
  /** Filtered noise: a band-pass or high-pass sweep from `f0` to `f1`. */
  const burst = (type: BiquadFilterType, f0: number, f1: number, dur: number, peak = 1): Spec['synth'] => (c, out, t) => {
    const b = c.createBufferSource()
    b.buffer = noise
    const f = c.createBiquadFilter()
    f.type = type
    f.frequency.setValueAtTime(f0, t)
    f.frequency.linearRampToValueAtTime(f1, t + dur)
    const e = c.createGain()
    e.gain.setValueAtTime(peak, t)
    e.gain.linearRampToValueAtTime(0, t + dur)
    b.connect(f)
    f.connect(e)
    e.connect(out)
    return { dur, src: b }
  }
  const tick = (pos?: Vec3, bus: 'play' | 'ui' = 'play', gain = 0.4): void => void start({ kind: 'tick', pos, bus, gain, synth: osc('square', 2500, 2500, 0.04) })
  const kinds = {
    body: (pos: Vec3) => start({ kind: 'body', pos, gain: 0.7, synth: osc('sine', 150, 45, 0.075) }),
    whoosh: (pos: Vec3) => {
      start({ kind: 'whoosh', pos, gain: 0.8, synth: burst('bandpass', 1500, 300, 0.5) })
      start({ kind: 'thump', pos, gain: 0.9, synth: osc('sine', 120, 40, 0.3) })
    },
    click: (pos?: Vec3, delay = 0) => start({ kind: 'click', pos, delay, gain: 0.5, synth: osc('square', 1800, 900, 0.02) }),
  }

  // ---- helpers over the state --------------------------------------------------------------------------------------------------
  const variant = (tick: number, id: number): string => `_00${Math.floor(hash(tick * 7 + id) * 5)}`
  const sample = (group: string, tickN: number, id: number, o: Partial<Spec> = {}): Voice | null => start({ kind: group, file: `audio/kenney/${group}${variant(tickN, id)}.ogg`, ...o })

  const impact = (material: string, ev: SimEvent): void => {
    const pos = ev.pos!
    const id = ev.actorId ?? 0
    if (material === 'metal' || material === 'container') {
      sample('impact_metal_light', ev.tick, id, { pos, gain: 0.8 })
      if (hash(ev.tick * 3 + id) < 0.3) start({ kind: 'ricochet', pos, gain: 0.3, synth: osc('sine', 4200, 2400, 0.25) })
    } else if (material === 'wood') sample('impact_wood_light', ev.tick, id, { pos, gain: 0.8 })
    else if (material === 'concrete') sample('impact_mining', ev.tick, id, { pos, gain: 0.8 })
    else sample('impact_soft_medium', ev.tick, id, { pos, gain: 0.8 })
  }
  /** The material of the box whose face holds a hit position (a render-side lookup), 'ground' when none does. */
  const materialAt = (pos: Vec3): string => {
    for (const b of map?.boxes ?? []) {
      const near = (i: number): boolean => pos[i]! >= b.min[i]! - 0.05 && pos[i]! <= b.max[i]! + 0.05
      if (near(0) && near(1) && near(2)) return b.material
    }
    return 'ground'
  }

  const crack = (ev: SimEvent, shooter: Actor, me: Actor, hits: SimEvent[]): void => {
    if (shooter.team === me.team || !ev.pos) return
    if (hits.some((h) => h.tick === ev.tick && h.actorId === ev.actorId && h.targetId === me.id)) return
    const dir = forwardOf(shooter.aimYaw, shooter.aimPitch)
    const e = eyeOf(me)
    const rel = [e[0] - ev.pos[0], e[1] - ev.pos[1], e[2] - ev.pos[2]]
    const t = rel[0]! * dir[0] + rel[1]! * dir[1] + rel[2]! * dir[2]
    if (t <= 0) return
    const closest: Vec3 = [ev.pos[0] + dir[0] * t, ev.pos[1] + dir[1] * t, ev.pos[2] + dir[2] * t]
    if (dist3(closest, e) > AUDIO.crackRadius) return
    const right: Vec3 = [Math.cos(me.aimYaw), 0, -Math.sin(me.aimYaw)]
    const side = (closest[0] - e[0]) * right[0] + (closest[2] - e[2]) * right[2]
    const v = start({ kind: 'crack', pos: closest, gain: 0.6, synth: burst('highpass', 6000, 2500, 0.05) })
    if (v) v.pan = Math.sign(side)
  }

  const footstep = (a: Actor, tickN: number, hearer: Vec3): void => {
    const s = map ? surfaceAt(map, a.pos) : 'earth'
    const pos = a.pos as Vec3
    if (dist3(hearer, pos) > AUDIO.footstepRange) return
    const sp = Math.hypot(a.vel[0], a.vel[2])
    const gain = Math.min(1, 0.4 + sp / 12)
    if (s === 'metal') sample('impact_metal_light', tickN, a.id, { pos, rate: 0.7, gain })
    else if (s === 'water') start({ kind: 'splash', pos, gain: 0.5, synth: burst('lowpass', 2500, 400, 0.25) })
    else if (s === 'earth') sample('footstep_grass', tickN, a.id, { pos, highpass: 800, gain })
    else sample(s === 'wood' ? 'footstep_wood' : 'footstep_concrete', tickN, a.id, { pos, gain })
  }

  const loops = (): void => {
    const c = ctx!
    const gr = g!
    if (!wind) {
      wind = true
      gr.running.add('wind')
      const w = c.createBufferSource()
      w.buffer = noise
      w.loop = true
      const f = c.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = 400
      const lfo = c.createOscillator()
      lfo.frequency.value = 0.1
      const lg = c.createGain()
      lg.gain.value = 0.03
      const out = c.createGain()
      out.gain.value = 0.06
      lfo.connect(lg)
      lg.connect(out.gain)
      w.connect(f)
      f.connect(out)
      out.connect(gr.play)
      w.start()
      lfo.start()
      if (map?.id === 'longshore') {
        const s = c.createBufferSource()
        s.buffer = noise
        s.loop = true
        const sf = c.createBiquadFilter()
        sf.type = 'bandpass'
        sf.frequency.value = 450
        sea = gr.sea = c.createGain()
        sea.gain.value = 0
        // B3 (review 2): the swell is its own stage (1 plus or minus 0.08) before the distance gain `sea`, so the distance gain is the true output and 0 is silence
        const swell = c.createGain()
        swell.gain.value = 1
        const sl = c.createOscillator()
        sl.frequency.value = 0.1
        const slg = c.createGain()
        slg.gain.value = 0.08
        sl.connect(slg)
        slg.connect(swell.gain)
        s.connect(sf)
        sf.connect(swell)
        swell.connect(sea)
        sea.connect(gr.play)
        s.start()
        sl.start()
        gr.running.add('sea')
      }
      nextThump = base() + thumpDelay(0)
    }
    if (sea && map) sea.gain.value = seaGain(lastPos.eye[0] - map.bounds.min[0])
    if (base() >= nextThump && buffers.size > 0) {
      thumps++
      nextThump = base() + thumpDelay(thumps)
      start({ kind: 'thump', file: 'blast_far', gain: db(AUDIO.ambience.thumpDb) })
    }
  }

  const heartbeat = (me: Actor): void => {
    const c = ctx!
    const low = me.alive && me.hp < HEALTH_BAR.lowHp
    if (low && !heart) {
      const b = c.createBuffer(1, Math.floor(c.sampleRate * 0.9), c.sampleRate)
      const d = b.getChannelData(0)
      for (const t0 of [0, 0.22]) for (let i = 0; i < c.sampleRate * 0.12; i++) d[Math.floor(t0 * c.sampleRate) + i] += Math.sin((2 * Math.PI * 55 * i) / c.sampleRate) * Math.exp(-i / (c.sampleRate * 0.03)) * 0.9
      const src = c.createBufferSource()
      src.buffer = b
      src.loop = true
      const gain = c.createGain()
      gain.gain.value = 0.8
      src.connect(gain)
      gain.connect(g!.play)
      src.start()
      heart = { src, gain }
      g!.running.add('heartbeat')
      api.voices.push({ kind: 'heartbeat', rate: 1, gain: 0.8, at: base(), end: Infinity, dist: 0, pos: null, lowpass: null, send: 0, hrtf: false, pan: 0, cancelled: false, bus: 'play', src })
    } else if (!low && heart) {
      heart.src.stop()
      heart = null
      g!.running.delete('heartbeat')
    }
  }

  const onEvent = (ev: SimEvent, state: SimState, hits: SimEvent[]): void => {
    const me = state.player
    const shooter = actorOf(state, ev.actorId)
    switch (ev.type) {
      case 'shot': {
        if (!ev.pos || !shooter) return
        for (let i = pending.length - 1; i >= 0; i--) if (pending[i]!.actorId === ev.actorId) {
          pending[i]!.v.cancelled = true
          pending[i]!.v.src?.stop()
          pending.splice(i, 1)
        }
        const cls = gunClassOf(ev.weapon ?? null)
        const row = SHOT_SOUND[cls]
        const d = dist3(lastPos.eye, ev.pos)
        const far = d >= AUDIO.distant.from
        const lowpass = ev.suppressed ? AUDIO.suppressed.hz : far ? Math.max(AUDIO.distant.minHz, AUDIO.distant.hz - (d - AUDIO.distant.from) * AUDIO.distant.hzPerMetre) : undefined
        const gain = row.gain * (ev.suppressed ? db(AUDIO.suppressed.db) : 1)
        if (row.file) start({ kind: 'shot', file: row.file, pos: ev.pos, rate: row.rate, gain, lowpass })
        else kinds.whoosh(ev.pos)
        if (!far) kinds.body(ev.pos)
        if (ev.suppressed) kinds.click(ev.pos)
        if (shooter.id === me.id || d <= AUDIO.casing.range) start({ kind: 'casing', file: 'casing', pos: [shooter.pos[0], shooter.pos[1] + 0.1, shooter.pos[2]], rate: CASING_RATE[cls], delay: AUDIO.casing.delay, gain: 0.5 })
        crack(ev, shooter, me, hits)
        return
      }
      case 'hit': {
        if (!ev.pos) return
        if (ev.targetId === undefined) return impact(materialAt(ev.pos), ev)
        if (ev.targetId === me.id) {
          // F6: a blast that hurts the player is a hurt too; F2: the pellets of one shot (one tick, one shooter) are one hurt sound
          const key = `${ev.tick}:${ev.actorId}`
          if (!hurtKeys.has(key)) {
            hurtKeys.add(key)
            start({ kind: 'hurt', file: 'audio/kenney/impact_punch_medium' + variant(ev.tick, ev.actorId ?? 0) + '.ogg', gain: 0.9, lowpass: 1200 })
          }
          return
        }
        if (!ev.zone) return // a blast hit on someone else: the explosion row sounds it
        // B1 (review 2): the pellets of one shot are one hitmarker tick and one impact per target
        const tickKey = `tick:${ev.tick}:${ev.actorId}`
        if (ev.actorId === me.id && !hurtKeys.has(tickKey)) {
          hurtKeys.add(tickKey)
          tick(undefined, 'play', 0.4)
        }
        const impactKey = `impact:${ev.tick}:${ev.actorId}:${ev.targetId}`
        if (hurtKeys.has(impactKey)) return
        hurtKeys.add(impactKey)
        sample(ev.zone === 'head' ? 'impact_plate_light' : 'impact_punch_medium', ev.tick, ev.actorId ?? 0, { pos: ev.pos, gain: 0.8 })
        return
      }
      case 'kill':
        if (ev.actorId === me.id && ev.targetId !== me.id) {
          start({ kind: 'kill', gain: 0.4, synth: osc('sine', 1500, 1500, 0.1) })
          start({ kind: 'kill', gain: 0.4, delay: 0.1, synth: osc('sine', 900, 900, 0.14) })
        }
        return
      case 'explosion': {
        if (ev.weapon !== 'petrel' || !ev.pos) return
        const d = dist3(lastPos.eye, ev.pos)
        start({ kind: 'blast', file: d >= AUDIO.blast.far ? 'blast_far' : 'blast_near', pos: ev.pos, gain: 1 })
        start({ kind: 'boom', pos: ev.pos, gain: 0.9, synth: osc('sine', 60, 40, 0.8) })
        start({ kind: 'debris', pos: ev.pos, delay: 0.1, gain: 0.3, synth: burst('highpass', 5000, 3000, 0.5) })
        if (d <= AUDIO.blast.ring) {
          start({ kind: 'ringing', gain: 0.15, synth: osc('sine', 4000, 4000, AUDIO.blast.ringSec) })
          const t = base()
          g!.masterLp.frequency.setValueAtTime(1000, t)
          g!.masterLp.frequency.linearRampToValueAtTime(22000, t + AUDIO.blast.lowpassSec)
        }
        return
      }
      case 'reload': {
        if (!ev.actorId || !shooter) return
        const row = GUNS[ev.weapon ?? '']
        if (!row) return
        const pos = shooter.pos as Vec3
        if (ev.done) return void kinds.click(pos)
        if (ev.weapon === 'breaker12') for (let t = 0.5; t <= row.reload + 1e-9; t += 0.5) { const v = kinds.click(pos, t); if (v) pending.push({ actorId: ev.actorId, v }) }
        start({ kind: 'mag', file: 'mag_in', pos, delay: row.reload * 0.3, gain: 0.6, owner: ev.actorId })
        start({ kind: 'bolt', file: 'bolt', pos, delay: row.reload * 0.75, gain: 0.6, owner: ev.actorId })
        return
      }
      case 'spawn':
        if (ev.actorId === me.id) start({ kind: 'spawn', gain: 0.3, synth: osc('sine', 500, 900, 0.18) })
        return
      case 'capture':
        start({ kind: 'capture', gain: 0.3, synth: osc('triangle', 660, 880, 0.3) })
        return
      case 'streak':
        start({ kind: 'streak', gain: 0.3, synth: osc('triangle', 440, 1320, 0.4) })
        return
      default:
    }
  }

  const update = (state: SimState, events: SimEvent[], dtSec = 1 / 60): void => {
    if (!AUDIO.enabled || !g || !ctx) return
    const me = state.player
    const gr = g
    const c = ctx
    if (!decoded || (c.state !== undefined && c.state !== 'running')) { // B6 (review 2): a suspended clock would queue every voice for the instant of the resume
      api.skipped += events.filter((e) => e.type === 'shot' || e.type === 'explosion' || e.type === 'hit').length
      return
    }
    gr.master.gain.value = settings.volume / 100
    lastPos.eye = eyeOf(me)
    const l = c.listener
    const f = forwardOf(me.aimYaw, me.aimPitch)
    l.positionX.value = lastPos.eye[0]
    l.positionY.value = lastPos.eye[1]
    l.positionZ.value = lastPos.eye[2]
    l.forwardX.value = f[0]
    l.forwardY.value = f[1]
    l.forwardZ.value = f[2]
    l.upX.value = 0
    l.upY.value = 1
    l.upZ.value = 0
    const inside = !!map?.buildings?.some((b) => lastPos.eye[0] >= b.x0 && lastPos.eye[0] <= b.x1 && lastPos.eye[2] >= b.z0 && lastPos.eye[2] <= b.z1 && lastPos.eye[1] < b.roofY)
    if (inside !== sendIn && convolver) {
      sendIn = inside
      convolver.buffer = inside ? irIn : irOut
      gr.reverbSeconds = inside ? AUDIO.reverb.inside : AUDIO.reverb.outside
    }
    // the phase gate: only `live` is heard in play; leaving it fades the bus out within 0.1 s
    const live = state.phase === 'live'
    if (live !== lastLive) {
      const t = base()
      gr.play.gain.setValueAtTime(live ? 0 : 1, t)
      gr.play.gain.linearRampToValueAtTime(live ? 1 : 0, t + (live ? 0 : AUDIO.fadeOut))
      lastLive = live
    }
    for (const ev of events) if (ev.type === 'match_end') start({ kind: 'match_end', bus: 'ui', gain: 0.4, synth: osc('triangle', 440, 220, 0.8) })
    if (live) {
      const hits = events.filter((e) => e.type === 'hit')
      hurtKeys.clear()
      for (const ev of events) onEvent(ev, state, hits)
      // render-side detection (the BL-69 amendment): footsteps from the swing phase, landing, weapon switch, the heartbeat
      for (const a of [me, ...state.bots]) {
        const st = prev.get(a.id) ?? { phase: 0, steps: 0, grounded: a.grounded }
        const speed = Math.hypot(a.vel[0], a.vel[2])
        const crouched = a.stance === 'crouch' || a.stance === 'slide'
        const walking = a.alive && a.grounded && speed >= 0.5 && (a.id === me.id || !crouched)
        if (walking) st.phase += (speed / stride(speed)) * dtSec
        const steps = Math.floor(2 * st.phase + 1e-9)
        if (walking && steps > st.steps) footstep(a, state.tick, lastPos.eye)
        st.steps = steps
        if (a.alive && a.grounded && !st.grounded && dist3(lastPos.eye, a.pos) <= AUDIO.footstepRange) {
          footstep(a, state.tick, lastPos.eye)
          start({ kind: 'land', pos: a.pos as Vec3, gain: 0.5, synth: osc('sine', 90, 40, 0.12) })
        }
        st.grounded = a.grounded
        prev.set(a.id, st)
      }
      if (lastSlot >= 0 && me.slot !== lastSlot) {
        start({ kind: 'switch', gain: 0.3, synth: burst('bandpass', 2000, 800, 0.12) })
        kinds.click()
      }
      lastSlot = me.slot
      heartbeat(me)
      loops()
    } else {
      lastSlot = me.slot
    }
  }

  const uiTick = (): void => {
    if (AUDIO.enabled && g && ctx) tick(undefined, 'ui', 0.3)
  }

  return {
    preload,
    startAudio,
    update,
    uiTick,
    get skipped() {
      return api.skipped
    },
    set skipped(n: number) {
      api.skipped = n
    },
    voices: api.voices,
    get graph() {
      return g
    },
    soundStatus(): SoundStatus {
      if (settings.volume <= 0) return 'muted'
      if (!g || !ctx) return 'starting'
      if (ctx.state !== undefined && ctx.state !== 'running') return 'blocked'
      return decoded ? 'on' : 'starting'
    },
    get ctx() {
      return ctx
    },
    get decoded() {
      return decoded
    },
  }
}
