import { describe, expect, it } from 'vitest'
import { BOT, MATCH, ticks } from '../../src/sim/tuning'
import { GUARD_LEASH, SPAWN_DEATH_TICKS, bodyguardMetrics, outOfMap, parseLog, renderMarkdown, runMetrics, spawnDeaths, stuckActors, summarize, ttkByGun, upperFloorShare } from './metrics.js'

const map = { bounds: { min: [0, 0, 0], max: [80, 12, 60] } }
const ev = (tick, e) => ({ type: 'event', tick, event: { tick, ...e } })
const run = (difficulty = 'regular') => ({ type: 'run', tick: 0, seed: 1, mode: 'tdm', difficulty, commit: 'abc1234' })
const actors = (over = {}) => [
  { id: 1, team: 'A', pos: [10, 0, 10], alive: true, hp: 100, state: 'PLAYER' },
  { id: 2, team: 'A', pos: [20, 0, 10], alive: true, hp: 100, state: 'ROAM' },
  { id: 7, team: 'B', pos: [40, 0, 40], alive: true, hp: 100, state: 'ROAM' },
  ...(over.extra ?? []),
]
const state = (tick, list = actors()) => ({ type: 'state', tick, player: { id: 1, pos: [10, 0, 10], hp: 100, weapon: 'kestrel', mag: 30, score: { A: 0, B: 0 } }, actors: list, points: [] })
const hit = (tick, targetId, damage = 30) => ev(tick, { type: 'hit', actorId: 1, targetId, damage, weapon: 'kestrel', zone: 'body' })
const kill = (tick, actorId, targetId, weapon = 'kestrel') => ev(tick, { type: 'kill', actorId, targetId, weapon, zone: 'body' })
const spawn = (tick, actorId) => ev(tick, { type: 'spawn', actorId, pos: [0, 0, 0] })

describe('parseLog', () => {
  it('parses one JSON object per line and skips blank lines', () => {
    expect(parseLog('{"type":"run","tick":0}\n\n{"type":"end","tick":5}\n')).toEqual([{ type: 'run', tick: 0 }, { type: 'end', tick: 5 }])
  })
})

describe('spawn deaths (BL-50)', () => {
  it('a death within 180 ticks of the last spawn counts; a later one does not', () => {
    const lines = [run(), spawn(500, 7), kill(600, 1, 7), spawn(1000, 7), kill(1181, 1, 7)]
    expect(spawnDeaths(lines)).toEqual({ deaths: 2, early: 1 }) // 100 ticks counts, 181 does not
  })
  it('exactly 180 ticks after spawning is still a spawn death', () => {
    expect(spawnDeaths([spawn(100, 7), kill(280, 1, 7)])).toEqual({ deaths: 1, early: 1 })
  })
  it('an actor that never respawned counts from tick 0', () => {
    expect(spawnDeaths([kill(100, 1, 7), kill(900, 1, 2)])).toEqual({ deaths: 2, early: 1 })
  })
  it('a link death (BL-91) is a death but never a spawn death, even 70 ticks after the guard respawned', () => {
    expect(spawnDeaths([spawn(100, 2), kill(170, 7, 2, 'link')])).toEqual({ deaths: 1, early: 0 })
  })
  it('a self-kill is a death too', () => {
    expect(spawnDeaths([kill(1000, 7, 7)])).toEqual({ deaths: 1, early: 0 })
  })
})

