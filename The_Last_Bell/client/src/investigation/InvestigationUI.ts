/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * InvestigationUI — the eight tools, the shared journal, the evidence matrix,
 * the photo gallery, the sensor map and the identity vote.
 *
 * Everything shown here comes from the server: readings arrive as `toolResult`,
 * the journal as `journalState`, sensors inside that snapshot. The UI never
 * invents a clue, never grades evidence itself and never reveals a ghost the
 * server has not identified.
 */
import {
  EVIDENCE_DEFS,
  EVIDENCE_TOOLS,
  TOOL_ORDER,
  INVESTIGATION_XP,
  type EvidenceId,
  type EvidenceTool,
} from '../../../shared/ghosts/GhostEvidence.js';
import { GHOST_TYPES, GHOST_IDS, type GhostId } from '../../../shared/ghosts/GhostTypes.js';

export interface ToolResult {
  ok: boolean;
  tool?: string;
  value?: number;
  unit?: string;
  text?: string;
  evidence?: string;
  charge?: number;
  reason?: string;
}

export interface JournalEntryView {
  evidence: EvidenceId;
  ghost: GhostId;
  name: string;
  clue: string;
  tool: EvidenceTool;
  strength: 'weak' | 'confirmed';
  room: string;
  level: string;
  byId: string;
  byName: string;
  time: number;
}

export interface JournalStateView {
  entries: JournalEntryView[];
  analysis: {
    candidates: { ghost: GhostId; score: number; confirmed: number; weak: number }[];
    identified: GhostId | null;
    suspected: GhostId | null;
  };
  sensors: { id: string; room: string; level: string; battery: number; triggers: number }[];
  tools: { tool: EvidenceTool; name: string; charge: number; max: number }[];
  photos: { id: string; room: string; level: string; time: number; subject: string; evidence?: string; hash: string }[];
  known: number;
}

const EVIDENCE_LABEL: Record<string, string> = {
  ghost: 'figure',
  duplicate: 'duplicate',
  residue: 'residue',
  empty: 'nothing',
};

export class InvestigationUI {
  private styleEl: HTMLStyleElement;
  private root: HTMLDivElement;
  private readout: HTMLDivElement;
  private journalPanel: HTMLDivElement | null = null;
  private journalBody: HTMLDivElement | null = null;
  private prompt: HTMLDivElement;
  private sensorEls = new Map<string, HTMLDivElement>();
  private journal: JournalStateView | null = null;
  private open = false;
  private lastReadout = 0;
  private readoutFade = 0;
  private reduced = false;
  private onIdentify: (ghostId: GhostId) => void = () => undefined;

