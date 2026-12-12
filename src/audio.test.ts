import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AUDIO, AUDIO_URLS, SHOT_SOUND, createAudio, leadIn, seaGain, thumpDelay, type Audio, type Voice } from './audio'
import { createGame, debugState, startMatch, stepTicks, takeEvents } from './game'
import { longshore } from './map/longshore'
import type { MapData } from './map/map'
import { saltworks } from './map/saltworks'
import { gunClassOf } from './render/guns'
import { DEFAULT_SETTINGS, type Settings } from './settings'
import { type Actor, type Phase, type SimEvent, type SimState, createActor, createState, equip } from './sim/state'
import { GUNS, HEALTH_BAR } from './sim/tuning'
import { arena } from './testing/helpers'

// ---- a fake AudioContext: records what the module asks for ---------------------------------------------------------------------
class Param {
  value = 0
  calls: [string, number, number][] = []
  setValueAtTime(v: number, t: number): void {
    this.value = v
    this.calls.push(['set', v, t])
  }
  linearRampToValueAtTime(v: number, t: number): void {
    this.value = v
    this.calls.push(['ramp', v, t])
  }
}
class FakeNode {
  to: FakeNode[] = []
  connect(n: FakeNode): FakeNode {
    this.to.push(n)
    return n
  }
  disconnect(): void {
    this.to = []
  }
}
class FakeSource extends FakeNode {
  buffer: { duration: number } | null = null
  offset: number | undefined
  loop = false
  playbackRate = new Param()
  frequency = new Param()
  type = ''
  startedAt: number | null = null
  stopped = false
  onended: (() => void) | null = null
  start(when = 0, offset?: number): void {
    if (this.startedAt !== null) throw new Error('InvalidStateError: cannot call start more than once')
    this.startedAt = when
    this.offset = offset
  }
  stop(when?: number): void {
    if (this.startedAt === null) throw new Error('InvalidStateError: cannot call stop without calling start first')
    if (when === undefined) this.stopped = true
  }
}
interface Fake {
  currentTime: number
  sampleRate: number
  destination: FakeNode
  listener: Record<string, Param>
  resumed: number
  suspended: number
  decoded: number
  made: { gains: (FakeNode & { gain: Param })[]; panners: (FakeNode & { panningModel: string; positionX: Param })[]; sources: FakeSource[]; filters: (FakeNode & { type: string; frequency: Param })[]; buffers: { duration: number }[]; convolvers: (FakeNode & { buffer: { duration: number } | null })[]; compressors: (FakeNode & Record<'threshold' | 'knee' | 'ratio' | 'attack' | 'release', Param>)[] }
  [k: string]: unknown
}
/** A decoded file: 1 s at 8 kHz, loud from the first sample, or silent for the first `quiet` seconds. */
const loudBuffer = (quiet = 0, seconds = 1) => {
  const data = new Float32Array(8000 * seconds).fill(0.5)
  data.fill(0, 0, Math.round(quiet * 8000))
  return { duration: seconds, sampleRate: 8000, numberOfChannels: 1, getChannelData: () => data }
}
function makeCtx(decodeFails = false): Fake & AudioContext {
  const made: Fake['made'] = { gains: [], panners: [], sources: [], filters: [], buffers: [], convolvers: [], compressors: [] }
  const listener: Record<string, Param> = {}
  for (const k of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']) listener[k] = new Param()
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    destination: new FakeNode(),
    listener,
    made,
    resumed: 0,
    suspended: 0,
    decoded: 0,
    state: 'running',
    resume() {
      ctx.resumed++
      return Promise.resolve()
    },
    suspend() {
      ctx.suspended++
      return Promise.resolve()
    },
    decodeAudioData(_b: ArrayBuffer) {
      ctx.decoded++
      return decodeFails ? Promise.reject(new Error('bad')) : Promise.resolve(loudBuffer())
    },
    createDynamicsCompressor() {
      const n = Object.assign(new FakeNode(), { threshold: new Param(), knee: new Param(), ratio: new Param(), attack: new Param(), release: new Param() })
      made.compressors.push(n)
      return n
    },
    createGain() {
      const n = Object.assign(new FakeNode(), { gain: new Param() })
      n.gain.value = 1
      made.gains.push(n)
      return n
    },
    createPanner() {
      const n = Object.assign(new FakeNode(), { panningModel: 'equalpower', positionX: new Param(), positionY: new Param(), positionZ: new Param(), distanceModel: '', refDistance: 0, rolloffFactor: 0 })
      made.panners.push(n)
      return n
    },
    createBiquadFilter() {
      const n = Object.assign(new FakeNode(), { type: '', frequency: new Param() })
      made.filters.push(n)
      return n
    },
    createConvolver() {
      const n = Object.assign(new FakeNode(), { buffer: null as { duration: number } | null })
      made.convolvers.push(n)
      return n
    },
    createBufferSource() {
      const s = new FakeSource()
      made.sources.push(s)
      return s
    },
    createOscillator() {
      const s = new FakeSource()
      made.sources.push(s)
      return s
    },
    createBuffer(ch: number, len: number, sr: number) {
      const b = { duration: len / sr, getChannelData: () => new Float32Array(len), channels: ch }
      made.buffers.push(b)
      return b
    },
  }
  return ctx as unknown as Fake & AudioContext
}

const loaderOk = (urls: string[] = []) => (u: string): Promise<ArrayBuffer> => {
  urls.push(u)
  return Promise.resolve(new ArrayBuffer(8))
}
/** A started audio on `map`, decoded, with every file present (a 1 s buffer each). */
async function boot(map: MapData = arena(), settings: Settings = { ...DEFAULT_SETTINGS }) {
  const ctx = makeCtx()
  const audio = createAudio({ ctx, loader: loaderOk(), map, settings })
  await audio.startAudio()
  return { ctx, audio }
}
const world = (map: MapData = arena(), phase: Phase = 'live'): SimState => {
  const s = createState(map, { mode: 'tdm', difficulty: 'regular', seed: 1 }, phase)
  s.player.pos = [50, 0, 50]
  return s
}
const bot = (s: SimState, id: number, pos: [number, number, number], team: 'A' | 'B' = 'B', weapon = 'kestrel'): Actor => {
  const a = createActor(id, team, pos, 0)
  equip(a, weapon, 'p10')
  s.bots.push(a)
  return a
}
const shot = (o: Partial<SimEvent> = {}): SimEvent => ({ type: 'shot', tick: 1, actorId: 2, pos: [50, 1.65, 10], weapon: 'kestrel', suppressed: false, ...o })
const voicesOf = (a: Audio, kind: string): Voice[] => a.voices.filter((v) => v.kind === kind)
const stopped = (v: Voice): boolean => (v.src as unknown as FakeSource).stopped
const activeVoices = (a: Audio, now: number): Voice[] => a.voices.filter((v) => v.end > now && !stopped(v) && !v.cancelled && v.pos !== null)

