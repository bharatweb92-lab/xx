/**
 * THE HOLLOW — the dark made a body.
 *
 * Tactics: lives in unlit space, kills the lights under a group to split it,
 * steps between shadows it can find, and accelerates the longer it stays dark.
 * It is the only ghost whose speed the *lighting* changes, which is why
 * restoring the generator is genuine counterplay and not flavour text.
 */
import { GhostState } from '../../../../shared/constants.js';
import { AI_ABILITIES } from '../../../../shared/ghosts/GhostAbilities.js';
import { GHOST_TYPES } from '../../../../shared/ghosts/GhostTypes.js';
import type { GhostStrategy, GhostStrategyContext } from '../GhostEvents.js';

export function makeHollowStrategy(): GhostStrategy {
  let lastTransitionAt = -Infinity;

  return {
    id: 'hollow',

    /** It prefers whoever is standing in the dark. */
    scoreTarget(player, score): number {
      let s = score;
      const dark = 1 - Math.max(0, Math.min(1, player.light));
      s += dark * 0.28;
      if (player.flashlightOn) s += 0.08; // the torch marks them even as it blinds
      return s;
    },

    /** Passive darkness acceleration, capped by the type envelope. */
    speed(state, base, ctx: GhostStrategyContext): number {
      const def = GHOST_TYPES.hollow.movement;
      const light = ctx.brain.ambientLight();
      const dark = 1 - light;
      const hunting = state === GhostState.CHASE || state === GhostState.HUNT;
      if (!hunting) return base + dark * 0.6;
      // In a hunt it gains up to the configured cap, never beyond.
      const cap = def.maxHunt ?? def.hunt;
      return Math.min(cap, base + dark * 0.45);
    },

    tick(ctx: GhostStrategyContext): void {
      const { brain, view, time } = ctx;
      const near = brain.nearestKnownPlayer();

      // --- POWER DRAIN ---------------------------------------------------------
      // Kill the local lights under whoever it is studying. Not the building
      // supply — just enough darkness to walk in.
      if (near && brain.cooldownOf('powerDrain') <= 0) {
        const lit = near.light > 0.45;
        const dist = Math.hypot(near.x - brain.x, near.z - brain.z);
        if (lit && dist < 26 && brain.state !== GhostState.DORMANT) {
          if (brain.tryAbility('powerDrain')) {
            brain.emit({
              type: 'ability',
              ability: 'powerDrain',
              payload: {
                x: near.x,
                z: near.z,
                level: near.level,
                zone: near.room,
                duration: AI_ABILITIES.powerDrain.duration,
              },
            });
            brain.setIntent('draining the lights over them');
          }
        }
      }

      // --- SHADOW TRANSITION ---------------------------------------------------
      // Between eligible dark anchors, never beside a survivor, never into
      // geometry (the room rejects an invalid landing).
      if (brain.cooldownOf('shadowTransition') <= 0 && time - lastTransitionAt > 6) {
        const anchors = view.darkAnchors ?? [];
        if (anchors.length > 0 && brain.state !== GhostState.CHASE && brain.state !== GhostState.HUNT) {
          const players = view.players.filter((p) => p.state === 0 || p.state === 4);
          const scored = anchors
            .filter((a) => a.light < 0.4)
            .map((a) => {
              const nearest = players.reduce((m, p) => Math.min(m, Math.hypot(p.x - a.x, p.z - a.z)), 999);
              const fromGhost = Math.hypot(a.x - brain.x, a.z - brain.z);
              // Prefer somewhere far from itself and far from survivors: an
              // ambush point, not a spawn-camp.
              return { a, score: Math.min(fromGhost, 30) / 30 + Math.min(nearest, 22) / 22 };
            })
            .sort((x, y) => y.score - x.score);
          const best = scored[0];
          if (best && best.score > 0.9 && brain.tryAbility('shadowTransition')) {
            lastTransitionAt = time;
            brain.emit({
              type: 'ability',
              ability: 'shadowTransition',
              payload: {
                x: best.a.x,
                y: best.a.y,
                z: best.a.z,
                level: best.a.level,
                duration: AI_ABILITIES.shadowTransition.duration,
              },
            });
            brain.setIntent('stepping through the dark');
          }
        }
      }

      // --- LIGHT INTERFERENCE --------------------------------------------------
      // A torch in its face flickers. It never goes out completely: a survivor
      // must always be able to navigate.
      if (near && near.flashlightOn && brain.cooldownOf('lightInterference') <= 0) {
        if (Math.hypot(near.x - brain.x, near.z - brain.z) < AI_ABILITIES.lightInterference.range && brain.tryAbility('lightInterference')) {
          brain.emit({
            type: 'ability',
            ability: 'lightInterference',
            payload: { targetId: near.id, duration: AI_ABILITIES.lightInterference.duration },
          });
          brain.setIntent('interfering with their torch');
        }
      }

      // Behavioural quirk: out of a hunt it will not linger in bright rooms.
      if (brain.state === GhostState.PATROL && brain.ambientLight() > 0.75) {
        brain.setIntent('avoiding the lit corridors');
      }
    },
  };
}
