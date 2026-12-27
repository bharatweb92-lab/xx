/**
 * THE ECHO — the voice that is not there.
 *
 * Tactics: works sound before bodies. It walks footsteps along a real navigation
 * path somewhere else, sounds a door it never touched, plants a teammate marker
 * where nobody stands, and only then closes in — quietly, and with a warning
 * that everyone can hear.
 */
import { GhostState } from '../../../../shared/constants.js';
import { AI_ABILITIES } from '../../../../shared/ghosts/GhostAbilities.js';
import type { GhostStrategy, GhostStrategyContext } from '../GhostEvents.js';

export function makeEchoStrategy(): GhostStrategy {
  let lastDeceptionAt = -Infinity;

  return {
    id: 'echo',

    /** It hunts whoever is making the least noise — they are the ones listening. */
    scoreTarget(player, score): number {
      let s = score;
      if (!player.sprinting && !player.moving) s += 0.1;
      if (player.crouching) s += 0.06;
      return s;
    },

    onHuntStart(ctx): void {
      // Silent approach leads into the hunt: the warning is still broadcast, but
      // the footsteps that should accompany it will not be there.
      const { brain } = ctx;
      if (brain.cooldownOf('silentApproach') <= 0 && brain.tryAbility('silentApproach')) {
        brain.emit({
          type: 'ability',
          ability: 'silentApproach',
          payload: { duration: AI_ABILITIES.silentApproach.duration },
        });
        brain.setIntent('approaching in silence');
      }
    },

    tick(ctx: GhostStrategyContext): void {
      const { brain, view, time } = ctx;
      if (time - lastDeceptionAt < 12) return;
      if (brain.state === GhostState.CHASE || brain.state === GhostState.HUNT) return;

      const target = brain.nearestKnownPlayer();
      const players = view.players.filter((p) => p.connected && (p.state === 0 || p.state === 4));

      // --- FALSE MOVEMENT -------------------------------------------------------
      // Footsteps walk a real path away from the Echo, so survivors who follow
      // them are following geometry that exists.
      if (brain.cooldownOf('falseMovement') <= 0 && players.length > 0 && brain.random() < 0.5) {
        const victim = target ?? players[0];
        const decoyFrom = {
          x: victim.x + (brain.random() - 0.5) * 14,
          z: victim.z + (brain.random() - 0.5) * 14,
          y: brain.y,
          level: victim.level,
        };
        if (brain.tryAbility('falseMovement')) {
          lastDeceptionAt = time;
          brain.emit(brain.decoy('figure', decoyFrom, 'figure'));
          brain.transition(GhostState.DECEIVE, 'laying false footsteps');
          brain.setIntent('walking somewhere it is not');
        }
        return;
      }

      // --- PHANTOM DOOR ---------------------------------------------------------
      // A door they hear but never see move: no door state changes at all.
      if (brain.cooldownOf('phantomDoor') <= 0 && target) {
        const nearDoor = [...view.doors.entries()].find(([, d]) => !d.open && Math.hypot(target.x - brain.x, target.z - brain.z) < 24);
        if (nearDoor && brain.tryAbility('phantomDoor')) {
          lastDeceptionAt = time;
          brain.emit({
            type: 'ability',
            ability: 'phantomDoor',
            payload: { targetId: target.id, x: target.x, z: target.z, level: target.level, duration: AI_ABILITIES.phantomDoor.duration },
          });
          brain.setIntent('a door that was never opened');
        }
        return;
      }

      // --- FALSE TEAMMATE SIGNAL ------------------------------------------------
      // Only to someone alone: the illusion is useless with witnesses.
      if (brain.cooldownOf('falseTeammate') <= 0) {
        const loneliest = players
          .map((p) => ({
            p,
            nearest: players.filter((q) => q.id !== p.id).reduce((m, q) => Math.min(m, Math.hypot(q.x - p.x, q.z - p.z)), 999),
          }))
          .sort((a, b) => b.nearest - a.nearest)[0];
        if (loneliest && loneliest.nearest > 10 && brain.tryAbility('falseTeammate')) {
          lastDeceptionAt = time;
          brain.emit({
            type: 'ability',
            ability: 'falseTeammate',
            payload: {
              targetId: loneliest.p.id,
              x: loneliest.p.x + (brain.random() - 0.5) * 8,
              z: loneliest.p.z + (brain.random() - 0.5) * 8,
              level: loneliest.p.level,
              duration: AI_ABILITIES.falseTeammate.duration,
              look: 'teammate',
            },
          });
          brain.setIntent('giving them company that is not there');
        }
      }
    },
  };
}