describe('average TTK per gun (C12)', () => {
  it('runs from the first damage to the death, averaged per killing gun', () => {
    const lines = [hit(100, 7), hit(130, 7), hit(160, 7), kill(160, 1, 7), hit(1000, 8), kill(1020, 1, 8, 'hornet'), hit(2000, 9), hit(2005, 9), kill(2040, 1, 9)]
    const t = ttkByGun(lines)
    expect(t.kestrel).toEqual({ count: 2, avgTicks: (60 + 40) / 2, avgMs: 50 * (1000 / 60) })
    expect(t.hornet.avgTicks).toBe(20)
  })
  it('regeneration back to full health restarts the clock', () => {
    const t = ttkByGun([hit(100, 7), hit(600, 7), kill(620, 1, 7)]) // 500 ticks apart: full health in between
    expect(t.kestrel.avgTicks).toBe(20)
    const near = ttkByGun([hit(100, 7), hit(400, 7), kill(420, 1, 7)]) // 300 ticks: not back to full
    expect(near.kestrel.avgTicks).toBe(320)
  })
  it('a respawn clears the clock; a self-kill has no TTK', () => {
    expect(ttkByGun([hit(100, 7), spawn(200, 7), hit(900, 7), kill(910, 1, 7)]).kestrel.avgTicks).toBe(10)
    expect(ttkByGun([hit(100, 7), kill(110, 7, 7)])).toEqual({})
  })
})

