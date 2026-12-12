# Breachline — Game Design (v0.1, draft)

> Working title. A fast, arcade-style military first-person shooter for the browser.
> Same genre and feel as modern military FPS games, but its own world, names, maps and look.
> Status: specs approved 2026-12-02 (see specs/); being built on feature/breachline-v1.
> Note: this is the original design. Where it says "6v6", "Map 1 Saltworks only" or "minimap (top-left)", BL-92 to BL-97 in specs/requirements/ (maps.md, bots.md, hud.md; Longshore, team size 8, map box and radar) win.

---

## 1. Pitch

Fast 6v6 matches on small three-lane maps. You die quickly, you respawn quickly, and you go straight back into the fight.
Each match is 10 minutes. Kills you get without dying earn streak rewards, and playing matches unlocks guns and attachments.
Version 1 is **single-player against bots**. It runs in a browser tab with no install.

### Pillars
1. **Fast time-to-kill (TTK):** about 250 ms close up. Aim and position decide fights, not the size of the health bar.
2. **Back in the fight within 5 s:** a short respawn delay and spawns placed near the action.
3. **Every gun feels different:** each has its own recoil, sound and job.
4. **Bots that act like people:** they take cover and miss sometimes. They are never aimbots. (Flanking is a later idea.)

---

## 2. Genre conventions vs. what is ours

| We use these (genre conventions) | We make these ourselves (no copying) |
|---|---|
| Hitscan guns, aim down sights (ADS), sprint, slide, crouch | Game name, logo, factions, characters |
| Health that comes back on its own, fast TTK | Every map (no remakes of well-known maps) |
| Rewards for kills in a row (streaks), loadouts, unlocks by level | Streak names and effects (no "UAV", "Care Package" and so on) |
| Team Deathmatch, capture-point modes | HUD look, menus, music, sound |

**Setting:** the near future, around 2041. Two fictional private-military factions fight over flooded coastal industrial zones:
**Meridian Group** (blue-grey, clean gear) vs **Ashfall Company** (rust and orange, patched-together gear).
**Content level:** Teen. No gore. A dead soldier falls and fades out after 2 s.

---

## 3. Scope decisions (defaults, can change)

| Decision | Default | Why |
|---|---|---|
| Platform | Browser, desktop, keyboard and mouse | Same as Minecraft-mini and jet-pilot; nothing to install |
| Stack | TypeScript + Three.js + Vite + Vitest | Same versions as `~/apps/Minecraft`, so nothing new to learn |
| Players | Single-player vs bots in v1, then online multiplayer | **Decided 2026-12-02: plan both, bots ship first.** Multiplayer design: [MULTIPLAYER.md](./MULTIPLAYER.md) |
| Art | Grey-box primitives first, then free CC0 low-poly models (Kenney, Quaternius) | Cheap; game feel before looks |
| Audio | Web Audio API with CC0 or synthesized sounds | No paid assets |

---

## 4. Core loop

```
Main menu → pick a loadout → spawn → fight → die or get kills
   ↑                                        ↓
   └── XP and unlocks ← end of match ← respawn after 3 s (until 10:00)
```

- **Mode 1, Team Deathmatch:** the player plus 5 bots against 6 bots. The match always runs the full 10:00 (owner decision 2026-12-11; it used to end at 50 kills). The team ahead at 10:00 wins; a tie is a draw.
- **Mode 2, Control:** three capture points (A, B and C). A point is captured by standing within 4 m of it for 5 s with no enemy inside 4 m. Each held point scores 1 point/s for its holder, and a contested point does not change hands. The first team to 200 wins.

---

## 5. Controls

| Input | Action |
|---|---|
| WASD | Move |
| Mouse | Look (Pointer Lock API) |
| Left mouse | Fire |
| Right mouse | Aim down sights (hold) |
| Shift | Sprint (toggle) |
| C | Crouch. Press it while sprinting to slide |
| Space | Jump |
| R | Reload |
| 1 / 2 | Primary / secondary weapon |
| G | Grenade |
| 3 / 4 / 5 | Use a streak reward |
| Tab | Scoreboard |
| Esc | Pause and settings (mouse sensitivity, FOV, volume) |

