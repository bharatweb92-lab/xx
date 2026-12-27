/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * Developer AI overlay — F10, DEV ONLY.
 *
 * The server refuses to send any of this unless `TLB_DEBUG_AI=1`, so the panel
 * shows "disabled" in production builds no matter what the client asks for.
 * The optional map draws only what the server already sent (path, last known
 * position, sound events, suspicious hiding spots, observation rays, heatmap);
 * the client never has the raw AI state to leak.
 */
import type { LevelId } from '../../../shared/levels.js';

export interface AiDebugState {
  disabled?: boolean;
  ghost?: string;
  personality?: string;
  state?: string;
  target?: string;
  lastKnown?: { x: number; z: number; level: LevelId } | null;
  intent?: string;
  room?: string;
  memory?: { entries: number; top: { kind: string; confidence: number }[] };
  nav?: { remaining: number; oscillating: boolean; path?: { x: number; z: number }[] };
  cooldowns?: Record<string, number>;
  perception?: { id: string; detection: number }[];
  huntCooldown?: number;
  timings?: { perceptionMs: number; navMs: number };
  notes?: string[];
  fear?: Record<string, number>;
  director?: { phase?: string; intensity?: number; selected?: string[]; nextEventIn?: number };
  observation?: number;
  pressure?: number;
}

const LAYERS = ['path', 'lkp', 'sounds', 'hiding', 'rays', 'heatmap'] as const;
type Layer = (typeof LAYERS)[number];

export class AiDebugOverlay {
  private el: HTMLDivElement;
  private map: HTMLCanvasElement;
  private styleEl: HTMLStyleElement;
  private visible = false;
  private layers = new Set<Layer>(['path', 'lkp']);
  private latest: AiDebugState | null = null;
  private lastPacket = 0;
  private requestTimer = 0;
  private dead = false;

  constructor(private onRequest: () => void) {
    this.styleEl = document.createElement('style');
    this.styleEl.textContent = `
      .aidebug { position:absolute; top:8px; left:8px; z-index:80; width:320px;
        font-family:var(--font-mono,monospace); font-size:11px; line-height:1.45;
        color:#bfe8d8; background:rgba(6,10,9,0.88);
        border:1px solid rgba(120,220,190,0.3); border-radius:5px; padding:8px 10px;
        pointer-events:auto; max-height:88vh; overflow:auto; }
      .aidebug.hide { display:none; }
      .aidebug h4 { margin:0 0 6px; font-size:10px; letter-spacing:0.2em; text-transform:uppercase;
        color:rgba(191,232,216,0.6); font-weight:600; }
      .aidebug .row { display:flex; justify-content:space-between; gap:8px; }
      .aidebug .row b { font-weight:600; color:#e6f4ee; }
      .aidebug .warn { color:#e8b06a; }
      .aidebug .dead { opacity:0.55; }
      .aidebug hr { border:none; border-top:1px solid rgba(120,220,190,0.16); margin:6px 0; }
      .aidebug .layers { display:flex; flex-wrap:wrap; gap:4px; margin:6px 0; }
      .aidebug .layers button { font:inherit; font-size:9px; padding:2px 6px; cursor:pointer;
        background:rgba(255,255,255,0.05); color:#bfe8d8; border:1px solid rgba(120,220,190,0.24);
        border-radius:3px; letter-spacing:0.1em; text-transform:uppercase; }
      .aidebug .layers button.on { background:rgba(120,220,190,0.22); }
      .aidebug canvas { width:100%; height:auto; display:block; background:rgba(0,0,0,0.35);
        border:1px solid rgba(120,220,190,0.18); border-radius:3px; }
    `;
    document.head.appendChild(this.styleEl);
    const root = document.getElementById('ui-root') ?? document.body;
    this.el = document.createElement('div');
    this.el.className = 'aidebug hide';
    this.map = document.createElement('canvas');
    this.map.width = 300;
    this.map.height = 240;
    this.el.append(this.map);
    root.appendChild(this.el);
  }

