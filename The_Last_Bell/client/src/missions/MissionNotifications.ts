/**
 * V0.5 — mission notifications.
 *
 * A tiny toast queue for objective events (discovered / step done / completed /
 * failed) plus the *symbol quick-messages* used by the cooperative puzzles, so a
 * team without voice chat can still solve a split console.
 */
import { SYMBOL_LABELS, type SymbolShape } from '../../../shared/puzzles/PuzzleTypes.js';

export type MissionNoticeKind = 'mission' | 'step' | 'puzzle' | 'fail' | 'symbol';

interface Toast {
  el: HTMLDivElement;
  life: number;
  ttl: number;
}

const KIND_COLOR: Record<MissionNoticeKind, string> = {
  mission: '#ffd27a',
  step: '#9fe8b0',
  puzzle: '#8fd3ff',
  fail: '#ff8f7a',
  symbol: '#d7c7ff',
};

export class MissionNotifications {
  private styleEl: HTMLStyleElement;
  private root: HTMLDivElement;
  private toasts: Toast[] = [];
  private active = false;
  private reduced: boolean;

  constructor(opts: { reduced?: boolean } = {}) {
    this.reduced = opts.reduced ?? false;
    this.styleEl = document.createElement('style');
    this.styleEl.textContent = `
      .mnotice-root { position: fixed; right: 14px; top: 96px; display: flex; flex-direction: column;
        gap: 6px; z-index: 40; pointer-events: none; max-width: min(340px, 62vw); }
      .mnotice { padding: 7px 11px; border-radius: 8px; font: 13px/1.35 system-ui, sans-serif;
        background: rgba(10,12,16,.82); border-left: 3px solid #ffd27a; color: #f2efe6;
        box-shadow: 0 6px 18px rgba(0,0,0,.45); opacity: 0; transform: translateX(10px);
        transition: opacity .18s ease, transform .18s ease; }
      .mnotice.show { opacity: 1; transform: translateX(0); }
      .mnotice .k { display: block; font-size: 10px; letter-spacing: .12em; text-transform: uppercase;
        opacity: .75; margin-bottom: 2px; }
      @media (max-width: 620px) {
        .mnotice-root { top: 74px; right: 8px; max-width: 70vw; }
        .mnotice { font-size: 12px; padding: 6px 9px; }
      }
      .mnotice-root.reduced .mnotice { transition: none; }
    `;
    document.head.appendChild(this.styleEl);
    this.root = document.createElement('div');
    this.root.className = 'mnotice-root';
    if (this.reduced) this.root.classList.add('reduced');
    this.root.style.display = 'none';
    document.body.appendChild(this.root);
  }

  setActive(active: boolean): void {
    this.active = active;
    this.root.style.display = active ? 'flex' : 'none';
    if (!active) this.clear();
  }

  clear(): void {
    for (const toast of this.toasts) toast.el.remove();
    this.toasts = [];
  }

  /** Show a toast. `kind` drives the colour and the little label. */
  push(text: string, kind: MissionNoticeKind = 'mission', ttl = 4.5): void {
    if (!this.active || !text) return;
    const el = document.createElement('div');
    el.className = 'mnotice';
    el.style.borderLeftColor = KIND_COLOR[kind];
    const label = document.createElement('span');
    label.className = 'k';
    label.textContent =
      kind === 'mission' ? 'Objective' : kind === 'step' ? 'Step complete' : kind === 'puzzle' ? 'Mechanism' : kind === 'fail' ? 'Failed' : 'Symbol';
    const body = document.createElement('span');
    body.textContent = text;
    el.append(label, body);
    this.root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    this.toasts.push({ el, life: 0, ttl });
    while (this.toasts.length > 5) {
      const old = this.toasts.shift();
      old?.el.remove();
    }
  }

  /** Cooperative quick message: "the third symbol is a bell". */
  pushSymbol(index: number, symbol: SymbolShape): void {
    if (!this.active) return;
    this.push(`${index + 1}. ${SYMBOL_LABELS[symbol]}`, 'symbol', 5.5);
  }

  update(dt: number): void {
    if (!this.active) return;
    for (const toast of this.toasts) {
      toast.life += dt;
      if (toast.life > toast.ttl - 0.4) toast.el.classList.remove('show');
    }
    const expired = this.toasts.filter((t) => t.life > t.ttl);
    if (expired.length) {
      for (const t of expired) t.el.remove();
      this.toasts = this.toasts.filter((t) => t.life <= t.ttl);
    }
  }

  dispose(): void {
    this.clear();
    this.root.remove();
    this.styleEl.remove();
  }
}
