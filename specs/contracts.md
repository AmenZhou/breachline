# Breachline v1 — Contracts

The exact interfaces and tables that the requirements in [requirements/](./requirements/) (index: [requirements.md](./requirements.md)) point to: time and units, files, body, coordinates, movement, aim and weapon timing, input frame, events, the debug API, the map schema, bots, the unlock catalogue, metrics, banned names and the agent log. Added 2026-12-02 for spec-review round 1; revised for rounds 2 and 3.

Status: every value here that is not an owner decision is an orchestrator default, so each is marked "(default; owner may change at PLAYTEST)" and the requirement that cites it stays Proposed. Owner decisions of 2026-12-02 are listed in [requirements/open-questions.md](./requirements/open-questions.md), "Open questions for the owner"; later ones are in the Decisions table of [README.md](./README.md).

---

## C1 Time and units

- Durations in the tuning file are stored in seconds. The sim converts a duration to ticks with `ticks = Math.round(seconds × 60)`. A fire interval is `Math.round(3600 / RPM)` ticks. (default; owner may change at PLAYTEST)
- Every test that checks a time in ms or s allows ±1 tick (±16.7 ms). Examples: Kestrel interval 5 ticks (83 ms); Longwatch 80 ticks; Extended-mag ADS 287.5 ms = 17 ticks.
- The loop accumulator uses integer microseconds. A frame time is `Math.round(ms × 1000)` µs. The accumulator holds µs × 60; each sim step costs 1,000,000. No floating-point sum is kept. (default; owner may change at PLAYTEST)
- Time in the sim is `tick × 1/60 s` (BL-R3).

## C2 Files

- Tuning file: `src/sim/tuning.ts`. Every number in this document and in DESIGN.md §6, §7, §8, §10 and §11 lives there.
- Tuning test: `src/sim/tuning.test.ts` is the one place that pins every DESIGN.md §6, §7, §8, §10 and §11 number as a literal (so a typo in `tuning.ts` fails it). All other tests import their expected values from `tuning.ts` and do not repeat the numbers. Test titles may keep the human numbers.
- Loop: `src/loop.ts`, no DOM and no `window`, so Vitest can drive it with fake frame times. `main.ts` only calls it.
- Settings: `src/settings.ts` holds the settings module with its defaults (mouse sensitivity 1.0, FOV 90, volume 80%, reduced shake off). It exists from M0 so that look, ADS and shake read it; BL-72 (M5) adds only the settings UI and the saving. (default; owner may change at PLAYTEST)
- Allowed imports: files under `src/render`, `src/ui` and `src/audio.ts` may import from `src/sim` only sim types, `src/sim/tuning.ts` (read-only constants), `src/sim/selectors.ts` and the pure read functions of `src/sim/progression.ts` (catalogue, unlocked items, XP for a match). Map types and the map loader live in `src/map/` outside sim and may be imported. Never `step` or any function that mutates state.
- Selectors in `src/sim/selectors.ts` (pure, read-only): `spread(state, actorId)`, `adsZoom(state, actorId)`, `visibleOnMinimap(state, viewerId)`, `crosshairGap(state)`, and (gameplay pass, BL-79, Building) `scopeShown(state, actorId)`, used by both the HUD and render.
- `src/sim/save.ts` takes an injected `{getItem, setItem}` storage object; the browser passes `localStorage`. `src/sim/progression.ts` is pure.
- DOM tests (hud, ui, settings, audio) run under the `happy-dom` Vitest environment, set per file with `// @vitest-environment happy-dom`. The dev dependency `happy-dom` is installed in M0. Web Audio is stubbed in the audio tests (M5: `src/audio.ts` and its tests do not exist in the gameplay-pass branch).
- Tests sit next to their sources as `*.test.ts` (for example `src/sim/weapons.test.ts`). In the requirements a test named `weapons.test.ts › …` means `src/sim/weapons.test.ts`. (default; owner may change at PLAYTEST)
- Dev server: `npm run dev` serves `http://localhost:5180`. (default; owner may change at PLAYTEST)
- The full file tree is in DESIGN.md §13.

## C3 Body, hit zones and coordinates (default; owner may change at PLAYTEST)

| Item | Value |
|---|---|
| Standing box | 0.6 × 1.8 × 0.6 m (x, y, z) |
| Crouching box | 0.6 × 1.2 × 0.6 m |
| Eye height | 1.65 m standing, 1.05 m crouching |
| Head zone | top 0.25 m of the box |
| Limb zone | bottom 0.9 m of the box (standing) or bottom 0.6 m (crouching: half the height) |
| Body zone | between head and limbs |
| Gravity | 20 m/s² |
| Jump speed | 6.32 m/s (apex 1.0 m = v² / 2g) |
| Step-up | 0.35 m: a box edge up to 0.35 m high is walked over |

Bots use the same box and the same zones as the player. All values are in `tuning.ts`.

Vertical integration: the sim uses the exact constant-gravity step per tick, `y += v·dt − ½·g·dt²; v −= g·dt` with `dt = 1/60`, so the jump apex test (1.0 ± 0.05 m) is met by construction (the exact step gives 0.9986 m).

Coordinates:
- `pos` of an actor is its feet (the bottom centre of its box).
- Axes: +x east, +y up, −z north. Yaw 0 faces north (−z); a positive yaw turns left (three.js convention). Pitch is positive looking up.
- The minimap is north-up.
- The FOV setting is horizontal degrees at a 16:9 window; the renderer converts it to the three.js vertical FOV from the aspect ratio, using 16:9 for any window wider than that (owner 2026-12-07, "Keep normal height, widen sides"): a wider window keeps the 16:9 vertical FOV and shows more at the sides. Narrower windows are unchanged.

## C4 Movement, stances and weapon-state rules (default; owner may change at PLAYTEST)

Ground and air:

| Rule | Value |
|---|---|
| Ground acceleration | 40 m/s² toward the target speed |
| Ground deceleration | 50 m/s² when there is no input or the target is slower |
| Air acceleration | 30% of ground acceleration = 12 m/s² (this is the air-control rule); speed in the air is kept, not reset |
| Diagonal input | `(moveX, moveZ)` is normalised to length 1 before the speed is applied |
| Walk reaches 4.5 m/s | 7 ticks (±1) of full input from rest on the ground (4.5 / 40 = 0.1125 s; `ceil(4.5 / 40 × 60)` = 7) |
| Sprint reaches 6.5 m/s | 10 ticks (±1) (`ceil(6.5 / 40 × 60)` = 10) |
| Sprint and slide in the air | Not allowed to start |

Sprint:
- Sprint is a toggle that the sim owns. Input only sends the Shift toggle edge (the sim sees `sprintToggle` go from up to down).
- What ends sprint: move input becomes 0, reload start, crouch (starts a slide if speed ≥ 6 m/s, see below), a fire press edge, an ADS press edge. Jump does not end it. A second Shift press ends it.
- A fire press while sprinting ends sprint, and the first shot comes 9 ticks later (the 150 ms sprint-to-fire delay). Fire is locked for 9 ticks after a sprint ends for any reason, except that a slide start is exempt from this lock (a player can fire on the first tick of a slide).
- Sprint cannot start while ADS is active, while reloading or while a weapon switch is in progress.

ADS:
- `ADS active = adsHeld && !sprinting && !reloading && !switching`.
- `player.ads` is true from the press on, on the tick when ADS conditions hold (it is true while the zoom is still interpolating). Spread and move speed interpolate between hip and ADS values over the gun's ADS time (and back on release); the camera zoom follows the same interpolation (BL-76).
- A reload start ends ADS; ADS resumes after the reload if the button is still held.

