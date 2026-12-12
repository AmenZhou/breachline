# Breachline v1 requirements: Multiplayer-ready rules

Part of the Breachline requirements. The shared conventions (priority, status words, test names, units) and the index of every id are in [../requirements.md](../requirements.md); the interfaces and tables C1 to C14 are in [../contracts.md](../contracts.md).

## Multiplayer-ready rules

Source: MULTIPLAYER.md §2. All Decided 2026-12-02. They are cheap now and expensive later. The determinism test in BL-R2 and BL-R3 is the Vitest check named in MULTIPLAYER.md §2.

### BL-R1 Input frames
P1 · Decided 2026-12-02 · MULTIPLAYER.md §2 R1; DESIGN.md §13
Each `sim/` tick MUST take one `InputFrame` per player and bot, as in C5 (`{id, seq, buttons, moveX, moveZ, yaw, pitch}`; `buttons` is a bitmask of held keys; the sim derives presses from the previous frame), and `sim/` MUST NOT read the keyboard or mouse. The step is `step(state, frames: Record<id, InputFrame>)`. The only sim keys are the InputFrame bits and axes; Tab and Esc are UI-only (C5).
Decided part: one InputFrame per player and bot per tick, and `sim/` never reads the keyboard or mouse (MULTIPLAYER.md R1). The frame's exact fields, the held-buttons bitmask and the repeat-previous-frame rule are defaults (C5) (default; owner may change at PLAYTEST).
Acceptance:
- `architecture.test.ts › sim step signature takes a Record of InputFrame by id`
- `input.test.ts › the bit table in C5 matches the keys of §5`
- `input.test.ts › the sim derives a press from a bit that goes 0 → 1 between frames`
- `architecture.test.ts › no file under src/sim references KeyboardEvent, MouseEvent, document or navigator`
- `input.test.ts › input.ts is the only place that turns key and mouse events into an InputFrame`

### BL-R2 Seeded RNG
P1 · Decided 2026-12-02 · MULTIPLAYER.md §2 R2
`sim/` MUST use a seeded RNG that the caller passes in, and MUST NOT call `Math.random()`. The RNG state is a plain number in the world state (so it survives JSON); bots use a separate RNG stream with its own number, seeded from the match seed (C9); the bot RNG lives in `BotBrains`, outside the sim world state (C9). Replay equality (BL-R7) means the sim world state is deep-equal, comparing the world state only: `brains`, the bot RNG and `bots[].state` are excluded.
Decided part: a seeded RNG passed in, no `Math.random()`, a plain-number state (MULTIPLAYER.md R2). The separate bot stream is a default (default; owner may change at PLAYTEST).
Acceptance:
- `determinism.test.ts › same seed and same inputs twice give equal states after 1800 ticks`
- `determinism.test.ts › a different seed gives a different state`
- `determinism.test.ts › bot decisions do not change the gun-spread stream`
- `state.test.ts › the gun RNG state is a number in state and the bot RNG state is a number in BotBrains`
- `architecture.test.ts › no Math.random under src/sim`

### BL-R3 No clock
P1 · Decided 2026-12-02 · MULTIPLAYER.md §2 R3
`sim/` MUST NOT read the clock (`Date.now()`, `performance.now()`). Time MUST be `tick × 1/60 s`.
Acceptance:
- `architecture.test.ts › no Date.now or performance.now under src/sim`
- `determinism.test.ts › the result does not change when the test clock is faked to a different time`

### BL-R4 Events
P1 · Decided 2026-12-02 · MULTIPLAYER.md §2 R4
The sim MUST emit at least the events `shot`, `hit`, `kill`, `spawn` and `streak`, plus `explosion`, `shell`, `reload`, `match_end` and `capture` (C6, with the payload table). Render, sound and HUD MUST only react to events for one-shot effects; they may read state but never write it.
Decided part: the five minimum events (MULTIPLAYER.md R4). The extra events and the payload fields are defaults (C6) (default; owner may change at PLAYTEST).
Acceptance:
- `events.test.ts › one tick with a firing player returns a shot event; a lethal hit returns hit and kill`
- `events.test.ts › a spawn and a streak use return their events`
- `events.test.ts › every event has type and tick, and the fields of its C6 row`
- `events.test.ts › a reload, a match end and a point capture emit reload, match_end and capture`
- `architecture.test.ts › files under src/render, src/ui and src/audio.ts import from src/sim only: sim types, src/sim/tuning.ts (read-only constants), src/sim/selectors.ts, and the pure read functions of src/sim/progression.ts (catalogue, unlocked items, XP for a match); never step or any function that mutates state` (map types and the map loader live in `src/map/`, outside sim, and may be imported)
- (M4) `events.test.ts › every explosion or shell emits one hit per damaged actor, and drone and shell events carry ownerId (C6)`
The selectors are `spread(state, actorId)`, `adsZoom(state, actorId)`, `visibleOnMinimap(state, viewerId)` and `crosshairGap(state)` (C2), plus `scopeShown(state, actorId)` (Proposed, BL-79). The HUD, decals and sound each use their own consumer of the sim's returned event list; `state().events` is only a debug log (C7).
Milestones: the streak, explosion and shell events are M4; the capture event is M5; the `reload` event is M1. Tests for them are tagged with that milestone and run from it.

### BL-R5 Numeric ids
P1 · Decided 2026-12-02 · MULTIPLAYER.md §2 R5
Every player, bot, grenade, shell, missile and drone MUST have a numeric `id` (all projectiles and effect entities), and code MUST look entities up by id, not by object reference. `state()` lists them all as plain data: `projectiles` (grenades, shells and missiles) and `drones` with their ids and positions (C7).
Decided part: numeric ids and lookup by id (MULTIPLAYER.md R5). Which entity kinds appear in `state()` and their fields are defaults (C7) (default; owner may change at PLAYTEST).
Acceptance:
- `state.test.ts › every entity in state has a unique number id`
- (M4) `state.test.ts › projectiles and drones appear in state with ids and positions`
- (M4) `state.test.ts › a grenade, a barrage shell and a drone each have a unique id; events refer to entities by id only`

### BL-R6 Plain-data state
P1 · Decided 2026-12-02 · MULTIPLAYER.md §2 R6
World state MUST be plain data (no class instances, no Three.js objects, no functions) and MUST survive a JSON round trip.
Acceptance:
- `state.test.ts › JSON.parse(JSON.stringify(state)) deep-equals state after 600 ticks of a full match`
- `state.test.ts › state has no functions or class instances`

### BL-R7 Bots use InputFrame
P1 · Decided 2026-12-02 · MULTIPLAYER.md §2 R7
A bot MUST drive the sim through the same `InputFrame` as a human. Bot "brains" (state-machine state, timers, bot RNG, target and path) are a separate plain-data object `BotBrains` outside the sim world state; bots act only by producing InputFrames (C9).
Acceptance:
- `bots.test.ts › bots.ts returns an InputFrame for each bot`
- `bots.test.ts › feeding a recorded bot InputFrame stream to the sim gives a sim world state (BotBrains excluded) deep-equal to the live bot run`
- `bots.test.ts › BotBrains survives a JSON round trip (JSON.parse(JSON.stringify(brains)) deep-equals brains)`
- `state.test.ts › state() exposes each bot's brain state read-only for the robot and tests`
