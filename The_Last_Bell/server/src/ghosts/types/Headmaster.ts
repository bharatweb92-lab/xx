/**
 * THE HEADMASTER — strict supernatural authority.
 *
 * Tactics: works the corridors and classrooms it remembers, treats loud noise as
 * a discipline problem, and answers it with bureaucracy: doors that will not
 * open, your own name over the tannoy, and a demand for silence that makes every
 * footstep carry further.
 */
import { GhostState } from '../../../../shared/constants.js';
import { AI_ABILITIES } from '../../../../shared/ghosts/GhostAbilities.js';
import type { GhostStrategy, GhostStrategyContext } from '../GhostEvents.js';

/** Fresh instance per ghost: the closure holds this ghost's own memory of uses. */
export function makeHeadmasterStrategy(): GhostStrategy {
  let lastAttendanceAt = -Infinity;

  return {
    id: 'headmaster',

    /** Classrooms and corridors matter more to him than anywhere else. */
    scoreTarget(player, score): number {
      const room = player.room;
      let s = score;
      if (room.includes('classroom') || room.includes('corridor') || room.includes('hall')) s += 0.12;
      // A survivor outside the building offends him less.
      if (player.level === 'outdoor') s -= 0.15;
      return s;
    },

    hidingBias(spotId: string): number {
      // He knows where the cupboards are; desks and cubicles less so.
      if (spotId.startsWith('cupboard')) return 1.2;
      if (spotId.startsWith('desk')) return 1.0;
      return 0.9;
    },

    tick(ctx: GhostStrategyContext): void {
      const { brain, view, time } = ctx;
      const near = brain.nearestKnownPlayer();
      const profile = brain.memory.profile();

      // --- DISCIPLINARY LOCKDOWN ----------------------------------------------
      // Only with somebody to slow down and doors worth closing, and never so
      // many that a room loses every usable exit (the room enforces the floor).
      if (near && brain.cooldownOf('lockdown') <= 0) {
        const dist = Math.hypot(near.x - brain.x, near.z - brain.z);
        const committed =
          brain.state === GhostState.CHASE ||
          brain.state === GhostState.HUNT_WARNING ||
          brain.state === GhostState.STALK;
        if (dist < 16 && committed) {
          const candidates: string[] = [];
          for (const [id, d] of view.doors) {
            if (d.open && !d.locked) candidates.push(id);
          }
          if (candidates.length > 1 && brain.tryAbility('lockdown')) {
            const chosen = candidates.slice(0, Math.min(4, candidates.length - 1));
            brain.emit({
              type: 'ability',
              ability: 'lockdown',
              payload: {
                doors: chosen,
                duration: AI_ABILITIES.lockdown.duration,
                x: near.x,
                z: near.z,
                level: near.level,
              },
            });
            brain.setIntent(`locking ${chosen.length} door${chosen.length === 1 ? '' : 's'} — disciplinary lockdown`);
          }
        }
      }

      // --- ATTENDANCE CALL ------------------------------------------------------
      // An isolated survivor gets named. It marks where they are and makes the
      // building respond around them.
      if (brain.cooldownOf('attendance') <= 0 && time - lastAttendanceAt > 30) {
        const inRange = brain.visiblePlayers().filter(
          (p) => p.connected && (p.state === 0 || p.state === 4) && Math.hypot(p.x - brain.x, p.z - brain.z) < AI_ABILITIES.attendance.range && !p.hidingSpotId,
        );
        const victim = inRange.sort((a, b) => {
          const da = view.players.filter((q) => q.id !== a.id).reduce((m, q) => Math.min(m, Math.hypot(q.x - a.x, q.z - a.z)), 999);
          const db = view.players.filter((q) => q.id !== b.id).reduce((m, q) => Math.min(m, Math.hypot(q.x - b.x, q.z - b.z)), 999);
          return db - da; // the loneliest first
        })[0];
        const calm = brain.state === GhostState.PATROL || brain.state === GhostState.OBSERVE || brain.state === GhostState.DECEIVE || brain.state === GhostState.LISTEN;
        if (victim && calm && brain.tryAbility('attendance')) {
          lastAttendanceAt = time;
          brain.emit({
            type: 'ability',
            ability: 'attendance',
            payload: {
              targetId: victim.id,
              x: victim.x,
              z: victim.z,
              level: victim.level,
              duration: AI_ABILITIES.attendance.duration,
              text: `ATTENDANCE: ${victim.name || 'SURVIVOR'} — PRESENT`,
            },
          });
          brain.setIntent(`calling ${victim.name || 'a survivor'}'s name`);
        }
      }

      // --- SILENCE ORDER --------------------------------------------------------
      // If they have been running all match, running gets expensive.
      if (brain.cooldownOf('silence') <= 0 && profile.sprinty > 0.45 && brain.state !== GhostState.RECOVERY) {
        if (brain.tryAbility('silence')) {
          brain.emit({
            type: 'ability',
            ability: 'silence',
            payload: { duration: AI_ABILITIES.silence.duration },
          });
          brain.setIntent('ordering silence — running carries further now');
        }
      }
    },
  };
}
