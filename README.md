# FLAGFALL

Real-time, team-based capture-the-flag for 2–16 players (up to 8v8), built mobile-first with **Next.js + React + three.js** and **Supabase** (auth, database, realtime), with a small **authoritative game server**.

Steal the enemy flag, run it back to your base, don't get tagged. First team to 3 captures wins.

```
 phone A ─┐  joystick input (private channel ffin:<CODE>:<uid>, only that user can publish)
 phone B ─┼──────────────► Supabase Realtime ─────────► Game server (Node, 30 Hz sim)
 phone C ─┘                                               │  validates every input, runs tagging,
     ▲                                                    │  core stealing, captures, scoring
     │  per-team snapshots 10 Hz (ff:<CODE>:red / :blue,  │
     └─ readable only by that team, writable only by ◄────┘
        the server; cloaked enemies & enemy traps stripped)

 Lobby / rooms / results: Postgres tables + RLS + security-definer RPCs (no client writes)
```

---

## 1. Quick start (solo practice, no setup)

```bash
npm install
npm run dev
# open http://localhost:3000 → "Practice vs Bots"
```

Solo mode runs the exact same simulation as the server, in your browser, against bots (1v1 to 4v4, three skill levels).

## 2. Configure Supabase (for online rooms)

1. **Create a project** at [supabase.com](https://supabase.com).
2. **Enable anonymous sign-ins** — *Authentication → Sign In / Providers → Allow anonymous sign-ins*. Every player gets a real (anonymous) user so RLS can identify them; nobody needs an account.
   - Recommended: turn on CAPTCHA for anonymous sign-ins in production (*Authentication → Attack Protection*).
3. **Run the schema** — open *SQL Editor*, paste `supabase/migrations/0001_flagfall.sql`, run it, then do the same with `0002_cosmetics.sql` (adds skins/trails to online rooms), `0003_sixteen_players.sql` (raises the room cap to 16), `0004_maps.sql` (map choice for online rooms), `0005_sky_islands.sql` (adds Sky Islands to online rooms), `0006_hardening.sql` (security advisor fixes) and `0007_bots_online.sql` (match size + bot skill; bots fill empty slots). (Or with the CLI: `supabase link` then `supabase db push`.) This creates:
   - `rooms`, `room_players`, `match_results` with RLS (members can read; **nobody can write directly**).
   - RPCs: `ff_create_room`, `ff_join_room` (auto team balancing, 16-player cap, rejoin-on-reload), `ff_set_loadout` (balance-checked team switch + class), `ff_set_ready`, `ff_start_match` (host only, final auto-balance), `ff_cancel_start`, `ff_return_to_lobby`, `ff_leave_room` (host migration), `ff_kick_player`, `ff_set_map` (host only, lobby only), `ff_set_room_options` (host only: match size 1–8 per team and bot skill; the game server fills empty slots with bots), `ff_cleanup`. A trigger resolves a *Random* map pick into `rooms.match_map` the moment a match starts, so every phone and the game server load the same arena.
   - Realtime authorization policies on `realtime.messages` for the private channels.
   - Adds `rooms` and `room_players` to the `supabase_realtime` publication for live lobby updates.
4. **Enforce private channels** — *Realtime → Settings*, turn **off** "Allow public access". (Otherwise a non-private channel with the same name could be joined without RLS.)
5. **Copy keys** — *Project Settings → API Keys*:
   - Project URL
   - `anon` / publishable key → browser
   - `service_role` / secret key → **game server only, never in the browser**
6. Create `.env.local` from the template:

```bash
cp .env.example .env.local
# fill in NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
#         SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
```

7. Optional housekeeping: enable the `pg_cron` extension and schedule
   `select cron.schedule('ff-cleanup', '*/30 * * * *', 'select public.ff_cleanup()');`

## 3. Run multiplayer locally

Two terminals:

```bash
npm run dev       # web app on :3000
npm run server    # authoritative game server (reads .env.local)
```

Open `http://localhost:3000` in two browsers (or a normal + private window), create a room in one, join with the code in the other, ready up, start.

To test with phones on the same Wi-Fi: `npx next dev -H 0.0.0.0` and browse to `http://<your-computer-ip>:3000`. Because all traffic goes through Supabase, phones on **different networks** work as soon as the web app is deployed (below).

## 4. Deploy (phones over the internet)

The game has two deployable parts.

### Web app → Vercel (or any Next.js host)
1. Push the repo to GitHub and import it in Vercel.
2. Environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, optionally `NEXT_PUBLIC_INPUT_HZ`.
3. Deploy. Share `https://your-app.vercel.app/room/ABCDE` links — the lobby has a share button.

### Game server → Railway / Render / Fly.io / any VM
It's a long-running process (a 30 Hz loop), so it **cannot** run on serverless functions or Supabase Edge Functions.
- **Railway / Render**: new service from the same repo, start command `npm run server`, env vars `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SNAPSHOT_HZ` (optional), `SERVER_ID` (optional).
- **Docker / Fly.io**: `docker build -f Dockerfile.server -t flagfall-server .` then run with the env vars above.
- One small instance handles many rooms (a tick for 16 players costs about 1 ms). You can run several instances: rooms are claimed atomically, and if a server dies its rooms are reset to the lobby after ~20 s by any other instance.

If no server is running, the lobby still works; after pressing Start, players see "No game server responded" with a button to cancel back to the lobby.

## 5. Tests (Stage 5)

```bash
npm test          # = test:sim + test:net + test:camera + test:progression + test:ramps + test:maps, headless, under a minute
```

- `tests/sim.test.ts` — 52 rule tests (incl. new abilities, holograms, custom rules, bot personalities, jump pads, laser gates, warps, towers, map validation): countdown freeze, input clamping, server-side speed cap, wall collision, steal/capture, tag-drops-flag, half-of-map tag rule, whiff cooldown, respawn + invulnerability, Guardian shield, Shadow cloak visibility, Engineer trap & barrier, disconnect drop, win/overtime/draw, power-ups, the two-story map (ramps up and down, railings, walking under bridges, no tagging or pickups between floors, upstairs power-ups), pulse turrets (steering speed and fine aim, nook placement, seating and stepping back onto the bridge, mounting rules, aiming, hits on both floors, walls blocking low shots, overheating, shields, operators being taggable), the third story (every ramp walked up and down, columns never poking through walkways, terrace → ramp → sky spine and back, railings, no tags between floors 1 and 2, sky launchers), roaming flag spawns (valid, mirrored spots; random start; relocation after capture; dropped flags returning to their spot), determinism, and full 4v4 bot matches that use the bridges.
- `tests/progression.test.ts` — XP, levels, badges, unlocks, cosmetic-only rewards.
- `tests/ramps.test.ts` — on every map, each ramp's 3D glass and solid wedge line up with the walkable slope (the open low end is where you walk in).
- `tests/maps.test.ts` — for each of the six maps: point-symmetric fairness, arena bounds, clear spawns, ramps that start and end on real decks, columns that stop under their decks, features placed on open ground, bots able to reach every deck, power-up, flag spot, pad landing and turret from both bases, every ramp walkable, and a 3v3 bot match that plays out with captures (and, on Sky Islands, without a single bot falling). For island maps it also checks that the islands are fair and everything stands on solid ground, and covers falling: walking off an edge, the tumble and respawn, a carried flag flying home, railings holding on sky bridges, and pad flights crossing the void safely. Also checks that two server matches on different maps can tick side by side in one process, and that phones switch to the map named in the snapshots.
- `tests/camera.test.ts` — camera-relative controls: starting direction for each team, strafing, overhead mapping, turning, auto-follow.
- `tests/net.test.ts` — the real server `MatchRunner` and real phone `NetClientCore` over a simulated network (60–80 ms latency, jitter): snapshot delivery, **prediction error** (≈0.9 m while sprinting, <0.01 m settled), **prediction across ramps/floors**, **turrets over the network**, **interpolation smoothness**, **brief disconnect → reconnect**, **page reload mid-match**, **forged/NaN/flooded/impersonated input**, **no hidden enemy data on the wire**, a full networked 4v4 match where every phone ends on the authoritative score, and abandoned-match cleanup.

Manual checklist for real devices: two phones on mobile data in one room; lock one phone for 5 s mid-match (it should show "reconnecting", be shown as ⚡ offline to others, drop any flag, then resume); reload the page mid-match (it rejoins the same slot); rotate between portrait and landscape.

## 6. Security model

| Threat | Mitigation |
|---|---|
| Fake scores / positions | Clients send only `{mx, mz, press counters, seq}`. The server simulates movement (speed-capped), tags, pickups, captures and scores. Extra fields are ignored. |
| Impersonating another player | Each player's input channel `ffin:<CODE>:<uid>` has an RLS insert policy requiring `auth.uid() = uid`; the server attributes input by channel, not by payload. |
| Forging server snapshots | No insert policy exists on `ff:*` topics, so only the service-role server can publish them. |
| Wallhacks / seeing cloaked Shadows | Snapshots are built per team; hidden enemies have no coordinates, enemy traps and cooldowns are omitted, and each team's channel is readable only by that team (RLS). |
| Spamming inputs | 40 msgs/s per player limit, malformed and out-of-order packets dropped, cooldowns enforced server-side. |
| Tampering with rooms | Tables are read-only for clients; all changes go through validated RPCs (host checks, balance checks, 16-player cap, rate-limited room creation). |
| Secret leakage | The service-role key is only read by `server/` and never prefixed `NEXT_PUBLIC_`. |

## 7. Tuning & Supabase quotas

Defaults: 30 Hz simulation, 10 Hz snapshots (~4 KB per team), inputs ≤10 Hz while moving (2.5 Hz idle heartbeat).

A full 16-player room produces roughly 160 snapshot deliveries + up to 160 input messages per second. That needs the Pro plan (or lower rates). On the **Free plan** (100 messages/s, 2 M messages/month) set `SNAPSHOT_HZ=3` and `NEXT_PUBLIC_INPUT_HZ=3` for 16-player rooms (choppier, so Pro is recommended for 8v8), or `6`/`6` for 8-player rooms; smaller rooms are fine at the defaults. Client interpolation adapts to the snapshot rate automatically. Monthly volume is the main free-tier limit: estimate ~30–50k messages per 5-minute 8-player match, roughly double for 16.

Gameplay constants (speeds, cooldowns, win score, match length) live in `src/game/constants.ts`; multi-story movement is in `src/game/levels.ts`.

**Maps.** Each map is a `MapDef` in `src/game/maps/` (walls, lava, decks, ramps, columns, towers, pads, gates, warps, power-ups, flag spots, turrets, lanes) and is listed in `src/game/maps/index.ts`. `useMap(id)` swaps the live map bindings in `constants.ts` (`WALLS`, `PLATFORMS`, `RAMPS`, …); the simulation calls `ensureMap(state)` at the top of every step/view/bot think, so one server process can run matches on different maps at once. The look of each map (sky, horizon, fog, light, floor painting, wall/deck/ramp materials, tower style, scenery, weather, lava) is a `Theme` in `src/client/themes.ts`. Maps can float: give a `MapDef` an `islands` list (circles and rects) and the ground floor exists only there. `onGround()` in `levels.ts` is the test; the sim drops anyone at ground level outside every island, bots treat the void as walls, and on island maps the bots also get a landmark-based route estimate so long cross-map searches stay cheap. Jump pads can set `apex` for a higher arc. To add a map: write its `MapDef`, add a theme, add the id to the check constraint in a new migration, and run `npx tsx tests/maps.test.ts` — it validates fairness, reachability and a full bot match.

## 8. How to play

- **Maps.** Pick one on *Play vs Bots* or *Custom Match* (Quick Play uses your last pick), or the host picks in an online lobby; *Random* rolls a new one each match.
  - **Neon Skyline** (Large, 144 × 88 m): the original three-story city with skybridges, the sky deck, turrets and warps. The details below describe this map.
  - **Frozen Glacier** (Medium, 112 × 72 m): an open frozen lake under a long ice arch, ice-boulder cover, two watchtowers with turrets, snowfall and aurora.
  - **Desert Ruins** (Large, 128 × 80 m): a sandstone maze around a raised colonnade ring with an obelisk at its heart, minaret turrets, sand-vent gates and blowing dust.
  - **Lava Volcano** (Medium, 104 × 72 m): a lava river splits the field. Cross on the stone bridges or the raised basalt bridge, or jump it with the pads. Lava can't be walked on, but you can see and shoot across it.
  - **Sky Islands** (Huge, 288 × 176 m, four times the area of Neon): floating islands above a sea of clouds. **Drop zones:** the ground only exists on the islands, so walk off an edge (glowing amber) and you fall; you respawn at base after 3 s, and a flag you were carrying flies straight back to its spot. **Sky bridges** (railed, floor 2) arc over the void: two long ones from each base onto the fortress ramparts, and loops out to the outer islands. The narrow stone **causeways** on the ground have no railings. **Flight routes:** jump pads launch you across the big gaps: to rock islets with power-ups, from the outer islands over to the neutral north/south islands, from the islets onto the ramparts, and **sky launchers** from each midway island straight onto the keep. The **central fortress** is a walled courtyard with a ring of ramparts and a tall keep in the middle.
  - **Jungle Temple** (Small, 96 × 64 m): tight and dense. Storm a stepped temple with a summit on the third floor; trees and vine gates, no turrets, fireflies.
- Steal the enemy flag, carry it to **your** base to score. Flags **roam**: each starts at a random one of seven spots on its own half (the base pad, the rear bridge above the base, a skybridge, a perch, the yard, the flank, the outer lane; blue's spots are red's rotated 180°) and moves to a new spot every time it's captured. A dropped flag returns to its current spot. A light beam marks a flag parked away from its base, and a toast says where a captured flag went. Custom matches can switch *Flag spawns* to *At base* for the classic layout. First to **3** wins; after 6 minutes the leader wins, ties go to a 60 s sudden-death overtime.
- **Tag** enemies on your half of the map, or a flag carrier anywhere. Tagged players drop the flag and respawn after 3 s (with 1.5 s of spawn protection).
- Carriers can't tag and move 10% slower. Touch your own dropped flag to return it; it auto-returns after 10 s.
- Power-ups: speed (double speed for 6 s; doesn't stack with Speed Burst), shield (blocks one tag), recharge (resets cooldowns). Several sit on the upper floors.
- Run speeds: Scout 10.2 m/s, Shadow 9.2, Engineer 8.8, Guardian 8.1 (carrying a flag: 90%; decks: +15%).
- **Three stories.** **Second story** (6 m up): two 128 m glass skybridges run along the north and south lanes and join a **rear bridge** behind and above each base, so the upper deck is a full loop. Ramps (11 m runs) lead up from each base side toward mid-field, either side of the centre overlook and under four perches; connectors join the overlook to both bridges. **Third story** (12 m up): a gold-edged, ladder-shaped sky deck. The **sky spine** runs high over mid-field with a wider **crown** above the overlook; on each half a **wing** crosses the spine north–south, with a **sky deck** at each end above the perches. Eight ramps lead up from the second story: from the **terraces** in front of each base to the spine ends, from **balconies** on the inside of each skybridge to the sky decks, and from the widened **connectors** to the crown. The two **sky launcher** jump pads go straight up from the ground. Support columns always stop under the deck or ramp they hold up. It has power-ups and its own flag spot, and from up there you can see the whole field. Every deck is a boost lane (+15% speed). Railings stop you falling off; walk down a ramp to return to the ground. Tags, flag pickups, traps and power-ups only work on the floor you're on, so a carrier upstairs can only be caught by someone who follows them up. The minimap draws the second story in cyan and the third in gold.
- **Map features**: six **jump pads** (two near the bases launch you onto a skybridge, two in mid-field onto the centre overlook, two long-range launchers fling you up-field; you fly in an arc and can't be tagged mid-air), four **laser gates** that seal lanes on a timer (with a flicker warning), two pairs of hidden **warp portals** linking each back corner to the far flank (not while carrying a flag), and six round **coolant towers**. All of it is deterministic and part of the shared simulation, so clients predict it exactly and the server stays authoritative.
- **Pulse turrets**: one gunner's chair on each skybridge, set in its own nook off the outer edge so it never blocks the walkway (point-symmetric, usable by either team). Step into the nook (or stand at the bridge edge beside it) and press MOUNT (F): you sit in the swivel seat, pushing the stick left/right swings the twin cannons (turn speed follows how far you push, up to ~100°/s, with a dead zone and a curve for fine aim; pulling back swings round fast; the camera follows the barrel), FIRE shoots a bolt that auto-aims at an enemy on either floor within a 14° cone and 27 m. A hit counts as a tag (drops the flag, shields block it). 0.55 s between shots, overheats after 4 quick shots (5 s lockout). EXIT puts you back on the bridge. You can't mount while carrying a flag, and anyone on a turret can be tagged anywhere on the map.

| Class | Ability |
|---|---|
| ⚡ Scout — fastest | **Radar Pulse** (12 s): reveals all enemies (even cloaked) and enemy traps to your team for 5 s, plus a 1.5 s sprint at double speed. **Speed Burst** (10 s): double speed for 3 s. |
| 🔧 Engineer | **Barrier** (9 s): wall in front of you for 8 s. **Trap** (5 s): hidden mine (max 2) that stuns and knocks the flag loose. |
| 🛡️ Guardian — sturdy | **Aegis** (15 s): shields you and teammates within 6 m for 5 s. **Force Field** (18 s): immune to tags and turret shots for 2.5 s. |
| 👁️ Shadow | **Cloak** (14 s): invisible to enemies for 5 s. **Phantom Step** (12 s): teleport 7 m ahead and leave a running hologram of yourself; enemies (and bots) can't tell it apart, and tagging it just pops it. |

Camera — a third-person chase camera sits behind your runner; movement is relative to where the camera looks. Tap 🛰️/🎥 to switch to the classic overhead view and back. The camera follows the barrel while you're on a turret.

Controls — phone: drag on the left half to move (floating joystick), drag on the right side to look around, buttons on the right; the camera also eases in behind you as you run. Desktop: click the game to look with the mouse (Esc releases; drag works too), ←/→ turn, WASD or ↑/↓ move, Space tag/fire, E ability, Q trap, F mount/leave turret, Tab scoreboard, M mute.

## 9. Menu, progression and bots

- **Main menu**: Quick Play (instant 2v2 vs bots with your main class), Play With Friends (private rooms), Play vs Bots, Custom Match (captures to win, match length, bot style), Character Garage (3D preview, skins, trails), Player Profile (record and lifetime stats), Achievements (12 badges).
- **Progression** (`src/game/progression.ts`): XP per match (participation, win, captures, steals, tags, returns; online ×1.25), levels, lifetime stats, badges, and unlocks. Rewards are **cosmetic only**: 7 skins and 6 trail effects, unlocked by level or badge. The team colour always stays the dominant armour colour so friend/foe stays readable. Progress is stored on the device.
- **Bots** have four personalities (Striker, Guardian, Support, Trickster), keep at least one defender, cap chasers at two per target, escort teammate carriers, detour for useful power-ups, use each ability in the situation it's designed for, are fooled by holograms, and shift their patrol toward wherever attacks have been coming from. Difficulty (Easy/Normal/Hard) sets reaction speed; bot style (Balanced/Aggressive/Defensive) sets the personality mix.

## 10. Where each stage lives

| Stage | Files |
|---|---|
| 1. Interface + single-player prototype | `src/game/*` (simulation, map, bots), `src/client/renderer.ts` (3D), `src/client/localDriver.ts`, `src/components/GameScreen.tsx`, `TouchControls.tsx`, `src/app/solo` |
| 2. Private rooms + real-time movement | `supabase/migrations/0001_flagfall.sql`, `src/lib/*`, `src/app/room/[code]`, `src/components/Lobby.tsx`, `src/client/netCore.ts` + `netDriver.ts`, `server/` |
| 3. Teams, tagging, flags, scoring | `src/game/sim.ts` (authoritative rules), SQL balancing RPCs, HUD/scoreboard |
| 4. Abilities, power-ups, animations | `src/game/sim.ts` (`useAbility`, power-ups), renderer (walk cycles, death/respawn, particles, shields, victory confetti and camera orbit), `src/client/audio.ts` (synthesized SFX) |
| 5. Sync, controls, reconnection, security tests | `tests/`, `server/match.ts` (flood limits, abandonment), reconnection logic in `netDriver.ts`/`netCore.ts` and `ff_join_room` |

## 10b. Character models (Meshy)

All four classes and the Zombie Survival zombie load realistic models from `public/models/*.glb`; the built-in block
characters are the fallback if a model fails to load. The zombie is one body for all three kinds (brutes scaled up,
runners slimmer) with its own clips: idle (Mummy Stagger), shamble (Frankenstein Walk, walkers), lumber (Slow Orc Walk,
brutes) and run (runners).
A model file is a ~10k-triangle textured, rigged body plus `idle`, `walk` and `run` clips, made with
Meshy (image → A-pose reference → image-to-3D → remesh → rigging + idle animation), then packed with
`tools/meshy-character.py` (the Meshy steps) and `tools/pack.sh` (resize/webp + `tools/pack-character.mjs`). Players get a team-colour rim glow on it. Class models also carry gun clips from Meshy's catalog: a ready stance
(Alert), standing fidgets (Standing Reload, Lower Weapon/Look/Raise), a gun run (Rifle Charge), Run and Shoot, and
Walk Forward While Shooting, whose upper body is layered over the stance's legs to aim while standing still
(`tools/meshy-animate.py` adds clips to an existing rig).
Laser guns are Meshy models too (`public/models/guns/<id>.glb`, ~3k triangles, made with `tools/meshy-prop.py`,
normalised by `tools/pack-gun.mjs` to barrel +Z / grip at origin / 1 unit long with the muzzle point in extras); the block
guns are the fallback, and the gun picker's cards are rendered from the models.
Every map uses photo textures and 3D props (theme `photo` / `props`): seamless Meshy textures for the floor and
stonework in `public/textures/` (`tools/meshy-texture.sh` + `tools/tileable.py`; Volcano and Neon light up from their
own lava / light strips via `glow`), and Meshy scenery in `public/models/props/<map>-<thing>.glb` drawn as instanced
meshes, plus a realistic model for each map's arena obstacles (trees, boulders, columns, spires, pines, coolant tanks).
The simple shapes are stand-ins until the models load.
The solo page loads them from `models/` next to the HTML, so publish `public/models/*.glb` as `models/*.glb` (or upload them as assets and list them in
`playground/model-assets.json`), and `public/textures/*.webp` as `textures/*.webp`.

## 11. Known limitations / next steps

- The 3D renderer and Supabase wiring were written against the three.js r176 and supabase-js 2.x APIs; run `npm install && npm run build` once to confirm against the exact versions you install.
- No spectators or mid-match joining (new players wait for the next match; existing players can always rejoin).
- Six maps. Next planned pass: moving platforms, interactive doors, supply drops and random match events.
- Progression lives on each device (no cloud save yet); since rewards are cosmetic, client-side storage is acceptable.
- `playground/` builds a single-file solo version (`node playground/build.mjs`) for quick testing anywhere.
