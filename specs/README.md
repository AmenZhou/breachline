# Breachline specs

These specs turn [DESIGN.md](../DESIGN.md) (milestones M0–M5) and rules R1–R7 of [MULTIPLAYER.md](../MULTIPLAYER.md) into requirements that a test or a person can check. The requirements are in [requirements.md](./requirements.md); the exact interfaces, tables and defaults they cite (C1 to C14) are in [contracts.md](./contracts.md). DESIGN.md stays the source for numbers. The specs add ids and acceptance criteria, and flag what DESIGN.md leaves open. Build work for v1 follows these ids.

## Status

| Status | Meaning |
|---|---|
| Proposed | Written, not yet confirmed by the owner |
| Decided | Owner confirmed, with the date |
| Building | Code on a feature branch (`feature/breachline-v1`, or `feature/gameplay-pass` for BL-77 to BL-102, and also for BL-16, BL-46 and the missile parts of BL-45, which this branch builds too), with the commits cited |
| Built | Merged to main (the owner's job) |
| Superseded | Replaced by a later requirement; the text is kept as history and no test is asked of it (for example BL-62, by BL-95 and BL-96) |

## Browser tests

`npm run test:browser` runs the `*.browser.test.ts` files (BL-102) in headless Chromium with real WebGL (software rendering); `npm test` skips them. It needs Node 22.13 or later (the test serves the TypeScript sources with `stripTypeScriptTypes` of `node:module`), the Playwright of `ai-agent/node_modules` (install it with `npm --prefix ai-agent install` first), and a shell that takes `VAR=1 command` (the script is `BREACHLINE_BROWSER_TESTS=1 vitest run`; on Windows use Git Bash). The test's static server answers only for its own page, the three.js build, `maps/` and `src/`, and only for paths under the repo root.

## Decisions

| Date | Decision |
|---|---|
| 2026-12-07 | Verification comments closed (second batch; specs only): BL-89 states what is built now (Hailstone is `lmg` with the machine-gun first-person model); the remaining "(Proposed)" mentions of BL-98, BL-99 and BL-102 in BL-85, BL-88 and BL-92 read "(Building)"; the commit lists of BL-98, BL-101 and BL-102 gain d265b06, c38d2cb, and 0b8dba8 and 39d1f2c |
| 2026-12-07 | Verification comments closed: two test gaps get acceptance lines (the guard-spot fallback to the level waypoints, BL-91 / BL-94; the sky dome follows the camera in `createRenderer`, BL-102, a browser test), and BL-101 and C9 say the shooter becomes the ENGAGE target at the next target re-pick (within 0.5 s) in place of "replaces the nearest enemy"; no code change |
| 2026-12-07 | Status Proposed to Building (code review 2 of the gameplay pass, FIX-2; nothing set to Built): BL-98 (commits 5527381, 7375e26, 6402f83, 372f3e5, 7121600), BL-99 (63f9f65, 5527381, 372f3e5), BL-100 (5527381, 6402f83, 2e2de56, 9d3379b, 372f3e5), BL-101 (55c60eb, 39c97aa, 4c9ac05, 5fcfbf1, 47f3467) and BL-102 (c1aa858, 0ad3edc, 5aeb2a8, 7121600). The rows of 2026-12-06 below that say "specs only, no code yet" are history and stay as they are. Open owner checks: the look of the figures and guns, the launcher picture gate (BL-99, BL-100), the robot target of BL-101 (measured outside the repo), 60 fps on a 2020 MacBook Air (BL-102). Review fixes: the BL-98 `src/sim` file list names `nav.ts`, `match.test.ts` and `determinism.test.ts`; BL-100 states the first-person offsets the code uses (about (0.16, -0.10, -0.30) for the rifle); BL-101 says "not asking to sprint" (the `sprintWanted` flag); BL-92's perf line says the gate is the best of three 200-tick batches with no `retry` (the 4 ms limit is unchanged); BL-101 gets a `tuning.test.ts` pin that `guardThreatTime` is at most `MATCH.assistWindow` |
| 2026-12-07 | BL-102 real-GL test and context restore (review 2): `look.browser.test.ts` gets a `createRenderer` case on Saltworks (no page or console error, the shadow map built at setup, no new program when a missile, a bullet hole, a blast and a fading figure first appear) and a lost-and-restored-context case; `createRenderer` calls `applyRendererLook` again on `webglcontextrestored` and returns `three` and `scene` for the tests. The browser tests' prerequisites are written below under "Browser tests" |
| 2026-12-07 | BL-102 compiles every material program before the first live frame, and draws the sun's shadow map once (commits 02bc41b spec, 5aeb2a8 and 7121600 code): the robot saw a 1506 ms step from shaders compiling in play; the stand-in materials stay alive, the fading figure's material gets `needsUpdate` when `transparent` flips (BL-98, BL-40), `shadowMap.autoUpdate` is false with one update at the precompile frame; the edge-wear check moves to `look.browser.test.ts` |
| 2026-12-07 | C12 Bodyguard metrics (commit c38d2cb): `bodyguardMetrics` in `ai-agent/lib/metrics.js` and its table in the report (ENGAGE share, kills without link or self, share within 12 m with both alive, slowest decision); the numbers of BL-101's robot target come from it |
| 2026-12-07 | BL-33 re-plan rule and the BL-91 / BL-94 guard-spot visibility rule (owner decision "Fix both", guard-stall investigation; specs e83b7d7, code 5fcfbf1 and 47f3467): after a re-plan `steer` drops the first node when it lies behind the bot and the line to the next node is clear, and the bodyguard's guard spot is snapped among the waypoints the player can see, falling back to the whole level; no random draw, no new brain field; `lift` in `nav.ts` is exported for it |
| 2026-12-06 | BL-101 sprint back even when hit (owner "Sprint back even when hit"; spec 026482b, code 4c9ac05): the after-hit pause of the bodyguard's catch-up sprint is ignored while he is more than 12 m (3D) from the living player |
| 2026-12-06 | Spec review round 3 of BL-102 (13 decisions) and owner answers after the BL-98 to BL-100 build ("Approve, refine first-person"); specs only: edge wear computed in the fragment shader with a headless-screenshot check; the team-colour distance is lit against lit vest colour (at least 20 for up and sun, 16 for shade); the container colour is called `brick` in code (C13); `LOOK.shadows` (default true) with a 196 / 228 tally when false; capture-point discs get `toneMapped: false`; sky `d` normalised again, ground and box kinds as `#define`s, source tests compared without whitespace, GLSL `fract`; BL-98 death-fade test at 1.75 s (fade unchanged), arm cross-sections 0.075 to 0.09 and glove 0.085 x 0.07 x 0.12 allowed; a tan glove token `0x7a6e5a` for figures and first-person gloves; the third-person launcher is approved and the first-person launcher is refined (tube at most 0.12 m wide) and shown again before BL-100's launcher counts as done |
| 2026-12-06 | World look added (BL-102, Proposed; owner approved the draft "Yes, as drafted"; specs only, no code yet): a bright stylised daylight look, drawing only: warm sand palette with per-box instance colours, one hemisphere light and one sun, ACES tone mapping, a procedural sky dome and a matching fog, shader surface detail, and sun shadows cast and received by the world only (soldiers cast and receive none). Built after BL-98 to BL-100. Changes elsewhere: the neutral colour tokens of figures and guns are lifted (BL-98, BL-99, BL-100), the glass colour is `0xbfeeea` (BL-85), Longshore's fog is the BL-102 fog (BL-92), and the draw-call tally counts the sky dome and the shadow pass: about 200 on Saltworks and 232 on Longshore, still under 300 (BL-41, BL-88, BL-98). Acceptance lines for tests not written yet are tagged "(to be written in this task)" |
| 2026-12-06 | Spec review round 2 for BL-98 to BL-100 (21 decisions: walk and sprint floor and sprint box, a baked-arm chain with glove tests on the glove colour token, the glove and launcher-picture gates, one `silhouette` helper, status wording for BL-79, BL-81 and BL-89) and BL-101 added (Proposed, owner yes): the bodyguard fights what he sees within his held gun's range (the radar's range, 20 to 80 m, one shared helper), turns on whoever shot the player for 4 s and picks him as target, and watches the player's back (135 degrees) only while the player stands still and he is at his guard spot. BL-91, the BL-94 distance table and C9 got pointers; `BOT.guardFightRange` goes away. Specs only, no code yet; every new test is tagged "(to be written in this task)" |
| 2026-12-06 | Figures and guns (BL-98 to BL-100, Proposed; owner approved the draft "Yes, as drafted", with the boot on the shin mesh, 8 meshes; specs only, no code yet): a blocky but detailed soldier in 8 meshes and one vertex-coloured material, at most 900 triangles, knee crouch at full leg length, hip-and-knee walk and a new `sprint` pose (BL-98); eight gun classes, adding the machine gun for Gannet and Hailstone and the marksman for Harrier, each one merged mesh of 40 to 200 triangles told apart by outline, BL-88's 0.5 m rule kept (BL-99); a first-person gun per class as 3 meshes with gloved hands, about 800 triangles (BL-100). BL-88's construction, class table, team-colour area, mesh caps (8 per figure, 96 for 12) and draw-call tallies (about 195 on Saltworks, 227 on Longshore) are superseded; BL-89, BL-81, BL-57, BL-79 and the skin sentence of C-contracts got pointers. Hit boxes, zones and gun numbers are not changed, and no file under `src/sim/` changes for BL-98 to BL-100 (the only `src/sim` changes are BL-101's: `bots.ts`, `tuning.ts`, `selectors.ts` where `radarModel` calls `guardReach`, and their tests; the 2026-12-07 rules add `nav.ts`, where `lift` is exported because `bots.ts` uses it, and the timeouts in `match.test.ts` and `determinism.test.ts`). Acceptance lines for tests not written yet are tagged "(to be written in this task)" |
| 2026-12-06 | Spec review round 3 applied to BL-92 to BL-97 and BL-11, BL-49, BL-56, BL-86, C8, C9, C12, C14 (22 decisions, Proposed, specs only): the catch-up sprint reads the same in BL-91, BL-94 and C9 (flat 8 m to the spot, or the 3D leash broken); the stuck metric's cover exclusion and GUARD hold are 3D, with `upperFloorShare(stateLines)` in `ai-agent/lib/metrics.js`; `nearestWaypoint` in `ai-agent/lib/geom.js` gains the same-level rule (|dy| < 1.0 m is called "same level" everywhere, "floor" means `floorOf`), and the robot's roam "far" filter is 3D; the ADS distance is 3D and the `steer` re-plan and stop use the same-level rule; guard spot fallback to the nearest waypoint by 3D distance; a new roof rule (no box within 6 m of a building with its top in roofY − 1.2 m to roofY; buildings at least 6 m apart), which replaces round 2's; `build()` exported by the generator; doorways clear to 2.4 m; `windows` is a count per floor; the glass check counts only glass boxes at the cover point's height; Longshore box and waypoint bounds, perf cost names, no fall damage test, draw calls counted as in BL-88; BL-93 tests merged; `MATCH.maxTeamSize`; stair test in 3 600 ticks; map box and radar shown only in live and paused phases, `data-test="mapbox-floor"`, `createHud` takes the map; radar walls skip stair flights and come as four rotated corners, `exact` and Echo Ping rules; BL-56 minimap line marked no effect; BL-11 start overlay rule with `?map=`; robot map allowlist, `mapIdOfLog` and the `maps.test.js` tests. Where this round changes round 2 (radar walls as corners, the roof rule) this round wins. Not changed (owner's choice at the spec gate "Yes, as drafted"): the map box already shows every fighter exactly, so the radar's roughness and Echo Ping have little visible effect |
| 2026-12-06 | Spec review round 2 applied to BL-92 to BL-97 (23 decisions, Proposed, specs only): optional `buildings` array in C8 and building tests (doorways, flights, windows); a support check on every edge and spawn with no fall damage; one roof rule; one vertical band of 1.0 m for the bodyguard's guard spot and respawn (code `guardSpot` changes from 2 in IMPLEMENT-B); one flat or 3D table in BL-94, copied into BL-91 and C9, and hearing becomes 3D; per-map bot counts folded into BL-31 and BL-33; BL-93 reason per code and a walking-down test; `floorLabel` and dot `label` fields; `radarModel` returns null for a dead viewer, bearing from `yaw` (not `aimYaw`), unrotated wall offsets and the wall filter; robot map choice in `ai-agent/lib/maps.js` with `mapId` in the `run` line; layout numbers for Longshore; Longshore robot numbers provisional; Echo Ping wording (BL-59, BL-56, BL-62). Where this round changes round 1 (`yaw` instead of `aimYaw`, the roof rule) this round wins |
| 2026-12-06 | World change added (BL-92 to BL-97, Proposed; owner request 2026-12-05/06 and approval of the draft "Yes, as drafted (Recommended)" on 2026-12-06; specs only, no code yet): a new 120 x 90 m map Longshore with buildings of 2 and 3 floors and stairs, Saltworks kept unchanged for the tests (BL-92); stepping down a stair keeps the actor grounded (BL-93); bots use the floors and team size follows the map, 8 v 8 on Longshore and 6 v 6 on Saltworks (BL-94); a map box with a top view that shows every living fighter exactly (BL-95); a radar of the held gun's range with rough enemy blips that turns with the view (BL-96); `?map=` and `--map` pick the map, Longshore by default (BL-97). Spec review round 1 (2026-12-06) applied: team size by one function `teamSize(map)` with the cap `MATCH.teamSize` 8 (`BOT.friendlyBots` and `BOT.enemyBots` removed), bot distances 3D on floors, radar blips snapped to a 3 m cell (no timer), `parseMapParam`, step-down details, `WORLD` and `floorOf`, HUD pixel positions, Longshore generator and roof rules, counts per map in BL-31, BL-41, BL-42, BL-47, BL-74, BL-88. Owner-approved choices: new map with Saltworks kept, map box shows everyone and Echo Ping makes the radar exact for 20 s, "more realistic people" is the next job, 8 v 8 by map, radar turns with the view; the numbers stay Proposed. BL-62 is Superseded by BL-95 and BL-96 (status Superseded added to the table above); BL-8, BL-9, BL-10, BL-31, BL-56, BL-59, C7 (`mapId`), C8, C12 and C14 (`mapbox`, `radar`, `--map`) got pointers. Acceptance lines for tests not written yet are tagged "(to be written in this task)" |
| 2026-12-05 | Status Proposed to Building (task 20261205-142612 phase 12 FIX-2; nothing set to Built): BL-33, BL-38, BL-43, BL-44, BL-45, BL-49, BL-50, BL-53, BL-75, BL-80, BL-84, BL-91, C9, C12, with the commits in each header; review fixes: bodyguard respawn spot inside `map.bounds`, own-property gun check for the bodyguard picks, BL-32, BL-38 and BL-43 sentences brought in line with the five states |
| 2026-12-05 | Bodyguard respawn fallback (BL-91, BL-43, BL-44, Proposed; task 20261205-142612 phase 8b follow-up 3): when no waypoint lies 3 to 5 m from the player he appears at the raw guard spot if walkable, else at the player's right, left, behind or in front at 3.6 m, else at the team spawn; three acceptance lines, now written (`match.test.ts`) |
| 2026-12-05 | Bodyguard respawns near the player (BL-91, BL-43, BL-44, Proposed; owner choice "Respawn near me (Recommended)", task 20261205-142612 phase 8b): at the guard spot 3 to 5 m from the living player, else at the team spawn; four acceptance lines, now written (`match.test.ts`); after a link death he comes back beside the player's new spawn |
| 2026-12-05 | Bodyguard added (BL-91, Proposed; owner request and "Go Auto." the same day, task 20261205-142612 phase 8b): actor 2 follows the player (state GUARD, leash 12 m), the player picks his two guns on the loadout screen, and he dies in the tick the player dies (kill event weapon `link`, no credit); BL-31, BL-43, BL-44, BL-57, BL-82, BL-90, C6, C7, C9 and C14 got pointers |
| 2026-12-05 | Stuck metric cover radius 1.25 m (task 20261205-142612 phase 8, Proposed; owner choice "Yes, 1.25 m (Recommended)"): the cover exclusion of the stuck metric reaches 1.25 m flat from a cover point (was 1 m), because two bodies cannot stand closer than about 1.0 m and a teammate's held point left its neighbour counted; metric only, C9 "in cover" 1 m and BL-38 unchanged; BL-49, C12 Stuck row; two acceptance lines (1.2 m excused, 1.4 m stuck), now written (`metrics.test.js`) |
| 2026-12-05 | Stuck cover exclusion at the window's last sample (task 20261205-142612 phase 5c, Proposed; owner choice "Yes, end of window (Recommended)"): a bot ENGAGE or RETREAT within 1 m of a cover point at the last sample of its 600-tick window is not stuck (was: at every sample); BL-49, C12 Stuck row; two acceptance lines, now written (`metrics.test.js`) |
| 2026-12-05 | Held-cover skip rule (task 20261205-142612, Proposed; owner choice "Add the skip rule (Recommended)"): a bot choosing cover skips a point held by a living teammate within 1 m and takes the next nearest; with all held it has no cover; no random draw; BL-38, C9 ENGAGE movement row, BL-49 (its at most 1 stuck limit relies on it); four acceptance lines, now written (`bots.test.ts`) |
| 2026-12-05 | Open-problems pass (task 20261205-142612), all Proposed; the owner approved these specs as a whole on 2026-12-05 (Owner Gate: specs) with these numbers and defaults: a sidestep of 30 ticks to the right after the unstick at 20, a 3 s shield for all damage (`protectedUntil` = R + 181; match-start spawns not shielded; a missile still bursts on a shielded actor), at most 1 stuck bot per run, and for the Breaker-12 a 6° full-angle cone, damage 18 falling to 8 over 6 to 12 m and 0.5 s per shell. The only header changes are status-line notes: BL-43 and BL-44 now also say "the shield rule Decided 2026-12-04", BL-45, BL-84, BL-16 and BL-80 say that a paragraph was proposed 2026-12-05, and BL-75's header notes that its stuck number changed from 0 to at most 1 (Proposed); no other status changed: stuck bots (BL-33 sidestep and `sidestepUntil`, C9 Unstick row, C12 Stuck row, BL-49 and BL-75 "at most 1 stuck per run"); spawn shield (owner 2026-12-04 "3 s shield, all damage (Recommended)": rule Decided, numbers Proposed; BL-43, BL-44, BL-45, BL-50, BL-84, C7 `protectedUntil`, C12 Spawn deaths; open question: match-start spawns, default not protected); Breaker-12 pellets (BL-53, BL-15, BL-16, BL-80, C4 RNG order of 20 draws per shot, C6 one `hit` per pellet, glass note). Acceptance lines for tests not written yet are tagged "(to be written in this task)" |
| 2026-12-04 | Three guns added (BL-90, Proposed that day; owner yes "Go Auto" the same day, Building on `feature/gameplay-pass` since): slots 1, 2, 3 on keys 1, 2, 3 (two main guns and a secondary), a new button `weapon3` (bit 12), reward keys moved to 4, 5, 6, one magazine per slot; BL-24, BL-57, BL-82, C4, C5, C7 and C14 edited |
| 2026-12-04 | Hailstone one-hit machine gun added (BL-89, Proposed that day; owner yes the same day, Building on `feature/gameplay-pass` since): one-hit kills in every zone, 4-tick fire interval, 100-round magazine with instant refill; the Hailstone is added to C10, C14, BL-82 and the BL-31 note; it is not in the bots' primary pool |
| 2026-12-03 | Owner requests (gameplay pass): health bar that shows loss and regeneration, more aim zoom and a scope, tighter aim, more guns including a missile launcher whose blast hits many people, windows in some walls, more realistic people. BL-77 to BL-88 added as Proposed (numbers to confirm, see requirements.md "Owner request 2026-12-03"; BL-82's start-kit rule is the owner's yes); BL-15, BL-16, BL-22, BL-23, BL-31, BL-34, BL-45, BL-56, BL-57, BL-60, BL-65, BL-76, BL-82 and BL-R5, and C6 to C11 and C14, got pointers, number changes or new rules, no status changed (BL-16's instant refill and BL-82's start-kit rule are the owner-decided parts, noted in place). Spec-review round 3 of the pass (2026-12-03): 15 comments fixed, ids newly touched BL-46, BL-55, BL-69, BL-78 and also BL-16, BL-60, BL-77, BL-79, BL-81, BL-83, BL-84, BL-87, BL-88, C2, C6, C7 and C14 (kill-time tests aim at y 1.2 m; `instantRefill` flag; kill feed `killer ▸ victim [Gun name]`; shared `scopeShown` selector; figure of 9 meshes; windows pinned), no status changed. 2026-12-03 owner yes: new guns in the start kit (BL-82), selectable from the first match; BL-65 and the C10 level table unchanged (19 items for 19 levels, the four skins stay) |
| 2026-12-02 | Bots first, multiplayer planned ([MULTIPLAYER.md](../MULTIPLAYER.md)) |
| 2026-12-02 | v1 follows rules R1–R7 (BL-R1 … BL-R7) |
| 2026-12-02 | Owner approved the specs, kept setting/TTK/title defaults, and answered 14 open questions (see requirements.md) |
| 2026-12-02 | Robot test agent added (BL-75) |
| 2026-12-02 | Spec-review round 3: 20 comments fixed in requirements.md and contracts.md (tick counts of tested ramps, slide start exempt from the fire lock, allowed imports and named selectors, unlocks over levels 2–8 with a skin on level 7, milestone tags on later-feature tests, start and resume overlays before M5, Control bot rules and `capturingTeam`, `state()` as a debug view with a capped event log, collision and map tests, agent command lines). All new values are orchestrator defaults; no requirement changed status |
| 2026-12-02 | Spec-review round 2: 39 comments fixed in requirements.md and contracts.md (new tuning.test.ts, ground acceleration, ADS and sprint rules, BotBrains outside the world state, full `state()`, per-actor explosion hits, id table, screens by milestone, golden map snapshot). All new values are orchestrator defaults; no requirement changed status, and Decided requirements that hold defaults carry a "Decided part" note |
| 2026-12-02 | Spec-review round 1: contracts.md added; BL-76 (ADS and FOV) added; BL-22, BL-23, BL-41 and BL-49 set back to Proposed because they held builder-chosen parts (orchestrator defaults, not owner decisions) |

## Requirement index

Status is `Proposed` unless shown. "Owner check at PLAYTEST" criteria are marked in requirements.md.

| id | title | milestone | status | DESIGN.md section |
|---|---|---|---|---|
| BL-1 | Fixed 60 Hz simulation step | M0 | Proposed | §6, §13 |
| BL-2 | Frame accumulator clamp | M0 | Decided 2026-12-02 | §13 |
| BL-3 | sim/ has no Three.js | M0 | Proposed | §13 |
| BL-4 | Tunable numbers in one file | M0 | Proposed | §6 |
| BL-5 | Ground movement speeds | M0 | Proposed | §6 |
| BL-6 | Slide | M0 | Decided 2026-12-02 | §5, §6 |
| BL-7 | Jump | M0 | Proposed | §6 |
| BL-8 | AABB collision | M0 | Proposed | §13 |
| BL-9 | Map JSON format | M0 | Proposed | §9 |
| BL-10 | Saltworks map | M0 | Proposed | §9 |
| BL-11 | Input and controls | M0 | Proposed | §5 |
| BL-12 | Debug hook for the test agent | M0 | Decided 2026-12-02 | §13, §14 |
| BL-13 | Original content | M0 | Decided 2026-12-02 | §2 |
| BL-14 | v1 is single-player vs bots | M0 | Decided 2026-12-02 | §3, §16 |
| BL-15 | Hitscan ray test | M1 | Proposed | §7, §13 |
| BL-16 | Fire rate, magazine, reload | M1 | Building (Breaker-12 reload sentence proposed 2026-12-05) | §7 |
| BL-17 | Kestrel assault rifle | M1 | Proposed | §7 |
| BL-18 | P-10 pistol | M1 | Proposed | §7 |
| BL-19 | Damage falloff | M1 | Proposed | §7 |
| BL-20 | Hit zones | M1 | Proposed | §7 |
| BL-21 | Health and regeneration | M1 | Proposed | §7 |
| BL-22 | Recoil | M1 | Proposed | §7 |
| BL-23 | Spread | M1 | Proposed | §6, §7 |
| BL-24 | Weapon switch | M1 | Proposed | §5 |
| BL-25 | Hitmarker and kill marker | M1 | Proposed | §7 |
| BL-26 | Damage direction arcs | M1 | Proposed | §7, §12 |
| BL-27 | Muzzle flash and camera kick | M1 | Decided 2026-12-02 | §7 |
| BL-28 | Bullet holes | M1 | Proposed | §7 |
| BL-29 | Core HUD: crosshair and ammo | M1 | Decided 2026-12-02 | §12 |
| BL-30 | Sim tests pass | M1 | Proposed | §14, §15 |
| BL-31 | Eleven bots, respawn | M2 | Proposed | §4, §15 |
| BL-32 | Bot state machine | M2 | Proposed | §8 |
| BL-33 | Navigation: waypoints and A* | M2 | Building (sidestep, commits a949b93, f27d1bf) | §8, §9 |
| BL-34 | Sight | M2 | Proposed | §8 |
| BL-35 | Hearing | M2 | Proposed | §8 |
| BL-36 | Aim model | M2 | Proposed | §8 |
| BL-37 | Difficulty table | M2 | Proposed | §8 |
| BL-38 | Retreat to cover | M2 | Building (held-cover skip, commit 3f4baf1) | §8 |
| BL-39 | Bots act like people | M2 | Decided 2026-12-02 | §1 |
| BL-40 | Death presentation, no gore | M2 | Proposed | §2 |
| BL-41 | Performance target | M2 | Proposed | §13, §15 |
| BL-42 | Team Deathmatch | M3 | Decided 2026-12-02 | §4, §15 |
| BL-43 | Respawn delay | M3 | Decided 2026-12-02; the shield rule Decided 2026-12-04; Building (numbers, commit ecd4776; bodyguard link death, commit 367b362; bodyguard respawn, commits daf2ff7, 051a045) | §1, §4 |
| BL-44 | Spawn rule | M3 | Decided 2026-12-02; the shield rule Decided 2026-12-04; Building (shield numbers, commits ecd4776, f157e30, f2bf33f) | §9 |
| BL-45 | Kill credit and assists | M3 | Decided 2026-12-02 (missile parts Building; spawn shield paragraph Building, commit f157e30) | §7, §11 |
| BL-46 | Match HUD | M3 | Building | §12 |
| BL-47 | Scoreboard | M3 | Proposed | §5, §12 |
| BL-48 | End-of-match screen | M3 | Proposed | §4, §12 |
| BL-49 | AI playtest agent | M3 | Building (stuck metric, commits f1dbdc9, ec1c17d, a825704; GUARD hold and link death exclusions, commits 9b499c9, 218b687, e682410; 3D stuck rules and upperFloorShare, commit c6421aa) | §14, §15 |
| BL-50 | Spawn deaths under 2% | M3 | Building (shield, commit ecd4776; link death excluded, commit 9b499c9) | §14 |
| BL-51 | Balance report | M3 | Proposed | §14 |
| BL-52 | Hornet SMG | M4 | Proposed | §7 |
| BL-53 | Breaker-12 shotgun | M4 | Building (commits 9de3dac, 8ce0a15, 1646692, 4e14da4) | §7 |
| BL-54 | Longwatch sniper | M4 | Decided 2026-12-02 | §7 |
| BL-55 | Frag grenade | M4 | Proposed | §7 |
| BL-56 | Attachments | M4 | Proposed | §7 |
| BL-57 | Loadout | M4 | Proposed | §4, §11 |
| BL-58 | Streak counting | M4 | Decided 2026-12-02 | §10 |
| BL-59 | Echo Ping | M4 | Proposed | §10 |
| BL-60 | Saltline Barrage | M4 | Decided 2026-12-02 | §10 |
| BL-61 | Wasp Drone | M4 | Decided 2026-12-02 | §10 |
| BL-62 | Minimap | M4 | Superseded by BL-95 and BL-96 (2026-12-06) | §12 |
| BL-63 | Grenade count and streak progress | M4 | Proposed | §12 |
| BL-64 | XP awards | M4 | Proposed | §11 |
| BL-65 | Levels and unlocks | M4 | Decided 2026-12-02 | §11 |
| BL-66 | Save in localStorage, with validation | M4 | Decided 2026-12-02 | §11 |
| BL-67 | CC0 assets only, recorded | M5 | Proposed | §3 |
| BL-68 | Low-poly models | M5 | Proposed | §3, §15 |
| BL-69 | Sound | M5 | Proposed | §3, §7, §15 |
| BL-70 | HUD as HTML/CSS overlay | M5 | Proposed | §12 |
| BL-71 | Screens and menus | M5 | Proposed | §4, §12 |
| BL-72 | Settings | M5 | Proposed | §5, §12 |
| BL-73 | Accessibility | M5 | Proposed | §12 |
| BL-74 | Control mode | M5 | Decided 2026-12-02 | §4, §15 |
| BL-75 | Robot test agent plays the finished game | Robot test | Decided 2026-12-02 (stuck number 0 to at most 1: Building, commit f1dbdc9) | §14 |
| BL-76 | Aim down sights and field of view | M1 | Proposed | §5, §7, §12 |
| BL-77 | Health bar | Gameplay pass | Building | §7, §12 |
| BL-78 | Aim zoom | Gameplay pass | Building | §5, §7 |
| BL-79 | Scope overlay | Gameplay pass | Building (superseded in part by BL-98 to BL-100, Building) | §12 |
| BL-80 | Aim accuracy | Gameplay pass | Building (Breaker-12 pellet test lines, commit 8ce0a15) | §6, §7 |
| BL-81 | New guns: Harrier, Gannet, Wren | Gameplay pass | Building (superseded in part by BL-98 to BL-100, Building) | §7 |
| BL-82 | Loadout for the new guns (start kit) | Gameplay pass | Decided 2026-12-03 (rule only) | §4, §11 |
| BL-83 | Petrel missile launcher | Gameplay pass | Building | §7 |
| BL-84 | Missile blast | Gameplay pass | Building (spawn shield paragraph, commit f157e30) | §7, §10 |
| BL-85 | Glass boxes in the map | Gameplay pass | Building (glass colour changed by BL-102 (Building)) | §9 |
| BL-86 | Glass: sight, bullets, missiles, blast, hearing, navigation | Gameplay pass | Building | §7, §8, §9 |
| BL-87 | Windows in Saltworks | Gameplay pass | Building | §9 |
| BL-88 | Humanoid people (construction superseded by BL-98, Building) | Gameplay pass | Building (superseded in part by BL-98 to BL-100, Building; draw-call tally changed by BL-102 (Building)) | §2, §3 |
| BL-89 | Hailstone one-hit machine gun | Gameplay pass | Building (superseded in part by BL-98 to BL-100, Building) | §7 |
| BL-90 | Three guns: two main guns and a secondary | Gameplay pass | Building (b8173bb, 56ab837, 7a43e5e, c64c9f9) | §5, §7 |
| BL-91 | Bodyguard: a teammate who follows the player and dies with them | Gameplay pass | Building (commits 367b362, 7fed925, 1f9d7e6, daf2ff7, 10acab0, 1274977, 051a045, 815ff5b, 97caa4d, b09d1aa) | §8 |
| BL-92 | Longshore map | Gameplay pass | Building (commits e290f03, 4ec9a9d; fog and colours changed by BL-102 (Building)) | §9 |
| BL-93 | Stairs: stepping down | Gameplay pass | Building (commits 74ee777, e290f03) | §13 |
| BL-94 | Bots on several floors | Gameplay pass | Building (commits 4ec9a9d, 38574d4, c6421aa) | §4, §8 |
| BL-95 | Map box (top view of the whole battlefield) | Gameplay pass | Building (commit b165913) | §12 |
| BL-96 | Radar (everything in gun range, deliberately rough) | Gameplay pass | Building (commit b165913) | §12 |
| BL-97 | Choosing the map | Gameplay pass | Building (commits 43015b9, c6421aa) | §9 |
| BL-98 | Figure v2 | Gameplay pass | Building (commits 5527381, 7375e26, 6402f83, 372f3e5, 7121600, d265b06) | §2, §3 |
| BL-99 | Gun models v2 (8 classes) | Gameplay pass | Building (commits 63f9f65, 5527381, 372f3e5; launcher picture gate open) | §7 |
| BL-100 | First-person gun per class | Gameplay pass | Building (commits 5527381, 6402f83, 2e2de56, 9d3379b, 372f3e5; launcher gate open) | §7 |
| BL-101 | Bodyguard: fights what he can see, answers a shot at the player, watches the back | Gameplay pass | Building (commits 55c60eb, 39c97aa, 4c9ac05, 5fcfbf1, 47f3467, c38d2cb) | §8 |
| BL-102 | World look: bright daylight | Gameplay pass | Building (commits c1aa858, 0ad3edc, 5aeb2a8, 7121600, 0b8dba8, 39d1f2c) | §2, §13 |
| BL-R1 | Input frames | Multiplayer-ready | Decided 2026-12-02 | MULTIPLAYER.md §2 R1 (DESIGN.md §13) |
| BL-R2 | Seeded RNG | Multiplayer-ready | Decided 2026-12-02 | MULTIPLAYER.md §2 R2 |
| BL-R3 | No clock | Multiplayer-ready | Decided 2026-12-02 | MULTIPLAYER.md §2 R3 |
| BL-R4 | Events | Multiplayer-ready | Decided 2026-12-02 | MULTIPLAYER.md §2 R4 |
| BL-R5 | Numeric ids | Multiplayer-ready | Decided 2026-12-02 | MULTIPLAYER.md §2 R5 |
| BL-R6 | Plain-data state | Multiplayer-ready | Decided 2026-12-02 | MULTIPLAYER.md §2 R6 |
| BL-R7 | Bots use InputFrame | Multiplayer-ready | Decided 2026-12-02 | MULTIPLAYER.md §2 R7 |

The BL-R rules apply from M0 on (MULTIPLAYER.md MP0). The decisions of 2026-12-02, the open notes that remain, and the applied design changes are at the end of [requirements.md](./requirements.md).
