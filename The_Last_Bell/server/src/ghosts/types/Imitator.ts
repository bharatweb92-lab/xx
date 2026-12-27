/**
 * THE IMITATOR — the one wearing your friend.
 *
 * Tactics: it copies a survivor who is somewhere else, follows groups at a
 * convincing distance, and keeps a duplicate silhouette walking real paths to
 * make counting people unreliable. It cannot attack while wearing a face: it has
 * to distort back first, with a warning everyone can see.
 */
import { GhostState } from '../../../../shared/constants.js';
import { AI_ABILITIES } from '../../../../shared/ghosts/GhostAbilities.js';
import type { GhostStrategy, GhostStrategyContext } from '../GhostEvents.js';

export function makeImitatorStrategy(): GhostStrategy {
  let imitating: { id: string; name: string; color: string } | null = null;
  let lastDuplicateAt = -Infinity;

  return {
    id: 'imitator',

    /** It approaches whoever is isolated, and copies whoever is absent. */
    scoreTarget(player, score, ctx: GhostStrategyContext): number {
      const others = ctx.view.players.filter((p) => p.id !== player.id && p.connected);
      const isolation = others.reduce((m, p) => Math.min(m, Math.hypot(p.x - player.x, p.z - player.z)), 999);
      let s = score + Math.min(isolation, 24) / 60;
      // Prefer a survivor who looks like the one it is wearing.
      if (imitating && player.id === imitating.id) s += 0.2;
      return s;
    },

    /** While imitating, it walks at survivor speed — that is the whole trick. */
    speed(state, base): number {
      if (!imitating) return base;
      if (state === GhostState.CHASE || state === GhostState.HUNT) return base;
      return Math.min(base, AI_ABILITIES.identityImitation.duration > 0 ? 3.1 : base);
    },

    onHuntStart(ctx): void {
      // The reveal: it drops the face with a warning before anything can happen.
      const { brain } = ctx;
      if (imitating) {
        brain.emit({ type: 'ability', ability: 'distortionReveal', payload: { duration: AI_ABILITIES.distortionReveal.duration } });
        brain.emit({ type: 'imitationEnd' });
        brain.setIntent('the face slips');
        imitating = null;
      }
    },

    onLostTarget(ctx): void {
      void ctx;
      // Losing a target is the best moment to become somebody else.
      if (imitating) {
        this.onHuntStart?.({ ...ctx, targetId: '' });
      }
    },

    hidingBias(): number {
      // It has watched people hide; it is less interested in the furniture.
      return 0.7;
    },

    tick(ctx: GhostStrategyContext): void {
      const { brain, view, time } = ctx;
      const players = view.players.filter((p) => p.connected && (p.state === 0 || p.state === 4));

      // --- IDENTITY IMITATION ---------------------------------------------------
      if (!imitating && brain.cooldownOf('identityImitation') <= 0 && players.length > 0 && brain.state !== GhostState.HUNT && brain.state !== GhostState.CHASE) {
        // Copy someone who is NOT the nearest player: the person you are looking
        // at cannot also be standing in the doorway behind you.
        const scored = players
          .map((p) => {
            const fromGhost = Math.hypot(p.x - brain.x, p.z - brain.z);
            return { p, score: fromGhost + (p.hidingSpotId ? -6 : 0) };
          })
          .sort((a, b) => b.score - a.score);
        const copy = scored[0]?.p;
        if (copy && brain.tryAbility('identityImitation')) {
          imitating = { id: copy.id, name: copy.name, color: copy.color };
          brain.emit({
            type: 'ability',
            ability: 'identityImitation',
            payload: {
              targetId: copy.id,
              copyId: copy.id,
              duration: AI_ABILITIES.identityImitation.duration,
              text: copy.name,
            },
          });
          brain.emit({ type: 'imitationStart', targetId: copy.id, name: copy.name, color: copy.color });
          brain.setIntent(`wearing ${copy.name || 'a survivor'}'s face`);
        }
        return;
      }

      // --- FALSE TEAMMATE / DUPLICATE -------------------------------------------
      if (time - lastDuplicateAt > 14 && brain.cooldownOf('duplicateTeammate') <= 0 && players.length > 0) {
        const copy = imitating ? players.find((p) => p.id === imitating!.id) ?? players[0] : players[Math.floor(brain.random() * players.length)];
        const from = { x: copy.x + (brain.random() - 0.5) * 10, z: copy.z + (brain.random() - 0.5) * 10, y: brain.y, level: copy.level };
        if (brain.tryAbility('duplicateTeammate')) {
          lastDuplicateAt = time;
          brain.emit(brain.decoy('teammate', from, 'teammate', copy.id));
          brain.setIntent('two of them now');
        }
      }

      // --- DECEPTIVE FOLLOWING ---------------------------------------------------
      // With a face on, following the group at 6–9 m is the behaviour.
      if (imitating && brain.state === GhostState.PATROL) {
        const target = brain.nearestKnownPlayer();
        if (target) {
          const d = Math.hypot(target.x - brain.x, target.z - brain.z);
          if (d > 9) {
            brain.goTo(target.x, target.z, target.level);
            brain.setIntent('following at a believable distance');
          } else if (d < 5) {
            brain.setIntent('holding back so it stays believable');
            brain.hold(1.2);
          }
        }
      }

      // Imitation expires on the ability timer; drop the face cleanly.
      if (imitating && brain.cooldownOf('identityImitation') <= 0 && brain.state !== GhostState.CHASE) {
        const startedAt = brain.cooldownOf('identityImitation');
        if (startedAt === 0) {
          brain.emit({ type: 'imitationEnd' });
          imitating = null;
        }
      }
    },
  };
}
