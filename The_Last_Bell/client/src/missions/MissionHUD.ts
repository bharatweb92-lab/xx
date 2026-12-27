/**
 * V0.5 — the mission HUD.
 *
 * A compact objective list: the tracked objective first, then every other
 * discovered objective with a progress bar. It only renders what the server
 * published (`state.mission.missions`), never guesses progress, and it collapses
 * to a two-line summary on phones in landscape.
 */
import type { MissionSnapshotMessage, MissionView } from '../../../shared/missions/MissionTypes.js';

export interface MissionHudPoint {
  uid: string;
  stepId: string;
  kind: string;
  label: string;
  x: number;
  y: number;
  z: number;
  level: string;
  ready: boolean;
}

const CATEGORY_GLYPH: Record<string, string> = {
  electrical: '⚡',
  investigation: '◎',
  cooperative: '⚭',
  exploration: '⌖',
  supernatural: '☾',
};

const STATUS_LABEL: Record<string, string> = {
  available: 'available',
  discovered: 'discovered',
  active: 'active',
  inProgress: 'in progress',
  interrupted: 'interrupted',
  recoverable: 'recoverable',
  completed: 'complete',
  failed: 'failed',
  locked: 'locked',
  unavailable: 'hidden',
};

export class MissionHUD {
  private styleEl: HTMLStyleElement;
  private root: HTMLDivElement;
  private list: HTMLDivElement;
  private header: HTMLDivElement;
  private tracked: HTMLDivElement;
  private snapshot: MissionSnapshotMessage | null = null;
  private points: MissionHudPoint[] = [];
  private trackedUid = '';
  private active = false;
  private player = { x: 0, z: 0, level: 'ground' };
  private dirty = true;
  private compact = false;

  constructor(opts: { compact?: boolean } = {}) {
    this.compact = opts.compact ?? false;
    this.styleEl = document.createElement('style');
    this.styleEl.textContent = `
      .mhud { position: fixed; left: 14px; top: 96px; width: min(300px, 40vw); z-index: 30;
        font: 12.5px/1.35 system-ui, sans-serif; color: #ece7db; pointer-events: none; }
      .mhud .panel { background: rgba(8,10,14,.72); border: 1px solid rgba(255,210,122,.18);
        border-radius: 10px; padding: 9px 10px; backdrop-filter: blur(2px); }
      .mhud h4 { margin: 0 0 6px; font-size: 10px; letter-spacing: .16em; text-transform: uppercase;
        color: #ffd27a; font-weight: 600; display: flex; justify-content: space-between; }
      .mhud .row { display: flex; gap: 7px; align-items: baseline; margin: 5px 0; }
      .mhud .g { width: 14px; text-align: center; opacity: .9; }
      .mhud .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mhud .n small { display: block; opacity: .62; font-size: 11px; white-space: nowrap;
        overflow: hidden; text-overflow: ellipsis; }
      .mhud .bar { height: 3px; border-radius: 2px; background: rgba(255,255,255,.13); margin-top: 3px; }
      .mhud .bar i { display: block; height: 3px; border-radius: 2px; background: #ffd27a; }
      .mhud .done .n { text-decoration: line-through; opacity: .55; }
      .mhud .done .g { color: #9fe8b0; }
      .mhud .fail .n { color: #ff8f7a; }
      .mhud .opt .g { color: #8fd3ff; }
      .mhud .tracked { border-left: 2px solid #ffd27a; padding-left: 7px; margin-bottom: 8px; }
      .mhud .tracked .dist { float: right; opacity: .7; font-variant-numeric: tabular-nums; }
      .mhud .more { opacity: .55; font-size: 11px; margin-top: 4px; }
      .mhud.compact .panel { padding: 7px 8px; }
      .mhud.compact .row .n small { display: none; }
      @media (max-width: 640px) {
        .mhud { top: 62px; left: 8px; width: min(230px, 44vw); font-size: 11.5px; }
        .mhud .panel { padding: 6px 7px; }
      }
    `;
    document.head.appendChild(this.styleEl);
    this.root = document.createElement('div');
    this.root.className = `mhud${this.compact ? ' compact' : ''}`;
    this.root.style.display = 'none';
    const panel = document.createElement('div');
    panel.className = 'panel';
    this.header = document.createElement('h4');
    this.tracked = document.createElement('div');
    this.tracked.className = 'tracked';
    this.list = document.createElement('div');
    panel.append(this.header, this.tracked, this.list);
    this.root.appendChild(panel);
    document.body.appendChild(this.root);
  }

  /**
   * V0.5.1 — the mission panel is no longer drawn. There is exactly one
   * objective indicator on screen (the HUD's tracked line); this class stays as
   * the data source for it, and the journal shows the full list.
   */
  setActive(active: boolean): void {
    this.active = active;
    this.root.style.display = 'none';
    this.dirty = true;
  }

  /** The step the HUD should show: current objective, its distance, whether done. */
  objectiveLine(): { label: string; distance: number | null; done: boolean } | null {
    const snap = this.snapshot;
    if (!snap || snap.views.length === 0) return null;
    const known = snap.views.filter((v) => v.discovered || v.status === 'completed');
    if (known.length === 0) return null;
    const tracked = this.currentView();
    if (!tracked) return null;
    const dist = this.distanceTo(tracked);
    return {
      label: tracked.stepLabel || tracked.name,
      distance: dist >= 0 ? dist : null,
      done: tracked.status === 'completed',
    };
  }

