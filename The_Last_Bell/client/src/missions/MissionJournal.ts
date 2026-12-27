/**
 * V0.5 — the mission journal (press M).
 *
 * Every objective the team has discovered, with its steps, where each step is,
 * the clues the team has actually earned, the alternative completion path and
 * the recovery rule if it fails. The text comes from the server (`missionDetail`);
 * this file decides nothing but layout.
 */
import type { MissionDetail, MissionSnapshotMessage, MissionView } from '../../../shared/missions/MissionTypes.js';

const STATUS_TEXT: Record<string, string> = {
  available: 'available',
  discovered: 'discovered',
  active: 'started',
  inProgress: 'in progress',
  interrupted: 'interrupted',
  recoverable: 'recoverable',
  completed: 'COMPLETE',
  failed: 'FAILED',
  locked: 'locked',
  unavailable: 'hidden',
};

export class MissionJournal {
  private styleEl: HTMLStyleElement;
  private root: HTMLDivElement;
  private listEl: HTMLDivElement;
  private detailEl: HTMLDivElement;
  private snapshot: MissionSnapshotMessage | null = null;
  private detail: MissionDetail | null = null;
  private selected = '';
  private open = false;
  private onRequestDetail: (uid: string) => void = () => undefined;
  private onOpenPuzzle: (uid: string, stepId: string) => void = () => undefined;
  private onTrack: (uid: string) => void = () => undefined;

