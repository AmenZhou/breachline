# Breachline v1 requirements: M5: polish

Part of the Breachline requirements. The shared conventions (priority, status words, test names, units) and the index of every id are in [../requirements.md](../requirements.md); the interfaces and tables C1 to C14 are in [../contracts.md](../contracts.md).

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
P2 · Proposed (amended 2026-12-10, owner yes: "Yes, as written (Recommended)") · DESIGN.md §3, §7, §15 (M5); BL-112
Sound MUST use the Web Audio API with CC0 recordings and synthesis (BL-112). Every class has its own shot sound; guns of one class share it (eight classes). Sound is triggered by events (C6), plus render-side detection that reads state and never writes it: footsteps from the swing phase and the box under the feet, landing, weapon switch, the near-miss crack and the low-health heartbeat. Sound never feeds the sim. It arrives with the realism pass; before it the game is silent. **Decided 2026-12-10 (owner, "Yes, as written (Recommended)"):** this amendment is accepted; without it there would be no footsteps or landing sound. (2026-12-09 text: "Sound MUST use the Web Audio API with CC0 or synthesized sounds. Each of the five original guns sounds different; the five gameplay-pass guns reuse the shot sound (BL-81). Sound is triggered only by events (C6), never by reading state. All sound arrives in M5; before M5 the game is silent.")
Acceptance:
- (M5, not built: neither `src/audio.ts` nor any audio test exists in this branch) `audio.test.ts › each of the five original gun ids maps to a different sound` (amended 2026-12-10, Proposed: the five gameplay-pass guns no longer reuse the shot sound (BL-81, BL-89): each of the 8 gun classes has its own sound, BL-112's class line; the five original guns still differ)
- `audio.test.ts › sound plays on shot, hit, kill, explosion, shell, reload and streak events only` (amended 2026-12-10: replaced by BL-112's event line and its footstep line; the five-gun line now covers eight classes) (R4, C6)
- `audio.test.ts › grenade, Barrage and drone sounds come from explosion, shell and shot events` (amended 2026-12-10, Proposed: in this branch only the Petrel's `explosion` event exists, `src/sim/damage.ts` emits no `shell` event (the type is declared in `SimEvent`, nothing emits it) and the frag grenade, the Barrage and the Wasp Drone are not built (M4), so the Petrel blast plays BL-112's explosion row and grenade, Barrage shell and drone are silent in this pass; BL-112 lists the row and its test line)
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
Settings MUST include FOV 70–110 (default 90), mouse sensitivity and volume, and MUST be saved (BL-66). The settings module with its defaults (sensitivity 1.0, FOV 90, volume 80%, reduced shake off) exists from M0 (C2); this requirement adds only the settings UI (`screen-settings`, the `settings-*` selectors of C14) and the saving, in M5. FOV is horizontal degrees at a 16:9 window, converted to the three.js vertical FOV from the aspect ratio (C3). A window wider than 16:9 keeps the 16:9 vertical FOV and shows more at the sides (owner 2026-12-07, "Keep normal height, widen sides"; found on the owner's 3840 × 992 window, where the vertical FOV had fallen to about 29° and the first-person gun of BL-100 lay below the bottom edge), so the first-person gun stays in view on wide screens; narrower windows are unchanged. Sensitivity 1.0 means 0.1° of turn per mouse pixel (default; owner may change at PLAYTEST).
Acceptance:
- `settings.test.ts › a window wider than 16:9 keeps the 16:9 vertical FOV`
- `viewgun.test.ts › every first-person gun lies inside the view on a 3.9:1 window`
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
Pointer (2026-12-08, no change of rule): the team colours Meridian `0x5b8db8` and Ashfall `0xd9822b` are unchanged; they are now on the armbands, the chest patch and the back panel instead of the vest and sleeves (BL-98). If the 30 m check fails, the patch and panel sizes of BL-98 are the first thing to raise.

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
