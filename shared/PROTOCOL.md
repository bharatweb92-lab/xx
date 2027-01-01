# AOW Multiplayer Protocol (implemented)

Transport: WebSocket (ws:// in dev, wss:// in production). JSON messages.
Server: authoritative room host (Node `server/`), 20 Hz snapshots, max 10 players/room.
Movement is validated server-side (max-speed clamp vs last accepted position);
clients interpolate remote players/vehicles. Firestore/DB is never in the realtime path.

## Client → Server
| type | fields | notes |
|---|---|---|
| `hello` | `name` | first message on connect |
| `create` | `name, roomName, pass, mode, reuse?` | creates private room, returns code `AOWxxx`; `reuse` keeps the same code after a host reconnect |
| `join` | `name, code, pass` | joins by code (password checked) |
| `state` | `px,py,pz,heading,state,vehicle,vehId,seat,health,anim,emote,action,speedKmh, vehPx,vehPy,vehPz,vehHeading,vehSpeed, skin,shirt,pants,hair,hairStyle,glasses,jacket,helmet,color` | ~15 Hz; `vehId` = driver player id, `seat` 0=driver, 1..3=passengers |
| `chat` | `text` | room chat (max 160 chars) |
| `event` | `kind, payload` | e.g. `teleport-to-host` |
| `admin` | `cmd, arg` | host only: `weather`, `time`, `mode`, `chaos`, `chaosset`, `kick` |
| `ping` | `at` | latency probe |

## Server → Client
| type | fields |
|---|---|
| `welcome` | `id` |
| `room` | `room {code,name,hostId,mode,count,max,players[]}` |
| `snap` | `players[]` (all room members' validated states), `server {timeOfDay, weather, chaos, mode}` @20Hz |
| `chat` | `from, text, id` |
| `admin` | `cmd, arg` (host commands echoed to the whole room) |
| `event` | `kind, payload, from` |
| `error` | `message` |
| `pong` | `at` |

## Modes
`freeroam` · `cops` (Cops & Runners — host/founder controls drive the scenario) ·
`chaos` (host server rolls a new modifier every 60s) · `race` (crew race night via founder panel/missions)