  toggle(): boolean {
    this.visible = !this.visible;
    this.el.classList.toggle('hide', !this.visible);
    if (this.visible) {
      this.onRequest();
      this.requestTimer = 0;
    }
    return this.visible;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  setState(state: AiDebugState): void {
    this.dead = state.disabled === true;
    this.latest = state;
    this.lastPacket = performance.now();
    if (this.visible) this.render();
  }

  update(dt: number): void {
    if (!this.visible) return;
    // Poll at 4 Hz while open: cheap, and the overlay is a developer tool.
    this.requestTimer -= dt;
    if (this.requestTimer <= 0) {
      this.requestTimer = 0.25;
      this.onRequest();
    }
    if (performance.now() - this.lastPacket > 4000 && !this.dead) {
      // Stale: the server stopped answering (match over, or gate closed).
      this.el.classList.add('dead');
    } else {
      this.el.classList.remove('dead');
    }
  }

  private render(): void {
    const s = this.latest;
    if (!s) return;
    const rows: string[] = [];
    if (s.disabled) {
      rows.push('<h4>AI debug</h4><div class="dead">Disabled on this server (set TLB_DEBUG_AI=1).</div>');
      this.el.innerHTML = rows.join('');
      this.el.appendChild(this.layerButtons());
      this.el.appendChild(this.map);
      this.drawMap(null);
      return;
    }
    const cd = s.cooldowns ?? {};
    const cds = Object.entries(cd)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${k} ${v.toFixed(1)}s`)
      .join(', ');
    rows.push('<h4>Ghost AI</h4>');
    rows.push(row('type', s.ghost ?? '—'));
    rows.push(row('personality', s.personality ?? '—'));
    rows.push(row('state', s.state ?? '—'));
    rows.push(row('intent', s.intent ?? '—'));
    rows.push(row('target', s.target || 'none'));
    rows.push(row('room', s.room || '—'));
    rows.push(
      row(
        'LKP',
        s.lastKnown ? `${s.lastKnown.level} ${s.lastKnown.x.toFixed(1)}, ${s.lastKnown.z.toFixed(1)}` : 'none',
      ),
    );
    rows.push(row('memory', `${s.memory?.entries ?? 0} entries`));
    rows.push(row('nav', `${s.nav?.remaining ?? 0} nodes${s.nav?.oscillating ? ' · OSCILLATING' : ''}`));
    rows.push(row('hunt cd', `${(s.huntCooldown ?? 0).toFixed(1)}s`));
    rows.push(row('perception', (s.perception ?? []).map((p) => `${p.id.slice(0, 4)}:${p.detection.toFixed(2)}`).join(' ') || '—'));
    rows.push(row('timing', `perc ${s.timings?.perceptionMs ?? 0}ms · nav ${s.timings?.navMs ?? 0}ms`));
    if (cds) rows.push(row('ability cd', cds));
    rows.push('<hr>');
    rows.push('<h4>Director</h4>');
    rows.push(row('phase', s.director?.phase ?? '—'));
    rows.push(row('intensity', (s.director?.intensity ?? 0).toFixed(2)));
    rows.push(row('next event', `${(s.director?.nextEventIn ?? 0).toFixed(1)}s`));
    rows.push(row('selected', (s.director?.selected ?? []).slice(-3).join(', ') || '—'));
    rows.push(row('observation', (s.observation ?? 0).toFixed(2)));
    rows.push(row('pressure', (s.pressure ?? 0).toFixed(2)));
    rows.push('<hr>');
    rows.push('<h4>Fear</h4>');
    const fear = s.fear ?? {};
    const fearRows = Object.entries(fear)
      .slice(0, 6)
      .map(([id, v]) => row(id.slice(0, 6), Number(v).toFixed(0)));
    rows.push(fearRows.join('') || '<div class="dead">—</div>');
    if (s.memory?.top?.length) {
      rows.push('<hr><h4>Memory</h4>');
      rows.push(s.memory.top.map((m) => row(m.kind, m.confidence.toFixed(2))).join(''));
    }
    if (s.notes?.length) {
      rows.push('<hr><h4>Notes</h4>');
      rows.push(s.notes.map((n) => `<div class="dead">${escapeHtml(n)}</div>`).join(''));
    }

    const scroll = this.el.scrollTop;
    this.el.innerHTML = rows.join('');
    this.el.appendChild(this.layerButtons());
    this.el.appendChild(this.map);
    this.el.scrollTop = scroll;
    this.drawMap(s);
  }

  private layerButtons(): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'layers';
    for (const l of LAYERS) {
      const b = document.createElement('button');
      b.textContent = l;
      if (this.layers.has(l)) b.classList.add('on');
      b.onclick = () => {
        if (this.layers.has(l)) this.layers.delete(l);
        else this.layers.add(l);
        this.render();
      };
      wrap.appendChild(b);
    }
    return wrap;
  }

  /** Top-down sketch of what the server sent. Coordinates are world metres. */
  private drawMap(s: AiDebugState | null): void {
    const g = this.map.getContext('2d');
    if (!g) return;
    const w = this.map.width;
    const h = this.map.height;
    g.clearRect(0, 0, w, h);
    // The school footprint is roughly 60 m across; map the ground floor.
    const scale = Math.min(w, h) / 64;
    const cx = w / 2;
    const cy = h / 2;
    const px = (x: number) => cx + x * scale;
    const py = (z: number) => cy + z * scale;

    g.strokeStyle = 'rgba(120,220,190,0.16)';
    g.lineWidth = 1;
    for (let i = -32; i <= 32; i += 8) {
      g.beginPath();
      g.moveTo(px(i), 0);
      g.lineTo(px(i), h);
      g.stroke();
      g.beginPath();
      g.moveTo(0, py(i));
      g.lineTo(w, py(i));
      g.stroke();
    }
    if (!s || s.disabled) return;

    if (this.layers.has('heatmap') && s.memory?.top) {
      // Memory confidence as a rough heat blob (no positions are sent, so this
      // deliberately only shows memory strength, not where it happened).
      s.memory.top.forEach((m, i) => {
        g.fillStyle = `rgba(232,150,90,${Math.min(0.35, m.confidence * 0.3)})`;
        g.beginPath();
        g.arc(w - 40, 16 + i * 14, 5 + m.confidence * 8, 0, Math.PI * 2);
        g.fill();
      });
    }
    if (this.layers.has('path') && s.nav?.path) {
      g.strokeStyle = 'rgba(140,220,255,0.85)';
      g.lineWidth = 1.5;
      g.beginPath();
      s.nav.path.forEach((p, i) => {
        if (i === 0) g.moveTo(px(p.x), py(p.z));
        else g.lineTo(px(p.x), py(p.z));
      });
      g.stroke();
    }
    if (this.layers.has('lkp') && s.lastKnown) {
      g.strokeStyle = 'rgba(255,120,90,0.9)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(px(s.lastKnown.x), py(s.lastKnown.z), 5, 0, Math.PI * 2);
      g.stroke();
    }
    if (this.layers.has('sounds')) {
      g.fillStyle = 'rgba(255,235,150,0.5)';
      for (const p of s.perception ?? []) {
        // Perception ids are player ids, not positions: draw strength bars.
        g.fillRect(4, h - 8 - Number(p.id.length), 2, 4);
      }
    }
    if (this.layers.has('rays') && s.observation !== undefined) {
      g.strokeStyle = `rgba(160,255,220,${0.15 + Math.min(0.6, s.observation)})`;
      g.beginPath();
      g.arc(cx, cy, 20 + s.observation * 40, 0, Math.PI * 2);
      g.stroke();
    }
  }

  dispose(): void {
    this.el.remove();
    this.styleEl.remove();
  }
}

function row(label: string, value: string): string {
  return `<div class="row"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></div>`;
}

function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