Weapon switch:
- `player.weapon` changes at the key press (keys 1, 2, 3 select slot 1, 2, 3, BL-90; the key of the gun in hand, or of an empty slot, does nothing). Each gun keeps its own magazine while stowed (C7). Fire is locked for 24 ticks (0.4 s) from the press. A reload is cancelled by the switch.
- Firing during a reload does nothing, except the Breaker-12 (proposed 2026-12-05, BL-53): its reload adds one shell every 30 ticks, and fire held on a tick with at least 1 shell loaded (and the shot allowed: fire lock 0, not sprinting, no switch in progress) ends the reload at the top of `weaponControls` and shoots in the same tick; the interrupt emits no `reload` event.

Crouch and slide:
- Crouch is a hold (`crouch` button held = crouched). Standing up needs headroom: the standing box must not overlap any box; if it would, the player stays crouched.
- Slide: crouch pressed while sprinting at speed ≥ 6 m/s starts a slide. Direction is locked at the start. Speed falls linearly from 8.0 to 2.2 m/s over 0.6 s (36 ticks) (default). Fire and ADS are allowed in a slide. Jump ends the slide. A slide uses the crouch box. (default)
- A slide ends at 36 ticks, on release of C, or on jump. When it ends: crouch if C is still held; otherwise stand if there is headroom, else crouch. (default)
- The 1 s (60 tick) cooldown starts when the slide ends (owner answer 15).
- Stance `air` uses the standing box.

Aim, recoil and camera:
- The camera and the aim ray both use input yaw/pitch plus `player.recoil`. `state().player.yaw` and `pitch` are the input values; `player.aimYaw` and `aimPitch` include recoil.
- Recoil is a sim aim offset added to the InputFrame yaw and pitch. It recovers toward 0 at a tuning rate when not firing, and is exposed as `player.recoil {yaw, pitch}` (radians). Camera kick is render-only and never changes the sim. The reduced-shake setting scales only the camera kick (BL-73).
- Shotgun pellet cone: the tuning value `GUNS.breaker12.coneDeg`, in degrees, stored as a FULL angle (6, owner-approved 2026-12-05); the sim halves it and converts to radians (`rad(coneDeg / 2)`) for `pelletDirections`, whose `coneRad` argument is the HALF angle in radians (BL-53). The shot's yaw and pitch (aim line plus the once-per-shot offset) come from the exported pure function `aimLineAngles(a, draws)`; the protected-actor filter (BL-44) is applied in `shoot()`, not in `firePellets` or `traceShot`.
- Gun RNG draw order per shot (proposed 2026-12-05, BL-53; the global gun stream `state.rng`, drawn in actor order, BL-R2). Before this task (c6ecd01) every gun drew 4 numbers per shot: 2 for the aim-line offset (radius from `sqrt(u1)`, angle from `u2`), then 2 for the recoil wobble (yaw, pitch). Proposed for the Breaker-12 only: 2 (aim-line offset) + 2 per pellet for pellets 0 to 7 in order (radius = half cone × `sqrt(u1)`, angle = 2π × `u2`, the same formula as the aim-line offset) + 2 (wobble) = 20 draws per shot; every other gun stays at 4. A replay or recording made before this change does not replay after it (the gun stream moves 16 more places after each Breaker-12 shot; determinism tests compare two runs of the same build, so they are unaffected).

## C5 InputFrame

```ts
type InputFrame = {
  id: number;      // player or bot id (BL-R5)
  seq: number;     // goes up by 1 per frame
  buttons: number; // bitmask of HELD keys (table below)
  moveX: number;   // -1..1, right positive
  moveZ: number;   // -1..1, forward positive
  yaw: number;     // radians, absolute
  pitch: number;   // radians, absolute, clamped to ±1.5
};
```

| Bit | Name | Key |
|---|---|---|
| 0 | `fire` | Left mouse |
| 1 | `ads` | Right mouse |
| 2 | `sprintToggle` | Shift |
| 3 | `crouch` | C |
| 4 | `jump` | Space |
| 5 | `reload` | R |
| 6 | `grenade` | G |
| 7 | `weapon1` | 1 |
| 8 | `weapon2` | 2 |
| 9 | `reward3` | 4 |
| 10 | `reward4` | 5 |
| 11 | `reward5` | 6 |
| 12 | `weapon3` | 3 |

The only sim keys are these bits and the two axes (WASD = `moveX`, `moveZ`; the mouse = `yaw`, `pitch`). Tab (scoreboard) and Esc (pause) are UI-only: they have no bit and the sim never sees them. The robot opens the scoreboard by dispatching a `Tab` keydown and keyup on `window`.

`buttons` holds the keys that are down now. The sim derives presses and releases by comparing with the previous frame of that id (stored in state). Step signature: `step(state, frames: Record<number, InputFrame>)` and it returns the events of that tick. A missing frame for an id repeats that id's previous frame. (default; owner may change at PLAYTEST)

## C6 Events

R4's five events (`shot`, `hit`, `kill`, `spawn`, `streak`) are the minimum set. Added: `explosion`, `shell`, `reload`, `match_end`, `capture`. Render, HUD and sound read events for one-shot effects. HUD and render may read state but never write it.

| Field | Type | Meaning |
|---|---|---|
| `type` | string | event name (always) |
| `tick` | number | tick it happened (always) |
| `actorId` | number | who acted: shooter, killer (the credited player), thrower, spawner, capturer; for a drone or a shell event, the drone or shell id |
| `ownerId` | number | the player who owns the drone or shell (present only on events whose `actorId` is a drone or a shell) |
| `targetId` | number | who was hit, killed or affected |
| `pos` | [x,y,z] | where: muzzle for `shot`, impact for `hit`, blast centre for `explosion` and `shell`, spawn point for `spawn`, point position for `capture` |
| `normal` | [x,y,z] | surface normal at an impact on a box (for bullet holes) |
| `weapon` | string | gun id (including `petrel`, whose blast `hit`, `kill` and `explosion` events carry it), `frag`, `barrage` or `wasp` (ids in C10) |
| `zone` | `head`, `body`, `limb` | hit zone, for a bullet `hit` and for `kill` |
| `damage` | number | damage dealt (`hit`) |
| `suppressed` | boolean | true if the Suppressor was on (`shot`) |

Fields per type (all others absent):