  constructor(private opts: { reduced: boolean; mobile: boolean }) {
    this.reduced = opts.reduced;
    this.styleEl = document.createElement('style');
    this.styleEl.textContent = `
      .inv-root { position:absolute; inset:0; pointer-events:none; z-index:50; }
      .inv-readout {
        position:absolute; left:50%; bottom:132px; transform:translateX(-50%);
        min-width:196px; padding:10px 14px; text-align:center;
        background:rgba(8,10,13,0.72); border:1px solid rgba(150,200,190,0.28);
        border-radius:6px; color:#d8e8e2; font-family:var(--font-mono,monospace);
        font-size:13px; letter-spacing:0.08em; opacity:0; transition:opacity 220ms ease;
      }
      .inv-readout.show { opacity:1; }
      .inv-readout .big { font-size:26px; letter-spacing:0.14em; display:block; margin-top:2px; }
      .inv-readout .sub { font-size:10px; opacity:0.6; text-transform:uppercase; letter-spacing:0.22em; }
      .inv-readout .lost { color:#e08a6a; }
      .inv-readout .found { color:#8fe0b8; }
      .inv-prompt {
        position:absolute; left:50%; bottom:112px; transform:translateX(-50%);
        font-size:11px; letter-spacing:0.18em; text-transform:uppercase;
        color:rgba(220,230,225,0.55); opacity:0; transition:opacity 200ms ease;
      }
      .inv-prompt.show { opacity:1; }
      .inv-journal {
        position:absolute; inset:6% 8%; max-width:900px; margin:0 auto;
        background:rgba(10,12,16,0.95); border:1px solid rgba(160,190,185,0.25);
        border-radius:10px; color:#dfe8e3; display:none; flex-direction:column;
        pointer-events:auto; overflow:hidden; font-size:13px;
      }
      .inv-journal.open { display:flex; }
      .inv-head { display:flex; align-items:center; gap:12px; padding:14px 18px;
        border-bottom:1px solid rgba(160,190,185,0.18); }
      .inv-head h2 { margin:0; font-size:14px; letter-spacing:0.24em; text-transform:uppercase; font-weight:600; }
      .inv-head .close { margin-left:auto; cursor:pointer; opacity:0.7; padding:4px 10px;
        border:1px solid rgba(160,190,185,0.3); border-radius:4px; background:none; color:inherit; }
      .inv-cols { display:grid; grid-template-columns: 1.15fr 1fr; gap:0; overflow:hidden; flex:1; }
      .inv-col { padding:14px 18px; overflow-y:auto; }
      .inv-col + .inv-col { border-left:1px solid rgba(160,190,185,0.15); }
      .inv-col h3 { margin:0 0 8px; font-size:10px; letter-spacing:0.24em; text-transform:uppercase;
        color:rgba(220,230,225,0.55); font-weight:600; }
      .inv-entry { padding:8px 0; border-bottom:1px dashed rgba(160,190,185,0.14); }
      .inv-entry .n { font-weight:600; }
      .inv-entry .c { opacity:0.72; font-size:12px; margin-top:2px; line-height:1.4; }
      .inv-entry .m { font-size:10px; opacity:0.45; letter-spacing:0.12em; text-transform:uppercase; margin-top:3px; }
      .inv-entry.confirmed .n { color:#9fe8c4; }
      .inv-entry.weak .n { color:#e6d59a; }
      .inv-tools { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
      .inv-tool { font-size:11px; padding:6px 8px; border:1px solid rgba(160,190,185,0.18);
        border-radius:4px; display:flex; justify-content:space-between; gap:6px; }
      .inv-tool .bar { width:44px; height:4px; background:rgba(255,255,255,0.12);
        border-radius:2px; align-self:center; overflow:hidden; }
      .inv-tool .bar i { display:block; height:100%; background:#7fd8c0; }
      .inv-vote { display:flex; flex-wrap:wrap; gap:6px; margin-top:6px; }
      .inv-vote button { font:inherit; font-size:11px; padding:5px 9px; cursor:pointer;
        background:rgba(255,255,255,0.05); color:#dfe8e3;
        border:1px solid rgba(160,190,185,0.25); border-radius:4px; }
      .inv-vote button:hover { background:rgba(160,220,200,0.14); }
      .inv-photos { display:grid; grid-template-columns:repeat(auto-fill,minmax(84px,1fr)); gap:8px; }
      .inv-photo { aspect-ratio:4/3; border:1px solid rgba(160,190,185,0.22); border-radius:3px;
        background:linear-gradient(160deg, #1b2028, #0c0f13); display:flex; flex-direction:column;
        align-items:center; justify-content:center; font-size:9px; letter-spacing:0.1em;
        text-transform:uppercase; color:rgba(220,230,225,0.7); text-align:center; padding:4px; }
      .inv-photo b { font-size:11px; letter-spacing:0.16em; }
      .inv-sensor-list { display:flex; flex-direction:column; gap:4px; font-size:11px; }
      .inv-sensor-list div { display:flex; justify-content:space-between; opacity:0.8; }
      @media (max-width: 820px) {
        .inv-journal { inset:2% 3%; }
        .inv-cols { grid-template-columns:1fr; }
        .inv-col + .inv-col { border-left:none; border-top:1px solid rgba(160,190,185,0.15); }
        .inv-readout { bottom:186px; }
      }
    `;
    document.head.appendChild(this.styleEl);

    const uiRoot = document.getElementById('ui-root') ?? document.body;
    this.root = document.createElement('div');
    this.root.className = 'inv-root';
    this.readout = document.createElement('div');
    this.readout.className = 'inv-readout';
    this.prompt = document.createElement('div');
    this.prompt.className = 'inv-prompt';
    this.root.append(this.readout, this.prompt);
    uiRoot.appendChild(this.root);
    this.root.style.display = 'none';
  }