afterEach(() => {
  AUDIO.enabled = true
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('sound (BL-112)', () => {
  it('no AudioContext exists after import and after createAudio({ loader }) with a stub loader (a spy on the global constructor); with no ctx option, startAudio() creates and resumes one, and the context is never suspended in any phase; with a fake ctx passed, the fake is used', async () => {
    const made: (Fake & AudioContext)[] = []
    class Spy {
      constructor() {
        const c = makeCtx()
        made.push(c)
        return c as unknown as Spy
      }
    }
    vi.stubGlobal('AudioContext', Spy)
    const audio = createAudio({ loader: loaderOk(), map: arena() })
    await audio.preload()
    expect(made).toHaveLength(0)
    await audio.startAudio()
    expect(made).toHaveLength(1)
    expect(made[0]!.resumed).toBeGreaterThan(0)
    for (const phase of ['menu', 'loadout', 'live', 'paused', 'ended'] as Phase[]) audio.update(world(arena(), phase), [], 0.1)
    expect(made[0]!.suspended).toBe(0)
    const fake = makeCtx()
    const b = createAudio({ ctx: fake, loader: loaderOk(), map: arena() })
    await b.startAudio()
    expect(made).toHaveLength(1) // the fake was used, no second real one
    expect(fake.resumed).toBeGreaterThan(0)
    expect(b.ctx).toBe(fake)
  })

  it('preload() asks the stub loader for each of the 54 URLs once and decodes none; startAudio() then decodes all 54 with the fake context; a shot event before the decode ended starts no voice and raises audio.skipped by 1 with no console.warn, one after it starts a voice', async () => {
    const urls: string[] = []
    const ctx = makeCtx()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const audio = createAudio({ ctx, loader: loaderOk(urls), map: arena() })
    await audio.preload()
    expect(urls).toHaveLength(54)
    expect(new Set(urls).size).toBe(54)
    expect(urls).toEqual(AUDIO_URLS)
    expect(ctx.decoded).toBe(0)
    const started = audio.startAudio() // the graph is built at once, the decoding takes a moment
    const s = world()
    bot(s, 2, [50, 0, 10])
    audio.update(s, [shot({ pos: [50, 1.65, 40] })], 1 / 60) // 10 m away: the body layer would start at once
    expect(audio.voices).toHaveLength(0)
    expect(audio.skipped).toBe(1)
    expect(warn).not.toHaveBeenCalled()
    await started
    expect(ctx.decoded).toBe(54)
    audio.update(s, [shot({ tick: 2 })], 1 / 60)
    expect(audio.voices.length).toBeGreaterThan(0)
    expect(audio.skipped).toBe(1)
  })

  it('in phases menu, loadout, paused and ended no in-play voice (shot, step, impact, ambience, crack, heartbeat) starts and the in-play bus gain is 0, a voice playing at the phase change is faded out within 0.1 s, while the UI tick and the match_end sound start in every phase; in live all of them start', async () => {
    for (const phase of ['menu', 'loadout', 'paused', 'ended'] as Phase[]) {
      const { audio } = await boot(arena([{ min: [48, 0, 25], max: [52, 3, 26], material: 'concrete' }]))
      const s = world(arena([{ min: [48, 0, 25], max: [52, 3, 26] }]), phase)
      bot(s, 2, [50, 0, 30])
      s.player.hp = 20
      s.bots[0]!.vel = [0, 0, -4.5]
      const events = [shot(), { type: 'hit', tick: 1, actorId: 2, pos: [50, 1, 25], normal: [0, 0, 1], weapon: 'kestrel' } as SimEvent, { type: 'match_end', tick: 1, winner: 'A', scores: { A: 1, B: 0 } } as SimEvent]
      for (let i = 0; i < 30; i++) audio.update(s, i === 0 ? events : [], 1 / 60)
      expect(audio.voices.filter((v) => v.bus === 'play'), phase).toHaveLength(0)
      expect(audio.graph!.play.gain.value, phase).toBe(0)
      expect(audio.graph!.running.size, phase).toBe(0)
      expect(voicesOf(audio, 'match_end'), phase).toHaveLength(1)
      audio.uiTick()
      expect(voicesOf(audio, 'tick').filter((v) => v.bus === 'ui'), phase).toHaveLength(1)
    }
    const map = arena([{ min: [48, 0, 25], max: [52, 3, 26], material: 'concrete' }])
    const { ctx, audio } = await boot(map)
    const s = world(map)
    bot(s, 2, [50, 0, 30])
    s.player.hp = 20
    s.bots[0]!.vel = [0, 0, -4.5]
    s.bots[0]!.aimYaw = 0.02
    audio.update(s, [shot(), { type: 'hit', tick: 1, actorId: 2, pos: [50, 1, 25], normal: [0, 0, 1], weapon: 'kestrel' } as SimEvent, { type: 'match_end', tick: 1, winner: 'A', scores: { A: 1, B: 0 } } as SimEvent], 1 / 60)
    for (let i = 0; i < 30; i++) audio.update(s, [], 1 / 60)
    for (const k of ['shot', 'impact_mining', 'heartbeat', 'match_end']) expect(voicesOf(audio, k).length, k).toBeGreaterThan(0)
    expect(audio.graph!.running.has('wind')).toBe(true)
    expect(audio.voices.some((v) => v.kind.startsWith('footstep'))).toBe(true)
    expect(audio.graph!.play.gain.value).toBe(1)
    ctx.currentTime = 5
    s.phase = 'paused'
    audio.update(s, [], 1 / 60)
    const last = (audio.graph!.play.gain as unknown as Param).calls.at(-1)!
    expect(last[0]).toBe('ramp')
    expect(last[1]).toBe(0)
    expect(last[2] - 5).toBeLessThanOrEqual(0.1 + 1e-9)
  })

  it('with AUDIO.enabled false createAudio asks the loader for no file, startAudio() creates no AudioContext, no voice starts for any event and nothing is logged', async () => {
    AUDIO.enabled = false
    const urls: string[] = []
    const made: unknown[] = []
    vi.stubGlobal('AudioContext', class { constructor() { made.push(1) } })
    const logged = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'log'), vi.spyOn(console, 'error')]
    const audio = createAudio({ loader: loaderOk(urls), map: arena() })
    await audio.preload()
    await audio.startAudio()
    const s = world()
    bot(s, 2, [50, 0, 10])
    audio.update(s, [shot(), { type: 'explosion', tick: 1, actorId: 2, pos: [50, 1, 40], weapon: 'petrel' }], 1 / 60)
    audio.uiTick()
    expect(urls).toEqual([])
    expect(made).toEqual([])
    expect(audio.voices).toEqual([])
    for (const l of logged) expect(l).not.toHaveBeenCalled()
  })

  it('the master gain equals volume / 100 and a setting of 0 gives 0', async () => {
    for (const [volume, gain] of [[80, 0.8], [35, 0.35], [100, 1], [0, 0]] as const) {
      const { audio } = await boot(arena(), { ...DEFAULT_SETTINGS, volume })
      audio.update(world(), [], 1 / 60)
      expect(audio.graph!.master.gain.value).toBeCloseTo(gain, 12)
    }
    const settings = { ...DEFAULT_SETTINGS, volume: 50 }
    const { audio } = await boot(arena(), settings)
    settings.volume = 0
    audio.update(world(), [], 1 / 60)
    expect(audio.graph!.master.gain.value).toBe(0)
  })

  it('each of the 8 gun classes maps to its own (file, playbackRate, gain) triple, the five original guns (p10, hornet, kestrel, breaker12, longwatch) differ from one another, guns of one class share the sound (hornet and wren, gannet and hailstone), suppressed adds the 2.5 kHz low-pass and -10 dB', async () => {
    const triples = Object.entries(SHOT_SOUND).map(([cls, r]) => [cls, `${r.file}|${r.rate}|${r.gain}`] as const)
    expect(triples).toHaveLength(8)
    expect(new Set(triples.map((t) => t[1])).size).toBe(8)
    for (const [, r] of Object.entries(SHOT_SOUND)) {
      expect(r.rate).toBeGreaterThanOrEqual(0.8)
      expect(r.rate).toBeLessThanOrEqual(1.1 + 1e-9)
    }
    const tripleOf = (gun: string): string => {
      const r = SHOT_SOUND[gunClassOf(gun)]
      return `${r.file}|${r.rate}|${r.gain}`
    }
    expect(new Set(['p10', 'hornet', 'kestrel', 'breaker12', 'longwatch'].map(tripleOf)).size).toBe(5)
    expect(tripleOf('hornet')).toBe(tripleOf('wren'))
    expect(tripleOf('gannet')).toBe(tripleOf('hailstone'))
    // heard: each gun starts a voice with its class's triple; suppressed adds the low-pass and -10 dB
    const { audio } = await boot()
    const s = world()
    bot(s, 2, [50, 0, 20])
    let t = 1
    for (const gun of Object.keys(GUNS)) {
      audio.update(s, [shot({ tick: t++, weapon: gun, pos: [50, 1.65, 20] })], 1 / 60)
      const v = audio.voices.filter((x) => x.kind === 'shot' || x.kind === 'whoosh').at(-1)!
      const row = SHOT_SOUND[gunClassOf(gun)]
      if (row.file) {
        expect(v.file, gun).toBe(`${row.file}`)
        expect(v.rate, gun).toBe(row.rate)
        expect(v.gain, gun).toBeCloseTo(row.gain, 12)
      } else expect(v.kind, gun).toBe('whoosh')
    }
    audio.update(s, [shot({ tick: 99, suppressed: true, pos: [50, 1.65, 20] })], 1 / 60)
    const sup = voicesOf(audio, 'shot').at(-1)!
    expect(sup.lowpass).toBe(2500)
    expect(sup.gain).toBeCloseTo(SHOT_SOUND.rifle.gain * 10 ** (-10 / 20), 12)
  })

  it('a shot, hit (box and soldier), kill, explosion, reload start and done, spawn, capture, streak and match_end event each start the sound of the table, by surface for a box hit', async () => {
    const map = arena([
      { min: [10, 0, 10], max: [12, 3, 12], material: 'concrete' },
      { min: [20, 0, 10], max: [22, 3, 12], material: 'metal' },
      { min: [30, 0, 10], max: [32, 3, 12], material: 'wood' },
    ])
    const { audio } = await boot(map)
    const s = world(map)
    const b = bot(s, 2, [50, 0, 45])
    const ev = (e: Partial<SimEvent> & { type: SimEvent['type'] }): SimEvent => ({ tick: 1, actorId: 2, ...e })
    const kinds = (): string[] => audio.voices.map((v) => v.kind)
    const run = (e: SimEvent[]): string[] => {
      audio.voices.length = 0
      audio.update(s, e, 1 / 60)
      return kinds()
    }
    expect(run([shot({ pos: [50, 1.65, 45] })])).toEqual(expect.arrayContaining(['shot', 'body', 'casing']))
    const wall = (x: number): SimEvent => ev({ type: 'hit', pos: [x, 1, 11], normal: [0, -1, 0], weapon: 'kestrel' })
    expect(run([wall(11)])).toEqual(['impact_mining'])
    expect(run([wall(21)]).includes('impact_metal_light')).toBe(true)
    expect(run([wall(31)])).toEqual(['impact_wood_light'])
    expect(run([ev({ type: 'hit', pos: [60, 1, 60], normal: [0, 1, 0], weapon: 'kestrel' })])).toEqual(['impact_soft_medium'])
    expect(run([ev({ type: 'hit', actorId: 2, targetId: 3, zone: 'body', pos: [55, 1, 40], weapon: 'kestrel', damage: 30 })])).toEqual(['impact_punch_medium'])
    expect(run([ev({ type: 'hit', actorId: 2, targetId: 3, zone: 'head', pos: [55, 1.7, 40], weapon: 'kestrel', damage: 45 })])).toEqual(['impact_plate_light'])
    expect(run([ev({ type: 'hit', actorId: 1, targetId: 2, zone: 'body', pos: [50, 1, 10], weapon: 'kestrel', damage: 30 })])).toEqual(['tick', 'impact_punch_medium'])
    expect(run([ev({ type: 'kill', actorId: 1, targetId: 2, weapon: 'kestrel' })])).toEqual(['kill', 'kill'])
    expect(run([ev({ type: 'explosion', actorId: 1, pos: [50, 1, 30], weapon: 'petrel' })])).toEqual(expect.arrayContaining(['blast', 'boom', 'debris']))
    expect(run([ev({ type: 'reload', weapon: 'kestrel', done: false })])).toEqual(['mag', 'bolt'])
    expect(run([ev({ type: 'reload', weapon: 'kestrel', done: true })])).toEqual(['click'])
    expect(run([ev({ type: 'spawn', actorId: 1, pos: [50, 0, 50] })])).toEqual(['spawn'])
    expect(run([ev({ type: 'capture', point: 'A' })])).toEqual(['capture'])
    expect(run([ev({ type: 'streak', actorId: 1 })])).toEqual(['streak'])
    expect(run([ev({ type: 'match_end', winner: 'A', scores: { A: 1, B: 0 } })])).toEqual(['match_end'])
    void b
  })

  it('a shot 40 m from the listener starts 117 ms late (within 5 ms) and one at 150 m starts 437 ms late; a shot 3 m away starts within 10 ms of d / 343 (8.7 ms, computed)', async () => {
    const { ctx, audio } = await boot()
    const s = world()
    bot(s, 2, [50, 0, 10])
    const lateMs = (pos: [number, number, number], tick: number): number => {
      audio.update(s, [shot({ tick, pos })], 1 / 60)
      const v = audio.voices.filter((x) => x.kind === 'shot').at(-1)!
      return (v.at - ctx.currentTime) * 1000
    }
    const eye = 1.65
    expect(Math.abs(lateMs([50, eye, 10], 1) - 117)).toBeLessThan(5) // 40 m, the eye heights are equal
    expect(Math.abs(lateMs([50, eye, -100], 2) - 437)).toBeLessThan(5)
    expect(Math.abs(lateMs([50, eye, 47], 3) - 8.7)).toBeLessThan(10)
  })

  it('a voice behind a solid box is low-passed to 900 Hz and quieter by 6 dB; one behind glass only is not (the sight rule)', async () => {
    for (const [material, muffled] of [['concrete', true], ['glass', false]] as const) {
      const map = arena([{ min: [40, 0, 29], max: [60, 4, 31], material }])
      const { audio } = await boot(map)
      const s = world(map)
      bot(s, 2, [50, 0, 10])
      audio.update(s, [shot({ pos: [50, 1.65, 20] })], 1 / 60)
      const v = voicesOf(audio, 'shot')[0]!
      expect(v.lowpass, material).toBe(muffled ? 900 : null)
      expect(v.gain, material).toBeCloseTo(muffled ? SHOT_SOUND.rifle.gain * 10 ** (-6 / 20) : SHOT_SOUND.rifle.gain, 12)
    }
  })

  it('at most 24 voices play, the farthest is dropped, and at most 6 use HRTF', async () => {
    const { ctx, audio } = await boot()
    const s = world()
    bot(s, 2, [50, 0, -100])
    const now = ctx.currentTime
    const dists = Array.from({ length: 40 }, (_, i) => 50 + i)
    audio.update(s, dists.map((d, i) => shot({ tick: i + 1, pos: [50, 1.65, 50 - d], weapon: 'kestrel' })), 1 / 60)
    // the ten dropped shots are the farthest, and a nearer voice evicts the farthest still playing
    const all = (): Voice[] => activeVoices(audio, now)
    expect(all().length).toBe(24)
    expect(Math.max(...all().map((v) => v.dist))).toBeLessThan(50 + 24 + 1e-9)
    audio.update(s, [shot({ tick: 99, pos: [50, 1.65, 50 - 200] })], 1 / 60)
    expect(all().some((v) => v.dist > 190)).toBe(false) // a voice farther than all that play is dropped
    audio.update(s, [shot({ tick: 100, pos: [50, 1.65, 50 - 10] })], 1 / 60)
    expect(all().length).toBe(24)
    expect(Math.min(...all().map((v) => v.dist))).toBeCloseTo(10, 6)
    expect(Math.max(...all().map((v) => v.dist))).toBeLessThan(50 + 23) // the farthest were evicted by the nearer ones
    const hrtf = all().filter((v) => v.hrtf)
    expect(hrtf.length).toBeLessThanOrEqual(6)
    expect(hrtf.length).toBe(6)
    const sorted = all().sort((a, b) => a.dist - b.dist)
    expect(sorted.slice(0, 6).every((v) => v.hrtf)).toBe(true)
  })

  it('footsteps follow the swing phase: a bot walking 3 m at a constant 4.5 m/s gives exactly 2 footsteps (one at each half cycle, the phase starts at 0 and the first step is at half a cycle: floor(2 x 3 m / stride(4.5) 2.4 m) = floor(2.5) = 2) and 6 m at a constant 6.5 m/s exactly 3 (floor(2 x 6 / stride(6.5) 3.8) = floor(3.16) = 3), the test feeding the speed with no ramp; surface by the box under the feet, and with no box under the feet by the ground zone (asphalt and worn concrete the concrete steps, earth the earth sound); landing on grounded false to true; a switch on a slot change', async () => {
    const walk = async (speed: number, metres: number): Promise<number> => {
      const { audio } = await boot()
      const s = world()
      const b = bot(s, 2, [50, 0, 40], 'B')
      b.vel = [0, 0, -speed]
      const frames = 60
      const dt = metres / speed / frames
      audio.update(s, [], dt) // first sight of the bot: the phase starts at 0
      audio.voices.length = 0
      for (let i = 0; i < frames; i++) {
        b.pos[2] -= speed * dt
        s.tick++
        audio.update(s, [], dt)
      }
      return audio.voices.filter((v) => v.kind.startsWith('footstep') || v.kind.startsWith('impact_metal')).length
    }
    expect(await walk(4.5, 3)).toBe(2)
    expect(await walk(6.5, 6)).toBe(3)
    // surface: the box under the feet, else the zone
    const { surfaceAt } = await import('./audio')
    const m = arena([{ min: [40, 0, 40], max: [44, 0.2, 44], material: 'wood' }, { min: [60, 0, 40], max: [64, 0.2, 44], material: 'metal' }, { min: [70, 0, 40], max: [74, 0.2, 44], material: 'water' }])
    expect(surfaceAt(m, [42, 0.2, 42])).toBe('wood')
    expect(surfaceAt(m, [62, 0.2, 42])).toBe('metal')
    expect(surfaceAt(m, [72, 0.2, 42])).toBe('water')
    expect(surfaceAt(m, [10, 0, 10])).toBe('earth') // a map with no zone table is earth alone
    const open = { ...saltworks, boxes: [] }
    expect(surfaceAt(open, [20, 0, 30])).toBe('concrete') // the haul road (asphalt)
    expect(surfaceAt(open, [20, 0, 10])).toBe('concrete') // the processing yard (worn concrete)
    expect(surfaceAt(open, [2, 0, 2])).toBe('earth')
    // the earth sound is the high-passed grass step; wood is the wood step
    const { audio: a2 } = await boot(m)
    const s2 = world(m)
    const b2 = bot(s2, 2, [42, 0.2, 42])
    b2.vel = [0, 0, -4.5]
    a2.update(s2, [], 0.01)
    for (let i = 0; i < 60; i++) a2.update(s2, [], 0.01)
    expect(a2.voices.some((v) => v.kind === 'footstep_wood')).toBe(true)
    const { audio: a3 } = await boot()
    const s3 = world()
    const b3 = bot(s3, 2, [50, 0, 40])
    b3.vel = [0, 0, -4.5]
    for (let i = 0; i < 61; i++) a3.update(s3, [], 0.01)
    const step = a3.voices.find((v) => v.kind === 'footstep_grass')!
    expect(step).toBeTruthy()
    // landing and the weapon switch
    const { audio: a4 } = await boot()
    const s4 = world()
    s4.player.grounded = false
    a4.update(s4, [], 1 / 60)
    s4.player.grounded = true
    a4.update(s4, [], 1 / 60)
    a4.update(s4, [], 1 / 60)
    expect(voicesOf(a4, 'land')).toHaveLength(1)
    expect(voicesOf(a4, 'switch')).toHaveLength(0) // no switch sound while the slot does not change
    s4.player.slot = 1
    a4.update(s4, [], 1 / 60)
    expect(voicesOf(a4, 'switch')).toHaveLength(1)
  })

  it("a Petrel explosion event plays the explosion row; an explosion event with a 'shell' type, a grenade or a drone starts nothing (none exists in the sim)", async () => {
    const { audio } = await boot()
    const s = world()
    audio.update(s, [{ type: 'explosion', tick: 1, actorId: 1, pos: [50, 1, 20], weapon: 'petrel' }], 1 / 60)
    expect(voicesOf(audio, 'blast')).toHaveLength(1)
    expect(voicesOf(audio, 'boom')).toHaveLength(1)
    expect(voicesOf(audio, 'debris')).toHaveLength(1)
    const n = audio.voices.length
    audio.update(s, [{ type: 'shell', tick: 2, actorId: 1, pos: [50, 1, 20], weapon: 'barrage' }, { type: 'explosion', tick: 2, actorId: 1, pos: [50, 1, 20], weapon: 'frag' }, { type: 'explosion', tick: 2, actorId: 1, pos: [50, 1, 20], weapon: 'wasp' }], 1 / 60)
    expect(audio.voices.length).toBe(n)
  })

  it('bullet crack: an enemy shot whose line passes the player at 1.9 m starts the crack voice, panned to the side of the pass (the sign of the pan is the side), one passing at 2.1 m or that hits the player does not', async () => {
    const run = async (offset: number, hitsPlayer = false, team: 'A' | 'B' = 'B') => {
      const { ctx, audio } = await boot()
      const s = world()
      const b = bot(s, 2, [50 + offset, 0, 10], team)
      b.aimYaw = Math.PI // the player is at z 50, behind the shooter (+z), so the shooter faces +z
      const events: SimEvent[] = [shot({ pos: [50 + offset, 1.65, 10] })]
      if (hitsPlayer) events.push({ type: 'hit', tick: 1, actorId: 2, targetId: 1, zone: 'body', pos: [50, 1, 50], weapon: 'kestrel', damage: 30 })
      audio.update(s, events, 1 / 60)
      lastPannerX = ctx.made.panners.at(-1)?.positionX.value ?? NaN
      lastPannerZ = (ctx.made.panners.at(-1) as unknown as { positionZ: { value: number } } | undefined)?.positionZ.value ?? NaN
      return voicesOf(audio, 'crack')
    }
    let lastPannerX = NaN
    let lastPannerZ = NaN
    // the shooter is 1.9 m to the right of (x +) / left of the player's line; the player faces -z (yaw 0), so +x is to the right
    const right = await run(1.9)
    expect(right).toHaveLength(1)
    expect(right[0]!.pan).toBe(1)
    expect(lastPannerX).toBeCloseTo(51.9, 6) // F5 (review 2): the panner itself sits on the side of the pass, at the closest point, not at the shooter (z 10)
    expect(lastPannerZ).toBeCloseTo(50, 6)
    const left = await run(-1.9)
    expect(left).toHaveLength(1)
    expect(left[0]!.pan).toBe(-1)
    expect(lastPannerX).toBeCloseTo(48.1, 6)
    expect(await run(2.1)).toHaveLength(0)
    expect(await run(1.9, true)).toHaveLength(0)
    expect(await run(1.9, false, 'A')).toHaveLength(0) // a teammate's shot is no crack
  })

  it("heartbeat: with the player's health 34 the heartbeat voice runs, with 35 or more it does not and one running at 35 stops", async () => {
    expect(HEALTH_BAR.lowHp).toBe(35)
    const { audio } = await boot()
    const s = world()
    s.player.hp = 35
    audio.update(s, [], 1 / 60)
    expect(audio.graph!.running.has('heartbeat')).toBe(false)
    s.player.hp = 34
    audio.update(s, [], 1 / 60)
    expect(audio.graph!.running.has('heartbeat')).toBe(true)
    expect(voicesOf(audio, 'heartbeat')).toHaveLength(1)
    s.player.hp = 35
    audio.update(s, [], 1 / 60)
    expect(audio.graph!.running.has('heartbeat')).toBe(false)
  })

  it('ringing: an explosion at 7.9 m from the player gives 1.5 s of ringing (within 50 ms) and a 1 s master low-pass, one at 8.1 m gives neither', async () => {
    for (const [d, rings] of [[7.9, true], [8.1, false]] as const) {
      const { ctx, audio } = await boot()
      const s = world()
      ctx.currentTime = 10
      audio.update(s, [{ type: 'explosion', tick: 1, actorId: 1, pos: [50, 1.65, 50 - d], weapon: 'petrel' }], 1 / 60)
      const ring = voicesOf(audio, 'ringing')
      const lp = (audio.graph!.masterLp.frequency as unknown as Param).calls
      if (rings) {
        expect(ring).toHaveLength(1)
        expect(Math.abs(ring[0]!.end - ring[0]!.at - 1.5)).toBeLessThan(0.05)
        const ramp = lp.find((c) => c[0] === 'ramp')!
        expect(Math.abs(ramp[2] - 10 - 1)).toBeLessThan(0.05)
        expect(lp.find((c) => c[0] === 'set')![1]).toBeLessThan(5000)
      } else {
        expect(ring).toHaveLength(0)
        expect(lp).toHaveLength(0)
      }
    }
  })

  it("casing: a shot of the player at tick t starts the casing sound at t + 0.35 s (within 20 ms) at the class's playbackRate; a bot's shot at 9.9 m does, one at 10.1 m does not", async () => {
    const { ctx, audio } = await boot()
    const s = world()
    bot(s, 2, [50, 0, 50 - 9.9])
    ctx.currentTime = 3
    audio.update(s, [shot({ actorId: 1, pos: [50, 1.65, 50], weapon: 'p10' })], 1 / 60)
    const c = voicesOf(audio, 'casing')[0]!
    expect(Math.abs(c.at - 3 - 0.35)).toBeLessThan(0.02)
    expect(c.rate).toBe(1.15) // the pistol's rate
    audio.voices.length = 0
    audio.update(s, [shot({ actorId: 2, pos: [50, 1.65, 50 - 9.9] })], 1 / 60)
    expect(voicesOf(audio, 'casing')).toHaveLength(1)
    s.bots[0]!.pos = [50, 0, 50 - 10.1]
    audio.voices.length = 0
    audio.update(s, [shot({ actorId: 2, pos: [50, 1.65, 50 - 10.1] })], 1 / 60)
    expect(voicesOf(audio, 'casing')).toHaveLength(0)
  })

  it('ambience: the wind voice runs in live, the thump delays of 20 draws are all between 8 and 25 s, and the sea-wash bed exists on Longshore only, at -12 dB at the west bounds and silent at 60 m from them', async () => {
    const { audio } = await boot(saltworks)
    const s = world(saltworks)
    s.player.pos = [10, 0, 30]
    audio.update(s, [], 1 / 60)
    expect(audio.graph!.running.has('wind')).toBe(true)
    expect(audio.graph!.running.has('sea')).toBe(false)
    for (let n = 0; n < 20; n++) {
      expect(thumpDelay(n)).toBeGreaterThanOrEqual(8)
      expect(thumpDelay(n)).toBeLessThanOrEqual(25)
    }
    expect(new Set(Array.from({ length: 20 }, (_, n) => thumpDelay(n))).size).toBeGreaterThan(10)
    expect(seaGain(0)).toBeCloseTo(10 ** (-12 / 20), 12)
    expect(seaGain(60)).toBe(0)
    expect(seaGain(90)).toBe(0)
    expect(seaGain(30)).toBeCloseTo(10 ** (-12 / 20) / 2, 12)
    const { audio: la } = await boot(longshore)
    const ls = world(longshore)
    ls.player.pos = [longshore.bounds.min[0], 0, 45]
    la.update(ls, [], 1 / 60)
    expect(la.graph!.running.has('sea')).toBe(true)
    expect(la.graph!.sea!.gain.value).toBeCloseTo(10 ** (-12 / 20), 12) // -12 dB at the west bounds
    ls.player.pos = [longshore.bounds.min[0] + 60, 0, 45]
    la.update(ls, [], 1 / 60)
    expect(la.graph!.sea!.gain.value).toBe(0)
    expect(audio.graph!.sea).toBeNull() // Saltworks has no sea wash
  })

  it("a reload sound schedule is cancelled by the same actor's next shot", async () => {
    const { audio } = await boot()
    const s = world()
    bot(s, 2, [50, 0, 30])
    audio.update(s, [{ type: 'reload', tick: 1, actorId: 2, weapon: 'kestrel', done: false }], 1 / 60)
    const [mag, bolt] = [voicesOf(audio, 'mag')[0]!, voicesOf(audio, 'bolt')[0]!]
    expect(mag.at).toBeCloseTo(GUNS.kestrel!.reload * 0.3 + mag.dist / 343, 6)
    expect(bolt.at).toBeCloseTo(GUNS.kestrel!.reload * 0.75 + bolt.dist / 343, 6)
    audio.update(s, [{ type: 'reload', tick: 1, actorId: 1, weapon: 'kestrel', done: false }], 1 / 60)
    audio.update(s, [shot({ tick: 5, actorId: 1, pos: [50, 1.65, 50] })], 1 / 60) // another actor's shot cancels nothing of the bot's
    expect(mag.cancelled).toBe(false)
    audio.update(s, [shot({ tick: 6, actorId: 2, pos: [50, 1.65, 30] })], 1 / 60)
    expect(mag.cancelled).toBe(true)
    expect(bolt.cancelled).toBe(true)
    expect((mag.src as unknown as FakeSource).stopped).toBe(true)
  })

  it('audio reads state but writes none: a seeded 600-tick match gives equal debugState with the audio module attached and not', async () => {
    const run = async (attach: boolean): Promise<string> => {
      const game = createGame(saltworks)
      startMatch(game, { mode: 'tdm', difficulty: 'regular', seed: 7 })
      const audio = createAudio({ ctx: makeCtx(), loader: loaderOk(), map: saltworks, settings: game.settings })
      if (attach) await audio.startAudio()
      for (let i = 0; i < 100; i++) {
        stepTicks(game, 6)
        const events = takeEvents(game)
        if (attach) audio.update(game.state, events, 0.1)
      }
      return JSON.stringify(debugState(game))
    }
    const a = await run(false)
    const b = await run(true)
    expect(JSON.parse(a).tick).toBe(600)
    expect(b).toBe(a)
  })

  it('a decode failure leaves the game running with one console.warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ctx = makeCtx(true)
    const audio = createAudio({ ctx, loader: async () => new ArrayBuffer(8), map: arena() })
    // one file fails to decode: the others decode
    let n = 0
    ctx.decodeAudioData = () => (++n === 1 ? Promise.reject(new Error('bad')) : Promise.resolve(loudBuffer() as unknown as AudioBuffer))
    await audio.startAudio()
    expect(warn).toHaveBeenCalledTimes(1)
    const s = world()
    bot(s, 2, [50, 0, 10])
    expect(() => audio.update(s, [shot()], 1 / 60)).not.toThrow()
  })

  it('a loader that rejects for one URL (a 404 or a network error) logs one console.warn for that loader, that file is skipped and silent, the other files load and play, and nothing throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ctx = makeCtx()
    const bad = 'audio/shot_rifle.ogg'
    const audio = createAudio({ ctx, loader: (u) => (u === bad ? Promise.reject(new Error('404')) : Promise.resolve(new ArrayBuffer(8))), map: arena() })
    await expect(audio.startAudio()).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(ctx.decoded).toBe(53)
    const s = world()
    bot(s, 2, [50, 0, 10])
    audio.update(s, [shot({ pos: [50, 1.65, 20] }), shot({ tick: 2, weapon: 'hornet', pos: [50, 1.65, 20] })], 1 / 60)
    expect(voicesOf(audio, 'shot').map((v) => v.file)).toEqual(['shot_smg']) // the rifle is silent, the SMG plays
    expect(audio.skipped).toBe(1)
  })

  it('the shared reverb impulse response is between 0.8 and 1.2 s long outside a building and shorter inside a `buildings` footprint on Longshore', async () => {
    const { ctx, audio } = await boot(longshore)
    const s = world(longshore)
    const b = longshore.buildings![0]!
    s.player.pos = [-5, 0, -5]
    audio.update(s, [], 1 / 60)
    const conv = ctx.made.convolvers[0]!
    expect(conv.buffer!.duration).toBeGreaterThanOrEqual(0.8)
    expect(conv.buffer!.duration).toBeLessThanOrEqual(1.2)
    expect(audio.graph!.reverbSeconds).toBeCloseTo(conv.buffer!.duration, 9)
    s.player.pos = [(b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2]
    audio.update(s, [], 1 / 60)
    expect(conv.buffer!.duration).toBeLessThan(0.8)
    expect(audio.graph!.reverbSeconds).toBeCloseTo(conv.buffer!.duration, 9)
    expect(ctx.made.convolvers).toHaveLength(1) // one shared send
  })

  it('a shot from 40 m or more goes through a low-pass at 4 kHz or lower that falls with distance (the cut-off at 100 m is below that at 40 m) and has a larger reverb send than a shot at 10 m', async () => {
    const { audio } = await boot()
    const s = world()
    bot(s, 2, [50, 0, 0])
    const at = (d: number, tick: number): Voice => {
      audio.update(s, [shot({ tick, pos: [50, 1.65, 50 - d] })], 1 / 60)
      return voicesOf(audio, 'shot').at(-1)!
    }
    const near = at(10, 1)
    const d40 = at(40, 2)
    const d100 = at(100, 3)
    expect(near.lowpass).toBeNull()
    expect(d40.lowpass!).toBeLessThanOrEqual(4000)
    expect(d100.lowpass!).toBeLessThan(d40.lowpass!)
    expect(d40.send).toBeGreaterThan(near.send)
    expect(d100.send).toBeGreaterThan(near.send)
  })

  it('a suppressed shot also starts one click voice and an unsuppressed shot none', async () => {
    const { audio } = await boot()
    const s = world()
    bot(s, 2, [50, 0, 20])
    audio.update(s, [shot({ pos: [50, 1.65, 30] })], 1 / 60)
    expect(voicesOf(audio, 'click')).toHaveLength(0)
    audio.update(s, [shot({ tick: 2, pos: [50, 1.65, 30], suppressed: true })], 1 / 60)
    expect(voicesOf(audio, 'click')).toHaveLength(1)
  })

  it('every URL names a file under audio/ and the 54 are unique (9 recordings and 45 clips in 9 groups of 5)', () => {
    expect(AUDIO_URLS).toHaveLength(54)
    expect(AUDIO_URLS.filter((u) => u.startsWith('audio/kenney/'))).toHaveLength(45)
    expect(AUDIO_URLS.filter((u) => !u.includes('/kenney/'))).toHaveLength(9)
    expect(AUDIO_URLS.every((u) => /^audio\/(kenney\/)?[a-z_0-9]+\.ogg$/.test(u))).toBe(true)
  })
})

