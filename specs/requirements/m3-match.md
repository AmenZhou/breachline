# Breachline v1 requirements: M3: match, and the robot test (BL-75)

Part of the Breachline requirements. The shared conventions (priority, status words, test names, units) and the index of every id are in [../requirements.md](../requirements.md); the interfaces and tables C1 to C14 are in [../contracts.md](../contracts.md).

## M3 — Match

### BL-42 Team Deathmatch
P1 · Decided 2026-12-02; the end rule changed by owner decision 2026-12-11 · DESIGN.md §4, §15 (M3)
Team Deathmatch MUST be the player plus 5 bots against 6 bots on Saltworks (6 v 6: 11 bots, 12 actors); on Longshore it is 8 v 8 (the player plus 7 bots against 8: 15 bots, 16 actors; BL-94, Proposed 2026-12-06). A match always runs the full 10:00; reaching a kill count no longer ends it. At 10:00 the team with more kills wins.
Owner decision 2026-12-11, word for word: "Play on until the timer ends (Recommended)" (the owner said the match "immediately ends" at 50 kills and should keep going). Before (2026-12-02 to 2026-12-11): the first team to 50 kills won at once; `MATCH.tdmKills: 50` is removed from `tuning.ts`.
Acceptance:
- `match.test.ts › reaching 50 kills, or more, does not end the match`
- `match.test.ts › at tick 36000 (10:00) the team with more kills wins`
- `match.test.ts › 6 players per team at start`
A tie when 10:00 runs out is a draw.

### BL-43 Respawn delay
P1 · Decided 2026-12-02; the shield rule Decided 2026-12-04 (numbers Building, commit ecd4776; bodyguard link death Building, commit 367b362; bodyguard respawn Building, commits daf2ff7, 051a045) · DESIGN.md §1, §4
A dead player or bot MUST respawn after 3 s, until the match ends (10:00 in Team Deathmatch since 2026-12-11, BL-42). Proposed 2026-12-05 (BL-91): a bodyguard's link death (he dies in the tick the player dies, `weapon: 'link'`) is not a respawn trigger of its own: it sets his `deathTick` like any death and this same 3 s timer applies; the shield below does not stop a link death. Proposed 2026-12-05 (BL-91, owner choice "Respawn near me (Recommended)"): the 3 s timer is unchanged, only the place changes (BL-44).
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
