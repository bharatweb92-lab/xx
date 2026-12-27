/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * FearFx — the client half of the fear system.
 *
 * Fear is server-authoritative (FearSystem); this only *shows* it. The overlay
 * is a CSS grade (no GPU cost, works on a 2 GB phone): vignette tightness,
 * desaturation, breathing pulse, heartbeat cadence and a small HUD readout.
 * `reduced` respects the lobby "reduced horror" toggle and accessibility.
 */
import type { AudioEngine } from '../audio/AudioEngine.js';
import { fearStage, type FearStage } from '../../../shared/horror.js';

export interface FearState {
  fear: number;
  stage: string;
  phase: string;
  intensity: number;
}

const STAGE_CLASS: Record<FearStage, string> = {
  calm: 'fear-calm',
  uneasy: 'fear-uneasy',
  disturbed: 'fear-disturbed',
  panicked: 'fear-panicked',
};

export class FearFx {
  private root: HTMLDivElement;
  private grade: HTMLDivElement;
  private meter: HTMLDivElement;
  private meterFill: HTMLDivElement;
  private meterLabel: HTMLDivElement;
  private styleEl: HTMLStyleElement;
  private audio: AudioEngine;
  private reduced = false;
  private fear = 0;
  private target = 0;
  private beatTimer = 0;
  private stage: FearStage = 'calm';
  private time = 0;

  constructor(audio: AudioEngine, reduced: boolean) {
    this.audio = audio;
    this.reduced = reduced;

    this.styleEl = document.createElement('style');
    this.styleEl.textContent = `
      .fear-root { position:absolute; inset:0; pointer-events:none; z-index:55; }
      .fear-grade { position:absolute; inset:0; transition:opacity 900ms ease, background 900ms ease; }
      .fear-calm { background: radial-gradient(circle at 50% 50%, rgba(0,0,0,0) 62%, rgba(0,0,0,0.14) 100%); opacity:0.3; }
      .fear-uneasy { background: radial-gradient(circle at 50% 50%, rgba(0,0,0,0) 52%, rgba(4,6,9,0.28) 100%); opacity:0.5; }
      .fear-disturbed { background: radial-gradient(circle at 50% 52%, rgba(6,8,12,0.02) 40%, rgba(3,4,6,0.42) 100%); opacity:0.66; }
      .fear-panicked { background: radial-gradient(circle at 50% 54%, rgba(10,4,4,0.04) 32%, rgba(2,2,3,0.55) 100%); opacity:0.8; }
      .fear-pulse { position:absolute; inset:0; background:radial-gradient(circle at 50% 50%, rgba(120,20,18,0) 40%, rgba(120,20,18,0.14) 100%); opacity:0; }
      /* V0.5.1 — no fear meter, no stage words: the HUD heartbeat icon is the
         only readout, plus this peripheral grade. */
      .fear-meter, .fear-label { display:none; }
    `;
    document.head.appendChild(this.styleEl);

    const uiRoot = document.getElementById('ui-root') ?? document.body;
    this.root = document.createElement('div');
    this.root.className = 'fear-root';
    this.grade = document.createElement('div');
    this.grade.className = 'fear-grade fear-calm';
    const pulse = document.createElement('div');
    pulse.className = 'fear-pulse';
    this.grade.appendChild(pulse);
    this.meter = document.createElement('div');
    this.meter.className = 'fear-meter';
    this.meterFill = document.createElement('div');
    this.meterFill.className = 'fear-meter-fill';
    this.meter.appendChild(this.meterFill);
    this.meterLabel = document.createElement('div');
    this.meterLabel.className = 'fear-label';
    this.meterLabel.textContent = 'calm';
    this.root.append(this.grade, this.meter, this.meterLabel);
    // Fear is communicated as a heartbeat + peripheral grade only (V0.5.1).
    this.root.style.display = 'none';
    uiRoot.appendChild(this.root);
  }

  setActive(v: boolean): void {
    this.root.style.display = v ? 'block' : 'none';
    if (!v) {
      this.fear = 0;
      this.target = 0;
      this.beatTimer = 0;
    }
  }

  setReduced(v: boolean): void {
    this.reduced = v;
    if (v) this.grade.classList.remove(...Object.values(STAGE_CLASS));
    this.grade.classList.add(STAGE_CLASS[this.stage]);
  }

  /** Fed by the private `fear` message at 2 Hz. */
  setState(state: FearState): void {
    this.target = Math.max(0, Math.min(100, state.fear ?? 0));
    const st = (state.stage as FearStage) || fearStage(this.target);
    if (st !== this.stage) {
      this.stage = st;
      this.grade.className = `fear-grade ${STAGE_CLASS[st]}`;
      // Intentionally no text label — see the V0.5.1 HUD brief.
    }
  }

  /** Smoothed 0..100 fear, for the HUD heartbeat icon. */
  value(): number {
    return this.fear;
  }

  update(dt: number): void {
    this.time += dt;
    this.fear += (this.target - this.fear) * Math.min(1, dt * 1.6);
    const f = this.fear / 100;

    this.meterFill.style.width = `${Math.round(this.fear)}%`;

    // Breathing pulse scales with fear; skipped entirely when reduced.
    if (!this.reduced) {
      const pulse = this.grade.firstElementChild as HTMLDivElement | null;
      if (pulse) {
        const rate = 0.35 + f * 1.1;
        pulse.style.opacity = String(Math.max(0, Math.sin(this.time * rate * Math.PI * 2)) * f * 0.5);
      }
      // Heartbeat: faster and louder as fear climbs.
      if (f > 0.28) {
        this.beatTimer -= dt * (0.6 + f * 1.4);
        if (this.beatTimer <= 0) {
          this.beatTimer = 1.05;
          this.audio.play('heartbeat', { volume: 0.18 + f * 0.35, subtitle: false });
        }
      }
    }
  }

  dispose(): void {
    this.root.remove();
    this.styleEl.remove();
  }
}
