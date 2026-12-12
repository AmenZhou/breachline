# Breachline

A fast military first-person shooter that runs in a browser tab: you and your squad of bots against a bot team, on two
original maps. Built with TypeScript, [three.js](https://threejs.org/) and Vite. Original world, names, maps and look.

- **Modes:** Team Deathmatch (10:00, most kills wins) and Control (three capture points).
- **Maps:** Longshore (default; a 120 x 90 m port with two- and three-floor buildings, 8 v 8) and Saltworks (6 v 6).
- **Guns:** eight classes (assault rifle, SMG, shotgun, marksman rifle, sniper, LMG, launcher, pistol), each with its own
  model in first person and on the soldiers.
- **Bots:** they take cover, use the upper floors, miss sometimes and are never aimbots; one bodyguard stays near you.
- **Look:** buildings, crates and ground use CC0 photo textures with frames, trims and contact shading; the soldiers and
  guns are built in code, with close-up fabric, leather and metal detail.
- **Deterministic simulation:** the game logic (`src/sim/`) is pure and seeded, so the same seed plays the same match.

## Run it

Needs Node.js 22 or newer.

```
npm install
npm run dev          # http://localhost:5180
```

Click **Start**, pick a loadout and play. Add `?map=saltworks` to the address to play the second map.

A production build: `npm run build`, then `npm run preview` (http://localhost:5181).

## Controls

| Input | Action |
|---|---|
| W A S D | Move |
| Mouse | Look (the page locks the pointer) |
| Left mouse | Fire |
| Right mouse | Aim down sights (hold) |
| Shift | Sprint (toggle) |
| C | Crouch; while sprinting, slide |
| Space | Jump |
| R | Reload |
| 1 / 2 / 3 | First gun / second gun / pistol |
| G | Grenade |
| 4 / 5 / 6 | Use a streak reward |
| Tab | Scoreboard |
| Esc | Pause and settings |

## Tests

```
npm test               # unit tests (Vitest)
npm run test:browser   # rendering tests in headless Chromium (needs the Playwright browser, see below)
npm run build          # type check and bundle
```

## The test robot

`ai-agent/` holds a scripted player that plays whole matches headless through `window.__game` and writes a JSON-lines
log; `ai-agent/report.js` turns logs into a report (scores, time to kill, stuck bots, spawn deaths, upper-floor use).
It needs no model and makes no paid calls, so a seed always gives the same match. See [ai-agent/README.md](./ai-agent/README.md).

```
npm run dev                                         # in one terminal
npm --prefix ai-agent install                       # once
npx --prefix ai-agent playwright install chromium   # once
node ai-agent/agent.js --map longshore --mode tdm --difficulty regular --seed 1 --log ai-agent/logs/run1.jsonl
node ai-agent/report.js --out report.md ai-agent/logs/*.jsonl
```

Add `--headed` to watch the robot play in a visible browser window.

The Start path (click Start, phase live, gun sound, no reload) has its own browser check: with the dev server up, `BREACHLINE_URL=http://localhost:5180 npm --prefix ai-agent run smoke`.

## Project layout

| Path | What it holds |
|---|---|
| `src/sim/` | The game rules: movement, guns, damage, bots, modes (pure TypeScript, no DOM) |
| `src/render/` | three.js scene: world, textures, soldiers, guns, effects |
| `src/ui/` | HUD, menus and overlays |
| `src/audio.ts`, `public/audio/` | Sound: Web Audio, recordings and synthesis (the 9 recordings are in; the 45 Kenney clips are still to be added) |
| `src/map/`, `maps/` | Map loading and the two maps (`scripts/build-longshore.mjs` generates Longshore) |
| `public/textures/` | CC0 texture files with their `CREDITS.md` |
| `specs/` | Requirements (index `requirements.md`, text in `requirements/` by milestone and topic, ids BL-n), contracts and their status table |
| `ai-agent/` | The test robot and its report |
| `DESIGN.md`, `MULTIPLAYER.md` | The original game design and the plan for online play (the specs win where they differ) |

## Credits

The textures are CC0 (public domain) from [Poly Haven](https://polyhaven.com/); each file, its author and its page are
listed in `public/textures/world/CREDITS.md` and `public/textures/figures/CREDITS.md`. The sound recordings are CC0 too (BigSoundBank, Kenney), listed in
`public/audio/CREDITS.md`.

There is no `CHANGELOG.md`: the history table in [specs/README.md](./specs/README.md) is the changelog.
