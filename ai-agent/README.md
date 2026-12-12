# Breachline playtest agent

A heuristic player that plays one match headless through `window.__game` and writes a JSONL log (BL-49, C14).
No model and no paid calls: decisions come from `lib/decide.js`, so the same seed repeats.

## Run

```
npm run dev                      # in the game folder; serves http://localhost:5180
npm --prefix ai-agent install    # once
npx --prefix ai-agent playwright install chromium   # once, about 150 MB

node ai-agent/agent.js --mode tdm --difficulty regular --seed 1 --log ai-agent/logs/run1.jsonl
node ai-agent/agent.js --matrix --modes tdm --log ai-agent/logs     # seeds 1..N over mode x difficulty
node ai-agent/report.js --out reports/robot-test.md ai-agent/logs/*.jsonl
```

The agent exits non-zero with a clear message when nothing answers at port 5180; it never starts the server.
It starts the match with `__game.start`, calls `setRealtime(false)`, then repeats `act(decision)` and `step(6)`
until the phase is `ended`. Logs go to `ai-agent/logs/` (git-ignored).

## Start smoke test

`smoke.js` checks the Start path in a real browser (BL-112, BL-12; the "Start does nothing, no gun sound, the page reloads" regression): load, click the
start overlay, click the loadout Start, the phase is `live` within 5 s, no uncaught page error and no console error (a refused pointer lock is a warning from the game, not an error), 10 shots through `__game.act` make at least 10 started gun-shot voices (read from the dev-only `window.__audio.voices`: a casing or a bot sound does not count), and 10 s later the page was not reloaded (navigation entry of type `navigate`, one document load, the marker intact). Two dry runs must FAIL: `SMOKE_DRYRUN_RELOAD=1` reloads the page on purpose, and `SMOKE_DRYRUN_BLOCK_SHOT=1` blocks `shot_rifle.ogg`.

```
npm run dev                                       # or set BREACHLINE_URL to the dev server you use
BREACHLINE_URL=http://localhost:5180 npm --prefix ai-agent run smoke
```

It exits 0 on a pass, 1 when a check fails (every line is printed) and 2 when nothing answers. It is not part of `npm test`.

## Log lines

One JSON object per line, each with `tick` and `type`: `run` (header: seed, mode, difficulty, commit), `state` (every
60 ticks: the player and every actor with id, team, pos, alive, hp, brain state, plus the capture points), `event`
(the sim event under `event`), `action` (first use of a gun id, `ads`, `sprint`, `slide`, `jump`, `crouch`, `reload`),
`screen` (`screen-scoreboard`, `screen-end`), `console` (errors and warnings) and `end` (result and final score).

## Report

`report.js` computes the C12 metrics per run (result, score, kills per side, average TTK per gun, bot K/D, spawn
deaths, stuck actors, out-of-map positions, console errors), one K/D row per difficulty, and the pooled spawn-death
rate with a PASS or FAIL against the 2% limit of BL-50. It also prints an upper-floor table (the share of samples above the
ground floor, per run and map) and a Bodyguard table (BL-101: ENGAGE share, kills, share within 12 m of the player with both
alive, slowest decision step).

## Tests

The pure parts (`lib/decide.js`, `lib/geom.js`, `lib/metrics.js`) are tested by the game's Vitest run
(`npm test`); Playwright is never imported there.