describe('stuck and out-of-map (C12)', () => {
  const seq = (n, f) => Array.from({ length: n }, (_, i) => state(i * 60, f(i)))
  it('an actor alive and within 0.5 m for 600 ticks is stuck; moving ones are not', () => {
    const lines = seq(12, () => actors())
    expect(stuckActors(lines).sort()).toEqual([2, 7]) // the player (id 1) is not counted
    const moving = seq(12, (i) => actors().map((a) => ({ ...a, pos: [a.pos[0] + i, 0, a.pos[2]] })))
    expect(stuckActors(moving)).toEqual([])
  })
  it('shorter than 600 ticks is not stuck; a SEEK hold and a death in the window are excused', () => {
    expect(stuckActors(seq(10, () => actors()))).toEqual([]) // only 540 ticks
    expect(stuckActors(seq(12, () => actors().map((a) => (a.id === 2 ? { ...a, state: 'SEEK' } : a)))).sort()).toEqual([7])
    expect(stuckActors(seq(12, (i) => actors().map((a) => (a.id === 7 && i === 5 ? { ...a, alive: false } : a)))).sort()).toEqual([2])
  })
  it('a bot that strafes 1 m out and back (extent 1 m, above 0.5 m; its first and last samples are 0.4 m apart, below 0.5 m) is not stuck, a pinned ROAM bot away from cover is stuck', () => {
    const xs = [20, 20.5, 21, 20.5, 20, 20.2, 20.4, 20.8, 21, 20.6, 20.2, 20.4] // first 20, last 20.4; extent 1
    const lines = seq(12, (i) => actors().map((a) => (a.id === 2 ? { ...a, pos: [xs[i], 0, 10] } : a)))
    expect(stuckActors(lines)).toEqual([7])
  })
  it('the extent is 3D: a bot that moves only up and down by more than 0.5 m is not stuck (BL-49)', () => {
    const ys = [0, 0.3, 0.6, 0.3, 0, 0.3, 0.6, 0.3, 0, 0.3, 0.6, 0.3]
    const lines = seq(12, (i) => actors().map((a) => (a.id === 2 ? { ...a, pos: [20, ys[i], 10] } : a)))
    expect(stuckActors(lines)).toEqual([7])
  })
  it('an ENGAGE bot within 1 m of a cover point is not stuck, and the player is not counted', () => {
    const m = { ...map, coverPoints: [{ pos: [20.5, 0, 10] }, { pos: [90, 0, 90] }] }
    const as = (st) => seq(12, () => actors().map((a) => (a.id === 2 ? { ...a, state: st } : a)))
    expect(stuckActors(as('ENGAGE'), m)).toEqual([7]) // bot 2 is 0.5 m from the cover point; the player (id 1) is pinned too and not listed
    expect(stuckActors(as('RETREAT'), m)).toEqual([7])
    expect(stuckActors(as('ROAM'), m).sort()).toEqual([2, 7]) // not ENGAGE or RETREAT: no hold
    expect(stuckActors(as('ENGAGE'), { bounds: map.bounds }).sort()).toEqual([2, 7]) // a map with no coverPoints field
    expect(stuckActors(as('ENGAGE')).sort()).toEqual([2, 7]) // no map at all
    const far = { ...map, coverPoints: [{ pos: [22, 0, 10] }] } // 2 m away
    expect(stuckActors(as('ENGAGE'), far).sort()).toEqual([2, 7])
  })
  it('a bot that is ENGAGE within 1 m of a cover point only at the last sample (it arrived during the window) is not stuck', () => {
    const m = { ...map, coverPoints: [{ pos: [20.9, 0, 10] }] } // 0.9 m from bot 2
    const lines = seq(12, (i) => actors().map((a) => (a.id === 2 ? { ...a, state: i >= 10 ? 'ENGAGE' : 'ROAM' } : a)))
    expect(stuckActors(lines, m)).toEqual([7])
  })
  it('a bot that is ENGAGE 1.2 m from a cover point at the last sample (held by a teammate) and pinned in extent is not stuck', () => {
    const m = { ...map, coverPoints: [{ pos: [21.2, 0, 10] }] }
    const lines = seq(12, () => actors().map((a) => (a.id === 2 ? { ...a, state: 'ENGAGE' } : a)))
    expect(stuckActors(lines, m)).toEqual([7])
  })
  it('a bot that is ENGAGE 1.4 m from a cover point at the last sample and pinned in extent is stuck', () => {
    const m = { ...map, coverPoints: [{ pos: [21.4, 0, 10] }] }
    const lines = seq(12, () => actors().map((a) => (a.id === 2 ? { ...a, state: 'ENGAGE' } : a)))
    expect(stuckActors(lines, m).sort()).toEqual([2, 7])
  })
  it('a bot 3 m above a cover point is not holding cover', () => {
    const lines = seq(12, () => actors().map((a) => (a.id === 2 ? { ...a, state: 'ENGAGE' } : a)))
    const above = { ...map, coverPoints: [{ pos: [20.5, 3, 10] }] } // 0.5 m flat, 3.04 m in 3D
    const level = { ...map, coverPoints: [{ pos: [20.5, 0.5, 10] }] } // 0.71 m in 3D
    expect(stuckActors(lines, above).sort()).toEqual([2, 7])
    expect(stuckActors(lines, level)).toEqual([7])
    // the GUARD hold is 3D too: 12.5 m straight above the player is beyond the 12 m leash
    const guard = seq(12, () => actors().map((a) => (a.id === 2 ? { ...a, pos: [10, 12.5, 10], state: 'GUARD' } : a)))
    expect(stuckActors(guard).sort()).toEqual([2, 7])
  })
  it('a bot holding an upper-floor cover point is not counted as stuck', () => {
    const held = seq(12, () => actors().map((a) => (a.id === 2 ? { ...a, pos: [20, 7, 10], state: 'ROAM', hold: true } : a)))
    expect(stuckActors(held, map)).toEqual([7]) // bot 2 holds (ROAM, no cover list needed); bot 7 is stuck
    let n = 0 // the hold ended after the first sample of the window: it still held during the window
    const heldEarly = seq(11, () => actors().map((a) => (a.id === 2 ? { ...a, pos: [20, 7, 10], state: 'ROAM', hold: n++ === 0 } : a)))
    expect(stuckActors(heldEarly, map)).toEqual([7])
    const notHeld = seq(12, () => actors().map((a) => (a.id === 2 ? { ...a, pos: [20, 7, 10], state: 'ROAM', hold: false } : a)))
    expect(stuckActors(notHeld, map).sort()).toEqual([2, 7])
  })
  it('upperFloorShare counts alive bots on floors 2 and up', () => {
    const at = (id, y, alive = true) => ({ id, team: 'B', pos: [20, y, 10], alive, hp: 100, state: 'ROAM' })
    const player = { id: 1, team: 'A', pos: [10, 7, 10], alive: true, hp: 100, state: 'PLAYER' } // the player is not a bot sample
    const lines = [
      state(0, [player, at(2, 0), at(3, 3.4), at(4, 6.8), at(5, 3.4, false)]), // floors 1, 2, 3 and a dead bot
      state(60, [player, at(2, 3.0), at(3, 0.68), at(4, 0), at(5, 0)]), // 3.0 m is still floor 1 (floor 2 starts at y = 3.2), 0.68 m is a stair step
      { type: 'event', tick: 61, event: {} },
    ]
    // tick 0: 3 alive bots, 2 upper; tick 60: 4 alive bots, none upper
    expect(upperFloorShare(lines)).toBeCloseTo(2 / 7)
    expect(upperFloorShare([])).toBe(0)
    expect(upperFloorShare([state(0, [player, at(2, 0)])])).toBe(0)
  })
  it('a bot in GUARD within 12 m of a standing player is not stuck; beyond the leash, or in ROAM, it is (BL-91)', () => {
    const as = (x, st) => seq(12, () => actors().map((a) => (a.id === 2 ? { ...a, pos: [x, 0, 10], state: st } : a)))
    expect(stuckActors(as(20, 'GUARD'))).toEqual([7]) // 10 m from the player at x = 10
    expect(stuckActors(as(23, 'GUARD')).sort()).toEqual([2, 7]) // 13 m
    expect(stuckActors(as(20, 'ROAM')).sort()).toEqual([2, 7])
  })
  it('the GUARD hold is read at the window\'s last sample (BL-49, C12): GUARD only at the last is held, GUARD only at the first is stuck', () => {
    const as = (f) => seq(11, (i) => actors().map((a) => (a.id === 2 ? { ...a, pos: [20, 0, 10], state: f(i) } : a))) // 11 samples = exactly one 600-tick window
    expect(stuckActors(as((i) => (i === 10 ? 'GUARD' : 'ROAM')))).toEqual([7])
    expect(stuckActors(as((i) => (i === 0 ? 'GUARD' : 'ROAM'))).sort()).toEqual([2, 7])
  })
  it('counts positions outside the bounds, below y = -1 and NaN', () => {
    const bad = actors({ extra: [
      { id: 8, team: 'B', pos: [81, 0, 5], alive: true, hp: 1, state: 'ROAM' },
      { id: 9, team: 'B', pos: [5, -1.5, 5], alive: true, hp: 1, state: 'ROAM' },
      { id: 10, team: 'B', pos: [NaN, 0, 5], alive: true, hp: 1, state: 'ROAM' },
    ] })
    expect(outOfMap([state(0), state(60, bad)], map.bounds)).toBe(3)
  })
})

