import {dawnClock} from '../../../shared/dawn.js';
/**
 * In-game HUD: crosshair + context prompt, hold progress, objectives,
 * stamina/battery bars, inventory slots, room label + timer, message
 * feed, subtitles with direction hints, damage vignette, hiding overlay,
 * countdowns/banners, spectate switcher, downed indicator and world-space
 * ping markers.
 */
import { PLAYER, INVENTORY_SLOTS, ITEM_NAMES, ItemType, QUICK_PHRASES } from '../../../shared/constants.js';
import type { GameSettings } from '../../../shared/configuration.js';
import { formatTime } from './UI.js';

/**
 * V0.5.1 — vector item glyphs. Everything is inline SVG (no downloads, no emoji
 * font dependency), so the slots look identical on every device and stay crisp
 * at 38-52 px.
 */
const ICON_PATHS: Record<number, string> = {
  100:'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="5"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  101:'<path d="M5 21V8l6-5h7v18zM9 11l6 7m0-7-6 7M5 6 3 4"/>',
  102:'<rect x="5" y="5" width="14" height="14"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M9 12h6"/>',
  103:'<ellipse cx="12" cy="12" rx="6" ry="10" transform="rotate(40 12 12)"/>',
  104:'<path d="M2 9h4V6h11v3h4v9H6v-3H2zM9 3h5"/>',
  [ItemType.CROWBAR]: '<path d="M4 20 17 7q5-6-1-5-2 0-4 3M3 21l4-2"/>',
  [ItemType.FUSE]:
    '<rect x="9" y="3" width="6" height="18" rx="1.6"/><path d="M6 7h12M6 17h12"/>',
  [ItemType.GATE_KEY]:
    '<circle cx="8" cy="8" r="3.4"/><path d="M10.4 10.4 19 19M15 15l-2 2M18 18l-2 2"/>',
  [ItemType.BATTERY]:
    '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M10 4V2h4v2M12 8v9M9.5 12.5h5"/>',
  [ItemType.MEDKIT]: '<rect x="4" y="6" width="16" height="13" rx="2"/><path d="M12 10v6M9 13h6"/>',
  [ItemType.FLASH]: '<path d="M9 3h6v4l-1.5 2v12h-3V9L9 7z"/><path d="M10.5 6h3"/>',
  [ItemType.CHALK]: '<rect x="5" y="9" width="14" height="6" rx="1.4"/><path d="M8 9V6h8v3"/>',
  [ItemType.DISTRACTOR]: '<circle cx="12" cy="12" r="7"/><path d="M12 5v14M5 12h14"/>',
  [ItemType.ACCESS_CARD]: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 11h18M7 15h4"/>',
  [ItemType.BUS_KEY]: '<circle cx="8" cy="8" r="3.2"/><path d="M10.2 10.2 19 19M15 15l-2 2"/>',
};

function iconSvg(type: number): string {
  const path = ICON_PATHS[type];
  if (!path) return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/></svg>';
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
}

/** Ambient lines that V0.5.1 hides unless environment captions are enabled. */
const AMBIENT_NOISE = [/^distant thunder/i, /^distant rain/i, /^the wind/i, /^the building settles/i];

export type NotifyKind = 'info' | 'warn' | 'critical';

const NOTIFY_PRIORITY: Record<NotifyKind, number> = { info: 0, warn: 1, critical: 2 };

export class Hud {
  root: HTMLDivElement;
  private settings: GameSettings;

