# Breachline v1 requirements: Guns, aim and missiles (gameplay pass)

Part of the Breachline requirements. The shared conventions (priority, status words, test names, units) and the index of every id are in [../requirements.md](../requirements.md); the interfaces and tables C1 to C14 are in [../contracts.md](../contracts.md).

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
- Amended 2026-12-10 (Proposed, BL-113): the picture becomes the layered explosion (flash, fireball, dust ring, sparks, smoke 2 to 3 s; with `FX.enabled` false the one growing sphere above stays, H6); the damage rules, radius, falloff and "does not destroy or move any wall" are unchanged; still no debris, no blood, no dismemberment.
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