/** The 45 Kenney clips the owner has not dropped in yet. This list may only shrink: delete a name here when its file arrives; the test fails for a listed file that is present and for an unlisted file that is missing. */
const KNOWN_MISSING = [
  'audio/kenney/footstep_concrete_000.ogg', 'audio/kenney/footstep_concrete_001.ogg', 'audio/kenney/footstep_concrete_002.ogg', 'audio/kenney/footstep_concrete_003.ogg', 'audio/kenney/footstep_concrete_004.ogg',
  'audio/kenney/footstep_wood_000.ogg', 'audio/kenney/footstep_wood_001.ogg', 'audio/kenney/footstep_wood_002.ogg', 'audio/kenney/footstep_wood_003.ogg', 'audio/kenney/footstep_wood_004.ogg',
  'audio/kenney/footstep_grass_000.ogg', 'audio/kenney/footstep_grass_001.ogg', 'audio/kenney/footstep_grass_002.ogg', 'audio/kenney/footstep_grass_003.ogg', 'audio/kenney/footstep_grass_004.ogg',
  'audio/kenney/impact_metal_light_000.ogg', 'audio/kenney/impact_metal_light_001.ogg', 'audio/kenney/impact_metal_light_002.ogg', 'audio/kenney/impact_metal_light_003.ogg', 'audio/kenney/impact_metal_light_004.ogg',
  'audio/kenney/impact_mining_000.ogg', 'audio/kenney/impact_mining_001.ogg', 'audio/kenney/impact_mining_002.ogg', 'audio/kenney/impact_mining_003.ogg', 'audio/kenney/impact_mining_004.ogg',
  'audio/kenney/impact_wood_light_000.ogg', 'audio/kenney/impact_wood_light_001.ogg', 'audio/kenney/impact_wood_light_002.ogg', 'audio/kenney/impact_wood_light_003.ogg', 'audio/kenney/impact_wood_light_004.ogg',
  'audio/kenney/impact_soft_medium_000.ogg', 'audio/kenney/impact_soft_medium_001.ogg', 'audio/kenney/impact_soft_medium_002.ogg', 'audio/kenney/impact_soft_medium_003.ogg', 'audio/kenney/impact_soft_medium_004.ogg',
  'audio/kenney/impact_punch_medium_000.ogg', 'audio/kenney/impact_punch_medium_001.ogg', 'audio/kenney/impact_punch_medium_002.ogg', 'audio/kenney/impact_punch_medium_003.ogg', 'audio/kenney/impact_punch_medium_004.ogg',
  'audio/kenney/impact_plate_light_000.ogg', 'audio/kenney/impact_plate_light_001.ogg', 'audio/kenney/impact_plate_light_002.ogg', 'audio/kenney/impact_plate_light_003.ogg', 'audio/kenney/impact_plate_light_004.ogg',
]