| Event | Fields |
|---|---|
| `shot` | actorId, pos, weapon, suppressed; from a drone: actorId = drone id, ownerId, weapon `wasp` (unsuppressed) |
| `hit` | actorId, targetId, pos, normal, weapon, zone, damage (a hit on a box has no targetId and zone). A bullet hit has a zone. An explosion, shell or missile hit has no zone: every explosion (`frag`), shell (`barrage`) or missile blast (`petrel`) emits one `hit` per damaged actor with the damage dealt. A bullet that passes through a glass box (BL-86) emits no `hit` for the glass, so no bullet hole is made on it. Proposed 2026-12-05 (BL-53): a Breaker-12 shot emits one `shot` and then one `hit` per pellet that lands (up to 8: one per pellet impact on an actor, with its own `damage`, or one per pellet impact on a box, with `normal`), and at most one `kill` for a victim; a pellet that would hit an actor already killed by an earlier pellet of the same shot passes it. A protected actor (BL-44) gets no `hit` and no `kill` from a bullet or blast. A drone hit has weapon `wasp` and no zone (body multiplier only). Hits from a drone or a shell carry ownerId |
| `kill` | actorId (always present: the credited player, the owner for a drone or shell kill; equal to targetId for a self-kill, so consumers test `actorId === targetId`), targetId, weapon, zone (absent for explosion, shell, missile and drone kills). Proposed 2026-12-05 (BL-91): a bodyguard's link death is a `kill` with no `actorId` (nobody is credited, so the always-present rule above has this one exception), `targetId` the bodyguard, `weapon: 'link'` and no `zone` |
| `spawn` | actorId (the spawned entity), pos |
| `streak` | actorId, weapon (reward id: `echo`, `barrage`, `wasp`), `used` (false on earn, true on use) |
| `explosion` | actorId (thrower, or the owner who fired the missile), pos, weapon (`frag` or `petrel`) |
| `shell` | actorId (the shell id), ownerId, pos, weapon (`barrage`) |
| `reload` | actorId, weapon, `done` (false on start, true on finish = magazine full). Proposed 2026-12-05 (BL-53): the Breaker-12's per-shell reload emits one start event and one finish event only; a shell landing and an interrupt by fire emit none |
| `match_end` | `winner` (`A`, `B` or `draw`), scores |
| `capture` | actorId (capturer), pos, `point` (`A`, `B`, `C`), `team` |

Kills, assists, XP, streak count and the kill-feed name credit the owner of a drone or shell (BL-45, BL-58, BL-61). (default; owner may change at PLAYTEST)

Damage arcs for an explosion or shell hit point to the blast `pos` (BL-26). Events for later features (streak, explosion, shell, capture, and so on) exist in the type from M0 and are emitted from the milestone that adds the feature.

## C7 `window.__game` (dev builds only, `import.meta.env.DEV`)

| Call | Contract |
|---|---|
| `act(input)` | `input = {moveX, moveZ, yaw, pitch, buttons: {fire, ads, sprintToggle, crouch, jump, reload, grenade, weapon1, weapon2, weapon3, reward3, reward4, reward5}}`. Every field is optional. An omitted field keeps its previous value; `buttons` merges (a button not named keeps its state). It sets the held input and keeps it until `act` is called again. A press is a button set true. The effect appears after the next tick (the sim derives presses by comparing with the previous tick, C5), so it is seen in the `state()` after the next `step` |
| `state()` | Returns the snapshot below. It is plain data and survives `JSON.stringify` and `JSON.parse` unchanged |
| `step(n)` | Advances up to n ticks and returns the number of ticks actually advanced. It stops after the `match_end` tick (phase becomes `ended`), so it returns less than n if the match ends inside n. It returns 0 and changes nothing when phase is not `live` (`paused`, `ended`, `menu`, `loadout`) |
| `setRealtime(on)` | `false` stops the requestAnimationFrame loop from advancing the sim, so `step(n)` drives time alone; `true` starts it again |
| `unlockAll()` | Writes a fully unlocked save (level 20, all items) and reloads the loadout screen data. Used by the robot test (BL-75) |
| `grantReward(id)` | Puts the streak reward `echo`, `barrage` or `wasp` in the player's rewards as if earned (no streak count change). Lets the robot cover every reward (BL-75). (default) |
| `pause()` / `resume()` | Set phase `paused` while `live`, and back to `live`. They need no pointer lock (the robot has none) |
| `start({mode, difficulty, seed, bodyguard?})` | Skips the menus and starts a match; phase becomes `live` with no pointer lock. `mode` is `tdm` or `control`, `difficulty` is `recruit`, `regular` or `veteran`, `seed` is an integer. Proposed 2026-12-05 (BL-91): `bodyguard` is `{primary, secondary}` or `null`; when absent the match has the bodyguard with the loadout screen's picks (default Kestrel and P-10), and `null` starts a match with no bodyguard |

Pause rule: the sim pauses only on a pointer-lock-loss event (`pointerlockchange` to unlocked while phase is `live`), never because the lock was never taken. `start()` and the URL parameters give phase `live` without a lock.

`state()` returns the full sim world state as plain data, so tests and the robot can see everything:

```ts
{
  tick: number,
  phase: 'menu' | 'loadout' | 'live' | 'paused' | 'ended',
  mode: 'tdm' | 'control',
  difficulty: 'recruit' | 'regular' | 'veteran',
  seed: number,
  mapId: string,                     // proposed 2026-12-06, BL-97: a SimState field set by `createState` from `map.id`, 'saltworks' or 'longshore' (C8); plain JSON, included in replay equality
  rng: number,                       // the gun RNG state; the bot RNG state lives in BotBrains (BL-R2, C9)
  score: { A: number, B: number },   // A = player's team (Meridian), B = Ashfall
  timeLeft: number,                  // ticks left of 36000
  player: { id, pos: [x,y,z], vel: [x,y,z], yaw, pitch, hp, alive: boolean,
            yaw, pitch /* input values */, aimYaw, aimPitch /* include recoil */,
            weapon: string | null /* null before M1 */, attachment: string | null, mag: number,
            stance: 'stand'|'crouch'|'slide'|'air',
            sprinting: boolean, ads: boolean,
            instantRefill: boolean /* true for the human player only, set at match setup, BL-16 */,
            slot: 0|1|2 /* the slot in hand, BL-90 */,
            loadout: { primary, primary2: string|null, secondary } /* the three guns by slot (primary, primary2, secondary), BL-90 */,
            mags: [n, n, n] /* magazine of each stowed gun, by slot; `mag` is the one in hand, the entry of the slot in hand is not used, BL-90 */,
            recoil: { yaw, pitch },
            streak: number, rewards: string[], grenades: number,
            protectedUntil: number /* proposed 2026-12-05, BL-44: no damage while tick < this (set to R + 181 by `respawn` at tick R); 0 = none */,
            kills, deaths, assists, lastShotTick, lastShotSuppressed: boolean },
  bodyguard: { primary, secondary } | null,  // proposed 2026-12-05, BL-91: the picks for actor 2; null = no bodyguard
  bots: [{ id, team, pos, yaw, pitch, hp, alive,
           guardOf: number | null,                    // proposed 2026-12-05, BL-91: the player's id for the bodyguard (actor 2), null for every other bot
           state: 'ROAM'|'ENGAGE'|'SEEK'|'RETREAT'|'GUARD',   // read-only copy of the brain state; GUARD only for the bodyguard (BL-91)
           weapon, instantRefill /* always false */, protectedUntil /* as for the player */, kills, deaths, assists, lastShotTick, lastShotSuppressed }],
  brains: BotBrains,                 // read-only, see C9; excluded from replay equality
  projectiles: [{ id, kind: 'frag'|'shell'|'missile', ownerId, pos: [x,y,z], vel: [x,y,z], fuseTicks }],
  drones: [{ id, ownerId, pos: [x,y,z], endTick }],
  echoUntilTick: { A: number, B: number },   // 0 when no Echo Ping is active for that team
  points: [{ id: 'A'|'B'|'C', owner: 'A'|'B'|null, capturingTeam: 'A'|'B'|null, progress: number /* 0..1 */, contested: boolean }],
  events: Event[]                    // debug log: the last 256 events, see below
}
```

Fields of later features exist from M0 with empty or default values (empty arrays, `null`, 0); `player.weapon` is `null` before M1. `progress` freezes while a point is contested.