  setOnIdentify(cb: (ghostId: GhostId) => void): void {
    this.onIdentify = cb;
  }

  setActive(v: boolean): void {
    this.root.style.display = v ? 'block' : 'none';
    if (!v) this.closeJournal();
  }

  setReduced(v: boolean): void {
    this.reduced = v;
  }

  /** The tools this player can use (from the journal snapshot). */
  tools(): EvidenceTool[] {
    return this.journal ? this.journal.tools.map((t) => t.tool) : [...TOOL_ORDER];
  }

  // ------------------------------------------------------------------
  // Readings
  // ------------------------------------------------------------------

  showResult(res: ToolResult, time: number): void {
    this.lastReadout = time;
    this.readoutFade = 4.5;
    if (!res.ok) {
      this.readout.innerHTML = `<span class="sub">${EVIDENCE_TOOLS[(res.tool as EvidenceTool) ?? 'emf']?.short ?? 'TOOL'}</span>
        <span class="big lost">${escapeHtml(res.reason ?? 'No reading')}</span>`;
      this.readout.classList.add('show');
      return;
    }
    const tool = res.tool as EvidenceTool;
    const def = EVIDENCE_TOOLS[tool];
    const value = typeof res.value === 'number' ? res.value : 0;
    const evidence = res.evidence ? EVIDENCE_DEFS[res.evidence as EvidenceId] : null;
    const main =
      tool === 'emf'
        ? `LV ${Math.round(value)}`
        : tool === 'thermometer'
          ? `${value.toFixed(1)}°`
          : tool === 'camera'
            ? evidence
              ? 'CAUGHT'
              : 'EMPTY'
            : tool === 'radio'
              ? value.toFixed(2)
              : tool === 'sound'
                ? `${Math.round(value)} dB`
                : res.text || '—';
    const sub = escapeHtml(res.unit || def?.short || '');
    const found = evidence
      ? `<div class="found" style="margin-top:6px;font-size:11px">${escapeHtml(evidence.name)}${evidence.strength === 'weak' ? ' (weak)' : ' (confirmed)'}</div>`
      : res.text
        ? `<div style="margin-top:6px;font-size:11px;opacity:0.7">${escapeHtml(res.text)}</div>`
        : '';
    this.readout.innerHTML = `<span class="sub">${sub}</span><span class="big">${escapeHtml(main)}</span>${found}`;
    this.readout.classList.add('show');
    if (res.charge !== undefined && this.journal) {
      const t = this.journal.tools.find((x) => x.tool === tool);
      if (t) t.charge = res.charge;
    }
  }

  setPrompt(text: string | null): void {
    if (!text) {
      this.prompt.classList.remove('show');
      return;
    }
    this.prompt.textContent = text;
    this.prompt.classList.add('show');
  }

  update(dt: number): void {
    if (this.readoutFade > 0) {
      this.readoutFade -= dt;
      if (this.readoutFade <= 0) this.readout.classList.remove('show');
    }
  }

  // ------------------------------------------------------------------
  // Journal
  // ------------------------------------------------------------------

  setJournal(state: JournalStateView): void {
    this.journal = state;
    if (this.open) this.renderJournal();
  }

  toggleJournal(): boolean {
    if (this.open) {
      this.closeJournal();
      return false;
    }
    this.openJournal();
    return true;
  }

  openJournal(): void {
    this.buildJournal();
    this.renderJournal();
    this.open = true;
    this.journalPanel?.classList.add('open');
  }

  closeJournal(): void {
    this.open = false;
    this.journalPanel?.classList.remove('open');
  }

