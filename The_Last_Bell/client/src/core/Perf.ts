/**
 * Frame statistics + developer performance monitor overlay.
 * Toggle with F3 or the settings switch. Displays FPS, frame time, draw
 * calls, triangles, ping, players, network traffic, scene objects and
 * the server simulation time reported through ping/pong.
 */

export interface NetStats {
  pingMs: number;
  players: number;
  bytesInPerSec: number;
  bytesOutPerSec: number;
  serverSimMs: number;
}

export class PerfTracker {
  fps = 0;
  frameMs = 0;
  private frames = 0;
  private acc = 0;

  frame(dtMs: number): void {
    this.frames++;
    this.acc += dtMs;
    if (this.acc >= 500) {
      this.fps = Math.round((this.frames / this.acc) * 1000);
      this.frameMs = this.acc / this.frames;
      this.frames = 0;
      this.acc = 0;
    }
  }
}

export class PerfMonitor {
  private el: HTMLDivElement;
  visible = false;
  private lastText = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'perf-monitor';
    this.el.style.display = 'none';
    parent.appendChild(this.el);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.el.style.display = v ? 'block' : 'none';
  }

  update(tracker: PerfTracker, drawCalls: number, triangles: number, objects: number, net: NetStats, extra = ''): void {
    if (!this.visible) return;
    const text =
      `FPS        ${tracker.fps}\n` +
      `Frame      ${tracker.frameMs.toFixed(1)} ms\n` +
      `Draw calls ${drawCalls}\n` +
      `Triangles  ${triangles}\n` +
      `Objects    ${objects}\n` +
      `Ping       ${net.pingMs >= 0 ? Math.round(net.pingMs) + ' ms' : '—'}\n` +
      `Players    ${net.players}\n` +
      `Traffic    ${(net.bytesInPerSec / 1024).toFixed(1)} kB/s in · ${(net.bytesOutPerSec / 1024).toFixed(1)} kB/s out\n` +
      `Server sim ${net.serverSimMs.toFixed(2)} ms` +
      (extra ? `\n${extra}` : '');
    if (text !== this.lastText) {
      this.el.textContent = text;
      this.lastText = text;
    }
  }

  dispose(): void {
    this.el.remove();
  }
}