  /** Every known objective as a HUD/journal step, in tracking order. */
  objectiveSteps(): { label: string; done: boolean }[] {
    const snap = this.snapshot;
    if (!snap) return [];
    return snap.views
      .filter((v) => v.discovered || v.status === 'completed')
      .map((v) => ({ label: v.optional ? `${v.name} (optional)` : v.name, done: v.status === 'completed' }));
  }

  private currentView(): MissionView | null {
    const snap = this.snapshot;
    if (!snap) return null;
    const known = snap.views.filter((v) => v.discovered || v.status === 'completed');
    const majors = known.filter((v) => !v.optional);
    return (
      snap.views.find((v) => v.uid === this.trackedUid && v.status !== 'completed') ??
      majors.find((v) => v.status !== 'completed') ??
      known.find((v) => v.status !== 'completed') ??
      known[0] ??
      null
    );
  }

  setSnapshot(snapshot: MissionSnapshotMessage | null): void {
    this.snapshot = snapshot;
    this.dirty = true;
  }

  setPoints(points: MissionHudPoint[]): void {
    this.points = points;
    this.dirty = true;
  }

  setPlayer(x: number, z: number, level: string): void {
    this.player = { x, z, level };
    this.dirty = true;
  }

  setTracked(uid: string): void {
    this.trackedUid = uid;
    this.dirty = true;
  }

  trackedUidValue(): string {
    return this.trackedUid;
  }

  private distanceTo(view: MissionView): number {
    const point = this.points.find((p) => p.uid === view.uid);
    if (!point) return -1;
    if (point.level !== this.player.level) return -1;
    return Math.hypot(point.x - this.player.x, point.z - this.player.z);
  }

  update(_dt: number): void {
    if (!this.active || !this.dirty) return;
    this.dirty = false;
    const snap = this.snapshot;
    if (!snap || snap.views.length === 0) {
      this.header.textContent = 'Objectives';
      this.tracked.innerHTML = '';
      this.list.innerHTML = '<div class="more">No objectives tonight.</div>';
      return;
    }
    const known = snap.views.filter((v) => v.discovered || v.status === 'completed');
    if (known.length === 0) {
      this.header.innerHTML = `<span>Objectives</span><span>${snap.counts.major} + ${snap.counts.optional}</span>`;
      this.tracked.innerHTML = '';
      this.list.innerHTML = `<div class="more">${snap.counts.major} major objective${
        snap.counts.major === 1 ? '' : 's'
      } tonight — explore the school to reveal them.</div>`;
      return;
    }
    const discovered = snap.views.filter((v) => v.discovered || v.status === 'completed');
    const majors = discovered.filter((v) => !v.optional);
    const done = discovered.filter((v) => v.status === 'completed').length;
    this.header.innerHTML = `<span>Objectives</span><span>${done}/${discovered.length}</span>`;

    const tracked =
      snap.views.find((v) => v.uid === this.trackedUid && v.status !== 'completed') ??
      majors.find((v) => v.status !== 'completed') ??
      discovered.find((v) => v.status !== 'completed') ??
      snap.views[0];

    this.tracked.innerHTML = '';
    if (tracked) {
      const row = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'n';
      title.textContent = `${CATEGORY_GLYPH[tracked.category] ?? '•'} ${tracked.name}`;
      const sub = document.createElement('small');
      sub.className = 'dist';
      const dist = this.distanceTo(tracked);
      sub.textContent = dist >= 0 ? `${Math.round(dist)} m` : tracked.optional ? 'optional' : '';
      title.appendChild(sub);
      const step = document.createElement('div');
      step.style.opacity = '0.72';
      step.style.fontSize = '11.5px';
      step.textContent = `${tracked.stepLabel || STATUS_LABEL[tracked.status] || ''}${tracked.hint ? ` · ${tracked.hint}` : ''}`;
      const bar = document.createElement('div');
      bar.className = 'bar';
      const fill = document.createElement('i');
      fill.style.width = `${Math.round(Math.min(1, tracked.progress) * 100)}%`;
      bar.appendChild(fill);
      row.append(title, step, bar);
      this.tracked.appendChild(row);
    }

    this.list.innerHTML = '';
    const others = discovered.filter((v) => v.uid !== tracked?.uid);
    for (const view of others.slice(0, 6)) {
      const row = document.createElement('div');
      row.className = `row${view.optional ? ' opt' : ''}${view.status === 'completed' ? ' done' : ''}${view.failed ? ' fail' : ''}`;
      const glyph = document.createElement('span');
      glyph.className = 'g';
      glyph.textContent = view.status === 'completed' ? '✓' : CATEGORY_GLYPH[view.category] ?? '•';
      const name = document.createElement('span');
      name.className = 'n';
      name.textContent = view.name;
      const small = document.createElement('small');
      small.textContent =
        view.status === 'completed' ? 'complete' : view.failed ? 'failed — recoverable' : view.stepLabel || STATUS_LABEL[view.status] || '';
      name.appendChild(small);
      row.append(glyph, name);
      this.list.appendChild(row);
    }
    if (others.length > 6) {
      const more = document.createElement('div');
      more.className = 'more';
      more.textContent = `+${others.length - 6} more — press M`;
      this.list.appendChild(more);
    }
  }

  dispose(): void {
    this.root.remove();
    this.styleEl.remove();
  }
}
