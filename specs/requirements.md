# Breachline v1 — Requirements

Source: [DESIGN.md](../DESIGN.md) (v0.1) and [MULTIPLAYER.md §2](../MULTIPLAYER.md). Index and status legend: [README.md](./README.md). Exact interfaces, tables and defaults (time, body, movement, input frame, events, `__game`, map schema, bots, unlock catalogue, metrics, banned names, files): [contracts.md](./contracts.md), cited as C1 to C14.

Priority: P1 core, P2 important, P3 nice to have.
"Owner check at PLAYTEST" means only a person can judge it. There is no fake test.
Test names use the form `file.test.ts › test name` (the file sits next to its source, C2). They are targets for the build phases, not existing tests.
A time in ms or s is checked within ±1 tick (C1). Tests import expected numbers from `src/sim/tuning.ts`, not from literals; the one exception is `tuning.test.ts`, which pins every DESIGN.md number as a literal (C2). Test titles may keep the human numbers.
Coordinates, axes, yaw and units follow C3; `pos` is the feet.
A value that the owner did not decide is a default and is marked "(default; owner may change at PLAYTEST)"; its requirement stays Proposed.

---

## Where the requirements are

Owner decision 2026-12-11: this file was split. M0 to M5 have one file each; the gameplay pass is split by topic. Ids and wording did not change. Each requirement has exactly one home; to find one, use the id table below.

| File | Requirements |
|---|---|
| [m0-walk.md](./requirements/m0-walk.md) | M0: grey-box walk: BL-1, BL-2, BL-3, BL-4, BL-5, BL-6, BL-7, BL-8, BL-9, BL-10, BL-11, BL-12, BL-13, BL-14 |
| [m1-shoot.md](./requirements/m1-shoot.md) | M1: shoot: BL-15, BL-16, BL-17, BL-18, BL-19, BL-20, BL-21, BL-22, BL-23, BL-24, BL-25, BL-26, BL-27, BL-28, BL-29, BL-30 |
| [m2-bots.md](./requirements/m2-bots.md) | M2: bots: BL-31, BL-32, BL-33, BL-34, BL-35, BL-36, BL-37, BL-38, BL-39, BL-40, BL-41 |
| [m3-match.md](./requirements/m3-match.md) | M3: match, and the robot test (BL-75): BL-42, BL-43, BL-44, BL-45, BL-46, BL-47, BL-48, BL-49, BL-50, BL-51, BL-75 |
| [m4-depth.md](./requirements/m4-depth.md) | M4: depth: BL-52, BL-53, BL-54, BL-55, BL-56, BL-57, BL-58, BL-59, BL-60, BL-61, BL-62, BL-63, BL-64, BL-65, BL-66 |
| [m5-polish.md](./requirements/m5-polish.md) | M5: polish: BL-67, BL-68, BL-69, BL-70, BL-71, BL-72, BL-73, BL-74 |
| [guns.md](./requirements/guns.md) | Guns, aim and missiles (gameplay pass): BL-76, BL-78, BL-79, BL-80, BL-81, BL-82, BL-83, BL-84, BL-89, BL-90 |
| [hud.md](./requirements/hud.md) | Health bar, map box, radar and map choice (gameplay pass): BL-77, BL-95, BL-96, BL-97 |
| [maps.md](./requirements/maps.md) | Glass, windows, Longshore and stairs (gameplay pass): BL-85, BL-86, BL-87, BL-92, BL-93 |
| [bots.md](./requirements/bots.md) | Bodyguard and bots on several floors (gameplay pass): BL-91, BL-94, BL-101 |
| [figures.md](./requirements/figures.md) | People, gun models and their look (gameplay pass): BL-88, BL-98, BL-99, BL-100, BL-103, BL-104, BL-107, BL-115 |
| [world.md](./requirements/world.md) | World look: daylight, textures, sky, walls and ground (gameplay pass): BL-102, BL-105, BL-106, BL-108, BL-109, BL-110, BL-111, BL-117 |
| [sound-feel.md](./requirements/sound-feel.md) | Sound, shot visuals, gun motion and camera feel (gameplay pass): BL-112, BL-113, BL-114, BL-116 |
| [multiplayer.md](./requirements/multiplayer.md) | Multiplayer-ready rules: BL-R1, BL-R2, BL-R3, BL-R4, BL-R5, BL-R6, BL-R7 |
| [open-questions.md](./requirements/open-questions.md) | Owner answers of 2026-12-02, review notes and design changes |

