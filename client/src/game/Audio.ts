// Fully synthesized audio (no assets to download) — engine, horn, siren, UI, hits.
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenTimer = 0;
  volume = 0.7;

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    } catch { this.ctx = null; }
  }
  setVolume(v: number) { this.volume = v; if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  private noise(dur: number, vol: number, freq = 800) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master); src.start(t);
  }
  click() { this.tone(880, 0.07, 'sine', 0.12); }
  open() { this.tone(520, 0.1, 'sine', 0.1, 780); }
  horn() { this.tone(370, 0.32, 'square', 0.16); this.tone(440, 0.32, 'square', 0.12); }
  punch(hit: boolean) { if (hit) { this.noise(0.12, 0.5, 500); this.tone(120, 0.12, 'sine', 0.4, 60); } else this.noise(0.07, 0.15, 1800); }
  jump() { this.tone(240, 0.14, 'sine', 0.1, 420); }
  cash() { this.tone(990, 0.09, 'sine', 0.16); this.tone(1320, 0.14, 'sine', 0.16, undefined, 0.07); }
  missionWin() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.2, undefined, i * 0.11)); }
  missionFail() { this.tone(220, 0.35, 'sawtooth', 0.14, 110); }
  levelUp() { [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.18, undefined, i * 0.09)); }
  crash(intensity: number) { this.noise(0.22, Math.min(0.7, 0.2 + intensity * 0.5), 380); this.tone(70, 0.2, 'sine', 0.35, 40); }
  door() { this.noise(0.08, 0.3, 900); this.tone(180, 0.09, 'sine', 0.2, 90); }
  wanted() { this.tone(660, 0.12, 'square', 0.12); this.tone(660, 0.12, 'square', 0.12, undefined, 0.16); }

  engine(on: boolean, rpm01: number) {
    if (!this.ctx || !this.master) return;
    if (on && !this.engineOsc) {
      this.engineOsc = this.ctx.createOscillator(); this.engineOsc.type = 'sawtooth';
      this.engineFilter = this.ctx.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 420;
      this.engineGain = this.ctx.createGain(); this.engineGain.gain.value = 0.0;
      this.engineOsc.connect(this.engineFilter).connect(this.engineGain).connect(this.master);
      this.engineOsc.start();
    }
    if (this.engineOsc && this.engineGain && this.engineFilter) {
      const t = this.ctx.currentTime;
      if (!on) { this.engineGain.gain.setTargetAtTime(0, t, 0.1); return; }
      this.engineOsc.frequency.setTargetAtTime(55 + rpm01 * 160, t, 0.06);
      this.engineFilter.frequency.setTargetAtTime(320 + rpm01 * 900, t, 0.06);
      this.engineGain.gain.setTargetAtTime(0.05 + rpm01 * 0.05, t, 0.08);
    }
  }
  siren(dt: number, nearestDist: number, wanted: number) {
    if (!this.ctx || !this.master) return;
    if (wanted <= 0 || nearestDist > 90) { if (this.sirenGain) this.sirenGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2); return; }
    if (!this.sirenOsc) {
      this.sirenOsc = this.ctx.createOscillator(); this.sirenOsc.type = 'triangle';
      this.sirenGain = this.ctx.createGain(); this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain).connect(this.master); this.sirenOsc.start();
    }
    this.sirenTimer += dt;
    if (this.sirenTimer > 0.42) { this.sirenTimer = 0; this.sirenOsc.frequency.value = this.sirenOsc.frequency.value > 900 ? 650 : 980; }
    const vol = Math.max(0, 0.14 * (1 - nearestDist / 90)) * (wanted >= 4 ? 1.3 : 1);
    this.sirenGain!.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.1);
  }
}