  get isOpen(): boolean {
    return this.open;
  }

  private buildJournal(): void {
    if (this.journalPanel) return;
    const panel = document.createElement('div');
    panel.className = 'inv-journal';
    const head = document.createElement('div');
    head.className = 'inv-head';
    const title = document.createElement('h2');
    title.textContent = 'Ghost Journal';
    const hint = document.createElement('span');
    hint.style.cssText = 'font-size:10px;letter-spacing:0.16em;opacity:0.5;text-transform:uppercase';
    hint.textContent = 'shared with the team';
    const close = document.createElement('button');
    close.className = 'close';
    close.textContent = 'Close';
    close.onclick = () => this.closeJournal();
    head.append(title, hint, close);
    const cols = document.createElement('div');
    cols.className = 'inv-cols';
    const left = document.createElement('div');
    left.className = 'inv-col';
    const right = document.createElement('div');
    right.className = 'inv-col';
    cols.append(left, right);
    this.journalBody = left;
    panel.append(head, cols);
    (this.rightCol = right);
    this.journalPanel = panel;
    this.root.appendChild(panel);
  }

  private rightCol: HTMLDivElement | null = null;

  private renderJournal(): void {
    const j = this.journal;
    const body = this.journalBody;
    const right = this.rightCol;
    if (!j || !body || !right) return;

    body.innerHTML = '';
    const h = document.createElement('h3');
    h.textContent = `Evidence — ${j.known} of ${Object.keys(EVIDENCE_DEFS).length} clues`;
    body.appendChild(h);
    if (j.entries.length === 0) {
      const p = document.createElement('div');
      p.style.cssText = 'opacity:0.55;font-size:12px;line-height:1.5';
      p.textContent = 'Nothing recorded yet. Use a tool on the building — the reader, the thermometer, the radio, the torch, the camera.';
      body.appendChild(p);
    }
    for (const e of j.entries) {
      const row = document.createElement('div');
      row.className = `inv-entry ${e.strength}`;
      row.innerHTML = `<div class="n">${escapeHtml(e.name)}</div>
        <div class="c">${escapeHtml(e.clue)}</div>
        <div class="m">${escapeHtml(e.room || e.level)} · ${escapeHtml(e.byName)} · ${e.strength}</div>`;
      body.appendChild(row);
    }

    right.innerHTML = '';
    // Suspect / identified
    const ah = document.createElement('h3');
    ah.textContent = j.analysis.identified ? 'Identified' : j.analysis.suspected ? 'Prime suspect' : 'Unidentified';
    right.appendChild(ah);
    const suspect = document.createElement('div');
    suspect.style.cssText = 'font-size:15px;font-weight:600;margin-bottom:4px';
    const id = j.analysis.identified ?? j.analysis.suspected;
    suspect.textContent = id ? GHOST_TYPES[id].name : 'Unknown presence';
    right.appendChild(suspect);
    if (j.analysis.identified) {
      const desc = document.createElement('div');
      desc.style.cssText = 'font-size:12px;opacity:0.72;line-height:1.45;margin-bottom:10px';
      desc.textContent = `${GHOST_TYPES[j.analysis.identified].warning.name} — ${GHOST_TYPES[j.analysis.identified].epithet}. ${GHOST_TYPES[j.analysis.identified].warning.cue}`;
      right.appendChild(desc);
    } else {
      const note = document.createElement('div');
      note.style.cssText = 'font-size:11px;opacity:0.55;line-height:1.45;margin-bottom:10px';
      note.textContent = j.analysis.suspected
        ? 'One more confirmed clue would settle it. A weak clue alone is never enough.'
        : 'Two confirmed clues are needed. Warn the team before you commit to a guess.';
      right.appendChild(note);
    }

    // Vote
    const vh = document.createElement('h3');
    vh.textContent = 'Vote';
    right.appendChild(vh);
    const vote = document.createElement('div');
    vote.className = 'inv-vote';
    for (const g of GHOST_IDS) {
      const b = document.createElement('button');
      b.textContent = GHOST_TYPES[g].name;
      b.onclick = () => this.onIdentify(g);
      vote.appendChild(b);
    }
    right.appendChild(vote);

    // Tools
    const th = document.createElement('h3');
    th.style.marginTop = '14px';
    th.textContent = 'Tools';
    right.appendChild(th);
    const tools = document.createElement('div');
    tools.className = 'inv-tools';
    for (const t of j.tools) {
      const def = EVIDENCE_TOOLS[t.tool];
      const cell = document.createElement('div');
      cell.className = 'inv-tool';
      const pct = t.max > 0 ? Math.round((t.charge / t.max) * 100) : 0;
      cell.innerHTML = `<span>${escapeHtml(def?.short ?? t.tool)}</span>
        <span class="bar"><i style="width:${pct}%"></i></span>`;
      cell.title = def?.description ?? '';
      tools.appendChild(cell);
    }
    right.appendChild(tools);

    // Photos
    const ph = document.createElement('h3');
    ph.style.marginTop = '14px';
    ph.textContent = `Gallery — ${j.photos.length}`;
    right.appendChild(ph);
    const gallery = document.createElement('div');
    gallery.className = 'inv-photos';
    for (const p of j.photos.slice(-8)) {
      const cell = document.createElement('div');
      cell.className = 'inv-photo';
      cell.innerHTML = `<b>${escapeHtml(EVIDENCE_LABEL[p.subject] ?? p.subject)}</b>${
        p.evidence ? `<span>${escapeHtml(EVIDENCE_DEFS[p.evidence as EvidenceId]?.name ?? '')}</span>` : ''
      }<span>${escapeHtml(p.room || p.level)}</span>`;
      gallery.appendChild(cell);
    }
    if (j.photos.length === 0) {
      const none = document.createElement('div');
      none.style.cssText = 'font-size:11px;opacity:0.5';
      none.textContent = 'No photographs yet.';
      gallery.appendChild(none);
    }
    right.appendChild(gallery);

    // Sensors
    const sh = document.createElement('h3');
    sh.style.marginTop = '14px';
    sh.textContent = `Motion sensors — ${j.sensors.length}`;
    right.appendChild(sh);
    const list = document.createElement('div');
    list.className = 'inv-sensor-list';
    for (const s of j.sensors) {
      const row = document.createElement('div');
      row.innerHTML = `<span>${escapeHtml(s.room || s.level)}</span><span>${Math.round(s.battery)}% · ${s.triggers} hits</span>`;
      list.appendChild(row);
    }
    if (j.sensors.length === 0) {
      const none = document.createElement('div');
      none.style.cssText = 'font-size:11px;opacity:0.5';
      none.textContent = 'No sensors placed.';
      list.appendChild(none);
    }
    right.appendChild(list);
  }

  /** Place/refresh the minimap sensor pips. Positions are not sent for sensors,
   *  so this only ever surfaces a trigger pulse, never a live ghost position. */
  pulseSensor(sensorId: string): void {
    const el = this.sensorEls.get(sensorId);
    if (!el) return;
    el.classList.add('hit');
    window.setTimeout(() => el.classList.remove('hit'), 1200);
  }

  /** XP table, surfaced in the results screen. */
  xpTable(): { label: string; xp: number }[] {
    return [
      { label: 'Weak clue', xp: INVESTIGATION_XP.minorClue },
      { label: 'Confirmed clue', xp: INVESTIGATION_XP.confirmedEvidence },
      { label: 'Correct identification', xp: INVESTIGATION_XP.correctIdentification },
      { label: 'Photograph of the ghost', xp: INVESTIGATION_XP.photograph },
      { label: 'Helping a teammate', xp: INVESTIGATION_XP.teammateHelp },
      { label: 'Investigate and escape', xp: INVESTIGATION_XP.investigateAndEscape },
    ];
  }

  dispose(): void {
    this.root.remove();
    this.styleEl.remove();
    this.sensorEls.clear();
  }
}

function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