---

## Gameplay pass (owner request 2026-12-03)

Added 2026-12-03 from the owner's requests: more realistic people, more guns, windows in some walls, a health display that shows loss and regeneration, more accurate guns, a scope, more zoom, and missiles. Every requirement here was written as **Proposed**; the status line under each heading says where it stands now (Building once built on feature/gameplay-pass, Built only after the merge), and every number stays a proposal for the owner to confirm at PLAYTEST (the owner's own request is the reason for the requirement, not for its numbers). R1–R7 stay true: sim rules (zoom, spread, recoil, guns, missiles, glass) live in `src/sim/` as plain data with seeded RNG and no clock; the health bar, scope, figure and blast picture are drawing and HUD that read state and events and never write them (BL-R4, BL-70). Original look and names only (BL-13); no gore (DESIGN.md §2). Milestone: "Gameplay pass" (after M4). All tuning numbers live in `src/sim/tuning.ts` and are pinned in `tuning.test.ts` (BL-4).


## Id table

| Id | Title | File |
|---|---|---|
| BL-1 | Fixed 60 Hz simulation step | [m0-walk.md](./requirements/m0-walk.md) |
| BL-2 | Frame accumulator clamp | [m0-walk.md](./requirements/m0-walk.md) |
| BL-3 | sim/ has no Three.js | [m0-walk.md](./requirements/m0-walk.md) |
| BL-4 | Tunable numbers in one file | [m0-walk.md](./requirements/m0-walk.md) |
| BL-5 | Ground movement speeds | [m0-walk.md](./requirements/m0-walk.md) |
| BL-6 | Slide | [m0-walk.md](./requirements/m0-walk.md) |
| BL-7 | Jump | [m0-walk.md](./requirements/m0-walk.md) |
| BL-8 | AABB collision | [m0-walk.md](./requirements/m0-walk.md) |
| BL-9 | Map JSON format | [m0-walk.md](./requirements/m0-walk.md) |
| BL-10 | Saltworks map | [m0-walk.md](./requirements/m0-walk.md) |
| BL-11 | Input and controls | [m0-walk.md](./requirements/m0-walk.md) |
| BL-12 | Debug hook for the test agent | [m0-walk.md](./requirements/m0-walk.md) |
| BL-13 | Original content | [m0-walk.md](./requirements/m0-walk.md) |
| BL-14 | v1 is single-player vs bots | [m0-walk.md](./requirements/m0-walk.md) |
| BL-15 | Hitscan ray test | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-16 | Fire rate, magazine, reload | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-17 | Kestrel assault rifle | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-18 | P-10 pistol | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-19 | Damage falloff | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-20 | Hit zones | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-21 | Health and regeneration | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-22 | Recoil | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-23 | Spread | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-24 | Weapon switch | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-25 | Hitmarker and kill marker | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-26 | Damage direction arcs | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-27 | Muzzle flash and camera kick | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-28 | Bullet holes | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-29 | Core HUD: crosshair and ammo | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-30 | Sim tests pass | [m1-shoot.md](./requirements/m1-shoot.md) |
| BL-31 | Eleven bots, respawn | [m2-bots.md](./requirements/m2-bots.md) |
| BL-32 | Bot state machine | [m2-bots.md](./requirements/m2-bots.md) |
| BL-33 | Navigation: waypoints and A* | [m2-bots.md](./requirements/m2-bots.md) |
| BL-34 | Sight | [m2-bots.md](./requirements/m2-bots.md) |
| BL-35 | Hearing | [m2-bots.md](./requirements/m2-bots.md) |
| BL-36 | Aim model | [m2-bots.md](./requirements/m2-bots.md) |
| BL-37 | Difficulty table | [m2-bots.md](./requirements/m2-bots.md) |
| BL-38 | Retreat to cover | [m2-bots.md](./requirements/m2-bots.md) |
| BL-39 | Bots act like people | [m2-bots.md](./requirements/m2-bots.md) |
| BL-40 | Death presentation, no gore | [m2-bots.md](./requirements/m2-bots.md) |
| BL-41 | Performance target | [m2-bots.md](./requirements/m2-bots.md) |
| BL-42 | Team Deathmatch | [m3-match.md](./requirements/m3-match.md) |
| BL-43 | Respawn delay | [m3-match.md](./requirements/m3-match.md) |
| BL-44 | Spawn rule | [m3-match.md](./requirements/m3-match.md) |
| BL-45 | Kill credit and assists | [m3-match.md](./requirements/m3-match.md) |
| BL-46 | Match HUD | [m3-match.md](./requirements/m3-match.md) |
| BL-47 | Scoreboard | [m3-match.md](./requirements/m3-match.md) |
| BL-48 | End-of-match screen | [m3-match.md](./requirements/m3-match.md) |
| BL-49 | AI playtest agent | [m3-match.md](./requirements/m3-match.md) |
| BL-50 | Spawn deaths under 2% | [m3-match.md](./requirements/m3-match.md) |
| BL-51 | Balance report | [m3-match.md](./requirements/m3-match.md) |
| BL-52 | Hornet SMG | [m4-depth.md](./requirements/m4-depth.md) |
| BL-53 | Breaker-12 shotgun | [m4-depth.md](./requirements/m4-depth.md) |
| BL-54 | Longwatch sniper | [m4-depth.md](./requirements/m4-depth.md) |
| BL-55 | Frag grenade | [m4-depth.md](./requirements/m4-depth.md) |
| BL-56 | Attachments | [m4-depth.md](./requirements/m4-depth.md) |
| BL-57 | Loadout | [m4-depth.md](./requirements/m4-depth.md) |
| BL-58 | Streak counting | [m4-depth.md](./requirements/m4-depth.md) |
| BL-59 | Echo Ping | [m4-depth.md](./requirements/m4-depth.md) |
| BL-60 | Saltline Barrage | [m4-depth.md](./requirements/m4-depth.md) |
| BL-61 | Wasp Drone | [m4-depth.md](./requirements/m4-depth.md) |
| BL-62 | Minimap | [m4-depth.md](./requirements/m4-depth.md) |
| BL-63 | Grenade count and streak progress | [m4-depth.md](./requirements/m4-depth.md) |
| BL-64 | XP awards | [m4-depth.md](./requirements/m4-depth.md) |
| BL-65 | Levels and unlocks | [m4-depth.md](./requirements/m4-depth.md) |
| BL-66 | Save in localStorage, with validation | [m4-depth.md](./requirements/m4-depth.md) |
| BL-67 | CC0 assets only, recorded | [m5-polish.md](./requirements/m5-polish.md) |
| BL-68 | Low-poly models | [m5-polish.md](./requirements/m5-polish.md) |
| BL-69 | Sound | [m5-polish.md](./requirements/m5-polish.md) |
| BL-70 | HUD as HTML/CSS overlay | [m5-polish.md](./requirements/m5-polish.md) |
| BL-71 | Screens and menus | [m5-polish.md](./requirements/m5-polish.md) |
| BL-72 | Settings | [m5-polish.md](./requirements/m5-polish.md) |
| BL-73 | Accessibility | [m5-polish.md](./requirements/m5-polish.md) |
| BL-74 | Control mode | [m5-polish.md](./requirements/m5-polish.md) |
| BL-75 | Robot test agent plays the finished game | [m3-match.md](./requirements/m3-match.md) |
| BL-76 | Aim down sights and field of view | [guns.md](./requirements/guns.md) |
| BL-77 | Health bar | [hud.md](./requirements/hud.md) |
| BL-78 | Aim zoom | [guns.md](./requirements/guns.md) |
| BL-79 | Scope overlay | [guns.md](./requirements/guns.md) |
| BL-80 | Aim accuracy | [guns.md](./requirements/guns.md) |
| BL-81 | New guns: Harrier, Gannet, Wren | [guns.md](./requirements/guns.md) |
| BL-82 | Loadout for the new guns | [guns.md](./requirements/guns.md) |
| BL-83 | Petrel missile launcher | [guns.md](./requirements/guns.md) |
| BL-84 | Missile blast | [guns.md](./requirements/guns.md) |
| BL-85 | Glass boxes in the map | [maps.md](./requirements/maps.md) |
| BL-86 | Glass: sight, bullets, missiles, blast, hearing, navigation | [maps.md](./requirements/maps.md) |
| BL-87 | Windows in Saltworks | [maps.md](./requirements/maps.md) |
| BL-88 | Humanoid people | [figures.md](./requirements/figures.md) |
| BL-89 | Hailstone: one-hit machine gun | [guns.md](./requirements/guns.md) |
| BL-90 | Three guns: two main guns and a secondary | [guns.md](./requirements/guns.md) |
| BL-91 | Bodyguard: a teammate who follows the player and dies with them | [bots.md](./requirements/bots.md) |
| BL-92 | Longshore map | [maps.md](./requirements/maps.md) |
| BL-93 | Stairs: stepping down | [maps.md](./requirements/maps.md) |
| BL-94 | Bots on several floors | [bots.md](./requirements/bots.md) |
| BL-95 | Map box (top view of the whole battlefield) | [hud.md](./requirements/hud.md) |
| BL-96 | Radar (everything in gun range, deliberately rough) | [hud.md](./requirements/hud.md) |
| BL-97 | Choosing the map | [hud.md](./requirements/hud.md) |
| BL-98 | Figure v3: real soldiers | [figures.md](./requirements/figures.md) |
| BL-99 | Gun models v3 (8 classes, rounded and detailed) | [figures.md](./requirements/figures.md) |
| BL-100 | First-person gun per class (finer detail) | [figures.md](./requirements/figures.md) |
| BL-101 | Bodyguard: fights what he can see, answers a shot at the player, watches the back | [bots.md](./requirements/bots.md) |
| BL-102 | World look: bright daylight | [world.md](./requirements/world.md) |
| BL-103 | Far figure version | [figures.md](./requirements/figures.md) |
| BL-104 | Figure and gun surface look | [figures.md](./requirements/figures.md) |
| BL-105 | World textures: concrete, container, metal, wood and ground from CC0 scans | [world.md](./requirements/world.md) |
| BL-106 | Building detail: neighbour-aware edge wear, ground contact shade and flush trims | [world.md](./requirements/world.md) |
| BL-107 | Figure and gun detail normals, `bao` and frame cost | [figures.md](./requirements/figures.md) |
| BL-108 | Sky, sun, light and haze | [world.md](./requirements/world.md) |
| BL-109 | Horizon backdrop, outside apron and perimeter wall skins | [world.md](./requirements/world.md) |
| BL-110 | Wall kinds, wear and grime, flush wall details | [world.md](./requirements/world.md) |
| BL-111 | Ground zones, water, decals and flat dressing | [world.md](./requirements/world.md) |
| BL-112 | Sound | [sound-feel.md](./requirements/sound-feel.md) |
| BL-113 | Shot visuals | [sound-feel.md](./requirements/sound-feel.md) |
| BL-114 | First-person gun motion | [sound-feel.md](./requirements/sound-feel.md) |
| BL-115 | Soldier aim pose and gait | [figures.md](./requirements/figures.md) |
| BL-116 | Camera feel | [sound-feel.md](./requirements/sound-feel.md) |
| BL-117 | Windows: sky reflection, tint and dirt | [world.md](./requirements/world.md) |
| BL-R1 | Input frames | [multiplayer.md](./requirements/multiplayer.md) |
| BL-R2 | Seeded RNG | [multiplayer.md](./requirements/multiplayer.md) |
| BL-R3 | No clock | [multiplayer.md](./requirements/multiplayer.md) |
| BL-R4 | Events | [multiplayer.md](./requirements/multiplayer.md) |
| BL-R5 | Numeric ids | [multiplayer.md](./requirements/multiplayer.md) |
| BL-R6 | Plain-data state | [multiplayer.md](./requirements/multiplayer.md) |
| BL-R7 | Bots use InputFrame | [multiplayer.md](./requirements/multiplayer.md) |