describe('runMetrics and the report', () => {
  const lines = (difficulty) => [
    run(difficulty),
    state(0),
    spawn(0, 1),
    hit(100, 7), kill(110, 2, 7), // bot 2 (team A) kills Ashfall bot 7
    hit(300, 2), kill(310, 7, 2, 'p10'), // 7 kills 2
    kill(400, 1, 7), // the player kills 7 (a death of a bot, not a bot kill)
    { type: 'console', tick: 5, level: 'error', text: 'boom' },
    { type: 'console', tick: 6, level: 'warning', text: 'hmm' },
    { type: 'action', tick: 1, name: 'kestrel' },
    { type: 'screen', tick: 600, name: 'screen-scoreboard' },
    { type: 'end', tick: 900, result: 'win', score: { A: 2, B: 1 } },
  ]
  it('collects result, score, kills per side, bot K/D, console counts, actions and screens', () => {
    const m = runMetrics(lines('veteran'), map)
    expect(m).toMatchObject({ seed: 1, mode: 'tdm', difficulty: 'veteran', result: 'win', score: { A: 2, B: 1 }, killsBySide: { A: 2, B: 1 }, consoleErrors: 1, consoleWarnings: 1, actions: ['kestrel'], screens: ['screen-scoreboard'], stuck: 0, outOfMap: 0 })
    expect(m.botKD).toEqual({ kills: 2, deaths: 3 })
    expect(m.deaths).toBe(3)
    expect(m.ttk.kestrel.count).toBe(1)
  })
  it('a link kill (BL-91, no actorId) is a bot death only: no bot kill, no side credit, no TTK row', () => {
    const link = [run(), state(0), hit(100, 2), ev(110, { type: 'kill', targetId: 2, weapon: 'link' })]
    const m = runMetrics(link, map)
    expect(m.botKD).toEqual({ kills: 0, deaths: 1 })
    expect(m.killsBySide).toEqual({ A: 0, B: 0 })
    expect(m.ttk).toEqual({})
    expect(ttkByGun(link)).toEqual({})
  })
  it('runMetrics carries the map id and the upper-floor share into the report (C12, BL-94)', () => {
    const up = actors().map((a) => (a.id === 2 ? { ...a, pos: [20, 3.4, 10] } : a)) // bot 2 on floor 2, bot 7 on the ground
    const m = runMetrics([{ ...run(), mapId: 'longshore' }, state(0, up)], map)
    expect(m.mapId).toBe('longshore')
    expect(m.upperFloorShare).toBeCloseTo(0.5)
    expect(renderMarkdown([m])).toContain('| 1 | longshore | 50.00% |')
  })
  it('an unfinished log says so', () => {
    expect(runMetrics([run(), state(0)], map).result).toBe('unfinished')
  })
  it('summarize sums kills and deaths per difficulty and pools the spawn deaths', () => {
    const runs = [runMetrics(lines('regular'), map), runMetrics(lines('regular'), map), runMetrics(lines('recruit'), map)]
    const s = summarize(runs)
    expect(s.byDifficulty.regular).toEqual({ runs: 2, kills: 4, deaths: 6, kd: 4 / 6 })
    expect(s.byDifficulty.recruit.runs).toBe(1)
    expect(s.pooledSpawnDeaths.deaths).toBe(9)
    expect(s.pooledSpawnDeaths.early).toBe(runs.reduce((n, r) => n + r.spawnDeaths, 0))
  })
  it('the markdown lists the run, one K/D row per difficulty, TTK per gun and a PASS or FAIL for spawn deaths', () => {
    const md = renderMarkdown([runMetrics(lines('regular'), map)])
    expect(md).toContain('| 1 | tdm | regular | 1 | win | 2-1 |')
    expect(md).toContain('| regular | 1 | 2 | 3 | 0.67 |')
    expect(md).toContain('| 1 | kestrel | 1 |')
    expect(md).toMatch(/Pooled over 1 run\(s\): \d+ of 3 deaths/)
    expect(md).toMatch(/PASS|FAIL/)
  })
  it('FAIL when a run has 2% or more spawn deaths', () => {
    const early = [run(), state(0), spawn(0, 7), kill(50, 1, 7), end()]
    function end() { return { type: 'end', tick: 99, result: 'draw', score: { A: 0, B: 0 } } }
    expect(renderMarkdown([runMetrics(early, map)])).toContain('FAIL')
  })
})