---

## 6. Movement (all numbers can be tuned in one file)

| State | Speed (m/s) | Notes |
|---|---|---|
| Walk | 4.5 | |
| Sprint | 6.5 | You cannot shoot. 150 ms delay before you can fire after a sprint |
| Crouch | 2.2 | Smaller hitbox |
| Slide | 8.0 → 2.2 over 0.6 s | Then crouch. 1 s cooldown, which starts when the slide ends |
| ADS walk | 2.7 | 60% of walk speed |
| Jump | 1.0 m high | Shots fired in the air spread 3x wider |

Physics runs at a **fixed 60 Hz**, separate from the render frame rate.

---

## 7. Gunplay

**The player has 100 HP.** Health starts coming back 4 s after the last hit and is full again within 2 s.
**Hit zones:** head ×1.5 (×2 for the sniper rifle), body ×1.0, limbs ×0.85.
**Recoil:** a fixed pattern for each gun (a list of up/sideways kicks) plus a small random wobble, so players can learn the pattern.
**Hip fire:** a spread cone. ADS shrinks it to almost nothing.

| Gun (made-up name) | Class | Damage near → far | Falloff range | RPM | Mag | Reload (s) | ADS (ms) | Body hits to kill close |
|---|---|---|---|---|---|---|---|---|
| **KV-9 "Kestrel"** | Assault rifle | 30 → 22 | 25 → 45 m | 750 | 30 | 2.2 | 250 | 4 (≈240 ms) |
| **Hornet SMG** | SMG | 25 → 16 | 12 → 25 m | 900 | 32 | 1.9 | 180 | 4 (≈200 ms) |
| **Breaker-12** | Shotgun | 8 pellets × 18 | 6 → 12 m | 70 | 6 | 0.5 per shell | 220 | 1 (≤ 6 m) |
| **Longwatch .338** | Sniper rifle | 100 | none | 45 | 5 | 3.0 | 450 | 1 to head or body (head ×2); a limb hit does not kill |
| **P-10 sidearm** | Pistol | 34 → 25 | 10 → 20 m | semi-auto | 12 | 1.4 | 150 | 3 |
| **Frag grenade** | Thrown | 150 → 0 | 0 → 6 m radius | | 1 | | | Fuse 2.5 s, you can hold it |

**Attachments** (one slot each: one attachment per primary gun, and the P-10 takes none; each one only changes numbers; all four fit every primary gun, except no Red dot on the Longwatch; the Suppressor also hides the muzzle flash):
Red dot (clearer sight picture), Extended mag (+50% ammo, +15% ADS time), Suppressor (not shown on the minimap when firing, −15% range), Foregrip (−20% recoil, +10% ADS time).

**Feedback:** hitmarker and tick sound, a different X and sound for a kill, red arcs showing where damage came from, muzzle flash, a short camera kick, bullet holes (capped at 64, oldest removed first).

---

## 8. Bots

A small state machine for each bot:

```
ROAM ──sees enemy──▶ ENGAGE ──lost sight──▶ SEEK (last known spot, 5 s) ──▶ ROAM
  ▲                    │ HP < 35
  └──── healed ◀── RETREAT (to the nearest cover point)
```

- **Navigation:** hand-placed waypoint graph in the map file, plus A* (a map has fewer than 200 nodes, so this is cheap).
- **Seeing:** a 110° view cone plus a ray test against the map boxes. Bots hear unsuppressed shots within 40 m.
- **Being fair:** aim error is added as an angle and gets smaller the longer a bot tracks a target. Bots never snap onto a target.

| Difficulty | Reaction (ms) | Aim error | Tracking speed |
|---|---|---|---|
| Recruit | 600 | 6° | slow |
| Regular | 350 | 3.5° | medium |
| Veteran | 200 | 1.5° | fast |