  private crosshair!: HTMLDivElement;
  private promptEl!: HTMLDivElement;
  private holdBar!: HTMLDivElement;
  private holdFill!: HTMLDivElement;
  private objEl!: HTMLDivElement;
  private objSteps!: HTMLDivElement;
  private squadEl!: HTMLDivElement;
  private squadRoleEl!: HTMLSpanElement;
  private squadTaskEl!: HTMLSpanElement;
  private squadTeamEl!: HTMLDivElement;
  private squadSignature = '';
  private squadTeamSignature = '';
  private staminaFill!: HTMLDivElement;
  private batteryFill!: HTMLDivElement;
  private staminaPct!: HTMLSpanElement;
  private batteryPct!: HTMLSpanElement;
  private invEl!: HTMLDivElement;
  private invSlots: HTMLDivElement[] = [];
  private roomNameEl!: HTMLDivElement;
  private timerEl!: HTMLDivElement;
  private feedEl!: HTMLDivElement;
  private subsEl!: HTMLDivElement;
  private vignette!: HTMLDivElement;
  private flashEl!: HTMLDivElement;
  private hideBars!: HTMLDivElement;
  private countdownEl!: HTMLDivElement;
  private bannerEl!: HTMLDivElement;
  private spectateEl!: HTMLDivElement;
  private downedEl!: HTMLDivElement;
  private quickPanel!: HTMLDivElement;
  private objPanel!: HTMLDivElement;
  private chatPanel!: HTMLDivElement;
  private chatLog!: HTMLDivElement;
  private chatInput!: HTMLInputElement;
  private pingLayer!: HTMLDivElement;
  private hurtLevel = 0;
  // V0.5.1 — one prioritized notification manager.
  private notifyQueue: { text: string; kind: NotifyKind; ttl: number }[] = [];
  private notifyActive: { text: string; kind: NotifyKind; ttl: number; left: number } | null = null;
  private notifyEl!: HTMLDivElement;
  private lastNotify = { text: '', at: 0 };
  private fearEl!: HTMLDivElement;
  private roomFade = 0;
  private objectiveCue = '';
  private flashLevel = 0;
  private bannerTimer = 0;
  private onSlotTap: (i: number) => void;
  private onQuickSend: (i: number) => void;
  private onChatSend: (text: string) => void;
  private onSpectateNext: () => void;

  constructor(
    parent: HTMLElement,
    settings: GameSettings,
    cb: {
      onSlotTap: (i: number) => void;
      onQuickSend: (i: number) => void;
      onChatSend: (text: string) => void;
      onSpectateNext: () => void;
    },
  ) {
    this.settings = settings;
    this.onSlotTap = cb.onSlotTap;
    this.onQuickSend = cb.onQuickSend;
    this.onChatSend = cb.onChatSend;
    this.onSpectateNext = cb.onSpectateNext;
    this.root = document.createElement('div');
    this.root.id = 'hud';
    this.root.className = 'hud-root';
    this.root.style.display = 'none';
    this.build();
    this.applySettings(settings);
    parent.appendChild(this.root);
  }

