# Breachline v1 requirements: M4: depth

Part of the Breachline requirements. The shared conventions (priority, status words, test names, units) and the index of every id are in [../requirements.md](../requirements.md); the interfaces and tables C1 to C14 are in [../contracts.md](../contracts.md).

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
