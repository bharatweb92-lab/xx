/**
 * THE OBSERVER — the thing that only moves unwatched.
 *
 * Tactics: it does not chase. It stands where you last looked away, waits for
 * attention to break, and uses a distraction to break it. Watching it works —
 * until you have to blink, or turn a corner, or look at your teammate instead.
 *
 * The freeze is enforced in GhostBase (server-validated observation), not here;
 * this file supplies the abilities that make being watched survivable for the
 * ghost and unnerving for the player.
 */
import { GhostState } from '../../../../shared/constants.js';
import { AI_ABILITIES } from '../../../../shared/ghosts/GhostAbilities.js';
import type { GhostStrategy, GhostStrategyContext } from '../GhostEvents.js';

export function makeObserverStrategy(): GhostStrategy {
  let observedFor = 0;
  let lastDistractionAt = -Infinity;

  return {
    id: 'observer',

    /** It prefers whoever is NOT looking at it. */
    scoreTarget(player, score): number {
      let s = score;
      if (player.observing) s -= 0.5;
      if (!player.observing && player.moving) s += 0.15;
      return s;
    },

    tick(ctx: GhostStrategyContext): void {
      const { brain, view, dt, time } = ctx;
      const watchers = view.players.filter((p) => p.observing && p.connected && (p.state === 0 || p.state === 4));
      const watched = watchers.length > 0;
      observedFor = watched ? observedFor + dt : 0;

      // --- DISTRACTION ----------------------------------------------------------
      // Being watched for long is a losing position: give them a reason to look
      // somewhere else.
      if (watched && observedFor > 2.2 && brain.cooldownOf('distraction') <= 0 && time - lastDistractionAt > 8) {
        const watcher = watchers[0];
        if (brain.tryAbility('distraction')) {
          lastDistractionAt = time;
          const a = brain.random() * Math.PI * 2;
          brain.emit({
            type: 'ability',
            ability: 'distraction',
            payload: {
              targetId: watcher.id,
              x: watcher.x + Math.cos(a) * 12,
              z: watcher.z + Math.sin(a) * 12,
              y: watcher.y,
              level: watcher.level,
              duration: AI_ABILITIES.distraction.duration,
              look: 'figure',
            },
          });
          brain.setIntent('giving them something else to look at');
        }
        return;
      }

      // --- FLICKERING PRESENCE --------------------------------------------------
      // Under observation it becomes intermittently unreadable, which is the only
      // way it can make progress against a disciplined team.
      if (watched && observedFor > 5 && brain.cooldownOf('flickeringPresence') <= 0) {
        if (brain.tryAbility('flickeringPresence')) {
          brain.emit({
            type: 'ability',
            ability: 'flickeringPresence',
            payload: { duration: AI_ABILITIES.flickeringPresence.duration },
          });
          brain.setIntent('flickering out of certainty');
        }
      }

      // --- WATCHER'S PATIENCE ---------------------------------------------------
      // Observed for a genuinely long time: step a short distance out of sight so
      // the loop cannot be a stalemate forever.
      if (watched && observedFor > 9 && brain.cooldownOf('watchersPatience') <= 0) {
        const escaped = brain.tryAbility('watchersPatience');
        if (escaped) {
          const others = view.players.filter((p) => p.id !== watchers[0].id);
          const away = others.length > 0
            ? {
                x: watchers[0].x + (watchers[0].x - brain.x) * 0.2 + 9,
                z: watchers[0].z + (watchers[0].z - brain.z) * 0.2,
              }
            : { x: brain.x + 8, z: brain.z + 8 };
          brain.emit({
            type: 'ability',
            ability: 'watchersPatience',
            payload: {
              x: away.x,
              y: brain.y,
              z: away.z,
              level: brain.level,
              duration: AI_ABILITIES.watchersPatience.duration,
              targetId: watchers[0].id,
            },
          });
          observedFor = 0;
          brain.setIntent('patience spent — relocating out of sight');
        }
      }

      // Never pursue while watched: it is not that kind of ghost.
      if (watched && (brain.state === GhostState.CHASE || brain.state === GhostState.HUNT)) {
        if (brain.random() < 0.35) {
          brain.transition(GhostState.RETREAT, 'refusing to be looked at');
        }
      }
    },
  };
}