  private build(): void {
    const el = (cls: string, parent: HTMLElement = this.root): HTMLDivElement => {
      const d = document.createElement('div');
      d.className = cls;
      parent.appendChild(d);
      return d;
    };
    this.vignette = el('hud-vignette');
    this.hideBars = el('hud-hidebars');
    this.flashEl = el('hud-flash');
    this.crosshair = el('hud-crosshair');
    this.promptEl = el('hud-prompt');
    this.promptEl.style.display = 'none';
    this.holdBar = el('hud-holdbar');
    this.holdBar.style.display = 'none';
    this.holdFill = el('fill', this.holdBar);

    // V0.5.1 — the HUD carries exactly one objective line: the tracked step.
    this.objEl = el('hud-obj');
    this.objEl.innerHTML =
      '<div class="obj-line"><span class="obj-mark">◇</span><span class="obj-text">Escape the school</span><span class="obj-dist"></span></div>';
    this.objEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.openObjectives();
    });
    this.objSteps = el('obj-steps', this.objEl);
    this.objSteps.style.display = 'none';
    // A separate personal line keeps the shared objective readable while making
    // it obvious what this particular survivor should do next.
    this.squadEl = el('hud-squad', this.objEl);
    this.squadEl.style.display = 'none';
    this.squadRoleEl = document.createElement('span');
    this.squadRoleEl.className = 'squad-role';
    this.squadTaskEl = document.createElement('span');
    this.squadTaskEl.className = 'squad-task';
    this.squadEl.append(this.squadRoleEl, this.squadTaskEl);

    // Fear is a heartbeat icon only — never a word like CALM or PANICKED.
    this.fearEl = el('hud-fear');
    this.fearEl.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7-4.6-7-9.4A4.1 4.1 0 0 1 12 8a4.1 4.1 0 0 1 7 2.6C19 15.4 12 20 12 20z"/><path d="M3 12h4l1.6-3 2.4 6 1.8-3.4 1.2 1.4h5"/></svg>';
    this.fearEl.style.setProperty('--fear', '0');

    // One prioritized notification line, directly under the crosshair.
    this.notifyEl = el('hud-notify');

    const status = el('hud-status');
    status.innerHTML =
      '<div class="lbl stamina-lbl"><span>STAMINA</span><span class="sp">100</span></div><div class="hud-bar stamina"><div class="fill"></div></div>' +
      '<div class="lbl"><span>FLASHLIGHT</span><span class="bp">100</span></div><div class="hud-bar battery"><div class="fill"></div></div>';
    this.staminaPct = status.querySelector('.sp')!;
    this.batteryPct = status.querySelector('.bp')!;
    this.staminaFill = status.querySelectorAll<HTMLDivElement>('.hud-bar .fill')[0];
    this.batteryFill = status.querySelectorAll<HTMLDivElement>('.hud-bar .fill')[1];

    this.invEl = el('hud-inv');
    for (let i = 0; i < INVENTORY_SLOTS; i++) {
      const slot = document.createElement('div');
      slot.className = 'inv-slot';
      slot.innerHTML = `<span class="keynum">${i + 1}</span><span class="icon"></span><span class="iname"></span>`;
      slot.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.onSlotTap(i);
      });
      this.invEl.appendChild(slot);
      this.invSlots.push(slot);
    }

    const info = el('hud-info');
    this.roomNameEl = el('room-name', info);
    this.timerEl = el('timer', info);
    const feedWrap = el('hud-msg-feed');
    this.feedEl = feedWrap;
    this.subsEl = el('hud-subtitles');
    this.countdownEl = el('hud-countdown');
    this.countdownEl.style.display = 'none';
    this.bannerEl = el('hud-banner');
    this.bannerEl.style.display = 'none';
    this.spectateEl = el('hud-spectate');
    this.spectateEl.style.display = 'none';
    this.spectateEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onSpectateNext();
    });
    this.downedEl = el('hud-downed');
    this.downedEl.style.display = 'none';
    this.pingLayer = el('ping-layer');

    // Quick message panel.
    this.quickPanel = document.createElement('div');
    this.quickPanel.className = 'center-banner';
    this.quickPanel.style.display = 'none';
    this.quickPanel.style.pointerEvents = 'auto';
    const qt = document.createElement('div');
    qt.textContent = 'QUICK MESSAGE';
    qt.style.cssText = 'letter-spacing:3px;font-size:13px;color:var(--pale-green);';
    this.quickPanel.appendChild(qt);
    const grid = document.createElement('div');
    grid.className = 'quick-grid';
    QUICK_PHRASES.forEach((phrase, i) => {
      const b = document.createElement('button');
      b.className = 'btn';
      b.textContent = phrase;
      b.addEventListener('click', () => {
        this.quickPanel.style.display = 'none';
        this.onQuickSend(i);
      });
      grid.appendChild(b);
    });
    this.quickPanel.appendChild(grid);
    const closeQ = document.createElement('button');
    closeQ.className = 'btn small ghost';
    closeQ.textContent = 'CLOSE';
    closeQ.addEventListener('click', () => (this.quickPanel.style.display = 'none'));
    this.quickPanel.appendChild(closeQ);
    this.root.appendChild(this.quickPanel);

    // Objectives detail panel (Tab).
    this.objPanel = document.createElement('div');
    this.objPanel.className = 'center-banner';
    this.objPanel.style.display = 'none';
    this.objPanel.style.pointerEvents = 'auto';
    this.objPanel.innerHTML = '<div style="letter-spacing:3px;font-size:13px;color:var(--pale-green)">OBJECTIVES</div><div class="obj-detail" style="text-align:left;margin-top:10px;font-size:14px;line-height:1.8"></div>';
    this.squadTeamEl = document.createElement('div');
    this.squadTeamEl.className = 'squad-team';
    this.squadTeamEl.style.display = 'none';
    this.objPanel.appendChild(this.squadTeamEl);
    this.objPanel.addEventListener('click', () => (this.objPanel.style.display = 'none'));
    this.root.appendChild(this.objPanel);

    // Chat panel (T / Enter).
    this.chatPanel = document.createElement('div');
    this.chatPanel.className = 'center-banner';
    this.chatPanel.style.display = 'none';
    this.chatPanel.style.pointerEvents = 'auto';
    this.chatPanel.style.width = 'min(420px, 94vw)';
    this.chatLog = document.createElement('div');
    this.chatLog.className = 'chat-log';
    const row = document.createElement('div');
    row.className = 'chat-row';
    this.chatInput = document.createElement('input');
    this.chatInput.type = 'text';
    this.chatInput.maxLength = 120;
    this.chatPanel.classList.add('text-compose');
    this.chatInput.placeholder='Message';
    this.chatInput.enterKeyHint='send';
    const close=()=>{this.chatPanel.style.display='none';this.chatInput.blur()};
    const send=()=>{const text=this.chatInput.value.trim();if(!text)return;this.onChatSend(text);this.chatInput.value='';close()};
    this.chatInput.onkeydown=e=>{e.stopPropagation();if(e.isComposing)return;if(e.key==='Enter'){e.preventDefault();send()}else if(e.key==='Escape')close()};
    const button=(title:string,run:()=>void)=>{const b=document.createElement('button');b.className='btn small';b.textContent=title;b.onclick=run;return b};
    row.append(this.chatInput,button('Send',send),button('Close',close));
    const adjust=()=>{const v=window.visualViewport;this.chatPanel.style.top=((v?.offsetTop??0)+(v?.height??innerHeight)*.44)+'px'};
    window.visualViewport?.addEventListener('resize',adjust);this.chatInput.onfocus=adjust;
    this.chatPanel.append(this.chatLog, row);
    this.root.appendChild(this.chatPanel);
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? 'block' : 'none';
    if (!v) {
      this.quickPanel.style.display = 'none';
      this.objPanel.style.display = 'none';
      this.chatPanel.style.display = 'none';
    }
  }

  applySettings(s: GameSettings): void {
    this.settings = s;
    document.body.classList.toggle('hc-prompts', s.accessibility.highContrastPrompts);
    const hud = s.hud ?? {
      mode: 'standard', scale: 1, opacity: 0.9, subtitleSize: 1, numericIndicators: true,
      roomNames: true, autoFade: true, environmentCaptions: false,
    };
    const root = this.root;
    root.dataset.mode = hud.mode;
    root.style.setProperty('--hud-scale', String(hud.scale));
    root.style.setProperty('--hud-opacity', String(hud.opacity));
    root.style.setProperty('--sub-scale', String(hud.subtitleSize));
    root.classList.toggle('no-numerics', !hud.numericIndicators);
    root.classList.toggle('no-roomnames', !hud.roomNames);
    root.classList.toggle('auto-fade', hud.autoFade);
    if (!hud.roomNames) this.roomNameEl.style.opacity = '0';
  }

  /** Hide the whole HUD (screenshot / immersion mode). */
  setHidden(hidden: boolean): void {
    this.root.classList.toggle('hud-hidden', hidden);
  }

  // ------------------------------------------------------------------
  // Per-frame updates
  // ------------------------------------------------------------------

  update(dt: number): void {
    if (this.hurtLevel > 0) {
      this.hurtLevel = Math.max(0, this.hurtLevel - dt * 0.7);
      this.vignette.classList.toggle('hurt', this.hurtLevel > 0.25);
    } else {
      this.vignette.classList.remove('hurt');
    }
    if (this.flashLevel > 0) {
      const reduced = this.settings.accessibility.reducedFlashing;
      this.flashLevel = Math.max(0, this.flashLevel - dt * (reduced ? 2 : 3));
      this.flashEl.style.opacity = String(this.flashLevel * (reduced ? 0.2 : 0.7));
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.style.display = 'none';
    }
    // Notification manager: one line at a time, 1-3 s each.
    if (this.notifyActive) {
      this.notifyActive.left -= dt;
      if (this.notifyActive.left <= 0) {
        this.notifyActive = null;
        this.notifyEl.classList.remove('show', 'warn', 'critical');
        this.notifyEl.textContent = '';
      }
    }
    if (!this.notifyActive && this.notifyQueue.length > 0) {
      // Highest priority first; identical repeats were already coalesced.
      this.notifyQueue.sort((a, b) => NOTIFY_PRIORITY[b.kind] - NOTIFY_PRIORITY[a.kind]);
      const next = this.notifyQueue.shift()!;
      this.notifyActive = { ...next, left: next.ttl };
      this.notifyEl.textContent = next.text;
      this.notifyEl.classList.add('show');
      this.notifyEl.classList.toggle('warn', next.kind === 'warn');
      this.notifyEl.classList.toggle('critical', next.kind === 'critical');
    }
    // Room name fades out about two seconds after a room change.
    if (this.roomFade > 0) {
      this.roomFade = Math.max(0, this.roomFade - dt);
      if (this.roomFade === 0 && this.settings.hud?.roomNames !== false) {
        this.roomNameEl.style.opacity = '0';
      }
    }
  }

  /**
   * Queue a notification. Identical text within 1.2 s is coalesced, the queue is
   * capped, and ambient flavour lines are dropped unless captions are enabled.
   */
  notify(text: string, kind: NotifyKind = 'info', ttl = kind === 'critical' ? 3 : 2): void {
    if (!text) return;
    const captions = this.settings.hud?.environmentCaptions ?? false;
    if (!captions && AMBIENT_NOISE.some((re) => re.test(text))) return;
    const now = performance.now();
    if (this.lastNotify.text === text && now - this.lastNotify.at < 1200) return;
    this.lastNotify = { text, at: now };
    if (this.notifyActive && this.notifyActive.text === text) return;
    this.notifyQueue.push({ text, kind, ttl: Math.max(1, Math.min(3, ttl)) });
    // Keep at most three waiting lines, and never two of the same priority band
    // plus a critical: one screen line has to stay readable.
    while (this.notifyQueue.length > 3) {
      this.notifyQueue.sort((a, b) => NOTIFY_PRIORITY[a.kind] - NOTIFY_PRIORITY[b.kind]);
      this.notifyQueue.shift();
    }
  }

  /** Alias used by gameplay code (battery warnings, beam mode changes). */
  toast(text: string, kind: NotifyKind = 'info'): void {
    this.notify(text, kind);
  }

  /** Fear 0..100 — drives the heartbeat icon only, no words. */
  setFear(value: number): void {
    const v = Math.max(0, Math.min(100, value)) / 100;
    this.fearEl.style.setProperty('--fear', v.toFixed(2));
    this.fearEl.classList.toggle('high', v > 0.65);
  }

  setObjectiveCue(cue: string): void {
    if (cue === this.objectiveCue) return;
    this.objectiveCue = cue;
    this.renderObjective();
  }

  /** Show the local survivor's personal Door Escape assignment. */
  setSquadAssignment(assignment: { roleLabel: string; label: string; detail: string } | null): void {
    const signature = assignment ? `${assignment.roleLabel}|${assignment.label}|${assignment.detail}` : '';
    if (signature === this.squadSignature) return;
    this.squadSignature = signature;
    this.squadEl.style.display = assignment ? 'flex' : 'none';
    if (!assignment) return;
    this.squadRoleEl.textContent = assignment.roleLabel;
    this.squadTaskEl.textContent = assignment.label;
    this.squadEl.title = assignment.detail;
  }

  /** Show who is covering which branch in the expanded objectives panel. */
  setSquadTeam(members: { name: string; roleLabel: string }[]): void {
    const signature = members.map((member) => `${member.name}|${member.roleLabel}`).join('|');
    if (signature === this.squadTeamSignature) return;
    this.squadTeamSignature = signature;
    this.squadTeamEl.style.display = members.length > 1 ? 'block' : 'none';
    this.squadTeamEl.replaceChildren();
    if (members.length <= 1) return;
    const title = document.createElement('div');
    title.className = 'squad-team-title';
    title.textContent = 'SQUAD ASSIGNMENTS';
    this.squadTeamEl.appendChild(title);
    for (const member of members) {
      const row = document.createElement('div');
      row.className = 'squad-team-row';
      const name = document.createElement('span');
      name.textContent = member.name;
      const role = document.createElement('span');
      role.textContent = member.roleLabel;
      row.append(name, role);
      this.squadTeamEl.appendChild(row);
    }
  }

  setCrosshair(active: boolean): void {
    this.crosshair.classList.toggle('active', active);
  }

  /** During a chase the centre of the screen is kept clear. */
  setChase(chasing: boolean): void {
    this.root.classList.toggle('in-chase', chasing);
  }

  private previousPrompt='';
  setPrompt(text: string | null, key = 'E',drawer=false): void {
    const signature=text?String(drawer)+key+'|'+text:'';
    if(signature===this.previousPrompt&&this.promptEl.style.display===(text?'block':'none'))return;
    this.previousPrompt=signature;
    this.promptEl.classList.toggle('drawer-prompt',drawer);
    if (!text) {
      this.promptEl.style.display = 'none';
      return;
    }
    this.promptEl.style.display = 'block';
    if (!key) { this.promptEl.textContent = text; return; }
    this.promptEl.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = `[${key}]`;
    this.promptEl.append(b, document.createTextNode(` ${text}`));
  }

  setHoldProgress(p: number | null): void {
    if (p === null) {
      this.holdBar.style.display = 'none';
      return;
    }
    this.holdBar.style.display = 'block';
    this.holdFill.style.width = `${Math.min(100, p * 100)}%`;
  }

  private steps: { label: string; done: boolean; counter?: string }[] = [];

  /**
   * V0.5.1 — the HUD shows ONE objective: the first unfinished step. The full
   * list lives in the journal panel, so the screen never carries a checklist.
   */
  setObjectives(steps: { label: string; done: boolean; counter?: string }[]): void {
    this.steps = steps;
    this.renderObjective();
    const detail = this.objPanel.querySelector('.obj-detail');
    if (detail) {
      detail.replaceChildren(...steps.map(s=>{
        const row=document.createElement('div');
        row.className=s.done?'done':'todo';
        row.textContent=[s.done?'✓':'○',s.label,!s.done?s.counter:''].filter(Boolean).join(' ');
        return row;
      }));
    }
  }

  private renderObjective(): void {
    const line = this.objEl.querySelector('.obj-line') as HTMLDivElement | null;
    if (!line) return;
    const current = this.steps.find((s) => !s.done);
    const text = line.querySelector('.obj-text') as HTMLSpanElement;
    const dist = line.querySelector('.obj-dist') as HTMLSpanElement;
    const mark = line.querySelector('.obj-mark') as HTMLSpanElement;
    if (!current) {
      mark.textContent = '◆';
      text.textContent = this.steps.length ? 'Run through the gate' : 'Escape the school';
      dist.textContent = this.objectiveCue;
      line.classList.add('complete');
      return;
    }
    line.classList.remove('complete');
    mark.textContent = '◇';
    const base = current.counter && !current.done ? `${current.label} ${current.counter}` : current.label;
    const label = base.length > 42 ? `${base.slice(0, 40)}…` : base;
    text.textContent = label;
    dist.textContent = this.objectiveCue;
  }

  /** Open the journal-style objectives list (tap on the objective line). */
  openObjectives(): void {
    this.objPanel.style.display = this.objPanel.style.display === 'none' ? 'block' : 'none';
  }

  setBars(stamina: number, battery: number, flashlightOn: boolean, reserve = 0, locked=false): void {
    this.staminaFill.style.width = `${stamina}%`;
    this.staminaFill.classList.toggle('low', stamina < 25);
    // Stamina bar only exists while it matters (V0.5.1: hide when full).
    const status = this.staminaFill.closest('.hud-status') as HTMLElement | null;
    status?.classList.toggle('stamina-full', stamina >= 99.5);
    this.staminaPct.textContent = locked?'RECOVER':Math.ceil(stamina/10)+'s';
    this.staminaFill.classList.toggle('resting',locked);
    const backup = battery <= 0;
    const pct = backup ? reserve * 100 : battery;
    this.batteryFill.style.width = pct+'%';
    this.batteryFill.classList.toggle('low', pct < 20);
    const label = backup ? 'RES '+Math.floor(reserve * PLAYER.EMERGENCY_RESERVE_SECONDS)+'s' : String(Math.ceil(battery));
    const value = label + (flashlightOn ? ' ON' : '');
    if (this.batteryPct.textContent !== value) this.batteryPct.textContent = value;
  }

  setInventory(items: { type: number; name: string }[], selected: number): void {
    for (let i = 0; i < INVENTORY_SLOTS; i++) {
      const slot = this.invSlots[i];
      const item = items[i];
      slot.classList.toggle('selected', i === selected);
      const signature = item ? item.type+'-'+item.name : '';
      if (slot.dataset.content === signature) continue;
      slot.dataset.content = signature;
      const iconEl = slot.querySelector('.icon') as HTMLElement;
      iconEl.innerHTML = item ? iconSvg(item.type) : '';
      slot.querySelector('.iname')!.textContent = item ? item.name : '';
    }
  }

  setLocation(roomName: string, matchTime: number, dawn=false): void {
    if (this.roomNameEl.textContent !== roomName) {
      this.roomNameEl.textContent = roomName;
      if (this.settings.hud?.roomNames !== false) {
        this.roomNameEl.style.opacity = '1';
        this.roomFade = 2; // fades out ~2 s after the change
      }
    }
    this.timerEl.textContent = dawn?dawnClock(matchTime):formatTime(matchTime);
  }

  feed(text: string, alert = false): void {
    this.notify(text, alert ? 'warn' : 'info');
  }

  subtitle(label: string, dir: number): void {
    if (!this.settings.accessibility.subtitles && !label.startsWith('💬')) return;
    // V0.5.1 — one line per sound: a repeating noise refreshes the existing
    // caption instead of stacking three copies of "Slow, heavy footsteps".
    for (const existing of Array.from(this.subsEl.querySelectorAll('.subtitle-line'))) {
      const txt = existing.querySelector('.txt')?.textContent;
      if (txt !== label) continue;
      const timer = (existing as unknown as { __t?: number }).__t;
      if (timer) window.clearTimeout(timer);
      (existing as unknown as { __t?: number }).__t = window.setTimeout(() => existing.remove(), 3400);
      existing.classList.remove('pulse');
      void (existing as HTMLElement).offsetWidth;
      existing.classList.add('pulse');
      return;
    }
    const line = document.createElement('div');
    line.className = 'subtitle-line';
    let arrow = '';
    if (dir < -0.35) arrow = '<span class="dir">◀ </span>';
    else if (dir > 0.35) arrow = '<span class="dir">▶ </span>';
    line.innerHTML = `${arrow}<span class="txt"></span>${dir > 0.35 ? '<span class="dir"> ▶</span>' : ''}`;
    line.querySelector('.txt')!.textContent = label;
    this.subsEl.appendChild(line);
    while (this.subsEl.children.length > 3) this.subsEl.removeChild(this.subsEl.firstChild!);
    (line as unknown as { __t?: number }).__t = window.setTimeout(() => line.remove(), 3400);
  }

  hurt(): void {
    this.hurtLevel = 1;
  }

  flash(): void {
    this.flashLevel = 1;
  }

  setHiding(hiding: boolean): void {
    this.hideBars.classList.toggle('on', hiding);
  }

  setCountdown(n: number | null): void {
    if (n === null) {
      this.countdownEl.style.display = 'none';
      return;
    }
    this.countdownEl.style.display = 'block';
    this.countdownEl.textContent = n > 0 ? String(n) : 'GO';
  }

  banner(big: string, small: string, duration = 3.2): void {
    this.bannerEl.style.display = 'block';
    this.bannerEl.innerHTML = '<div class="big"></div><div class="small"></div>';
    this.bannerEl.querySelector('.big')!.textContent = big;
    this.bannerEl.querySelector('.small')!.textContent = small;
    this.bannerTimer = duration;
  }

  setSpectate(text: string | null): void {
    if (!text) {
      this.spectateEl.style.display = 'none';
      return;
    }
    this.spectateEl.style.display = 'block';
    this.spectateEl.textContent = text;
  }

  setDowned(text: string | null): void {
    if (!text) {
      this.downedEl.style.display = 'none';
      return;
    }
    this.downedEl.style.display = 'block';
    this.downedEl.textContent = text;
  }

  toggleQuick(): void {
    this.quickPanel.style.display = this.quickPanel.style.display === 'none' ? 'block' : 'none';
  }

  showObjectives(show?: boolean): void {
    const to = show ?? this.objPanel.style.display === 'none';
    this.objPanel.style.display = to ? 'block' : 'none';
  }

  toggleChat(): void {
    const show = this.chatPanel.style.display === 'none';
    this.chatPanel.style.display = show ? 'block' : 'none';
    if (show) this.chatInput.focus();
    else this.chatInput.blur();
  }

  appendChat(from: string, text: string): void {
    if (this.settings.chatMuted) return;
    const line = document.createElement('div');
    line.className = 'line';
    const b = document.createElement('b');
    b.textContent = `${from}: `;
    line.append(b, document.createTextNode(text));
    this.chatLog.appendChild(line);
    while (this.chatLog.children.length > 40) this.chatLog.removeChild(this.chatLog.firstChild!);
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }

  /** World-space ping markers (projected each frame by the game app). */
  makePingMarker(id: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'ping-marker';
    el.dataset.pingId = id;
    el.textContent = '📍';
    this.pingLayer.appendChild(el);
    return el;
  }

  clearFeed(): void {
    this.feedEl.innerHTML = '';
    this.subsEl.innerHTML = '';
    this.chatLog.innerHTML = '';
    this.downedEl.style.display = 'none';
    this.spectateEl.style.display = 'none';
    this.bannerEl.style.display = 'none';
    this.countdownEl.style.display = 'none';
    this.setHiding(false);
    this.setHoldProgress(null);
    this.setPrompt(null);
  }
}

export function itemName(type: number): string {
  return ITEM_NAMES[type] ?? 'Item';
}
