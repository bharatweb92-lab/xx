# AOW — AVINASH'S OPEN WORLD

**YOUR WORLD. YOUR RULES. YOUR CREW.**
Created & developed by **Avinash Kumar** (AOW Studios × BharatWeb).

A complete 3D multiplayer open-world browser game. Friends open one link, tap **Play Online**, get a room code like `AOW123`, share the invite link — and they're driving together in Nova City. No downloads, no APK, no game engine install. Works in Chrome / Edge / Firefox / Safari on Android, iPhone, tablet, laptop and desktop. Landscape phones get the full touch HUD.

![AOW](client/public/icons/icon-512.png)

---

## ▶ PLAY IN 10 SECONDS (local)

```bash
npm install            # installs client + server + root tooling
npm run dev            # game server (ws://localhost:2567) + client (http://localhost:5173)
```

Open **http://localhost:5173** → **PLAY ONLINE** (creates your private crew room) or **OFFLINE FREE ROAM**.
Send friends the invite link shown after creating a room (`…/?room=AOW123`) — they tap **JOIN ROOM** and spawn beside you.

> The client talks to the game server at same-origin `/multiplayer` (Vite proxies it in dev/preview). For a public deployment set `VITE_WS_URL=wss://your-server/...` (see Deployment).

## 🎮 CONTROLS

| Desktop | Action | Mobile |
|---|---|---|
| WASD / mouse | move + camera (click scene to lock) | left joystick + swipe right side |
| Space / Shift / Ctrl | jump / sprint / crouch | JUMP / SPRINT buttons |
| F or E | enter-exit vehicle, ride as passenger | 🚗 ENTER / EXIT buttons |
| Left click / right click | punch-kick (hold to combo) / aim-block | 👊 / 🎯 |
| R / Tab / B | reload / equipment wheel / toggle blaster | equipment via wheel |
| P / M / T | NOVA phone / map / chat | 📱 button |
| H / L / V | horn / headlights / camera mode | 📯 / 💡 / HUD 🎥 |
| 1–5, Esc | emotes / pause | emotes in phone |

Driving: WASD/arrows or on-screen ◀ ▶ + GAS/BRAKE; hold Shift/Space-side DRIFT for handbrake drift. Gamepad supported. Gyroscope steering works on phones that grant it (touch driving).

## 🌆 THE WORLD — AURORA STATE

Chunk-streamed (128 m design, 96 m shipped) seeded procedural world, identical for every player:
**Nova City** (downtown towers, BharatWeb Tower, Aurora Bank, Nova Mall, police HQ, hospital, AOW Garage, fuel stations, cafés & tea stalls), **Ironport** (containers, warehouses, factories), **Greenfield** (village, farms, hay bales), **Blackridge** (mountains, pines, off-road), **Sunset Coast** (beach, pier, sea), **Redstone Desert** dunes, **Aurora Intl. Airport** (runway, terminal, aircraft), **Avinash Heights** founder mansion with pool & helipad, and **AOW Island** stunt park (mega-ramps) offshore. Distance fog + far mountain ring keep the horizon alive.

## 🚗 GAMEPLAY

- **On foot:** walk/run/sprint (stamina), jump, crouch, swim, punch/kick combos, block, non-graphic stunt-blaster with reload, emotes (👋💃👉🫡).
- **Driving:** 10 vehicle classes (hatch, sedan, SUV, auto-rickshaw, motorbike, sports, pickup, taxi, truck, hypercar) + police interceptor/bus variants — arcade physics with drift, suspension-look body roll/pitch, brake/head lights, tire dust & damage smoke, crash damage, water recovery, horn. **Up to 4 friends in one car** (driver + 3 synced passenger seats).
- **Police:** 6★ wanted system — speeding, reckless driving, hits, thefts raise heat; patrol intercepts, pursuit AI with lead-target steering, ramming, sirens + flashing lightbars, bust meter if you're cornered and slow, escape by breaking line-of-sight. Busted = bail & respawn at HQ.
- **Living city:** traffic that loops the blocks and brakes for obstacles, pedestrians who flee fast vehicles, traffic lights, streetlights, day/night cycle (48-minute days), weather (clear/cloudy/rain/storm/fog/sandstorm) with rain particles and slippery roads.
- **Missions (never-ending generator):** courier runs, street races, taxi fares, vehicle recovery, city patrol — checkpoints, timers, rewards, NOVA suggestions. Earn **AOW Cash** → buy vehicles in the Garage. No ads, no real-money purchases, no pay-to-win.
- **Character:** name, face presets, skin tones, shirts/jackets, trousers, shoes, hairstyles (crop/spiky/long/cap/bald), sunglasses, helmet. Level/XP/armor/money persist on-device.
- **NOVA OS phone:** Crew list + invite link, chat, full map, jobs board, bank, garage, weather controls, emotes — and **NOVA**, a rule-based assistant ("Police activity detected", health/vehicle warnings, job suggestions).
- **Private multiplayer:** rooms for up to 10, unique codes, optional passwords, invite links, host★ powers (weather/time/mode/chaos/kick), live chat, emotes, synced day-clock/weather, late-join snapshots, server-validated movement (anti-teleport), 20 Hz authoritative snapshots with client interpolation.
- **Chaos Mode:** rooms set to Chaos roll a new modifier every 60 s — low/moon gravity, giant jump, super speed, slippery roads, vehicle boost, super punch, invisible friends.
- **★ Founder Panel** (demo code `AVINASH`, change via `VITE_FOUNDER_CODE`; online enforcement is server-side host-only): weather/time, chaos now, heal/repair, sandbox +$50k (kept separate from real progression), wanted 0/6★, traffic bursts, super jump, invincible, crew race, teleport crew, server stats.
- **Performance:** quality presets + AUTO adaptive resolution/FPS scaling, chunk streaming with disposal, merged static geometry per chunk, shared materials/textures, configurable traffic/pedestrian density, battery-saver mode, live perf monitor (FPS, frame time, meshes, chunks, vehicles, NPCs, latency). Built for 4 GB-RAM phones; initial web bundle ≈1.4 MB gzipped.
- **PWA:** installable (manifest + icons + service worker app-shell cache) — the game also runs perfectly as a normal tab.

