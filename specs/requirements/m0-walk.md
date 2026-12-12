# Breachline v1 requirements: M0: grey-box walk

Part of the Breachline requirements. The shared conventions (priority, status words, test names, units) and the index of every id are in [../requirements.md](../requirements.md); the interfaces and tables C1 to C14 are in [../contracts.md](../contracts.md).

## M0 — Grey-box walk

### BL-1 Fixed 60 Hz simulation step
P1 · Proposed · DESIGN.md §6, §13
The game MUST advance the simulation in fixed steps of 1/60 s, separate from the render frame rate. The accumulator MUST use integer microseconds (C1) and `src/loop.ts` MUST have no DOM.
Acceptance:
- `loop.test.ts › 60 frames of 16667 µs produce exactly 60 sim steps`
- `loop.test.ts › the accumulator is an integer after every frame`
- `loop.test.ts › 30 fps and 144 fps frame times for 3 s, with the same input script, give 180 steps (±1) and equal states at equal tick`
- `architecture.test.ts › src/loop.ts imports no DOM types and uses no DOM globals`

### BL-2 Frame accumulator clamp
P1 · Decided 2026-12-02 · DESIGN.md §13 (added there 2026-12-02)
The game loop MUST run at most 5 sim steps per rendered frame and drop the extra time (this is the only case where BL-1's step count is not kept).
Acceptance:
- `loop.test.ts › a 1 s frame stall (one frame of 1,000,000 µs) runs 5 steps, not 60`
- `loop.test.ts › the dropped time does not carry into the next frame`

### BL-3 sim/ has no Three.js
P1 · Proposed · DESIGN.md §13
Every file in `src/sim/` MUST be plain TypeScript and MUST NOT import Three.js, the DOM or `window`.
Acceptance:
- `architecture.test.ts › no file under src/sim imports three, or uses document or window`
DOM tests (`hud`, `ui`, `settings`, `audio`) run under the `happy-dom` Vitest environment, set per file with `// @vitest-environment happy-dom`; the dev dependency `happy-dom` is installed in M0 (C2). Web Audio is stubbed in the audio tests (there is no `src/audio.ts` and no audio test before M5, BL-69). (default; owner may change at PLAYTEST)

### BL-4 Tunable numbers in one file
P2 · Proposed · DESIGN.md §6 (heading)
All movement numbers in §6, and every number in contracts.md, MUST live in one tuning file `src/sim/tuning.ts` (C2), not inside logic. Every DESIGN.md number lives in `tuning.ts` and is pinned by `tuning.test.ts`; sim code has no other gameplay number literals (reviewed in code review).
Acceptance:
- `tuning.test.ts › every DESIGN.md §6, §7, §8, §10 and §11 number equals its literal in tuning.ts` (the only test that repeats the numbers as literals, C2)
- All other tests import their expected values from `tuning.ts`, so changing a value in the tuning file changes the matching test result with no other edit (and a typo in `tuning.ts` fails `tuning.test.ts`).

### BL-5 Ground movement speeds
P1 · Proposed · DESIGN.md §6
The player MUST move at: walk 4.5 m/s, sprint 6.5 m/s, crouch 2.2 m/s, ADS walk 2.7 m/s (60% of walk). Crouch MUST use a smaller hitbox (C3: height 1.2 m instead of 1.8 m, eye 1.05 m instead of 1.65 m). Sprint, crouch, ground acceleration (40 m/s²), deceleration (50 m/s²), air control and diagonal rules follow C4 (default; owner may change at PLAYTEST). A player MUST NOT fire while sprinting: a fire press while sprinting ends sprint and the first shot comes 9 ticks later (the 150 ms sprint-to-fire delay); fire is also locked for 9 ticks after a sprint ends for any other reason, except that a slide start is exempt from this lock (C4).
Acceptance:
- `movement.test.ts › walk reaches 4.5 m/s`, `› sprint 6.5`, `› crouch 2.2`, `› ADS walk 2.7`
- `movement.test.ts › ground acceleration is 40 m/s² and deceleration 50 m/s²; walk reaches 4.5 m/s in 7 ticks (±1) (= ceil(4.5 / 40 × 60)) and sprint reaches 6.5 m/s in 10 ticks (±1) (= ceil(6.5 / 40 × 60))`
- `movement.test.ts › a slide start is exempt from the 9-tick sprint-to-fire lock: fire works on the first tick of a slide`
- `movement.test.ts › crouch hitbox is smaller than the standing hitbox`
- `movement.test.ts › a fire press while sprinting ends sprint and the first shot comes 9 ticks later`
- `movement.test.ts › fire is locked for 9 ticks after a sprint ends`
- `movement.test.ts › a fire press edge, an ADS press edge, move input 0 and reload start each end sprint`
- `movement.test.ts › diagonal input is no faster than straight input`
- `movement.test.ts › air acceleration is 30% of ground acceleration`

### BL-6 Slide
P1 · Decided 2026-12-02 · DESIGN.md §5, §6
Pressing C while sprinting at 6 m/s or more MUST start a slide at 8.0 m/s that decays to 2.2 m/s over 0.6 s (36 ticks), then the player is crouching. A slide MUST have a 1 s cooldown. The slide direction is locked; fire and ADS are allowed; jump ends the slide (C4).
Decided part: the 8.0 → 2.2 m/s over 0.6 s, the 1 s cooldown and that it follows sprint plus crouch (DESIGN.md §5, §6, owner answer 15). Defaults (default; owner may change at PLAYTEST): the 6 m/s trigger, linear decay, locked direction, fire and ADS allowed, jump ends it, the crouch hitbox during a slide, and release of C ends the slide into stand if there is headroom, else crouch (C4).
Acceptance:
- `movement.test.ts › slide decays 8.0→2.2 m/s over 0.6 s`
- `movement.test.ts › slide ends in crouch`
- `movement.test.ts › second slide within 1 s is refused`
- `movement.test.ts › slide direction stays locked while the view turns; jump ends the slide`
- `movement.test.ts › slide decay is linear (speed at 18 ticks is the mean of 8.0 and 2.2, ±1 tick)`
- `movement.test.ts › releasing C ends the slide: stand with headroom, crouch under a low box`
- `movement.test.ts › a slide uses the crouch hitbox; an airborne player uses the standing hitbox`
The 1 s cooldown starts when the slide ends.

### BL-7 Jump
P1 · Proposed · DESIGN.md §6
Space MUST make the player jump 1.0 m high (jump speed 6.32 m/s, gravity 20 m/s², C3). The sim integrates vertical motion with the exact constant-gravity step `y += v·dt − ½·g·dt²; v −= g·dt` (C3). The player MUST NOT jump again while in the air.
Acceptance:
- `movement.test.ts › jump apex is 1.0 m (±0.05)`
- `movement.test.ts › no second jump in the air`
No double jump; sprint and slide cannot start in the air. (default; owner may change at PLAYTEST)

### BL-8 AABB collision
P1 · Proposed · DESIGN.md §13
Movement MUST collide with the map using axis-aligned boxes only. There MUST be no physics engine. Proposed 2026-12-06 (BL-93, owner approved the draft): going down a stair step of at most `MOVE.stepUp` keeps the actor grounded; see BL-93.
Acceptance:
- `movement.test.ts › player cannot enter a box`
- `movement.test.ts › player slides along a wall, not stuck`
- `movement.test.ts › fast slide does not tunnel through a thin wall`
- `movement.test.ts › a 0.35 m box is stepped onto and a 0.4 m box is not`
- `movement.test.ts › a jump lands on a box top`
- `movement.test.ts › hitting a box underside stops upward velocity`
- `movement.test.ts › actors block each other (box vs box), teammates included`
- `movement.test.ts › a dead actor is removed from collision and does not block bullets`
- `package.json` has no physics-engine dependency.

### BL-9 Map JSON format
P1 · Proposed; the 2026-12-09 amendment of the render-box line (it also runs on the textured scene) is Building (commit 73fd29e) · DESIGN.md §9
A map MUST be one JSON file that follows the schema in C8 (boxes with a material enum, spawns with team and yaw, waypoints, explicit edges, cover points, capture points with radius 4). The same data MUST build both the collision and the visuals. Proposed 2026-12-06 (BL-92, BL-97, owner approved the draft): the checks below run for every bundled map listed in `src/map/index.ts` (Saltworks and Longshore), each with the minimums of its own map (C8); the Saltworks test names stay and become one function run for each map.
Acceptance:
- `map.test.ts › saltworks.json parses and has boxes, spawns, waypoints, edges, cover points, capture points`
- `map.test.ts › invalid map (missing key, min > max, unknown material, edge to a missing waypoint) is rejected with a clear error`
- `map.test.ts › minimums hold: 6 spawns per team, 30 waypoints, 12 cover points, 3 capture points (C8)`
- `map.test.ts › each spawn has a clear line of sight to its nearest waypoint`
- `map.test.ts › every cover point and every capture point has a waypoint with clear line of sight`
- `map.test.ts › collision boxes and render boxes are built from the same list` (test name: one visual instance (mesh or instanced) per box with matching bounds; a draw-call-saving InstancedMesh is allowed). The trim mesh of BL-106 is not a map box: it is not in `boxInstances`; the test runs for `buildScene(map)` and for `buildScene(map, stubTextures)`, so box i keeps its bounds in the textured scene too (BL-105 acceptance, spec review round 3).
- `map.test.ts › the ground is the solid plane y = bounds.min.y, every box is solid whatever its material, and actors are clamped inside bounds (C8)`
- `map.test.ts › collision boxes equal the committed snapshot maps/saltworks.boxes.json` (C8)

### BL-10 Saltworks map
P1 · Proposed · DESIGN.md §9
`maps/saltworks.json` MUST describe an 80 × 60 m port with three lanes: left (long dock sight line), middle (warehouse, close range), right (container yard, mid range, many corners). Proposed 2026-12-06 (BL-92): this requirement is about Saltworks only and is unchanged; the second map, Longshore, is BL-92 and Saltworks stays the map of the tests and of `?map=saltworks` (BL-97).
Acceptance:
- `map.test.ts › saltworks bounds are 80 × 60 m`
- `map.test.ts › every team has 6 or more spawn points; there are 3 capture points A, B, C; fewer than 200 waypoints`
- `map.test.ts › every spawn and waypoint is reachable from every other along the edges`
- Lane feel: owner check at PLAYTEST.

### BL-11 Input and controls
P1 · Proposed · DESIGN.md §5
The game MUST support: WASD move, mouse look with Pointer Lock, left mouse fire, right mouse ADS (hold), Shift sprint (toggle), C crouch (hold), Space jump, R reload, 1/2/3 weapon (BL-90), G grenade, 4/5/6 streaks, Tab scoreboard, Esc pause. Each key arrives with its milestone: M0 WASD, mouse look, Shift, C, Space; M1 left and right mouse, R, 1, 2, 3 (key 3 is slot 3 since BL-90; it was a streak key before); M3 Tab; M4 G, 4, 5, 6; M5 Esc pause menu (in M0 Esc only releases the pointer). The only sim keys are the InputFrame bits and the axes (WASD = `moveX`, `moveZ`; mouse = `yaw`, `pitch`); Tab and Esc are UI-only and have no bit (C5). The robot opens the scoreboard by dispatching a `Tab` keydown and keyup on `window`. Each sim key is one bit of the InputFrame (C5). Before the M5 menus, M0 to M4 use two overlays: a click-to-start overlay (`data-test="start-overlay"`) that starts a TDM, Regular, random-seed match when the URL has no start parameters (mode, difficulty, seed; `?map=` alone keeps the overlay, BL-97), and a click-to-resume overlay (`resume-overlay`) after a pointer-lock loss (C14).
Acceptance:
- `input.test.ts › each sim key and button in §5 maps to one InputFrame bit or axis (C5); Tab and Esc map to none`
- `input.test.ts › a Tab keydown and keyup on window opens and closes the scoreboard`
- `input.test.ts › Shift sends a toggle edge; the sim turns sprint on and off`
- `__game.act({buttons: {...}})` sets the held input as in C7 and `state()` shows the effect.
- Feel of mouse look: owner check at PLAYTEST.

### BL-12 Debug hook for the test agent
P1 · Decided 2026-12-02 · DESIGN.md §13, §14 (`step(n)` added there 2026-12-02)
The game MUST expose `window.__game` with `state()`, `act(input)` and `step(n)` (owner decision). Decided part: those three calls and that the hook exists in dev builds only. The exact calls, the `state()` fields, the phase enum (`menu | loadout | live | paused | ended`), `setRealtime`, `unlockAll`, `grantReward`, `pause`, `resume` and `start` are in C7 and are defaults (default; owner may change at PLAYTEST). `window.__game` MUST exist in dev builds only (`import.meta.env.DEV`). `state()` MUST return plain JSON.
Acceptance:
- `debug.test.ts › state() output survives JSON.stringify/parse unchanged`
- `debug.test.ts › state() has every field of C7`
- Observable: after `setRealtime(false)`, `__game.step(60)` returns 60 and advances `state().tick` by exactly 60 while phase is `live`.
- Observable: `__game.step(60)` returns 0 and leaves `tick` unchanged while phase is `paused` or `ended` (agrees with BL-71); `step(n)` stops after the `match_end` tick and returns the number of ticks actually advanced.
- Observable: `__game.act({...})` changes the player after the next tick (visible in the `state()` after the next `step`); an omitted field keeps its previous value, `buttons` merges, and the input stays held until `act` is called again.
- Observable: `__game.start(...)` gives phase `live` with no pointer lock; `__game.pause()` gives `paused` and `__game.resume()` gives `live`.
- Observable (added 2026-12-10 after the Start bug; to be shown to the owner): after a click on the start overlay and a click on the loadout Start, `__game.state().phase` is `live` within 5 s with no uncaught page error; `ai-agent/smoke.js` checks it (BL-112, "Start-path regression lines").
- `debug.test.ts › state() holds the full sim state: projectiles and drones with ids and positions, lastShotTick and lastShotSuppressed per actor, echoUntilTick per team, player.attachment, player.recoil, and brains` (the fields of later features exist from M0 with empty or default values: empty arrays, `null`; `player.weapon` is `null` before M1; the checks of later fields run from the milestone that adds them)
- `debug.test.ts › __game is not installed when import.meta.env.DEV is false` (uses `vi.stubEnv`)
`state()` is a debug view: the world state plus `BotBrains` (`brains`; the bot RNG lives inside `BotBrains`). `state().events` is a separate debug log capped at the last 256 events; nothing else consumes it (C7).

### BL-13 Original content
P1 · Decided 2026-12-02; the 2026-12-09 image-folder pointer (last paragraph) is Building for `public/textures/world/` (commits f619b19, 73fd29e) and for `public/textures/figures/` (BL-107, commit 7d3cfbb; `content.test.ts` checks both folders) · DESIGN.md §2
Names, maps, streak names, HUD, menus, music and sound MUST be original. No copied map, name or streak (for example "UAV", "Care Package").
Acceptance:
- `content.test.ts › no word of the banned list (C13) appears, case-insensitive whole word, in src/, maps/, index.html or public/` (the scan excludes `*.test.ts`)
- Review before release: owner check at PLAYTEST (map and HUD not a copy of a known game).
The owner kept the defaults: working title "Breachline", near-future 2041 setting, Meridian Group vs Ashfall Company. The banned list itself is a default (C13) (default; owner may change at PLAYTEST).
Pointer (2026-12-08, no change of rule): soldiers and guns carry no real brand, unit insignia, flag, text, number or character of another game (BL-98, BL-99, BL-100, BL-104). The image and texture part is checked by `content.test.ts`: since 2026-12-09 (Building, with BL-105 and BL-107) image files are allowed only in two folders, each with its own `CREDITS.md` that lists every file in it: `public/textures/world/` (BL-105: 15 CC0 files from Poly Haven, plain surfaces with no brand, text or insignia) and `public/textures/figures/` (BL-107: 4 CC0 normal maps; a figure uses these 4 and the one file `blue_metal_plate_nor_gl_1k.jpg` of the first folder, 4 + 1 figure files, and that file stays in the `world/` folder with no second copy); every other image, texture or font file in the repo is still refused, and `TextureLoader`, `ImageLoader`, `CanvasTexture`, an image URL or an image file name may appear only in `src/render/world.ts` among the non-test `.ts` files under `src/render/` (the scope of the existing test; test files, `scripts/*.mjs`, the browser tests' static helper and `ai-agent` are outside the scan and may name image files). No brand, insignia, text or number on parts is a review check, not a test.
- Amended 2026-12-10 (Proposed): `public/textures/world/` holds 27 jpg and 1 hdr in pack folders; a new third folder `public/audio/` (54 `.ogg` files, its own `CREDITS.md`, nothing else allowed); `IMAGE_EXT` gains `.hdr`; a new audio list (`.ogg .mp3 .wav .m4a .flac .opus .aac`) is allowed only in `public/audio/`; `CanvasTexture` may also appear in `src/render/gentex.ts` (the decal atlas, fx atlas and blob, generated in code, no file); `HDRLoader` only in `src/render/world.ts`; `AudioContext`, `decodeAudioData` and `fetch` of audio URLs only in `src/audio.ts`; the image names inside `src/render` code become 32 distinct names (19 + the 13 new, **computed**). The banned-word scan skips binary files as before. Review checks: no brand, insignia, text or number of another game in any image; sound file names carry no real brand.

### BL-14 v1 is single-player vs bots
P1 · Decided 2026-12-02 · DESIGN.md §3, §16; MULTIPLAYER.md §1
Version 1 MUST be single-player against bots, in a desktop browser. It MUST NOT contain networking, accounts, vehicles, destructible walls, gamepad, mobile or paid assets.
Acceptance:
- `scope.test.ts › source has no WebSocket, no XHR or fetch except same-origin static assets, and no account code`
- `package.json` has no `ws` dependency in v1.
Decided part: single-player against bots, desktop browser, none of the excluded features (owner, DESIGN.md §3, §16). The test file names and the scan rules are defaults (default; owner may change at PLAYTEST).
