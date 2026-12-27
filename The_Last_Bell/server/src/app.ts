import {social} from './social.js';
/**
 * THE LAST BELL — server application factory.
 * Builds the Colyseus game server + Express API without listening, so
 * both the production entry point (index.ts) and the automated
 * integration tests can start it on any port.
 */
import { Server, matchMaker } from 'colyseus';
import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TheLastBellRoom, ROOM_PRIVATE } from './rooms/TheLastBellRoom.js';
import {
  checkRateLimit,
  generateCode,
  isValidCodeFormat,
  registerCode,
  roomIdForCode,
  resetRegistryForTests,
} from './networking/RoomRegistry.js';
import { GAME_VERSION } from '../../shared/constants.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Colyseus's reconnection path compares `client.readyState !== WebSocket.OPEN`.
// Node 20 (and some LTS hosts, including Render's older runtimes) does not
// expose a global WebSocket, which would crash EVERY reconnect with
// `ReferenceError: WebSocket is not defined`. The server transport ('ws')
// carries its own implementation — only the readyState constants are needed.
if (typeof (globalThis as { WebSocket?: unknown }).WebSocket === 'undefined') {
  (globalThis as { WebSocket?: unknown }).WebSocket = {
    CONNECTING: 0,
    OPEN: 1,
    CLOSING: 2,
    CLOSED: 3,
  };
}

/** Locate the built client in dev (tsx) and production layouts. */
export function findClientDist(): { path: string; exists: boolean } {
  const candidates = [
    join(__dirname, '..', '..', '..', '..', 'dist', 'client'), // dist/server/server/src
    join(__dirname, '..', '..', 'dist', 'client'), // server/src (tsx dev)
    join(__dirname, '..', 'client'), // fallback
  ];
  for (const p of candidates) {
    if (existsSync(join(p, 'index.html'))) return { path: p, exists: true };
  }
  return { path: candidates[1], exists: false };
}

export interface BuiltServer {
  gameServer: Server;
  hasClientBuild: boolean;
}

export function buildServer(): BuiltServer {
  const client = findClientDist();
  const hasClientBuild = client.exists;

  const gameServer = new Server({
    greet: false,
    express: (app: express.Application) => {
      // Dev convenience: allow any origin to call the HTTP API and
      // Colyseus matchmaking. In production the client is same-origin.
      app.use((req, res, next) => {
        res.header('Access-Control-Allow-Origin', '*');
        res.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
        res.header('Access-Control-Allow-Headers', 'Content-Type');
        if (req.method === 'OPTIONS') {
          res.sendStatus(204);
          return;
        }
        next();
      });
      app.use(express.json({ limit: '16kb' }));
      social(app);

      app.get('/health', (_req, res) => {
        res.json({ ok: true, game: 'THE LAST BELL', version: GAME_VERSION, uptime: process.uptime() });
      });

      // Create a private room → returns its 6-digit code + roomId.
      app.post('/api/rooms', async (req, res) => {
        const ip = req.ip ?? 'unknown';
        if (!checkRateLimit(ip)) {
          res.status(429).json({ error: 'Too many requests. Try again in a minute.' });
          return;
        }
        const practice = req.body?.practice === true;
        const difficulty = typeof req.body?.difficulty === 'string' ? req.body.difficulty : 'normal';
        const maxPlayers = practice ? 1 : Math.max(2, Math.min(6, Number(req.body?.maxPlayers ?? 6)));
        const code = generateCode();
        try {
          const room = await matchMaker.createRoom(ROOM_PRIVATE, {
            code,
            practice,
            difficulty,
            maxPlayers,
          });
          registerCode(code, room.roomId);
          res.json({ code, roomId: room.roomId });
        } catch (err) {
          console.error('[api] create room failed:', err);
          res.status(500).json({ error: 'Could not create a room. Try again.' });
        }
      });

      // Resolve a 6-digit code → roomId (rate limited, validated).
      // Also pre-checks capacity/lock so players always get a CLEAR error
      // instead of the SDK's raw 'room "x" is locked'.
      app.get('/api/rooms/:code', async (req, res) => {
        const ip = req.ip ?? 'unknown';
        if (!checkRateLimit(ip)) {
          res.status(429).json({ error: 'Too many attempts. Try again in a minute.' });
          return;
        }
        const code = req.params.code;
        if (!isValidCodeFormat(code)) {
          res.status(400).json({ error: 'Room codes are 6 digits.' });
          return;
        }
        const roomId = roomIdForCode(code);
        if (!roomId) {
          res.status(404).json({ error: 'No room found with that code.' });
          return;
        }
        try {
          const rooms = await matchMaker.query({ roomId });
          const listing = rooms[0];
          if (!listing) {
            res.status(404).json({ error: 'That room has closed.' });
            return;
          }
          if (listing.clients >= listing.maxClients) {
            res.status(409).json({ error: `That room is full (${listing.clients}/${listing.maxClients} players).` });
            return;
          }
          if (listing.locked) {
            res.status(409).json({ error: 'That match has already started. Try again when it ends.' });
            return;
          }
          res.json({ code, roomId });
        } catch (err) {
          console.error('[api] room lookup failed:', err);
          res.status(500).json({ error: 'Could not look up that room. Try again.' });
        }
      });

      if (hasClientBuild) {
        app.use(express.static(client.path));
        // SPA fallback for client-side routes (never for /api or /health).
        app.get(/^(?!\/api|\/health|\/matchmake).*/, (_req, res) => {
          res.sendFile(join(client.path, 'index.html'));
        });
      } else {
        app.get('/', (_req, res) => {
          res.type('text/plain').send(
            'THE LAST BELL — server is running.\n' +
              'The client build was not found. Run `npm run build` first, or use `npm run dev` for development.\n',
          );
        });
      }
    },
  });

  gameServer.define(ROOM_PRIVATE, TheLastBellRoom);

  return { gameServer, hasClientBuild };
}

export { resetRegistryForTests };