`state()` is a debug view: the world state plus `BotBrains` (`brains`; the bot RNG lives inside `BotBrains`, so the bot RNG is read from there). Replay equality compares the world state only, excluding `brains`, the bot RNG and `bots[].state`. `state().events` is a separate capped debug log (the last 256 events) that nothing else consumes; the HUD, decals and sound each use their own consumer of the event list that `step` returns.

`points` is empty in TDM. Every actor, projectile and drone has a unique numeric `id` (BL-R5). `lastShotTick` is the tick of the actor's last shot (0 if none) and `lastShotSuppressed` says whether that shot was suppressed; the minimap reads both. Reading `state()` does not change the sim. The `__game` object is absent from production builds. (default; owner may change at PLAYTEST)

Minimap list: `sim/` has a pure `visibleOnMinimap(state, viewerId): number[]` that returns the ids of the actors a viewer's minimap may draw: teammates always (the viewer excluded); an enemy while `tick < echoUntilTick[viewer team]`, or for 120 ticks after its `lastShotTick` if that shot was unsuppressed. It lives in `src/sim/` (for example `selectors.ts`) and is tested in `minimap.test.ts`.

URL parameters (dev and robot): `?mode=tdm|control&difficulty=recruit|regular|veteran&seed=N` start a match directly (phase `live`, no lock). Players pick mode and difficulty on the loadout screen. Proposed 2026-12-06 (BL-97): `?map=saltworks|longshore` picks the map by `parseMapParam` (default longshore); `?map=` alone does not start a match, `parseStartParams` is unchanged.

Echo Ping and the minimap (proposed 2026-12-06, BL-95, BL-96): `echoUntilTick` now makes the radar's enemy blips exact (BL-59); the minimap list below has no effect since BL-95, nothing draws it.

## C8 Map JSON schema

```jsonc
{
  "id": "saltworks",
  "bounds": { "min": [0, 0, 0], "max": [80, 12, 60] },
  "materials": ["concrete", "metal", "wood", "water", "container", "glass"],   // enum, one per box; glass added 2026-12-03 (BL-85, Proposed)
  "boxes":   [ { "min": [x,y,z], "max": [x,y,z], "material": "<enum>" } ],   // a box's id is its index in this array
  "spawns":  [ { "team": "A" | "B", "pos": [x,y,z], "yaw": number } ],
  "waypoints": [ { "id": number, "pos": [x,y,z] } ],
  "edges":   [ [idA, idB] ],                          // listed explicitly, undirected
  "coverPoints": [ { "pos": [x,y,z] } ],
  "capturePoints": [ { "id": "A" | "B" | "C", "pos": [x,y,z], "radius": 4 } ],
  "buildings": [ { "id": number, "x0": number, "z0": number, "x1": number, "z1": number, "floors": number, "roofY": number,
                   "doorways": [ { "x0", "z0", "x1", "z1" } ],
                   "flights":  [ { "x0", "z0", "x1", "z1", "yBottom": number, "yTop": number } ],
                   "windows": number[] } ]   // windows: count per floor, index 0 = floor 1 (spec review round 3). OPTIONAL (proposed 2026-12-06, BL-92, spec review round 2): Saltworks has none; only scripts/build-longshore.mjs writes it; read by the bots (BL-94), the radar (BL-96), validateMap and the map tests
}
```

Solidity (default; owner may change at PLAYTEST):
- The ground is the solid plane `y = bounds.min.y`. Every box is solid. `material` (including `water`) is visual and sound only; it never changes collision or speed. `glass` is solid too, and is also the only material that is not opaque: it is the one thing `material` changes in the sim, and only for rays (BL-85, BL-86, proposed 2026-12-03, Building on `feature/gameplay-pass`).
- Ray modes (one ray code, BL-15): `sight` skips glass boxes (used by bullets, bot sight, the spawn "can see" rule, blast line of sight); `solid` stops at every box (used by the snap rule and the spawn-to-waypoint checks below, and by the Barrage aim ray, BL-60). Missiles and grenades are stopped by glass (BL-83, BL-86).
- Actors are clamped inside `bounds` (invisible walls on all sides).

Validation (`map.test.ts`): `min` ≤ `max` on every axis; every `material` is in the map file's own `materials` list (so `maps/saltworks.json` must list `glass`, BL-87); every edge id exists; every box lies inside the bounds.

Minimums: 6 spawns per team, 30 waypoints (fewer than 200), 12 cover points, 3 capture points (A, B, C, radius 4). Each spawn links to its nearest waypoint with a clear line of sight (a ray from spawn pos + 1.65 m to the waypoint hits no box first). The waypoint graph is connected.

Maps (proposed 2026-12-06, BL-92, BL-97): the bundled maps are the ones listed in `src/map/index.ts`: `saltworks` (80 x 60 m, the minimums above) and `longshore` (`maps/longshore.json`, 120 x 90 m, height 14 m, with golden snapshot `maps/longshore.boxes.json`). Longshore minimums: 8 spawns per team, 250 waypoints (fewer than 600), 60 cover points of which at least 15 on upper floors, 3 capture points (A, B, C, radius 4, on the ground floor), fewer than 600 boxes; the "fewer than 200 waypoints" limit above is Saltworks only. The edge walk check uses waypoint y + 0.4 m and y + 1.65 m, interpolated along the edge; stair edges join tread waypoints. Every `map.test.ts` check of this section runs for each bundled map. The waypoint graph of Longshore joins the floors of a building through its stairs (BL-92).

Buildings (proposed 2026-12-06, BL-92, spec review round 2): the optional `buildings` array above lists each building's footprint (`x0, z0, x1, z1`), `floors`, `roofY` (= floors × 3.4, the slab top), its ground `doorways` boxes (2 per building; the box region is clear of map boxes from y 0 to 2.4, where the header starts), its `flights` (2 for each floor step k = 1 … floors − 1, with `yBottom` = (k − 1) × 3.4 and `yTop` = k × 3.4) and `windows`, the number of windows on each floor (index 0 = floor 1; every entry at least 1). Inside each flight footprint the box tops rise by at most `MOVE.stepUp` per riser, and no box lies between a tread top and tread top + 2.2 m except the treads and the slab the flight lands on. BL-92's map tests read this array.

Support (proposed 2026-12-06, BL-92, every bundled map): along every edge, sampled every 0.25 m, the highest box top under the body footprint (radius `BODY.width / 2`, 0.3 m) that lies at or below the interpolated waypoint y + 0.35 m is within ±0.35 m of that y. Every spawn, cover point and capture point stands on support within 0.05 m of its y. There is no fall damage on any map (tested in `movement.test.ts`, BL-93): holes are kept out of paths by this check. Longshore also has at least 20 % of its waypoints on floor 2 or 3 and no spawn above floor 1.

Snap rule for navigation: a cover point, a shot position or an actor position snaps to the nearest waypoint that has a clear line of sight to it (a `solid` ray from the point to the waypoint hits no box first, glass included); A* runs between the snapped waypoints. After a re-plan the bot's first path node is dropped when it lies behind him along the path (flat dot product of (path[0] - bot) and (path[1] - path[0]) negative) and the straight line from the bot to path[1] is clear (the solid `segmentClear` test of the snap rule, both ends lifted by `BOT.snapHeight`; with a wall in that line the node is kept, so a hairpin never sends him through the wall); BL-33, 2026-12-07.

"Can see" (for the spawn rule BL-44): an enemy can see a spawn when a `sight` ray from the enemy's eye to the spawn pos + 1.65 m hits no opaque box (glass does not block it). No view cone. (default; owner may change at PLAYTEST)

