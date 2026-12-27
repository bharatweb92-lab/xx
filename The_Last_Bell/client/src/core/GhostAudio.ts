/**
 * Ghost audio presence: proximity breathing/drone while the Headmaster is
 * close, so players can track it by ear. Kept separate to keep GameApp
 * focused.
 */
import type * as THREE from 'three';
import { GhostState as GS } from '../../../shared/constants.js';
import type { GhostLike } from '../multiplayer/NetClient.js';
import type { AudioEngine } from '../audio/AudioEngine.js';

export class GhostAudio {
  private droneTimer = 0;

  reset(): void {
    this.droneTimer = 0;
  }

  update(dt: number, ghost: GhostLike, camPos: THREE.Vector3, audio: AudioEngine, spectating: boolean): void {
    if (spectating || ghost.silent) return;
    const d = Math.hypot(ghost.x - camPos.x,(ghost.y??0)+1.2-camPos.y, ghost.z - camPos.z);
    this.droneTimer -= dt;
    if (d < 11 && this.droneTimer <= 0 && (ghost.visible || ghost.state >= GS.STALK)) {
      this.droneTimer = 5.2 + Math.random() * 3.2;
      audio.play('whisper', { x: ghost.x,y:(ghost.y??0)+1.2,z: ghost.z, volume: Math.max(0.15, 1 - d / 12), subtitle: d < 7, label: '😮‍💨 Whispering nearby' });
    }
  }
}