  constructor() {
    this.styleEl = document.createElement('style');
    this.styleEl.textContent = `
      .mj-wrap { position: fixed; inset: 0; z-index: 58; display: none; align-items: center;
        justify-content: center; background: rgba(4,5,8,.72); padding: 12px; }
      .mj-wrap.open { display: flex; }
      /* V0.5.1 — centred panel, at most 800 px wide and 72 % of the viewport
         height, with the mechanism (steps) taking the larger share. */
      .mj { width: min(800px, 94vw); max-height: 72vh; display: grid; grid-template-columns: minmax(190px, 34%) 1fr;
        background: linear-gradient(180deg,#14171d,#0d1015); border: 1px solid rgba(255,210,122,.22);
        border-radius: 14px; overflow: hidden; color: #ece7db; font: 14px/1.5 system-ui, sans-serif;
        box-shadow: 0 24px 70px rgba(0,0,0,.6); }
      .mj .side { border-right: 1px solid rgba(255,255,255,.08); overflow: auto; padding: 12px; }
      .mj .side h3 { margin: 0 0 10px; font-size: 11px; letter-spacing: .16em; text-transform: uppercase; color: #ffd27a; }
      .mj .item { width: 100%; text-align: left; background: #1a1f27; color: inherit; border: 1px solid rgba(255,255,255,.1);
        border-radius: 9px; padding: 8px 9px; margin-bottom: 6px; cursor: pointer; font: inherit; }
      .mj .item.sel { border-color: rgba(255,210,122,.6); background: #221d15; }
      .mj .item small { display: block; opacity: .65; font-size: 11.5px; }
      .mj .item .tag { float: right; font-size: 10px; letter-spacing: .1em; text-transform: uppercase; opacity: .7; }
      .mj .main { overflow: auto; padding: 16px 18px; }
      .mj h2 { margin: 0; font-size: 19px; letter-spacing: .01em; }
      .mj .meta { opacity: .68; font-size: 12px; margin: 4px 0 12px; }
      .mj .brief { font-size: 13.5px; opacity: .92; margin-bottom: 12px; }
      .mj h4 { margin: 14px 0 6px; font-size: 10px; letter-spacing: .16em; text-transform: uppercase; color: #ffd27a; }
      .mj ol { margin: 0; padding-left: 20px; }
      .mj li { margin: 5px 0; font-size: 13px; }
      .mj li.done { opacity: .55; text-decoration: line-through; }
      .mj .where { opacity: .6; font-size: 11.5px; }
      .mj .bar { height: 4px; border-radius: 2px; background: rgba(255,255,255,.12); margin: 8px 0 4px; }
      .mj .bar i { display: block; height: 4px; border-radius: 2px; background: #ffd27a; }
      .mj .clue { background: #1a1f27; border-left: 2px solid #8fd3ff; border-radius: 6px; padding: 6px 9px; margin: 5px 0; font-size: 12.5px; }
      .mj .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
      .mj button { font: inherit; color: inherit; background: #1d222b; border: 1px solid rgba(255,255,255,.14);
        border-radius: 9px; padding: 8px 12px; cursor: pointer; }
      .mj button.primary { background: #2a2114; border-color: rgba(255,210,122,.5); color: #ffd27a; }
      .mj .empty { opacity: .6; font-size: 13px; }
      .mj .close-x {
        position: absolute; top: 8px; right: 8px; z-index: 3;
        width: 44px; height: 44px; border-radius: 50%;
        background: rgba(10, 14, 19, .86); color: #e8e4da;
        border: 1px solid rgba(217, 213, 202, .35); font-size: 16px; cursor: pointer;
      }
      .mj .close-x:hover { background: rgba(140, 23, 27, .9); }
      .mj { position: relative; }
      @media (max-width: 720px) {
        .mj { grid-template-columns: 1fr; grid-template-rows: auto 1fr; width: min(640px, 94vw); max-height: 82vh; }
        .mj .side { border-right: none; border-bottom: 1px solid rgba(255,255,255,.08); max-height: 30vh; }
        .mj .main { padding: 12px; }
      }
      /* Secondary detail is quiet by default: the mechanism leads. */
      .mj .opt-head { opacity: .55; }
      /* V0.5.2 — minimal checklist view. */
      .mj .head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
      .mj .head h2 { margin: 0; font-size: 18px; letter-spacing: .04em; }
      .mj .progress { font-size: 13px; opacity: .8; font-variant-numeric: tabular-nums; }
      .mj .where-line { margin: 6px 0 10px; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; opacity: .62; }
      .mj ol.check { list-style: none; margin: 0 0 12px; padding: 0; }
      .mj ol.check li {
        padding: 7px 0 7px 26px; position: relative; font-size: 14px;
        border-bottom: 1px solid rgba(255,255,255,.05); cursor: pointer;
      }
      .mj ol.check li::before {
        content: ''; position: absolute; left: 2px; top: 9px;
        width: 12px; height: 12px; border: 1.5px solid rgba(217,213,202,.5); border-radius: 2px;
      }
      .mj ol.check li.done { opacity: .45; text-decoration: line-through; cursor: default; }
      .mj ol.check li.done::before { content: '✓'; font-size: 12px; border-color: transparent; left: 1px; top: 4px; }
      .mj .areas {
        margin-top: 8px; padding: 6px 10px; font-size: 12px; border-radius: 4px;
        background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.12); color: #d9d5ca;
      }
      .mj .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
      .mj .row button { min-height: 40px; padding: 0 16px; font-size: 12px; letter-spacing: .08em; }
      .mj .info-row { display: flex; gap: 8px; margin-top: 8px; }
      .mj .icon-info {
        width: 34px; height: 34px; border-radius: 50%; font-size: 13px; font-style: italic;
        background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.16); color: #d9d5ca;
      }
      .mj .clues { margin: 6px 0 10px; }
      .mj .clue.dim { opacity: .5; }
    `;
    document.head.appendChild(this.styleEl);
    this.root = document.createElement('div');
    this.root.className = 'mj-wrap';
    const panel = document.createElement('div');
    panel.className = 'mj';
    this.listEl = document.createElement('div');
    this.listEl.className = 'side';
    this.detailEl = document.createElement('div');
    this.detailEl.className = 'main';
    // V0.5.1 — one panel-level close button, always visible (previously the
    // only ✕ lived inside the detail view, so the list had no visible close).
    const closeAll = document.createElement('button');
    closeAll.type = 'button';
    closeAll.className = 'close-x';
    closeAll.textContent = '✕';
    closeAll.setAttribute('aria-label', 'Close journal');
    closeAll.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });
    panel.append(this.listEl, this.detailEl, closeAll);
    this.root.appendChild(panel);
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
  }

  setOnRequestDetail(cb: (uid: string) => void): void {
    this.onRequestDetail = cb;
  }

  setOnOpenPuzzle(cb: (uid: string, stepId: string) => void): void {
    this.onOpenPuzzle = cb;
  }

  setOnTrack(cb: (uid: string) => void): void {
    this.onTrack = cb;
  }

  isOpen(): boolean {
    return this.open;
  }

  setSnapshot(snapshot: MissionSnapshotMessage | null): void {
    this.snapshot = snapshot;
    if (this.open) this.renderList();
  }

  setDetail(detail: MissionDetail): void {
    if (this.detail && this.detail.uid === detail.uid) this.detail = detail;
    else this.detail = detail;
    this.selected = detail.uid;
    if (this.open) this.render();
  }

  toggle(): boolean {
    if (this.open) {
      this.close();
      return false;
    }
    this.openWith();
    return true;
  }

  openWith(uid?: string): void {
    this.open = true;
    this.root.classList.add('open');
    const first =
      uid ??
      this.snapshot?.views.find((v) => v.discovered && !v.optional && v.status !== 'completed')?.uid ??
      this.snapshot?.views.find((v) => v.discovered)?.uid ??
      '';
    if (first) {
      this.selected = first;
      this.onRequestDetail(first);
    }
    this.render();
  }

  close(): void {
    this.open = false;
    this.root.classList.remove('open');
  }

  handleKey(e: KeyboardEvent): boolean {
    if (!this.open) return false;
    if (e.code === 'Escape' || e.code === 'KeyM') {
      e.preventDefault();
      this.close();
      return true;
    }
    return false;
  }

  private renderList(): void {
    this.listEl.innerHTML = '';
    const title = document.createElement('h3');
    title.textContent = 'Objectives';
    this.listEl.appendChild(title);
    const views = (this.snapshot?.views ?? []).filter((v) => v.discovered || v.status === 'completed');
    if (views.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Nothing discovered yet. Explore the building.';
      this.listEl.appendChild(empty);
      return;
    }
    for (const view of views) this.listEl.appendChild(this.itemFor(view));
  }

  private itemFor(view: MissionView): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `item${view.uid === this.selected ? ' sel' : ''}`;
    // V0.5.1 — the list is an icon, a name and the current step. No categories,
    // no "discovered", no internal ids.
    const mark = view.status === 'completed' ? '✓' : view.failed ? '!' : view.optional ? '·' : '◆';
    const step = view.status === 'completed' ? 'Done' : view.stepLabel || '';
    b.innerHTML = `<span class="tag">${mark}</span>${view.name}<small>${step}</small>`;
    b.addEventListener('click', () => {
      this.selected = view.uid;
      this.detail = null;
      this.onRequestDetail(view.uid);
      this.render();
    });
    return b;
  }

  /**
   * V0.5.2 — the default view is a checklist and nothing else: title, progress,
   * the steps as plain lines, the current location, TRACK / CLUES / BACK. The
   * story paragraph and the hint are behind ⓘ and ?, because nobody reads
   * paragraphs while something is walking the corridor.
   */
  private render(): void {
    this.renderList();
    this.detailEl.innerHTML = '';
    if (!this.detail) {
      const hint = document.createElement('div');
      hint.className = 'empty';
      hint.textContent = 'Select an objective.';
      this.detailEl.appendChild(hint);
      return;
    }
    const d = this.detail;
    const currentStep = d.steps.find((step) => !step.done);
    const doneCount = d.steps.filter((s) => s.done).length;

    const head = document.createElement('div');
    head.className = 'head';
    const h2 = document.createElement('h2');
    h2.textContent = d.name.toUpperCase();
    const progress = document.createElement('div');
    progress.className = 'progress';
    progress.textContent = `${doneCount}/${d.steps.length}`;
    head.append(h2, progress);

    const where = document.createElement('div');
    where.className = 'where-line';
    where.textContent = currentStep?.where ?? '';

    const ol = document.createElement('ol');
    ol.className = 'check';
    for (const step of d.steps) {
      const li = document.createElement('li');
      li.className = step.done ? 'done' : '';
      li.textContent = step.label;
      if (!step.done) li.addEventListener('click', () => this.onOpenPuzzle(d.uid, step.id));
      ol.appendChild(li);
    }
    const areas = new Set(d.steps.filter((s) => !s.done && s.where).map((s) => s.where));
    if (areas.size > 1) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'areas';
      more.textContent = `${areas.size} search areas`;
      more.addEventListener('click', () => {
        more.textContent = Array.from(areas).join(' · ');
        more.disabled = true;
      });
      ol.appendChild(more);
    }

    const clueBox = document.createElement('div');
    clueBox.className = 'clues';
    clueBox.style.display = 'none';
    if (d.clues.length === 0) {
      const el = document.createElement('div');
      el.className = 'clue dim';
      el.textContent = 'No clues yet.';
      clueBox.appendChild(el);
    }
    for (const clue of d.clues) {
      const el = document.createElement('div');
      el.className = 'clue';
      el.textContent = clue.text;
      clueBox.appendChild(el);
    }

    const row = document.createElement('div');
    row.className = 'row';
    const track = document.createElement('button');
    track.type = 'button';
    track.className = 'primary';
    track.textContent = 'TRACK';
    track.addEventListener('click', () => {
      this.onTrack(d.uid);
      track.textContent = 'TRACKING';
    });
    const clues = document.createElement('button');
    clues.type = 'button';
    clues.textContent = `CLUES${d.clues.length ? ` ${d.clues.length}` : ''}`;
    clues.addEventListener('click', () => {
      clueBox.style.display = clueBox.style.display === 'none' ? 'block' : 'none';
    });
    const back = document.createElement('button');
    back.type = 'button';
    back.textContent = 'BACK';
    back.addEventListener('click', () => {
      this.detail = null;
      this.render();
    });
    row.append(track, clues, back);

    const infoRow = document.createElement('div');
    infoRow.className = 'info-row';
    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.className = 'icon-info';
    infoBtn.textContent = 'i';
    infoBtn.setAttribute('aria-label', 'Mission story');
    const hintBtn = document.createElement('button');
    hintBtn.type = 'button';
    hintBtn.className = 'icon-info';
    hintBtn.textContent = '?';
    hintBtn.setAttribute('aria-label', 'Hint');
    const infoBox = document.createElement('div');
    infoBox.className = 'brief';
    infoBox.style.display = 'none';
    infoBox.textContent = d.brief;
    const hintBox = document.createElement('div');
    hintBox.className = 'brief';
    hintBox.style.display = 'none';
    hintBox.textContent = currentStep?.detail || d.instructions[0] || d.alternative || 'Follow the checklist.';
    infoBtn.addEventListener('click', () => {
      infoBox.style.display = infoBox.style.display === 'none' ? 'block' : 'none';
    });
    hintBtn.addEventListener('click', () => {
      hintBox.style.display = hintBox.style.display === 'none' ? 'block' : 'none';
    });
    infoRow.append(infoBtn, hintBtn);

    this.detailEl.append(head, where, ol, clueBox, row, infoRow, infoBox, hintBox);
  }

  dispose(): void {
    this.root.remove();
    this.styleEl.remove();
  }
}