Every cover point and every capture point has a waypoint with clear line of sight (tested in `map.test.ts`). This check uses the `solid` mode, like the snap rule above, because a bot snaps to that waypoint and cannot walk through glass: a waypoint seen only through a glass pane does not count. (The existing test already uses `segmentClear`, which stops at every box.) Built 2026-12-06 (BL-92): the test line ends 0.05 m above the waypoint's y, because on an upper floor the waypoint lies on the top face of the slab it stands on, and a line that ends exactly on that face counts as a hit; the same holds for the spawn check. Bot code that snaps with the `solid` ray must end its line the same way on floors 2 and 3 (BL-94).

Golden snapshot: `maps/saltworks.boxes.json` (and `maps/longshore.boxes.json` for Longshore, BL-92) is a committed copy of the box list (id = index in `boxes`, min, max, material per box). `map.test.ts` compares the live collision boxes with it (BL-68). Changing a box means updating the snapshot in the same commit.

## C9 Bots (default; owner may change at PLAYTEST)

Status of the gameplay-pass rows marked "Proposed 2026-12-05" below (Unstick, held cover, GUARD): Building, commits a949b93, 3f4baf1, 367b362, 1f9d7e6.

| Topic | Rule |
|---|---|
| Brain data | A bot's "brain" (state-machine state, timers, bot RNG, target, path) is a separate plain-data object `BotBrains` outside the sim world state. Bots act only by producing InputFrames (BL-R7). `BotBrains` survives a JSON round trip (tested). `state()` exposes each bot's brain state read-only (`bots[].state`, `brains`) |
| ROAM destination | TDM: a random waypoint, chosen with the bot RNG stream. Control: the nearest capture point not owned by the bot's team (by path length); when the bot's team owns all three points, the nearest owned point, and the bot holds within its radius. A bot capturing a point stays inside the radius until the point is captured or the bot engages |
| Weapon use | Bots fire with the same gun model as players (spread, recoil, falloff). A bot aims down sights when its target is more than 10 m away (3D, BL-94), else it fires from the hip. The bot's `steer` re-plan (`flat(b.dest, goal) > 1`) and stop (`stopDist`) use the same-level rule (flat and |dy| < 1.0 m, BL-94) |
| Role | Proposed 2026-12-06 (BL-94, owner "Upstairs roles"): `role: 'upstairs' \| null` on the brain (plain data). On a map with `buildings` the two highest-id bots of each team, never the bodyguard, have `'upstairs'`; no bot has it on Saltworks. An upstairs bot's ROAM goal is a random cover point with `floorOf` ≥ 2 (bot RNG, one draw per pick) and its SEEK goal is the upper-floor cover point nearest (3D) to the last known enemy position; all else as for other bots, except the trip rule and the hold. Trip rule (2026-12-06, owner "Keep going while fighting"): with an upper-floor goal and not holding, it keeps steering to that goal when it sees an enemy, aims and fires while moving (ENGAGE aim and fire rules, hip or ADS as ENGAGE decides), picks no ground cover and does not stop; RETREAT (low health) is unchanged and picks cover on its own level; on arrival (within `BOT.coverRadius / 2`, 0.5 m, of an upper-floor goal, instead of `BOT.holdDist`) the hold starts. The hold: within 1 m (3D) of a cover point with `floorOf` ≥ 2 it holds `holdAt` for `BOT.upstairsHold` 20 s (1 200 ticks, `holdUntil`, plain data; owner 2026-12-06, "Hold the window"): no SEEK, chase or ROAM move, ENGAGE in place (turn and fire, no move to other cover), otherwise faces out; RETREAT as for any bot but with cover candidates on its own level; the hold ends after 20 s, at death, or when the bot is more than `BOT.coverRadius` (1 m, 3D) from `holdAt`, then ROAM picks a new upper-floor point (not the one held) |
| Lose-sight grace | Proposed by the owner 2026-12-07 (BL-32, "3 s grace before searching"; reason: the robot's Longshore face-off freeze, a 12-tick ENGAGE/SEEK cycle on a sight sliver 4 cm wide): a bot in ENGAGE with no visible enemy stays in ENGAGE for `BOT.loseSightTicks` 180 ticks (3 s) before it goes to SEEK (GUARD for the bodyguard); it goes at once when its target is dead, and the bodyguard goes to GUARD at once, with no grace, when he is beyond `BOT.guardLeash` 12 m (3D) from the living player (corrected 2026-12-07: the leash rule of BL-91/BL-101 wins; the grace applies to him only within the leash). Counted from the first sightless tick L: ENGAGE after the step of tick L + 179, SEEK after the step of L + 180. During the grace: ENGAGE movement goes on (walk to the chosen cover point, or strafe), the target is kept, the aim is at `lastKnown`, no new target is picked, no shot is fired, no re-plan. Sight again within the grace: ENGAGE continues, target and `engageStart` kept. New brain field `lostAt: number` (-1 none, plain data, JSON round trip); `setState` clears it. No random draw. All bots, both maps |
| ENGAGE target | The nearest visible enemy (BL-34), re-chosen every 30 ticks |
| ENGAGE movement | Strafe left or right, direction switched every 1–2 s (bot RNG, uniform); move to a cover point within 8 m (3D, BL-94) on the bot's own level (same level: |dy| < 1.0 m) if one exists and the bot is not in it. "In cover" = within 1 m (3D, BL-94) of a cover point. Proposed 2026-12-05 (owner choice, BL-38): a cover point held by a living teammate (within 1 m of it, 3D, BL-94; the bot itself excluded) is skipped and the next nearest point is taken; with every point within 8 m held the bot strafes as with no cover; no random draw |
| RETREAT | HP < 35 in any state (ROAM, ENGAGE or SEEK) goes to RETREAT |
| ENGAGE to SEEK or GUARD | Not at the first sightless tick but after the lose-sight grace (row above): SEEK for every bot but the bodyguard, GUARD for him (BL-91); `seekUntil` is set when the bot leaves ENGAGE, as before |
| View cone | 110° wide, yaw only (pitch is ignored) |
| Reaction | The delay from the first tick the enemy is seen to the first shot (BL-37) |
| Hearing | An unsuppressed enemy shot within 40 m (3D, BL-94; flat before this task) in ROAM sends the bot to SEEK at the shot position (BL-35). Bots hear only enemy shots (never a teammate's). Drone shots are heard like any unsuppressed shot |
| Aim error | The starting error is a fixed magnitude (BL-37) in a seeded random direction (bot RNG) |
| Loadout | A random primary (bot RNG at match start) among the guns implemented so far (M2: Kestrel only if that is all there is; from M4 the 4 primaries; with BL-81 the 7 hitscan primaries, never `petrel` or `hailstone`), the P-10 secondary, no attachments, no grenades, no streak rewards in v1 |
| Abilities | Bots jump but do not slide |
| Names | Meridian-2…N and Ashfall-1…N, N = teamSize(map): 6 on Saltworks (5 + 6 bots), 8 on Longshore (7 + 8 bots); the player is "You" and takes the Meridian slot 1. Proposed 2026-12-05 (BL-91): in a match with a bodyguard actor 2 is shown as "Bodyguard"; the other Meridian names do not move |
| Difficulty | One difficulty for every bot in a match, chosen on the loadout screen or by URL |
| Unstick | Before this task (c6ecd01): more than `BOT.stuckTicks` (20) ticks asked to move without moving: in that one tick set `jump` when the tick number is even (`t % 2 === 0`), re-plan (`dest = null`), flip `strafe`. Proposed (BL-33, 2026-12-05): also, for `BOT.sidestepTicks` (30, new constant) ticks, turn the walk direction `dir` a quarter turn to the right of `dir` (`(dx, dz)` becomes `(-dz, dx)`, a right turn since yaw 0 faces -z and right is `(cos yaw, -sin yaw)` (C3): a `dir` of `(0, -1)` gives `(1, 0)`; this is the bot's own right only when `dir` is its facing direction, and in ENGAGE strafe `dir` is already `right * strafe`; a `null` direction is left alone; see BL-33), tracked by one new brain field `sidestepUntil`; no RNG draw |
| GUARD | Proposed 2026-12-05 (BL-91): the bodyguard's state in place of ROAM (he never ROAMs or SEEKs). With an empty fight set (enemies he sees within his reach, BL-101: `guardReach(weapon)`, 3D from him; none when he is farther than `BOT.guardLeash` 12 m, 3D, from the player; BL-94) he walks to the guard spot (`BOT.guardBack` 3 m behind and `BOT.guardSide` 2 m right of the player's facing, snapped to the nearest waypoint on the player's level, |dy| < 1.0 m, or, when no waypoint is on his level, by the C8 snap rule over all waypoints (GUARD and respawn alike); re-planned every `BOT.guardReplan` 30 ticks; changed 2026-12-07, owner "Fix both": among the level waypoints the player can see, a clear `segmentClear` line from his chest to the waypoint lifted by `BOT.snapHeight`, and when none is visible among all level waypoints as before; the respawn ring keeps its own rules, BL-91, BL-94) and holds within `BOT.holdDist` (flat, same level, BL-94); a non-empty fight set puts him in ENGAGE (only cover within the leash of the player), and he returns when it is empty or he is beyond the leash of the player, beyond the leash at once with no lose-sight grace (BL-32; the grace applies to him only within the leash); BL-101 (leash, changed): `setState` does not clear `target` on GUARD to ENGAGE or ENGAGE to GUARD, `target` and `engageStart` are kept while that enemy is alive and `t < seekUntil` (set to t + `BOT.seekTime` on ENGAGE exit), otherwise cleared, no new brain field. Player dead: he waits where he is and the leash is measured from himself. Catch-up sprint (proposed 2026-12-05, BL-91): in GUARD with a living player he presses `sprintToggle` (C4, one-tick edge) when he is more than `BOT.guardSprintDist` 8 m (flat, straight line, BL-94) from his guard spot or farther than the leash (3D, BL-94) from the player, and took no damage in the last `BOT.guardSprintHurt` 1 s (the pause is ignored while he is farther than the leash from the living player; owner 2026-12-06, BL-101); he sprints (6.5 m/s) until within `BOT.guardSprintStop` 3 m of the spot, and does not start a reload while he wants to sprint. No random draw. He dies in the tick the player dies (kill event weapon `link`, C6). BL-101 (proposed 2026-12-06): idle facing (no fight set, no threat, not sprinting, player alive, the player standing still, horizontal speed below 0.5 m/s, and he at his guard spot, within `BOT.holdDist`): player yaw minus 135 degrees when he stands on the player's right, plus 135 when on the left (`BOT.guardWatchDeg`), facing precedence: fight set (ENGAGE), then threat, then watch, then movement direction, otherwise he keeps his yaw; turn on a shooter: the threat comes from the player's `damageLog` only: the NEWEST entry with `tick - entry.tick < 240` (`BOT.guardThreatTime` 4 s; ties on tick: the last array entry), whoever its `from` is; it is a threat only if its shooter is an enemy alive now whose last `deathTick` is before the entry's `tick`, otherwise no threat (an older entry is never used); while it lasts he turns toward that enemy's current position (when not sprinting) and, once he sees him within his reach, picks him as ENGAGE target in place of the nearest enemy at the next target re-pick (within 0.5 s: every `retargetTicks`, 30 ticks, or when the current target is lost). No random draw. No new brain field. |
| RNG | A separate bot RNG stream, seeded from the match seed; bot decisions never consume the gun-spread stream |

## C10 Ids and unlock catalogue

Ids used in `state()`, events, saves, selectors and `data-test` names:

| Kind | Ids |
|---|---|
| Guns | `kestrel`, `hornet`, `breaker12`, `longwatch`, `p10`, and (BL-81, BL-83, proposed 2026-12-03, Building on `feature/gameplay-pass`) `harrier`, `gannet`, `wren`, `petrel`, and (BL-89, proposed 2026-12-04, Building) `hailstone` |
| Attachments | `reddot`, `extmag`, `suppressor`, `foregrip` (none = `null` in state, `none` in the loadout pick) |
| Throwable | `frag` |
| Rewards | `echo`, `barrage`, `wasp` |
| Skins | `none` (default, `loadout-skin-none`), `skin-sand` … `skin-gold` (table below) |

Reward keys are fixed (keys 4, 5, 6 since BL-90; key 3 is slot 3): `reward3` gives `echo`, `reward4` gives `barrage`, `reward5` gives `wasp` (streaks at 3, 5 and 7 kills, BL-58).

Levels 2–20, exactly one item per level. Start kit: Kestrel, P-10, Red dot, frag grenade, and the new guns Harrier, Gannet, Wren, Petrel and (BL-89) Hailstone (BL-82). A flat 1,000 XP per level (owner decision). The order and the skins are defaults (default; owner may change at PLAYTEST). The six guns and attachments sit on levels 2, 3, 4, 5, 6 and 8 and a skin on level 7, so unlocks run over levels 2–8 as the owner said. BL-90 default loadout (Kestrel, Hornet, P-10) and "every primary selectable" hold only until the progression module exists; how these levels then apply to the Hornet, Breaker-12 and Longwatch is open: owner decision when progression is built.

| Level | Item | Kind |
|---|---|---|
| 2 | Hornet SMG | gun |
| 3 | Extended mag | attachment |
| 4 | Breaker-12 | gun |
| 5 | Foregrip | attachment |
| 6 | Longwatch .338 | gun |
| 7 | `skin-sand` #C2B280 | skin |
| 8 | Suppressor | attachment |
| 9 | `skin-slate` #708090 | skin |
| 10 | `skin-olive` #6B7F3A | skin |
| 11 | `skin-crimson` #B22234 | skin |
| 12 | `skin-cobalt` #2F5DA8 | skin |
| 13 | `skin-teal` #2A9D8F | skin |
| 14 | `skin-violet` #7B4FA3 | skin |
| 15 | `skin-amber` #E0A030 | skin |
| 16 | `skin-ice` #BFE3F0 | skin |
| 17 | `skin-rose` #D87093 | skin |
| 18 | `skin-graphite` #3A3A3C | skin |
| 19 | `skin-bone` #E8E2D0 | skin |
| 20 | `skin-gold` #D4AF37 | skin |

Skins are cosmetic only (a colour tint on the first-person gun model; M4, not built in the gameplay-pass branch, where the first-person gun is three untinted meshes (BL-100)). They are equipped on the M4 loadout screen (`loadout-skin-<id>`) and saved in the save file. 13 skins; 6 guns and attachments plus 13 skins = 19 items for 19 levels.

Start-kit guns outside the level table (owner decision 2026-12-03, BL-82): Harrier (`harrier`), Gannet (`gannet`), Wren (`wren`), Petrel (`petrel`) and Hailstone (`hailstone`, BL-89) are available from the first match and need no level. They add no row to the table above, so the table stays 19 items for 19 levels.

## C11 Attachments (default; owner may change at PLAYTEST)

- One attachment per primary gun, chosen on the loadout screen; the pick includes "none". The P-10 takes none. This is the reading of DESIGN.md "one slot each".
- Extended mag: +50% mag, rounded down (Kestrel 45, Hornet 48, Breaker-12 9, Longwatch 7), +15% ADS time.
- Red dot: no numeric effect, only a cleaner sight model. It does not fit the Longwatch (nor, Proposed, the Harrier, BL-82; the Petrel takes no attachment, also Proposed). Extended mag on the new guns: Harrier 22, Gannet 90, Wren 30 (BL-81).
- Suppressor: falloff ranges ×0.85, hides the muzzle flash, shot not heard by bots, not shown on the minimap (no effect since BL-95: nothing draws the minimap; the rule stays in `visibleOnMinimap`).
- Foregrip: recoil ×0.8, ADS time ×1.1.
- No stacking question arises: one attachment per gun.

## C12 Report metrics (BL-50, BL-51, BL-75)

Status of the gameplay-pass rows marked "Proposed 2026-12-05" below (Stuck, Spawn deaths): Building, commits f1dbdc9, ec1c17d, a825704, 9b499c9.

| Metric | Definition |
|---|---|
| TTK | Ticks from the victim's first damage after they were last at full health (HP 100) to death, averaged per killing gun. Regeneration back to full resets the start |
| Stuck | A bot alive (before this task (c6ecd01) any actor, the player included, see the change below), phase `live`, that moved less than 0.5 m over 600 ticks, and is not in a SEEK hold or capturing a point. Proposed change (2026-12-05, BL-49; at c6ecd01 `stuckActors(lines)` in `ai-agent/lib/metrics.js` compared only the first and last position and counted the player; the new signature is `stuckActors(lines, map)`, the cover points are `map.coverPoints`; `map` is optional, and a call without a map treats the map as having no cover points, so the cover exclusion never applies; the 600-tick window and the rule that all samples of the window are alive and not SEEK stay as at c6ecd01; the existing tests in `ai-agent/lib/metrics.test.js` expected the player (id 1) counted and called it with no map, so they were edited in this task, see BL-49): "moved less than 0.5 m" means the largest distance between any two of the window's samples (its extent, not its endpoints), so a bot that strafes back and forth is not stuck; the human player's id (the state line's `player.id`) is not counted; a bot that is in ENGAGE or RETREAT and within 1.25 m (3D, x, y, z, from 2026-12-06, BL-94, spec review round 3; it was flat; changed 2026-12-05, proposed, owner choice "Yes, 1.25 m (Recommended)", was 1 m: two bodies cannot stand closer than about 1.0 m, so a bot beside a cover point a teammate holds was counted; this is the metric's radius only, "in cover" in C9 stays 1 m and the held-cover rule of BL-38 is unchanged) of a cover point at the window's last sample (changed 2026-12-05, proposed, owner choice "Yes, end of window (Recommended)"; was every sample; BL-49) is holding a firing position (C9) and is not counted. Proposed 2026-12-05 (review finding, BL-49): a bot in GUARD within 12 m (3D from 2026-12-06, BL-94, spec review round 3; it was flat) of the player's position at the window's last sample is held by the player and is not counted. Proposed 2026-12-06 (BL-94, owner "Keep going while fighting"): a bot whose `state` line entry has `hold` true at any sample of the window (the 20 s hold is longer than the 600-tick window; an upstairs bot in its window hold on an upper-floor cover point; `agent.js` writes `hold`, from the brain's `holdUntil` ahead of the tick) is holding a firing position and is not counted. The capture clause stays for when Control exists: Control mode is not built (`state.points` is always empty), so a Control run tests TDM behaviour |
| Out-of-map | A position outside `bounds`, or y < -1, or any NaN |
| Console errors | `console.error` calls and uncaught exceptions. Warnings are counted apart |
| Spawn deaths | Any actor that dies within 180 ticks of spawning, divided by all deaths (all actors). Must be < 2% in every run AND pooled over all runs. Proposed 2026-12-05 (BL-43, BL-44): an actor that respawns at tick R takes no bullet or blast damage from R through R + 180 inclusive (`protectedUntil = R + 181`, BL-44), the same window, so a death that the metric counts (tick difference at most 180) cannot come from a bullet or blast after a respawn, and the check also tests the shield; the match-start spawns are not protected by default. Proposed 2026-12-05 (review finding): a `link` kill (BL-91) counts as a death but never as a spawn death |
| Longshore lines | Proposed 2026-12-06 (BL-94, owner approved the draft): in a robot run on Longshore (`--map longshore`, C14) the same limits hold: at most 1 stuck bot per run (the extent in the Stuck row is 3D, so a bot that climbs a stair is not stuck; from 2026-12-06 the 1.25 m cover exclusion and the GUARD hold of 12 m in that row are 3D too, BL-94; the robot's waypoint pop uses the same-level rule |dy| < 1.0 m, BL-94), spawn deaths under 2% in every run and pooled, and a new line: the share of bot-seconds spent on an upper floor (`floorOf(y)` of BL-95 above 1, sampled from the `state` lines) is at least 5%, computed by `upperFloorShare(stateLines)` in `ai-agent/lib/metrics.js` (the share of alive-bot samples with `floorOf` of 2 or more; BL-49), so that the buildings are used. Bot-seconds count alive bots only, sampled every `STATE_EVERY` ticks. Proposed by the owner 2026-12-07 ("Across all matches"): the 5% (BL-94) and the bodyguard's 90% within 12 m (BL-91, BL-101, Bodyguard row) are measured over the runs of one map together, as pooled samples (the sum of the counted samples over the sum of the samples), like the spawn-death rule, not per run; `summarize(runs)` returns `pooledByMap` (per `mapId`: upper-floor samples and alive-bot samples, and the bodyguard's near samples and both-alive samples, with the shares) and `renderMarkdown` prints one pooled line per map for each (`ai-agent/lib/metrics.js`; the per-run values stay in the tables) These Longshore numbers are provisional: the Saltworks values until the first Longshore matrix; a change goes to the owner |
| Bodyguard | Per run (BL-101, `bodyguardMetrics(lines)` in `ai-agent/lib/metrics.js`, one report table; the bodyguard is the actor whose `state` line entry says GUARD at any sample; a run with none reports `n/a`): his ENGAGE share = samples with state ENGAGE over his alive samples; his kills = `kill` events with his `actorId`, not `link`, not a self kill; near-player share = samples in which both he and the player are alive and he is within 12 m (3D, `GUARD_LEASH`) of the player, over the samples in which both are alive; and the slowest decision, `maxDecisionMs` of the `end` line (the agent's slowest decision step in the browser, in ms; the freeze limit is 1500, BL-102). The targets are in BL-101; none of these numbers is a limit of its own |
| K/D | Per run: kills over deaths of the bots, per difficulty of that run. The report adds one summary row per difficulty (summed kills over summed deaths across the runs of that difficulty) |

## C13 Banned names (BL-13)

`content.test.ts` scans `src/`, `maps/`, `index.html` and `public/` only (not specs, DESIGN.md or tests) for these, case-insensitive, whole words:

Call of Duty, Modern Warfare, Black Ops, Warzone, Infinity Ward, Treyarch, Activision, UAV, Care Package, Chopper Gunner, Juggernaut, Nuke, Nuketown, Shipment, Shoot House, Killhouse, Rust, Gunfight, Pick 10, Ghost, Soap, Price, Gaz, Makarov.

(default; owner may change at PLAYTEST) Note: "Rust" is on the list, so the Ashfall palette is called "orange" in code, not "rust".

## C14 Agent log and screens (BL-49, BL-75)

Invocation: `node ai-agent/agent.js --mode tdm|control --difficulty recruit|regular|veteran --seed N --log ai-agent/logs/<name>.jsonl`. `--matrix` runs the six-run matrix with seeds 1 to 6. Proposed 2026-12-06 (BL-97): `--map saltworks|longshore` picks the map (default longshore) and is passed on as `?map=` (`` page.goto(`${URL}/?map=${id}`) ``); an unknown id stops the agent with an error; the agent reads the chosen map JSON, not only `maps/saltworks.json`, through `loadMap(id)` in `ai-agent/lib/maps.js`, which holds an allowlist of ids (no path is built from the input; an unknown id throws) and `mapIdOfLog(lines)` (tested in `ai-agent/lib/maps.test.js`). `report.js` reads the `mapId` of each log file's `run` line (one map per log; a log without it is read as saltworks). The report: `node ai-agent/report.js --out reports/robot-test.md ai-agent/logs/<files>`.

The agent assumes `npm run dev` is already running at `http://localhost:5180`. If the page does not answer, it exits with a clear error and a non-zero code; it does not start the server.

`ai-agent/agent.js` writes one JSON object per line (JSONL). The first line is the run header: `{"type":"run","tick":0,"seed":N,"mode":"tdm","difficulty":"regular","mapId":"longshore","commit":"<git short hash>"}` (`mapId` proposed 2026-12-06, BL-97, written by `agent.js`). Every other line has `tick` and `type`, plus fields per type:

| `type` | Fields |
|---|---|
| `state` | written every 60 ticks: the player (pos, hp, weapon, mag, score) and EVERY actor (id, pos, alive, hp, brain state), and the capture-point states (owner, progress, contested) |
| `event` | the sim event copied unchanged (`shot`, `hit`, `kill`, `spawn` …) |
| `action` | `name` of an input the agent used (for the BL-75 coverage list); one of: the gun ids (`kestrel`, `hornet`, `breaker12`, `longwatch`, `p10`, `harrier`, `gannet`, `wren`, `petrel`, `hailstone`), the attachment ids (`reddot`, `extmag`, `suppressor`, `foregrip`), `ads`, `sprint`, `slide`, `jump`, `crouch`, `reload`, `grenade`, `echo`, `barrage`, `wasp`, and the screen names |
| `screen` | `name` of a menu or settings screen opened: `screen-main`, `screen-loadout`, `screen-pause`, `screen-settings`, `screen-scoreboard`, `screen-end` |
| `console` | `level` and `text` of a browser console message |
| `end` | `result` (`win`, `loss`, `draw`), final score |

The agent may call `__game.setRealtime(false)` and `step(n)` to fast-forward, and `__game.grantReward(id)` to cover a reward it did not earn; the report says which rewards were earned and which were granted.

Selectors (all `data-test` attributes): `start-overlay` and `resume-overlay` (M0 to M4, see below), `screen-main`, `screen-loadout`, `screen-pause`, `screen-settings`, `screen-scoreboard`, `screen-end`; `menu-play`, `menu-settings`, `mode-tdm`, `mode-control`, `difficulty-recruit`, `difficulty-regular`, `difficulty-veteran`, `loadout-primary-<gunId>`, `loadout-primary2-<gunId>` (the second main gun, BL-90), `loadout-secondary-<gunId>`, `loadout-attach-<id>` (including `loadout-attach-none`), `loadout-skin-<id>`, `loadout-start`, `pause-resume`, `pause-quit`, `end-continue`; settings: `settings-fov`, `settings-sensitivity`, `settings-volume`, `settings-reduced-shake`; HUD of the gameplay pass: `health-bar` (the fill; it carries the classes `health-low`, `health-damage`, `health-regen`, BL-77), `health-value` (the number) and `scope` (the scope overlay, BL-79), `slot-1`, `slot-2`, `slot-3` (the gun name of each slot beside the ammo line; `slot-active` is the class of the one in hand, BL-90); proposed 2026-12-05 (BL-91): `loadout-guard-primary-<gunId>` and `loadout-guard-secondary-<gunId>` on the loadout screen (the bodyguard's guns; every hitscan primary and the P-10, never the Petrel); proposed 2026-12-06 (BL-95, BL-96): `mapbox` (the map box canvas, 240 x 180 px, top-left) and `radar` (the radar canvas, 170 px, right side under the kill feed), both in the HUD while the phase is `live` or `paused`. A hidden map box or radar is `display: none` with the node kept (the radar is hidden while the player is dead, BL-96).

Screens and selectors by milestone (the agent and the robot use only what exists in their milestone):

| Milestone | Screens and selectors that exist |
|---|---|
| M0–M2 | `start-overlay` (click to start TDM, Regular, random seed when there are no URL parameters) and `resume-overlay` (click to resume after pointer-lock loss); the agent starts a match with `__game.start(...)` or the URL parameters |
| M3 | the same two overlays; `screen-scoreboard` (opened by a `Tab` key event on `window`), `screen-end` with `end-continue`, which returns to the start overlay |
| M4 | the overlays stay for URL-less starts; `end-continue` returns to `screen-loadout`; a minimal `screen-loadout`: gun, attachment and skin pick, `loadout-primary-<gunId>`, `loadout-primary2-<gunId>` (BL-90), `loadout-secondary-<gunId>`, `loadout-attach-<id>`, `loadout-skin-<id>`, `mode-*`, `difficulty-*`, `loadout-start` |
| Gameplay pass (after M4, Proposed) | this branch builds a minimal `screen-loadout` (game phase `loadout`, `openLoadout` in `src/game.ts`, `src/ui/overlays.ts`: first main gun, second main gun (`loadout-primary2-<gunId>`, BL-90) and secondary pick and `loadout-start` only; attachment, skin, mode and difficulty picks are M4 and not built); no other new screen and no new overlay. New `data-test` selectors: `health-bar` (with the classes `health-low`, `health-damage`, `health-regen`), `health-value` and `scope` (BL-77, BL-79); the HUD slot labels `slot-1`, `slot-2`, `slot-3` with the class `slot-active` on the gun in hand (BL-90); `loadout-primary-harrier`, `loadout-primary-gannet`, `loadout-primary-wren`, `loadout-primary-petrel` and `loadout-primary-hailstone` (BL-89) on the M4 loadout screen, always offered (BL-82); the new gun ids as `action` names for the robot (above). One new function in `src/sim/selectors.ts`: `scopeShown(state, actorId)` (BL-79; `adsZoom` already exists, C2; `InputState.zoom` is set by `runFrame` in `src/game.ts`, BL-78). New `tuning.ts` exports: `SCOPE_GUNS` (read by `selectors.ts` for `scopeShown`, which render and the HUD call), `GUN_NAMES` (read by `src/ui/hud.ts` and `src/ui/overlays.ts`) and `HEALTH_BAR` (read by `src/ui/hud.ts`) |
| M5 | `mode-control` and the other mode and difficulty controls are disabled until M5; `screen-main` with `menu-play` and `menu-settings`, `screen-pause` with `pause-resume` and `pause-quit`, `screen-settings` with the four `settings-*` selectors |

(default; owner may change at PLAYTEST)