---

## 9. Maps

**Map 1, "Saltworks"** (flooded industrial port, 80 × 60 m): the classic three lanes.
- **Left:** a long sight line along the dock, good for snipers.
- **Middle:** a warehouse with close-range fights inside, good for SMGs and shotguns.
- **Right:** a container yard with mid-range fights and many corners.

**Map format:** one JSON file that lists boxes (`{min, max, material}`), spawn points, waypoints, cover points and capture points.
The **same data builds both the collision and the visuals**, so the two can never disagree.

**Spawn rule:** choose the team spawn point with the fewest enemies that can see it, and break ties by distance to the nearest enemy (farther wins). A player can never spawn within 15 m of a visible enemy. If every spawn has a visible enemy within 15 m, choose the spawn whose nearest visible enemy is farthest away.

---

## 10. Streak rewards (yours; the kill count resets when you die, an earned unused reward is kept until used)

| Kills in a row | Name | Effect |
|---|---|---|
| 3 | **Echo Ping** | Shows all enemies on the minimap for 20 s |
| 5 | **Saltline Barrage** | Mark a point, and 4 mortar shells land there over 3 s (each 120 damage at the centre, falling linearly to 0 at 5 m) |
| 7 | **Wasp Drone** | A small drone follows you for 30 s and shoots enemies within 20 m (15 damage per shot, 4 shots/s, aim error = 2 × Regular bot aim error) |

---

## 11. Progression

- **XP:** kill 100, headshot +25, assist 50, win 500, loss 200, use of a streak reward 50.
- **Levels 1 to 20.** Each level needs a flat 1,000 XP. Each level unlocks a gun, an attachment or a cosmetic: guns and attachments over levels 2–8, colour skins after that. The frag grenade is available from level 1. Saved in `localStorage`, with no accounts. A missing or corrupt save falls back to defaults.
- Start with the Kestrel AR, the P-10 pistol and the Red dot.

---

## 12. HUD and UI

The HUD is **a plain HTML/CSS overlay on top of the canvas**, not drawn in WebGL, because it is cheaper and easier to make accessible.
- Crosshair that opens up with spread, ammo count, grenade count, streak progress, minimap (top-left), kill feed (top-right), score and timer (top-centre), damage direction arcs.
- Screens: main menu, loadout, pause and settings, scoreboard, end of match (XP bar and unlocks).
- Accessibility: settings for FOV (70–110), mouse sensitivity, colour-blind-safe team colours (blue vs orange), and reduced screen shake.

---

## 13. Technical design

```
src/
  main.ts            boot; calls loop.ts
  loop.ts            fixed 60 Hz accumulator (integer microseconds), no DOM
  settings.ts        settings module with defaults (sensitivity, FOV, volume, reduced shake)
  sim/               PURE TypeScript, no Three.js, so every file can be tested in Vitest
    tuning.ts        every tunable number (pinned by tuning.test.ts)
    state.ts         world state as plain data, ids, RNG
    selectors.ts     read-only helpers such as visibleOnMinimap, for render, ui and audio
    progression.ts   XP, levels, unlocks, loadout
    save.ts          localStorage save with validation
    weapons.ts       fire rate, damage falloff, recoil, reload
    damage.ts        hit zones, health regen, kill credit
    movement.ts      player/bot movement, boxes vs. map collision
    raycast.ts       ray vs. box (slab test), used for bullets and bot sight
    bots.ts          state machine, A*, aim model
    match.ts         score, timer, respawn, spawn choice
    streaks.ts       streak counting and effects
  render/            Three.js: scene from map JSON, gun model in view, effects
  ui/                HTML/CSS HUD and menus
  input.ts           pointer lock, keys
  audio.ts           Web Audio
  debug.ts           window.__game = { state(), act(input), step(n), setRealtime(on), unlockAll(), grantReward(id), pause(), resume(), start(opts) }, dev builds only, for the AI test agent (step(n) advances the sim by up to n ticks; see specs/contracts.md C7)
maps/saltworks.json
ai-agent/            Playwright heuristic playtester (no LLM), same pattern as jet-pilot-simulator/ai-agent
```