## 🏗 ARCHITECTURE

```
client/   Vite + TypeScript + Babylon.js (WebGL2) game client
  src/main.ts            screens, panels, phone, HUD, touch UI wiring
  src/game/Game.ts       engine loop: player, driving, police, chaos, net sync, env
  src/game/World.ts      streamed chunks, Aurora State regions, landmarks, colliders
  src/game/Vehicles.ts   vehicle meshes + arcade drift physics
  src/game/Characters.ts humanoid rig + procedural animation, pedestrians
  src/game/Missions.ts   procedural mission generator + beacons
  src/game/Net.ts        WebSocket client (rooms, snapshots, interpolation feed)
  src/game/Controls.ts   keyboard/mouse/touch/gamepad/gyro unified input
  src/game/Audio.ts      synthesized engine/siren/horn/HUD audio (zero asset downloads)
  src/game/Profile.ts    persistent profile (local-first; Firestore-ready interface)
server/   Node + TypeScript + ws — authoritative room server (20 Hz, max 10/room)
shared/   PROTOCOL.md — the implemented wire protocol
tests/    mp-smoke.mjs — two-client multiplayer integration test
```

Design notes: physics is a purpose-built lightweight arcade solver (Rapier-class features needed for this scope: character controller, vehicle dynamics, AABB collision, camera raycasts against simplified colliders) chosen to keep the mobile bundle and frame budget small; every mesh/texture/sound is procedurally generated original art, so the initial download stays tiny and chunks stream as you drive.

## 🚀 DEPLOYMENT

**Frontend (static):** `npm run build` → deploy `client/dist` to Vercel / Cloudflare Pages / Netlify.
**Multiplayer server (persistent Node):** deploy `server/` to Render, Railway, Fly.io or any VPS:
`npm install && npm run build && npm start` (listens on `PORT`, default 2567, path `/multiplayer`). Put it behind TLS for `wss://`.
Then either (a) reverse-proxy `/multiplayer` on your static domain to the server, or (b) set `VITE_WS_URL=wss://your-server/multiplayer` at client build time. Copy `.env.example` → `.env` for local overrides. Never commit secrets; Firebase (if you wire the optional persistence adapter in `Profile.ts`) uses public web config only — Admin keys stay server-side.

**Verify multiplayer:** `npm run dev:server` then `node tests/mp-smoke.mjs` (room create/join, state sync, teleport clamping, chat).

## 🗺 ROADMAP STATUS

- **v0.1 Playable city** ✓ walk/drive, mobile+desktop controls, minimap, daylight, perf monitor.
- **v0.2 Multiplayer** ✓ real private rooms, codes/links, synced players + vehicles + passengers, chat, host weather/time, crew missions/chases shared in-world.
- **v0.3 Living city** ✓ traffic/peds, weather, day-night, shops/landmarks, garage economy.
- **v0.3.1 "Crew update"** ✓ drivable **boats** at Sunset Pier/coast/AOW Island (beaching, shallow-water slowdown, synced boat drivers), **parked cars** all over Nova City to hop into, and a **synced Crew Race Night** — host launches checkpoint races for the whole room from the phone (Jobs tab), first finisher is crowned live for everyone.
- **v0.4 Action** ✓ melee + blaster, health/armor, 6★ police AI, bust/escape.
- **v0.5 Missions** ✓ generator (delivery/race/taxi/recovery/patrol), rewards, XP.
- **v0.6 World expansion** ✓ 9 regions streamed; boats/aircraft flight & full 8×8 km handcrafted detailing are post-launch expansions on the same chunk system.
- **v0.7 Lifestyle** ✓ properties landmarks, character studio, NOVA phone, jobs.
- **v0.8 Friends modes** ◐ Chaos Mode + Cops pressure & crew races live; the full 20-mode friends arcade (car football, hide & seek, battle royale…) is built on this same room/mode sync and lands as seasonal modes.
- **v0.9–1.0 Optimization/release** ◐ adaptive perf systems shipped; ongoing device tuning.

## 👑 CREDITS

Designed, developed & founded by **Avinash Kumar** — AOW Studios / BharatWeb.
All branding, vehicles, characters and places are original creations for the fictional Aurora State.
AOW — *YOUR WORLD. YOUR RULES. YOUR CREW.*