describe('the audio files on disk (BL-112, regression of the "no gun sound" report)', () => {
  const pub = (u: string): string => fileURLToPath(new URL(`../public/${u}`, import.meta.url))

  it('every file the audio tables name exists under public/ and starts with OggS, except the KNOWN_MISSING Kenney clips, which must still be absent (the list only shrinks)', () => {
    expect(KNOWN_MISSING.length).toBeLessThanOrEqual(45)
    expect(new Set(KNOWN_MISSING).size).toBe(KNOWN_MISSING.length)
    for (const u of KNOWN_MISSING) expect(AUDIO_URLS, `${u} is not a file the loader asks for`).toContain(u)
    for (const u of AUDIO_URLS) {
      const there = existsSync(pub(u))
      if (KNOWN_MISSING.includes(u)) expect(there, `${u} is on disk now: remove it from KNOWN_MISSING`).toBe(false)
      else {
        expect(there, `${u} is missing from public/`).toBe(true)
        expect(readFileSync(pub(u)).subarray(0, 4).toString('latin1'), `${u} is not an Ogg file`).toBe('OggS')
      }
    }
  })

  it('every file name the code and the shot table use is one the loader fetches', () => {
    const src = readFileSync(new URL('./audio.ts', import.meta.url), 'utf8')
    for (const row of Object.values(SHOT_SOUND)) if (row.file) expect(AUDIO_URLS).toContain(`audio/${row.file}.ogg`)
    for (const m of src.matchAll(/file: '([a-z_0-9]+)'/g)) expect(AUDIO_URLS, m[1]).toContain(`audio/${m[1]}.ogg`)
    for (const m of src.matchAll(/sample\('([a-z_]+)'/g)) expect(AUDIO_URLS, m[1]).toContain(`audio/kenney/${m[1]}_000.ogg`)
  })
})

describe('sources start once and the default loader skips a missing file (BL-112)', () => {
  it('every synthesised sound kind starts and stops without throwing on a context that enforces the real rules (start at most once, stop only after start)', async () => {
    const { audio } = await boot(arena([{ min: [48, 0, 25], max: [52, 3, 26], material: 'metal' }]))
    const s = world()
    bot(s, 2, [50, 0, 20])
    s.player.hp = 20
    const ev = (e: Partial<SimEvent> & { type: SimEvent['type'] }): SimEvent => ({ tick: 1, actorId: 2, ...e })
    expect(() => {
      audio.uiTick()
      audio.update(s, [shot({ pos: [50, 1.65, 20], suppressed: true }), shot({ tick: 2, weapon: 'petrel', pos: [50, 1.65, 20] }), shot({ tick: 3, actorId: 1, pos: [50, 1.65, 50] }),
        ev({ type: 'hit', pos: [50, 1, 25.5], normal: [0, 0, 1], weapon: 'kestrel' }), ev({ type: 'hit', actorId: 1, targetId: 2, zone: 'head', pos: [50, 1.7, 20] }),
        ev({ type: 'kill', actorId: 1, targetId: 2 }), ev({ type: 'explosion', actorId: 1, pos: [50, 1, 45], weapon: 'petrel' }), ev({ type: 'reload', weapon: 'breaker12', done: false }),
        ev({ type: 'reload', weapon: 'kestrel', done: true }), ev({ type: 'spawn', actorId: 1, pos: [50, 0, 50] }), ev({ type: 'capture', point: 'A' }), ev({ type: 'streak' }),
        ev({ type: 'match_end', winner: 'A', scores: { A: 1, B: 0 } })], 1 / 60)
      s.player.slot = 1
      s.player.grounded = false
      audio.update(s, [], 1 / 60)
      s.player.grounded = true
      audio.update(s, [], 1 / 60)
    }).not.toThrow()
    const kinds = new Set(audio.voices.map((v) => v.kind))
    for (const k of ['tick', 'body', 'whoosh', 'thump', 'click', 'crack', 'ricochet', 'kill', 'boom', 'debris', 'ringing', 'spawn', 'capture', 'streak', 'match_end', 'switch', 'land', 'heartbeat']) {
      if (k === 'crack' || k === 'ricochet') continue // chance and geometry: covered by their own lines
      expect(kinds.has(k), k).toBe(true)
    }
    for (const v of audio.voices) expect((v.src as unknown as FakeSource).startedAt, v.kind).not.toBeNull()
  })

  it('every sound kind named in audio.ts is started at least once, each source exactly once with a start before any stop (strict fake context; includes crack, ricochet and splash; BL-112 regression of the Start bug)', async () => {
    const named = new Set([...readFileSync(new URL('./audio.ts', import.meta.url), 'utf8').matchAll(/kind: '([a-z_0-9]+)'/g)].map((m) => m[1]!))
    const { ctx, audio } = await boot(arena([{ min: [48, 0, 25], max: [52, 3, 26], material: 'metal' }, { min: [55, -1, 55], max: [65, 0, 65], material: 'water' }]))
    const s = world()
    bot(s, 2, [50, 0, 20])
    const aimed = bot(s, 3, [50, 0, 20])
    aimed.aimYaw = Math.PI // faces +z, the player: its shot passes the player's head (the crack)
    const walker = bot(s, 4, [60, 0, 60])
    walker.vel = [0, 0, -4.5]
    s.player.hp = 20
    const seen = new Set<string>()
    const update = (events: SimEvent[]): void => {
      ctx.currentTime += 3 // the voices of the last update have ended, so the 24-voice cap never hides a kind
      audio.update(s, events, 1 / 60)
      for (const v of audio.voices) seen.add(v.kind)
    }
    const ev = (e: Partial<SimEvent> & { type: SimEvent['type'] }): SimEvent => ({ tick: 1, actorId: 2, ...e })
    for (const e of [shot({ pos: [50, 1.65, 20], suppressed: true }), shot({ tick: 2, weapon: 'petrel', pos: [50, 1.65, 20] }), shot({ tick: 3, actorId: 1, pos: [50, 1.65, 50] }), shot({ tick: 4, actorId: 3, pos: [50, 1.65, 20] }),
      ev({ type: 'hit', actorId: 2, targetId: 1, zone: 'body', pos: [50, 1, 50] }), ev({ type: 'hit', actorId: 1, targetId: 2, zone: 'head', pos: [50, 1.7, 20] }),
      ev({ type: 'kill', actorId: 1, targetId: 2 }), ev({ type: 'explosion', actorId: 1, pos: [50, 1, 45], weapon: 'petrel' }), ev({ type: 'reload', weapon: 'breaker12', done: false }),
      ev({ type: 'reload', weapon: 'kestrel', done: true }), ev({ type: 'spawn', actorId: 1, pos: [50, 0, 50] }), ev({ type: 'capture', point: 'A' }), ev({ type: 'streak' }),
      ev({ type: 'match_end', winner: 'A', scores: { A: 1, B: 0 } })]) update([e])
    update(Array.from({ length: 40 }, (_, i) => ev({ type: 'hit', tick: 10 + i, pos: [50, 1, 25.5], normal: [0, 0, 1], weapon: 'kestrel' }))) // a metal wall: some of them ricochet
    for (let i = 0; i < 60; i++) update([]) // the walker's feet on the water: splash
    s.player.slot = 1
    update([])
    s.player.grounded = false
    update([])
    s.player.grounded = true
    update([])
    for (const k of named) expect(seen.has(k), `kind '${k}' never started`).toBe(true)
    for (const v of audio.voices) {
      const src = v.src as unknown as FakeSource
      if (v.kind !== 'heartbeat') expect(src.startedAt, v.kind).not.toBeNull()
    }
  })

  it('audio.voices stays bounded over 2000 shots, and a voice whose source has ended leaves the pending list so the actor\'s next shot no longer cancels it (code review 1 B2, BL-112)', async () => {
    const { ctx, audio } = await boot(arena())
    const s = world()
    bot(s, 2, [50, 0, 20])
    for (let i = 0; i < 2000; i++) {
      ctx.currentTime += 1 // the voices of the last shot have ended: the 24-voice cap does not hide the growth
      audio.update(s, [shot({ tick: i + 1 })], 1 / 60)
    }
    expect(audio.voices.length).toBeGreaterThan(0)
    expect(audio.voices.length).toBeLessThanOrEqual(AUDIO.recorded)
    audio.update(s, [{ type: 'reload', tick: 5000, actorId: 2, weapon: 'kestrel', done: false }], 1 / 60)
    const mag = voicesOf(audio, 'mag').at(-1)!
    const bolt = voicesOf(audio, 'bolt').at(-1)!
    ;(mag.src as unknown as FakeSource).onended!() // the mag clip has played out
    audio.update(s, [shot({ tick: 5001 })], 1 / 60) // a shot cancels the reload voices of the shooter that are still pending
    expect(mag.cancelled).toBe(false)
    expect(bolt.cancelled).toBe(true)
  })

  it('the 8 pellets of one shot are one hurt sound and a blast that hurts the player also sounds one; two shooters are two (code review 1 F2, F6, BL-112)', async () => {
    const { audio } = await boot(arena())
    const s = world()
    bot(s, 2, [50, 0, 20])
    bot(s, 3, [50, 0, 20])
    const pellet = (actorId: number, zone?: 'body'): SimEvent => ({ type: 'hit', tick: 9, actorId, targetId: 1, zone, damage: 10, pos: [50, 1, 50], weapon: 'breaker12' })
    audio.update(s, Array.from({ length: 8 }, () => pellet(2, 'body')), 1 / 60)
    expect(voicesOf(audio, 'hurt')).toHaveLength(1)
    audio.update(s, [pellet(2, 'body'), pellet(3, 'body')], 1 / 60)
    expect(voicesOf(audio, 'hurt')).toHaveLength(3) // a new update is a new count
    const blast = { type: 'hit', tick: 10, actorId: 3, targetId: 1, damage: 50, pos: [50, 1, 50], weapon: 'petrel' } as SimEvent // no zone
    audio.update(s, [blast], 1 / 60)
    expect(voicesOf(audio, 'hurt')).toHaveLength(4)
  })

  it('the player-hurt voice is low-passed at 1200 Hz (verify round 3, BL-112 table)', async () => {
    const { audio } = await boot(arena())
    const s = world()
    bot(s, 2, [50, 0, 20])
    audio.update(s, [{ type: 'hit', tick: 3, actorId: 2, targetId: 1, zone: 'body', damage: 10, pos: [50, 1, 50], weapon: 'kestrel' }], 1 / 60)
    const hurt = voicesOf(audio, 'hurt')
    expect(hurt).toHaveLength(1)
    expect(hurt[0]!.lowpass).toBe(1200)
  })

  it('the 8 pellets of one player shot that hit a bot start one hitmarker tick and one impact sound (code review 2 B1, BL-112)', async () => {
    const { audio } = await boot(arena())
    const s = world()
    bot(s, 2, [50, 0, 20])
    const pellet: SimEvent = { type: 'hit', tick: 9, actorId: 1, targetId: 2, zone: 'body', damage: 10, pos: [50, 1, 20], weapon: 'breaker12' }
    audio.update(s, Array.from({ length: 8 }, () => pellet), 1 / 60)
    expect(voicesOf(audio, 'tick')).toHaveLength(1)
    expect(voicesOf(audio, 'impact_punch_medium')).toHaveLength(1)
  })

  it('at most 24 voices play counting the ones with no position: UI ticks and hurt sounds at a full cap take a slot from the farthest voice, never add one (code review 2 B2, BL-112)', async () => {
    const { ctx, audio } = await boot(arena())
    const s = world()
    for (let i = 0; i < 30; i++) bot(s, 2 + i, [50, 0, 5 + i])
    audio.update(s, Array.from({ length: 30 }, (_, i) => shot({ tick: 1 + i, actorId: 2 + i, pos: [50, 1.65, 5 + i] })), 1 / 60)
    const playing = (): number => audio.voices.filter((v) => v.end > ctx.currentTime && !stopped(v) && !v.cancelled).length
    expect(playing()).toBeLessThanOrEqual(24)
    for (let i = 0; i < 10; i++) audio.uiTick()
    expect(playing()).toBeLessThanOrEqual(24)
    expect(voicesOf(audio, 'tick').length).toBeGreaterThan(0)
  })

  it('the Longshore sea wash is silent from 60 m: nothing feeds its distance gain, so its value is its output (code review 2 B3, BL-112)', async () => {
    const { ctx, audio } = await boot(longshore)
    const s = world(longshore)
    s.player.pos = [longshore.bounds.min[0] + 70, 0, 45]
    audio.update(s, [], 1 / 60)
    const sea = audio.graph!.sea!
    expect(sea.gain.value).toBe(0)
    const fed = [...ctx.made.gains, ...ctx.made.sources].some((n) => n.to.includes(sea.gain as never))
    expect(fed).toBe(false)
  })

  it('while the context is not running nothing is queued: a shot starts no voice and counts as skipped (code review 2 B6, BL-112)', async () => {
    const { ctx, audio } = await boot(arena())
    const s = world()
    bot(s, 2, [50, 0, 20])
    ;(ctx as unknown as { state: string }).state = 'suspended'
    audio.update(s, [shot()], 1 / 60)
    expect(audio.voices).toHaveLength(0)
    expect(audio.skipped).toBe(1)
    ;(ctx as unknown as { state: string }).state = 'running'
    audio.update(s, [shot({ tick: 2 })], 1 / 60)
    expect(audio.voices.length).toBeGreaterThan(0)
  })

  it('a browser with no AudioContext logs one warning and stays silent; a voice keeps the position it played at (code review 2 C7, C4)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const none = createAudio({ loader: loaderOk(), map: arena() })
    await none.startAudio()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(none.graph).toBeNull()
    const { audio } = await boot(arena())
    const s = world()
    const b = bot(s, 2, [50, 0, 20])
    audio.update(s, [{ type: 'reload', tick: 1, actorId: 2, weapon: 'kestrel', done: false }], 1 / 60)
    const mag = voicesOf(audio, 'mag')[0]!
    const was = [...mag.pos!]
    b.pos[0] += 30 // the actor walks on
    expect(mag.pos).toEqual(was)
  })

  it('a refused ctx.resume() on the first and on a later click is not an unhandled rejection (code review 1 F4, BL-112)', async () => {
    const ctx = makeCtx()
    ctx.resume = () => Promise.reject(new Error('NotAllowedError'))
    const audio = createAudio({ ctx, loader: loaderOk(), map: arena() })
    await audio.startAudio()
    await audio.startAudio()
    await new Promise((r) => setTimeout(r, 0)) // vitest fails the run on an unhandled rejection
    expect(audio.graph).not.toBeNull()
  })

  it('the default loader treats a response that is not ok, is HTML or does not start with OggS as a missing file: one console.warn for all of them, the real ones still load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2, 3, 4]).buffer
    vi.stubGlobal('fetch', (url: string) => {
      if (url.includes('kenney')) return Promise.resolve(new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } })) // a dev server's index page
      if (url.includes('bolt')) return Promise.resolve(new Response('missing', { status: 404 }))
      if (url.includes('casing')) return Promise.resolve(new Response(new Uint8Array([1, 2, 3, 4, 5]), { status: 200, headers: { 'content-type': 'audio/ogg' } })) // not Ogg
      return Promise.resolve(new Response(ogg.slice(0), { status: 200, headers: { 'content-type': 'audio/ogg' } }))
    })
    const ctx = makeCtx()
    const audio = createAudio({ ctx, map: arena() })
    await audio.startAudio()
    expect(warn).toHaveBeenCalledTimes(1) // 45 clips, the bolt and the casing: one warning
    expect(String(warn.mock.calls[0]![0])).toContain('47 of 54')
    expect(ctx.decoded).toBe(7) // the 7 real recordings are decoded
  })
})

