# Breachline v1 requirements: Owner answers of 2026-12-02, review notes and design changes

Part of the Breachline requirements. The shared conventions (priority, status words, test names, units) and the index of every id are in [../requirements.md](../requirements.md); the interfaces and tables C1 to C14 are in [../contracts.md](../contracts.md).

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

Spec-review round 1 (2026-12-02): the interfaces and tables in [contracts.md](../contracts.md) (C1 to C14) are orchestrator defaults, not owner decisions. Requirements that were Decided but contained builder-chosen parts are now marked: BL-22, BL-23, BL-41 and BL-49 are Proposed (the owner decided only the parts named in each); BL-12, BL-27 and BL-65 stay Decided for the owner's part and mark the rest as defaults. Owner answer 11 ("all four fit every primary gun") is read as one attachment per primary gun and none on the P-10 (BL-56, BL-57); the earlier "one of each type, up to 4" default is dropped. New defaults: BL-1, BL-2 detail, BL-5, BL-6, BL-7, BL-9 to BL-13, BL-18, BL-25, BL-28, BL-31, BL-44, BL-45 (friendly fire, self-kill), BL-53 to BL-55, BL-58, BL-60 to BL-62, BL-64, BL-65, BL-69, BL-71 to BL-76, BL-R1, BL-R2, BL-R4, BL-R5. DESIGN.md §17 items 2 and 3 are struck as "kept 2026-12-02".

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
