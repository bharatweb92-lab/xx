/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * Per-ghost audio signatures.
 *
 * Each ghost has its own hunt warning, presence bed and reaction sting. The audio engine plays recorded
 * effects. This module decides *what* plays, *when*, and how loud,
 * with rate limits so a stalking ghost cannot machine-gun the mix.
 */
import type { AudioEngine } from '../audio/AudioEngine.js';
import type { GhostId } from '../../../shared/ghosts/GhostTypes.js';
import type { GhostLike } from '../multiplayer/NetClient.js';
import { GhostState } from '../../../shared/constants.js';

interface Signature {
  /** Cue used for the 3–5 s hunt warning. */
  warning: 'chaseSting' | 'whisper' | 'knock' | 'creak' | 'bell' | 'scribble';
  /** Cue used for presence loops while stalking. */
  presence: 'ghostStep' | 'creak' | 'whisper' | 'knock' | 'scribble';
  /** Cue on losing the player. */
  lost: 'whisper' | 'creak' | 'knock' | 'ghostStep';
  /** Base volume multiplier. */
  gain: number;
  /** Seconds between ambient presence cues. */
  presenceEvery: number;
  /** Warning subtitle text. */
  warningLabel: string;
}

const SIGNATURES: Record<GhostId, Signature> = {
  headmaster: {
    warning: 'chaseSting',
    presence: 'creak',
    lost: 'creak',
    gain: 1,
    presenceEvery: 4.5,
    warningLabel: 'A wail rises nearby.',
  },
  hollow: {
    warning: 'whisper',
    presence: 'whisper',
    lost: 'whisper',
    gain: 0.85,
    presenceEvery: 3.2,
    warningLabel: 'Something hollow exhales behind you.',
  },
  echo: {
    warning: 'knock',
    presence: 'creak',
    lost: 'knock',
    gain: 0.9,
    presenceEvery: 3.8,
    warningLabel: 'Your own footsteps answer you — late.',
  },
  observer: {
    warning: 'bell',
    presence: 'creak',
    lost: 'creak',
    gain: 1.05,
    presenceEvery: 5.5,
    warningLabel: 'The air tightens. You are being watched.',
  },
  imitator: {
    warning: 'scribble',
    presence: 'knock',
    lost: 'whisper',
    gain: 0.8,
    presenceEvery: 4.2,
    warningLabel: 'A friend calls your name in a voice that is almost right.',
  },
};

export class GhostVoices {
  private lastPresence = 0;
  private lastWarning = 0;
  private lastLost = 0;
  private wasHunting = false;
  private lastState = -1;

  constructor(private audio: AudioEngine) {}

  reset(): void {
    this.lastPresence = 0;
    this.lastWarning = 0;
    this.lastLost = 0;
    this.wasHunting = false;
    this.lastState = -1;
  }

  private sig(ghost: GhostId | undefined): Signature {
    return SIGNATURES[(ghost ?? 'headmaster') as GhostId] ?? SIGNATURES.headmaster;
  }

  /**
   * Drive the ghost audio from replicated state. `time` is the local clock in
   * seconds; `dist` is the listener's distance to the ghost (for volume).
   */
  update(ghost: GhostLike | null, time: number, dist: number): void {
    if (!ghost || ghost.silent) return;
    const sig = this.sig(ghost.ghostType as GhostId | undefined);
    const hunting =
      ghost.state === GhostState.CHASE ||
      ghost.state === GhostState.ATTACK ||
      ghost.state === GhostState.HUNT ||
      ghost.state === GhostState.HUNT_WARNING;
    const audible = ghost.visible || dist < 18;

    if (ghost.state !== this.lastState) {
      // Hunt warning: a short, unmistakable cue with a subtitle, so nobody dies
      // to a silent approach (server warning window is 3–5 s).
      if ((ghost.state === GhostState.HUNT_WARNING || ghost.state === GhostState.HUNT) && !this.wasHunting) {
        if (time - this.lastWarning > 2) {
          this.lastWarning = time;
          this.audio.play(sig.warning, {
            volume: 0.85 * sig.gain,
            subtitle: true,
            label: sig.warningLabel,
            x: ghost.x,y:(ghost.y??0)+1.2,
            z: ghost.z,
          });
        }
      }
      const wasHuntLike = this.wasHunting;
      this.wasHunting = hunting;
      if (wasHuntLike && !hunting && time - this.lastLost > 5) {
        this.lastLost = time;
        this.audio.play(sig.lost, { volume: 0.4 * sig.gain, x: ghost.x,y:(ghost.y??0)+1.2, z: ghost.z });
      }
      this.lastState = ghost.state;
    }

    if (!audible) return;
    if (hunting) return; // the chase bed already carries the tension
    if (time - this.lastPresence < sig.presenceEvery) return;
    this.lastPresence = time;
    // Presence cues fall off with distance and never play far away.
    const falloff = Math.max(0, 1 - dist / 18);
    if (falloff <= 0.05) return;
    this.audio.play(sig.presence, { volume: 0.64 * falloff * sig.gain, x: ghost.x,y:(ghost.y??0)+1.2, z: ghost.z });
  }

  /** A stalked player's whispered name — used by the Imitator reveal. */
  imitateVoice(x: number, z: number): void {
    this.audio.play('whisper', { x, z, volume: 0.55, subtitle: true, label: 'A voice you know says your name.' });
  }
}
