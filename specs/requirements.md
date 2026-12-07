# Breachline v1 — Requirements

Source: [DESIGN.md](../DESIGN.md) (v0.1) and [MULTIPLAYER.md §2](../MULTIPLAYER.md). Index and status legend: [README.md](./README.md). Exact interfaces, tables and defaults (time, body, movement, input frame, events, `__game`, map schema, bots, unlock catalogue, metrics, banned names, files): [contracts.md](./contracts.md), cited as C1 to C14.

Priority: P1 core, P2 important, P3 nice to have.
"Owner check at PLAYTEST" means only a person can judge it. There is no fake test.
Test names use the form `file.test.ts › test name` (the file sits next to its source, C2). They are targets for the build phases, not existing tests.
A time in ms or s is checked within ±1 tick (C1). Tests import expected numbers from `src/sim/tuning.ts`, not from literals; the one exception is `tuning.test.ts`, which pins every DESIGN.md number as a literal (C2). Test titles may keep the human numbers.
Coordinates, axes, yaw and units follow C3; `pos` is the feet.
A value that the owner did not decide is a default and is marked "(default; owner may change at PLAYTEST)"; its requirement stays Proposed.

---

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
P1 · Proposed · DESIGN.md §9
A map MUST be one JSON file that follows the schema in C8 (boxes with a material enum, spawns with team and yaw, waypoints, explicit edges, cover points, capture points with radius 4). The same data MUST build both the collision and the visuals. Proposed 2026-12-06 (BL-92, BL-97, owner approved the draft): the checks below run for every bundled map listed in `src/map/index.ts` (Saltworks and Longshore), each with the minimums of its own map (C8); the Saltworks test names stay and become one function run for each map.
Acceptance:
- `map.test.ts › saltworks.json parses and has boxes, spawns, waypoints, edges, cover points, capture points`
- `map.test.ts › invalid map (missing key, min > max, unknown material, edge to a missing waypoint) is rejected with a clear error`
- `map.test.ts › minimums hold: 6 spawns per team, 30 waypoints, 12 cover points, 3 capture points (C8)`
- `map.test.ts › each spawn has a clear line of sight to its nearest waypoint`
- `map.test.ts › every cover point and every capture point has a waypoint with clear line of sight`
- `map.test.ts › collision boxes and render boxes are built from the same list` (test name: one visual instance (mesh or instanced) per box with matching bounds; a draw-call-saving InstancedMesh is allowed)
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
- `debug.test.ts › state() holds the full sim state: projectiles and drones with ids and positions, lastShotTick and lastShotSuppressed per actor, echoUntilTick per team, player.attachment, player.recoil, and brains` (the fields of later features exist from M0 with empty or default values: empty arrays, `null`; `player.weapon` is `null` before M1; the checks of later fields run from the milestone that adds them)
- `debug.test.ts › __game is not installed when import.meta.env.DEV is false` (uses `vi.stubEnv`)
`state()` is a debug view: the world state plus `BotBrains` (`brains`; the bot RNG lives inside `BotBrains`). `state().events` is a separate debug log capped at the last 256 events; nothing else consumes it (C7).

### BL-13 Original content
P1 · Decided 2026-12-02 · DESIGN.md §2
Names, maps, streak names, HUD, menus, music and sound MUST be original. No copied map, name or streak (for example "UAV", "Care Package").
Acceptance:
- `content.test.ts › no word of the banned list (C13) appears, case-insensitive whole word, in src/, maps/, index.html or public/` (the scan excludes `*.test.ts`)
- Review before release: owner check at PLAYTEST (map and HUD not a copy of a known game).
The owner kept the defaults: working title "Breachline", near-future 2041 setting, Meridian Group vs Ashfall Company. The banned list itself is a default (C13) (default; owner may change at PLAYTEST).

### BL-14 v1 is single-player vs bots
P1 · Decided 2026-12-02 · DESIGN.md §3, §16; MULTIPLAYER.md §1
Version 1 MUST be single-player against bots, in a desktop browser. It MUST NOT contain networking, accounts, vehicles, destructible walls, gamepad, mobile or paid assets.
Acceptance:
- `scope.test.ts › source has no WebSocket, no XHR or fetch except same-origin static assets, and no account code`
- `package.json` has no `ws` dependency in v1.
Decided part: single-player against bots, desktop browser, none of the excluded features (owner, DESIGN.md §3, §16). The test file names and the scan rules are defaults (default; owner may change at PLAYTEST).

---

## M1 — Shoot

### BL-15 Hitscan ray test
P1 · Proposed · DESIGN.md §7, §13
A shot MUST be one ray against the map boxes and the hit zones (C3); the Breaker-12 shot is 8 such rays, one per pellet, traced one at a time (BL-53, proposed 2026-12-05). There MUST be no bullet physics. The same ray code (slab test) MUST serve bullets and bot sight. A glass box does not stop a bullet or a sight ray (BL-86, Proposed 2026-12-03).
Acceptance:
- `raycast.test.ts › ray hits the nearest box`
- `raycast.test.ts › ray that starts inside a box, parallel to a face, or misses returns the correct result`
- `raycast.test.ts › a wall between shooter and target blocks the hit`
- `raycast.test.ts › a bullet passes through a teammate's box and hits the enemy behind` (bullets pass through teammates; no friendly fire, BL-45)

### BL-16 Fire rate, magazine, reload
P1 · Building (commits c2fa80b, f8fc81c, 165334d, 565eefc, 76f58ad: Extended mag applies to the primary only; the Breaker-12 per-shell reload and interrupt sentence proposed 2026-12-05) · DESIGN.md §7
Each gun MUST fire at its RPM (interval rounded to whole ticks, C1), hold its magazine size, and reload in its reload time. Firing with an empty magazine MUST do nothing. Reload MUST be cancelled by weapon switch (default; owner may change at PLAYTEST). Firing during a reload does nothing, except the Breaker-12, where fire held with at least 1 shell loaded interrupts the shell reload and shoots in the same tick (exact rules in BL-53; before this task (c6ecd01) this was not built: the Breaker-12 reload was one 0.5 s timer and a fire press did nothing; per-shell reload, one shell every 30 ticks, and the interrupt are proposed 2026-12-05 and built in this branch). A reload MAY be started while ADS; starting it ends ADS, and ADS resumes after the reload if the button is still held (C4: ADS active = `adsHeld && !sprinting && !reloading && !switching`). Reload start also ends sprint.
Instant refill (owner decision 2026-12-03, a playtest rule for the human player only): in the tick a shot takes the human player's magazine to 0, the magazine MUST be refilled to full at once, with no reload time and no `reload` event. "Full" is the effective magazine size, Extended mag included (C11: Kestrel 45, not 30). The rule belongs to an actor flag `instantRefill` (plain data in the C7 state), set true at match setup for the human player only and false for every bot, so the sim bakes in no particular human (R1 to R7). The implementation first used an `a.id === PLAYER_ID` check in `src/sim/weapons.ts` (added by commit c2fa80b on this branch; commit c3a1baa has no such check) and then moved to `a.instantRefill` (f8fc81c); every bot keeps the normal reload. The R key still reloads a part-full magazine as above.
Decided part: the instant refill for the human player (owner 2026-12-03). The rest of BL-16 keeps the status in the header (Building).
Acceptance:
- `weapons.test.ts › Kestrel fires 750 RPM (5 ticks between shots)`, `› mag 30`, `› reload 2.2 s (132 ticks)` (the reload-time test uses the R key on a part-full magazine, because an emptied human magazine refills at once)
- `weapons.test.ts › the human player's empty magazine refills in the same tick, to the effective size (45 with Extended mag on the Kestrel); a bot's does not; the rule follows the instantRefill flag: an actor with the flag set refills and one without does not, whatever its id`
- `weapons.test.ts › empty magazine does not fire` (the test sets `mag` to 0 directly on the human player, or uses a bot, since a human's magazine never stays empty after a shot)
- `weapons.test.ts › switching weapon cancels reload`
- `weapons.test.ts › reload can be started while ADS and ends ADS`
- `weapons.test.ts › a fire press during a reload does nothing (rifle, SMG, pistol, sniper)`

### BL-17 Kestrel assault rifle
P1 · Proposed · DESIGN.md §7
The KV-9 "Kestrel" MUST do 30 damage up to 25 m falling to 22 at 45 m, 750 RPM, mag 30, reload 2.2 s, ADS 250 ms. Four close body hits MUST kill (about 240 ms; 3 shot intervals of 5 ticks = 15 ticks = 250 ms, within ±1 tick).
Acceptance:
- `weapons.test.ts › Kestrel 4 body hits at 5 m kill in 15 ticks (±1)`
- `weapons.test.ts › Kestrel 3 body hits do not kill`
- `weapons.test.ts › Kestrel ADS time is 250 ms (15 ticks)`

### BL-18 P-10 pistol
P1 · Proposed · DESIGN.md §7
The P-10 MUST be semi-auto with a minimum interval of 150 ms (9 ticks) between shots (default; owner may change at PLAYTEST), 34 → 25 damage over 10 → 20 m, mag 12, reload 1.4 s, ADS 150 ms. Three close body hits MUST kill.
Acceptance:
- `weapons.test.ts › P-10 3 body hits at 5 m kill; 2 do not`
- `weapons.test.ts › P-10 holding the trigger fires one shot`
- `weapons.test.ts › P-10 shot presses 8 ticks apart fire once; 9 ticks apart fire twice`
- `weapons.test.ts › P-10 mag 12, reload 1.4 s, ADS 150 ms`

### BL-19 Damage falloff
P1 · Proposed · DESIGN.md §7
Damage MUST be the near value up to the first range and fall to the far value at the second range, and stay at the far value beyond it. The Longwatch has no falloff.
Acceptance:
- `weapons.test.ts › Kestrel damage is 30 at 25 m, 22 at 45 m, 22 at 80 m`
- `weapons.test.ts › falloff is monotonic between near and far`
- `weapons.test.ts › Longwatch damage is 100 at every range`
Falloff is linear between the two ranges, for every gun. (default; owner may change at PLAYTEST)

### BL-20 Hit zones
P1 · Proposed · DESIGN.md §7
Damage MUST be multiplied by head ×1.5 (×2 for the Longwatch), body ×1.0, limbs ×0.85. The zones are geometry on the actor's box: head = top 0.25 m, limbs = bottom 0.9 m (standing), body = between (C3). An actor dies when HP ≤ 0.
Acceptance:
- `damage.test.ts › Kestrel close: head 45, body 30, limb 25.5`
- `damage.test.ts › Longwatch head multiplier is 2`
- `damage.test.ts › zone boundaries: a ray at y 1.56 m is head, 1.0 m body, 0.8 m limb (standing)`
- `damage.test.ts › crouch hitbox changes zone heights`

### BL-21 Health and regeneration
P1 · Proposed · DESIGN.md §7
A player MUST have 100 HP; an actor dies when HP ≤ 0. Health MUST start to come back 4 s after the last hit and be full again within 2 s.
Acceptance:
- `damage.test.ts › no regen at 3.9 s after a hit`
- `damage.test.ts › regen starts at 4.0 s`
- `damage.test.ts › from 1 HP, health is 100 within 2.0 s of regen start`
- `damage.test.ts › a new hit during regen resets the 4 s timer`

### BL-22 Recoil
P1 · Proposed · DESIGN.md §7
Each gun MUST have a fixed recoil pattern (a list of up and sideways kicks) plus a small random wobble from the seeded RNG. Recoil is a sim aim offset added to the InputFrame yaw and pitch; it recovers toward 0 at a tuning rate when the player is not firing, and is exposed as `state().player.recoil {yaw, pitch}` (C4). The camera and the aim ray both use input yaw/pitch plus `player.recoil`: `state().player.yaw` and `pitch` are the input values, and `player.aimYaw` and `aimPitch` include recoil. Camera kick (BL-27) is render-only and is not part of recoil. (default; owner may change at PLAYTEST)
Acceptance:
- `weapons.test.ts › recoil offset recovers toward 0 at the tuning rate when not firing; player.recoil shows it`
- `weapons.test.ts › the same seed and inputs give the same recoil path`
- `weapons.test.ts › first 10 shots of the Kestrel follow the pattern within the wobble limit`
- `weapons.test.ts › Foregrip reduces recoil by 20%` (checked in BL-56)
- Learnability of the pattern: owner check at PLAYTEST.
Owner answer 17: the builder proposes the recoil and wobble numbers, the owner judges the feel at PLAYTEST. All numbers are defaults (default; owner may change at PLAYTEST). The numbers are tightened by BL-80 (Proposed 2026-12-03).

### BL-23 Spread
P1 · Proposed · DESIGN.md §6, §7
Hip fire MUST use a spread cone. ADS MUST shrink it to almost nothing. Shots fired in the air MUST spread 3× wider.
Acceptance:
- `weapons.test.ts › ADS spread < 10% of hip spread`
- `weapons.test.ts › airborne spread = 3.0 × grounded spread`
- Crosshair opens with spread: see BL-29.
Owner answer 17: the builder proposes the spread angles, the owner judges the feel at PLAYTEST. "Almost nothing" = under 10% of hip spread (default; owner may change at PLAYTEST). The hip angles and the ADS share are tightened by BL-80 (Proposed 2026-12-03).

### BL-24 Weapon switch
P2 · Proposed · DESIGN.md §5
Keys 1, 2 and 3 (`weapon1`, `weapon2`, `weapon3`) MUST switch to slot 1, slot 2 and slot 3 (BL-90: first main gun, second main gun, secondary).
Acceptance:
- `weapons.test.ts › keys 1, 2 and 3 select slot 1, slot 2 and slot 3; the key of the gun in hand does nothing`
- `weapons.test.ts › player.weapon changes at the key press and fire is locked for 24 ticks`
- `__game.state().player.weapon` changes after `act({buttons: {weapon3: true}})` and one `step(1)`.
Weapon switch time is 0.4 s: `player.weapon` changes at the key press and fire is locked for 24 ticks (C4). (default; owner may change at PLAYTEST)

### BL-25 Hitmarker and kill marker
P1 · Proposed · DESIGN.md §7
A hit MUST show a hitmarker. A kill MUST show a different X. Both MUST react to sim events (`hit`, `kill`, C6). The tick and kill sounds arrive with BL-69 in M5; in M1 the markers are visual only.
Acceptance:
- `events.test.ts › a hit emits a hit event, a kill emits a kill event`
- `hud.test.ts › hit event shows the hitmarker class; kill event shows the kill-X class`
- Feel and sound (M5): owner check at PLAYTEST.

### BL-26 Damage direction arcs
P2 · Proposed · DESIGN.md §7, §12
The HUD MUST show red arcs pointing toward the source of damage taken. The source is the `hit` event's `actorId` position (C6); a self-hit shows no arc. For an explosion or shell hit the arc points to the blast `pos`.
Acceptance:
- `hud.test.ts › a hit from behind shows the arc at 180° (±15°) relative to view`
- `hud.test.ts › arcs fade out`
Damage arcs last 1.0 s and fade out. (default; owner may change at PLAYTEST)

### BL-27 Muzzle flash and camera kick
P2 · Decided 2026-12-02 · DESIGN.md §7
Firing MUST show a muzzle flash and a short camera kick. The Suppressor MUST hide the flash (owner answer 11). The kick size and the flash look are defaults (default; owner may change at PLAYTEST). Camera kick is render-only: it never changes the sim aim (recoil, BL-22, does).
Decided part: the Suppressor hides the flash (owner answer 11).
Acceptance:
- `events.test.ts › a shot event is emitted once per shot`
- `hud.test.ts › a shot event with suppressed true shows no muzzle flash; with suppressed false it does` (the flash is shown from the `shot` event's `suppressed` field)
- Look and feel of flash and kick: owner check at PLAYTEST.

### BL-28 Bullet holes
P3 · Proposed · DESIGN.md §7
Bullet holes MUST be made from `hit` events on a box (`pos` and `normal`, C6) and MUST be capped at 64. When the cap is reached, the oldest MUST be removed first.
Acceptance:
- `decals.test.ts › the 65th hole removes the 1st`
- `decals.test.ts › never more than 64 holes`

### BL-29 Core HUD: crosshair and ammo
P1 · Decided 2026-12-02 · DESIGN.md §12
The HUD MUST show a crosshair that opens up with spread, and the ammo count.
Acceptance:
- `hud.test.ts › crosshair gap grows with the spread value`
- `hud.test.ts › ammo text equals state().player.mag and shows no reserve`
Reserve ammo is unlimited; only magazine reloads exist, so the HUD shows only the magazine count and state has no reserve field (owner answer 14).
Decided part: unlimited reserve, magazine count only (owner answer 14). The crosshair gap formula is a default, read from the selector `crosshairGap(state)` (C2) (default; owner may change at PLAYTEST).

### BL-30 Sim tests pass
P1 · Proposed · DESIGN.md §14, §15 (M1 done-when)
`sim/` MUST have Vitest tests for falloff curves, kills per gun, regen timing and slide decay, and `npm test` MUST pass.
Acceptance:
- `npm test` exits 0 and the test files named in BL-6, BL-17, BL-18, BL-19, BL-21 exist.

---

## M2 — Bots

### BL-31 Eleven bots, respawn
P1 · Proposed · DESIGN.md §4, §15 (M2)
A match MUST have teamSize(map) × 2 − 1 bots: 11 on Saltworks, 15 on Longshore. They roam, fight and respawn: team size − 1 on the player's team (5 on Saltworks, 7 on Longshore) and team size on the enemy team (6 and 8). Names, loadouts and abilities follow C9 (on Saltworks Meridian-2…6 and Ashfall-1…6, on Longshore Meridian-2…8 and Ashfall-1…8, a seeded random primary among the guns implemented so far, the P-10, no attachments, grenades or rewards, jump but no slide). In M2 a dead bot respawns after a temporary fixed 3 s at a random own-team spawn; BL-43 and BL-44 replace this in M3 (default; owner may change at PLAYTEST). The player also respawns in M2 with the same temporary 3 s rule. The bots are named as above; the player takes Meridian slot 1 (C9). Proposed 2026-12-05 (BL-91): in a match with a bodyguard the lowest-id team-A bot (actor 2) is the player's Bodyguard: named "Bodyguard", his guns picked by the player, state GUARD instead of ROAM; the rest of this requirement holds for every other bot. Proposed 2026-12-06 (BL-94, owner approved the draft, spec review): the team size follows the map, `teamSize(map)` = min(`MATCH.maxTeamSize` 8, spawns per team): on Saltworks (6 v 6: 11 bots, 12 actors) the 5 + 6 bots above hold; on Longshore 8 v 8 (15 bots, 16 actors) there are 7 + 8 bots (Meridian-2..8, Ashfall-1..8).
Acceptance:
- `__game.state().bots.length` is 15 on the default map (Longshore); 11 with `?map=saltworks` (after match start).
- `match.test.ts › a dead bot respawns after the respawn delay`
- `bots.test.ts › 11 bots run 60 s of sim steps with no exception`
- `bots.test.ts › bot names and loadouts follow C9`
- `bots.test.ts › each bot's primary is one of the implemented guns; from M4 the bots across seeds use all 4 primaries` (the "4 primaries" check applies from M4; with BL-81 (proposed 2026-12-03, now Building) the bot pool is every hitscan primary, 7 guns, never the Petrel launcher, BL-83, or the Hailstone, BL-89)

### BL-32 Bot state machine
P1 · Proposed · DESIGN.md §8
A bot MUST be in one of ROAM, ENGAGE, SEEK, RETREAT or (the bodyguard only, BL-91) GUARD. ROAM goes to ENGAGE when it sees an enemy. ENGAGE goes to SEEK when it has lost sight for 3 s (the grace rule below). SEEK goes to the last known spot for 5 s, then to ROAM. ENGAGE goes to RETREAT at HP < 35 (and so does a bot in ROAM or SEEK: HP < 35 in any state goes to RETREAT, C9).
Acceptance:
- `bots.test.ts › HP 34 in ROAM or SEEK also goes to RETREAT`
- `bots.test.ts › cover points and actors snap to the nearest waypoint with clear line of sight; "in cover" is within 1 m of a cover point`
- `bots.test.ts › BotBrains survives a JSON round trip and is not part of the sim world state` (C9)
- `bots.test.ts › ROAM → ENGAGE on sight`
- `bots.test.ts › ENGAGE → SEEK after the lose-sight grace; SEEK → ROAM after 5.0 s`
- `bots.test.ts › HP 34 → RETREAT, HP 35 does not`
SEEK → ENGAGE when the enemy is seen again. ENGAGE targets the nearest visible enemy, strafes left or right every 1–2 s and moves to a cover point within 8 m if one exists (C9). ROAM goes to a seeded random waypoint in TDM and to the nearest point not owned by the bot's team in Control (C9). (default; owner may change at PLAYTEST)
Also: `bots.test.ts › ROAM in Control targets the nearest point the team does not own` and `› ENGAGE picks the nearest visible enemy`.
When the bot's team owns all three points, ROAM goes to the nearest owned point and holds within its radius. A bot capturing a point stays inside the radius until the point is captured or it engages (C9). (default; owner may change at PLAYTEST)
- `bots.test.ts › with all three points owned, ROAM goes to the nearest owned point and holds within its radius`
- `bots.test.ts › a capturing bot stays inside the radius until captured or until it engages`

3 s grace before searching (Proposed by the owner 2026-12-07, "3 s grace before searching"; reason: the robot's Longshore face-off freeze: two bots 64 m apart held each other on a sight line that grazes a wall corner by 1.7 cm, visible only in a sliver of position 4 cm wide; ENGAGE stepped toward cover, lost sight, flipped to SEEK at once, SEEK stepped back into the sliver, sight returned and it flipped to ENGAGE at once, a 12-tick cycle that moved the bot 0.05 m per cycle, for 131 s; every flip re-plans (`setState` clears the goal), so neither state ever got anywhere; finding in `<scratch>/engage-stall/finding.md`). Rule, for every bot on both maps: a bot in ENGAGE with no visible enemy stays in ENGAGE for `BOT.loseSightTicks` = 180 ticks (3 s) before it goes to SEEK (to GUARD for the bodyguard, BL-91); it goes at once if its target is dead (or it has none). The count starts at the first tick with no visible enemy (tick L): the state is still ENGAGE after the brain step of tick L + 179 and is SEEK after the step of tick L + 180 (`t - lostAt >= BOT.loseSightTicks`). During the grace the bot keeps its ENGAGE movement (it walks on to its chosen cover point, or strafes where ENGAGE strafes), keeps its target, aims at `lastKnown` (the target's last seen position, body centre), picks no new target (the visible list is empty), does not fire (a burst under way stops) and does not re-plan; reload and ADS rules are unchanged. If an enemy is visible again during the grace the bot continues ENGAGE as before: the timer is cleared, the target and `engageStart` are kept (the 30-tick re-pick of ENGAGE applies as always). Any state change (setState) also clears the timer. New brain field `lostAt: number` (the tick of the first sightless ENGAGE tick, -1 none; plain data, JSON round trip). The rule draws no random number. `BOT.seekTime` (5 s of SEEK) starts when the bot leaves ENGAGE, as before. Cost the owner accepted: a bot that has lost its enemy keeps standing or walking in its ENGAGE position for 3 s instead of searching at once. Bodyguard exception (corrected 2026-12-07; the owner approved a grace for LOST SIGHT, not a change of the leash rule of BL-91/BL-101, which wins): when the bodyguard is beyond `BOT.guardLeash` (12 m, 3D) from the living player he leaves ENGAGE for GUARD at once, with no grace; the grace applies to him only when he is within the leash and loses sight of (or reach to) his target. Other bots are unchanged.
- `bots.test.ts › two enemy bots on a grazing sight line each reach their cover point instead of cycling ENGAGE and SEEK (BL-32)` (Longshore, no other bots, the player buried: a bot at (9.82, 0, 17.41) and one at (72.24, 0, 3.00), each facing the other, the positions logged in the robot's s22 run; within 300 ticks each comes within 1 m (flat) of its cover point (10.6, 0, 21) and (76.6, 0, 7) (it holds there for the grace, then goes on to SEEK, so the closest approach counts); at the tip before this rule both end within 0.1 m of where they started)
- `bots.test.ts › ENGAGE holds at tick 179 after sight is lost and goes to SEEK at tick 180; during the grace it keeps its target, aims at lastKnown, does not fire and draws no random number (BL-32)`
- `bots.test.ts › sight regained during the grace continues ENGAGE with the same target and engageStart (BL-32)`
- `bots.test.ts › the target's death ends the grace at once (BL-32)`
- `bots.test.ts › a bodyguard goes to GUARD after the grace, not before (BL-32, BL-91)`
- `bots.test.ts › BotBrains survives a JSON round trip and is not part of the sim world state` (extended: `lostAt` is in the round trip)
- `bots.test.ts › a bodyguard beyond the leash goes to GUARD at once, without the lose-sight grace; within the leash the grace applies` (to be written in this task)
- `tuning.test.ts › section 8: bots` (pins `BOT.loseSightTicks` = 180)
- Measure (task report, not a test): the finding's random-pair measure (150 ground-floor enemy pairs on Longshore in mutual sight 25 to 90 m apart, seed 7, stalled = extent under 0.5 m over ticks 300 to 600 and more than 1.25 m from cover) gave 23 stalled at the tip and 1 with the 180-tick grace (a SEEK bot, not ENGAGE).

### BL-33 Navigation: waypoints and A*
P1 · Building (sidestep, commits a949b93, f27d1bf) · DESIGN.md §8, §9
Bots MUST move along the hand-placed waypoint graph from the map file, with A* path search. A map MUST have fewer than 200 waypoints on Saltworks and fewer than 600 on Longshore (C8). A* gets a binary heap if the BL-92 perf measure needs it; the ceiling note stays. The distance rules of BL-33 to BL-39 are 3D on floors (BL-94). Re-plan rule (owner decision 2026-12-07, "Fix both", guard-stall investigation; applies to every bot, in every state that uses `steer`): `snap` returns the waypoint nearest the bot with no regard to his heading, so after a re-plan the first path node may lie behind him on the leg he is walking, and he walked back to it (on Longshore the bodyguard shuffled round one waypoint 14 to 16 m behind a walking player). After a re-plan, when the path has two or more nodes and the first node lies behind the bot along the path, that is the flat dot product of (path[0] - bot) and (path[1] - path[0]) is negative, and the straight line from the bot to path[1] is clear (the solid `segmentClear` test of the snap rule, both ends lifted by `BOT.snapHeight`), `steer` drops the first node; when a wall stands in that line (a hairpin round the end of a wall) the node is kept, so the shortcut never leads through the wall. Nothing else in the path or the arrival rule changes; no random draw, no new brain field.
Remark (2026-12-06, no number changes): `nearestCover` (BL-39) cost about 64 ms per call on Longshore, a frame hitch when a bot drops to RETREAT; it now runs one Dijkstra from the bot's waypoint over the graph, with the cover-point snaps cached per map, and returns the same cover as before.
Acceptance:
- `bots.test.ts › nearestCover returns the same cover as the per-point A* search on both maps`
- `bots.test.ts › one nearestCover call on Longshore takes under 5 ms`
- `bots.test.ts › A* returns the shortest path on a known graph`
- `bots.test.ts › A* returns no path when the goal is unreachable, and the bot stays put`
- `bots.test.ts › after a re-plan a bot does not walk back to a waypoint behind it` (Longshore, the bodyguard at (13.86, 0, 63.3) on the lane, his goal changes so that `steer` re-plans: the new path must not start at the waypoint near z 60.75, which lies behind him)
- `bots.test.ts › a re-plan keeps a first node that lies behind the bot when a wall blocks the straight line to the second node` (a hairpin: the second node is only reachable round the wall)
- `map.test.ts › every team has 6 or more spawn points; there are 3 capture points A, B, C; fewer than 200 waypoints`

Unstick (proposed 2026-12-05, gameplay pass; the robot test found 6 to 12 of 12 actors "stuck" per run, and the real jams among them are bots that meet head on or queue on the same waypoint line, `steer` walks the straight line to the next waypoint and the unstick code never moves sideways). Before this task (c6ecd01): a bot that asked to move and did not move for more than `BOT.stuckTicks` (20) ticks, in that one tick (`brain()` in `src/sim/bots.ts`, the `b.still > BOT.stuckTicks` branch), sets `jump = t % 2 === 0` (so it jumps only when that tick number is even, once, not every second tick), drops its goal (`dest = null`) so the path is planned again, flips `strafe` and resets its still counter; none of that moves it sideways (the flipped `strafe` only matters in the ENGAGE strafe branch), so a head-on pair or a queue walking along `steer` stays blocked. Proposed: in the same tick that unstick code runs, the bot also sets `sidestepUntil` to the current tick + `BOT.sidestepTicks` (30). While `state.tick < sidestepUntil` (that is the unstick tick itself and the 29 ticks after it, 30 ticks in all), `brain()` rotates the walk direction `dir` (the world x, z vector that the state's own logic has just chosen: `steer` in ROAM, SEEK and RETREAT, `steer` to a cover point or the strafe vector in ENGAGE; `src/sim/bots.ts` ends the `switch`) by a right turn of 90 degrees, in a new line placed before the "look" comment, so that the look target sees the rotated `dir`: `(dx, dz)` becomes `(-dz, dx)`. In this sim yaw 0 faces -z and `yawVectors(yaw).right` is `(cos yaw, -sin yaw)` (C3, `yawVectors` in `src/sim/movement.ts`), so the rule turns `dir` a quarter turn to the right of `dir` itself; that is the bot's own right only when `dir` is the direction the bot faces (in ENGAGE strafe `dir` is already `right * strafe`, so the rule turns it toward or away from the target, see below). Worked example, a bot facing -z that walks forward has `dir` `(0, -1)` (its right is `(1, 0)`), and the rule maps `(0, -1)` to `(1, 0)`; at yaw 90 degrees forward is `(-1, 0)`, right is `(0, -1)`, and the rule maps `(-1, 0)` to `(0, -1)`. (The opposite formula `(dz, -dx)` is a left turn here and must not be used.) A `dir` that is `null` (arrived, in cover, no goal) is left alone, so the sidestep applies only when the bot is walking and, in ENGAGE, only when it is not in cover (in cover `dir` is `null`). In ENGAGE with strafe (no cover point within 8 m) the strafe vector is the `dir` that is rotated, so for those 30 ticks the bot steps toward or away from its target instead of along the blocked strafe line (the rotated vector is `right * strafe` with the `strafe` that ENGAGE holds when it builds `dir`: the unstick flip, unless `strafeUntil` has elapsed in that same tick, because ENGAGE then re-rolls `strafe` with the bot RNG after the flip and the flip is lost; with `strafe` +1 the rotated vector points away from the target, with -1 toward it). The bot turns to look sideways only where `want` is `null`: in ROAM, RETREAT and a walking SEEK the look target is derived from the rotated `dir` (`want = atan2(-dir[0], -dir[1])`), so the bot turns at its turn rate toward the side step and walks on; in ENGAGE `want` is the aim at the target, so the bot keeps looking at it. Two bots that meet head on both go right, which are opposite sides of the line, so they pass; a bot behind a standing bot walks round it. The sidestep draws nothing from the bot RNG (BL-R2, C9) and adds exactly one `BotBrain` field, `sidestepUntil: number` (tick, default 0; plain data, so the JSON round trip of BL-R7 still holds) and one constant, `BOT.sidestepTicks: 30` in `tuning.ts`, pinned in `tuning.test.ts` (the existing pin test `tuning.test.ts › M2 builder defaults: bot numbers, death presentation (BL-31 to BL-40, C9)`, whose list holds `BOT.stuckTicks`, is edited to include `BOT.sidestepTicks`). The 20 is the existing constant (c6ecd01) `BOT.stuckTicks` and does not change; the 30 ticks (`BOT.sidestepTicks`) is the Proposed number (a prototype that did exactly this took the jam-stuck bots per six seeded runs from 7, 4, 4, 10, 9, 3 to 0, 0, 1, 0, 0, 1; it was not run in a browser; these counts are estimates from an in-memory simulation of 2026-12-04, not reproducible from a file, and the robot matrix of this task measures them again; the stuck count of the windows at c6ecd01 is reproducible with `<scratch>/gameplay-pass/stuck.mjs <log>`). BL-33's graph and A* rules do not change.
Test setup for the first two lines (sim only, no browser): a synthetic map like the one BL-83 uses, bounds 40 x 12 x 40 m (x and z from -20 to 20), flat ground, two side walls that make a straight corridor 6 m wide (x from -3 to 3), and a waypoint line along x = 0 with a waypoint every 5 m from z = -15 to z = +15 (seven waypoints), each joined to the next by an edge. The edges are needed: with no edge `astar` returns `null` and the bot stays put (`blocked`, BL-33). The waypoints every 5 m and the start positions ON waypoints are needed too: `snap` puts a bot at the nearest waypoint (in line of sight), so a bot that starts 10 m from the nearest waypoint first walks away from the other bot. Both bots are on ONE team and the test sets `b.roam` (the brain's ROAM goal) to the goal it wants before the first tick (ROAM clears it only on arrival): on opposite teams a bot that sees the other turns ROAM into ENGAGE (strafe, aim, fire) and no head-on walk happens, and without `b.roam` ROAM picks a random waypoint with the bot RNG. Both start at yaw facing their goal (yaw 0 faces -z, yaw pi faces +z). The test helper is `addBot(world, 'A', pos, yaw, id)` of `src/testing/helpers.ts` twice (the player, team A, is buried with `bury` so that it takes no part). Walking speed is the sim's own (`MOVE.walk`, 4.5 m/s, 0.075 m per tick); a bot is 0.6 m wide (`BODY.width`). Measured 2026-12-05 on exactly this setup with the sidestep of this paragraph put into a scratch copy of the sim: without the sidestep the two bots touch at about tick 65 (z -0.27 and +0.33) and stay there for at least 600 ticks; with it each bot's unstick fires at tick 86 and 87, and the pass (below) is at tick 201.
- `bots.test.ts › two bots walking head on along one waypoint line pass each other within 5 s` (one bot starts at (0, 0, -5), a waypoint, facing +z, with `b.roam` = (0, 0, +15) as its goal, the other at (0, 0, +5), a waypoint, facing -z, with `b.roam` = (0, 0, -15); the setup above; they are 10 m apart and close at about 9 m/s; both are ROAM bots stepped by `brain()` every tick; "pass" means that the first bot's z is above +5 and the second bot's z is below -5 (each has gone beyond the other's start z) within 300 ticks. Measured pass tick: 201, so 300 leaves 50 percent margin (the bots touch at about tick 65, the unstick fires at ticks 86 and 87, the 30 sidestep ticks make little progress along z, and after them the rest of the 5 m takes about 70 ticks). After the 30 ticks of a sidestep `steer` pulls a bot back toward the blocked line, so a second collision and a second sidestep are possible; the test checks the pass within the 5 s, not at the first sidestep)
- `bots.test.ts › a bot behind a standing bot reaches its waypoint` (the standing bot is at (0, 0, 0) and is held still by the test: its `InputFrame` is the empty frame every tick and its brain is not stepped, so its `dir` is `null` for the whole test (the same holds for a bot in cover); the standing bot's position (0, 0, 0) is a waypoint; the walking bot, on the same team, starts at (0, 0, -5), a waypoint (not at -8: `snap` would send it back to z = -10 first), facing +z, with `b.roam` = (0, 0, +15) as its goal, and is stepped by `brain()` every tick; it reaches the waypoint (within `BOT.arriveDist`, 0.7 m) within 600 ticks. Measured arrival tick: 316 (the bot touches the standing bot at tick 61, unsticks at tick 83, walks round it at about x = -2.2); without the sidestep it stays at z = -0.6 for the whole 700 ticks measured. The same re-collision note as above applies)
- `bots.test.ts › a bot that cannot move for 21 ticks turns its walk direction a quarter turn to the right for 30 ticks (a walk direction equal to the forward direction (0, -1) becomes (1, 0)) and draws nothing from the bot RNG` ("cannot move for 21 ticks" is the 22nd `brain()` call of a bot that is blocked from its first call: `b.moving` starts false, so `still` is 0 in the first call, reaches 21 in the 22nd call, and `still > BOT.stuckTicks` fires there; the sidestep then holds for that call and the 29 after it; the test sets the walk direction `dir` equal to the forward direction and says so, because the rule turns `dir`, which is the bot's right only then)
- `bots.test.ts › the sidestep leaves a null walk direction alone and rotates the ENGAGE strafe vector`
- `tuning.test.ts › M2 builder defaults: bot numbers, death presentation (BL-31 to BL-40, C9)` (existing test, edited in this task: its `BOT.stuckTicks` list also holds `BOT.sidestepTicks`, 30)
- `bots.test.ts › BotBrains with sidestepUntil survives a JSON round trip`

### BL-34 Sight
P1 · Proposed · DESIGN.md §8
A bot MUST see an enemy only inside a 110° view cone (yaw only; pitch is ignored, C9) and when a ray to the enemy hits no opaque map box first (the ray goes from the bot's eye to the enemy's box centre; a glass box is not opaque, so a bot sees through a window, BL-86).
Acceptance:
- `bots.test.ts › enemy at 54° from the facing direction is seen; at 56° is not`
- `bots.test.ts › enemy behind a wall is not seen`

### BL-35 Hearing
P1 · Proposed · DESIGN.md §8
A bot MUST hear unsuppressed enemy shots within 40 m, read from the `shot` event (`pos`, `suppressed`). Hearing is 3D (BL-94; flat before this task). Suppressed shots and teammates' shots MUST NOT be heard. Drone shots are heard like any unsuppressed shot.
Acceptance:
- `bots.test.ts › shot at 39 m is heard; at 41 m is not`
- `bots.test.ts › suppressed shot at 5 m is not heard; a teammate's shot at 5 m is not heard`
On hearing a shot, a bot in ROAM goes to SEEK at the shot position. (default; owner may change at PLAYTEST)

### BL-36 Aim model
P1 · Proposed · DESIGN.md §8
A bot's reaction is the delay from the first tick the enemy is seen to its first shot. A bot's aim error MUST be added as an angle and MUST shrink the longer the bot tracks a target. Bots MUST NOT snap onto a target.
Acceptance:
- `bots.test.ts › aim error at 3 s of tracking < aim error at 0 s`
- `bots.test.ts › the first shot after sighting is never at 0° error`
- `bots.test.ts › bot yaw change per tick is below a turn-rate limit`
The starting aim error has a fixed magnitude (BL-37) in a seeded random direction (bot RNG). Aim error shrinks linearly to 30% of its start value over 1.5 s of continuous tracking. The turn-rate limit is per BL-37. (default; owner may change at PLAYTEST)

### BL-37 Difficulty table
P1 · Proposed · DESIGN.md §8
Bots MUST use: Recruit 600 ms reaction, 6° aim error, slow tracking. Regular 350 ms, 3.5°, medium. Veteran 200 ms, 1.5°, fast.
Acceptance:
- `bots.test.ts › Recruit/Regular/Veteran reaction times are 600/350/200 ms`
- `bots.test.ts › starting aim errors are 6/3.5/1.5°`
- `bots.test.ts › tracking speed Recruit < Regular < Veteran`
Tracking turn rate is Recruit 90°/s, Regular 180°/s, Veteran 300°/s. (default; owner may change at PLAYTEST)

### BL-38 Retreat to cover
P1 · Building (held-cover skip, commit 3f4baf1) · DESIGN.md §8
A bot in RETREAT MUST go to the nearest cover point of the map and return to ROAM when "healed" (the bodyguard returns to GUARD, BL-91).
Acceptance:
- `bots.test.ts › RETREAT targets the nearest cover point by path length`
- `bots.test.ts › RETREAT → ROAM when HP is full`
- `bots.test.ts › a second bot picks the next nearest cover point when a teammate holds the nearest`
- `bots.test.ts › with every cover point held, a bot has no cover and behaves as with no cover`
- `bots.test.ts › the cover skip rule ignores enemies and dead teammates`
- `bots.test.ts › the cover skip rule draws no random number`
"Healed" means back to full HP using the player's regen rule (BL-21). (default; owner may change at PLAYTEST)
Held cover (proposed 2026-12-05, gameplay pass; owner choice 2026-12-05, "Add the skip rule (Recommended)"): a bot choosing a cover point, in ENGAGE (C9, within 8 m) or in RETREAT (the nearest of the map, as above), MUST skip a cover point that is held by a living teammate and take the next nearest eligible cover point. A point is "held" when a living teammate, not the bot itself, is within 1 m (3D, BL-94, C9; it was flat x, z) of it; enemies and dead actors never hold a point. When every eligible cover point is held, the bot has no cover and behaves as it does today with no cover (ENGAGE strafes, RETREAT stands still and crouches). The rule draws no random number: the number of draws from the bot RNG is unchanged. BL-49's limit of at most 1 stuck bot per run relies on this rule.

### BL-39 Bots act like people
P2 · Decided 2026-12-02 · DESIGN.md §1 (pillar 4)
Bots MUST take cover and miss sometimes. They MUST NOT be aimbots. Flanking is dropped for v1 and is a later idea.
Decided part: bots take cover, miss sometimes, are not aimbots, and flanking is dropped. The 5%–95% band and the test setup are defaults (default; owner may change at PLAYTEST).
Bots fire with the same gun model as players (spread, recoil, falloff). A bot aims down sights when its target is more than 10 m away, else it fires from the hip (C9).
Acceptance:
- `bots.test.ts › over 200 seeded shots at a standing target at 20 m, aimed at its body centre, Regular hit rate is between 5% and 95%` (never 100%). Setup: a bot in ENGAGE against a standing target at 20 m, aim model active, bot ADS, recoil on, the 200 shots counted from the first shot.
- Cover behaviour: owner check at PLAYTEST.

### BL-40 Death presentation, no gore
P1 · Proposed · DESIGN.md §2
A dead soldier MUST fall and fade out after 2 s. There MUST be no gore.
Acceptance:
- `match.test.ts › a dead body is removed 2.0 s after death`
- Visual check that no blood, no dismemberment: owner check at PLAYTEST.

### BL-41 Performance target
P1 · Proposed · DESIGN.md §13, §15 (M2)
The game MUST run at 60 fps on a 2020 MacBook Air with 11 bots plus the player (12 actors) on Saltworks (6 v 6; on Longshore 8 v 8: 15 bots, 16 actors, BL-94), with fewer than 300 draw calls per frame, counting every pass (the main pass and the shadow pass, BL-102). Repeated props MUST use InstancedMesh.
Acceptance:
- Frame rate on real hardware: owner check at PLAYTEST.
Only the change of "12 bots" to "11 bots plus the player" was decided by the owner; the 60 fps and 300 draw-call targets are DESIGN.md defaults (default; owner may change at PLAYTEST).
- Draw calls and InstancedMesh use: owner check at PLAYTEST, read from the Three.js renderer info after the frame's one `renderer.render` call (the count then includes the shadow pass; if a later task adds a post-processing composer, `renderer.info.autoReset` is set to false and reset once per frame). The Vitest tally of BL-102 and BL-88 checks the same number without a browser, one lower: three.js draws the glass mesh (transparent, double-sided) twice, so `renderer.info` counts 201 on Saltworks and 233 on Longshore while the object tally is 200 and 232 (BL-102); both are under 300.
"12 bots" in §13 now reads "11 bots plus the player" (12 actors).

---

## M3 — Match

### BL-42 Team Deathmatch
P1 · Decided 2026-12-02 · DESIGN.md §4, §15 (M3)
Team Deathmatch MUST be the player plus 5 bots against 6 bots on Saltworks (6 v 6: 11 bots, 12 actors); on Longshore it is 8 v 8 (the player plus 7 bots against 8: 15 bots, 16 actors; BL-94, Proposed 2026-12-06). The first team to 50 kills wins, or the team ahead when 10:00 runs out.
Acceptance:
- `match.test.ts › 50th kill ends the match with that team winning`
- `match.test.ts › at tick 36000 (10:00) the team with more kills wins`
- `match.test.ts › 6 players per team at start`
A tie when 10:00 runs out is a draw.

### BL-43 Respawn delay
P1 · Decided 2026-12-02; the shield rule Decided 2026-12-04 (numbers Building, commit ecd4776; bodyguard link death Building, commit 367b362; bodyguard respawn Building, commits daf2ff7, 051a045) · DESIGN.md §1, §4
A dead player or bot MUST respawn after 3 s, until 50 kills or 10:00. Proposed 2026-12-05 (BL-91): a bodyguard's link death (he dies in the tick the player dies, `weapon: 'link'`) is not a respawn trigger of its own: it sets his `deathTick` like any death and this same 3 s timer applies; the shield below does not stop a link death. Proposed 2026-12-05 (BL-91, owner choice "Respawn near me (Recommended)"): the 3 s timer is unchanged, only the place changes (BL-44).
Acceptance:
- `match.test.ts › respawn at tick +180, not before`
- `match.test.ts › no respawn after the match ended`
The respawn delay is 3 s; the pillar "back in the fight within 5 s" means delay plus travel back.
Spawn shield (owner decision 2026-12-04, "3 s shield, all damage (Recommended)"; the rule is Decided 2026-12-04, the numbers below are Proposed): an actor that respawns MUST take no damage from bullets or blasts from the tick R at which `respawn` runs through tick R + 180, both inclusive (181 ticks: the 180 ticks of 3 s after the respawn plus the respawn tick itself, which is protected because `respawnAll` runs before any actor acts, `respawnAll` in `src/sim/match.ts`, called from `step` in `src/sim/step.ts`), so a respawned actor is protected for the respawn delay and the metric of C12 (a death at most 180 ticks after the `spawn` event counts) can never see a shielded death. The robot test (run r6) found 8 of 136 deaths within 180 ticks of a spawn (limit 2%, BL-50); replaying the same logs with a shield of 3 s for all damage takes the r6 respawn deaths to 0, and a 2 s shield still failed by one death. The two deaths of the match-start spawns that the metric also counts (r7 at tick 169, after-wren at tick 123; the metric reads a missing `spawn` event as tick 0, `spawnedAt ?? 0` in `spawnDeaths`, `ai-agent/lib/metrics.js`) are not touched by the shield (BL-44 open question). The r6 figures are in `<scratch>/gameplay-pass/robot-test.md`; the run logs themselves are in `ai-agent/logs/` of the worktree, which is git-ignored (also named there). Details are in BL-44 (rule), BL-45 (damage log) and BL-84 (blast). Numbers (Proposed): `MATCH.spawnProtect: 3` in `tuning.ts` (seconds; 180 ticks), pinned in `tuning.test.ts`. Before this task (c6ecd01) there was no shield: `respawn` in `src/sim/match.ts` set no protection and `dealDamage` and `blast` hit any actor that was alive.
- `match.test.ts › an actor respawned at tick R is unharmed by a bullet and by a Petrel blast at R and at R + 180 and takes damage at R + 181`
- `tuning.test.ts › MATCH.spawnProtect is 3`
- `tuning.test.ts › section 4: match` (existing test, edited in this task: it pins `MATCH` with `toEqual`, so the new key `spawnProtect: 3` must be added there or it fails)

### BL-44 Spawn rule
P1 · Decided 2026-12-02; the shield rule Decided 2026-12-04 (numbers Building, commits ecd4776, f157e30, f2bf33f) · DESIGN.md §9
A spawn MUST be chosen in this order (default order; owner may change at PLAYTEST): first drop the team spawns that have a visible enemy within 15 m; then take the spawn that the fewest enemies can see (C8 "can see"); then take the spawn whose nearest enemy is farthest. A player MUST NOT spawn within 15 m of a visible enemy. Proposed 2026-12-05 (BL-91): a bodyguard (any death, link or not) who respawns while the player is alive does NOT use this rule first: owner choice "Respawn near me (Recommended)" (2026-12-05) puts him at the player's guard spot (BL-91 Respawn); this rule is his fallback.
Decided part: the DESIGN.md §9 rule and owner answer 7 (fewest enemies seeing it, tie by distance, never within 15 m of a visible enemy, the all-spawns-seen fallback). Defaults (default; owner may change at PLAYTEST): the order of the three steps, the C8 "can see" definition, the occupied-spawn rule and the final tie-break below.
Acceptance:
- `match.test.ts › the bodyguard respawns 3 to 5 m from the living player`
- `match.test.ts › a spawn whose spawn box overlaps a living actor is excluded`
- `match.test.ts › a full tie is broken by the lowest spawn index`
- `match.test.ts › picks the spawn seen by fewest enemies`
- `match.test.ts › tie: picks the spawn farther from the nearest enemy`
- `match.test.ts › never spawns within 15 m of a visible enemy when a legal spawn exists`
- `match.test.ts › the 15 m filter is applied before the fewest-seen rule`
If every spawn has a visible enemy within 15 m, pick the spawn whose nearest visible enemy is farthest away.
A spawn whose spawn box (the standing box at the spawn pos) overlaps a living actor is excluded. If still tied after the three steps, the lowest spawn index wins. (default; owner may change at PLAYTEST)
Spawn shield (owner decision 2026-12-04, rule Decided; numbers Proposed; see BL-43): `respawn` MUST set the actor field `protectedUntil` to `state.tick + ticks(MATCH.spawnProtect) + 1` (R + 181, where R is the tick of the `spawn` event), and an actor is protected while `state.tick < protectedUntil`, so it is protected at R through R + 180 inclusive and hit-able from R + 181. The "+ 1" makes the shield cover the whole window that the spawn-death metric counts (C12: a death at most 180 ticks after the `spawn` event), so BL-50's claim holds with that metric unchanged. Where the shield is checked: `traceShot` (`src/sim/damage.ts`) has no `state` parameter, so `shoot()` in `src/sim/weapons.ts` passes it `actors.filter((x) => state.tick >= x.protectedUntil)` (the smaller change; `traceShot`'s signature and its other callers stay as they are, and a filtered-out actor does not stop the ray, which is the pass-through below); `blast()` already has `state` and skips a protected actor itself (BL-84). `protectedUntil` is a plain number in the actor (default 0 in `createActor`, so every actor made by a test or at match start is unprotected unless set; JSON-safe, in the replay-compared world state). While protected: a bullet does no damage and makes no `hit` or `kill` event and no damage-log entry (BL-45) for that actor; a blast skips it (BL-84); a bullet does not stop at it but passes through to the next target, as it does through a teammate (BL-45); the protection does NOT end early when the protected actor fires, throws or moves. It protects against damage only: the spawn choice above is unchanged and a protected actor still counts as an enemy for sight and for "within 15 m of a visible enemy". Open question for the owner: the two match-start spawns (every actor at tick 0 is placed by `createState`/`spawnBots`, not by `respawn`) are NOT protected by default; proposed default: not protected (the robot found 2 match-start deaths in 9 logs, after-wren tick 123 and r7 tick 169); say "protect them too" to set the field at match start as well.
Who chose what: the OWNER chose (2026-12-04) a shield of 3 s that blocks all damage. The owner then approved the specs as a whole, with these defaults, on 2026-12-05 (Owner Gate: specs). Everything else in this shield paragraph is a builder choice, Proposed: bullets pass through a protected actor, no `hit` or `kill` event for it, match-start spawns unprotected, and the shield does not end when the protected actor fires. Frag, shell and drone damage (BL-55, BL-60, BL-61), not built in this branch, MUST honour `protectedUntil` when they are built (a protected actor takes no damage from them, as from a bullet or a Petrel blast).
- `match.test.ts › a bullet passes through a protected actor and damages the enemy behind it`
- `match.test.ts › protection does not end when the protected actor fires`
- `match.test.ts › an actor created at match start has protectedUntil 0 and takes damage`

### BL-45 Kill credit and assists
P1 · Decided 2026-12-02 (the missile parts Building, commits 721fd9a, d6d20c3, f63e09d; the spawn shield paragraph Building, commit f157e30) · DESIGN.md §11, §13 (damage.ts)
The sim MUST credit a kill to the last shooter, and an assist to others who damaged the victim. There is no friendly fire (shots, grenades, shells and Petrel missiles do not hurt the shooter's team). The player's own grenade, Saltline Barrage and Petrel missile (50% of the damage, BL-84) do hurt the player. A self-kill counts as a death, gives no kill to anyone and changes no score (default; owner may change at PLAYTEST). Bullets pass through teammates (they do not stop at a teammate's box); a grenade, shell or missile blast checks line of sight to the target's box centre (`sight` mode, BL-86). The missile parts of this paragraph were proposed 2026-12-03 (BL-83, BL-84) and are Building, as the header says; the rest keeps its status. A kill, assist, XP, streak count and kill-feed name by a drone or shell are credited to its owner (C6).
Decided part: kill credit to the last shooter, assists as 20 or more damage in 5 s (owner answer 13). Defaults (default; owner may change at PLAYTEST): no friendly fire, self-damage, the self-kill rule, pass-through and the line-of-sight point.
Acceptance:
- `damage.test.ts › a bullet passes through a teammate's box and hits the enemy behind`
- (M4) `damage.test.ts › grenade and shell line of sight is tested to the target box centre`
- (M4) `damage.test.ts › a drone or shell kill credits the owner (kill, assist, XP, streak)`
- `damage.test.ts › kill credit goes to the shooter of the killing hit`
- `damage.test.ts › a player who dealt damage and did not kill gets one assist`
- `damage.test.ts › 19 damage gives no assist; 20 gives one`
- `damage.test.ts › damage 300 ticks (5.0 s) before the kill counts; 301 ticks does not`
- `damage.test.ts › a teammate's shot does no damage`
- (M4) `damage.test.ts › a self-kill by grenade adds a death, no kill and no score`
The tests marked (M4) need the grenade, shell or drone, which arrive in M4; the rest run from M3.
An assist is 20 or more damage to the victim in the 5 s before another player's kill.
Spawn shield (proposed 2026-12-05, BL-43, BL-44): damage that a protected target does not take (bullet or blast, from the respawn tick R through R + 180, BL-44) is not damage: it adds no entry to the damage log, so it counts toward no assist, and it makes no `hit` and no `kill` event. A bullet that passes through a protected actor continues to the next target in line, as it does for a teammate.
- `damage.test.ts › a protected actor gets no hit event, no kill event and no damage-log entry`

### BL-46 Match HUD
P1 · Building (commits 6a97da0) · DESIGN.md §12
The HUD MUST show score and timer (top-centre) and a kill feed (top-right).
Acceptance:
- `hud.test.ts › timer shows 10:00 at tick 0 and 9:59 at tick 60`
- `hud.test.ts › a kill event adds a kill-feed line naming killer and victim (the player is "You")`
- `hud.test.ts › a kill-feed line reads "killer ▸ victim [Gun name]" with the gun's display name from GUN_NAMES (BL-81) for the kill event's weapon, e.g. "You ▸ Bot 3 [Kestrel]"; a kill by frag, barrage or wasp (C6, not in GUN_NAMES) shows the id with a capital first letter ("[Frag]", "[Barrage]", "[Wasp]"); a self-kill reads "victim died" with no gun name` (proposed 2026-12-03, gameplay pass, Building; before this branch the line was `killer ▸ victim` only)
- Layout: owner check at PLAYTEST.
The kill feed shows the last 5 kills, and each fades after 5 s. (default; owner may change at PLAYTEST)

### BL-47 Scoreboard
P2 · Proposed · DESIGN.md §5, §12
Holding Tab MUST show a scoreboard with each player's kills, deaths and assists. Tab is UI-only (C5); the robot opens it with a `Tab` keydown and keyup on `window`.
Acceptance:
- `hud.test.ts › the scoreboard has 12 rows; the player row is marked` (on Saltworks, 6 v 6; on Longshore, 8 v 8, it has 16 rows, BL-94)
- `hud.test.ts › values equal match state`

### BL-48 End-of-match screen
P1 · Proposed · DESIGN.md §4, §12
At match end the game MUST show the result, an XP bar and any unlocks. In M3 the end screen (`screen-end`, `end-continue`, C14) shows the result and the final score; the XP bar and the unlocks need BL-64 and BL-65 and arrive in M4.
Acceptance:
- `__game.state().phase` is `ended` after the match ends.
- `hud.test.ts › the end screen shows the result and the final score` (M3)
- M4: `hud.test.ts › the end screen shows XP earned equal to the BL-64 sum, and any unlock from BL-65` (checked with BL-64)

### BL-49 AI playtest agent
P1 · Building (stuck metric, commits f1dbdc9, ec1c17d, a825704; GUARD hold and link death exclusions, commits 9b499c9, 218b687, e682410; 3D stuck rules and upperFloorShare, commit c6421aa) · DESIGN.md §14, §15 (M3)
`ai-agent/agent.js` MUST play a full match headless in heuristic mode through `__game.state()` and `act()`, and MUST write a JSONL log. Decided by the owner (answer 16): heuristic mode, no paid calls. Everything else here (schema, dev server, selectors, fast-forward) is a default (default; owner may change at PLAYTEST).
Acceptance:
- `node ai-agent/agent.js` finishes one match (phase `ended`) with exit code 0.
- Each log line parses as JSON (one object per line, schema in C14: a run header with seed, mode, difficulty and commit, then lines with `tick` and `type`), and the log has an `event` line for every kill and death.
- The agent assumes `npm run dev` is already running at `http://localhost:5180` and exits with a clear error and a non-zero code if the page does not answer (C14). In M3 it starts the match with `__game.start(...)` or the URL parameters (no menu selectors exist yet; the selectors of C14 are used as each milestone adds them), opens the scoreboard with a `Tab` event on `window`, and may use `setRealtime(false)` and `step(n)` to fast-forward.
- The state log line every 60 ticks lists every actor (id, pos, alive, hp, brain state) and the capture-point states (C14).
- Works with `/web-game-agent-analyze`.
The agent uses heuristic mode with no paid calls and no API key, so runs are repeatable with the same seed.
The limit of at most 1 stuck bot per run relies on the held-cover skip rule of BL-38 (proposed 2026-12-05).
Stuck check (proposed 2026-12-05, gameplay pass): the "stuck over 10 s" count is measured by the corrected C12 metric (extent of the samples, not the endpoints; the player and a bot holding a cover point are not counted). The function in `ai-agent/lib/metrics.js` changes from `stuckActors(lines)` to `stuckActors(lines, map)`: the cover points come from `map.coverPoints` (C8), and `runMetrics` already has `map` and passes it on (`stuckActors(lines, map)` in `runMetrics`). `map` is optional and may lack the field: the function reads `map?.coverPoints ?? []`, so a call without a map, and a call with a map that has only `bounds` (as the `map` constant at the top of `metrics.test.js`, which `runMetrics(lines, map)` is given in the existing tests), treats the map as having no cover points and the cover exclusion never applies. The extent is 3D, like `dist` in `metrics.js` (x, y and z, unchanged from c6ecd01), the largest distance between any two samples of the window, below `STUCK_METRES` (0.5). The 600-tick window and the rule that every sample of the window is alive and not `SEEK` stay as at c6ecd01. Proposed 2026-12-05 (review finding): a bot whose state is `GUARD` (the bodyguard's own state, BL-91) and whose 3D distance (x, y, z; spec review round 3, BL-94) to the player's position (the state line's `player.pos`) is at most 12 m (`BOT.guardLeash`) at the window's last sample is held by the player, not jammed, and is not counted. The existing tests in `ai-agent/lib/metrics.test.js` (`an actor alive and within 0.5 m for 600 ticks is stuck; moving ones are not` and `shorter than 600 ticks is not stuck; a SEEK hold and a death in the window are excused`) expected the player (id 1) counted (`[1, 2, 7]`) at c6ecd01 and called `stuckActors(lines)` with no map, so they contradicted "the player is not counted"; they were edited in this task and now expect `[2, 7]` and so on (the player is no longer in the list). The cover exclusion needs, at the window's LAST sample (changed 2026-12-05, proposed; the owner chose "Yes, end of window (Recommended)"; it was "at EVERY sample", but a bot that reaches a cover point nobody holds is still arriving at the first sample of its window, one 60-tick sample before it finishes, so it failed that test; a bot genuinely stuck outside cover ends the window outside 1 m and is still counted), the actor's brain state to be `ENGAGE` or `RETREAT` and its 3D distance (x, y, z; spec review round 3, BL-94: a bot one floor under a cover point is not holding it) to some cover point to be at most 1.25 m (changed 2026-12-05, proposed; the owner chose "Yes, 1.25 m (Recommended)"; it was 1 m, but the Phase 8 robot matrix showed stuck bots 1.00 to 1.16 m from a cover point a teammate holds, and two bodies cannot stand closer than about 1.0 m; this is the radius of the METRIC only: the bot-side rules, "in cover" within 1 m in C9 and the held-cover rule of BL-38, do not change). Before this task (c6ecd01) the metric flagged 6 to 12 of 12 actors per run, but most were oscillating, holding cover or the player; with the BL-33 sidestep the prototype left 0 to 1 jam-stuck bots per seeded run (estimates from an in-memory simulation of 2026-12-04, not reproducible from a file; the robot matrix of this task measures them again). So the limit is at most 1 stuck bot per run (the stuck count excludes the player; Proposed number; the prototype's worst value was 1 over six runs, so the limit has no margin and is the owner's to tighten: the owner may confirm "at most 1" or ask for 0), and BL-75's report column "bots stuck > 10 s" (the column is renamed from `Stuck`, `renderMarkdown` in `ai-agent/lib/metrics.js`, to `Bots stuck`; BL-75 said "players stuck") is read the same way. Proposed 2026-12-06 (BL-94, owner "Keep going while fighting"): a bot whose state line has `hold` true at any sample of the window (an upstairs bot in its 20 s window hold on an upper-floor cover point, in ROAM, ENGAGE or any state but SEEK) is holding a firing position and is not counted (any sample, not the last: the 20 s hold is longer than the 600-tick window, so a window that ends just after the hold ends still held it); `agent.js` adds `hold` to each bot's actor entry in the `state` line. Control mode is not built, so a Control run tests TDM behaviour and counts the same.
- `metrics.test.js › an actor alive and within 0.5 m for 600 ticks is stuck; moving ones are not` and `metrics.test.js › shorter than 600 ticks is not stuck; a SEEK hold and a death in the window are excused` (existing tests, edited in this task: the player (id 1) is no longer in the expected lists)
- `metrics.test.js › a bot that strafes 1 m out and back (extent 1 m, above 0.5 m; its first and last samples are 0.4 m apart, below 0.5 m) is not stuck, a pinned ROAM bot away from cover is stuck`
- `metrics.test.js › an ENGAGE bot within 1 m of a cover point is not stuck, and the player is not counted`
- `metrics.test.js › a bot that is ENGAGE within 1 m of a cover point only at the last sample (it arrived during the window) is not stuck`
- `metrics.test.js › a bot that is ENGAGE 1.2 m from a cover point at the last sample (held by a teammate) and pinned in extent is not stuck`
- `metrics.test.js › a bot that is ENGAGE 1.4 m from a cover point at the last sample and pinned in extent is stuck`
- `metrics.test.js › a bot 3 m above a cover point is not holding cover` (the cover exclusion and the GUARD hold of 12 m are 3D)
- `metrics.test.js › a bot holding an upper-floor cover point is not counted as stuck` (proposed 2026-12-06, BL-94, owner "Keep going while fighting"; the state line of an actor carries `hold`, true while the brain's `holdUntil` is ahead of the tick, written by `ai-agent/agent.js`; a bot with `hold` true at any sample of the window is holding a firing position like an ENGAGE or RETREAT bot near cover, in any state but SEEK)
- `metrics.test.js › upperFloorShare counts alive bots on floors 2 and up` (new function `upperFloorShare(stateLines)` in `ai-agent/lib/metrics.js`: the share of alive-bot samples with `floorOf(y)` of 2 or more, C12)

### BL-50 Spawn deaths under 2%
P1 · Building (shield, commit ecd4776; link death excluded, commit 9b499c9) · DESIGN.md §14
Deaths within 3 s (180 ticks) of spawning MUST be under 2% of all deaths (C12), in every run AND pooled over all runs.
Acceptance:
- `ai-agent` log report: spawn deaths / deaths < 0.02 in each of at least 3 full matches and pooled over them.
Spawn shield (proposed 2026-12-05, BL-43, BL-44): before this task (c6ecd01) one of the nine robot logs failed this check (r6: 8 of 136 = 5.88%; the other eight runs are 0 to 1.79%, pooled 15 of 1,075 = 1.40%; figures in `<scratch>/gameplay-pass/robot-test.md`, logs in the git-ignored `ai-agent/logs/` of the worktree). With the shield every actor that spawned through `respawn` at tick R is unharmed from R through R + 180 inclusive (`protectedUntil = R + 181`, BL-44), which is exactly the window the metric counts (a death at most 180 ticks after the `spawn` event), so a death within 180 ticks of its last `spawn` event can only be a match-start spawn (unprotected by default, BL-44 open question) or a link death of the bodyguard (BL-91; the shield does not stop it). Proposed 2026-12-05 (review finding): the metric counts a link death as a death but never as a spawn death (a bodyguard who falls with the player 70 ticks after his own respawn is not a spawn death). The check therefore also tests the rule: the `ai-agent` report keeps counting any death within 180 ticks of the victim's last `spawn` event (C12), and the limit stays 2% in every run and pooled. "Every run under 2%" depends on the BL-44 open question about match-start spawns: a run that fails only because of a match-start death (a death within 180 ticks of tick 0, counted through `spawnedAt ?? 0`) is not a shield bug; they can be told apart in the log (the victim has no `spawn` event before the death and the death tick is at most 180), and the owner decides whether to protect match-start spawns.
- `match.test.ts › no actor that respawned dies from a bullet or blast in the 180 ticks after its spawn event`

### BL-51 Balance report
P2 · Proposed · DESIGN.md §14
A script MUST report from the logs the average TTK per gun and the K/D per bot difficulty, as defined in C12. The K/D is reported per run (difficulty is uniform inside one match, C9, so each run gives one difficulty), plus one summary row per difficulty that sums kills and deaths over all runs of that difficulty (C12).
Acceptance:
- Report for one agent log lists a TTK per gun used and the K/D of that run's difficulty; a report over several runs adds one summary row for each of Recruit, Regular and Veteran.
- Whether the numbers are good: owner check at PLAYTEST.

---

## M4 — Depth

### BL-52 Hornet SMG
P1 · Proposed · DESIGN.md §7
25 → 16 damage over 12 → 25 m, 900 RPM, mag 32, reload 1.9 s, ADS 180 ms. Four close body hits kill (about 200 ms).
Acceptance:
- `weapons.test.ts › Hornet 4 body hits at 5 m kill in 200 ms (±1 tick); 3 do not`
- `weapons.test.ts › Hornet mag 32, reload 1.9 s, ADS 180 ms`

### BL-53 Breaker-12 shotgun
P1 · Building (commits 9de3dac, 8ce0a15, 1646692, 4e14da4) · DESIGN.md §7
8 pellets × 18 damage, falloff over 6 → 12 m, 70 RPM, mag 6, reload 0.5 s per shell, ADS 220 ms. The kill-rate test setup: shooter standing, ADS, first shot (no recoil yet), target standing, aimed at its body centre. Each pellet gets its own seeded spread inside a cone whose FULL angle is 6° (a 3° half-angle), the tuning value `GUNS.breaker12.coneDeg: 6` (degrees, like `SPREAD.hipDeg`; a new optional field of the gun row next to `pellets`). The 6° is not a builder default: the owner approved it on 2026-12-05 as part of these specs (Owner Gate: specs), so the builder does not tune it; it is pinned in `tuning.test.ts`, and the angle bounds below (3° half-angle, 5.4° hip, 3.072° ADS) follow that pinned value. Who chose what: the OWNER approved on 2026-12-05 the cone (6° full angle), the pellet damage of 18 falling to 8 over 6 to 12 m, and 0.5 s per shell; the builder chose the rest of the paragraphs below (seams, draw order, interrupt rules), Proposed. At 6 m or closer, if at least 6 pellets hit the body the shot kills (6 × 18 = 108 ≥ 100); with fewer it may not.
Acceptance:
- `weapons.test.ts › at 6 m with 6, 7 and 8 body pellets the shot kills; with 5 body pellets it does not` (the test does not use the RNG: it passes the 8 pellet directions to the pellet tracer as a fixed list, N of them aimed at the target's body centre (y 1.2 m) and the other 8 - N aimed 1 m to the side of the target's box, so exactly N land in the body zone and the rest miss; this needs the seam described under "Seams for the tests" below: the exported pure function `firePellets` takes the list of directions as an argument)
- `weapons.test.ts › pellet directions all lie inside the cone (half the full angle from the aim line)` (calls `pelletDirections` with the real cone, see "Seams for the tests")
- `weapons.test.ts › aimed at y 1.2 m (inside the body zone) of a standing target at 6 m, in ADS, at least 90% of 1,000 seeded shots kill`
- `weapons.test.ts › reload adds one shell every 30 ticks, an empty magazine of 6 is full after 180 ticks with one start event and one done event, and a held fire with at least 1 shell loaded ends the reload and shoots in the same tick without a done event`
- `weapons.test.ts › with 0 shells loaded a held fire does nothing and the reload goes on`
- `weapons.test.ts › each pellet gets its own seeded spread: a Breaker-12 shot draws 20 numbers from the gun RNG, every other gun 4` (the 16 pellet draws all come before the 2 wobble draws, see the RNG line below)
- `weapons.test.ts › Breaker-12 damage per pellet falls from 18 at 6 m to 8 at 12 m`
- `weapons.test.ts › a Breaker-12 shot uses one magazine round, emits one shot event and one hit event per pellet that lands`
- `weapons.test.ts › when the third pellet kills, the later pellets pass the dead actor and no second kill event is emitted` (setup: a standing enemy at 4 m with 54 hp or less, so that three pellets kill it at 18 damage each, since no zone multiplier is above 1 for a body hit; the test passes `firePellets` a fixed list of 8 directions all aimed at its body centre (y 1.2 m) and a second enemy at 100 hp standing behind the first on the same line at 6 m. Expected: exactly one `kill` event for the first enemy, three `hit` events on it (pellets 1 to 3), and five `hit` events on the second enemy (pellets 4 to 8, which pass the dead actor), none of which kills it at 100 hp, 5 × 18 = 90)
- `weapons.test.ts › Breaker-12 pellets pass through a glass box without a hit event`
- `tuning.test.ts › Breaker-12 has damageFar 8, 8 pellets and a pellet cone of 6 degrees full angle`
- `hud.test.ts › eight pellets that hit the player in one tick from one source add one damage arc` (in `src/ui/hud.test.ts`)
- `determinism.test.ts › two runs of a match with the Breaker-12 give the same sim world state`
Each pellet falls off linearly from 18 to 8 between 6 and 12 m. (default; owner may change at PLAYTEST)
Proposed 2026-12-05 (gameplay pass; built in this branch; before this task (c6ecd01) `shoot()` in `src/sim/weapons.ts` fired one ray per shot, `tuning.ts` had `pellets: 8` and `damageFar: 18` for the Breaker-12, so there was no falloff and a shot was 18 damage, 6 shots to kill; no pellet cone constant existed; the reload was one 0.5 s timer that refilled the whole magazine, and a fire press during it did nothing):
- Seams for the tests (the tuning constants are `as const`, so a test cannot change the cone): `src/sim/weapons.ts` exports three functions, all without RNG. `aimLineAngles(a, draws)` takes the actor (its `aimYaw`, `aimPitch` and `spreadRad(a)`) and the first 2 draws `[u1, u2]` and returns `{ yaw, pitch }`, the shot's yaw and pitch: `radius = spreadRad(a) * sqrt(u1)`, `angle = 2π * u2`, `yaw = aimYaw + radius cos(angle)`, `pitch = aimPitch + radius sin(angle)` (exactly what `shoot()` computed inline before this task (c6ecd01), moved into this function; it applies to every gun, so the BL-80 tests of other guns are unchanged). `pelletDirections(yaw, pitch, coneRad, draws)` turns that yaw and pitch, a cone HALF angle `coneRad` in radians (the largest radius a pellet may be offset, so 3° = 0.0524 rad for the real cone; the tuning constant is the FULL angle, see Numbers) and the 16 pellet draws into the 8 pellet direction vectors (no state). `firePellets(state, shooter, origin, dirs, actors, map, events)` traces the given directions one at a time in order and applies each (the rules below); it does no shield filtering itself. `shoot()` draws the 2 aim-line numbers, calls `aimLineAngles`, draws the 16 pellet numbers, passes the real cone (`rad(GUNS.breaker12.coneDeg / 2)`) to `pelletDirections`, and passes the result to `firePellets`; the shield filter lives in `shoot()`, which hands `firePellets` (and `traceShot` for every other gun) the list `actors.filter((x) => state.tick >= x.protectedUntil)` built once (BL-44). The tests call `aimLineAngles` and `pelletDirections` with cone 0 (the "when the pellet cone is zero" test of BL-80: every pellet then lies on the offset aim line) or with the real cone, and call `firePellets` with a fixed list of directions (the 6, 7, 8 and 5 body-pellet test). The names are the builder's to choose, but the three seams must exist.
- Numbers: cone FULL angle 6° (half 3°) as the constant `GUNS.breaker12.coneDeg: 6` in `tuning.ts` (degrees, the unit of the rest of `tuning.ts`; the sim converts with `rad(coneDeg / 2)` for `pelletDirections`), pinned in `tuning.test.ts` (the pin is the new test `tuning.test.ts › Breaker-12 has damageFar 8, 8 pellets and a pellet cone of 6 degrees full angle`; the existing Breaker-12 pin in `tuning.test.ts` uses `toMatchObject` without `damageFar`, so it keeps passing and needs no edit); `damageFar: 8` (damage 18 near falling to 8 over 6 to 12 m, per pellet, by that pellet's own distance); the zone multiplier applies per pellet (head, body, limb as BL-20).
- One shot, one magazine round (`mag` falls by 1), one `shot` event (hearing and `lastShotTick` as for any gun). Pellet directions are the aim line, plus the once-per-shot aim-line offset of BL-80, plus the pellet's own point in the cone. Exactly: the shot's `yaw` and `pitch` are what `shoot()` computed before this task (c6ecd01) and what `aimLineAngles` returns (`aimYaw + radius * cos(angle)` and `aimPitch + radius * sin(angle)` from the first 2 draws, `src/sim/weapons.ts`); pellet p then draws `r = coneHalf * sqrt(u1)` and `θ = 2π * u2` (the same form as the aim-line offset) and uses `yaw + r cos θ` and `pitch + r sin θ`, which are fed to the `dir` formula of `shoot()` (`[-sin(yaw) cos(pitch), sin(pitch), -cos(yaw) cos(pitch)]`, `src/sim/weapons.ts`); so a hip pellet lies within 2.4° + 3° = 5.4° of the crosshair and an ADS pellet within 0.072° + 3° = 3.072° (2.4° × 0.03 = 0.072°; the angles are added to yaw and pitch, not rotated around the aim line, so a yaw offset shrinks by `cos(pitch)` on the sphere: the true angle from the aim line is never more than the stated bound, which is what the bounds test checks).
- RNG: exactly 20 draws per shot in the order of C4 (2 aim-line, then 2 per pellet for pellets 0 to 7, then 2 wobble); all 16 pellet draws come before the 2 wobble draws, and tracing the pellets draws nothing, so the order of tracing does not change the draw order; every other gun stays at 4. A recording made before this change will not replay after it (C4, C5).
- Pellets are traced one at a time, each applied before the next is traced: a pellet skips a dead actor (`traceShot` skips `!a.alive`) and goes on to the one behind it, so a victim killed by pellet 3 gets no second `kill` event and no second death from pellets 4 to 8. A pellet passes through a teammate (BL-45), through a protected actor (BL-44) and through glass (BL-86, the `sight` ray, no `hit` for the glass).
- Events: one `hit` per pellet that lands (C6: per actor with its damage and zone, or per box with a normal); a lethal pellet also emits the `kill`.
- Reload (exact rules; before this task (c6ecd01) `weaponControls` in `src/sim/weapons.ts` ran one timer `reloadTicks = ticks(reload)` and set `mag = magSize(a)` when it ended, and `weaponFire` refused to shoot while `a.reloading`):
  - (a) Timing: the start (R key and `canReload`, as for every gun) sets `reloadTicks = 30` and emits the existing `reload` event with `done: false`. Each tick `reloadTicks` falls by 1; when it reaches 0 one shell is added (`mag + 1`, never above `magSize(a)`). If `mag < magSize(a)` the timer is set to 30 again; otherwise the reload ends (`reloading = false`) and the existing `reload` event with `done: true` is emitted. So a shell lands every 30 ticks (0.5 s) from the start, and an empty magazine takes `magSize(a)` x 30 ticks: 180 ticks (3 s) for 6, and 270 ticks for 9 with the Extended mag (C11, 6 x 1.5). `a.mag` is the number of shells loaded at every moment; the HUD reads it.
  - (b) Interrupt: the interrupt is checked at the top of `weaponControls` (before the timer step). A "fire press" here means fire HELD on that tick (the Breaker-12 is hold-to-fire at 70 RPM, so no rising edge is needed) while the gun is reloading, `mag >= 1`, and the shot would be allowed (`fireLock === 0`, not sprinting, `switchLock === 0`). Then `reloading = false` and `reloadTicks = 0` at once: the shells already loaded stay, and the partly timed shell is lost. If `fireLock > 0` (a shot was just fired) or the actor is sprinting, the reload simply goes on. The sprint test happens here, at the top of `weaponControls`, but `stepMovement` runs later in the same tick (`stepMovement` in `src/sim/movement.ts`): a `sprintToggle` pressed on the very tick of the interrupt can start a sprint, because the interrupt has just cleared `reloading` (the sprint start in `stepMovement` refuses only while `reloading`), and then `weaponFire` is blocked by `sprinting`. A second same-tick corner: if the R key is pressed (a rising edge) on the very tick of the interrupt, the interrupt has just cleared `reloading`, so the reload-start line of `weaponControls` (`edge('reload') && canReload(a)` in `weapons.ts`) runs after it, finds `canReload` true (`mag < magSize`) and starts a NEW reload (`reloading = true`, `reloadTicks = 30`, a `reload` event with `done: false`); `weaponFire` is then blocked by `a.reloading` and no shot is fired in that tick. So the claim is narrowed: an interrupt is never dropped without a shot, except that on the same tick a sprint toggle wins (the sprint starts, the reload is lost and no shot is fired) and an R press wins (a new reload starts, the shells loaded stay, the partly timed shell is lost and no shot is fired). This is the smaller choice, no code change: the alternatives, checking `sprintToggle` in the interrupt condition or moving the interrupt after the reload-start line (which would also change which tick a landing shell is counted), would each change `weaponControls` for a one-tick corner and are not proposed. The tests do not press R and fire on the same tick.
  - (c) Same tick: `weaponControls` runs before `weaponFire` in the tick (the per-actor order in the head comment of `weapons.ts`: timers, `weaponControls`, movement, `weaponFire`), so by the time `weaponFire` checks `!a.reloading` the interrupt has already cleared it, and the shot happens in the same tick as the interrupting press (except the same-tick sprint toggle and the same-tick R press of (b)).
  - (d) Events: no new event type. The start emits `reload` with `done: false`; the end of a full reload emits `reload` with `done: true`; an interrupt emits no `reload` event (the `done: true` event means "magazine full", as in C6, and a shell landing mid-reload emits none either). The shot after an interrupt is an ordinary `shot` event.
  - (e) With 0 shells loaded, a fire press does nothing (the existing `mag > 0` rule of `weaponFire`) and the reload goes on.
  - (f) A weapon switch still cancels the reload (BL-16), keeping the shells loaded so far in that gun's magazine.
  The human player's instant refill (BL-16) is unchanged: it fires when a shot takes the magazine to 0, so a reload of the human's Breaker-12 only runs from a part-full magazine (R key).
- Kill numbers the investigation measured (estimates from an in-memory Monte Carlo simulation of 2026-12-04 of the 6° cone with the sim's body zones, ADS, target standing; no script file was kept, so they are not reproducible from a file, and the robot matrix and the kill-rate test of this task measure them again): the shot kills at 6 m in 99.7% of shots aimed at y 0.9 m (the limb/body boundary, BL-20) and 100% aimed at y 1.2 m; 55% at 8 m, 2% at 10 m, 0% at 12 m. The test aims at y 1.2 m, inside the body zone (0.9 to 1.55 m), as BL-81 does for its kill-time tests; "body centre" in this text means that height. The weapon is a 2 to 8 m gun by design.
- Consumers: the HUD adds at most one damage arc per tick and source (not one per pellet). `hud.update(state, events, dt)` reads the `hit` events whose `targetId` is the player; each carries `tick` and `actorId` (the shooter, which is the source of the arc), and the HUD adds one arc per distinct `(tick, actorId)` pair, so eight pellets of one shot make one arc and two shooters in the same tick make two (tested by the `hud.test.ts` acceptance line "eight pellets that hit the player in one tick ..."). Bullet holes keep the total cap of 64 (`FEEDBACK.maxHoles`, BL-28), which already bounds a shot's 8 holes. Bots need no AI change (they pull the same trigger); a Breaker-12 bot kills in one shot at 6 m or closer, so K/D per difficulty (BL-51) and the BL-39 hit-rate tests are measured again after the change.

### BL-54 Longwatch sniper
P1 · Decided 2026-12-02 · DESIGN.md §7
100 damage, no falloff, 45 RPM, mag 5, reload 3.0 s, ADS 450 ms, head ×2. One hit to the head or body kills; a limb hit (×0.85) does not.
Acceptance:
- `weapons.test.ts › head shot and body shot each kill in one hit; a limb shot does not`
- `weapons.test.ts › 45 RPM means 80 ticks (1.33 s) between shots`

### BL-55 Frag grenade
P1 · Proposed · DESIGN.md §7
G throws a grenade. The fuse starts when G is pressed; releasing G throws it, and it explodes 150 ticks (2.5 s) after the press, in the hand if G is still held (C5 `grenade` button). Damage 150 at 0 m falling to 0 at 6 m, with line of sight tested to the target's box centre (C6; BL-45). The player carries 1 per life; it is refilled on respawn. Throw speed 15 m/s, gravity 20 m/s², a bounce keeps 40% of the speed (default; owner may change at PLAYTEST). No friendly fire; self-damage is on (BL-45). Glass (BL-86, proposed 2026-12-03, now Building) changes the line-of-sight rule: a glass pane does not block the blast, a solid box does; the grenade itself bounces off glass.
Acceptance:
- `weapons.test.ts › explodes 150 ticks after the G press, thrown or not`
- `weapons.test.ts › damage 150 at 0 m, 75 at 3 m, 0 at 6 m`
- `weapons.test.ts › a wall between grenade and target blocks damage`
- `weapons.test.ts › a held grenade explodes in hand 150 ticks after the press`
- `weapons.test.ts › a thrown grenade leaves at 15 m/s, bounces keeping 40% of its speed`
- `weapons.test.ts › the grenade count is 1 after respawn`
- `events.test.ts › a grenade explosion emits an explosion event and one hit (weapon frag, no zone) per damaged actor`
The grenade flies in an arc with gravity and bounces off boxes. (default; owner may change at PLAYTEST)

### BL-56 Attachments
P2 · Proposed (the attachment pick is M4 and not built (the sim applies only the Extended mag size and the suppressed flag of a shot; there is no Red dot or Foregrip code, no Suppressor range or Extended ADS effect, and no pick); the `screen-loadout` with the first main gun, second main gun (BL-90) and secondary pick is built, BL-82, commit 1cc85ca; commit 76f58ad only makes the sim apply an Extended mag to the primary and not the secondary) · DESIGN.md §7
One attachment per primary gun, each only changes numbers (the reading of DESIGN.md "one slot each"; the P-10 takes none; default, owner may change at PLAYTEST). Red dot: a cleaner sight model only, no numeric effect. Extended mag: +50% ammo (rounded down: Longwatch 7), +15% ADS time. Suppressor: not shown on the minimap when firing (Proposed 2026-12-06, BL-95, owner approved the draft: no effect since BL-95/96; kept as a function: the Suppressor minimap rule still exists in `visibleOnMinimap` (tested) but nothing draws it, the map box shows every fighter and the radar uses the gun's range; the attachment is not built yet), −15% range. Foregrip: −20% recoil, +10% ADS time (C11).
Acceptance (built so far: the Extended mag size, covered by `weapons.test.ts` tests with other names, and the Suppressor minimap rule, covered by `minimap.test.ts › shows teammates always, and an enemy only after an unsuppressed shot or during Echo`; the tests named below for the Suppressor range, the Foregrip, the Extended ADS time and the progression rules do not exist in this branch):
- `weapons.test.ts › Extended mag: Kestrel mag 45 and ADS 17 ticks (287.5 ms ±1 tick); Longwatch mag 7`
- `weapons.test.ts › Suppressor: falloff ranges ×0.85`
- `weapons.test.ts › Foregrip: recoil ×0.8, ADS ×1.1`
- `minimap.test.ts › visibleOnMinimap shows a firing enemy, unless it has the Suppressor`
- `progression.test.ts › Red dot rejected on Longwatch`
- `progression.test.ts › a second attachment on one gun is rejected; the P-10 takes none`
- Red dot sight picture: owner check at PLAYTEST.
Owner answer 11: all four attachments fit every primary gun, except no Red dot on the Longwatch. The new guns have two more exceptions (proposed 2026-12-03, Building with the guns): no Red dot on the Harrier and no attachment on the Petrel (not built: there is no attachment pick and no Red dot in this branch); see BL-82.
An unsuppressed shot shows the shooter on the enemy minimap as a red dot for 2 s (no effect since BL-95; the function is kept). (default; owner may change at PLAYTEST)

### BL-57 Loadout
P1 · Proposed · DESIGN.md §4, §11
Note (gameplay pass): the attachment and skin rows and the unlock filtering are not built in `feature/gameplay-pass` (there is no progression module); only the first main gun, second main gun (BL-90) and secondary pick and the start-kit guns are. Every primary is selectable from the first match until progression is built (BL-90; the Hornet, Breaker-12 and Longwatch levels in C10 are open: owner decision when progression is built).
The player MUST choose a first main gun, a second main gun (BL-90), a secondary, one attachment for the primary gun (the pick includes "none") and a skin before a match, only from unlocked items (BL-56). The start loadout MUST be the Kestrel, the Hornet (second main gun, BL-90) and the P-10 (the Red dot part is not built in this branch). The default skin id is `none` (selector `loadout-skin-none`); skins unlock per BL-65 and C10. M4 has a minimal loadout screen for this; this branch builds only its first part, the main-gun, second-main-gun and secondary pick and `loadout-start` (BL-82, commit 1cc85ca; the second main gun is BL-90), and the attachment, skin, mode and difficulty picks are not built (`screen-loadout` with `loadout-primary-<gunId>`, `loadout-primary2-<gunId>`, `loadout-secondary-<gunId>`, `loadout-attach-<id>`, `loadout-skin-<id>`, `loadout-start`, C14). A skin tints the first-person gun and is saved in the save file (BL-66). The loadout screen also offers the start-kit guns of BL-82 (default selection unchanged). Proposed 2026-12-05 (BL-91): below the player's rows a block "Bodyguard" (`loadout-guard-primary-<gunId>`, `loadout-guard-secondary-<gunId>`) picks the guns of the player's bodyguard.
Acceptance:
- `ui.test.ts › the M4 loadout screen offers only unlocked items and starts a match with the pick`
- (M4, not built: no skin tint exists; the tint colours the shared material of the `gun` and `spare` meshes of BL-100, which is its own so a tint can be set later; `hands` is not tinted) `render.test.ts › the equipped skin colour tints the first-person gun material`
- `progression.test.ts › a skin can be equipped when unlocked and is saved; the attachment pick includes none`
- `progression.test.ts › new save has loadout Kestrel + Hornet + P-10` (M4, not built; the Red dot part is not built)
- `progression.test.ts › a locked item cannot be put in a loadout`
One attachment per primary gun; the secondary takes none. This replaces the earlier "one of each type, up to 4" default. (default; owner may change at PLAYTEST)

### BL-58 Streak counting
P1 · Decided 2026-12-02 · DESIGN.md §10
Kills in a row MUST be counted and MUST reset when the player dies. Rewards at 3, 5 and 7 kills are used with keys 4, 5 and 6 (BL-90; key 3 is slot 3) (`reward3`, `reward4`, `reward5`). The rewards are fixed per key: reward3 gives Echo Ping (`echo`), reward4 gives Saltline Barrage (`barrage`), reward5 gives Wasp Drone (`wasp`) (C5, C10). Kills made by a reward (Barrage shell, drone) count toward the next streak. A second earned copy of a reward the player still holds is not stacked (default; owner may change at PLAYTEST). Decided part: the 3/5/7 rewards, the reset on death, and keeping an unused reward after death (owner answer 9). The HUD bar shows kills/3, kills/5, kills/7 and then "MAX" after 7.
Acceptance:
- `streaks.test.ts › 3rd kill in a row earns Echo Ping; 5th Saltline Barrage; 7th Wasp Drone`
- `streaks.test.ts › death resets the count to 0`
- `streaks.test.ts › using a reward emits a streak event (used true) and removes it`
- `streaks.test.ts › a drone kill counts toward the next streak`
- `streaks.test.ts › earning a reward already held does not give a second one`
An earned, unused reward is kept after death until used; only the kill count resets on death.

### BL-59 Echo Ping
P2 · Proposed · DESIGN.md §10
Echo Ping makes the radar's enemy blips exact for 20 s (the range stays the gun's range, BL-96). Using it sets `echoUntilTick[team]` to the use tick + 1200 (C7). Proposed 2026-12-06 (BL-95, BL-96, owner approved the draft): the map box (BL-95) already shows every living fighter, so Echo Ping no longer has a hidden-enemy minimap to work on; `visibleOnMinimap` is unchanged in the code and stays as a function test only.
Acceptance:
- `streaks.test.ts › visibleOnMinimap lists all enemies for ticks 0..1199 after use, not at 1200` (a function test only: nothing draws the minimap since BL-95; the radar effect is tested in `radar.test.ts`, BL-96)

### BL-60 Saltline Barrage
P2 · Decided 2026-12-02 · DESIGN.md §10
The player marks a point by aiming and pressing the reward key; the marked point is where the view ray first hits a box or the ground (the plane y = bounds.min.y, C8) at that tick (if it hits nothing, the reward is not used). Proposed 2026-12-03, Building (not part of the owner's decision): the aim ray uses the `solid` mode (BL-86), so glass STOPS it and aiming at a window marks the glass pane. The Barrage continues if its owner dies. 4 mortar shells land there at 0, 1, 2 and 3 s after the key press (ticks +0, +60, +120, +180) (default; owner may change at PLAYTEST).
Acceptance:
- `streaks.test.ts › 4 shell events at ticks +0, +60, +120, +180 at the marked point`
- `streaks.test.ts › aiming at the sky does not use the reward`
- `streaks.test.ts › the Barrage continues after its owner dies`
- `events.test.ts › each shell emits a shell event and one hit (weapon barrage, no zone) per damaged actor; the kill is credited to the owner`
Each shell does 120 damage at the centre, falling linearly to 0 at 5 m (owner answer 9). Shells hurt the player (BL-45); no friendly fire. Glass (BL-86, proposed 2026-12-03, now Building) changes the line-of-sight rule of the shell blast: a glass pane does not block it, a solid box does. Each shell has an id and its `shell` event carries `ownerId` (C6).
Decided part: 4 shells, 120 damage at the centre falling linearly to 0 at 5 m (owner answer 9). Defaults (default; owner may change at PLAYTEST): the shell timing (+0, +60, +120, +180), the aim-point rule and that the Barrage continues if its owner dies.

### BL-61 Wasp Drone
P2 · Decided 2026-12-02 · DESIGN.md §10
A small drone follows the player for 30 s and shoots enemies within 20 m that it has line of sight to (a ray test, BL-15): 15 damage per shot, 4 shots/s, aim error = 2 × the Regular bot aim error = 7° (starting value of the aim model, BL-36). The drone has a numeric id; its shots are `shot` events (weapon `wasp`) with its id as `actorId` and its owner as `ownerId`, and each hit is a `hit` event with weapon `wasp` and no zone (C6); drone hits use the body multiplier only. The drone targets the nearest visible enemy within 20 m, floats 1.5 m above and 1 m behind-right of its owner, and ends when its owner dies. Its shots are heard by bots (unsuppressed, C9). Kills, assists, XP and streak count credit the owner.
Decided part: 30 s, 20 m, 15 damage, 4 shots/s and aim error 2 × Regular (owner answer 9). Defaults (default; owner may change at PLAYTEST): nearest-enemy targeting, the float offset, the end on owner death, body multiplier only, and that bots hear it.
Acceptance:
- `streaks.test.ts › the drone ends when its owner dies`
- `streaks.test.ts › the drone targets the nearest visible enemy within 20 m and floats at the set offset`
- `streaks.test.ts › drone shots and hits carry weapon wasp and the ownerId; a drone kill credits the owner`
- `streaks.test.ts › drone ends at 1800 ticks`
- `streaks.test.ts › drone does not target enemies beyond 20 m`
- `streaks.test.ts › drone does not shoot an enemy behind a wall`

### BL-62 Minimap
P2 · Superseded by BL-95 and BL-96 (2026-12-06, owner approved the draft) · DESIGN.md §12
Superseded 2026-12-06: the map box (BL-95) and the radar (BL-96) replace this minimap. The text below is kept as history; the minimap was never built in the HUD, only `visibleOnMinimap` exists in `src/sim/selectors.ts`; `minimap.test.ts` stays as function tests only (no HUD test).

The HUD MUST show a minimap at top-left, drawn from the map JSON. It is north-up, centred on the player, with a radius of 40 m (default; owner may change at PLAYTEST). It marks the capture points in Control.
Acceptance:
- `minimap.test.ts › visibleOnMinimap(state, viewerId) returns teammates always and enemies only during Echo Ping (echoUntilTick) or for 120 ticks after lastShotTick if unsuppressed` (a pure function in `src/sim/`, C7)
- `minimap.test.ts › north is up whatever the player's yaw; an actor 41 m away is not drawn`
The minimap shows teammates always. It shows enemies only during Echo Ping or for 2 s (120 ticks) after they fire unsuppressed (per BL-56). (default; owner may change at PLAYTEST)

### BL-63 Grenade count and streak progress
P2 · Proposed · DESIGN.md §12
The HUD MUST show the grenade count and progress toward the next streak.
Acceptance:
- `hud.test.ts › grenade count 1, then 0 after a throw`
- `hud.test.ts › streak bar shows kills/3, then kills/5, then kills/7, then MAX after 7`

### BL-64 XP awards
P1 · Proposed · DESIGN.md §11
XP: kill 100, headshot kill +25 (a kill whose killing hit was in the head zone), assist 50, win 500, loss 200, use of a streak reward 50. Quitting a match before it ends gives no XP (default; owner may change at PLAYTEST). The XP bar and unlock checks of the end screen (BL-48) are made here, in M4.
Acceptance:
- `progression.test.ts › 1 kill that is 1 headshot kill, 1 assist, a win = 100 + 25 + 50 + 500`
- `progression.test.ts › a loss gives 200`
- `progression.test.ts › using a streak reward gives 50`
- `progression.test.ts › a headshot assist or a head hit without a kill gives no +25`
- `progression.test.ts › quitting mid-match gives 0 XP`
A draw gives 300 XP. (default; owner may change at PLAYTEST)

### BL-65 Levels and unlocks
P1 · Decided 2026-12-02 · DESIGN.md §11
There MUST be levels 1 to 20. Each level from 2 to 20 unlocks exactly one item: a gun, an attachment or a cosmetic. The catalogue in C10 gives the item for each level (the 6 guns and attachments on levels 2, 3, 4, 5, 6 and 8, a skin on level 7, then colour skins on levels 9–20, so unlocks run over levels 2–8 as the owner said); the order and the skin colours are builder defaults (default; owner may change at PLAYTEST). Skins are equipped on the M4 loadout screen (BL-57).
Acceptance:
- `progression.test.ts › level is 1 at 0 XP and 20 at the top threshold, never above 20`
- `progression.test.ts › levels 2..20 each unlock exactly one item, and the 19 items match the C10 table`
- `progression.test.ts › the level 20 threshold is 19,000 XP`
Decided by the owner: a flat 1,000 XP per level; gun and attachment unlocks over levels 2–8; colour skins after that; the frag grenade is available from level 1. The rest of the table is a builder default.
Owner decision 2026-12-03: the new guns (BL-82) are start-kit items and do not use levels; this requirement is unchanged.

### BL-66 Save in localStorage, with validation
P1 · Decided 2026-12-02 · DESIGN.md §11 (validation added there 2026-12-02)
XP, level, unlocks, loadout (including the equipped skin) and settings MUST be saved in `localStorage`, with no accounts (the settings module and its defaults exist from M0, C2; the settings UI and saving of changed values arrive with BL-72 in M5). A missing, corrupt or out-of-range save MUST fall back to defaults and MUST NOT crash.
Acceptance:
- `save.test.ts › save then load returns the same data`
- `save.test.ts › invalid JSON, wrong types, level 99 or an unknown item id load the defaults`
- `save.test.ts › blocked localStorage (throws) loads defaults`
`sim/save.ts` takes an injected `{getItem, setItem}` storage object (the browser passes `localStorage`), so it needs no DOM; `sim/progression.ts` is pure (C2).

---

## M5 — Polish

### BL-67 CC0 assets only, recorded
P1 · Proposed · DESIGN.md §3
All third-party models, sounds and images MUST be CC0. Each MUST be listed in `ASSETS.md` with name, author, source URL and license.
Acceptance:
- `assets.test.ts › every file under public/ or assets/ appears in ASSETS.md`
- `assets.test.ts › every ASSETS.md row has license CC0`

### BL-68 Low-poly models
P2 · Proposed · DESIGN.md §3, §15 (M5)
Grey-box primitives MUST be replaced by CC0 low-poly models, with the same collision boxes. Each collision box keeps one visual with matching bounds, or its grey box stays (the BL-9 one-mesh-per-box count check applies to the grey-box builder only).
Acceptance:
- `map.test.ts › collision data equals the committed golden snapshot maps/saltworks.boxes.json after the model swap` (C8)
- `render.test.ts › every collision box has one visual with matching bounds, or still has its grey box`
- Look: owner check at PLAYTEST.

### BL-69 Sound
P2 · Proposed · DESIGN.md §3, §7, §15 (M5)
Sound MUST use the Web Audio API with CC0 or synthesized sounds. Each of the five original guns sounds different; the five gameplay-pass guns (Harrier, Gannet, Wren, Petrel and the Hailstone of BL-89) reuse the shot sound (BL-81). Sound is triggered only by events (C6), never by reading state. All sound arrives in M5; before M5 the game is silent.
Acceptance:
- (M5, not built: neither `src/audio.ts` nor any audio test exists in this branch) `audio.test.ts › each of the five original gun ids maps to a different sound` (the five gameplay-pass guns reuse the shot sound, BL-81, BL-89)
- `audio.test.ts › sound plays on shot, hit, kill, explosion, shell, reload and streak events only` (R4, C6)
- `audio.test.ts › grenade, Barrage and drone sounds come from explosion, shell and shot events`
- Quality: owner check at PLAYTEST.

### BL-70 HUD as HTML/CSS overlay
P2 · Proposed · DESIGN.md §12
The HUD MUST be a plain HTML/CSS overlay on the canvas, not drawn in WebGL.
Acceptance:
- `hud.test.ts › HUD elements are DOM nodes in a layer above the canvas`
- No HUD drawing code in `src/render/`.

### BL-71 Screens and menus
P1 · Proposed · DESIGN.md §4, §12
The game MUST have: main menu, loadout, pause and settings, scoreboard and end of match. The flow MUST be: main menu → loadout → match → end of match → main menu. Mode (Team Deathmatch or Control) and difficulty (Recruit, Regular or Veteran) are chosen on the loadout screen; difficulty is the same for every bot in a match. Dev and robot runs may use `?mode=tdm|control&difficulty=recruit|regular|veteran&seed=N` (C7). The sim pauses only on a pointer-lock-loss event (`pointerlockchange` to unlocked while the phase is `live`, including Esc), never because the lock was never taken; `start()` and the URL parameters give phase `live` without a lock, and the pause screen opens on a pause. Dev builds add `__game.pause()` and `__game.resume()` (C7). The screen `data-test` names are `screen-main`, `screen-loadout`, `screen-pause`, `screen-settings`, `screen-scoreboard`, `screen-end` and the settings selectors are `settings-fov`, `settings-sensitivity`, `settings-volume`, `settings-reduced-shake` (C14). The main menu, pause and settings screens arrive in M5; the scoreboard and end screen in M3 and a minimal loadout screen in M4 (C14 table). Quitting a match returns to the main menu and gives no XP (BL-64). Before M5: in M0 to M4 a click-to-start overlay (`data-test="start-overlay"`) starts TDM, Regular, random seed when there are no URL parameters; a click-to-resume overlay (`resume-overlay`) shows after a pointer-lock loss; `end-continue` returns to the start overlay in M3 and to the loadout screen from M4; `mode-control` and the other mode and difficulty controls are disabled until M5 (default; owner may change at PLAYTEST).
Acceptance:
- `ui.test.ts › without URL parameters the start overlay starts a TDM Regular match on click; after a pointer-lock loss the resume overlay resumes it` (M0 to M4)
- `ui.test.ts › each screen opens from the screen before it`
- Esc during a match pauses the sim: `__game.step(60)` while paused returns 0 and leaves `state().tick` unchanged.
- `ui.test.ts › a pointerlockchange to unlocked while live sets phase to paused`
- `ui.test.ts › a match started with start() or the URL parameters is live with no pointer lock and does not pause`
- `debug.test.ts › __game.pause() and __game.resume() switch between paused and live`
- `ui.test.ts › the URL parameters ?mode=control&difficulty=veteran&seed=7 start a Control match at Veteran`
- Look and feel: owner check at PLAYTEST.

### BL-72 Settings
P1 · Proposed · DESIGN.md §5, §12
Settings MUST include FOV 70–110 (default 90), mouse sensitivity and volume, and MUST be saved (BL-66). The settings module with its defaults (sensitivity 1.0, FOV 90, volume 80%, reduced shake off) exists from M0 (C2); this requirement adds only the settings UI (`screen-settings`, the `settings-*` selectors of C14) and the saving, in M5. FOV is horizontal degrees, converted to the three.js vertical FOV from the aspect ratio (C3). Sensitivity 1.0 means 0.1° of turn per mouse pixel (default; owner may change at PLAYTEST).
Acceptance:
- `settings.test.ts › FOV below 70 or above 110 is clamped`
- `settings.test.ts › sensitivity scales look delta linearly; at 1.0, 10 px turn 1.0°`
- `settings.test.ts › default FOV is 90`
- `settings.test.ts › settings survive a reload`
Mouse sensitivity is 0.1–5.0 (default 1.0); volume is 0–100% (default 80%). (default; owner may change at PLAYTEST)

### BL-73 Accessibility
P2 · Proposed · DESIGN.md §12
There MUST be colour-blind-safe team colours (blue vs orange) and a setting for reduced screen shake. Reduced shake multiplies the render-only camera kick by 0.25 (it does not change the sim recoil, C4), and the setting is saved (BL-66) (default; owner may change at PLAYTEST).
Acceptance:
- `settings.test.ts › reduced shake sets the camera kick amplitude to 0.25 × the normal kick`
- `settings.test.ts › the reduced-shake setting survives a reload`
- `hud.test.ts › team colours are the blue and orange tokens`
- Colour-blind safety: owner check at PLAYTEST.
Meridian #5B8DB8 (blue-grey), Ashfall #D9822B (orange); both are checked to stay distinct under the common colour-blind types. (default; owner may change at PLAYTEST)

### BL-74 Control mode
P2 · Decided 2026-12-02 · DESIGN.md §4, §15 (M5)
Control MUST be 6 v 6 on Saltworks (the player plus 5 bots against 6 bots; team size by map, BL-94: 8 v 8 on Longshore) with three capture points A, B and C. A team holding a point earns 1 point/s: the score adds 1 point (an integer) every 60 ticks per held point. The first team to 200 wins, or the team ahead at 10:00; a tie at 10:00 is a draw (default; owner may change at PLAYTEST). The HUD shows the owner and capture progress of A, B and C; the map box (BL-95) shows the points (it replaces the minimap, BL-62).
Acceptance:
- `match.test.ts › Control: holding 1 point for 10 s gives 10 points`
- `match.test.ts › 200 points ends the match`
- `match.test.ts › a contested point (both teams inside) gives no points`
- `match.test.ts › capture progress resets to 0 when the capturer leaves or dies`
- `match.test.ts › Control at 10:00: higher score wins, equal score is a draw`
- `hud.test.ts › the HUD shows owner and progress for A, B and C`
`state().points[]` also has `capturingTeam` (`A`, `B` or `null`); progress freezes while the point is contested. (default; owner may change at PLAYTEST)
- `match.test.ts › progress freezes while contested and capturingTeam names the team that is capturing`
A point is captured by standing within 4 m of it for 5 s with no enemy inside 4 m; the distance is horizontal (xz only). Each held point scores 1 point/s for its holder (3 points = 3/s). A contested point does not change hands. Contested means both teams have someone inside. That a contested point scores for nobody is a default beyond owner answer 8 (default; owner may change at PLAYTEST). Capture progress resets to 0 when the capturer leaves or dies (default; owner may change at PLAYTEST). `state().points[].progress` is 0–1 (C7).
Decided part: 6 v 6, three points, capture by 4 m and 5 s, 1 point/s per held point, a contested point does not change hands (owner answer 8). The 200-point target, the tie rule, the integer score step, the xz distance and the progress reset are defaults.
- `match.test.ts › capture distance is horizontal: a player 3 m away in xz but 10 m above still captures`
- `match.test.ts › score adds 1 integer point every 60 ticks per held point`
- `match.test.ts › points[].progress runs from 0 to 1 over 300 ticks`

---

## Robot test

### BL-75 Robot test agent plays the finished game
P1 · Decided 2026-12-02; the stuck acceptance number changed from 0 to at most 1 per run (Building, commit f1dbdc9) · Owner request 2026-12-02; extends BL-49
A robot test agent (the `ai-agent` from BL-49, extended) MUST play at least 6 full matches headless: Team Deathmatch and Control at Recruit, Regular and Veteran. It calls `__game.unlockAll()` (C7) before its runs, so every gun and attachment is available. It may call `__game.grantReward(id)` (C7) so that all three rewards are covered; the report says which rewards were earned by kills and which were granted. The agent assumes `npm run dev` is running at `http://localhost:5180` and exits with a clear error if not (C14). "A round of runs" is the six-run matrix (TDM and Control at Recruit, Regular and Veteran). Metric definitions (TTK, stuck, out-of-map, console errors, spawn deaths) are in C12. Over the runs it MUST use every gun, the grenade, every attachment, all three streak rewards, reload, ADS, sprint, slide, jump, and every menu and settings screen. It MUST write a report at `reports/robot-test.md` with, per run: result, score, kills per side, average TTK per gun, K/D (per run, plus a summary row per difficulty), spawn deaths, bots stuck > 10 s (the report column was "players stuck > 10 s"; the player is not counted, C12), NaN or out-of-map positions, and browser console errors.
Decided part: the robot plays at least 6 full matches and reports the listed fields (owner request); the agent mechanics here (`grantReward`, the run matrix, the report layout) are defaults (default; owner may change at PLAYTEST).
Acceptance:
- `reports/robot-test.md` exists and has one row per run, at least 6 runs, with all the fields above.
- The runs together cover each gun, the grenade, each attachment, Echo Ping, Saltline Barrage, Wasp Drone, reload, ADS, sprint, slide, jump, and each menu and settings screen (a coverage list in the report).
- After fixes, a round of runs (the six-run matrix) shows 0 console errors, 0 NaN or out-of-map positions, at most 1 bot stuck > 10 s per run (C12 as corrected, BL-49; was 0, the 1 is Proposed 2026-12-05), and spawn deaths < 2% in every run and pooled.
- The coverage list marks each reward as earned or granted, and each screen opened (the six `screen-*` names of C14).

## Added in spec-review round 1

### BL-76 Aim down sights and field of view
P1 · Proposed · DESIGN.md §5, §7, §12 (milestone M1)
Holding right mouse MUST zoom the view. The default FOV is 90 (settings range 70–110, BL-72). ADS divides the field of view by the gun's zoom (the per-gun table is BL-78; before 2026-12-03 it was 1.25 for every gun except the Longwatch, 3×). ADS takes the gun's ADS time (BL-17, BL-18, BL-52 to BL-54). ADS is active only while `adsHeld && !sprinting && !reloading && !switching` (C4): sprint, the start of a reload and a weapon switch end ADS; a reload may be started while ADS (BL-16). `player.ads` is true from the press on when those conditions hold; spread, move speed and zoom interpolate over the gun's ADS time. An ADS press edge ends sprint (C4). The FOV setting is horizontal degrees (C3). ADS walk speed is 2.7 m/s (BL-5). (default; owner may change at PLAYTEST)
Acceptance:
- `weapons.test.ts › ADS zoom of each gun equals its BL-78 table value` (replaces "1.25 for the Kestrel and 3.0 for the Longwatch")
- `weapons.test.ts › ADS reaches full zoom after the gun's ADS time (±1 tick)`
- `weapons.test.ts › sprint ends ADS; reload start ends ADS; a fire or ADS press edge ends sprint`
- `weapons.test.ts › player.ads is true on the press when the conditions hold, and spread and move speed interpolate over the ADS time`
- `settings.test.ts › the default FOV is 90 and ADS FOV = FOV / zoom`
- Feel of the zoom: owner check at PLAYTEST.

---

## Gameplay pass (owner request 2026-12-03)

Added 2026-12-03 from the owner's requests: more realistic people, more guns, windows in some walls, a health display that shows loss and regeneration, more accurate guns, a scope, more zoom, and missiles. Every requirement here was written as **Proposed**; the status line under each heading says where it stands now (Building once built on feature/gameplay-pass, Built only after the merge), and every number stays a proposal for the owner to confirm at PLAYTEST (the owner's own request is the reason for the requirement, not for its numbers). R1–R7 stay true: sim rules (zoom, spread, recoil, guns, missiles, glass) live in `src/sim/` as plain data with seeded RNG and no clock; the health bar, scope, figure and blast picture are drawing and HUD that read state and events and never write them (BL-R4, BL-70). Original look and names only (BL-13); no gore (DESIGN.md §2). Milestone: "Gameplay pass" (after M4). All tuning numbers live in `src/sim/tuning.ts` and are pinned in `tuning.test.ts` (BL-4).

### BL-77 Health bar
P1 · Building (commits 85ebfb9, 1fe044e, 8ec19d9) · Owner request 2026-12-03 (health shown, and gaining health shown); BL-21, BL-29, BL-70
The HUD MUST show the player's health as a bar plus the number, `data-test="health-bar"` (fill) and `data-test="health-value"` (text), read from `state().player.hp` each frame (0 to 100, rounded to a whole number for the text; the fill width is hp/100, as a percentage; every fill-width test compares the NUMERIC width, `parseFloat(fill.style.width)`, with the expected percentage within 0.01, never a string such as "60.83%", so the number of decimals the HUD writes does not matter). While hp is below 35 (the bot retreat line, BL-32) the bar MUST also carry the class `health-low` (a text and class cue, not colour alone, BL-73). The bar MUST show a loss and a gain: when the value read is lower than the one read the frame before the HUD adds the class `health-damage` (and removes `health-regen`) for 0.3 s; when it is higher it adds `health-regen` while the value keeps rising and for 0.3 s after the last rise. The HUD keeps this previous value in its own memory, not in the sim. Both 0.3 s are counted from the `dtMs` that `hud.update(state, events, dtMs)` receives (milliseconds of real frame time), never from the sim tick: the HUD test calls `update` once per sim tick with `dtMs = 1000 / 60`, so 0.3 s is 18 updates (±1). A dead player shows 0. A respawn (hp 0 to 100) is not a gain: the HUD counts a gain only while the player stays alive (`alive` true in the previous read and in this one), so the respawn frame shows 100 with neither `health-damage` nor `health-regen` set.
The regeneration numbers come from `regenerate()` in `src/sim/damage.ts` and BL-21: HP rises by `HEALTH.max / ticks(HEALTH.regenFull)` = 100 / 120 = 0.8333 per tick, and only on a tick where `state.tick - lastDamageTick >= ticks(HEALTH.regenDelay)` = 240. So after a hit of 40 on tick T (hp 60): at tick T + 239 hp is still exactly 60; at T + 240 it is 60.83 (text 61, fill 60.83%); it rises 0.8333 per tick and reaches 100 after 48 regen ticks (T + 287; allow ±1 tick for float sums), not after 120. Regeneration back to full takes 2.0 s only from 1 HP; from 60 it takes 48 ticks.
Acceptance:
- `hud.test.ts › the health bar shows 100 at the start, with the fill at full width (100, +-0.01, numeric)`
- `hud.test.ts › after a hit of 40 the health value is 60, the fill is 60% wide and health-damage is set; the class is cleared after 18 updates of dtMs 1000/60 (+-1)` (the fill is checked to ±0.01, numeric)
- `hud.test.ts › 239 ticks after the hit the value is still 60 and health-regen is not set; at 240 ticks it is 61 (60.83), the fill is 60.83% wide and health-regen is set` (the fill is checked to ±0.01, numeric; BL-21: regen starts at 4.0 s = 240 ticks)
- `hud.test.ts › the value reaches 100 at 287 ticks after the hit (+-1), and health-regen is cleared 18 updates of dtMs 1000/60 (+-1) after the last rise`
- `hud.test.ts › a hit during regeneration sets health-damage and clears health-regen`
- `hud.test.ts › health under 35 sets health-low; 35 does not`
- `hud.test.ts › a dead player shows 0; after respawn (hp 0 to 100) it shows 100 with neither health-regen nor health-damage set, because the regen cue needs a rise while the player stays alive`
- `architecture.test.ts › import from src/sim only sim types, tuning, selectors and the pure read functions of progression; never step` (the existing BL-R4 import rule, in the describe "what render, ui and audio may import from sim"; it covers `src/ui/hud.ts`)

### BL-78 Aim zoom
P1 · Building (commits 524f3ee, 4e7fbbd, 76f58ad: a dead actor has zoom 1) · Owner request 2026-12-03 ("aim zoom in even more"); BL-76
The ADS zoom divisor (`ADS_ZOOM` in `tuning.ts`) MUST be raised. Proposed values, with the reason: close guns get a mild zoom so the player keeps awareness, long guns zoom a lot.

| Gun | old | new | Why |
|---|---|---|---|
| kestrel | 1.25 | 2.0 | all-round rifle, a clear red-dot-style zoom |
| hornet | 1.25 | 1.8 | close SMG, less than the rifle |
| breaker12 | 1.25 | 1.5 | shotgun is a close weapon |
| longwatch | 3 | 6 | sniper; the scope (BL-79) |
| p10 | 1.25 | 1.5 | pistol |
| harrier | — | 3.0 | marksman rifle (BL-81); scope (BL-79) |
| gannet | — | 2.0 | LMG (BL-81) |
| wren | — | 1.6 | compact SMG (BL-81) |
| petrel | — | 1.5 | launcher (BL-83) |

ADS FOV is still the FOV setting divided by the zoom (BL-76, BL-72): at FOV 90, Longwatch ADS is 15° and Kestrel 45°. The zoom interpolates over the gun's ADS time as in BL-76.
Look sensitivity while aimed (Proposed): the mouse turn per pixel is divided by the current `adsZoom` value (1 at the hip, up to the gun's `ADS_ZOOM` at full zoom), so at 6x zoom the view turns one sixth as far per pixel and the aim does not feel wild. It lives in `src/input.ts`: `InputState` gets a `zoom` field (default 1) that `runFrame` in `src/game.ts` sets every frame from `adsZoom(state, player.id)` (covered by `debug.test.ts › runFrame hands the ADS zoom to the keyboard`), and `look(dx, dy)` uses `radiansPerPixel(this.sensitivity) / this.zoom` for yaw and pitch. `input.ts` does not import `adsZoom` or the selectors (it already imports `sim/state` and `sim/tuning` for the button mask and move constants); `runFrame` passes the current zoom in; the sim and the InputFrame are unchanged (the frame still carries absolute yaw and pitch, C5). At the hip (zoom 1) BL-72's 0.1° per pixel at sensitivity 1.0 is unchanged.
Acceptance:
- `input.test.ts › with zoom 6 the same mouse move turns yaw and pitch one sixth as far as with zoom 1; with zoom 1 at sensitivity 1.0, 10 px turn 1.0°`
- `weapons.test.ts › ADS zoom of every gun equals the BL-78 table` (fails on the old 1.25 and 3 values)
- `tuning.test.ts › M1: switch, semi-auto interval, ADS zoom (BL-18, BL-24, BL-76)` (it holds the ADS_ZOOM literals: kestrel 2, hornet 1.8, breaker12 1.5, longwatch 6, p10 1.5, harrier 3, gannet 2, wren 1.6, petrel 1.5, hailstone 1.8)
- `settings.test.ts › the default FOV is 90 and ADS FOV = FOV / zoom (BL-76); at FOV 90 the Longwatch ADS FOV is 15 and the Kestrel 45 (BL-78)` (degrees)
- Feel of the zoom: owner check at PLAYTEST.

### BL-79 Scope overlay
P1 · Building (commits 85ebfb9, 1fe044e, 454eb12) · Owner request 2026-12-03 ("We need to make a scope"); BL-70, BL-76
While the player is aimed with a scoped gun, the HUD MUST draw a scope picture over the view: a dark ring that hides everything outside a circular aperture (diameter 80% of the screen height), a thin cross reticle with a centre dot and small tick marks, drawn as DOM/CSS or SVG in the HUD layer (BL-70), original look. The scoped guns are listed in `tuning.ts` as `SCOPE_GUNS`: proposed `longwatch` and `harrier` (zoom of 3 or more, BL-78). The overlay is shown only when `player.ads` is true, the weapon is in `SCOPE_GUNS` and `adsZoom(state, playerId) >= 0.95 × ADS_ZOOM[gun]` (`adsZoom` in `selectors.ts` interpolates the zoom divisor from 1 to the gun's `ADS_ZOOM` over the ADS time, so the test compares the divisor, not an angle); it hides the crosshair (BL-29) while shown and hides again when ADS ends (release, reload, sprint, switch). It is drawn from state only; it changes no aim. The 0.95 rule lives in ONE shared selector, `scopeShown(state, actorId)` in `selectors.ts` (true when `ads`, the weapon is in `SCOPE_GUNS` and `adsZoom >= 0.95 × ADS_ZOOM[gun]`); the HUD overlay and the render both call it, so they never disagree. Render hides the first-person gun model while `scopeShown` is true (the model is a group of 3 meshes once BL-100 is built; the whole group is hidden).
Acceptance:
- `hud.test.ts › the scope overlay is shown with the Longwatch at full ADS zoom (data-test="scope")`
- `hud.test.ts › the scope overlay is not shown at hip, with the Kestrel, or while adsZoom is below 0.95 x the gun's ADS_ZOOM`
- `hud.test.ts › the scope overlay hides the crosshair and both return when ADS ends`
- `hud.test.ts › a reload while aimed with the Longwatch hides the scope`
- `render.test.ts › the first-person gun model is hidden while scopeShown is true (Longwatch at full ADS zoom) and visible at the hip, with the Kestrel, and while adsZoom is below 0.95 x ADS_ZOOM`
- `selectors.test.ts › is false at the hip, false with the Kestrel, false below 0.95 x ADS_ZOOM, true at full zoom with the Longwatch` (the Harrier: `hud.test.ts › the scope overlay follows the Harrier too: shown at full zoom, hidden at adsT 0.9`)
- `tuning.test.ts › BL-79: the scoped guns are the Longwatch and the Harrier` (SCOPE_GUNS is longwatch and harrier)
- Look of the scope picture, including the aperture height (80% of the screen) and the reticle shape (no test checks them): owner check at PLAYTEST.

### BL-80 Aim accuracy
P1 · Building (commits 524f3ee; the Breaker-12 pellet test lines, commit 8ce0a15) · Owner request 2026-12-03 ("more accurate on the gun"); BL-22, BL-23, BL-17
Spread and recoil MUST be tighter. Proposed: hip spread half-angles ×0.6 (rounded), ADS share of hip spread 0.05 → 0.03, recoil kicks ×0.7 (Hornet, shotgun, sniper and pistol ×0.67: 0.30 → 0.20, 3.0 → 2.0, 2.5 → 1.7, 1.2 → 0.8), recovery rate 8 → 10°/s. The wobble numbers are the ones in the table below, which is authoritative (the ratio differs per gun, 0.6 to 0.7). Airborne spread stays 3× (BL-23).

| Gun | hip spread ° (old → new) | first-shot recoil pitch ° (old → new) | wobble ° (old → new) |
|---|---|---|---|
| kestrel | 2.5 → 1.5 | 0.40 → 0.28 | 0.06 → 0.04 |
| hornet | 3.0 → 1.8 | 0.30 → 0.20 | 0.08 → 0.05 |
| breaker12 | 4.0 → 2.4 | 3.0 → 2.0 | 0.10 → 0.07 |
| longwatch | 5.0 → 3.0 | 2.5 → 1.7 | 0.10 → 0.06 |
| p10 | 1.8 → 1.1 | 1.2 → 0.8 | 0.10 → 0.06 |

The rest of each Kestrel kick (the 10-kick pattern) is scaled by the same 0.7 on both axes, so the pattern keeps its shape. Yaw kicks (in `tuning.ts` as `[yaw, pitch]`, degrees, positive yaw = left): Kestrel yaw 0, 0.05, −0.05, 0.1, 0.15, 0.1, −0.1, −0.2, −0.15, 0.1 becomes 0, 0.035, −0.035, 0.07, 0.105, 0.07, −0.07, −0.14, −0.105, 0.07; its pitch 0.40, 0.40, 0.38, 0.36, 0.34, 0.32, 0.30, 0.30, 0.28, 0.28 becomes 0.28, 0.28, 0.266, 0.252, 0.238, 0.224, 0.21, 0.21, 0.196, 0.196. Hornet yaw kick 0.03 becomes 0.02 (×0.67, with its pitch 0.30 → 0.20). The Breaker-12, Longwatch and P-10 have yaw 0 and stay 0. The shotgun pellet cone (full angle 6°, BL-53) is NOT changed. Decision on the Breaker-12 hip spread: the hip spread half-angle (2.4°) offsets the aim line of the whole shot once per shot, and the 8 pellets then scatter (BL-53; proposed 2026-12-05 in the gameplay pass: before this task (c6ecd01) the Breaker-12 row only carried `pellets: 8` and the sim fired one ray per shot; the pellet cone is built in this branch) inside the unchanged 6° cone around that line, so a hip shot's pellets lie within 2.4° + 3° = 5.4° of the crosshair; in ADS the offset is 3% of 2.4° = 0.072°. The BL-53 kill-rate test is taken in ADS, where the offset is only 0.072° (the old ADS offset was 0.2°), so it still holds with the cone untouched; the BL-17 and BL-18 kill times (taken at the body centre) are unchanged: four close Kestrel hits still kill in 15 ticks (±1). Bots use the same gun model (C9), so their shots tighten too: the BL-39 tests (a Regular bot's hit rate at 20 m stays between 5% and 95%, and Recruit misses more than Veteran) MUST still pass. Before changing any spread, record the current hit rates of the `bots.test.ts` BL-39 setup (`hitRate('regular', seed)` for seeds 1, 2 and 3, and the Recruit and Veteran sums for seeds 1 to 4) in the task report, and compare after the change. If the 5–95% band or Recruit < Veteran fails, the fix is to the bot aim error (BL-37), never to the band.
Acceptance:
- `weapons.test.ts › the hip spread half-angle of each gun equals the BL-80 table` (fails on the old 2.5 for the Kestrel)
- `weapons.test.ts › Kestrel first-shot recoil pitch is at most 0.3 degrees and the 10-shot pattern (yaw and pitch) is 0.7 x the old pattern`
- (Replaced by the next two lines: the old one-ray test took the first `hit` event and tested the offsets of 2.4° and 0.07°; with pellets the first hit is a pellet, up to 3° further out, so BL-53's change rewrote it.)
- `weapons.test.ts › Breaker-12 aim-line offset is within 2.4 degrees hip and 0.072 degrees ADS when the pellet cone is zero` (replaces the line above: the offset is tested with the cone set to 0, so every pellet lies on the offset aim line; the shot's yaw and pitch are computed by `aimLineAngles(a, draws)` and the cone is a constant, so the test reaches both through the seams of BL-53 ("Seams for the tests"): for many seeded pairs of draws it sets the actor hip (`adsT` 0) or ADS (`adsT` 1), calls `aimLineAngles(a, [u1, u2])` and then `pelletDirections(yaw, pitch, 0, draws)`, and checks that each returned direction is at most 2.4° + 1e-9 (hip) or 0.072° + 1e-9 (ADS) from the direction of `(a.aimYaw, a.aimPitch)`; `shoot()` uses the same two functions with the real cone)
- `weapons.test.ts › Breaker-12 pellets lie within 2.4 + 3 degrees of the crosshair hip and 0.072 + 3 degrees ADS`
- `weapons.test.ts › ADS spread is 3% of hip spread` (BL-23's under-10% line still holds)
- `weapons.test.ts › 4 body hits at 5 m kill in 15 ticks (+-1)` (BL-17, unchanged; the Kestrel test)
- `bots.test.ts › over 200 seeded shots at a standing target at 20 m, aimed at its body centre, Regular hit rate is between 5% and 95%` (BL-39, unchanged)
- `bots.test.ts › Recruit misses more than Veteran over 200 seeded shots in the same setup` (BL-39, unchanged)
- `tuning.test.ts › M1 builder-proposed defaults: spread, recoil, feedback (BL-22, BL-23, BL-25 to BL-29)` (it holds the BL-80 literals: spread, ADS share, recoil kicks including the Hornet's 0.02 yaw, wobble and recovery rate)
- Feel: owner check at PLAYTEST (owner answer 17).

### BL-81 New guns: Harrier, Gannet, Wren
P1 · Building (commits 6a97da0, 1cc85ca) · Owner request 2026-12-03 ("more different types of guns"); BL-17, BL-52 to BL-54
Three new hitscan guns, original names and numbers, in the same form as the existing five. Falloff is linear (BL-19), zones follow BL-20, ids go in C10, each fires and reloads by BL-16. Primaries only (the secondary stays the P-10).

| Gun | Role | Damage near → far | Range near → far | RPM (ticks) | Mag | Reload | ADS | Zoom | Hip spread ° | First recoil pitch ° | Wobble ° |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `harrier` "Harrier" | marksman rifle, scoped | 48 → 40 | 30 → 60 m | 300 (12) | 15 | 2.4 s | 0.30 s | 3.0 | 2.2 | 0.50 | 0.05 |
| `gannet` "Gannet" | light machine gun, big mag, slow to aim | 28 → 21 | 20 → 40 m | 500 (7) | 60 | 4.2 s | 0.35 s | 2.0 | 2.8 | 0.20 | 0.05 |
| `wren` "Wren" | compact SMG, quickest to aim, a little harder-hitting and longer reach than the Hornet, slower fire and a smaller magazine | 26 → 16 | 15 → 30 m | 620 (6) | 20 | 1.6 s | 0.12 s | 1.6 | 1.6 | 0.18 | 0.04 |

Kill rules (close = 5 m; setup of every kill-time test: ADS fully raised before the first shot, the aim line at y 1.2 m above the target's feet, which is inside the body zone, 0.9 to 1.55 m standing, BL-20; not at the box centre 0.9 m, where `zoneAtHeight` counts anything under 0.9 m as limb ×0.85 and about half the shots would be limb hits; within ±1 tick): Harrier 3 body hits kill (48 × 3), head ×1.5 = 72, 2 head hits kill, 24 ticks (400 ms) for 3 body hits; Gannet 4 body hits kill (28 × 4 = 112) in 21 ticks (350 ms); Wren 4 body hits kill (26 × 4 = 104) in 18 ticks (300 ms). Why these roles: the Harrier fills the gap between the Kestrel and the Longwatch, the Gannet trades aim speed for a 60-round magazine, and the Wren is quicker to aim than the Hornet (0.12 s against 0.18 s) and holds its damage a little longer (26 → 16 over 15 → 30 m, against the Hornet's 25 → 16 over 12 → 25 m), but fires slower (620 against 900 RPM) and empties a smaller magazine (20 against 32). The two new rifles are slower to kill than the Kestrel (250 ms, 15 ticks, BL-17) on purpose.
Tuning rows the new guns need, all in `tuning.ts` and pinned in `tuning.test.ts` (BL-4), so that no lookup of `GUNS`, `RECOIL.guns`, `SPREAD.hipDeg` or `ADS_ZOOM` by gun id returns nothing:
- `GUNS` rows from the table above. The Petrel row is in BL-83.
- `ADS_ZOOM` rows (BL-78) and `SPREAD.hipDeg` rows from the table: harrier 2.2, gannet 2.8, wren 1.6, petrel 1.0 (BL-80's ×0.6 applies only to the five old guns; the new rows are already final).
- `RECOIL.guns` rows with a one-entry pattern like the Hornet's: harrier `[[0, 0.50]]` wobble 0.05; gannet `[[0, 0.20]]` wobble 0.05; wren `[[0, 0.18]]` wobble 0.04; petrel `[[0, 2.0]]` wobble 0.06 (the Petrel's recoil is a proposal of its own, not in the owner's request).
- Extended mag (C11, +50% rounded down): Harrier 22, Gannet 90, Wren 30. The Petrel takes no attachment.
- Fire mode follows `tuning.ts`: `rpm > 0` is hold-to-fire at `round(3600 / rpm)` ticks (the Longwatch is held at 80 ticks), and only `rpm 0` (the P-10) is one shot per press (BL-16, BL-18, BL-53 say nothing else). So the Harrier at 300 RPM is not semi-auto: holding fire repeats every 12 ticks, as the Longwatch does every 80.
Display names for the kill feed (BL-46; a `GUN_NAMES` record in `tuning.ts`, read by the HUD kill feed only, the ammo line shows no gun name, pinned in `tuning.test.ts`; `GUN_NAMES` is added by this branch, so the five old names are listed here as short forms of DESIGN.md §7):

| id | display name |
|---|---|
| `kestrel` | Kestrel |
| `hornet` | Hornet |
| `breaker12` | Breaker-12 |
| `longwatch` | Longwatch |
| `p10` | P-10 |
| `harrier` | Harrier |
| `gannet` | Gannet |
| `wren` | Wren |
| `petrel` | Petrel |

Scope of this task: the new guns have no first-person model of their own. Before this branch there was no first-person gun at all; `src/render/viewgun.ts` is new and draws one plain dark block for every gun, with no skin tint yet (the tint is BL-57, M4, not built in this branch). Superseded for the model by BL-100 (a model per class) once BL-100 is built; the sound sentence is unchanged. There is no audio module in `src/` yet: sound is BL-69 (M5, not built), and when it runs the Harrier, Gannet, Wren, Petrel and Hailstone (BL-89) shots use the shot sound and the Petrel blast uses the explosion sound, with no new sound asset added by this task.
Acceptance (every reload-time check below starts the reload with the R key on a part-full magazine, as BL-83 does, because the human player's emptied magazine refills at once, BL-16):
- `weapons.test.ts › Harrier: 3 body hits at 5 m kill (48 x 3 = 144 in 24 ticks, +-1), 2 do not (96); 2 head hits kill (72 x 2 = 144); body shots aim at y 1.2 m, head shots at y 1.7 m, ADS fully raised on the first shot; 12 ticks between shots; mag 15, reload 2.4 s, ADS 0.30 s`
- `weapons.test.ts › Gannet: 4 body hits at 5 m (aim y 1.2 m, ADS fully raised on the first shot) kill (28 x 4 = 112) in 21 ticks (+-1), 3 do not (84); mag 60, reload 4.2 s, ADS 0.35 s`
- `weapons.test.ts › Wren: 4 body hits at 5 m (aim y 1.2 m, ADS fully raised on the first shot) kill (26 x 4 = 104) in 18 ticks (+-1), 3 do not (78); mag 20, reload 1.6 s, ADS 0.12 s`
- `weapons.test.ts › damage falloff of Harrier, Gannet and Wren is 48/40, 28/21 and 26/16 at the near and far ranges and flat beyond`
- `tuning.test.ts › the GUNS rows of harrier, gannet and wren equal the BL-81 table literals`
- `tuning.test.ts › harrier, gannet, wren and petrel each have a GUNS, ADS_ZOOM, SPREAD.hipDeg and RECOIL.guns row, with the recoil and spread literals` (the literals above)
- `weapons.test.ts › holding fire with the Harrier fires every 12 ticks; Extended mag gives Harrier 22, Gannet 90, Wren 30`
- `content.test.ts › no banned name (C13) in the new gun names: Harrier, Gannet, Wren, Petrel and Hailstone` (the Hailstone was added by BL-89)
- `tuning.test.ts › GUN_NAMES has a display name for each of the ten gun ids, with the new ones Harrier, Gannet, Wren, Petrel and Hailstone`
- `hud.test.ts › the kill feed line of a kill with each new gun shows its display name` (the format is BL-46: `killer ▸ victim [Gun name]`)
- (not built: M5; BL-69, no audio module or test exists in this branch) `audio.test.ts › the shot events of harrier, gannet, wren and petrel play the existing shot sound, and a petrel explosion event plays the existing explosion sound`
- Feel and balance: owner check at PLAYTEST.

### BL-82 Loadout for the new guns
P2 · Decided 2026-12-03 (owner yes: new guns in the start kit) for this rule only; numbers stay Proposed in BL-81, BL-83, BL-84 · BL-81, BL-83; BL-57, BL-65
The loadout screen MUST list the new guns (`loadout-primary-harrier`, `-gannet`, `-wren`, `-petrel`, and from BL-89 `-hailstone`, C14). The new guns are available from the start (start kit): `loadout-primary-harrier`, `-gannet`, `-wren`, `-petrel` and `-hailstone` are always offered, and no level unlocks them. The DEFAULT selected loadout is Kestrel, Hornet (second main gun, BL-90) and P-10 (BL-57); its Red dot part is not built in this branch (the default has no attachment: `DEFAULT_LOADOUT` in `src/game.ts` and the actor attachment in `state.ts` are null). Proposed 2026-12-05 (BL-91): the Bodyguard block of the loadout screen offers the hitscan guns of this start kit (not the Petrel) and defaults to the Kestrel and the P-10. There are still 19 unlock items for 19 levels, as in BL-65 (the four colour skins stay). `unlockAll` (C7) unlocks them. These parts are the owner's yes and stay Decided: the start-kit rule (the four guns, and the Hailstone added by BL-89, are offered from the first match, no level unlocks them), the default loadout (Kestrel and P-10 before BL-90 added the Hornet in slot 2), and the 19 items for 19 levels.
Proposed, because the owner did not give them: attachments fit the three new hitscan primaries as for the other primaries (BL-56) except that there is no Red dot on the Harrier, a scoped gun like the Longwatch; the Petrel takes no attachment; bots use the three new hitscan guns and never the Petrel or the Hailstone (BL-31, BL-89). When the player has picked Red dot and then selects a primary that does not take it (the Harrier, the Longwatch) or takes no attachment (the Petrel), the attachment pick resets to `none`; selecting a gun that accepts it does not change the pick.
Acceptance:
- (not built: M4; there is no progression module in this branch) `progression.test.ts › the 19 items still match the C10 table (BL-65, unchanged by the new guns)`
- `progression.test.ts` or `ui.test.ts › the new guns, the Petrel and the Hailstone included, are selectable at level 1 without any unlock`
- (not built: M4; no progression module) `progression.test.ts › Red dot is rejected on the Longwatch and the Harrier; the Petrel takes no attachment` (Proposed rule)
- (not built: M4; no progression module) `progression.test.ts › with Red dot picked, selecting the Harrier (or the Petrel) resets the attachment to none; selecting the Wren keeps Red dot`
- `bots.test.ts › across seeds the bots use harrier, gannet and wren and never petrel` (Proposed rule)

### BL-83 Petrel missile launcher
P1 · Building (commits d6d20c3, 122727d) · Owner request 2026-12-03 ("fire missiles"); BL-15, BL-16, BL-R2, BL-R5, BL-R6
`petrel` is a primary gun that fires a missile instead of a ray. A missile is a plain-data projectile in `state().projectiles` with `kind: 'missile'`, numeric `id`, `ownerId`, `pos`, `vel` and `fuseTicks` (C7), moved by the sim each tick: no Three.js, no clock, no `Math.random` (the only random input is the launch spread from the gun RNG, R2). Proposed numbers: speed 30 m/s (0.5 m per tick), no gravity, fuse 300 ticks (5 s). Timing, exactly: the missile is created in the launch tick (call it tick L) at the muzzle point (eye plus 0.5 m forward) with `fuseTicks` 300, and it first moves in the NEXT tick, L + 1. In every tick from L + 1 the sim moves it one segment of 0.5 m, tests that segment, and then lowers `fuseTicks` by 1; it explodes in the tick in which `fuseTicks` reaches 0, which is tick L + 300 (after 300 moves, 150 m of flight at most). So the state after tick L shows the muzzle position and fuseTicks 300, after tick L + 1 it shows 0.5 m of flight and 299, and after tick L + 299 it shows 1. The missile flies along the aim ray with the hip or ADS spread of the gun (hip 1.0°). Its `GUNS` row (BL-81 lists the other tuning rows) is: damageNear 200, damageFar 0, rangeNear 0, rangeFar 7 (the blast falloff of BL-84, so `missiles.ts` calls the shared `blast()` of `src/sim/damage.ts`, which computes `damage × (1 − d / radius)`), rpm 18, mag 2, reload 3.0 s, ads 0.35 s, and an optional `missile: true` flag like `pellets`, so that loops over the hitscan guns skip it; the missile speed, fuse, self-damage scale and 0.1 m back-off are in a `MISSILE` constant beside `FRAG`. Zoom 1.5 (BL-78). Fire interval is 200 ticks (rpm 18) for everyone, so the instant refill of BL-16 (human player only) does not let the Petrel fire faster than once per 200 ticks; the empty-magazine refill still happens. Bots never carry the Petrel (BL-82). Each tick the missile moves along a segment and that segment (not just its end point) is tested with the slab ray in `solid` mode (BL-15, BL-86), so it cannot tunnel through a thin wall (BL-8). The first segment (tick L + 1) is tested from the eye, not from the muzzle point: it runs from the eye through the muzzle point to the missile's first position, so a wall less than 0.5 m in front of the eye is hit and not skipped. A ray that starts inside a box makes the missile explode in tick L + 1, at its start point (the eye). The missile explodes (BL-84) on the first of: a solid box of any material, glass included; the ground (the plane y = bounds.min.y, C8); the box of a living actor who is not on the owner's team (dead actors are skipped, as `traceShot` skips them for bullets); its fuse reaching 0 (tick L + 300); or leaving the map bounds (it explodes at the last position inside). It passes through the owner's team (as bullets do, BL-15, BL-45). A launch emits a `shot` event (weapon `petrel`, unsuppressed); no attachment fits.
Drawing: a missile in flight is drawn by render from `state().projectiles` (kind `missile`) as a small dark cylinder with a short tail (a thin cone or streak behind it), original look (BL-13), pointing along its `vel`; it is removed when the projectile leaves the list. Render only reads state and writes nothing. Its blast is drawn from the `explosion` event as BL-84 describes, the same blast picture as any other explosion event.
Acceptance:
- `weapons.test.ts › a Petrel shot adds one projectile of kind missile with a numeric id, ownerId and fuseTicks 300 to state in the launch tick, at the muzzle point`
- `weapons.test.ts › the missile first moves in the tick after the launch: 0.5 m per tick along the aim line, fuseTicks 299 after tick L + 1`
- `render.test.ts › a projectile of kind missile in state adds one missile figure (a cylinder with a tail) at its position, removed when the projectile is gone`
- `weapons.test.ts › a missile explodes on a wall, on the ground and on glass at the first contact, and not before`
- `weapons.test.ts › a missile explodes on a living enemy actor's box, and passes through a teammate and through a dead enemy's box`
- `weapons.test.ts › a missile at 30 m/s does not pass through a 0.3 m glass or wall box`
- `weapons.test.ts › a Petrel fired with a wall 0.3 m in front of the eye explodes at that wall in tick L + 1 (the first segment is tested from the eye); one fired from inside a box explodes in tick L + 1 at the eye`
- `weapons.test.ts › on a synthetic test map with no boxes and bounds larger than 150 m (for example 400 × 12 × 60), a missile is still in state after tick L + 299 (fuseTicks 1) and explodes in tick L + 300 (explosion event with tick L + 300)` (Saltworks cannot run this test: it is 80 × 60 × 12 m, so 0.5 m per tick leaves the bounds or hits a box within about 160 ticks)
- `weapons.test.ts › on Saltworks a missile that leaves the map bounds explodes at the last position inside them`
- `weapons.test.ts › Petrel fire interval is 200 ticks even after the instant refill; mag 2, reload 3.0 s (the R key on a part-full magazine still takes 3.0 s, BL-16)`
- `state.test.ts › a missile in state survives a JSON round trip and has no function or class instance`
- `determinism.test.ts › the same seed and inputs with Petrel shots give equal states after 1800 ticks`
- No new architecture test: the missile code lives under `src/sim` and is covered by the existing scans in `architecture.test.ts`: `no file under src/sim imports three, or uses document or window`, `no Math.random under src/sim` and `no Date.now or performance.now under src/sim` (describe "sim/ is pure (BL-3, BL-R1 to BL-R3)")

### BL-84 Missile blast
P1 · Building (commits 721fd9a, d6d20c3, 122727d, f63e09d; the spawn shield paragraph, commit f157e30) · Owner request 2026-12-03 ("Missiles blow up a lot of people in one go"); BL-55, BL-60, BL-45
One blast MUST damage every actor inside its radius, so several people die at once. The sim's `blast()` in `src/sim/damage.ts` is the one explosion rule, built generic so that the frag grenade (BL-55) and the Barrage shell (BL-60), neither built in this branch (M4), can reuse it; this branch calls it for the missile only. It implements: linear falloff from the centre to 0 at the radius, line of sight tested to the target's box centre with a sight ray (glass does not block it, BL-86), one `hit` event per damaged actor with no zone, one `kill` event per death, credit to the owner, no friendly fire, self-damage on. It does not need a new rule; it changes only the numbers and the self-damage scale. Distance (spec-review decision 2026-12-03, still Proposed like the rest of BL-84): the blast radius is measured in 3D (x, y and z) from the blast centre to the target's BOX CENTRE, the same point the line-of-sight check uses (feet plus half the box height: 0.9 m up for a standing box, 0.6 m for a crouching one). It is not measured to the feet, the nearest face or the eye. Proposed numbers on that measure: damage 200 at distance 0 falling linearly to 0 at 7 m, `damage(d) = 200 × (1 − d / 7)` (the frag is 150 to 0 at 6 m, the shell 120 to 0 at 5 m). So 100 at 3.5 m: an actor whose box centre is 3.5 m or less from the blast centre is killed from full health (100 hp, a kill at hp ≤ 0, BL-20), one at 3.6 m takes 97 and survives with 3 hp, and one 5 m centre to centre takes 57 (200 × 2/7 = 57.1). The owner takes 50% of that damage (at 3 m centre to centre the missile would do 114, so it would kill its owner; 50% gives 57; the owner takes at most 100, at distance 0). The blast centre is the impact point moved 0.1 m back along the missile's path, so a wall hit does not put the centre inside the wall. The sim emits one `explosion` event (actorId = the owner, weapon `petrel`, pos = the centre, C6). The picture is a short expanding translucent flash (one growing sphere, `src/render/effects.ts`; no ring) drawn by render from the `explosion` event (the missile in flight is drawn by BL-83), with no debris, no blood, no dismemberment (DESIGN.md §2). The kill feed shows the line of BL-46 (`killer ▸ victim [Petrel]`, the weapon from the `kill` event). The missile blast does not destroy or move any wall (BL-14).
Acceptance:
- `damage.test.ts › three enemies whose box centres are within 2 m of the blast centre (at least 142 damage each: 200 × (1 − 2/7) = 142.86 at 2 m) all die in the same tick: one explosion event, three hit and three kill events, credit to the owner`
- `damage.test.ts › an enemy whose box centre is 8 m from the blast centre takes no damage; one whose box centre is 5 m away takes 57 (±1)`
- `damage.test.ts › measured from the blast centre to the box centre in 3D: damage is 200 at 0 m, 100 at 3.5 m, 0 at 7 m, linear between; an actor with its box centre 3.4 m away dies from full health (103 damage) and one 3.6 m away survives with 3 hp (97 damage); the same horizontal gap with the actor 0.9 m higher or lower counts the vertical part`
- `damage.test.ts › a solid wall between the blast and an actor blocks the damage; a glass pane does not`
- `damage.test.ts › a teammate takes no damage; the owner takes 50%`
- `damage.test.ts › a missile kill credits the owner (kill, XP, streak count) and the kill event has weapon petrel and no zone` (kill and team score today; the XP and streak count parts run from M4, BL-64, BL-58; the test body checks the kill count and the team score only)
- `events.test.ts › a missile blast emits one explosion event (weapon petrel) and one hit per damaged actor`
- `render.test.ts › an explosion event with weapon petrel adds a blast effect that is removed by itself after its time; no gore parts exist` (the effect reads the event, writes no state)
- Look of the blast: owner check at PLAYTEST.
Spawn shield (proposed 2026-12-05, BL-43, BL-44): `blast()` MUST skip an actor that is protected (`state.tick < protectedUntil`): no damage, no `hit`, no `kill`, no damage-log entry. An unprotected actor in the same blast is damaged as before, and the missile still explodes when it reaches a protected actor's box (the missile test of BL-83 is unchanged; only the damage is skipped).
- `damage.test.ts › a blast skips a protected actor and damages an unprotected one in the same blast`
- `missiles.test.ts › a missile still bursts at a shielded actor's box and deals it no damage`

### BL-85 Glass boxes in the map
P1 · Building (commits 4a08faf; glass colour changed by BL-102 (Building)) · Owner request 2026-12-03 ("windows so you can see through the walls, but not with all the walls"); BL-9, BL-10
The map schema (C8) MUST have a see-through box kind: `"glass"` is added to the `materials` enum, so a glass box is a normal box with `material: "glass"`. A glass box is SOLID for movement and collision (BL-8: "every box is solid whatever its material" stays true, so players, bots, grenades and missiles cannot pass), and it does not break. It is transparent only for sight and bullets (BL-86). `map.ts` validates every box material against the map file's own `materials` list (`maps/saltworks.json` line 4), not against a list in code, so the file must list `"glass"` (BL-87 adds it) or `validateMap` rejects the first window. Render MUST draw it translucent so the wall behind shows, with the same bounds as its collision box (BL-9 one-visual-per-box; BL-88 makes that one instance per box). Before this branch `src/render/scene.ts` had no glass colour (`MATERIAL_COLORS` had five entries, and an unknown material drew magenta), so BL-85 added a glass colour there, now glass `0xbfeeea` (BL-102; it was `0xa6d6cf`, a pale blue-green), and gives the glass material `transparent: true`, `opacity: 0.3`, `side: DoubleSide` and `depthWrite: false`. It makes no sound by material in v1.
Acceptance:
- `map.test.ts › a map with a glass box parses; an unknown material is still rejected; a box whose material is missing from the map's own materials list is rejected` (the file `maps/saltworks.json` lists glass)
- `map.test.ts › the player cannot walk or slide into a glass box` (collision, BL-8)
- `map.test.ts › a glass box has one visual (one instance, BL-88) with matching bounds, drawn with the glass colour `LOOK.palette.glass` (0xbfeeea, BL-102), transparent on and opacity 0.3` (the test reads the colour from `LOOK.palette.glass` and no longer writes it as a literal)
- `render.test.ts › the glass material is transparent, double-sided and does not write depth`
- `map.test.ts › collision boxes equal the committed snapshot maps/saltworks.boxes.json` (BL-9; the snapshot is updated in the same commit as the windows, BL-87)

### BL-86 Glass: sight, bullets, missiles, blast, hearing, navigation
P1 · Building (commits 95169f5, ffaf342) · Owner request 2026-12-03; BL-15, BL-34, BL-35, BL-44, BL-84
Rules per topic, so an engineer needs no guess. Reason for the main choice: if a bot could see an enemy through a window but its bullets stopped at the glass, it would waste ammo and glass would feel like a cheat in one direction; if both pass, it is fair and players can shoot through windows.
- Sight rays (BL-34 bot sight, BL-44 "can see" for the spawn rule) and **bullet rays** (BL-15, including the Longwatch; the drone, BL-61, is not built in this branch and will follow the same rule; the Breaker-12 pellets, BL-53, were not built before this task (c6ecd01); they follow it: each pellet is a sight ray) treat a glass box as not there: they continue to what is behind it. A bullet through glass makes no `hit` event on the glass and no bullet hole (BL-28). Falloff counts the full distance.
- **Missiles and grenades** do NOT pass: both explode or bounce on glass (it is solid, BL-85). A blast (BL-55, BL-60, BL-84) is NOT stopped by glass: its line-of-sight ray to the target's box centre uses the sight rule above.
- **Hearing** (BL-35) is by distance only and is unchanged: glass neither blocks nor muffles a shot. (There are no footstep sounds in v1.)
- **Navigation and spawns:** the snap rule and spawn-to-waypoint checks of C8 use the **solid** ray (every box blocks, glass included), because a bot cannot walk through glass. Waypoint edges MUST NOT cross a glass box.
- **Cover points** (BL-38): a glass box gives no cover. One rule, from any side: no cover point is within 1.5 m of any glass box, measured as the horizontal (xz) distance from the point to the footprint of the box (cover points lie on the floor, the glass is above y 1.0). The glass check counts only glass boxes whose y range overlaps the cover point's y to y + 2.4 (BL-92); on a single-level map such as Saltworks this is the same as before. The committed map has one point that breaks it; BL-87 moves it.
- Two ray modes exist in the one ray code: `sight` (glass transparent) and `solid` (every box blocks). BL-15's "same ray code" holds: the mode is an argument. `sight`: bullets, drone shots, bot sight, the spawn "can see" rule, blast line of sight. `solid`: missiles, grenades, the Barrage aim ray (BL-60), the snap and spawn-to-waypoint checks and the cover and capture point checks of C8.
Acceptance:
- `raycast.test.ts › a ray in sight mode passes through a glass box and hits the wall behind; in solid mode the glass is hit; a solid box stops both`
- `weapons.test.ts › a bullet fired through a window damages the enemy behind it, with falloff from the full distance and no hit event or hole on the glass`
- `bots.test.ts › a bot sees an enemy through a glass pane and does not see one behind the wall beside it`
- `bots.test.ts › a bot's A* snap and spawn-to-waypoint checks use the solid ray: a waypoint seen only through glass is not snapped to`
- `damage.test.ts › a missile blast damages an actor seen through glass` (built; the grenade half of the rule is (M4), an `it.todo` entry at `damage.test.ts` "a grenade damages an actor seen through glass"; the missile stopping at the glass is tested in `weapons.test.ts`, BL-83)
- (M4; only an `it.todo` entry exists, `weapons.test.ts` "a grenade bounces off a glass box": the grenade is not built) `weapons.test.ts › a grenade bounces off a glass box`
- `match.test.ts › the spawn rule counts an enemy who sees a spawn through glass as seeing it` (BL-44)
- `map.test.ts › every edge is walkable: clear at knee height and at eye height` (the existing test, y 0.4 and 1.65 with the solid ray `segmentClear`, so an edge that crosses a glass box fails it at eye height; no separate 3D test at y 0, because waypoints and cover points lie on the floor and a window starts at y 1.0)
- `map.test.ts › no cover point is within 1.5 m of a glass box, measured as the xz distance from the point to the box footprint, on any side` (one test runs on every bundled map; only glass boxes whose y range overlaps the cover point's y to y + 2.4 count)
- (it.todo only) (M4: the Barrage is not built, so only an `it.todo` entry exists) `streaks.test.ts › aiming the Barrage at a window marks the glass pane (BL-60, BL-86, M4 killstreaks)` (BL-60; the ray modes themselves are tested in `streaks.test.ts › ray modes: the solid ray stops at a glass pane before the wall behind it, the sight ray does not`)
- `bots.test.ts › hearShot goes by distance only: a glass box and a concrete box between shot and bot change nothing` (a second entry, `it.todo`, waits for the day hearShot looks at the map; the rule holds today because hearing reads distance only)

### BL-87 Windows in Saltworks
P2 · Building (commits 4a08faf) · Owner request 2026-12-03 ("but not with all the walls"); BL-10, BL-85
`maps/saltworks.json` MUST list `"glass"` in its own `materials` array (line 4, before this branch `["concrete","metal","wood","water","container"]`; `validateMap` checks each box against that list, BL-85) and MUST get exactly 8 windows, all in the walls of the middle-lane warehouse (the current boxes 14, 15, 16, 17, 18, 19, 20 and 21), one window per wall. Of the 25 wall-like boxes (the 4 perimeter walls, the 3 lane walls 11 to 13, the 8 warehouse walls, the 10 walls 51 to 60) 8 get a window, so most walls stay solid; the perimeter, the lane walls, the walls 51 to 60, the containers and the low cover boxes get none. A window is a glass box 3.0 m wide, 1.4 m high with its sill 1.0 m above the floor (y 1.0 to 2.4), the full thickness of the wall, centred on the wall: boxes 14 and 16 at x 30 to 33, boxes 15 and 17 at x 47 to 50, boxes 18 and 20 at z 20.5 to 23.5, boxes 19 and 21 at z 36.5 to 39.5. The wall is rebuilt as 5 boxes (glass, below the sill, above the header, and the two sides) that together fill exactly the old wall volume, so movement and collision are unchanged. The golden snapshot `maps/saltworks.boxes.json` is updated in the same commit (the ids after the first window shift). Count: 8 windows add 32 boxes (8 walls become 40), so 61 + 32 = 93 boxes. The window coordinates above are pinned: the builder has no latitude to move a window, so the cover-point check below stays exact.
Cover points (BL-86 rule: none within 1.5 m of a glass box, xz distance to the box footprint). Checked against all 8 windows (14: x 30–33, z 16–17; 16: x 30–33, z 43–44; 15: x 47–50, z 16–17; 17: x 47–50, z 43–44; 18: x 26–27, z 20.5–23.5; 19: x 26–27, z 36.5–39.5; 20: x 53–54, z 20.5–23.5; 21: x 53–54, z 36.5–39.5), exactly one of the 18 cover points in `maps/saltworks.json` breaks the rule:
- `{25, 0, 22}` is 1.0 m from window 18 (x 26–27). It moves to `{24, 0, 22}` (2.0 m from it; the rule 26 − 1.5 needs x ≤ 24.5). Nothing else changes: waypoints 27 `{22, 0, 22}` and 100 `{21.5, 0, 22}` stay, and no edge or waypoint stores a cover point (cover points snap to the nearest waypoint with a `solid` clear line, C8), so no edge changes; the line to waypoint 27 is clear (no box between x 22 and 24 at z 22).
- The other 17 are 5.8 m or more from every window (the nearest is `{36, 0, 22}`, 5.8 m from window 14), so they stay.
No waypoint edge crosses a glass box: every edge is already clear at knee height (y 0.4) and eye height (y 1.65) with the solid ray (the existing map test `every edge is walkable: clear at knee height and at eye height`, which uses `segmentClear`, where glass blocks), and each window lies inside an existing wall volume, so no edge passes through one.
Acceptance:
- `map.test.ts › saltworks.json lists glass in its materials and passes validateMap`
- `map.test.ts › saltworks has exactly 8 glass boxes, each 3.0 × 1.4 m with its bottom at y 1.0, all inside the warehouse walls (x 26 to 54, z 16 to 44)`
- `map.test.ts › glass boxes are under 15% of all boxes, and the perimeter, lane, 51-to-60 wall and container boxes have none`
- `map.test.ts › the union volume of the boxes of each windowed wall equals the old wall volume` (collision unchanged)
- `map.test.ts › every spawn and waypoint is still reachable from every other along the edges` (BL-10, unchanged)
- `map.test.ts › minimums of C8 still hold` (6 spawns per team, 30 waypoints, 12 cover points, 3 capture points)
- `map.test.ts › the cover points are unchanged except {25,0,22}, which is now {24,0,22}, and none is within 1.5 m of a glass box` (BL-86)
- `map.test.ts › every cover point and every capture point has a waypoint with a clear solid line (glass blocks it)` (C8, unchanged test, now with glass in the map)
- Lane and window feel: owner check at PLAYTEST.

### BL-88 Humanoid people
P1 · Building (commits e400574, e89d24f, cfda3b2, be95a95: a crouching figure leans forward); construction, crouch, team-colour area and class table superseded by BL-98 and BL-99 (Building); draw-call tally changed by BL-102 (Building) · Owner request 2026-12-03 ("Make the people more realistic"); BL-20, BL-40, BL-41, BL-73
Built in the commits above: the first figure (9 meshes, six gun classes). BL-98 and BL-99 replace the construction and the class table; they are built in the code (status Proposed until the owner gates are passed), so the code is now the BL-98 figure with the BL-99 class table, not this one.
Bots, and the player's team seen from the camera, MUST be drawn as a humanoid figure instead of a body box plus a gun box: a humanoid figure with the construction, parts, sizes and mesh budget of BL-98 (8 meshes per figure; the arms hold the gun and only sway, there is no opposite-phase arm swing; the shoulders are at most 0.42 m wide) (original low-poly design, BL-13; no scan, no copied model, no skin or face: the head is a helmet, so there is no skin colour question). This is **drawing only**: the hit box and the hit zones of C3 and BL-20 stay exactly as they are and no file under `src/sim/` changes for BL-98 to BL-100 (the only `src/sim` changes in this task are BL-101's). To keep what is seen equal to what is hit, the figure fits the box (standing; a walking or sprinting figure's legs may leave it by the stride, BL-98; crouched, the leaning upper body may pass the box face by up to 0.12 m and sprinting by up to 0.05 m, BL-98; standing and walking, the gloves may pass the box face by up to 0.05 m at the gun; drawing only, the hit box is unchanged): standing it is 1.8 m tall and no wider than the box, 0.6 m (`BODY.width`; the gun may extend up to 0.5 m forward of the box); the helmet sits in the head zone (top 0.25 m), the torso and arms in the body zone, the legs in the limb zone (bottom 0.9 m); crouching the figure is 1.2 m tall, drawn with both knees bent, the legs at full length, and the torso leaning forward (BL-98). Team colour (BL-73 tokens: Meridian blue-grey, Ashfall orange) is on the vest and the sleeves; trousers, boots, helmet, gear and gun stay neutral. The gun shown matches the actor's weapon class (rifle, SMG, shotgun, marksman, sniper, LMG, launcher, pistol), taken from the actor's `weapon` by the table of BL-99 (eight classes; the table lives there: harrier marksman, gannet lmg, hailstone lmg).

The pose NAME is a pure function of the actor (`actorPose(actor)` in `src/render/actors.ts`, reads state, writes nothing). The swing is not: the leg angle needs a phase that grows with distance walked, so render keeps one swing phase per actor id in its own memory (like the HUD's previous health value in BL-77, never in the sim state). The update takes the frame time: `ActorViews.update(state, dtSec)` (before this branch the signature was `update(state)`, which cannot step time; `main.ts` passes the real frame time in seconds). The speed is `Math.hypot(vel[0], vel[2])` of the actor's `vel` (x and z). Each update adds `speed / 1.5 × dtSec` cycles to that id's phase while the pose is `walk` or `sprint`, and the leg angle is a sine of the phase. The idle sway reads the tick, so a figure's whole look is a function of (actor, tick, its phase). Precedence of the pose name, first match wins: `dead`; then `crouch` for the crouch and slide stances, moving or not (a crouch-walking figure keeps the crouch pose, knees bent); then `sprint` when `actor.sprinting` is true and the horizontal speed is 0.5 m/s or more; then `walk` when the horizontal speed is 0.5 m/s or more (the two legs swing in opposite phase from the hip, the knees bend, BL-98; the arms keep holding the gun and only sway; the swing runs at `speed / 1.5` cycles per second, a 1.5 m stride, so doubling the speed doubles the cycles in the same time); otherwise `idle` (a small breathing sway). `Pose` is `'idle' | 'walk' | 'sprint' | 'crouch' | 'dead'`. The stance `air` is read by speed like a standing one. Death (BL-40): the figure falls to lie flat over 0.35 s (`DEATH.fall`, 21 ticks) with every part still attached, then fades out so it is gone 2.0 s after death; no blood, no dismemberment, no colour change. Performance (BL-41): the construction is 8 meshes per figure (BL-98); the cap is 8 per figure and 96 for 12 figures. Proposed 2026-12-06 (BL-94, spec review): with team size by map the figure count is (actors - 1) figures, the player's own body not drawn, so the mesh count is 8 x (actors - 1): Saltworks 88, Longshore 120; the draw-call tally below is stated per map: its "figures up to 88 (11 bots)" is the Saltworks figure, and a Longshore scene with 15 figures has figures up to 120 (8 per figure), so its worst-case tally is about 32 higher than the Saltworks one, the map boxes merged by material (BL-92's under 600 boxes are still 6 draw calls) and the rest unchanged. The 300 draw-call limit does NOT hold by itself with the 93-box map; the tally of the worst case with one mesh per box is: map boxes 93 + bullet holes up to 64 (`FEEDBACK.maxHoles`, one mesh each) + figures up to 88 (11 bots; the player's own body is not drawn) + ground 1 + sky dome 1 (BL-102) + capture-point discs 3 + first-person gun about 3 + muzzle flashes up to 12 + blast effects up to 8 + missiles, grenades, shells and the drone up to 10 (a missile is 2 meshes, up to 2 in flight = 4; a grenade 1; 4 shells; a drone 1), 283 on Saltworks before merging (no margin under 300; Longshore has 511 boxes, so merging is required there anyway) (this tally is the budget for the finished game; the first-person gun is 3 meshes (BL-100) and there are no muzzle flashes, grenades, shells or drone yet, so the built scene is smaller). So render MUST merge the map boxes by material: one `InstancedMesh` per material (a unit box scaled and placed per instance by `instanceMatrix`; six materials with glass, so 6 draw calls instead of 93, giving a tally of about 200 on Saltworks and about 232 on Longshore (15 figures, 120), both under 300: the main pass 196 and 228 plus 4 shadow-casting box meshes (BL-102; `renderer.info` reads one higher, 201 and 233, because the glass mesh is drawn twice)). BL-9's "one visual per box" then means one instance per box with the same bounds: `buildScene` returns the instance list (box index, instance matrix) in place of one `Mesh` per box, and the existing `map.test.ts` test `collision boxes and render boxes are built from the same list` reads instance `i` for box `i` and checks its bounds, so it keeps its intent. Glass is its own `InstancedMesh` with the transparent material (BL-85).
Acceptance:
- Superseded by the tests of BL-98 and BL-99 below (Building): the tests of the nine parts, the parts inside the box, the class table, the torso-and-arms colour, and the 9, 10, 120 and 135 mesh counts (BL-88's lines are replaced, none dropped).
- `actors.test.ts › a crouching figure is 1.2 m tall`
- `actors.test.ts › actorPose(actor) is idle below 0.5 m/s, walk at 0.5 m/s or more (speed = hypot of vel x and z) with the two legs in opposite phase and the arms not swinging, crouch in the crouch and slide stance, dead when dead`
- `actors.test.ts › a crouching actor moving at 2 m/s is crouch, not walk; a dead actor that was moving is dead`
- `actors.test.ts › at a constant speed, 60 calls of `update(state, 1/60)` advance the swing phase by speed / 1.5 cycles: a walk at 4 m/s completes twice as many swing cycles as a walk at 2 m/s; the phase does not advance while the pose is idle, crouch or dead`
- `actors.test.ts › a dead figure lies flat after 0.35 s (21 ticks) with all parts present and has no part named blood, gore or limb-off, and is removed at 2.0 s` (BL-40)
- `render.test.ts › the scene of the 93-box map with 11 figures, 64 bullet holes and every effect at its maximum counts under 300 draw calls (the tally above, about 200; on Longshore with 15 figures about 232), and the map boxes are one InstancedMesh per material`; the count is the number of visible Mesh and InstancedMesh objects (main pass) plus the number of visible ones whose `castShadow` is true (shadow pass) in the scene (a traverse that counts each object whose `isMesh` is true and whose visibility is on, as `actors.test.ts` does for meshes), not `renderer.info`, because happy-dom has no WebGL (the test name changes with the counts)
- `map.test.ts › collision boxes and render boxes are built from the same list` (updated to read the instance matrix of box i, BL-9)
- `damage.test.ts › zone boundaries: a ray at y 1.56 m is head, 1.0 m body, 0.8 m limb (standing)` (BL-20, unchanged)
- Whether it looks like a person, original and not a copy: owner check at PLAYTEST.

### BL-89 Hailstone: one-hit machine gun
P1 · Building (commits 9f3b937, ceb30bd, b3458f9) · Owner request 2026-12-04 ("a machine gun ... kill a person instantly ... immediately reload"); BL-16, BL-17, BL-19, BL-20, BL-81, BL-82
One new hitscan primary, original name, in the same form as the other guns (ids in C10, loadout in C14, start kit as BL-82). The first-person model is the machine-gun model of BL-100 and the figure class is `lmg` (as the Gannet, BL-99) (built: BL-99 and BL-100 are built, so the Hailstone is drawn in the `lmg` class with the machine-gun first-person model); no new sound (there is no sound at all before M5, BL-69).

| Gun | Role | Damage near → far | Range near → far | RPM (ticks) | Mag | Reload | ADS | Zoom | Hip spread ° | First recoil pitch ° | Wobble ° |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `hailstone` "Hailstone" | automatic machine gun, one hit kills | 120 → 120 | 40 → 80 m | 900 (4) | 100 | 3.0 s | 0.25 s | 1.8 | 2.0 | 0.25 | 0.05 |

- One-hit kill: damage 120 does not fall off (near = far), so every hit kills a full-health target (100 HP, BL-21) at any range, in any zone: body 120, head 120 × 1.5 = 180, limb 120 × 0.85 = 102 (BL-20). The gun still has to hit: spread (BL-80 style) and recoil apply, so the player must aim.
- Machine gun: hold to fire, one shot every 4 ticks (900 RPM, BL-16 fire rule `rpm > 0`).
- Instant reload: every gun already refills at once when its magazine runs empty for the human player (BL-16, `instantRefill`, `magSize`). Nothing new is built for this; the Hailstone refills the moment the 100th round is fired, and its 3.0 s reload is only used by the R key on a part-full magazine.
- Bots never take the Hailstone (as the Petrel, BL-83): `BOT.primaries` is unchanged, so no bot kills the player in one hit. Whether bots may carry it is a later owner decision.
- Tuning rows (pinned in `tuning.test.ts`): `GUNS`, `ADS_ZOOM` hailstone 1.8, `SPREAD.hipDeg` 2.0, `RECOIL.guns` `[[0, 0.25]]` wobble 0.05, `GUN_NAMES` "Hailstone" (ten ids). Extended mag +50% = 150 (C11).
- Loadout: `loadout-primary-hailstone` is always offered (start kit, BL-82); the default loadout is Kestrel, Hornet (second main gun, BL-90) and P-10, with no attachment (the Red dot part is not built in this branch). `unlockAll` unaffected.
Acceptance:
- `weapons.test.ts › Hailstone: one body hit at 5 m kills a 100 HP target in the same tick; so do one head hit and one limb hit (102); one hit at the far range (80 m) kills`
- `weapons.test.ts › holding fire with the Hailstone fires every 4 ticks (900 RPM), mag 100, ADS 0.25 s; the human player's emptied magazine refills at once with no reload time`
- `tuning.test.ts › the GUNS, ADS_ZOOM, SPREAD.hipDeg, RECOIL.guns and GUN_NAMES rows of hailstone equal the BL-89 table literals`
- `bots.test.ts › no bot picks the Hailstone as its primary`
- `ui.test.ts › the new guns, the Petrel and the Hailstone included, are selectable at level 1 without any unlock`
- `ui.test.ts › a match started from the screen with %s picked gives the player that gun, full magazine, and shots with it` (runs for the Hailstone with mag 100)
- `content.test.ts › no banned name (C13) in the new gun names: Harrier, Gannet, Wren, Petrel and Hailstone`
- Existing tests that count gun ids (nine) are updated to ten.
- Feel and balance (a gun that kills in one hit is very strong): owner check at PLAYTEST.

### BL-90 Three guns: two main guns and a secondary
P1 · Building (commits b8173bb spec, 56ab837 sim, 7a43e5e ui and hud, c64c9f9 robot) · Owner request 2026-12-04 ("hold three guns, two main guns that you choose and one gun that is secondary"; keys 1, 2, 3); BL-16, BL-24, BL-57, BL-81, BL-82, BL-89

The human player carries three guns: a first main gun (slot 1), a second main gun (slot 2) and a secondary (slot 3). The player picks all three on the loadout screen before a match.

- Slots and keys: key 1 = slot 1, key 2 = slot 2, key 3 = slot 3 (BL-24; key 2 was the secondary). New button `weapon3` at bit 12 in the C5 table (the other bits do not move). The three killstreak reward keys move from 3, 4, 5 to 4, 5, 6 (bits 9, 10, 11 and the names `reward3`, `reward4`, `reward5` stay; rewards are not built yet, so only the key column in C5 and `input.ts` change).
- Choice: slots 1 and 2 take any primary gun (Kestrel, Hornet, Breaker-12, Longwatch, Harrier, Gannet, Wren, Hailstone, Petrel); the two main guns must be different guns (the loadout screen does not let slot 2 repeat slot 1: picking the gun of the other slot swaps them). Slot 3 takes the secondary (the P-10). Default loadout: Kestrel (slot 1), Hornet (slot 2), P-10 (slot 3). Until the progression module (BL-56, BL-65, M4) is built, every primary gun is selectable from the first match (the BL-82 start-kit rule, which covers the five new guns, stays as decided). How the unlock levels of C10 and BL-65 apply to the Hornet (level 2), the Breaker-12 and the Longwatch once progression exists, and whether the default Hornet in slot 2 is then allowed at level 1, is open: owner decision when progression is built.
- Magazines: every gun keeps its own magazine while stowed (full at match start, the same refill and reload rules as BL-16; the human's instant refill applies to the gun in hand when it runs empty). The actor's `loadout` is `{primary, primary2, secondary}` (`primary2` is `null` when there is no slot-2 gun), `slot` (0, 1 or 2) is the slot in hand, `mag` is the magazine of the gun in hand, and `mags` (three numbers) holds the magazine of each stowed gun; the entry of the slot in hand is not used. The single `stowedMag` is gone.
- Switching: pressing key N switches to slot N if it is not the gun in hand and that slot has a gun; the switch time (0.4 s, BL-24), the fire lock, the reload cancel and the end of ADS are as before. Pressing the key of the gun in hand, or of a slot with no gun, does nothing. Switching is by key only (no mouse wheel in this task).
- Attachment: Extended mag still applies to the first main gun only (BL-57; attachments are not built in this branch).
- Bots: unchanged. A bot carries a primary and a secondary (slots 1 and 3) and never uses slot 2; `loadout.primary2` is null for bots and key 2 does nothing for an actor with no slot-2 gun.
- HUD: three small slot labels beside the ammo line show the gun name of each slot, with the one in hand highlighted (selectors `slot-1`, `slot-2`, `slot-3`; class `slot-active` on the one in hand), HUD only, drawn from state.
- Loadout screen: a second row of main guns, `loadout-primary2-<gunId>`, between the primary and secondary rows; `loadout-start` starts with the three picks passed in `StartOptions.loadout` (R2; `primary2` optional; when absent the default is the Hornet for the human, or the Kestrel when slot 1 is the Hornet). Proposed 2026-12-05 (BL-91): a "Bodyguard" block with `loadout-guard-*` rows follows the three rows; `loadout-start` also passes the bodyguard's picks.
- Robot: `--primary <gun>` picks slot 1 as before, `--primary2 <gun>` picks slot 2; `__game.act` accepts `weapon3`.
- Contracts: C4/C5 (new bit and key table), C7 (loadout shape and per-slot magazines), C14 (selector names `loadout-primary2-*`, `slot-1`..`slot-3`, `slot-active`; the robot buttons gain `weapon3`).
Acceptance:
- `weapons.test.ts › keys 1, 2 and 3 select slot 1, slot 2 and slot 3; the key of the gun in hand does nothing`
- `weapons.test.ts › each gun keeps its own magazine while stowed; slots 2 and 3 are full at match start (BL-90)` and `weapons.test.ts › every slot keeps its magazine across a trip to each other slot and back, slot 3 included (BL-90)`
- `weapons.test.ts › the switch time, fire lock, reload cancel and ADS end hold for every pair of slots (BL-90)` (0.4 s)
- `weapons.test.ts › instant refill fires for the gun in hand in every slot when its magazine runs empty (BL-90)` (human only)
- `state.test.ts › createState with a three-gun loadout equips the three guns, slot 1 in hand, every magazine full`
- `state.test.ts › without a loadout the player starts with the Kestrel, the Hornet and the P-10 (BL-90)`
- `state.test.ts › a bot has no slot-2 gun and key 2 does nothing for it`
- `weapons.test.ts › the key of an empty slot does nothing (BL-90)`
- `input.test.ts › keys 3, 4, 5, 6 map to weapon3, reward3, reward4, reward5 (bits 12, 9, 10, 11)`
- `hud.test.ts › the three slot labels show the gun names and exactly one has slot-active, the one in hand`
- `ui.test.ts › the loadout screen has loadout-primary2-<gunId> for every primary, between the primary and secondary rows (BL-90)`
- `ui.test.ts › picking in slot 2 the gun of slot 1 swaps them, and the same the other way round (BL-90)`
- `ui.test.ts › loadout-start starts a match with the three picks, slot 1 in hand and the other magazines full (BL-90)`
- `match.test.ts › after a respawn the human has the same three guns, slot 1 in hand, full magazines (BL-90)`
- Existing tests that say "key 2 selects the secondary" change to key 3 (BL-24).
- Feel: owner check at PLAYTEST.
Not in this task: mouse-wheel switching, a "last weapon" key, and a third slot for bots.

### BL-91 Bodyguard: a teammate who follows the player and dies with them
P1 · Building (commits 367b362, 7fed925, 1f9d7e6, daf2ff7, 10acab0, 1274977, 051a045, 815ff5b, 97caa4d, b09d1aa) · Owner request 2026-12-05 ("one of the blue always follows me and I also choose his weapons ... if I die then he also dies"; "Go Auto." the same day); BL-31, BL-32, BL-33, BL-38, BL-43, BL-44, BL-45, BL-46, BL-57, BL-82, BL-90

One of the player's team-mates (team A, "Meridian") is the player's bodyguard in every match started with a bodyguard (every start from the loadout screen, and `__game.start` unless it passes `bodyguard: null`). He is a normal bot with three differences: he follows the player, the player picks his guns, and he dies when the player dies.

- Who: the lowest-id team-A bot (actor 2). His `actorName` is "Bodyguard" (kill feed and scoreboard; the other bots keep their C9 names). The Actor has a new plain-data field `guardOf: number | null`: the player's id (1) for the bodyguard, `null` for everyone else, and it survives a respawn. `createState` records the picks in a new plain-data field `state.bodyguard: { primary, secondary } | null` (the bots do not exist yet when `createState` runs); `spawnBots` then tags actor 2 and equips his picks instead of a seeded random primary. It still draws the seeded primary for him and throws it away, so the bot RNG draw count of `spawnBots` is the same with and without a bodyguard (no replay of an existing seed changes for any other bot).
- Follow (new bot state `GUARD`, the bodyguard's own state in place of ROAM; he never uses ROAM or SEEK, and does not react to sound): when no enemy is in his fight set he walks to a guard spot 3 m behind and 2 m to the right of the player's facing (`BOT.guardBack`, `BOT.guardSide`), snapped to the nearest nav waypoint (C8 snap rule), and holds within `BOT.holdDist` of it. The spot is re-planned every 30 ticks (`BOT.guardReplan`). The path is by the same nav graph and sidestep as other bots (BL-33). His fight set is the enemies he sees (BL-34) within his reach (BL-101: his held gun's effective range, 3D from him); when he is farther than the leash of 12 m from the player (`BOT.guardLeash`) the fight set is empty, so he moves toward the player even if he sees an enemy. A fight set that is not empty puts him in ENGAGE exactly as for any bot (BL-37 to BL-40: aim error, reaction time, cover within 8 m, the held-cover rule of BL-38), except that only cover points within the leash of the player are used (none: he strafes); in ENGAGE he returns to GUARD when the fight set is empty or he is beyond the leash; beyond the leash he returns at once, the lose-sight grace of BL-32 does not apply to him (the grace applies only when he is within the leash and loses sight of his target). HP below 35 goes to RETREAT as for any bot and he returns to GUARD at full health. GUARD draws no random number (the bot RNG draw count of a GUARD tick is 0). Changed by BL-101 (2026-12-06, owner decision): the fight set was "visible enemies within 12 m of the player" (`BOT.guardFightRange`, removed); BL-101 also adds the turn on a shooter and the watch of the back, and no random draw. Leash (changed by BL-101): `setState` does not clear `target` on GUARD to ENGAGE or ENGAGE to GUARD; `target` and `engageStart` are kept while that enemy is alive and `t < seekUntil` (set to t + `BOT.seekTime` on ENGAGE exit), otherwise cleared; no new brain field.
- Catch-up sprint (proposed 2026-12-05, owner: "always follow me"; a bot walks at the player's walking speed, so a bodyguard who fell behind never caught up with a player who sprints): in GUARD with a living player he sprints by the same path as the player, a `sprintToggle` press edge (the bot sets the bit for one tick only, when `sprinting` is not what he wants and the previous frame did not carry the bit; the sim refuses it while reloading, in the air or switching, and he asks again on a later tick; C4), at 6.5 m/s (BL-5). He WANTS to sprint when he is not sprinting and his flat straight-line distance to his guard spot is more than 8 m (`BOT.guardSprintDist`; flat, BL-94) or his distance to the player is more than the leash (`BOT.guardLeash`; 3D, BL-94), AND he took no damage in the last 1 s (`BOT.guardSprintHurt: 1`, ticks via `ticks()`; tested as `tick - lastDamageTick >= 60`, so he does not run while someone is shooting him), except that the pause does not apply while he is farther than the leash (`BOT.guardLeash`, 3D) from the living player: then he starts the sprint even within 1 s of being hit (owner 2026-12-06, "Sprint back even when hit", BL-101); once sprinting he keeps sprinting until his distance to the spot is under 3 m (`BOT.guardSprintStop`), then presses the toggle again (a sprint the sim ended, by a reload, a stop or a jump, is simply asked for again when the rule says so). He does not start a reload while he wants to sprint. It draws no random number; plain data. Limit that follows from the speeds: a sprinting bodyguard (6.5 m/s) closes on a player who walks (4.5 m/s) by 2 m/s, but only holds the gap against a player who sprints continuously; he catches up when the player stops, walks, fights or turns.
- While the player is dead (the bodyguard respawned first): he waits where he is (no walk, no spot), and the leash is measured from his own position, so he still fights what he sees within his reach (BL-101) of himself. With the player dead there is no turn on a shooter and no back-watch (BL-101): he keeps his facing. The player is never "not yet spawned" (a match starts with the player on a spawn).
- Guns: the loadout screen gets a second block "Bodyguard" below the player's three rows with `loadout-guard-primary-<gunId>` for the primary and `loadout-guard-secondary-<gunId>` for the secondary: any hitscan primary (Kestrel, Hornet, Breaker-12, Longwatch, Harrier, Gannet, Wren, Hailstone; not the Petrel, the bot brain cannot aim a missile) and the P-10. Default: Kestrel and P-10. Proposed 2026-12-05 (review finding): `createState` also enforces it, so a pick that is not an existing, non-missile gun (an unknown id, the Petrel) falls back to the Kestrel (primary) or the P-10 (secondary) and does not throw. The picks are `Loadout.guardPrimary` and `Loadout.guardSecondary` in `src/game.ts`; `startMatch` passes them as `StartOptions.bodyguard: { primary, secondary } | null` (R2). `null` or absent in `createState` means no bodyguard, so every existing `createState` call and test is unaffected; `startMatch` uses the loadout picks when `opts.bodyguard` is `undefined` (so `__game.start` and the robot get the Kestrel and P-10 bodyguard) and no bodyguard when it is `null`. He carries two guns and never switches (as every bot, BL-90).
- Dies with the player: in the tick the player dies (the tick of his `kill` event: bullet, blast or missile) the bodyguard, if alive, dies after it in the same tick (`step` checks once, after the actors acted): `hp` 0, `alive` false, `deathTick` the tick, `deaths` plus 1, no kill credit to anyone, no assist, no score change, no `damageLog` entry, no `hit` event. He emits one `kill` event with no `actorId` (the draft's "killerId null": the event has no credited killer), `targetId` his id, `weapon: 'link'` and no `zone` (C6). The kill feed shows it as "Bodyguard fell with you". His death does not kill the player. If the bodyguard is already dead, or dies in the same tick by an enemy bullet, nothing extra happens. A bodyguard who dies on his own (shot by an enemy) is an ordinary kill and respawns as any bot (BL-43), and the player lives on.
- Respawn place (proposed 2026-12-05, owner choice "Respawn near me (Recommended)"; reason: in two robot matches he was within 12 m of the player 85.2% and 86.2% of the time, and the rest was the walk of 30 to 40 m back from his own spawn point after a respawn): in `respawn` (`src/sim/match.ts`), when the actor has `guardOf` set and the player is alive, he appears at the guard spot (the function the GUARD state uses: `BOT.guardBack` 3 m behind and `BOT.guardSide` 2 m right of the player's facing, snapped to a waypoint) instead of at a team spawn. Smaller reading where the text leaves a gap: "3 to 5 m from the player" is flat distance from the player's position (BL-94 table: flat, and on the same level), both ends inclusive, and the waypoint is the one nearest the raw guard spot among those 3 to 5 m from the player and less than 1.0 m above or below him (spec review round 2: one vertical band of 1.0 m for the guard spot and the respawn; the code `guardSpot` in `src/sim/bots.ts` had 2 before this task and uses 1.0 since IMPLEMENT-B; the plain nearest waypoint was 1.3 to 5.9 m away in a check on Saltworks, so a bare snap would miss the band; a map with no waypoints uses the raw spot, 3.6 m away); he faces the player's yaw. He uses the normal `chooseSpawn` team spawn (BL-44) instead when the player is dead, when no spot below can be used, or when an enemy that can see the spot (the C8 "can see" test of BL-44, spot + 1.65 m) is within 15 m of it. Proposed 2026-12-05 (BL-91, BL-43, BL-44, follow-up 3: in match 201 Saltworks' waypoints are about 6 m apart, so the 3 to 5 m ring was empty for 4 of 8 facings at one position and he fell back to the team spawn, 35 to 54 m away for about 700 ticks): when no waypoint lies in the ring, he appears at the raw guard spot (the 3.6 m point behind and right, no snap) if it is walkable, that is the standing actor box there overlaps no map box (the box test of movement), there is support within 0.35 m below the feet (the highest box top under the body footprint, or the ground, is at most 0.35 m below and not above the feet; BL-92 support rule, so a spot next to a stairwell opening is not chosen over the hole), and its flat distance from the player is 3 to 5 m and its |dy| from him is under 1.0 m; if that spot is blocked, the same distance 3.6 m at the player's right, left, behind and in front, in that order, the first walkable one; only when none is walkable the team spawn. Proposed 2026-12-05 (review finding): every candidate spot (the waypoint, the raw spot, the four ring spots) is also skipped when its standing box overlaps a living actor, the `occupied` test `chooseSpawn` applies (BL-44), and the next one is tried. The 15 m enemy-sight rule is applied to the spot used, before the team spawn. Every candidate must also lie inside `map.bounds` (within half a body width of the edge, the invisible wall of C8), else the next one is tried (review finding f-0001). The spot needs no line of sight to the player (spec-conformant; about 12% of guard respawns on Saltworks land on the far side of a box or wall from him, f-0004). No random draw; the shield is unchanged. A `spawn` event is emitted as for any respawn and he still gets the 3 s shield (BL-44). The link death where both die together keeps the normal timer for both; `respawnAll` handles the player first, so he is already alive when the bodyguard comes back and the bodyguard appears at the guard spot beside the player's new spawn (builder reading of the plain rule "player alive"; if the player were not yet alive he would use the team spawn). Cost of the owner's choice: the guard spot is next to the player, so he can appear in the middle of a fight, not away from it as a team spawn would.
- Respawn: a link death is the death of an ordinary actor: `deathTick` is set to that tick, so the normal timer of BL-43 applies (3 s, BL-43), at the place above (else at his own spawn by `chooseSpawn`), each shielded for 3 s (BL-44; the shield does not stop a link death, it applies only to bullets and blasts). The bodyguard keeps his picked guns across respawn (as the player, BL-90) and his `guardOf`. If the player dies while the bodyguard is shielded, the bodyguard still dies (the link is not damage).
- Floors (proposed 2026-12-06, BL-94, spec review; one table in BL-94 says which distance is 3D and which is flat): the leash, his reach (BL-101), "held" cover (1 m) and the cover range are 3D; the catch-up sprint distance to the guard spot, the hold distance (`BOT.holdDist`, only on the same level, |dy| < 1.0 m) and the respawn ring of 3 to 5 m are flat; the guard spot is chosen among the waypoints on the player's level (|dy| < 1.0 m, the same band as the respawn; when none is on his level, the C8 snap rule over all waypoints, for the GUARD spot and the respawn alike, BL-94) and, like every respawn spot, needs support within 0.35 m below the feet; the catch-up sprint is as in the Catch-up sprint bullet above (flat distance to the spot, or the 3D leash broken); acceptance in BL-94 ("on Longshore the bodyguard follows the player to the 3rd floor").
- Not changed (on Saltworks): the number of bots (6 v 6), enemy bots, the three-gun loadout of the player, the numbers of BL-31 to BL-45, the metrics (C12: the robot's report counts a link death as a death of the bodyguard and gives no kill to any side, a one-line guard in `ai-agent/lib/metrics.js`).

Acceptance (all written, with four more: `bots.test.ts › while the player is dead the bodyguard waits where he is`, `match.test.ts › a link death inside the step: the player dies to a bullet and the bodyguard falls the same tick, then both come back`, `damage.test.ts › a shielded bodyguard dies with the player too, and a dead one is left alone`, `ui.test.ts › startMatch gives the picked bodyguard unless the options say null (__game.start and the robot, BL-91)`):
- `bots.test.ts › the bodyguard walks to within 5 m of the player and stays within 12 m while the player walks across the map`
- `bots.test.ts › the bodyguard fights an enemy that is visible within his reach and returns when he is beyond the leash` (edited and renamed in BL-101 from "within 12 m of the player"; the first two cases, an enemy 10 m from the player giving ENGAGE and the guard 20 m from the player, beyond the leash, giving GUARD and a walk back, stay; the third case, an enemy 20 m from the player and 26 m from the guard in view expecting GUARD, was wrong for a Kestrel (reach 45 m) and is now the P-10 case of BL-101 (a Kestrel gives ENGAGE); the leash flip keeps `target` and `engageStart` while that enemy is alive and `t < seekUntil`, see BL-101 Leash (changed))
- `bots.test.ts › following draws no random number: spawning a bodyguard draws as many bot random numbers as spawning a roaming bot, and a GUARD tick draws none`
- `damage.test.ts › the player's death kills the bodyguard the same tick with no credit, no score, a kill event with no killer and weapon link`
- `damage.test.ts › the bodyguard's own death does not kill the player and counts as a normal kill`
- `match.test.ts › after the player and the bodyguard die together both respawn after 3 s, the player at his spawn and the guard beside him, each shielded, with the picked guns`
- `state.test.ts › createState with bodyguard null has no guard; with a bodyguard records the picks, and spawnBots tags actor 2, sets guardOf and equips his picks`
- `ui.test.ts › the loadout screen has loadout-guard-primary-<gunId> for every hitscan primary and not the Petrel, defaults Kestrel and P-10, and loadout-start passes them`
- `hud.test.ts › the kill feed shows "Bodyguard fell with you" for a link death`
- `determinism.test.ts › a match with a bodyguard replays identically`
- `match.test.ts › the bodyguard respawns 3 to 5 m from the living player`
- `match.test.ts › on the real map a waypoint 3 to 5 m from the player is found whatever way he faces`
- `match.test.ts › the bodyguard respawns at the team spawn when the player is dead`
- `match.test.ts › the bodyguard respawns at the team spawn when an enemy can see the guard spot`
- `match.test.ts › a bodyguard respawn draws no random number`
- `match.test.ts › with no waypoint in the ring the bodyguard respawns at the raw guard spot`
- `match.test.ts › when the raw guard spot is inside a box the bodyguard respawns at the first walkable spot to the right, left, behind or in front`
- `match.test.ts › a guard spot whose box overlaps a living actor is skipped, as chooseSpawn does (BL-44, BL-91)`
- `match.test.ts › when no guard spot is walkable the bodyguard respawns at the team spawn`
- `match.test.ts › a respawn spot next to a stairwell opening is not chosen over the hole` (a walkable spot needs support within 0.35 m below the feet)
- `match.test.ts › the bodyguard's guard spot and respawn use the same vertical band: a waypoint 1.5 m above the player is not chosen` (the band is 1.0 m)
- `bots.test.ts › the guard spot is a waypoint the player can see: on Longshore a player at (14.9, 0, 65.4) with yaw 0 beside the building gets a spot outside it` (2026-12-07: the spot is snapped among the level waypoints the player can see; see BL-94, "Guard spot visibility")
- `bots.test.ts › the guard spot falls back to the level waypoints when the player sees none: a nearer waypoint on another floor is not chosen (BL-91, BL-94)` (a wall hides the only waypoint on his level; a waypoint 3 m up is nearer and in sight and must not be chosen)
- `bots.test.ts › the bodyguard sprints when he is more than 8 m from his guard spot, stops within 3 m of it, and does not sprint for 1 s after taking damage`
- `bots.test.ts › a bodyguard who starts 40 m behind a player who walks at 4.5 m/s is within 12 m of him within 18 s` (N = 18 s: the gap to close is 40 - 12 = 28 m at a closing speed of 6.5 - 4.5 = 2 m/s = 14 s, plus the 10-tick sprint ramp and the first re-plan, with a margin of about 25%; a player who sprints at 6.5 m/s cannot be caught by a bot that also tops out at 6.5 m/s, so the test uses a walking player)
- Robot target (proposed, the owner can tighten): in a robot match of the check script (`bodyguard-check.mjs`), with both alive, the bodyguard is within 12 m of the player in at least 90% of the samples (changed 2026-12-07, owner "Across all matches": over the runs of one map together, pooled samples as in BL-101)
- Feel (does he follow naturally, is 12 m right): owner check at PLAYTEST.

### BL-92 Longshore map
P1 · Building (commits e290f03, 4ec9a9d, 41cc02d, 982edaa; fog and colours changed by BL-102 (Building)) · Owner request 2026-12-05/06 ("bigger battlefield; buildings with a 2nd and 3rd floor"); BL-9, BL-10, BL-85, BL-87, BL-93, BL-94, BL-97

Decided 2026-12-06 (owner approved the draft): Longshore is a NEW map; Saltworks stays unchanged and stays the map of the tests and of `?map=saltworks` (the existing Saltworks tests, the golden snapshot and the pinned window coordinates of BL-87 depend on it; "Saltworks unchanged" means its map data, the sim rules of BL-93 apply on every map). Longshore is the default map of a match (BL-97). "More realistic people" and the gun pictures are the next job (reference pictures, `figure-gun-reference-research.md`); this job draws nothing new for the figures. The numbers below stay Proposed (defaults the owner may change at PLAYTEST).

- File `maps/longshore.json`, same C8 schema, materials as Saltworks; bounds 120 x 90 m, height 14 m (x 0..120, z 0..90, y 0..14). `scripts/build-longshore.mjs` is THE generator: it exports `build()`, which returns the JSON and the snapshot `maps/longshore.boxes.json` as strings, and running it as a script writes both files; the JSON is never edited by hand (the JSON is the source of truth for the game, BL-9). Roof rule (spec review round 3, replaces round 2's): no box whose footprint lies outside a building's footprint but within 6 m of it has its top between roofY − 1.2 m and roofY; outer walls rise to the roof top. So no surface reachable on foot (step 0.35 m, jump 1.0 m, BL-7) is a launch point onto a roof. `roofY` = floors × 3.4 (the slab top).
- Layout numbers (spec review round 2): the map is 120 m (x) by 90 m (z); team A's 8 spawns are in the south band (z within 12 m of the +z edge), team B's in the north band, at least 3 m apart, none above floor 1; capture points A, B, C are on the ground (y 0) at z = 45 near x = 25, 60, 95 (Control on Longshore has the same rules as Saltworks, BL-74, with these three points); waypoints are at most 8 m apart along an edge; buildings are at least 6 m apart, wall to wall; buildings are walls with doorways and glass windows, no other openings. Layout beyond these numbers is the builder's and is checked at PLAYTEST by the owner. Sky, fog, light, palette and water are as on Saltworks (BL-102: fog from 60 m to 180 m, so the far end covers the 150 m diagonal). The map is chosen by URL only, with no menu text (owner may change at PLAYTEST, BL-97).
- Support and no fall damage (spec review round 2; applies to every bundled map): along every edge, sampled every 0.25 m, the highest box top under the body footprint (radius `BODY.width / 2`, 0.3 m) that lies at or below the interpolated waypoint y + 0.35 m is within ±0.35 m of that y. Every spawn, cover point and capture point stands on support within 0.05 m of its y. There is no fall damage on any map (a drop of 3.4 m costs no health, BL-93): holes (stairwell openings) are kept out of paths by this check.
- Building data: `maps/longshore.json` carries the optional `buildings` array of C8 (written only by `scripts/build-longshore.mjs`; Saltworks has none). The bots read it (BL-94: upstairs role, face-out), the radar reads its flights (BL-96), `validateMap` checks it, and the building tests below read it.
- Floor height 3.4 m (`WORLD.floorHeight`, `tuning.ts`). A floor slab is 0.2 m thick (top at 3.4 and 6.8). Headroom under a slab is 3.2 m.
- At least 4 enterable buildings: two with 3 floors (ground, 2nd, 3rd) and two with 2 floors, each at least 16 x 12 m. Every building has: 2 ground doorways (2.0 m wide, clear from y 0 to 2.4 m; the header starts at 2.4 m), glass windows (BL-85: sill 1.0 m above its floor, 1.4 m high, 3.0 m wide) on every floor, 2 staircases that join all its floors (so no floor is a dead end), and a roof slab (unreachable).
- Stairs: straight flights, 1.8 m wide, riser 0.34 m (at most `MOVE.stepUp`, 0.35 m), tread 0.4 m; a flight is 10 risers of 0.34 m and 9 treads of 0.4 m (the 10th riser lands on the floor), so its run is 3.6 m. Stair edges of the waypoint graph join tread waypoints. The slab has an opening over each flight with 2.2 m headroom at every step.
- Open ground between the buildings: container yards, a long dock lane with water, low cover; three lanes as in BL-10 in spirit (a long sight line, close warehouse streets, a corner-rich yard). Lane feel: owner check at PLAYTEST.
- Minimums (C8): 8 spawns per team (team A south, team B north, as Saltworks), 3 capture points A, B, C (radius 4), at least 250 waypoints, at least 60 cover points of which at least 15 are on upper floors, fewer than 600 boxes, at least 20 % of the waypoints on floor 2 or 3.

Acceptance:
- `map.test.ts › longshore.json parses, bounds are 120 x 90 m, and it has 8 spawns per team, 3 capture points, 250 waypoints, 60 cover points`
- `map.test.ts › every bundled map passes the same checks: a clear line from each spawn, cover point and capture point to a waypoint, every edge walkable at waypoint y + 0.4 m and y + 1.65 m interpolated along the edge, boxes inside the bounds, collision boxes equal the golden snapshot` (the existing Saltworks tests become one function run for each map in `src/map/index.ts`, BL-9)
- `map.test.ts › build() of scripts/build-longshore.mjs returns the same strings as maps/longshore.json and maps/longshore.boxes.json, byte for byte` (the test calls `build()` and compares with the committed files)
- `map.test.ts › longshore: no box outside a building's footprint but within 6 m of it has its top between roofY − 1.2 m and roofY, outer walls rise to the roof top, buildings are at least 6 m apart wall to wall, and the capture points are at y 0 at z 45`
- `map.test.ts › Longshore has fewer than 600 boxes and fewer than 600 waypoints`
- `map.test.ts › every bundled map: support along every edge every 0.25 m within ±0.35 m of the interpolated y, and every spawn, cover point and capture point stands on support within 0.05 m` (no fall damage, holes are kept out of paths by this check)
- `map.test.ts › longshore: team A's spawns lie within 12 m of the +z edge, team B's in the north band, at least 3 m apart, none above floor 1; waypoints at most 8 m apart along an edge; at least 20 % of the waypoints are on floor 2 or 3`
- `map.test.ts › longshore: every waypoint and spawn is reachable from every spawn along the edges, including every floor of every building`
- `map.test.ts › longshore: each building has 2 ground doorways whose box region is clear of map boxes from y 0 to 2.4, 2 flights for each floor step k (yBottom (k−1) × 3.4, yTop k × 3.4), and `windows` has an entry of at least 1 for every floor` (reads the `buildings` array, C8)
- `map.test.ts › longshore: inside each flight footprint the box tops rise by at most MOVE.stepUp per riser, and no box lies between a tread top and tread top + 2.2 m except the treads and the slab the flight lands on`
- `map.test.ts › longshore: at least 15 cover points lie on an upper floor, none within 1.5 m of a glass box (BL-87 rule; the glass rule is BL-86; only glass boxes whose y range overlaps the cover point's y to y + 2.4 m count)`
- `render.test.ts › the scene draws one instance per Longshore box` (the same-list rule of BL-9)
- `render.test.ts › a Longshore scene with 15 figures stays under the BL-41 draw-call limit` (draw calls are counted as meshes plus instanced meshes in the scene graph, the BL-88 tally, not the renderer's WebGL info)
- `bots.test.ts › perf: the whole bot think of an 8 v 8 Longshore match stays under 4 ms per tick` (N = 4: 3 × the measured mean of 1.25 ms per tick, seed 1, 8 v 8 Longshore, measured 2026-12-06, rounded up to a whole ms; written once into the test and into this line, and never raised without the owner; measured over 600 ticks after 120 warm-up ticks (2026-12-07: the test takes the best of three 200-tick batches after the warm-up, and has no `retry`: the best of three measures the code and not a loaded machine, the 4 ms limit is unchanged); seeds 2 and 3 gave 1.7 and 1.4 ms; the binary heap was NOT built, because the mean is far under N and A* does not dominate it: sight checks are about half the think, an A* call is 0.12 ms; but one `nearestCover` call on Longshore cost about 64 ms (a snap and an A* for each of the cover points), a single hitch of about 4 frames each time a bot drops to RETREAT: reported to the owner, and fixed in commit 38574d4 by `distancesFrom` (one Dijkstra) and a per-map cache of the cover-point snaps, see BL-33; the binary heap is built only if the measure exceeds N)

### BL-93 Stairs: stepping down
P1 · Building (commits 74ee777, e290f03, 575c08f) · Owner request 2026-12-05/06; extends BL-8; BL-92

Going up a stair already works (the step-up of 0.35 m, `MOVE.stepUp`, BL-8). Going down, an actor would leave each step, fall 0.34 m and be "in the air" for a few ticks. Leaving the ground each step sets the stance to `air` (crouch is lost, a slide ends), cuts air control to 30 % (`MOVE.airAccelFactor`), makes the hip spread 3 times wider (`SPREAD.airFactor`, `weapons.ts`) and blocks starting a sprint. New rule in `movement.ts`: a grounded actor who moves horizontally and whose support is lower by at most `MOVE.stepUp` after the move stays grounded and is set onto the lower surface in the same tick (no `air` stance, no fall speed). A drop larger than 0.35 m is a fall as now. On a snap down, `vel[1] = 0` and `grounded` stays true; the tolerance is `MOVE.stepUp + 1e-9`, as for the step-up. The rule applies on every map, Saltworks too ("Saltworks unchanged" in BL-92 means its map data). No random number.

Acceptance:
- `movement.test.ts › walking down a flight of 10 risers of 0.34 m keeps the actor grounded on every tick and never in the air stance, and the horizontal speed stays within 5 % of the walk speed after the first 10 ticks`
- `movement.test.ts › walking up the same flight reaches the top floor at its full height without a jump`
- `movement.test.ts › a drop of 0.4 m is still a fall`
- `movement.test.ts › a drop of exactly 0.35 m stays grounded with vel y 0`
- `movement.test.ts › a 3.4 m drop deals no damage` (there is no fall damage on any map)
- `determinism.test.ts › a Longshore match replays identically`

Remark: the existing Saltworks movement and determinism tests still pass with the step-down rule (they are not a new acceptance line).

### BL-94 Bots on several floors
P1 · Building (commits 4ec9a9d, 38574d4, c6421aa, ff3895d, f540ddb, a76bd79, 93bac86, 41cc02d, fb0ebcc, 575c08f) · Owner request 2026-12-05/06 ("I'm not just one": owner answer 2026-12-05, bigger teams, 8 v 8); extends BL-31 to BL-40, BL-33; BL-92

Decided 2026-12-06 (owner approved the draft): team size follows the map: the smaller of 8 and the number of spawns per team. Saltworks has 6 spawns per team, so it stays 6 v 6 and every old test holds; Longshore has 8 and plays 8 v 8 (the player plus 7 team-mates, the bodyguard among them, against 8). The number 8 stays Proposed.

- Team size (spec review 2026-12-06): `BOT.friendlyBots` and `BOT.enemyBots` are removed. `MATCH.teamSize` is renamed `MATCH.maxTeamSize` and becomes the CAP 8 (was 6; `tuning.test.ts` pins `maxTeamSize` at 8). The function `teamSize(map)` stays: a pure function in `src/sim/state.ts` = min(`MATCH.maxTeamSize`, spawns of team A, spawns of team B). Team A gets `teamSize(map) - 1` bots plus the player; team B gets `teamSize(map)` bots. There is no `BOT.teamSize`. `spawnBots` uses distinct spawns; names Meridian-2..8 and Ashfall-1..8 (C9). Table: Saltworks 5 + 6 bots (12 actors), Longshore 7 + 8 bots (16 actors). The test `match.test.ts › 6 players per team at start` reads `teamSize(saltworks)` = 6.
- Distances on floors (spec review 2026-12-06, table fixed in round 2; the same table is copied into BL-91 and C9):

| Rule | Distance |
|---|---|
| Cover radius ("in cover", 1 m), ENGAGE cover range 8 m, "held by a teammate" 1 m, nearest enemy, hearing 40 m, ADS distance (`BOT.adsDistance` 10 m), guard leash 12 m, bodyguard reach (BL-101, from the held gun's `rangeFar`) | 3D (dx, dy, dz) |
| Waypoint arrival (`BOT.arriveDist`), goal hold (`BOT.holdDist`), the `steer` re-plan (`flat(b.dest, goal) > 1`) and stop (`stopDist`), bodyguard respawn ring 3 to 5 m | flat (x, z) AND the same level (|dy| < 1.0 m) |
| Catch-up sprint distance to the guard spot (he sprints when more than 8 m flat from the spot, or when the leash, 3D, is broken; BL-91) | flat |

  "Same level" means |dy| < 1.0 m, everywhere in these specs. "Floor" means `floorOf` (bands of 3.4 m, BL-95, BL-96), used for labels, the radar and the share of time on an upper floor. The robot (`ai-agent/lib/decide.js`: the waypoint pop and the roam goal choice, and `nearestWaypoint` in `ai-agent/lib/geom.js`) uses the same-level rule (flat and |dy| < 1.0 m); the 20 m "far" filter of the roam goal choice in `decide.js` is 3D. C12's cover exclusion (1.25 m) and GUARD hold (12 m) are 3D too (BL-49). Hearing is 3D (BL-35; flat before this task). The ADS distance is 3D, and the `steer` re-plan and stop distance use the same-level rule; all three were flat before this task (`src/sim/bots.ts`).
- Guard spot fallback: when no waypoint is on the player's level, the guard spot is chosen from all waypoints by the C8 snap rule (the nearest with a clear line to the spot; the nearest by 3D distance only when none has one), GUARD and respawn alike (code review 1, finding 10: the spec now states what `guardSpot` does; a waypoint behind a wall is a worse guard spot).
- ENGAGE cover candidates must be on the bot's level (|dy| < 1.0 m) as well as within 8 m (3D). "In cover" and "held" use the same 3D rule.
- The bodyguard's guard spot (BL-91) is chosen among the waypoints on the player's level (|dy| < 1.0 m, the same vertical band as his respawn).
- Guard spot visibility (owner decision 2026-12-07, "Fix both", guard-stall investigation; also BL-91): the snapped guard-spot waypoint is chosen only among the level waypoints the PLAYER can see, that is a clear line (`segmentClear`, solid ray) from the player's chest (centre of his box) to the waypoint lifted by `BOT.snapHeight` (0.9 m, as the snap rule lifts it); when none is visible, the pool is the level waypoints as before. The respawn branch (the 3 to 5 m ring) keeps its own rules. Reason: facing north beside a building wall on Longshore the raw spot (2 m right) falls inside the building, the snap picked an interior waypoint and the guard walked to a door 15 to 20 m away; a small turn of the player flipped the spot between that waypoint and one in the lane. Acceptance: `bots.test.ts › the guard spot is a waypoint the player can see: on Longshore a player at (14.9, 0, 65.4) with yaw 0 beside the building gets a spot outside it` (not waypoints 388 or 389), and `bots.test.ts › the guard spot falls back to the level waypoints when the player sees none: a nearer waypoint on another floor is not chosen (BL-91, BL-94)` (the fallback to the level waypoints; a mutation that drops it fails the test).
- Bots use the stairs through the waypoint graph and roam, hold cover, engage and retreat on any floor; a bot sees, hears and shoots across floors by the existing 3D rules (BL-34, BL-35); aim pitch follows the target's height (already so).
- Upstairs roles (owner 2026-12-06, "Upstairs roles (Recommended)"): on a map with a `buildings` array (Longshore), the two highest-id bots of each team (never the bodyguard; on team A with a bodyguard, the two highest-id non-bodyguard bots) have `role: 'upstairs'`, plain data on the brain. Their ROAM goal is a random cover point with `floorOf` of 2 or more (bot RNG, one draw per pick, as today's ROAM pick). Their SEEK goal is the upper-floor cover point nearest (3D) to the last known enemy position. ENGAGE, RETREAT and everything else are as for other bots, except the trip rule and the hold below. On a map without buildings (Saltworks) no bot has the role. Reason: six Longshore runs gave 0.2% of bot time on an upper floor. The 5% upper-floor target stays.
  - Keep going while fighting (owner 2026-12-06, "Keep going while fighting (Recommended)"; reason: after the hold the share was still 1.7%: the bots picked an upper-floor goal about 143 times in six seeds but arrived about 15 times, because seeing an enemy switched them to ENGAGE, which stopped the trip and chose ground cover; sight and shots pass glass): an upstairs bot that has an upper-floor goal (its ROAM goal, or its SEEK goal) and is not holding keeps steering to that goal when it sees an enemy. It aims and fires while moving by the normal ENGAGE aim and fire rules (hip or ADS as ENGAGE decides), does not pick ground cover and does not stop. RETREAT (low health) is unchanged and picks cover on its own level. On arrival the 20 s hold starts as specified below; the bot counts as arrived within `BOT.coverRadius / 2` (0.5 m, flat, same level) of an upper-floor goal, in ROAM, SEEK and on the trip alike, not within `BOT.holdDist` (1.5 m) as for other goals, because the hold needs it within 1 m (3D) of the cover point (found in the B4 measure: with 1.5 m the bots stopped short and 5 holds started in six seeds). No random draw is added. A bot that has no upper-floor goal (Control mode ROAM goes to a capture point) fights as any bot. Longshore only. If the share is still under 5% after this, the owner's decision is to lower the target to what the bots reach (rounded down to 0.5%), not to change the bots again.
  - Hold the window (owner 2026-12-06, "Hold the window (Recommended)"; reason: after the roles the share was 1.7%, because the bots left the floor as soon as a fight began; sight and shots pass glass, so they can fight from a window): when an upstairs bot is within 1 m (3D) of a cover point with `floorOf` of 2 or more, it starts a hold of `BOT.upstairsHold` 20 s (1 200 ticks); `holdUntil` and the point `holdAt` are plain data on the brain. During the hold it does not leave that point to SEEK, chase or ROAM: it turns and fires at the enemies it sees (ENGAGE in place, no move to other cover) and otherwise faces out. RETREAT works as for any bot (low health), but its cover candidates are on its own level (|dy| < 1.0 m). The hold ends after 20 s, when the bot dies, or when it is more than `BOT.coverRadius` (1 m, 3D) from `holdAt` (for example after a RETREAT walks it away; code review 1, finding 9); then the role's ROAM picks a new upper-floor cover point (never the point just held, when another exists) and no new hold starts at the point just held. Longshore only (maps with `buildings`); Saltworks is unchanged.
- Floors count in the stuck rule (its extent in C12 is 3D already). Bot-seconds (C12) count alive bots only, sampled every `STATE_EVERY` ticks.

Acceptance:
- `bots.test.ts › on Longshore a bot placed on floor 1 whose goal is on floor 3 of the same building reaches floorOf 3 within 3 600 ticks (60 s)` (fixed placement)
- `bots.test.ts › a bot on the ground floor does not pick a cover point on the floor above` (ENGAGE cover within 8 m 3D and |dy| < 1.0 m)
- `bots.test.ts › spawnBots gives 7 + 8 bots on Longshore and 5 + 6 on Saltworks with distinct spawns`
- `state.test.ts › teamSize(map) is the smaller of 8 and the spawns per team: 6 on Saltworks, 8 on Longshore`
- `tuning.test.ts › MATCH.maxTeamSize is 8` (the existing pin of `MATCH.teamSize` at 6 changes)
- `bots.test.ts › a bot on the ground floor under an upper-floor cover point is not in cover`
- `bots.test.ts › a bot directly under its waypoint on another floor has not arrived`
- `bots.test.ts › the nearest enemy is by 3D distance`
- `bots.test.ts › a shot one floor above within 40 m is heard` (hearing is 3D, 40 m)
- `bots.test.ts › on Longshore the bodyguard follows the player to the 3rd floor`
- `bots.test.ts › a bot on an upper floor shoots at an enemy on the ground floor in line of sight and not through the slab`
- `bots.test.ts › on Longshore the two highest-id bots of each team have the upstairs role and pick roam goals on floors 2 and 3`
- `bots.test.ts › on Saltworks no bot has the upstairs role`
- `bots.test.ts › an upstairs bot seeks the upper-floor cover point nearest the last known enemy`
- `bots.test.ts › an upstairs bot that sees an enemy on the way keeps moving to its upper-floor goal and fires`
- `bots.test.ts › an upstairs bot with low health still retreats to cover on its own level`
- `bots.test.ts › an upstairs bot that reaches an upper-floor cover point holds it for 20 s while an enemy is in view`
- `bots.test.ts › after the 20 s hold the upstairs bot picks a new upper-floor cover point`
- `tuning.test.ts › BOT.upstairsHold is 20 s`
- `match.test.ts › a 6 000 tick Longshore match (seed 1, TDM, regular; not a full match) has kills on both teams` (the upper-floor use is tested by the fixed-placement test above, not by a seed)
- Robot (final check, C12): at most 1 stuck bot per run on Longshore, spawn deaths under 2%, at least 5% of the bot-seconds spent on an upper floor (so the buildings are used). The 5% is measured across all matches (Proposed by the owner 2026-12-07, "Across all matches"): over the runs of Longshore together (pooled samples: upper-floor bot samples of all those runs over all alive-bot samples of those runs, like the spawn-death rule), not per run; `ai-agent/report.js` prints a pooled line per map (C12). These Longshore numbers are provisional: the Saltworks values until the first Longshore matrix; a change goes to the owner.
- `ai-agent/lib/metrics.test.js › pooledByMap sums the samples of the runs of one map`

### BL-95 Map box (top view of the whole battlefield)
P1 · Building (commits b165913, 93bac86, 982edaa; the numbers stay Proposed) · Owner request 2026-12-05 ("a small box with a top view of the whole battlefield showing our people and the others, accurate"); replaces the minimap of BL-62; BL-56, BL-59, BL-96

Decided 2026-12-06 (owner approved the draft): the map box replaces the minimap of BL-62 (north-up, 40 m, enemies hidden). Because the owner's words were "accurate, our people and the other people", the map box always shows every living fighter. Consequence: Echo Ping (BL-59) and the Suppressor's minimap line (BL-56) have no hidden-enemy minimap to work on any more; BL-59 now acts on the radar (BL-96) and the Suppressor loses its minimap line (the attachment is not built yet). The size and the drawing details below stay Proposed.

- HUD, top-left, `left:24px; top:12px; width:240px; height:180px` (the shape of the map, 4:3). It draws the whole map from the map JSON, north up (north is −z, C3), fixed (it does not follow the player): the ground, each box's footprint shaded by its height (taller = lighter), water blue, glass pale, the capture points marked in Control only (read from `map.capturePoints`). A dead player's map box stays and uses his last position. Hiding the map box (C14) means `display: none` with the node kept; the map box and the radar show only in the live and paused phases (`display: none` in menu, loadout and ended). `createHud` takes the map (it draws the map box from it).
- Every living fighter is a dot at its exact position: your team blue, the other team orange, you a bigger arrow showing your facing (`yaw`, not `aimYaw`: recoil would make it jitter), your bodyguard ringed. Dead fighters are not drawn. An actor on floor 2 or higher carries a small number (its floor); the box prints "Floor N" for you always, "Floor 1" included, as a DOM text element inside the map box's top-left corner, `data-test="mapbox-floor"` (testable in happy-dom). `WORLD = { floorHeight: 3.4, slab: 0.2 }` is new in `tuning.ts`, pinned in `tuning.test.ts`; the floor of a height y is `floorOf(y)` = floor((y + slab) / floorHeight) + 1, exported from `src/sim/selectors.ts`. The 0.2 m offset is kept on purpose: it is a tolerance, so a body a little under a floor's top, after a step-down snap or a float error, counts as that floor. The robot copies these two numbers in `ai-agent/lib/maps.js` with a comment, and `maps.test.js` compares them with `tuning.ts`. Boxes are drawn ascending by top y, so roofs hide interiors: intended (fighters are drawn on top).
- Pure model in `src/sim/selectors.ts`: `mapBoxModel(state, map)` returns `{ boxes: {x0, z0, x1, z1, top, material}[] (sorted ascending by top), dots: {id, team, x, z, floor, label: string | null, kind: 'self'|'mate'|'enemy'|'guard', yaw}[], playerFloor, floorLabel: string }`, where `floorLabel` is "Floor N" always (including "Floor 1") and a dot's `label` is "2" or "3" for floors 2 and up and `null` on floor 1; the HUD only paints it on a canvas (`data-test="mapbox"`, C14). No sim state is written (BL-R4).
- `visibleOnMinimap` stays in the code (BL-56, BL-62 history) but nothing draws it; BL-62 is Superseded by BL-95 and BL-96.

Acceptance:
- `mapbox.test.ts › the model has one dot per living fighter at its exact position, and none for a dead one`
- `mapbox.test.ts › team colours: own team blue, other team orange, the player an arrow with its yaw, the bodyguard ringed`
- `mapbox.test.ts › a fighter at y 3.5 has floor 2 and at y 7.0 floor 3; a dot's label is "2" or "3" from floor 2 and null on floor 1, and floorLabel is "Floor N" for the player always, "Floor 1" included`
- `mapbox.test.ts › a dead player's map box stays and uses his last position`
- `hud.test.ts › the map box draws the capture points from map.capturePoints in Control only, and its node is kept with display none when hidden`
- `tuning.test.ts › WORLD is floorHeight 3.4 and slab 0.2`
- `maps.test.js › the robot's copy of floorHeight and slab equals WORLD in tuning.ts` (the same test as in BL-97)
- `mapbox.test.ts › north is up whatever the player's yaw and the box does not move with the player`
- `hud.test.ts › the HUD has a mapbox with style left:24px; top:12px; width:240px; height:180px while the phase is live or paused`
- `hud.test.ts › map box and radar are hidden outside live and paused`
- `hud.test.ts › the map box has a mapbox-floor text element that reads "Floor N" for the player's floor`

### BL-96 Radar (everything in gun range, deliberately rough)
P1 · Building (commits b165913, 93bac86, 982edaa; the numbers stay Proposed) · Owner request 2026-12-05 ("a small radar showing everything in gun range, less accurate, walls drawn simply"); supersedes the minimap of BL-62 together with BL-95; BL-59, BL-95

Decided 2026-12-06 (owner approved the draft): the radar turns with the view (what is ahead is up), unlike the north-up map box; and Echo Ping (BL-59) makes the radar's enemy blips exact for 20 s. The numbers below stay Proposed (defaults the owner may change at PLAYTEST).

- HUD, right side under the kill feed, round, 170 px across, at `right:24px; top:160px; width:170px; height:170px` (the kill feed is at top 12 px, 5 lines of 18 px; the ammo and slot labels stay at the bottom right), centred on the player and turning with the view (it uses `yaw`, NOT `aimYaw`: `aimYaw` is `yaw` plus recoil and would make the radar jitter on every shot; spec review round 2 replaces the earlier `aimYaw` decision). Hidden while the player is dead: `radarModel` returns `null` for a dead viewer and the HUD hides the radar node with `display: none` (the node is kept, C14). Its range in metres is the held gun's `rangeFar` (`GUNS`, `tuning.ts`): `rangeFar` 0 gives 80 m, otherwise clamp(`rangeFar`, 20, 80) (Longwatch 80, Petrel 20, Kestrel 45, Hornet 25); a held item with no gun (null weapon) gives 20 m. (From BL-101 these constants live in `tuning.ts` beside `guardReach`, not in `selectors.ts`.) Attachments are not built; the base gun number counts. The range test is 3D distance (as the gun).
- It shows living fighters inside that range: team-mates at their exact position (blue); enemies as orange blobs drawn at the exact position snapped to its 3 m cell centre: cell = floor(x / 3), centre = (cell + 0.5) x 3, the same for z, with no hold and no refresh timer, so `radarModel` stays pure and they are close but not exact. Fighters on another floor are dimmer and carry their floor number.
- Walls: boxes whose top y is at least 1.5 m, whose thickness (max y − min y) is at least 0.5 m whose material is not glass, that do not lie inside any `flights` footprint of the map's `buildings` (C8; so stair treads are not drawn), and that overlap the square around the radar circle, are drawn as plain grey footprints (the canvas clips them), with no windows, no stairs and no water (rougher than the map box). Slabs are 0.2 m thick, so they are not drawn; window headers keep the outline of a wall closed.
- Echo Ping (BL-59) for 20 s: enemy blobs become exact, drawn as sharp dots; the range stays the gun's range (the map box already shows all).
- Pure model `radarModel(state, map, viewerId)` in `src/sim/selectors.ts` returns `null` when the viewer is dead, otherwise `{ radius, blips: {id, team, bearing, dist, floor, exact, sameFloor}[], walls: {corners: [x, z][]}[] }`; it uses no random number and no clock (R1). `bearing` is in degrees, clockwise, 0 to 360, 0 = straight ahead, from `yaw`. `dist` is the flat (x, z) distance of the snapped position, for drawing; the range test uses the exact 3D distance. `exact` is always true for a team-mate; for an enemy it is true during Echo Ping only, and its `bearing` and `dist` are computed from the snapped position (the exact one during Echo Ping). Echo Ping reads `echoUntilTick[viewer.team]` (C7). `sameFloor` = `floorOf(blip y)` equals `floorOf(viewer y)`. Each wall is returned already rotated into the viewer's frame as four corners, `corners: [x, z][]`, offsets from the player with +forward drawn up (replaces round 2's unrotated `{x0, z0, x1, z1}`); the HUD only paints them. The canvas has `data-test="radar"` (C14).

Acceptance:
- `radar.test.ts › the radius is 80 m for rangeFar 0 and otherwise rangeFar clamped to 20..80 m: Longwatch 80, Petrel 20, Kestrel 45, Hornet 25; a null weapon gives 20`
- `radar.test.ts › a dead player has no radar: radarModel returns null`
- `radar.test.ts › a fighter beyond the range (3D distance) is not listed; one inside is`
- `radar.test.ts › a teammate is listed at its exact position; an enemy at x 10.2 is drawn at 10.5 and one at 11.9 also at 10.5 (the centre of its 3 m cell)`
- `radar.test.ts › during Echo Ping the enemies are exact; at tick echoUntil they are rough again`
- `radar.test.ts › the player's yaw turns the model: an enemy straight ahead has bearing 0 whatever the yaw, one to the right 90, and recoil (aimYaw) does not change the bearing`
- `radar.test.ts › dist is the flat distance of the snapped position, the range uses the 3D distance, and sameFloor compares floorOf of the blip and of the viewer`
- `radar.test.ts › only boxes with top y at least 1.5 m, thickness at least 0.5 m, not glass, not inside a flights footprint, that overlap the square around the radar circle are listed as walls, as four corners each, offsets from the player`
- `radar.test.ts › a wall straight ahead is drawn above the centre whatever the yaw` (to be written in this task; the corners are rotated into the viewer's frame, +forward up)
- `hud.test.ts › the radar node is kept with display none while the player is dead`
- `hud.test.ts › the HUD has a radar (data-test radar) with style right:24px; top:160px; width:170px; height:170px, which does not cover the kill feed`

### BL-97 Choosing the map
P1 · Building (commits 43015b9, c6421aa, 41cc02d, 982edaa) · Owner request 2026-12-05/06; BL-92, BL-75

Decided 2026-12-06 (owner approved the draft): a new map with Saltworks kept, Longshore the default (see BL-92).

- `src/map/index.ts` lists the bundled maps: saltworks, longshore (static imports, no fetch). `?map=saltworks` or `?map=longshore` picks one at page load, by `parseMapParam(search): MapId` in `src/map/index.ts` (default `'longshore'`); `?map=` alone does NOT auto-start a match and keeps the click-to-start overlay (BL-11; `?map=saltworks&seed=1` has a start parameter and starts a match on Saltworks; `parseStartParams` is unchanged, its `ui.test.ts` `toEqual` stays). `createGame(map)`, the renderer and the HUD use that map. `src/main.ts` stops importing `saltworks` directly. "Default map" means only `main.ts` and the robot: tests pass an explicit map (they import saltworks or an arena). The choice is by URL only: no menu, no switching during a session (builder default, owner may change at PLAYTEST).
- The robot keeps working on both: `ai-agent/agent.js --map saltworks|longshore` (default longshore; line 325 now reads `maps/saltworks.json` and reads the chosen map instead; the matrix runs on the map given by `--map`); its path finder follows the waypoint graph, so it can use stairs. The map choice lives in `ai-agent/lib/maps.js`: an allowlist of map ids (no file path is built from the input), `loadMap(id)` (an unknown id throws), `mapIdOfLog(lines)` (the `mapId` of the `run` line; none gives `'saltworks'`) and the robot's copies of `floorHeight` and `slab` (BL-95; `report.js` cannot be imported by Vitest, which includes `ai-agent/lib/**/*.test.js`, so the logic is tested in `ai-agent/lib/maps.test.js`). The robot opens the page with `` page.goto(`${URL}/?map=${id}`) ``; an unknown `--map` stops the agent with an error. `agent.js` writes `mapId` in the `run` line (C14); `ai-agent/report.js` reads it per log file (one map per log; a log without it counts as saltworks). `nearestWaypoint` lives in `ai-agent/lib/geom.js` and gains the same-level rule there (flat and |dy| < 1.0 m, BL-94; the clear-line preference of the old `nearestWaypoint` stays: on the level, the nearest with a clear line, else the nearest; when no waypoint is on the level, the same over all waypoints by 3D distance). In `ai-agent/lib/decide.js`, the waypoint pop and the roam goal choice use the same-level rule too, and the 20 m "far" filter of the replan uses 3D distance.
- `__game.state()` gains `mapId` (C7).

Acceptance:
- `map.test.ts › parseMapParam reads map=saltworks and map=longshore, anything else gives longshore`
- `ui.test.ts › parseStartParams is unchanged: ?map= alone does not auto-start a match`
- `ui.test.ts › ?map=saltworks&seed=1 starts a match on Saltworks` (in `src/ui/ui.test.ts`, the file that tests `parseStartParams`)
- `debug.test.ts › state() has mapId`
- `maps.test.js › loadMap reads each bundled map by id, throws on an unknown id, and a Longshore log with all positions in bounds reports 0 out-of-map` (`ai-agent/lib/maps.test.js`, because `report.js` cannot be imported)
- `maps.test.js › mapIdOfLog reads a log with no mapId in its run line as saltworks, and a log with mapId longshore as longshore`
- `maps.test.js › the robot's map ids equal the game's` (imports the ids of `src/map/index.ts` if Vitest can, else reads the `maps/` folder)
- `maps.test.js › the robot's copy of floorHeight and slab equals WORLD in tuning.ts` (BL-95)
- `scope.test.ts › the maps are static imports, no fetch`
- `decide.test.js › nearestWaypoint skips a waypoint on another level` (`ai-agent/lib/decide.test.js` imports `geom.js`, and no geom test file exists)
- `decide.test.js › the robot's route on Longshore reaches a waypoint on floor 3` (`ai-agent/lib/decide.test.js`: the path over the edges from the team A spawn reaches floor 3, and `decide` drops each waypoint of it in turn)

### BL-98 Figure v2
P1 · Building (specs 2026-12-06; code on `feature/gameplay-pass`, commits 5527381, 7375e26, 6402f83, 372f3e5, 7121600, d265b06; the look is an owner check at PLAYTEST) · Owner decisions 2026-12-06 (style blocky but detailed; fixed bent elbows; knee crouch; team colour on vest and sleeves; small neutral backpack); BL-13, BL-14, BL-20, BL-41, BL-73, BL-88; study `tmp/figures-guns/study.md`

Bots, and the player's team seen from the camera, MUST be drawn with a more detailed humanoid figure than BL-88's first one. Style: blocky but detailed, meaning flat-sided parts (boxes, a few chamfers) with real proportions, no smooth rounded limbs. Built in code from Three.js geometry only; no scan, no copied model, no downloaded asset, no reference file in the repo (BL-13, BL-14). **Drawing only:** the hit box (0.6 x 1.8 x 0.6, 1.2 m crouched, `BODY.width`), the hit zones of C3 and BL-20, stay exactly as they are, and no file under `src/sim/` changes for BL-98 to BL-100 (the only `src/sim` changes in this task are BL-101's, and the BL-33 re-plan and BL-91 guard-spot rules of 2026-12-07: `bots.ts`, `tuning.ts`, `selectors.ts` (where `radarModel` calls `guardReach`, and the `RADAR` constant moves out of it into `tuning.ts`, BL-101), and their tests, plus `nav.ts` (the function `lift` is exported, because the BL-33 re-plan and the BL-91 guard spot in `bots.ts` use the same raised line-of-sight height), `match.test.ts` (30 s timeouts for the long simulations) and `determinism.test.ts`, whose bodyguard replay test runs 3600 ticks instead of 1800 so that the bodyguard's new GUARD/ENGAGE changes are covered by it).

**Parts and sizes** (metres, standing, feet at y 0, facing -z, hip pivot at y 0.90; a part sits at the height of the real thing, within about 0.03 m of the numbers of this table, which are the authority; the 2026-12-06 study is background only and no test depends on it):

| Part | Size and place | Notes |
|---|---|---|
| Helmet | 0.25 wide x 0.27 deep x 0.25 tall, y 1.55 to 1.80; a front brim 0.04 m beyond the shell at y 1.64 to 1.68; a dark visor strip 0.20 x 0.05 under the brim at the front (face direction cue) | blocky shell; the default is a low-segment sphere or a chamfered shell; a plain box helmet needs a lean near 0.70 rad to stay under 1.23 m crouched and within |z| 0.42 (the crouch tests below decide, within their tuning range); chin strap and ear guards are optional and under 12 triangles each |
| Neck | 0.09 x 0.08 x 0.09, y 1.47 to 1.56 | closes the 0.03 m gap of BL-88's figure; helmet colour token |
| Vest | 0.28 wide at the shoulder (y 1.47), 0.23 at the waist, 0.46 tall (y 1.01 to 1.47), 0.24 deep (0.22 at the waist); collar, two shoulder pads, a back plate | team colour (the collar, the shoulder pads and the back plate are part of the vest and carry the team token) |
| Pouches | 3 to 5 boxes 0.05 to 0.18 m, 0.05 deep, on the chest and the belt (two magazine pouches 0.10 x 0.15, one flap pouch 0.14 x 0.18) | neutral gear colour; parts under 0.10 m are only visible within about 10 m, that is accepted |
| Belt and pelvis | 0.32 x 0.14 x 0.20, y 0.90 to 1.04 | neutral, gear colour token (pelvis and belt) |
| Backpack | 0.30 wide x 0.35 tall x 0.14 deep, y 1.05 to 1.40, behind the vest (z +0.12 to +0.26), no lid detail | small, neutral gear colour; stays inside the 0.30 m box face |
| Upper arm | 0.30 long, cross-section 0.075 to 0.09 square, from the shoulder pivot (y 1.47, x ±0.165); points down and slightly back or forward, as the glove test below requires | sleeve, team colour |
| Forearm | 0.27 long, cross-section 0.075 to 0.08 square | sleeve, team colour; elbow bent 90 to 110 degrees (the interior angle between upper arm and forearm), FIXED (baked into the arm mesh, no elbow pivot); the two forearms converge so the gloves end at |x| 0.04 to 0.10 (the gun is at x 0) |
| Hand | glove 0.085 x 0.07 x 0.12 allowed (it was 0.09 x 0.08 x 0.12) beyond the end of the forearm (the last 0.12 of the 0.39 m from the elbow) | glove colour token `0x7a6e5a` (tan), not team colour; the size numbers of the arm and glove rows are maxima, so that the 0.42 m width holds |
| Thigh | hip to knee 0.44 (hip y 0.90, knee y 0.46), 0.18 wide x 0.16 deep, a thigh pocket 0.04 proud on the outside | neutral trousers (the pocket uses the trousers token) |
| Shin | knee to sole 0.46, 0.14 wide x 0.14 deep at the knee, 0.13 at the calf; knee pad 0.02 proud; boot 0.10 wide x 0.28 long (0.20 ahead of the ankle, 0.08 behind it), 0.20 high, sole 0.03, toe cap (the toe cap stays inside the boot's 0.28 x 0.20 envelope; the toe is the sole's front lower edge) | neutral trousers and a darker boot colour (the knee pad uses the trousers token; the toe cap and the sole use the boots token); the boot is part of the shin mesh |

Arm chain from the shoulder pivot: upper arm 0.30, forearm 0.27, glove 0.12 beyond the forearm. The builder tunes the angles inside the ranges above against the glove test below. Standing at yaw 0, `body`, thighs and shins lie inside the 0.6 x 1.8 x 0.6 box; the arms lie within |x| 0.30 and |z| 0.35 (glove tips at the gun; the gloves themselves at |z| 0.34 at most, so the yaw-45 rule of 0.35 holds). Glove vertices are the vertices that carry the glove colour token (here, in BL-99 and in BL-100). The arm's forward end is the glove vertex with the lowest z.

Shoulder width (vest and both sleeves) at most 0.42 m, as in BL-88 (the references show 0.46 to 0.50; the owner's 2026-12-06 decisions kept 0.42, and 0.46 may be chosen at PLAYTEST if the figures look thin). Standing, everything stays inside the 0.6 x 0.6 footprint at yaw 0. At yaw 45 degrees the axis-aligned bounds of a rotated body exceed the box by geometry, so the test there is a distance test: every vertex of `body` and the arms is within 0.35 m horizontally of the vertical centre line (the far corner of the footprint, x 0.21 at the shoulder and z +0.26 at the backpack, is 0.33 m from the centre line).

**Construction.** 8 meshes per figure and no more: `body` (helmet, visor, neck, vest, pouches, belt, pelvis, backpack), `armL`, `armR`, `thighL`, `thighR`, `shinL`, `shinR`, `gun` (the gun is BL-99's mesh for the actor's class). Pivots are plain `THREE.Group`s that are not counted as meshes: `hipL`, `hipR` (y 0.90, x ±0.09), `kneeL`, `kneeR` (child of the hip pivot, 0.44 below it), `shoulderL`, `shoulderR` (y 1.47). Each figure has ONE material, `MeshLambertMaterial({ vertexColors: true })`, shared by its 8 meshes, so that the death fade (BL-40), which sets `opacity` and `transparent` on the material, still works per figure; two figures never share a material. Colours are baked into the vertex colours; the geometry of `body` and of the two arms is built once per team (two cached sets, Meridian and Ashfall), the thighs and shins once, and each gun once per class, and every figure reuses them (no per-figure geometry).

**Budget.** At most 900 triangles per figure with its gun. Per mesh, so that the sum fits: `body` at most 360, an arm at most 56, a thigh at most 36, a shin at most 64, the gun at most 200 (BL-99): 360 + 112 + 72 + 128 + 200 = 872. The helmet is at most about 100 triangles (today's sphere is 252), which is what keeps `body` under 360. Draw calls: 8 per figure. Saltworks has 11 figures (88), Longshore 15 (120). With BL-88's other draw calls this makes about 200 on Saltworks and about 232 on Longshore, under BL-41's limit of 300 (BL-88 tally, BL-102).

**Colours (tokens).** Team: Meridian `0x5b8db8`, Ashfall `0xd9822b` (BL-73), on the vest (the collar, both shoulder pads and the back plate included) and on both sleeves (upper arm and forearm) and nowhere else. Neutral (lifted by BL-102; they were trousers `0x3d4348`, helmet and neck `0x4a5148`, gear `0x2c3136`, boots `0x1f2326`, gloves `0x15191c`, gun `0x222628`): trousers `0x555d63`, helmet and neck `0x5f6a58`, gear (pouches, belt, pelvis, backpack) `0x434a50`, boots `0x3a4146`, gloves `0x7a6e5a` (tan; a token of their own, owner 2026-12-06, shared with the first-person gloves of BL-100 and distinct from the gun's dark parts `0x30373c`, which are unchanged), visor `0x101820` (unchanged, a dark cue by design), gun `0x4a5258`. The thigh pocket and the knee pad use the trousers token; the toe cap and the sole use the boots token. The constants the look test reads are exported: `NEUTRAL_TOKENS` (`actors.ts`), `GUN_TOKENS` (`guns.ts`) and `VIEW_TOKENS` (`viewgun.ts`). The values are defaults (owner may change at PLAYTEST); the rule is that the team colour is on the vest (incl. collar and shoulder pads) and sleeves only, and that helmet, boots, gloves, gear and gun have no team colour.

**Crouch (knee crouch).** The figure keeps full leg length: the legs are never scaled (the `CROUCH_LEG_SCALE` trick is removed) and the figure bends at the hips and the knees. Numbers (from the game's constants and the study's calculation: standing hip 0.90, body above the hip 0.90, lean 0.58 rad leaves 0.75): the rig is lowered by 0.45 (`CROUCH_DROP`, hip at y 0.45) and sits back by 0.20 (`CROUCH_BACK`); the upper body leans forward 0.58 rad (`CROUCH_LEAN`, 33 degrees) with the hunch of 0.07; each thigh turns forward 62 degrees (1.08 rad) from the vertical about the hip pivot and each knee bends 120 degrees (the shin 58 degrees back from the vertical), which puts the knee 0.39 m ahead of the hip, so at z -0.19 from the box centre (the box face is at -0.30, margin 0.11 for the 0.08 half-depth and the 0.02 knee pad), and the ankle under the hip. A crouched figure is 1.2 m tall (BL-88, unchanged). The builder may change these angles by a few degrees, the lean within 0.58 to 0.75 rad, and `CROUCH_BACK` within 0.17 to 0.25 m (so the knee margin to the box face is at least 0.08 m; at 0.25 the pelvis rear may reach z +0.35, inside the |z| 0.42 body bound, drawing only) to satisfy the tests below, so that the crouched figure (all 8 meshes) stays at y 1.17 to 1.23; the box and the 1.2 m height do not move. The hunch direction is as in the code today: the upper body moves back (+z) by the hunch 0.07. Because the boot rides the shin at 58 degrees, its toe (the sole's front lower edge) goes below the floor in the crouch by at most 0.18 m: this is the cost of the owner's choice of 8 meshes (the boot is part of the shin mesh), judged at PLAYTEST; the fallback, separate boot meshes (10 meshes per figure, BL-88's old cap), needs the owner.

**Walk and sprint.** Swing comes from the hip and knee pivots; the arms are fixed (baked elbow) and keep the gun, with the small shoulder sway of BL-88. The phase rule of BL-88 is unchanged (a phase per actor id in render memory, `speed / 1.5` cycles per second while the pose is `walk` or `sprint`; `ActorViews.update(state, dtSec)`). Walk: thighs swing 0.61 rad (35 degrees) either side of the vertical in opposite phase. With s = sin(2 pi phase) for the left leg (and -s for the right), the thigh angle is 0.61 s (forward positive); the knee bend is 0.09 + 0.17 s when s >= 0 (the leg is forward) and 0.70 (-s) when s < 0 (the leg is back); a step of 0.09 rad at s = 0 is allowed; a knee never bends the wrong way (bend never below 0). Sprint (new pose, `actorPose` returns `sprint` when `actor.sprinting` is true and the horizontal speed is 0.5 m/s or more, after `dead` and `crouch`): the same with the thigh angle 0.87 s and the knee bend 0.09 + 0.17 s forward and 1.22 (-s) back (up to 70 degrees), the upper body leans forward 0.17 rad about the hip (the arms and the gun lean with it). Idle: breathing sway as in BL-88, knees straight (bend 0). Death (BL-40): the figure falls over 0.35 s around its feet with all 8 meshes attached and fades out by the one material, gone at 2.0 s.

Acceptance (all in `src/render/actors.test.ts`, no browser, except where a line names another file):
- `actors.test.ts › the figure is 8 meshes named body, armL, armR, thighL, thighR, shinL, shinR and gun` (replaces the 9-mesh test)
- `actors.test.ts › each figure has exactly one material, vertexColors true, shared by all 8 meshes; two figures do not share a material; setting one figure's death fade leaves the other at opacity 1`
- `actors.test.ts › the death fade still works with one material: a figure dead for 1.75 s has material opacity below 1 and transparent true, and is not visible at 2.0 s` (extends the existing death test; written in this task, with the sim's fade unchanged (BL-40: `DEATH.body` 2.0 s with `DEATH.fade` 0.5 s, so the fade starts at 1.5 s): a figure dead for 1.0 s has opacity 1; dead for 1.75 s its material opacity is below 1 and `transparent` is true; at 2.0 s it is not visible) The fade must also show on screen: three.js keeps a program built for an opaque material (`OPAQUE`, alpha forced to 1) until the material's `version` changes, so the view sets `needsUpdate = true` on the figure's material in the tick its `transparent` flag changes (to true when the fade starts, to false when the figure is drawn again at full opacity); the test checks that `material.version` rises when the fade begins
- `actors.test.ts › a figure is at most 900 triangles with its gun (every gun class), and per mesh at most 360 body, 56 arm, 36 thigh, 64 shin, 200 gun`
- `actors.test.ts › body, arm, thigh and shin geometry is built once per team: two figures of the same team have the same geometry objects for body, arms, thighs and shins, and for the gun of the same class; left and right parts are separate cached geometries (mirrored by building the vertices, never by a negative scale), so the comparison is left with left and right with right`
- `actors.test.ts › twelve figures add at most 96 meshes and 96 draw objects; on Longshore 15 figures add at most 120` (replaces the 120 and 135 tests)
- `actors.test.ts › a standing figure's `body`, thighs and shins lie inside 0.6 x 1.8 x 0.6 at yaw 0 (the arms are not in the box clause: they lie within |x| at most 0.30 and |z| at most 0.35, so the gloves may pass the box face by up to 0.05 m at the gun), every vertex of `body` and the arms is within 0.35 m horizontally of the vertical centre line at yaw 45 degrees, no vertex of any mesh is below y -0.01, thigh and shin vertices are at y 0.90 or lower and belt and vest vertices at y 0.90 or higher (BL-88's limb-zone line, kept), the arms lie within |x| at most 0.30 and |z| at most 0.35, the vest and sleeves are at most 0.42 m wide, the vertices with the helmet colour token lie at y 1.47 to 1.80 (the neck included) and the helmet shell (those at y 1.55 or higher) reaches y 1.80 within 0.02, the gloves lie within |z| at most 0.34, and the backpack (gear-colour vertices behind the centre line) ends at z +0.26 or less` (replaces BL-88's parts-inside-the-box test)
- `actors.test.ts › standing, the sole of each shin is at y 0 within 0.01 m, the knee pivot is 0.44 m below the hip pivot, the thigh is 0.44 m and the shin 0.46 m long within 0.02 m`
- `actors.test.ts › a crouching figure is 1.2 m tall (the highest vertex of all 8 meshes is at y 1.17 to 1.23; boot vertices below the floor are not counted)` (BL-88, kept)
- `actors.test.ts › a crouching figure keeps full-length legs: scale of every thigh and shin mesh and pivot is 1 in all axes`
- `actors.test.ts › a crouching figure's knee is bent 120 degrees within 5 degrees (the angle between the hip-to-knee and knee-to-ankle directions, read from the world matrices of the hip and knee pivots: thigh 62 degrees forward plus shin 58 degrees back; the knee-to-ankle direction is the knee pivot's local -y axis in world space), its hip pivot is at y 0.45 within 0.02, and its knee pivot is inside the hit box with at least 0.08 m margin to the box face at z -0.30`
- `actors.test.ts › a crouching figure's thighs and shins lie inside |x| and |z| at most 0.30 (the boot toe counts)` (replaces the two existing crouch tests)
- `actors.test.ts › a crouching figure's body vertices lie within |x| at most 0.30 and |z| at most 0.42, the upper body is moved back (+z) by the hunch 0.07 as in the code today (the lean carries the helmet and the backpack past the box face; drawing only, the hit box is unchanged)`
- `actors.test.ts › in the crouch no vertex of body, the arms, the thighs or the gun is below y -0.01, and the shins' boot part is below the floor by at most 0.18 m (toe down; the cost of the 8-mesh choice, judged at PLAYTEST)`
- `actors.test.ts › a crouching figure leans forward: the body's helmet is in front of (lower z than) its pelvis` (kept, now on the `body` geometry: the helmet vertices (helmet colour token) against a pelvis-band selection, the vertices at y 0.90 to 1.04 in the standing frame, excluding the backpack, with z less than +0.12)
- `actors.test.ts › a walking figure's thighs swing +-0.61 rad in opposite phase, the back-swinging knee bends between 0 and 0.70 rad and reaches at least 0.6 rad at some phase, the forward knee bends between 0.09 and 0.26 rad, no knee bend is below 0, no vertex of `body`, the arms, the thighs or the gun is below y -0.01 and the boot vertices of the shins (the boot-colour vertices) are not below y -0.05 (the rigid boot's toe in the stance phase), and the shoulder pivots do not swing (only sway); the test samples 64 phases per cycle and checks the thigh and knee formula (s = sin(2 pi phase), knee 0.09 + 0.17 s forward, 0.70 (-s) back)`
- `actors.test.ts › actorPose returns sprint when sprinting is true and speed is 0.5 m/s or more, walk when not sprinting, crouch for a crouching sprinter, dead for a dead one` (replaces the pose-name line's list; the idle, walk, crouch, dead lines of BL-88 stay)
- `actors.test.ts › a sprinting figure's thighs swing +-0.87 rad, a knee bends up to 1.22 rad, the body leans forward 0.17 rad within 0.02, using the sprint formula above at 64 phases per cycle, no vertex of `body`, the arms, the thighs or the gun is below y -0.01 and the shins' boot-colour vertices are not below y -0.05, and `body` and the arms lie within |x| at most 0.30 and |z| at most 0.35 (the 0.17 rad lean carries the brim and the gloves past the face; drawing only; the legs may leave the box by the stride; the gun is excepted from the box, but its muzzle stays within z -0.80 in the sprint pose, BL-99)`
- `actors.test.ts › the swing phase advances by speed / 1.5 cycles per second in walk and in sprint, and not in idle, crouch or dead` (BL-88's phase test, widened)
- `actors.test.ts › team colour is on the vest and both sleeves and on nothing else: for each team, every vertex of armL and armR that does not carry the glove token carries the team token, and the glove-token vertices have z within 0.15 m of the arm's minimum z, the vest vertices of body (collar and shoulder pads included) have it, and no vertex of the helmet, neck, belt, pelvis, pouches, backpack, thighs, shins or gun has it` (replaces the torso-and-arms colour test; vertex colours compared with `new THREE.Color(token)`)
- `actors.test.ts › each arm's forward end (the glove vertex with the lowest z) lies within 0.10 m of the bounding box of the gun mesh (0.12 m for the pistol class), for every gun class, standing idle and crouched; the glove vertices are the vertices that carry the glove colour token` (the hands hold the gun; the elbow is baked, so the numbers are tuned against this test; the bound is feasible with little slack, so the builder tunes the arm angles against it)
- `actors.test.ts › the figure's footprint, height and zones equal the hit box: BODY.width is 0.6, standing 1.8, crouched 1.2, and no file under `src/sim/` changes for BL-98 to BL-100: `git diff 69e090d -- src/sim` touches only `bots.ts`, `tuning.ts`, `bots.test.ts`, `tuning.test.ts` (and `selectors.ts` only where `radarModel` calls `guardReach`), the changes of BL-101, and the files of the 2026-12-07 rules: `nav.ts` (`lift` exported, used by the BL-33 re-plan and the BL-91 guard spot in `bots.ts`), `match.test.ts` and `determinism.test.ts` (timeouts, and the longer bodyguard replay)` (the last part is a review step, not a Vitest line; the first three are `tuning.test.ts` and `damage.test.ts` lines that stay unchanged and keep passing: `damage.test.ts › zone boundaries: a ray at y 1.56 m is head, 1.0 m body, 0.8 m limb (standing)`)
- `render.test.ts › the scene of the 93-box map with 11 figures, 64 bullet holes and every effect at its maximum counts under 300 draw calls (the tally, about 200)` and `render.test.ts › a Longshore scene with 15 figures stays under the BL-41 draw-call limit (about 232)` (both updated: the counts change; the counting method is BL-88's, plus the visible objects whose `castShadow` is true for the shadow pass, BL-102; `render.test.ts` counts visible `Mesh` and `InstancedMesh` objects)
- Look of the figures (does it look like a soldier, readable at 10, 20 and 40 m, team colour read, not a copy of a known game): owner check at PLAYTEST.

---

### BL-99 Gun models v2 (8 classes)
P1 · Building (specs 2026-12-06; code on `feature/gameplay-pass`, commits 63f9f65, 5527381, 372f3e5; the launcher picture gate is still open) · Owner decisions 2026-12-06 (8 classes; every gun told apart by outline; keep BL-88's length rule; launcher drawn from a description and shown before it counts); BL-13, BL-81, BL-88, BL-89, BL-98

The held gun of a figure MUST be drawn from one of 8 gun classes, each with its own model, instead of BL-88's six boxy classes. Gun numbers (damage, range, rpm, magazine, reload, spread, recoil, zoom), firing, hit boxes and tuning rows are unchanged: this is drawing only. Original shapes, built in code (BL-13); no reference file is copied into the game.

| Gun | Class (new) | Was (BL-88) |
|---|---|---|
| kestrel | rifle | rifle |
| hornet | smg | smg |
| wren | smg | smg |
| breaker12 | shotgun | shotgun |
| harrier | marksman | sniper |
| longwatch | sniper | sniper |
| gannet | lmg | rifle |
| hailstone | lmg | rifle |
| p10 | pistol | pistol |
| petrel | launcher | launcher |

`GUN_CLASS` (a record from gun id to class) lives in render code and has a row for every id of `GUNS` in `tuning.ts`; `gunClassOf(weapon)` still falls back to `rifle` for an unknown or null weapon. `GunClass` is the union of the 8 names.

**Length rule (BL-88 kept).** A gun reaches at most 0.5 m ahead of the hit box face: the bound is on the gun's bounding box, not on the barrel axis. With a gun drawn from z -0.05 (the rear of the gun, at the chest) its muzzle end is at z -0.80 at the most, so no gun is longer than 0.72 m (butt to muzzle): the sprint pose (BL-98) leans the upper body forward 0.17 rad about the hip, with the gun at hip-local (0, 0.20, -0.05), which carries the muzzle of a 0.72 m gun to z -0.79 (a 0.75 m gun would reach -0.82). The launcher is 0.70 m, because its 0.15 m tube top reaches z -0.805 at 0.72 in the sprint lean. The idle sway (0.012 rad about the hip, upper body only, idle only, not in sprint) adds a little; the test uses +-0.012. Long guns are drawn shorter than real (real rifles 0.84 to 0.89 m, snipers about 1.1 m). The rule holds standing, crouched, sprinting and with the idle sway (the gun leans with the upper body). Guns point along -z. Model frame: the rear end of the gun at z 0, the muzzle at z -length, the grip position per class (not at the origin). Mount: the `gun` mesh at figure coordinates (0, 1.10, -0.05), which is (0, 0.20, -0.05) in the upper-body group whose origin is the hip (today's place); model frame: the rear end at z 0, the muzzle at z -length, y 0 on the barrel axis, x 0 on the centre line; so the muzzle is at z -0.05 - length, at most -0.80. The shoulder rest angles are tuned by the builder against the glove test of BL-98 (each glove within 0.10 m of the gun's bounding box, 0.12 m for the pistol class).

**Module.** `src/render/guns.ts` exports `GunClass`, `GUN_CLASS`, `gunClassOf`, `gunGeometry(cls)` (third person, built once per class), `viewGunGeometry(cls)` (first person: returns `{ gun, spare, hands }`, the three geometries, built once per class) and `silhouette(geometries: BufferGeometry[], view: 'side' | 'top', cell: number): Set<string>` (the shared silhouette helper the tests use; it rasterises filled triangles into cells; BL-100 passes [gun, spare] with the cell 0.01 m; third person uses 0.02 m); `actors.ts` and `viewgun.ts` import from it.

**Colours.** Gun body `0x4a5258` (BL-102; it was `0x222628`); darker parts (grip, magazine, rails) `0x30373c` (was `0x15191c`); the launcher tube may use the gear colour `0x434a50` (was `0x2c3136`).

**Classes.** Lengths are butt to muzzle in metres, triangles are for the one merged mesh (the whole gun is one mesh with vertex colours, one gun colour with a few darker parts; every class stays within 40 to 200 triangles). The parts are what makes the class readable in the side view (the 2026-12-06 study, `tmp/figures-guns/study.md`, section 3); the first part listed for each class is the cue to keep if the budget is tight.

| Class | Length | Triangles | Parts that make the outline |
|---|---|---|---|
| pistol | 0.18 | 40 to 60 | slide on top of a narrower frame, trigger guard, slightly angled grip, muzzle step |
| smg | 0.45 | 60 to 100 | short body, short or folding stock, a long straight magazine, pistol grip, short barrel stub, a forward grip or short handguard |
| rifle | 0.70 | 90 to 150 | stock, pistol grip, a curved box magazine hanging under the receiver, a thick ribbed handguard, a thin barrel, a front sight post, a top rail with a small optic or a carry handle |
| shotgun | 0.72 | 80 to 120 | a full stock with a wrist, no magazine under the receiver, two thin tubes one above the other with a gap (barrel over the magazine tube) and a pump forend ring; plain thin silhouette |
| marksman | 0.72 | 90 to 140 | rifle body with a stock and cheek rest, a mid-length thin barrel, a medium scope (about 0.20 long) on the top, a short magazine; no bipod |
| sniper | 0.72 | 100 to 160 | the longest thin barrel in the set, a stock with a cheek rest, a big scope tube (about 0.26 long, wider at both ends) on top, a bolt handle, no magazine below the receiver |
| lmg | 0.72 | 130 to 200 | a box magazine under the receiver (about 0.10 wide x 0.10 tall), a bipod folded under the handguard, a carry handle on top of a barrel shroud, a stock; the box magazine and the bipod are the two cues that separate it from a rifle |
| launcher | 0.70 | 70 to 110 | a wide tube (0.15 x 0.15, drawn from the owner-approved description), a flared rear end wider than the tube (venturi), a front end narrower or capped, a pistol grip under the middle, a simple side or top sight |

The launcher is drawn from this description only (no reference exists). **It is not done until the owner has seen a picture of it and said yes** (owner check); the gate covers the third-person AND the first-person launcher. Owner 2026-12-06: the third-person launcher is approved; the first-person launcher is refined (BL-100: the tube at most 0.12 m wide, the flared rear end reading as a ring) and its picture is shown again; it counts as done only after that yes. The picture is a headless screenshot (Playwright, files served by `page.route`, no server) of both models, saved under `<scratch>/figures-guns/shots/`, made after the models and shown in the task report.

Launcher picture (blocking acceptance line): the owner has said yes to the third-person launcher picture (given 2026-12-06) and to the refined first-person launcher picture (still to be shown) before BL-99 and BL-100 count as Built (the pictures are made by a script under `<scratch>/figures-guns/`, headless, no server). The PLAYTEST look check below stays separate.

Acceptance (`src/render/guns.test.ts`, new file; no browser, except where a line names another file):
- `guns.test.ts › GUN_CLASS has a row for every gun id in GUNS and for no other id, and the classes used are exactly the 8 names: rifle, smg, shotgun, marksman, sniper, lmg, launcher, pistol`
- `guns.test.ts › the class of each of the ten guns follows the table above (kestrel rifle, hornet and wren smg, breaker12 shotgun, harrier marksman, longwatch sniper, gannet and hailstone lmg, p10 pistol, petrel launcher), and gunClassOf(null) and gunClassOf('nope') are rifle` (replaces BL-88's class-table test in `actors.test.ts`)
- `actors.test.ts › the held gun class of a figure follows the table for each of the ten guns, checked with an actor given the Petrel (launcher) or the Hailstone, since bots never carry them` (BL-88's test, widened; reads `userData.gunClass` of the `gun` mesh)
- `guns.test.ts › each class's third-person gun is one merged geometry with at least 40 and at most 200 triangles, inside the class's own range in the table`
- `guns.test.ts › each class's gun is at most 0.72 m long and its bounding box does not go beyond z -0.80, both modelled (rear end at z 0, muzzle at z -length) and mounted at (0, 1.10, -0.05) on a standing figure at yaw 0, crouched at yaw 0, sprinting (the upper body leaned 0.17 rad about the hip, the gun at hip-local (0, 0.20, -0.05)) and at the extremes of the idle sway (+-0.012 rad about the hip, standing idle only); the bound is on the bounding box` (the 0.5 m rule; extends BL-88's `at most 0.5 m beyond the box` line to the crouch, the sprint and the sway)
- `guns.test.ts › each gun length is the table value minus 0.03 m up to the table value, never above it (so 0.72 never becomes 0.75) (pistol 0.18, smg 0.45, rifle 0.70, shotgun 0.72, marksman 0.72, sniper 0.72, lmg 0.72, launcher 0.70)`
- `guns.test.ts › all 8 classes can be told apart by outline: the side silhouettes (the geometry projected onto the z-y plane, rasterised as filled triangles in 0.02 m cells by the test) differ pairwise by at least 25% of the union of their cells (1 minus intersection over union), and the same holds for the top silhouettes of the three pairs that are closest in side view` (the 25% is a default for third person, and 20% for first person in BL-100; if a pair cannot reach it, the builder reports the pair and the value to the owner before relaxing it, no silent change; the test uses `silhouette` from `src/render/guns.ts`)
- `guns.test.ts › the marksman is shorter than or as long as the sniper, and its scope is shorter than the sniper's scope; the lmg has vertices with y at most -0.08 in its front third (z at most -2/3 of its length); the rifle has none there (the bipod)` (cheap guards that the cue parts exist)
- `guns.test.ts › each class's geometry is built once and reused: two calls for the same class return the same object`
- `guns.test.ts › no gun file or constant of src/sim/ changed: the GUNS rows of the ten guns equal the literals of BL-17, BL-81, BL-83 and BL-89` (the existing `tuning.test.ts` lines stay and pass; no new line is needed)
- Look of each gun and of the launcher picture: owner check at PLAYTEST.

---

### BL-100 First-person gun per class
P1 · Building (specs 2026-12-06; code on `feature/gameplay-pass`, commits 5527381, 6402f83, 2e2de56, 9d3379b, 372f3e5; the launcher counts as done only after the owner's yes) · Owner decisions 2026-12-06 (a model per class with gloved hands, 3 meshes, about 800 triangles); BL-13, BL-57, BL-79, BL-81, BL-88, BL-99

The player's gun in the first-person view MUST be drawn per gun class (the 8 classes of BL-99, taken from the player's current weapon) instead of one plain block, with gloved hands. It is a group fixed to the camera, built in code, and changes no aim, no sim state and no hit box.

- **Meshes: 3.** `gun` (the gun body), `hands` (both hands and the sleeves: two gloves and the forearms, vertex-coloured, glove colour `0x7a6e5a` (tan, the glove token of BL-98; BL-102 lifted it from `0x15191c`; the gun's dark parts stay `0x30373c`), sleeves in the player's team colour, the Meridian token `0x5b8db8` (the player is always team A), one glove on the grip and one under the handguard or on the second grip point; the pistol is held with two hands too), and `spare` (the top furniture that is not part of the body: sights, scope, rail and carry handle, so a later change can move or hide it; at least 12 triangles for every class). The `gun` and `spare` meshes share one `MeshLambertMaterial({ vertexColors: true })`, colour white by default (the later skin tint sets it); `hands` has its own `MeshLambertMaterial({ vertexColors: true })`. As in BL-98, the glove-end vertices are the vertices that carry the glove colour token and the sleeve vertices are the rest of the `hands` mesh. The group is hidden while `scopeShown` is true (BL-79), as today, and while the player is dead.
- **Triangles.** About 800 in all: `gun` 300 to 600, `hands` 150 to 250, `spare` 12 to 150; the total at most 1 000 for every class. The detail is finer than the third-person gun: at 0.5 to 0.9 m from the camera a 0.01 to 0.02 m part is 8 to 25 pixels wide (the 2026-12-06 study, section 4).
- **Look in the view.** The view shows the muzzle end of the gun pointing up and left towards the centre, its top (sight, carry handle, scope, rail), the magazine and the grip underneath, and the hands. The stock may be cut by the screen edge. Cues per class: rifle ribbed handguard, front sight, curved magazine and grip; smg short body, thin barrel step, straight magazine; pistol slide over a narrower frame, trigger guard; shotgun two parallel tubes, ring and pump forend; marksman and sniper the scope (hidden while aimed through it, BL-79, but seen at the hip); lmg box magazine and bipod; launcher the tube with the flared rear.
- **Place.** The group's origin is the gun's rear end; the default position is (0.18, -0.20, -0.20) in camera space (the camera's lower right; today's block is at x 0.18, y -0.20, z -0.45), with the gun along -z turned 0.08 rad to the left and 0.04 rad up (towards the centre). Per-class offsets of up to 0.10 m and 0.05 rad are allowed within the tested bounds; the code (`OFFSET` in `viewgun.ts`) shifts every class up by 0.10 and forward by 0.10 (so y -0.10 and z -0.30) and sideways by 0.02 to 0.06 to the left, so the rifle sits at about (0.16, -0.10, -0.30) and the classes at x 0.12 to 0.16 (a class may also have a uniform scale of its first-person group, within the same distance bounds; the launcher uses 0.42, owner-approved 2026-12-06): no vertex is nearer to the camera than 0.10 m (near plane 0.05, horizontal FOV 90 at the default) and none farther than 1.2 m. The first-person gun is not more than 0.10 m longer than the third-person one of the same class (BL-99 lengths). **First-person launcher (owner 2026-12-06, "Approve, refine first-person"):** the third-person launcher is approved. The first-person launcher is refined in the look build: slimmer in view, the tube at most 0.12 m wide, the flared rear end reading as a ring; its picture is shown to the owner again, and BL-100's launcher counts as done only after that yes (the gate of BL-99). The group is static: no ADS shift, recoil kick, sway or reload motion (as today).
- **Skin tint.** BL-57 stays unbuilt. The `gun` and `spare` meshes share a material of their own (default colour white, so the vertex colours show), so a later skin tint sets that material's colour only.
- **Draw calls.** 3 per frame, the same as BL-88's tally ("first-person gun about 3"), so the totals of BL-98 (about 200 and 232) include it.
- **Switching.** `ViewGun.update(state)` reads `state.player.weapon` and picks the class model through `gunClassOf` (rifle for a null or unknown weapon) (geometry per class built once and reused); a gun switch or a reload does not rebuild geometry each frame. `ViewGun.object` is a `THREE.Group` (was a `THREE.Mesh`).

Acceptance (`src/render/viewgun.test.ts`, new, and `render.test.ts`; no browser):
- `viewgun.test.ts › the first-person model is a group of exactly 3 meshes named gun, hands and spare`
- `viewgun.test.ts › for each of the 8 classes (reached through the ten guns, the Petrel and the Hailstone included) the group's triangles total at most 1 000, gun 300 to 600, hands 150 to 250, spare 12 to 150`
- `viewgun.test.ts › the model follows the player's weapon: after a weapon switch the gun mesh's geometry is the one of the new class, and two guns of the same class (Hornet and Wren; Gannet and Hailstone) have the same geometry object`
- `viewgun.test.ts › the 8 first-person classes can be told apart by outline` (the same silhouette rule as BL-99, on the `gun` plus `spare` meshes seen from the right side, in 0.01 m cells for first person, at least 20%)
- `viewgun.test.ts › the hands mesh is gloved and sleeved: per class, `hands` has glove-token vertices in two non-empty clusters (the glove-token vertices with x < 0 and with x > 0 in model space); each cluster lies within 0.10 m of the `gun` or `spare` bounding box in model space; every non-glove `hands` vertex carries the Meridian token; no `hands` vertex is nearer than 0.10 m to the camera`
- `viewgun.test.ts › every vertex of the group is at least 0.10 m in front of the camera (z at most -0.10 in camera space) and at most 1.2 m from it, for every class`
- `viewgun.test.ts › each class's first-person length is not more than 0.10 m longer than the third-person length of that class` (the numbers of BL-99)
- `viewgun.test.ts › every class's first-person offset is within 0.10 m and 0.05 rad`
- `viewgun.test.ts › the launcher's first-person group has the uniform scale 0.42`
- `viewgun.test.ts › the gun and spare meshes share one material whose colour is white by default, and the hands mesh has a material of its own`
- `render.test.ts › the first-person gun model is hidden while scopeShown is true (Longwatch at full ADS zoom) and visible at the hip, with the Kestrel, and while adsZoom is below 0.95 x ADS_ZOOM` and `... with the Harrier ...` (BL-79's two lines, unchanged text; they read `object.visible` of the group)
- `render.test.ts › the first-person group is hidden while the player is dead and visible when alive`
- `render.test.ts › the scene with the first-person gun counts 3 draw calls for it inside the 300 limit` (folded into the BL-98 tally test; one line is enough)
- Look and feel of each held gun and of the hands, the stock cut by the screen edge, no clipping into walls at close range: owner check at PLAYTEST.

---

### BL-101 Bodyguard: fights what he can see, answers a shot at the player, watches the back
P1 · Building (code on `feature/gameplay-pass`, commits 55c60eb, 39c97aa, 4c9ac05, 5fcfbf1, 47f3467, and the robot metrics c38d2cb; the robot target below is measured outside the repo) · Owner request and yes 2026-12-06 (robot match, Longshore seed 21: ENGAGE in 3 of 199 state samples, 15 shots, no kill); extends BL-91; BL-34, BL-94, BL-96

The bodyguard of BL-91 keeps following the player, but fights more. Four rules, all written for `src/sim/bots.ts`, with no new random draw. Cause of the old behaviour (`src/sim/bots.ts`): `visible` for the bodyguard is empty beyond `BOT.guardLeash` (12 m from the player) and otherwise holds only enemies within `BOT.guardFightRange` (12 m) of the player (`src/sim/tuning.ts`).

- **Reach.** His fight set is every living enemy he sees (BL-34: inside the 110 degree view cone, clear line) whose 3D distance from the BODYGUARD is at most his reach. Reach is the radar's range of his held gun (BL-96): the held gun's `rangeFar` in `GUNS`; 0 gives 80 m, otherwise clamp(`rangeFar`, 20, 80) m; no gun held, or an unknown weapon id, gives 20 m. The radar's constants (80 for `rangeFar` 0, the clamp 20 to 80, 20 for no gun) move from `selectors.ts` (`RADAR`) to `tuning.ts`, next to `guardReach`. Examples: Kestrel 45, Hornet 25, Longwatch 80, Harrier 60, Hailstone 80, Breaker-12 20, P-10 20. Reach is not capped below the radar formula's 80 m. One shared helper, `guardReach(weapon)`, lives in `tuning.ts`; `radarModel` calls it for its range and the bodyguard calls it for his reach, so the number never drifts; the BL-96 tests stay unchanged. Reach replaces the old 12 m from the player (`BOT.guardFightRange`, removed). While the player is dead, reach is still the gun range, measured from the bodyguard.
- **Leash (changed).** He fights only while he is within `BOT.guardLeash` (12 m, 3D) of the player; farther, his fight set is empty and he walks back to the guard spot (and sprints as BL-91 says). In ENGAGE only cover points within the leash of the player are used (none: he strafes) and he returns to GUARD when the fight set is empty or he is beyond the leash; beyond the leash at once, with no lose-sight grace (BL-32: the grace was approved for lost sight, not for the leash; within the leash it applies). No new number and no new brain field for the boundary: `setState` does not clear `target` on GUARD to ENGAGE or ENGAGE to GUARD; `target` and `engageStart` are kept while that enemy is alive and `t < seekUntil` (`seekUntil` is already set to t + `BOT.seekTime` on ENGAGE exit), otherwise they are cleared. So a GUARD to ENGAGE to GUARD flip keeps them when the same enemy is still in the fight set, and the reaction time does not restart.
- **Turn on the shooter.** The threat comes from the player's `damageLog` only (the brain sees events for one tick, so there is no `hit` event source). The candidate is the NEWEST `damageLog` entry with `tick - entry.tick < 240` (`BOT.guardThreatTime`, 4 s, in ticks; at 239 it counts, at 240 it has ended), whoever its `from` is (ties on `tick`: the last array entry). It is a threat only if its shooter is an enemy alive now whose last death (`deathTick`) is before the entry's `tick`; otherwise there is no threat, and an older entry is never used (an older entry never revives a threat when the newest one is self-damage, a dead or respawned shooter, or a team-mate). A newer entry replaces the earlier candidate. The shooter's position is his CURRENT position (`centre(shooter)`, the point ENGAGE aims at) while the threat lasts (no new brain field; the bodyguard learns where the shooter is for 4 s even through a wall, but fights him only when the normal sight rule allows). While a threat exists and the bodyguard is in GUARD, within the leash, not asking to sprint (the `sprintWanted` flag the code reads, not the `sprinting` state), with the player alive and no fight set, his look target is `centre(shooter)` (yaw and pitch, at his difficulty's turn rate, BL-36); he walks as before. He turns first when the shooter is outside his view cone, and the normal sight rule (BL-34) puts the shooter into his fight set once the cone and the line allow it. The shooter replaces the nearest enemy as the ENGAGE target at the next target re-pick (within 0.5 s: every `retargetTicks`, 30 ticks, or when the current target is lost) while he is in the bodyguard's view and within his reach (until the threat ends or the shooter dies; then the nearest again). A shooter beyond reach is not fought (he still turns to look). With the player dead there is no threat. Facing precedence in GUARD: fight set (ENGAGE), then threat, then watch, then movement direction, otherwise he keeps his yaw (GUARD sets no look target when standing; the player's facing is not used).
- **Watch the back.** In GUARD with a living player, no fight set, no threat, not asking to sprint, WHILE THE PLAYER STANDS STILL (horizontal speed below 0.5 m/s) AND he is at his guard spot (within `BOT.holdDist` of it), he looks at the player's yaw minus 135 degrees (`BOT.guardWatchDeg`) when he stands on the player's right (dot of his offset with the player's right vector at least 0) and plus 135 when on the left. In this sim yaw 0 faces -z and a positive yaw turns left (C3, `yawVectors`), so minus 135 is behind-and-right. The turn is limited by the difficulty's turn rate; pitch 0. Otherwise (the player moves, or he is not yet at his spot) he faces his movement direction, otherwise he keeps his yaw. With the player dead there is no watch: he keeps his yaw (BL-91, player dead). Owner choice 2026-12-06: "Only when you stop".
- **Not changed.** Catch-up sprint (BL-91; a sprinting bodyguard looks along his walk direction as today), respawn beside the player, death with the player, the gun picks on the loadout screen, GUARD never entering ROAM or SEEK, no reaction to sound, cover-seeking near the player and following up stairs (not included). Random numbers: GUARD draws none (also with the new rules); ENGAGE draws as for any bot (target pick, strafe, burst, unchanged). Consequence to know: the bodyguard is in ENGAGE more often, and ENGAGE draws from the one bot RNG stream, so the numbers drawn later in a match (and so the match itself) differ from before this change for the same seed. A replay of the same seed after the change is identical to itself (replay determinism holds; there is no stored golden value, `determinism.test.ts`).
- **Sprint back even when hit (owner 2026-12-06, "Sprint back even when hit").** The after-hit pause of the catch-up sprint (`BOT.guardSprintHurt`, 1 s, BL-91) is ignored while he is more than `BOT.guardLeash` (12 m, 3D) from the living player; within 12 m (or exactly 12 m) the pause holds as before. Evidence: robot runs showed him within 12 m of the player only 77 to 79 % of the samples (target 90 %); he fell behind in GUARD while walking back after fights. No new number, no random draw, no new brain field.
- **Tuning (code, done in the BL-101 task).** `BOT.guardFightRange` is removed (its pin in `tuning.test.ts` is edited); new `BOT.guardThreatTime: 4` (seconds) and `BOT.guardWatchDeg: 135`.

Acceptance (all `bots.test.ts` unless named; setups use `botWorld(arena(), { bots: false })`, `addGuard` and `addBot` as the existing bodyguard tests do; no browser):
- `bots.test.ts › reach, exact cases: with the Hornet (reach 25) an enemy 25.0 m from the guard in his view is fought and one at 25.1 m is not; an enemy 30 m from the guard is fought with the Kestrel (45) and not with the Hornet` (guard within 12 m of the player)
- `bots.test.ts › guardReach is 80 for rangeFar 0, else rangeFar clamped to 20..80, 20 for no gun: Longwatch 80, Hailstone 80, Harrier 60, Kestrel 45, P-10 20, Breaker-12 20`
- `tuning.test.ts › radarModel(...).radius equals guardReach(w) for all ten guns and for null` (`guardReach` lives in `tuning.ts` and `radarModel` calls it; `radar.test.ts` still passes unchanged)
- `bots.test.ts › an enemy in view but beyond the guard's reach is not fought` (a Kestrel guard, an enemy 50 m from the guard: GUARD)
- `bots.test.ts › reach is 3D: an enemy 20 m away horizontally and 20 m above (28.3 m) is out of reach for a P-10 and inside it for a Kestrel`
- `bots.test.ts › reach is not capped below 80: a Longwatch guard fights an enemy in view 70 m away`
- `bots.test.ts › with the player dead the guard's reach is his gun's range from himself`
- `bots.test.ts › no fight when the guard is 13 m from the player, whatever the reach` (a Kestrel, an enemy at 15 m in view: GUARD and he walks toward the player; at 11 m from the player the same enemy gives ENGAGE)
- `bots.test.ts › in ENGAGE the bodyguard's cover is within the leash of the player and he returns to GUARD at 13 m` (the BL-91 behaviour, kept; a regression for the longer reach)
- `bots.test.ts › after a hit on the player from behind the bodyguard faces the shooter within 60 ticks and is in ENGAGE with him as target` (Regular, guard faces +z, 180 degrees off, the shooter at 25 m in a clear line, a `damageLog` entry from the shooter; within 60 ticks his yaw error to the shooter is under 55 degrees, the half cone, and the state is ENGAGE with `target` the shooter; at Recruit his aim error is under 55 degrees and the state is ENGAGE within 130 ticks)
- `bots.test.ts › a hit from a shooter outside the view cone: he turns toward him, then fights; a shooter beyond his reach: he turns and does not fight`
- `bots.test.ts › the threat lasts 4 s: 239 ticks after the hit it is a threat and at 240 it has ended, and a dead shooter ends it at once`
- `bots.test.ts › the shooter of the player is picked over a nearer enemy while he is in view`
- `bots.test.ts › self-damage and damage from a dead shooter give no threat; a shooter who died and respawned after the entry's tick gives none`
- `bots.test.ts › a newer hit replaces the threat, and an older entry does not revive a threat when the newest one is gone: the newest shooter dead (or the newest entry self-damage) and an older shooter alive and within 4 s gives no threat`
- `bots.test.ts › no turn on the shooter when the guard is beyond the leash, when he is sprinting, or when the player is dead`
- `bots.test.ts › not at his guard spot (beyond `BOT.holdDist`) means no back-watch, and a player speed of exactly 0.5 m/s is not "still"`
- `bots.test.ts › the leash boundary: standing on the 12 m boundary for 120 ticks with the same enemy in view, the reaction time is paid once (`target` and `engageStart` are kept across the GUARD to ENGAGE to GUARD flips); the test sets the guard's position, or moves the player, so that the distance alternates around 12 m`
- `bots.test.ts › where the player stops, the bodyguard at his guard spot looks at the back angle: the player at yaw 0 and still, the guard on his right at his spot, no enemy: after 120 ticks the guard's yaw is -135 degrees (within 5 degrees); on the left +135`
- `bots.test.ts › while the player walks, the bodyguard does not take the back angle: with the player moving at 4.5 m/s he faces his movement direction (or keeps his yaw), not the back angle; while sprinting he looks along his walk direction`
- `bots.test.ts › with the player dead he keeps his yaw and does not watch the back`
- `bots.test.ts › GUARD with the new rules (reach, threat, back-watch) draws no random number: the bot RNG state is equal before and after a GUARD tick with a threat and a back angle; the draw count of ENGAGE per tick is the same as for a normal bot` (extends the existing BL-91 draw test)
- `bots.test.ts › beyond 12 m from the player the bodyguard starts the catch-up sprint even within 1 s of being hit; within 12 m the 1 s pause still holds`
- `bots.test.ts › no turn on the shooter when the guard is 14 m from the player even if he does not sprint (hit within 1 s)`
- `bots.test.ts › the bodyguard's brain has no new field: the JSON round trip and the key list of a fresh guard brain equal those of a ROAM bot`
- `determinism.test.ts › a match with a bodyguard replays identically` and `› a Longshore match replays identically` (existing; must still pass on Saltworks and Longshore)
- `tuning.test.ts › the bodyguard numbers: guardLeash 12, guardThreatTime 4, guardWatchDeg 135; guardFightRange no longer exists` (the existing BL-91 pin was edited)
- `tuning.test.ts › the threat time fits inside the damage log: guardThreatTime is at most MATCH.assistWindow` (`dealDamage` prunes the player's `damageLog` to the assist window, so a shorter window would silently shorten the threat; this pins the link and changes no number)
- The BL-91 fight test, edited and renamed from "within 12 m of the player" to "within his reach" (see BL-91 acceptance), passes.
- Robot target (the owner-approved target of the final check): a check script in the style of `bodyguard-check.mjs`, on the final build, headless, Longshore and Saltworks, seeds 21 and two more (the task chooses), difficulty regular, prints per run the bodyguard's ENGAGE share of the state samples, his shots, his kills, his deaths other than link deaths, and the share of samples within 12 m of the player (the run's numbers come from `runMetrics` in `ai-agent/lib/metrics.js` and are shown in the report, see the Bodyguard row of C12; the script only has to start the runs and print that table). Target: ENGAGE share at least 10 % of his alive samples per run (it was 1.5 %, 3 of 199); kills at least 2 per run on average over the runs, with at most 1 run in 3 at zero, per map; within 12 m of the player at least 90 % of the samples (the BL-91 target; changed 2026-12-07, owner "Across all matches": measured over the runs of one map together, pooled samples, the sum of the samples in which he and the player are both alive and he is within 12 m over the sum of the samples in which both are alive, like the spawn-death rule; `ai-agent/report.js` prints a pooled line per map, tested in `ai-agent/lib/metrics.test.js › pooledByMap sums the samples of the runs of one map`). His own deaths other than link deaths are reported, not limited; no stuck bot over the existing limit (C12), no pass-through or other robot limit moves.
- Feel (does he still stay close, is the watch pose natural, does he fight too far): owner check at PLAYTEST.

---

### BL-102 World look: bright daylight
P2 · Building (code on `feature/gameplay-pass`, commits c1aa858, 0ad3edc, 5aeb2a8, 7121600, 0b8dba8 (real-GL `createRenderer` tests, `webglcontextrestored` handling, `createRenderer` returns `three` and `scene`), 39d1f2c (sky dome follows the camera test); the look and 60 fps are owner checks at PLAYTEST) · Owner decisions 2026-12-06 (direction A, bright stylised daylight; steps S1 and S2; built after BL-98, BL-99 and BL-100 so the soldiers and guns are tuned under this light); look-research 2026-12-06; BL-13, BL-14, BL-40, BL-41, BL-73, BL-85, BL-88, BL-92, BL-98, BL-99, BL-100

The world MUST be drawn in a bright, stylised daylight look: warm sand ground and walls, mustard, brick and teal accents, a gradient blue sky with a matching haze, and one sun that casts shadows on the world. This is **drawing only**: the map boxes, collision, hit boxes, hit zones and everything in `src/sim/` and `maps/` stay exactly as they are (BL-102's own commits touch nothing in `src/sim/` or `maps/`). The look is original, procedural and has no image or texture file (BL-13, BL-14): colours, sky, noise, edge wear and floor joints are numbers and shader code. Two steps, built in this order inside this task: S1 (palette, light, tone mapping, sky and fog, surface detail) and S2 (shadows).

Where the numbers live: a new file `src/render/look.ts` exports one constant `LOOK` with every number below, including the flag `LOOK.shadows` (default `true`; it is in the pinned `LOOK` list), the function `applyRendererLook(renderer)` (sets tone mapping, exposure, output colour space and the shadow map flags on any object with those fields, so a test can pass a plain stub) and the function `shadowHalfExtent(map)`. `scene.ts` reads `LOOK`; `renderer.ts` calls `applyRendererLook` and, once per frame, `followCamera(scene, camera)` (exported by `scene.ts`; it puts the sky dome on the camera), after `applyCamera` and before `renderer.render`. No number of this requirement is written anywhere else, except the token constants (`NEUTRAL_TOKENS`, `GUN_TOKENS`, `VIEW_TOKENS`).

**Palette (S1).** Material colour of each box material and of the ground (sRGB hex):

| Material | Colour | Was | Note |
|---|---|---|---|
| concrete | `0xd8d0bf` | `0x8c9094` | warm sand |
| metal | `0x2a8478` | `0x5d6a75` | teal (picture value `0x2f7f8a`, moved to meet the distance rule below) |
| wood | `0xa8794a` | `0x8a6a48` | brown (picture value `0xc08a4f`, too near Ashfall orange, moved) |
| water | `0x19b3c4` | `0x3a6f8e` | |
| glass | `0xbfeeea` | `0xa6d6cf` | still `transparent`, `opacity 0.3`, `DoubleSide`, no depth write (BL-85) |
| ground | `0xd6c8a6` | `0x6f7377` | |
| container | `0xffffff` (material), the colour is per box, see below | `0xb25f2a` | |

**Per-box colour (S1), no extra draw call.** Every box instance gets an instance colour with `InstancedMesh.setColorAt`, and `instanceColor.needsUpdate` is set after the last write. `hash(i) = frac(sin(i × 12.9898 + 4.1) × 43758.5453)`, with `frac(x) = x - Math.floor(x)`. For a container box with map index `b`: the colour is the entry `floor(hash(b) × 4)` of [brick `0xcf5a45`, teal `0x3a9a9c`, mustard `0xe6c04a`, off-white `0xe4e0d4`] (mustard moved from the picture's `0xe3ae48`; the picture's fifth colour, blue `0x4a76c0`, is dropped because it sits next to Meridian). **Naming:** in code and comments the container colour is called `brick` (C13 bans the other word in `src/`); the spec's table names it brick too. For every other box (glass included): a grey factor `0.92 + 0.08 × hash(b + 7)` on all three channels. The grey factor `f` is written as `setRGB(f, f, f)`, a value in the linear working space; the container hexes go through `setHex`, which converts them to linear. The distance rule below multiplies sRGB channels, which is the stricter proxy. With these numbers all four container colours occur on both maps (Saltworks 3 brick, 2 teal, 1 mustard, 5 off-white; Longshore 5, 14, 6, 6).

**Light (S1).** The scene's two lights are replaced by exactly these two:
- Hemisphere light: sky `0xbfe0ff`, ground `0xb59f78`, intensity 1.25.
- Sun, a directional light: colour `0xfff0d0`, intensity 2.5, direction (toward the sun) = normalize(-30, 55, 40) = (-0.4036, 0.7399, 0.5381), which is 47.7 degrees above the horizon, coming from the south-west, 47.7 degrees up (team A's band is at +z) (the picture's "55 degrees" in the research text was a rounded guess; the vector is the picture's). Position = map centre (cx, 0, cz) + 120 × direction; target = (cx, 0, cz), where cx and cz are the middles of the map bounds in x and z. `sun.target` is added to the scene (a light's target outside the scene keeps its matrix at the origin).

**Tone mapping and output (S1).** `renderer.toneMapping = THREE.ACESFilmicToneMapping`, `renderer.toneMappingExposure = 1.0`, `renderer.outputColorSpace = THREE.SRGBColorSpace` (the default, set explicitly so a test can read it). `antialias: true` and the pixel ratio rule (at most 2) stay.

**Sky and haze (S1).** `scene.background` is null; a sky dome replaces it: one `Mesh` named `sky`, `SphereGeometry(280, 32, 16)`, `ShaderMaterial` with `side: BackSide`, `depthWrite: false`, `fog: false`, `toneMapped: false`, `renderOrder -1`, `frustumCulled: false`, placed at the camera every frame (`followCamera`, which runs after `applyCamera` and before `renderer.render`). The radius 280 is below the camera far plane 300 (`renderer.ts`). Colours (sRGB hex, uniforms; each uniform is `new THREE.Color(hex)`, which is linear, and the colour-space chunk at the end of the shader encodes it back): top `0x2f86d6`, horizon `0xcfeaf8`, below-horizon ground `0xb8c6c8`, sun glow `0xfff3d0`. Shader, with `d` the local vertex position of the dome, passed as a varying and normalised again in the fragment shader (the interpolated varying is not unit length; the dome is never rotated, so `d` is the world direction), `sunDirection` the normalised sun (LOOK) vector in world space, `up = d.y`, `s = max(dot(d, sunDirection), 0)`: colour = mix(horizon, top, pow(clamp(up, 0, 1), 0.55)); then mix towards the ground colour with `smoothstep(0.0, 0.25, -up)`; then add glow × (0.35 × s^6 + 0.5 × s^40) and glow × 12 × smoothstep(0.9993, 0.9998, s) (the sun disc, about 2.3 to 4.3 degrees across; it clips to white). The shader ends with the colour-space chunk only, NOT the tone-mapping chunk (see note below). `scene.fog = new THREE.Fog(0xcfeaf8, 60, 180)`: the fog colour equals the sky horizon colour, so far walls fade into the horizon band. The haze share at the far wall is about 33 % on Saltworks (a wall 100 m away: (100 - 60) / 120) and about 75 % on Longshore (a wall 150 m away: (150 - 60) / 120); the owner check at PLAYTEST is the wall tops against the sky gradient. Note on `toneMapped: false`: three.js mixes the fog colour after tone mapping, so a tone-mapped sky would show a horizon that differs from the fog (the prototype's horizon showed as `0xd2dce0` against a fog of `0xcfeaf8`). Leaving the sky out of the tone mapping makes the two equal; the cost is that the sky is a little more saturated at the top than in the pictures (`0x2f86d6` instead of `0x3494d2`).

**Surface detail (S1).** One shader patch (`onBeforeCompile`, EXTENDING the chunks `common`, `begin_vertex` and `color_fragment` of the Lambert shader; `begin_vertex` is in the vertex shader, `color_fragment` in the fragment shader, `common` in both. Each patch replaces the include line (`#include <color_fragment>`, likewise `begin_vertex` and `common`) with `THREE.ShaderChunk.color_fragment` (likewise the other two) followed by the extra code, so the original chunk text is kept, including `diffuseColor *= vColor`) on the materials of concrete, metal, wood, container, water (box kind) and ground (ground kind); not on glass. The kind is a `#define`, `BL_GROUND` or `BL_BOX`, set in `material.defines`, so three.js compiles two programs (one for the ground material, one for the box materials). It works on the world position `w` of the pixel so a pattern runs on across box seams: in the vertex stage (`begin_vertex`) it computes `w = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz` under `#ifdef USE_INSTANCING` and `w = (modelMatrix * vec4(transformed, 1.0)).xyz` otherwise (the ground), and passes `w`, the local position `p_local` (the box's position on the unit cube, `transformed`) and the instance scale `scale` (the column lengths of `instanceMatrix`; `vec3(1.0)` for the ground) to the fragment stage as varyings declared in `common`; the edge distance `md` below is computed in the fragment stage. The surface-detail numbers below (mottle, contact shade 0.74, joints, edge wear) are defaults (owner may change at PLAYTEST). All of it multiplies the diffuse colour; there is no time uniform and nothing moves (the water ripple of the prototype is NOT built, see "Not in this task"):
- Mottle, both kinds: `n = 0.6 × vnoise(w.xz × 0.35 + w.y × 0.2) + 0.4 × vnoise(w.xz × 1.9 + w.y × 1.3)`; colour × mix(0.90, 1.08, n). `vnoise(p)` is bilinear value noise: `h21` at the four lattice corners of `floor(p)`, mixed with the fade `f*f*(3.0-2.0*f)` where `f = fract(p)`. `h21` is a float hash `h21(p) = fract(p.x' × p.y')` of the prototype (`p' = fract(p × (123.34, 456.21)); p' += dot(p', p' + 45.32)`); in GLSL the function is `fract` (`frac` is not GLSL). Evidence (background only, not needed to build): the research text `<scratch>/look-research/look-research.md`, the prototype in `<scratch>/look-research/scripts/`, and the pictures `<scratch>/look-research/shots/13-salt-yard-S1.png` and `14-salt-yard-S2.png` in the same folder.
- Contact shade, both kinds (this is the cheap fake of ambient occlusion): colour × mix(0.74, 1.0, clamp(w.y / 1.3, 0, 1)). On the ground (y 0) this is a constant 0.74, as in the prototype picture (the floor is darker than its colour; the picture is kept).
- Floor, ground kind only: colour × mix(0.84, 1.10, vnoise(w.xz × 0.09)) (large dry and damp patches); and a slab joint every 5 m: with `tl = abs(fract(w.xz / 5 - 0.5) - 0.5) × 5` (the distance to the joint in metres), colour × (1 - 0.14 × (1 - smoothstep(0, 0.05, min(tl.x, tl.y)))).
- Edge wear, box kind only, computed in the FRAGMENT shader from the varyings `p_local` and `scale`: the face is the axis with the largest `|p_local|`; `md` is the smaller of `(0.5 - |p_local|) × scale` over the two other axes (the in-face distance in metres from the pixel to the nearest edge of its face), colour × (1 + 0.20 × (1 - smoothstep(0, 0.07, md))) (a light worn edge), and colour × (1 - 0.10 × step(md, 0.012)) (a thin dark line on the very edge). The prototype wrote the second as `smoothstep(0.07, 0.0, md)`, which GLSL leaves undefined (edge0 above edge1); this requirement pins `step`.

**Shadows (S2).** The sun casts shadows while `LOOK.shadows` is true (the default): `renderer.shadowMap.enabled = true`, `type = THREE.PCFShadowMap`; `sun.castShadow = true`; with `LOOK.shadows` false, `sun.castShadow` and `renderer.shadowMap.enabled` are false and the draw-call tally is 196 on Saltworks and 228 on Longshore (object tally; `renderer.info` 197 and 229); `shadow.mapSize = 2048 × 2048`; the shadow camera is orthographic with `left = -half`, `right = half`, `top = half`, `bottom = -half`, `near = 20`, `far = 260`; `shadow.bias = -0.0004`, `shadow.normalBias = 0.04`. `half = shadowHalfExtent(map)`: the largest of the |x| and |y| extents `v` of the 8 corners of the map bounds (min and max of x, y, z) in the sun camera's frame (the camera at the sun position looking at the target, `lookAt` with up (0, 1, 0), the frame's origin at the target), as `ceil(v - 1e-6) + 2` (rounded up to a whole metre, plus 2 m; the 1e-6 keeps a float error from adding a metre). For the bundled maps that is 52 m on Saltworks (the corners reach 50.0 in x and 43.6 in y) and 77 m on Longshore (75.0 and 62.7); one texel is then 5.1 cm and 7.5 cm. (The prototype used 0.85 × half the diagonal, 42.5 m and 63.8 m, which cuts the far corners of both maps off the shadow map.) Who casts and who receives:

| Object | castShadow | receiveShadow |
|---|---|---|
| box meshes concrete, metal, wood, container | true | true |
| water box mesh | false | true |
| glass box mesh | false | false |
| ground | false | true |
| sky dome, capture-point discs | false | false |
| soldiers (the whole `actors.group`, every mesh of every figure, a dead or fading figure included), the first-person gun (all 3 meshes), bullet holes, missiles, blasts, every other effect | false | false |

So only the world casts and receives. A shadow therefore never shows where a soldier stands (no information through a wall), and a figure in the shade is as bright as one in the sun (judged at PLAYTEST).

**Unlit materials.** The three capture-point disc materials get `toneMapped: false` (a change in `scene.ts`, not a "keep": today they are tone-mapped by default), so their team colours and neutral grey show as written. Blasts, missile tails and bullet holes stay as they are: ACES-mapped and fogged.

**The world keeps clear of the team colours (BL-73).** Meridian `0x5b8db8` and Ashfall `0xd9822b` stay the loudest colours, used on soldiers only (and the capture-point discs, which are drawn in them by design). Rule: for every palette colour (concrete, metal, wood, water, glass, ground), every container colour, and each of them multiplied by 0.92 (the lowest instance factor) and by 0.74 (the contact shade) and by their product 0.68, the CIE76 colour difference (sRGB to Lab, D65) is computed between what the player sees: the lit, ACES-mapped world colour (the brightness helper below, applied per channel and kept as a colour) against the lit, ACES-mapped vest colour of each team (Meridian and Ashfall) under the SAME normal, for the up-facing, sun-facing and shade-facing normals. Thresholds: at least 20 for the up and sun normals and at least 16 for the shade normal, over the multipliers 1, 0.92, 0.74 and 0.68. The multiplies 0.92, 0.74 and 0.68 are applied to the sRGB channels, the stricter case. If a palette entry fails, the builder may shift that entry's hue away from the nearer team colour by at most 10 degrees (keeping its lightness) and reports the old and new hex and the values; the owner sees the result at PLAYTEST. Computed with the helper below (a script of this review, same formulas as the test), the palette of this requirement passes with no change: the lowest values are 21.5 for the up normal (water times 0.74, to Meridian), 21.3 for the sun normal (mustard times 0.74, to Ashfall) and 16.7 for the shade normal (water times 0.74, to Meridian); the lit values of brick (18.1 in shade, at multiplier 1, to Ashfall), wood (19.8) and water (16.7 to 19.6) are the nearest ones in shade, which is why the shade threshold is 16 and not 20. Unlit values as proposed (background only, the stricter proxy before lighting): the lowest value is 24.0 (water times 0.74, to Meridian); the nearest unshaded colours are teal 28.9, water 29.1 and metal 36.7 to Meridian and brick 30.6, mustard 31.2 and wood 29.9 to Ashfall; the sand, off-white and glass colours, shaded as above, are 29 or more from both (glass 29.2, off-white 34.8, concrete 36.2, ground 42.7). Without the three moves of the palette table (metal, wood, mustard) the picture colours would break the rule: metal 22.8, wood 22.7 and mustard 21.5 are borderline and the blue container 21.3 sits 10 degrees of hue from Meridian. Tone mapping: ACES keeps the two team colours near their hue (computed for an up-facing surface in this light: Meridian shows as about `0x548cb0`, 4 degrees of hue off its token; Ashfall as about `0xcf8526`, 4 degrees off).

**The first-person gun and the figures stay readable under this light (BL-98, BL-99, BL-100).** They are lit by the same rig. The earlier neutral tokens are too dark for it (computed: the gun body `0x222628` shows at a brightness of 0.06 on an up-facing surface, boots 0.05, the darker gun parts 0.02; nearly black), so the neutral tokens are re-tuned in this task (BL-98 colours, BL-99 colours, BL-100 glove colour). Brightness rule: the "lit brightness" of a colour token for a surface normal `n` is computed as follows, in linear light: `L = albedo × (sunIntensity × sunColour × max(n · sunDirection, 0) + (groundColour + (skyColour - groundColour) × (0.5 + 0.5 × n.y)) × hemisphereIntensity) / π` per channel; then ACES at exposure 1.0 (the three.js formula: input matrix, the RRT and ODT fit, output matrix, scale by exposure / 0.6); then sRGB encoding; then luma = 0.2126 R + 0.7152 G + 0.0722 B of the encoded values. Required: for an up-facing normal and for the sun-facing normal, the gun body token at least 0.20 and every other neutral token (helmet, trousers, boots, gear, gloves, the darker gun parts, the launcher tube) at least 0.10, the visor excepted; for a horizontal normal facing away from the sun, the gun body at least 0.05. The floor of 0.10 for the other neutral tokens holds for the up and sun normals only; on the shade side of a soldier the tokens are darker (boots 0.037, the darker gun parts 0.022; the tan gloves are 0.138) and that is not a claim of this spec but the owner check "soldiers readable in shade" at PLAYTEST. With the tokens now in BL-98, BL-99 and BL-100 the values are: gun body 0.245 (up), 0.284 (sun), 0.069 (shade); darker gun parts 0.121 (up); gloves `0x7a6e5a` 0.403 (up), 0.455 (sun), 0.138 (shade); boots 0.164; gear and tube 0.207; trousers 0.302; helmet 0.358. The Meridian and Ashfall vests come to 0.51 and 0.55 (up), so the team colours stay the brightest, most saturated thing on a soldier. The glove token also passes the team-colour distance rule above: lit and ACES-mapped under the same normal against each vest, over the multipliers 1, 0.92, 0.74 and 0.68, the lowest CIE76 values are 43.7 (up, to Meridian), 43.8 (sun, to Meridian) and 32.4 (shade, to Meridian); to Ashfall they are 49.7, 47.6 and 36.6 at the lowest (computed with the same formulas as the brightness values; the build recomputes them in `look.test.ts`). (This is computed by a copy of three's formulas in the test; the builder checks one value against a headless screenshot of the scene, as the prototype did, and if the two disagree the screenshot wins and the numbers are re-derived and shown to the owner. That check was made in the look build; its screenshot read-back is outside the repo and no test keeps it.)

**Draw calls (BL-41).** The count is per frame and covers every pass. This task adds 1 draw call for the sky dome and 4 for the shadow pass (the four casting box meshes); water, glass, ground and everything else are not drawn from the sun. Tally with the BL-98 figures (8 meshes each):

| Part | Saltworks (11 figures) | Longshore (15 figures) |
|---|---|---|
| ground | 1 | 1 |
| capture-point discs | 3 | 3 |
| map boxes, one InstancedMesh per material | 6 | 6 |
| **sky dome (new)** | **1** | **1** |
| figures (8 meshes each) | 88 | 120 |
| bullet holes (`FEEDBACK.maxHoles`) | 64 | 64 |
| first-person gun (BL-100) | 3 | 3 |
| muzzle flashes (budget) | 12 | 12 |
| blasts (budget, `BLAST.max`) | 8 | 8 |
| missiles, grenades, shells, drone (budget) | 10 | 10 |
| main pass (Vitest object tally) | 196 | 228 |
| **shadow pass (new): concrete, metal, wood, container** | **4** | **4** |
| **frame total, Vitest object tally** | **200** | **232** |
| glass, drawn a second time (transparent and double-sided: three.js draws it as a back-face pass and a front-face pass; counted by `renderer.info` only) | 1 | 1 |
| **frame total, `renderer.info`** | **201** | **233** |
| BL-88's tally before this requirement | 195 | 227 |
| room under 300 (`renderer.info`) | 99 | 67 |

The numbers are an upper bound (they count every visible object, three.js culls objects outside the view). If soldiers also cast shadows, each figure would add 8 calls: 288 on Saltworks and 352 on Longshore, over the limit; that is why the owner's rule (soldiers cast nothing) is also a performance rule. No post-processing, no composer, no ambient-occlusion pass and no render target is added, so `renderer.render` is still called once per frame.

**No shader compiles during play (BL-41).** Before the first live frame of a match, render compiles every material program the scene can show (map boxes, ground, sky, a figure of each team with each gun class, the first-person gun of each class, the shadow programs when `LOOK.shadows` is true), so no shader compiles during play. Evidence: a test-robot run (headless Chromium, software WebGL) on Saltworks logged one 6-tick step of 1506 ms at tick 36 (the robot's freeze limit is 1500 ms), where the slowest step before this look was 157 ms; the cause was the first draw of the new programs (the surface-detail patch with its `BL_GROUND` and `BL_BOX` defines, the sky dome, the shadow depth programs, the figure and gun materials) compiling during the first live frames. A three.js program depends on the material and the object kind, not on the geometry, so a figure of either team with any gun class and the first-person gun of any class share the programs of one opaque and one fading (transparent, BL-40) vertex-coloured figure material; `createRenderer` therefore adds one stand-in of each to the scene (and one each of the missile body, missile tail and blast / bullet-hole materials, which first appear in play), calls `renderer.compile(scene, camera)` (which prepares every material program, hidden objects included), draws one frame (which builds the shadow depth programs, `compile` does not), and removes the stand-ins from the scene. The stand-in materials are NOT disposed: in three.js `Material.dispose()` releases the material's program and destroys it when no other material uses it, which would undo the compile for the fading figure, the missile and the blast / bullet-hole material (no object of those kinds is in the scene at that moment); the five small materials stay alive for the page's life. Draw calls and the tallies above do not change in play.

**The shadow map is drawn once (2026-12-07, review of the gameplay pass).** Only the four static box meshes cast shadows and they never move, so the sun's depth map does not change after the scene is built: `applyRendererLook` sets `renderer.shadowMap.autoUpdate = false` and `renderer.shadowMap.needsUpdate = true` (when `LOOK.shadows` is true), and the one frame that `createRenderer` draws for the precompile (after the scene with its boxes is built) draws the map. In play there is no depth pass: the shadow-pass rows of the tally above are the cost of that one frame and an upper bound, not a per-frame cost. Anything that later adds or moves a caster must set `renderer.shadowMap.needsUpdate = true` itself (nothing does today). `BL_NO_WEAR`, a define in the box surface-detail patch that switches the edge wear off, exists only so that the edge-wear screenshot test has a control; it is not set anywhere in play.

**After a lost WebGL context (2026-12-07, review 2).** three.js (0.186) builds a new shadow-map object when a lost context is restored and copies the old flags onto it, but by then `needsUpdate` has been false since the precompile frame, so the sun's depth map would never be drawn again and the shadows would stay off until a reload. `createRenderer` therefore listens for `webglcontextrestored` on its canvas and calls `applyRendererLook(renderer)` again, which also asks for the one shadow-map update. (three.js's own restore handler is registered first, so it has rebuilt the shadow map by the time ours runs.) `createRenderer` returns the `WebGLRenderer` and the scene as `three` and `scene` next to `canvas`, `render` and `resize`, so that the browser test below can read `info.programs` and the shadow map.

**Not in this task (later options, each needs its own decision):** bloom; screen-space or baked ambient occlusion (the contact shade above is only a fake in the material); colour grade, vignette; outlines and toon shading; dust motes; water shimmer or ripple; flags, banners and grass; a graphics setting ("Standard / High") and any user-facing switch to turn shadows off (`LOOK.shadows` is a code constant, not a switch); soldier shadows or a blob under each figure; a shadow that follows the player (cascades); height fog; clouds; the HUD in the new colours.

Acceptance (Vitest, no browser in `npm test`; the one headless-Chromium check, the edge-wear screenshot, runs under `npm run test:browser`; the numbers come from `LOOK`, which `look.test.ts` also pins as literals, like `tuning.test.ts` does for the sim):
- [S1, S2] `look.test.ts › with LOOK.shadows true, applyRendererLook sets ACESFilmicToneMapping, exposure 1.0, SRGBColorSpace output, shadowMap.enabled true and shadowMap.type PCFShadowMap on a stub renderer`
- [S2] `look.test.ts › with LOOK.shadows false, sun.castShadow and shadowMap.enabled are false and the tally is 196 / 228` (the tally is the object tally of the main pass with no shadow pass, 196 on Saltworks and 228 on Longshore; `renderer.info` counts 197 and 229)
- [S1, S2] `look.test.ts › LOOK pins every number of BL-102: the palette, the four container colours, the instance factor range, the hemisphere and sun colours and intensities, the sun direction (elevation 47.7 degrees within 0.1), the sky colours and radius 280, the fog colour and distances 60 and 180, the shadow map size 2048, near 20, far 260, bias and normalBias`
- [S1] `render.test.ts › the box meshes have the palette colour of each material (container white), glass keeps transparent true, opacity 0.3, DoubleSide and no depth write, and every box instance has an instance colour`
- [S1] `render.test.ts › instance colours: a non-container box has the grey factor 0.92 + 0.08 × hash(b + 7) (between 0.92 and 1.0 on all channels), a container takes entry floor(hash(b) × 4) of the four container colours, all four colours occur on Saltworks and on Longshore, and two builds of the scene give equal colours`
- [S1] `look.test.ts › colour distance: every palette colour and container colour, also times 0.92, times 0.74 and times 0.68, lit and ACES-mapped by the brightness helper, is at least 20 CIE76 from the lit, ACES-mapped vest colour of Meridian 0x5b8db8 and of Ashfall 0xd9822b under the same normal for the up-facing and the sun-facing normal, and at least 16 for the shade-facing normal; the glove token 0x7a6e5a is held to the same rule` (the test carries its own sRGB to Lab function)
- [S1] `look.test.ts › under ACES at exposure 1.0 the two team colours lit by this rig on an up-facing surface keep their hue within 8 degrees of their tokens`
- [S1] `render.test.ts › the scene has exactly one HemisphereLight and one DirectionalLight with the numbers of BL-102, the sun's position is the map centre plus 120 times its direction and `sun.target` is in the scene and its `matrixWorld` position is the map centre on the ground (cx, 0, cz)` (the test calls `scene.updateMatrixWorld(true)` first)
- [S1] `render.test.ts › scene.background is null, the sky dome is one mesh named sky with BackSide, no depth write, fog false, toneMapped false, radius 280 (less than the camera far plane 300), and after followCamera it sits at the camera position`
- [S1] `render.test.ts › the three capture-point disc materials have toneMapped false`
- [S1] `render.test.ts › the fog is Fog(0xcfeaf8, 60, 180) and its colour equals the sky's horizon colour exactly`
- [S1] `render.test.ts › the sky shader source has the colour-space chunk and not the tone-mapping chunk, and contains `smoothstep(0.0,0.25,-up)` (compared with whitespace removed)` (guards the horizon-equals-fog rule and the below-horizon mix)
- [S2] `render.test.ts › with LOOK.shadows true, shadow flags by object type: the concrete, metal, wood and container meshes cast and receive; water receives and does not cast; glass and the sky do neither; the ground receives and does not cast; no mesh in actors.group (a figure that has been dead for 1.0 s and one alive), the first-person gun group, the decals group, the effects group (a missile and a blast) or a capture-point disc casts or receives`
- [S2] `render.test.ts › with LOOK.shadows true, the sun's shadow camera contains the 8 corners of the map bounds in front of its near plane and inside its far plane and its left, right, top and bottom, and is at most 3 m larger than needed, on Saltworks (about 52) and on Longshore (about 77)` (the sun camera is built with `lookAt` and up (0, 1, 0) and its origin at the target; the test checks "covers every map corner and is at most 3 m larger than needed", not the literal 52 or 77)
- [S1, S2] `render.test.ts › with LOOK.shadows true, the draw-call tally with shadows: Saltworks with 11 figures, 64 bullet holes and the budgets counts 196 in the main pass and 4 shadow casters (200 in all), Longshore with 15 figures 228 and 4 (232), both under 300; renderer.info counts one more (201 and 233) because the glass mesh is drawn twice, which is why the object tally is one lower, and both are still under 300` (this is the BL-88 test with the sky and the shadow pass added, counted as visible Mesh and InstancedMesh objects plus the visible ones with castShadow true. The method of the existing test: the visible tally of the scene (ground, 3 discs, 6 box meshes, the sky, the figures, 64 holes and the 3 first-person meshes: 166 on Saltworks and 198 on Longshore) plus the effects budget 30 (`EFFECTS_BUDGET` = 12 + 8 + 10) = 196 and 228, plus 4 shadow casters; split as in the table, the visible tally without the first-person gun is 163 and 195 and the budget with it is 33, the same totals)
- [S2] `render.test.ts › with LOOK.shadows true, every mesh with castShadow true is an InstancedMesh of the map, so the shadow pass is 4 calls and does not grow with figures, holes or effects`
- [S1] `look.browser.test.ts › a frame drawn with the player far from the origin puts the sky dome at the camera position (BL-102: the renderer calls followCamera every frame)` (real GL under `npm run test:browser`; the quick `followCamera` test above does not see a missing call in `createRenderer`; a mutation that removes the call fails this one)
- [S1] `look.test.ts › the surface-detail patch finds its three chunks: applied to the lambert vertex and fragment shader sources of three.js it changes `common` (both sources), `begin_vertex` (the vertex source) and `color_fragment` (the fragment source), the patched (expanded, includes resolved with `THREE.ShaderChunk`) fragment source still contains `diffuseColor *= vColor` (the per-box instance colour), the patched sources contain the literal tokens `0.74`, `0.35`, `0.09`, `0.012` and `5.0` (the slab size), compared with whitespace removed, it adds no time uniform, the ground material has `defines.BL_GROUND` and the box materials `defines.BL_BOX`, and it is set on concrete, metal, wood, container, water and ground and not on glass` (this is the guard against a three.js upgrade renaming a chunk)
- [S1] `look.browser.test.ts › edge wear in a headless screenshot: a mid-face pixel of a large box shows no wear (its colour equals the face colour within 2 %), and a pixel on an edge does` (a headless screenshot as for the lighting check, with the box seen face-on in the sun; it needs Chromium and the Playwright of `ai-agent/node_modules`, so it lives in its own file and runs under `npm run test:browser`, not under `npm test`; the test keeps this exact name)
- [S2] `look.test.ts › applyRendererLook turns the automatic shadow update off and asks for one update` (`shadowMap.autoUpdate` false and `shadowMap.needsUpdate` true on a stub renderer, with `LOOK.shadows` true)
- [S1, S2] `render.test.ts › the stand-in materials of the precompile are not disposed` (no `Material.dispose` call during `precompileScene`)
- [S1] `look.test.ts › lit brightness: with the token constants of BL-98, BL-99 and BL-100, the gun body is at least 0.20 lit by the up-facing and the sun-facing normal and at least 0.05 by the shade-facing normal, and every other neutral token except the visor at least 0.10 by the up-facing and the sun-facing normal`
- [S1] `look.test.ts › the neutral tokens of BL-98, BL-99 and BL-100 are the lifted values (trousers 0x555d63, helmet and neck 0x5f6a58, gear 0x434a50, boots 0x3a4146, gloves 0x7a6e5a, visor 0x101820, gun 0x4a5258, darker gun parts 0x30373c), and the team tokens are still 0x5b8db8 and 0xd9822b`
- [S1] `content.test.ts › no image, texture or font file is added: src/render and public contain no .png, .jpg, .jpeg, .webp, .hdr, .exr, .svg, .woff, .woff2 or .ttf file (an absent or empty public folder passes), and no TextureLoader, CanvasTexture or image URL is used in src/render` (BL-13, BL-14)
- [S1, S2] `architecture.test.ts › the render files import no sim mutation` (the existing import rule of `architecture.test.ts` for src/render, never step or a mutating function; nothing new to write beyond keeping it passing) and, as a review step and not a Vitest line, BL-102's own commits touch nothing in `src/sim/` or `maps/`
- [S1, S2] `look.browser.test.ts › createRenderer on Saltworks with its figures, sky, fog and sun shadow draws with no page or console error, builds the sun's shadow map during setup, and compiles no new program when a missile, a bullet hole, a blast and a fading figure first appear` (real GL in headless Chromium, `npm run test:browser`; the setup is `createRenderer` itself, then 3 frames of a still scene, then 3 frames with a missile in `state.projectiles`, a bullet-hole `hit` event, an `explosion` event and a dead bot half way through its fade; `renderer.info.programs.length` after the first frames equals the count after setup; this is the real-GL test of the precompile of 2026-12-07 and of the fading-figure fix, and the stub test below is its quick twin)
- [S2] `look.browser.test.ts › after the WebGL context is lost and restored, createRenderer asks for a new shadow-map update` (`WEBGL_lose_context`: `loseContext()` then `restoreContext()`; afterwards `shadowMap.enabled` is true, `autoUpdate` false and `needsUpdate` true, on the shadow map object that three.js built after the restore)
- Prerequisites of the two `look.browser.test.ts` tests, in `specs/README.md` (Browser tests): Node 22.13 or later, the Playwright of `ai-agent/node_modules`, a shell that takes `VAR=1 command`; the static helper of the file serves only paths under the repo root.
- [S1, S2] `render.test.ts › the scene's programs are compiled before the first live frame: compile is called with the full scene once at setup` (on a stub renderer: `compile` is called once with the scene and the camera, with the sky, ground, box meshes, first-person gun and an opaque and a fading figure material and the effect materials in the scene at that moment; one frame is drawn after it; the stand-ins are gone afterwards and the visible object tally is unchanged)
- [S1, S2] Existing tests updated in this task: the two draw-call tests of `render.test.ts` (the counts and the sky, BL-88 and BL-98), the glass colour line of `map.test.ts` (BL-85).

Steps and the frame-rate fallback: the lines above tagged S1 belong to step S1 and those tagged S2 to step S2; a line tagged "S1, S2" has parts of both. If S2 misses the frame rate at PLAYTEST, S1 ships and S2 stays off: `LOOK.shadows` is set to false (`sun.castShadow` and `renderer.shadowMap.enabled` follow it; no settings UI) until the owner decides. The S2 tests below are written "with `LOOK.shadows` true".

Owner checks at PLAYTEST (a person judges; no fake test):
- The look: does it read as bright, friendly daylight, is it original, not a copy of a known game (BL-13); the sky and the horizon haze against the far walls (no visible seam between sky and fog); the sand floor, the worn edges, the floor joints and the mottle (not noisy, not flat).
- Readability: soldiers of both teams at 10, 20 and 40 m, in sun and in shade, against sand, walls and sky; the team colours are still the loudest colours; no world colour is mistaken for a team colour (the teal and water next to Meridian, wood and mustard next to Ashfall); soldiers readable both when standing in a shaded place and on the side of the body away from the sun (the boots and the dark gun parts are the darkest parts); colour-blind safety (BL-73): brick, mustard and wood beside the orange of Ashfall; the first-person gun and the hands readable looking towards the sun, away from it and into shade.
- The capture-point discs (neutral `0xd8d8d8`) stay readable on the sand ground. The discs get `toneMapped: false` in this task (their colours are the team colours by design); whether the neutral disc reads on sand is the builder's call, and this owner check is the fallback.
- Shadows: the edges (stepping up close on Longshore), no acne stripes, no light leaking under walls, shadows do not hide soldiers or make a lane too dark to play; glass still looks like glass.
- Frame rate: 60 fps on a real 2020 MacBook Air, 12 actors on Saltworks and 16 on Longshore, with shadows on (BL-41). Not measured so far: the research numbers are from software rendering and give proportions only (S1 to S2 about +8 ms there).

---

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

---

## Open questions for the owner

Owner said "Approve all" on 2026-12-02.

Defaults kept:
1. Setting: near future, 2041, Meridian Group vs Ashfall Company.
2. TTK: fast, about 250 ms close up.
3. Working title "Breachline".

Answers:
4. Longwatch (BL-54): damage 100. One hit to the head or body kills; a limb hit (×0.85) does not.
5. Tie at 10:00 (BL-42): draw.
6. Respawn (BL-43): delay is 3 s; "back in the fight within 5 s" = delay + travel back.
7. Spawn rule (BL-44): if every spawn has a visible enemy within 15 m, pick the spawn whose nearest visible enemy is farthest away.
8. Control (BL-74): capture by standing within 4 m of a point for 5 s with no enemy inside 4 m; each held point scores 1 point/s for its holder; a contested point does not change hands.
9. Streaks (BL-58 to BL-61): an earned, unused reward is kept after death until used; only the kill count resets. Saltline Barrage: 4 shells, 120 damage at the centre falling linearly to 0 at 5 m. Wasp Drone: 15 damage per shot, 4 shots/s, aim error = 2 × Regular bot aim error.
10. Levels (BL-65): flat 1,000 XP per level; gun and attachment unlocks over levels 2–8 (builder proposes the order); colour skins after that; frag grenade from level 1.
11. Attachments (BL-56): all four fit every primary gun, except no Red dot on the Longwatch; the Suppressor also hides the muzzle flash.
12. Flanking (BL-39): dropped for v1; pillar 4 loses "flank"; flanking is a later idea.
13. Assist (BL-45): 20 or more damage to the victim in the 5 s before another player's kill.
14. Ammo (BL-29): unlimited reserve; only magazine reloads.
15. Slide cooldown (BL-6): starts when the slide ends.
16. Agent mode (BL-49): heuristic, no paid calls.
17. Recoil, spread and wobble (BL-22, BL-23): the builder proposes the numbers; the owner judges feel at PLAYTEST.

New requirement from the owner: BL-75, robot test agent plays the finished game.

Defaults (orchestrator, 2026-12-02), not owner decisions; each requirement stays Proposed and the rule is marked "(default; owner may change at PLAYTEST)": BL-7, BL-16, BL-19, BL-24, BL-26, BL-32, BL-35, BL-36, BL-37, BL-38, BL-46, BL-53, BL-55, BL-56, BL-57, BL-62, BL-64, BL-72, BL-73.

Spec-review round 1 (2026-12-02): the interfaces and tables in [contracts.md](./contracts.md) (C1 to C14) are orchestrator defaults, not owner decisions. Requirements that were Decided but contained builder-chosen parts are now marked: BL-22, BL-23, BL-41 and BL-49 are Proposed (the owner decided only the parts named in each); BL-12, BL-27 and BL-65 stay Decided for the owner's part and mark the rest as defaults. Owner answer 11 ("all four fit every primary gun") is read as one attachment per primary gun and none on the P-10 (BL-56, BL-57); the earlier "one of each type, up to 4" default is dropped. New defaults: BL-1, BL-2 detail, BL-5, BL-6, BL-7, BL-9 to BL-13, BL-18, BL-25, BL-28, BL-31, BL-44, BL-45 (friendly fire, self-kill), BL-53 to BL-55, BL-58, BL-60 to BL-62, BL-64, BL-65, BL-69, BL-71 to BL-76, BL-R1, BL-R2, BL-R4, BL-R5. DESIGN.md §17 items 2 and 3 are struck as "kept 2026-12-02".

Spec-review round 2 (2026-12-02): all new values are orchestrator defaults, not owner decisions, and are marked in place. Where a Decided requirement holds defaults it has a "Decided part" note (BL-6, BL-12, BL-27, BL-39, BL-44, BL-45, BL-58, BL-60, BL-61, BL-65, BL-74, BL-75, BL-R1, BL-R2, BL-R4, BL-R5). No status changed. Main changes: `tuning.test.ts` pins the numbers (C2); ground acceleration, exact vertical step, ADS and sprint precedence, slide details, recoil and weapon timing (C3, C4); `BotBrains` kept outside the world state (C9); a full `state()` with projectiles, drones, `lastShotTick`, `echoUntilTick` and `visibleOnMinimap` (C7); per-actor `hit` events for explosions, `ownerId` for drone and shell events, and owner credit (C6); the id table and `player.attachment` (C10); screens and selectors by milestone, `grantReward`, `pause`, `resume` (C7, C14); the golden `maps/saltworks.boxes.json` snapshot (C8). (The round 2 default "item unlocks end at level 7" is withdrawn in round 3.)

Spec-review round 3 (2026-12-02): all new values are orchestrator defaults, not owner decisions, and are marked in place; no status changed. Main changes: tick counts of the tested ramps (walk 7, sprint 10) and a slide start exempt from the sprint-to-fire lock (BL-5, C4); allowed imports and named selectors for render, ui and audio (BL-R4, C2); unlocks on levels 2, 3, 4, 5, 6 and 8 with a skin on level 7, honouring the owner's "2–8" (BL-65, C10); milestone tags on tests that need later features, and empty or default fields from M0 (BL-12, BL-45, BL-R4, BL-R5, C7); start and resume overlays before M5 (BL-71, C14); player respawn in M2 and bot names (BL-31, C9); Control bot and capture rules, `capturingTeam` and waypoint line-of-sight map test (BL-32, BL-74, BL-9, C9); snapshot box id, `state().events` as a capped debug log, replay equality on the world state only (C7, BL-R2); bot gun model, ADS rule and the BL-39 and BL-53 test setups; dies at HP ≤ 0 (BL-20, BL-21); collision tests (BL-8); `happy-dom`, `vi.stubEnv`, agent command lines (BL-3, BL-12, C14); injected storage for `save.ts` (BL-66, C2); recoil, damage-arc and suppressed-shot details (BL-22, BL-26, C6, C7); reward key mapping (BL-58, C5, C10).

Owner request 2026-12-03 (gameplay pass): BL-77 to BL-88 are added (Proposed, except the start-kit rule of BL-82, which the owner decided), and BL-15, BL-16, BL-22, BL-23, BL-31, BL-34, BL-45, BL-56, BL-57, BL-60, BL-65, BL-76, BL-82 and BL-R5 got a pointer, a number change or a new rule (statuses unchanged; BL-16 and BL-60 are partly owner-decided and say which part, and BL-60's glass rule was proposed 2026-12-03 and is Building). Spec-review round 2 of the pass (2026-12-03) added: the blast distance (box centre in 3D, BL-84), the missile tick timing (BL-83), a one-draw-call-per-material map (BL-41, BL-88), the glass colour and the `glass` entry of `saltworks.json` (BL-85, BL-87), look sensitivity under zoom (BL-78), gun display names and the sound reuse (BL-81), the missile drawing (BL-83) and a "Gameplay pass" row in C14. Numbers for the owner to confirm: the health bar's low line at 35 hp and its 0.3 s cues (BL-77), zoom per gun (BL-78), the scope's 80% aperture and the 0.95 zoom share at which it shows (BL-79), hip spread and recoil (BL-80), the three new guns and the Petrel's recoil (BL-81), new guns in the start kit (BL-82, owner yes 2026-12-03), the Petrel and its blast of 200 damage over 7 m with 50% self-damage (BL-83, BL-84), glass rules: bullets and sight pass, missiles and grenades stop, no breaking (BL-86), 8 windows in the warehouse walls and the one cover point moved to `{24,0,22}` (BL-87), the figure sizes of the people (1.8 m standing, 1.2 m crouched, 0.35 s fall, 9 meshes per figure with a cap of 10; BL-88). The BL-16 instant-refill rule (owner 2026-12-03, human player only) is the one Decided part added to BL-16; the rest of BL-16 is unchanged and Proposed.

Spec-review round 3 of the pass (2026-12-03), 15 comments, no status changed, all Proposed: kill-time tests aim at y 1.2 m in ADS (BL-81); the instant refill follows an actor flag `instantRefill` and refills to the effective magazine (BL-16, C7); the kill feed reads `killer ▸ victim [Gun name]` (BL-46, BL-81, BL-84); BL-69 limits "each gun sounds different" to the five original guns; look sensitivity: `input.ts` does not import the selectors (BL-78); `scopeShown` shared by the HUD and render (BL-79, C2, C14); numeric fill-width tests (BL-77); the 142 damage floor and the synthetic 150 m map for the fuse test (BL-84, BL-83); windows pinned, no builder latitude (BL-87); the figure construction (9 meshes), `update(state, dtSec)`, the scene mesh count and the tally of 304 and 217 (BL-88); glass pointers in BL-55 and BL-60; C6 names the missile. Ids touched: BL-16, BL-46, BL-55, BL-60, BL-69, BL-77, BL-78, BL-79, BL-81, BL-83, BL-84, BL-87, BL-88, C2, C6, C7, C14.

## Proposed design changes

Applied 2026-12-02 on feature/breachline-v1 (all seven approved; #4 resolved as damage 100, #5 as draw, #7 as drop flank).
1. §13 Key choices: add "The game loop runs at most 5 sim steps per rendered frame and drops the rest" (BL-2).
2. §13 and §14: say that `window.__game` also has `step(n)` which advances the sim by n ticks (BL-12), and that the agent has a heuristic mode with no LLM and writes JSONL logs (BL-49).
3. §11: add "A missing or corrupt save falls back to defaults" (BL-66).
4. §7: fix the Longwatch row. Either change damage to 100 or more, or change "Body hits to kill close" to "1 to the head only" (BL-54).
5. §4: add a tie rule for Team Deathmatch (BL-42).
6. §13: change "12 bots" to "11 bots plus the player" (BL-41).
7. §8: either add a flank behaviour to the state machine or remove "flank" from pillar 4 (BL-39).
