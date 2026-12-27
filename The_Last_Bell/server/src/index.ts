/**
 * THE LAST BELL — server entry point.
 *
 * One Node.js process serves the compiled client, the HTTP API and the
 * Colyseus WebSocket transport on a single port (Render free tier friendly).
 * Binds to 0.0.0.0 and uses process.env.PORT in production.
 */
import { buildServer } from './app.js';
import { GAME_VERSION } from '../../shared/constants.js';
import { NAV_STATS } from '../../shared/navigation.js';

const PORT = Number(process.env.PORT ?? 2567);
const HOST = '0.0.0.0';

const { gameServer, hasClientBuild } = buildServer();

// V0.3 — build the multi-floor navigation graph once at boot so the first
// match of a fresh deploy never pays the construction cost mid-game.
const navWarm = Date.now();
const stats = NAV_STATS();
console.log(
  `  nav graph: ${stats.nodes} nodes / ${stats.edges} edges / ${stats.stairLinks} stair links ` +
    `(${Date.now() - navWarm} ms, levels: ${Object.entries(stats.perLevel).map(([k, v]) => `${k} ${v}`).join(', ')})`,
);

gameServer.listen(PORT, HOST).then(() => {
  console.log(`THE LAST BELL v${GAME_VERSION} — server listening on http://${HOST}:${PORT}`);
  if (!hasClientBuild) {
    console.log('  (client build not found — API + WebSocket only. Run `npm run build` for the full game.)');
  }
});