describe('bodyguard metrics (C12 Bodyguard row, BL-101)', () => {
  // bot 2 is the bodyguard: samples 0 and 1 GUARD, 2 ENGAGE, 3 ENGAGE but 20 m from the player, 4 dead (not counted), 5 GUARD with the player dead
  const guard = (state, x, alive = true) => ({ id: 2, team: 'A', pos: [x, 0, 10], alive, hp: 100, state })
  const sample = (tick, g, playerAlive = true) => state(tick, [{ id: 1, team: 'A', pos: [10, 0, 10], alive: playerAlive, hp: 100, state: 'PLAYER' }, g, { id: 7, team: 'B', pos: [40, 0, 40], alive: true, hp: 100, state: 'ROAM' }])
  const lines = [
    run(),
    sample(0, guard('GUARD', 14)),
    sample(60, guard('GUARD', 14)),
    sample(120, guard('ENGAGE', 14)),
    sample(180, guard('ENGAGE', 30)),
    sample(240, guard('ROAM', 14, false)),
    sample(300, guard('GUARD', 14), false),
    kill(100, 2, 7), kill(150, 2, 7), kill(160, 2, 7, 'link'), kill(170, 7, 2), kill(175, 2, 2), kill(180, 1, 7),
    { type: 'end', tick: 301, result: 'draw', score: { A: 0, B: 0 }, maxDecisionMs: 412 },
  ]
  it('counts his ENGAGE share of his alive samples, his kills (no link kill, no self kill, none by others), the near-player share and the slowest decision', () => {
    const g = bodyguardMetrics(lines)
    expect(g.id).toBe(2)
    expect(g.engageShare).toBeCloseTo(2 / 5) // 5 alive samples, 2 in ENGAGE
    expect(g.kills).toBe(2)
    expect(g.nearShare).toBeCloseTo(3 / 4) // both alive in 4 samples; within 12 m in 3 of them (the 20 m one is out)
    expect(g.maxDecisionMs).toBe(412)
  })
  it('a run without a GUARD actor has no bodyguard numbers, and the report shows them', () => {
    expect(bodyguardMetrics([run(), state(0), { type: 'end', tick: 1, result: 'draw', maxDecisionMs: 90 }])).toEqual({ id: null, engageShare: null, kills: 0, nearShare: null, near: 0, both: 0, maxDecisionMs: 90 })
    const md = renderMarkdown([runMetrics(lines, map), runMetrics([run(), state(0)], map)])
    expect(md).toContain('| 1 | 40.00% | 2 | 75.00% | 412 |')
    expect(md).toContain('| 2 | n/a | n/a | n/a | n/a |')
  })
  it('pooledByMap sums the samples of the runs of one map (C12, BL-94, BL-101: across all matches)', () => {
    const longshoreRun = (l) => [{ ...run(), mapId: 'longshore' }, ...l.slice(1)]
    const player = { id: 1, team: 'A', pos: [10, 0, 10], alive: true, hp: 100, state: 'PLAYER' }
    const upstairs = [{ ...player }, { id: 2, team: 'A', pos: [14, 3.4, 10], alive: true, hp: 100, state: 'GUARD' }, { id: 7, team: 'B', pos: [40, 0, 40], alive: true, hp: 100, state: 'ROAM' }]
    const runs = [runMetrics(longshoreRun(lines), map), runMetrics([{ ...run(), mapId: 'longshore' }, state(0, upstairs)], map), runMetrics([run(), state(0)], map)]
    const p = summarize(runs).pooledByMap
    // run 1: 11 alive-bot samples, none upstairs, near-player 3 of 4; run 2: 2 samples, 1 upstairs, near 1 of 1 (the share of run 2 alone is 100%)
    expect(p.longshore).toMatchObject({ runs: 2, upper: 1, alive: 13, near: 4, both: 5 })
    expect(p.longshore.upperShare).toBeCloseTo(1 / 13)
    expect(p.longshore.nearShare).toBeCloseTo(4 / 5)
    expect(Object.keys(p)).toHaveLength(2) // the third run has another map id and is pooled apart
    const md = renderMarkdown(runs)
    expect(md).toContain('Pooled over the 2 run(s) on longshore: upper-floor share 1 of 13 alive-bot samples = 7.69%.')
    expect(md).toContain('Pooled over the 2 run(s) on longshore: bodyguard within 12 m of the player in 4 of 5 samples with both alive = 80.00%.')
  })
})

describe('constants tied to the sim (C12, BL-91)', () => {
  it('the metric copies of the guard leash and the spawn-death window equal the sim values', () => {
    expect(GUARD_LEASH).toBe(BOT.guardLeash)
    expect(SPAWN_DEATH_TICKS).toBe(ticks(MATCH.spawnProtect))
  })
})
