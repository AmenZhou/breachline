# Breachline — Multiplayer Design (v0.1, draft)

> Companion to [DESIGN.md](./DESIGN.md). **Planned now, built after v1 (bots) ships.**
> Owner decision 2026-12-02: "Both, bots ship first."
> Status: design only. Nothing here is built. §2 lists what v1 must do **now** so this can be added later.

---

## 1. Goal

- Up to 12 people (6v6) in one match. **Bots fill any empty slots**, so a match works with 2 people.
- **Private matches only:** one player creates a room and the others join with a 6-letter room code. No matchmaking.
- The same modes, maps and guns as v1. Nothing is made only for multiplayer.
- It should feel good up to about 100 ms ping and still be playable at 150 ms.

## 2. Rules v1 must follow now (cheap now, expensive to add later)

| # | Rule | Why multiplayer needs it |
|---|---|---|
| R1 | Each `sim/` tick takes an `InputFrame` per player (`{id, seq, buttons, moveX, moveZ, yaw, pitch}`, see [specs/contracts.md C5](./specs/contracts.md)) and **never reads the keyboard or mouse itself** | The server receives inputs over the network, not from a keyboard |
| R2 | `sim/` uses a **seeded RNG passed in by the caller**, never `Math.random()` | The server and the client must produce the same recoil wobble and spread |
| R3 | `sim/` never reads the clock (no `Date.now()` or `performance.now()`). Time is `tick × 1/60 s` | Every machine counts time the same way |
| R4 | The sim **emits events** (`shot`, `hit`, `kill`, `spawn`, `streak`), and render, sound and HUD only react to them | The server sends events to clients, and clients draw them |
| R5 | Every player, bot and projectile has a numeric `id`. Look things up by id, not by object reference | Snapshots refer to entities by id |
| R6 | The world state is plain data (no class instances or Three.js objects) and can be turned into JSON | It has to be sent in snapshots |
| R7 | A bot uses the same `InputFrame` as a human | The server runs bots the same way it runs players |

A Vitest check covers R2 and R3: run the same inputs and seed twice and the resulting states must be equal.

## 3. Architecture

```
 Browser (client)                                   Node server
 ┌───────────────────────────┐   inputs 60 Hz      ┌────────────────────────────┐
 │ input → InputFrame ───────┼───(batched, 30/s)──▶│ room: same sim/ at 60 Hz   │
 │ sim/ (predicts own player)│                     │  - decides all game state  │
 │ render / HUD / audio      │◀──snapshot 20 Hz────┤  - runs bots (R7)          │
 │ others: interpolate 100ms │     + events        │  - rewinds time for hits   │
 └───────────────────────────┘                     └────────────────────────────┘
```

- **Server:** Node + one dependency, [`ws`](https://github.com/websockets/ws). It uses the same `sim/` folder as the client.
- **The server decides everything.** A client sends only what was pressed and where the player looked. It never says "I hit X".
- **Transport:** WebSocket with JSON messages.
  `// ponytail: JSON snapshots ≈ 2–3 KB × 20/s ≈ 60 KB/s per client; switch to binary + delta snapshots if bandwidth hurts`

## 4. Netcode

| Problem | Fix | Numbers |
|---|---|---|
| Your own movement feels slow because it waits for the server | **Client prediction:** your sim runs your inputs right away. When a snapshot arrives with `lastAckSeq`, reset to the server's state and replay the inputs it has not seen yet | Keep the last 2 s of inputs |
| Other players jump around | **Interpolation:** draw other players 100 ms in the past, blending between the two snapshots around that time | Buffer of 100 ms (2 snapshots) |
| You hit someone on your screen but the server says miss | **Lag compensation:** the server keeps 1 s of hitbox history and checks each shot against where targets were when the shooter saw them | Rewind at most 200 ms |
| "Shot around a corner" complaints | Accepted cost of lag compensation, capped by the 200 ms limit | |

## 5. Messages

**Client → server**
| Type | Fields |
|---|---|
| `join` | `roomCode`, `name` (1–16 chars), `loadout` |
| `inputs` | `frames: InputFrame[]` (batch of 2) |
| `ping` | `t` |

**Server → client**
| Type | Fields |
|---|---|
| `welcome` | `playerId`, `tick`, `seed`, `mapId`, `mode`, full state |
| `snapshot` | `tick`, `lastAckSeq`, `entities[]` (id, pos, yaw, pitch, hp, state), `events[]` |
| `match` | score, timer, phase (warmup, live, ended), XP earned |
| `pong` | `t` |

## 6. Security and abuse (trust boundary = the socket)

- Validate every message: known type, size under 4 KB, fields in range (yaw and pitch clamped, `seq` only goes up, ≤ 70 input frames/s per player). If a client breaks the rules, drop the message. If it keeps doing it, kick the client.
- Names: trim to 1–16 characters and strip control characters. Render with `textContent`, never `innerHTML`.
- Room codes: 6 random letters from `crypto.randomInt`. Rooms close 60 s after they are empty. At most 50 rooms per server.
- Cheating: holding all game state on the server stops speed and damage hacks. Aimbots and wallhacks are **not** handled in this version (out of scope, §9).

## 7. Hosting

1. **Local first:** `npm run server` serves the game and the WebSocket on one port, so people on the same Wi-Fi can play.
2. **Then one small cloud VM** (for example Fly.io or a $5 VPS) in one region. One Node process handles about 10 rooms. Measure before planning more.

## 8. Milestones (after v1 M5)

| # | Milestone | Done when |
|---|---|---|
| MP0 | Rules R1–R7 in v1 | Already done during v1. The determinism test passes |
| MP1 | See each other | Two browser tabs on localhost see each other move (no prediction yet) |
| MP2 | Smooth movement | Prediction and interpolation work. With a simulated 100 ms lag, your own movement has no visible delay and other players do not jump |
| MP3 | Shooting | Hits use lag compensation and the 200 ms cap is enforced. Sim tests cover the rewind |
| MP4 | Full match | Room codes, bots fill slots, TDM and Control, scoreboard, XP |
| MP5 | Hosted | Runs on one cloud VM; a 4-player test match finishes |

## 9. Out of scope

Matchmaking, accounts and friend lists, anti-cheat beyond the server deciding game state, voice or text chat, more than one server region, spectator mode, replays.

## 10. Testing

- **Vitest:** determinism (R2/R3), input replay and reconciliation, rewind hit checks, message validation (bad and oversized messages are rejected).
- **Headless network test:** start the server, connect 2 to 4 scripted clients with 0, 100 and 150 ms of added lag, play 2 minutes, and check that the clients agree with the server and that corrections stay under 1 per second.
- **AI agent:** the v1 `ai-agent` can join as a network client, so several agents can fill a room for playtests.

## 11. Open questions for the owner (needed before MP5, not before v1)

1. Where should it be hosted, and is a small monthly cost OK?
2. Friends only, or public room codes that anyone can join?