**Key choices**
- **Sim and render are separate, and the sim is deterministic.** Game rules can be tested without a browser, and this is also the foundation multiplayer would need later (a server running the same `sim/`).
- **The game loop runs at most 5 sim steps per rendered frame and drops the rest.**
- **Hitscan, not bullet physics.** It feels right for the genre, and the cost is one ray test per shot.
- **Collision uses boxes (AABB) only.** No physics engine in v1.
  `// ponytail: AABB world; add capsules or a physics engine only if slopes or round shapes are needed`
- **Performance target:** 60 fps on a 2020 MacBook Air with 11 bots plus the player. Fewer than 300 draw calls (InstancedMesh for repeated props).

The exact interfaces behind this section (input frame, events, `window.__game`, map schema, tuning file, body and movement tables) are in [specs/contracts.md](./specs/contracts.md).

**Multiplayer-ready from day 1.** v1 must follow rules R1–R7 in [MULTIPLAYER.md §2](./MULTIPLAYER.md#2-rules-v1-must-follow-now-cheap-now-expensive-to-add-later):
each sim tick takes `InputFrame`s, uses a seeded RNG, never reads the clock, emits events, uses numeric ids, keeps plain-data state, and runs bots through the same input path as players.
A Vitest determinism test enforces this.

---

## 14. Testing

- **Vitest unit tests** for everything in `sim/`: falloff curves, kills per gun, regen timing, slide decay, A*, spawn choice, streaks.
- **AI playtest agent:** `ai-agent/agent.js`, run headless in heuristic mode (no LLM, no paid calls), which reads `__game.state()`, decides an action and writes JSONL logs. It works with the existing `/web-game-agent-analyze` skill.
- **Robot test (BL-75):** the agent, extended, plays at least 6 full headless matches (Team Deathmatch and Control at Recruit, Regular and Veteran) and over the runs uses every gun, the grenade, every attachment, all three streak rewards, reload, ADS, sprint, slide, jump, and every menu and settings screen. `reports/robot-test.md` gives per run: result, score, kills per side, average TTK per gun, K/D per difficulty, spawn deaths, players stuck > 10 s, NaN or out-of-map positions, browser console errors. After fixes, a round of runs must show 0 console errors, 0 NaN or out-of-map positions, 0 players stuck > 10 s and spawn deaths < 2%.
- **Balance check from logs:** average TTK for each gun, K/D for each bot difficulty, spawn deaths (died within 3 s of spawning, target < 2%).

---

## 15. Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | Grey-box walk | You can walk, sprint, slide and jump around Saltworks built from JSON, with collision working |
| M1 | Shoot | AR + pistol, ADS, recoil, hitmarkers; the sim tests pass |
| M2 | Bots | 11 bots roam, fight, take cover and respawn; 60 fps |
| M3 | Match | Team Deathmatch over 10:00, scoreboard, end screen; the AI agent plays a full match |
| M4 | Depth | All 5 guns, grenade, attachments, streaks, XP and unlocks |
| M5 | Polish | CC0 models, sound, menus, settings, Control mode |
| MP1–MP5 | Multiplayer | See [MULTIPLAYER.md §8](./MULTIPLAYER.md#8-milestones-after-v1-m5) |

---

## 16. Out of scope for v1

Online multiplayer, story campaign, vehicles, destructible walls, gamepad support, mobile, accounts, store or anything paid, voice chat.

## 17. Open questions for the owner

1. ~~Single-player vs bots first, or online multiplayer from day 1?~~ **Decided 2026-12-02: both planned, bots ship first.**
2. ~~Is the near-future private-military setting right, or would you prefer a different era or tone?~~ **Kept 2026-12-02.**
3. ~~Should the TTK stay this fast (arcade feel), or be slower and more tactical?~~ **Kept 2026-12-02.**