describe('audible sound (BL-112, owner yes 2026-12-11)', () => {
  const asBuf = (b: ReturnType<typeof loudBuffer>): AudioBuffer => b as unknown as AudioBuffer

  it('leadIn: a buffer whose first sample at or above 0.02 is at 1.0 s gives 0.98 s, one that is loud at once gives 0; a voice of that buffer starts its source with that offset and ends at at + (duration - offset) / rate', async () => {
    expect(leadIn(asBuf(loudBuffer(1.0, 2)))).toBeCloseTo(0.98, 9)
    expect(leadIn(asBuf(loudBuffer(0, 2)))).toBe(0)
    expect(leadIn(asBuf(loudBuffer(0.01, 2)))).toBe(0) // 10 ms of silence: 20 ms earlier is before the start
    const quiet = loudBuffer(1.0, 2)
    quiet.getChannelData()[7999] = 0.0199 // below the threshold: not the start
    expect(leadIn(asBuf(quiet))).toBeCloseTo(0.98, 9)
    const left = new Float32Array(16000)
    const right = new Float32Array(16000)
    right[12000] = -0.5 // a negative sample on the second channel counts
    expect(leadIn({ duration: 2, sampleRate: 8000, numberOfChannels: 2, getChannelData: (ch: number) => (ch ? right : left) } as unknown as AudioBuffer)).toBeCloseTo(1.48, 9)
    expect(leadIn(asBuf({ ...loudBuffer(0, 1), getChannelData: () => new Float32Array(8000) }))).toBe(0) // all silence: nothing to skip
    // the voice: a sniper shot (rate 0.8) of a file whose first second is silent
    const ctx = makeCtx()
    ctx.decodeAudioData = () => Promise.resolve(loudBuffer(1.0, 2) as unknown as AudioBuffer)
    const audio = createAudio({ ctx, loader: loaderOk(), map: arena() })
    await audio.startAudio()
    const s = world()
    ctx.currentTime = 5
    audio.update(s, [shot({ actorId: 1, weapon: 'longwatch', pos: [50, 1.65, 50] })], 1 / 60)
    const v = voicesOf(audio, 'shot')[0]!
    const src = v.src as unknown as FakeSource
    expect(v.rate).toBe(0.8)
    expect(src.offset).toBeCloseTo(0.98, 9) // the file's own seconds: not divided by the rate
    expect(v.end).toBeCloseTo(v.at + (2 - 0.98) / 0.8, 9)
  })

  it('the output chain is master, masterLp, a compressor with the numbers above, then destination', async () => {
    const { ctx, audio } = await boot()
    const g = audio.graph!
    expect(ctx.made.compressors).toEqual([g.limiter])
    expect((g.master as unknown as FakeNode).to).toContain(g.masterLp)
    expect((g.masterLp as unknown as FakeNode).to).toEqual([g.limiter])
    expect((g.limiter as unknown as FakeNode).to).toEqual([ctx.destination])
    expect(ctx.destination.to).toEqual([])
    const l = g.limiter
    expect([l.threshold.value, l.knee.value, l.ratio.value, l.attack.value, l.release.value]).toEqual([-6, 0, 20, 0.001, 0.2])
  })

  it("soundStatus() is 'starting' before startAudio, 'on' when the context runs, 'blocked' when it is suspended after Start, 'muted' at volume 0; one console.warn when the context is not running 1 s after Start; a second startAudio() resumes a suspended context", async () => {
    vi.useFakeTimers()
    try {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const settings: Settings = { ...DEFAULT_SETTINGS }
      const ctx = makeCtx()
      const audio = createAudio({ ctx, loader: loaderOk(), map: arena(), settings })
      expect(audio.soundStatus()).toBe('starting')
      const started = audio.startAudio()
      expect(audio.soundStatus()).toBe('starting') // the graph exists, the files are not decoded yet
      await started
      expect(audio.soundStatus()).toBe('on')
      vi.advanceTimersByTime(1500)
      expect(warn).not.toHaveBeenCalled() // running: no warning
      settings.volume = 0
      expect(audio.soundStatus()).toBe('muted')
      settings.volume = 50
      ;(ctx as { state: string }).state = 'suspended'
      expect(audio.soundStatus()).toBe('blocked')
      const resumed = ctx.resumed
      await audio.startAudio()
      expect(ctx.resumed).toBe(resumed + 1) // a later click resumes it
      expect(warn).not.toHaveBeenCalled() // a second Start starts no second timer
      // a context that never runs: one warning 1 s after Start, none before
      const stuck = makeCtx()
      ;(stuck as { state: string }).state = 'suspended'
      const b = createAudio({ ctx: stuck, loader: loaderOk(), map: arena(), settings })
      await b.startAudio()
      expect(b.soundStatus()).toBe('blocked')
      vi.advanceTimersByTime(999)
      expect(warn).not.toHaveBeenCalled()
      vi.advanceTimersByTime(2)
      expect(warn).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(5000)
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
