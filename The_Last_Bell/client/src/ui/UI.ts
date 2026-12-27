import {KITS} from '../../../shared/constants.js';
import {saveProfile} from '../core/Profile.js';
import { editLayout } from './LayoutEditor.js';
/**
 * DOM-based UI shell: main menu, create/join room, lobby, settings,
 * how-to-play, statistics, customize, results and shared overlays.
 * Every button here is wired to real functionality — no fake options.
 */
import { AVATAR_COLORS, GAME_VERSION, DIFFICULTIES, QUICK_PHRASES, COLORS } from '../../../shared/constants.js';
import type { GameSettings, GraphicsPreset } from '../../../shared/configuration.js';
import { PRESETS, saveSettings } from '../../../shared/configuration.js';
import type { ProfileData } from '../core/Profile.js';
import { ACHIEVEMENTS, levelForXp, xpForLevel } from '../core/Profile.js';
import type { GameStateLike } from '../multiplayer/NetClient.js';
import { MSG_CHAT, MSG_KICK, MSG_READY, MSG_SETTINGS, MSG_START } from '../../../shared/events.js';
// V0.4 — ghost configuration + dossier
import { GHOST_IDS, GHOST_TYPES, GHOST_PERSONALITIES } from '../../../shared/ghosts/GhostTypes.js';
import { abilitiesFor } from '../../../shared/ghosts/GhostAbilities.js';

export interface UiHandlers {
  onPlayOnline: () => void;
  onCreateRoom: (opts: { name: string; color: string; maxPlayers: number; difficulty: string; mode: string; escapeMode?: string }) => void;
  onJoinRoom: (code: string, name: string, color: string) => void;
  onPractice: (name: string, color: string, difficulty: string) => void;
  onLeaveRoom: () => void;
  onReady: (ready: boolean) => void;
  onStartMatch: () => void;
  onLobbySettings: (s: {
    dawn?:boolean;coach?:boolean;escapeMode?:string;
    difficulty?: string;
    maxPlayers?: number;
    mode?: string;
    huntPreset?: string;
    ghostSelection?: string;
    /** V0.4 ghost configuration */
    ghostType?: string;
    personality?: string;
    adaptive?: boolean;
    investigation?: boolean;
    hiddenIdentity?: boolean;
    horrorIntensity?: number;
    eventFrequency?: number;
    v04Difficulty?: string;
  }) => void;
  onVolunteer: (volunteer: boolean) => void;
  onGhostSelect: (targetId: string) => void;
  onKick: (targetId: string) => void;
  onRematchVote: (vote: boolean, rotate: boolean) => void;
  onReturnToLobby: () => void;
  onToggleSound: () => void;
  onFullscreen: () => void;
  onSettingChanged: (s: GameSettings) => void;
  onNicknameChanged: (name: string) => void;
  onColorChanged: (color: string) => void;
  onUiClick: () => void;
}

interface ScreenMap {
  [key: string]: HTMLDivElement;
}

export class UI {
  private modes:HTMLButtonElement[]=[];
  root: HTMLElement;
  handlers: UiHandlers;
  settings: GameSettings;
  profile: ProfileData;
  private screens: ScreenMap = {};
  current = '';
  private toastTimer: number | null = null;

  // Menu live refs.
  private menuNickname!: HTMLSpanElement;
  private menuLevel!: HTMLElement;
  private menuStatusDot!: HTMLSpanElement;
  private menuStatusText!: HTMLSpanElement;
  private menuSoundBtn!: HTMLButtonElement;

  // Lobby live refs.
  private lobbyCodeEl!: HTMLDivElement;
  private lobbyPlayers!: HTMLUListElement;
  private lobbyStartBtn!: HTMLButtonElement;
  private lobbyReadyBtn!: HTMLButtonElement;
  private lobbyDiffSelect!: HTMLSelectElement;
  private lobbyMaxSelect!: HTMLSelectElement;
  private lobbyModeSelect!: HTMLSelectElement;
  private lobbyGhostSelSelect!: HTMLSelectElement;
  private lobbyPresetSelect!: HTMLSelectElement;
  private lobbyVolunteerBtn!: HTMLButtonElement;
  private lobbyGhostPickWrap!: HTMLDivElement;
  private lobbyGhostPickSelect!: HTMLSelectElement;
  private lobbyHint!: HTMLDivElement;
  private lobbyChatLog!: HTMLDivElement;
  private lobbyChatInput!: HTMLInputElement;
  // Showcase lobby live labels. The controls above remain the authoritative
  // room UI; these elements only mirror its current state.
  private lobbyModeName!: HTMLDivElement;
  private lobbyModeDescription!: HTMLDivElement;
  private lobbyPlayerCount!: HTMLElement;
  private lobbyDifficulty!: HTMLElement;
  private lobbyRoomType!: HTMLElement;
  private lobbyTeamCount!: HTMLSpanElement;
  private lobbyProfileName!: HTMLSpanElement;
  private lobbyProfileLevel!: HTMLSpanElement;
  private lobbyConfigDialog!: HTMLDialogElement;
  private returnToLobby = false;
  // ---- V0.4 ghost configuration ----
  private v04GhostSelect!: HTMLSelectElement;
  private v04PersSelect!: HTMLSelectElement;
  private v04DiffSelect!: HTMLSelectElement;
  private v04FreqSelect!: HTMLSelectElement;
  private v04Adaptive!: HTMLInputElement;
  private v04Investigation!: HTMLInputElement;
  private v04Hidden!: HTMLInputElement;
  private v04Reduced!: HTMLInputElement;
  private dossierScreen!: HTMLDivElement;
  private dossierBody!: HTMLDivElement;
  private dossierBtn!: HTMLButtonElement;

  // Results refs.
  private resultsBody!: HTMLDivElement;

  constructor(root: HTMLElement, handlers: UiHandlers, settings: GameSettings, profile: ProfileData) {
    this.root = root;
    this.handlers = handlers;
    this.settings = settings;
    this.profile = profile;
    this.buildAll();
  }

  // ------------------------------------------------------------------
  // Build
  // ------------------------------------------------------------------

  private screen(id: string, cls = 'screen dim'): HTMLDivElement {
    const el = document.createElement('div');
    el.className = cls;
    el.style.display = 'none';
    el.dataset.screen = id;
    this.root.appendChild(el);
    this.screens[id] = el;
    return el;
  }

  show(id: string): void {
    if (id === 'menu') this.returnToLobby = false;
    if (id !== 'lobby') this.lobbyConfigDialog?.close();
    if (id === 'lobby' && this.lobbyProfileName) {
      this.lobbyProfileName.textContent = this.profile.nickname || 'SURVIVOR';
      this.lobbyProfileLevel.textContent = `LEVEL ${levelForXp(this.profile.xp)} · ONLINE`;
    }
    if (this.current && this.screens[this.current]) this.screens[this.current].style.display = 'none';
    this.current = id;
    if (this.screens[id]) this.screens[id].style.display = 'flex';
    this.handlers.onUiClick();
  }

  private openLobbyScreen(id: 'settings' | 'customize'): void {
    this.lobbyConfigDialog?.close();
    this.returnToLobby = true;
    if (id === 'customize') this.refreshCustomize();
    this.show(id);
  }

  private openLobbyConfig(): void {
    if (!this.lobbyConfigDialog?.open) this.lobbyConfigDialog?.showModal();
  }

  hideAll(): void {
    this.lobbyConfigDialog?.close();
    for (const el of Object.values(this.screens)) el.style.display = 'none';
    this.current = '';
  }

  private btn(label: string, cls: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = `btn ${cls}`;
    b.textContent = label;
    b.addEventListener('click', () => {
      this.handlers.onUiClick();
      onClick();
    });
    return b;
  }

  private buildAll(): void {
    this.buildMenu();
    this.buildCreate();
    this.buildJoin();
    this.buildPractice();
    this.buildLobby();
    this.buildSettings();
    this.buildHowto();
    this.buildStats();
    this.buildCustomize();
    this.buildResults();
    this.buildReveal();
    this.buildDossier();
    this.buildReconnectBanner();
  }

  // ------------------------------------------------------------------
  // Main menu
  // ------------------------------------------------------------------

  homeMode=0;
  homeVoice=false;
  private buildMenu():void{
    const s=this.screen('menu','screen');s.id='menu-screen';
    const add=(tag:string,c:string,parent:HTMLElement=s)=>{
      const node=document.createElement(tag);node.className=c;parent.append(node);return node;
    };
    const icons={
      person:'M4 21v-3c0-6 16-6 16 0v3z M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
      team:'M6 21v-3c0-6 12-6 12 0v3z M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M6 6a3 3 0 1 0 0 6 M18 6a3 3 0 1 1 0 6 M5 14Q1 14 1 20h3 M19 14q4 0 4 6h-3',
      room:'M4 21V2h15v19H4 M7 21V4l8 2v15 M11 13h2',
      mic:'M9 5a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v4 M8 22h8',
      locker:'M4 22V2h16v20z M12 2v20 M6 6h4 M14 6h4 M9 11v3 M15 11v3',
      gear:'M12 5a7 7 0 1 0 .01 0 M12 9a3 3 0 1 0 .01 0 M12 1v4 M12 19v4 M1 12h4 M19 12h4 M4 4l3 3 M17 17l3 3 M4 20l3-3 M17 7l3-3'
    };
    const button=(at:HTMLElement,name:string,action:()=>void,key?:keyof typeof icons)=>{
      const b=this.btn(name,'',action);at.append(b);
      if(key)b.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24" fill="'+(key==='person'||key==='team'?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.8"><path d="'+icons[key]+'"/></svg>');
      return b;
    };
    const stats=()=>{this.refreshStats();this.show('stats')};
    const profile=button(s,'',stats,'person');profile.className='identity';
    const info=add('span','',profile);this.menuNickname=add('b','',info);
    this.menuLevel=add('span','',info);
    add('div','wordmark').textContent='THE LAST BELL';
    const tools=add('div','utilities');
    const sheet=add('dialog','homeSheet') as HTMLDialogElement;
    const open=(title:string)=>{
      sheet.replaceChildren();add('strong','',sheet).textContent=title;
      button(sheet,'×',()=>sheet.close()).className='dismiss';sheet.showModal();
    };
    const option=(label:string,fn:()=>void)=>button(sheet,label,()=>{sheet.close();fn()});
    const mic=button(tools,'',()=>{
      open('Squad voice');
      option(this.homeVoice?'Disable auto-join':'Join voice in online rooms',()=>{
       this.homeVoice=!this.homeVoice;mic.classList.toggle('armed',this.homeVoice);
      });
      add('small','',sheet).textContent='Microphone access starts when you join a squad. You can mute in the room.';
    },'mic');mic.setAttribute('aria-label','Squad voice');
    button(tools,'Settings',()=>this.show('settings'),'gear');
    const rail=add('nav','rail');
    const friends=button(rail,'Friends',()=>{},'team');
    const hook=button(s,'Friends',()=>{});hook.hidden=true;hook.className='friend-open';
    friends.onclick=()=>hook.click();
    button(rail,'Room',()=>{
      open('Room');
      for(const [id,name] of [['create','Create room'],['join','Join room'],['practice','Practice'],['howto','How to play']])option(name,()=>this.show(id));
      sheet.append(this.menuSoundBtn);option('Fullscreen',()=>this.handlers.onFullscreen());
    },'room');
    this.menuSoundBtn=this.btn('Sound','',()=>this.handlers.onToggleSound());
    button(rail,'Profile',stats,'person');
    const invite=button(s,'+',()=>hook.click());invite.className='invite';invite.setAttribute('aria-label','Invite friends');
    const play=add('div','launch');
    const modes=['Door Escape','Survive Until Dawn','School Bus Escape','Helicopter Escape'];
    const mode=button(play,'',()=>{
      open('Select mode');modes.forEach((name,i)=>option(name,()=>{this.homeMode=i;update()}));
    });mode.className='selectMode';
    const update=()=>mode.innerHTML='<b>'+modes[this.homeMode]+'</b><small>1–6 players · '+(this.homeMode===2?'Campus':this.homeMode===3?'Roof':'School')+'</small>';
    update();
    button(play,'Start',()=>this.handlers.onPlayOnline()).className='startGame';
    const line=add('div','connect',play);
    this.menuStatusDot=add('span','status-dot',line);this.menuStatusText=add('span','',line);
    const equip=add('div','equipment');
    button(equip,'Character',()=>{this.refreshCustomize();this.show('customize')},'person');
    button(equip,'Locker',()=>{
      open('Survivor kits');
      KITS.forEach((k,i)=>{
        const b=option((i===(this.profile.kit??0)?'✓ ':'')+k.title+' · Lv '+k.level,()=>{
          this.profile.kit=i;saveProfile(this.profile);
          const sel=document.querySelector<HTMLSelectElement>('select[aria-label="Survivor kit"]');
          if(sel){sel.value=String(i);sel.dispatchEvent(new Event('change'))}
        });
        b.disabled=levelForXp(this.profile.xp)<k.level;
        b.style.borderLeft='6px solid #'+k.bag.toString(16).padStart(6,'0');
      })
    },'locker');
  }

  refreshMenu(): void {
    this.menuNickname.textContent = this.profile.nickname || 'Student';
    this.menuLevel.innerHTML = `LV. ${levelForXp(this.profile.xp)}`;
    this.menuSoundBtn.textContent = this.settings.audio.muted ? '🔇 SOUND OFF' : '🔊 SOUND ON';
  }

  setServerStatus(online: boolean): void {
    this.menuStatusDot.className = `status-dot ${online ? 'online' : 'offline'}`;
    this.menuStatusText.textContent = online ? 'Online' : 'Offline';
  }

  // ------------------------------------------------------------------
  // Nickname + colour picker shared bits
  // ------------------------------------------------------------------

  private nicknameField(initial: string): { el: HTMLDivElement; input: HTMLInputElement } {
    const el = document.createElement('div');
    el.className = 'field';
    const label = document.createElement('label');
    label.textContent = 'Nickname';
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 16;
    input.placeholder = 'Your name…';
    input.value = initial;
    el.append(label, input);
    return { el, input };
  }

  private colorPicker(initial: string, unlocked: string[]): { el: HTMLDivElement; get: () => string } {
    const el = document.createElement('div');
    el.className = 'field';
    const label = document.createElement('label');
    label.textContent = 'Uniform colour';
    const row = document.createElement('div');
    row.className = 'color-row';
    let selected = initial;
    const all = [...AVATAR_COLORS];
    const lockedColors = ['#3E6B7A', '#5B3A6B'];
    const render = (): void => {
      row.innerHTML = '';
      for (const c of all) {
        const isLocked = lockedColors.includes(c) && !unlocked.includes(c);
        const sw = document.createElement('button');
        sw.className = `color-swatch${c === selected ? ' selected' : ''}`;
        sw.style.background = c;
        if (isLocked) {
          sw.style.opacity = '0.3';
          sw.title = 'Unlocks with levels';
          sw.disabled = true;
        }
        sw.addEventListener('click', () => {
          selected = c;
          render();
        });
        row.appendChild(sw);
      }
    };
    render();
    el.append(label, row);
    return { el, get: () => selected };
  }

  private difficultySelect(initial: string): { el: HTMLDivElement; select: HTMLSelectElement } {
    const el = document.createElement('div');
    el.className = 'field';
    const label = document.createElement('label');
    label.textContent = 'Difficulty';
    const select = document.createElement('select');
    for (const d of Object.values(DIFFICULTIES)) {
      const o = document.createElement('option');
      o.value = d.id;
      o.textContent = `${d.label} — ${d.description}`;
      if (d.id === initial) o.selected = true;
      select.appendChild(o);
    }
    el.append(label, select);
    return { el, select };
  }

  // ------------------------------------------------------------------
  // Create / Join / Practice
  // ------------------------------------------------------------------

  private buildCreate(): void {
    const s = this.screen('create');
    const p = document.createElement('div');
    p.className = 'panel';
    p.innerHTML = '<h2>CREATE ROOM</h2><p class="subtitle">A private room for you and your friends.</p>';
    const nick = this.nicknameField(this.profile.nickname);
    const color = this.colorPicker(this.profile.color, this.profile.unlockedColors);
    const maxWrap = document.createElement('div');
    maxWrap.className = 'field';
    maxWrap.innerHTML = '<label>Max players</label>';
    const maxSelect = document.createElement('select');
    for (const n of [2, 3, 4, 5, 6]) {
      const o = document.createElement('option');
      o.value = String(n);
      o.textContent = `${n} players`;
      if (n === 4) o.selected = true;
      maxSelect.appendChild(o);
    }
    maxWrap.appendChild(maxSelect);
    const diff = this.difficultySelect('normal');

    const err = document.createElement('div');
    err.className = 'error-text';
    const createBtn = this.btn('CREATE ROOM', 'primary', () => {
      const name = nick.input.value.trim() || 'Guest '+String(Math.floor(100+Math.random()*900));
      this.handlers.onNicknameChanged(name);
      this.handlers.onColorChanged(color.get());
      this.handlers.onCreateRoom({
        name,
        color: color.get(),
        maxPlayers: Number(maxSelect.value),
        difficulty: diff.select.value,
        mode: 'classic',
        escapeMode: this.homeMode===1?'dawn':this.homeMode===2?'bus':this.homeMode===3?'helicopter':'door',
      });
    });
    p.append(nick.el, color.el, maxWrap, diff.el, err, createBtn, this.btn('BACK', 'ghost', () => this.show('menu')));
    s.appendChild(p);
  }

  setCreateError(message: string): void {
    const el = this.screens.create.querySelector('.error-text');
    if (el) el.textContent = message;
  }

  private buildJoin(): void {
    const s = this.screen('join');
    const p = document.createElement('div');
    p.className = 'panel';
    p.innerHTML = '<h2>JOIN ROOM</h2><p class="subtitle">Enter the 6-digit code your friend shared.</p>';
    const nick = this.nicknameField(this.profile.nickname);
    const color = this.colorPicker(this.profile.color, this.profile.unlockedColors);
    const codeWrap = document.createElement('div');
    codeWrap.className = 'field';
    codeWrap.innerHTML = '<label>Room code</label>';
    const codeInput = document.createElement('input');
    codeInput.type = 'text';
    codeInput.className = 'code-input';
    codeInput.inputMode = 'numeric';
    codeInput.maxLength = 6;
    codeInput.placeholder = '000000';
    codeInput.addEventListener('input', () => {
      codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6);
    });
    codeWrap.appendChild(codeInput);
    const err = document.createElement('div');
    err.className = 'error-text';
    const joinBtn = this.btn('JOIN ROOM', 'primary', () => {
      if(!nick.input.value.trim()){this.setJoinError('Enter a nickname.');nick.input.focus();return;}
      const name = nick.input.value.trim() || 'Guest '+String(Math.floor(100+Math.random()*900));
      this.handlers.onNicknameChanged(name);
      this.handlers.onColorChanged(color.get());
      this.handlers.onJoinRoom(codeInput.value, name, color.get());
    });
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') joinBtn.click();
    });
    p.append(nick.el, color.el, codeWrap, err, joinBtn, this.btn('BACK', 'ghost', () => this.show('menu')));
    s.appendChild(p);
  }

  setJoinError(message: string): void {
    const el = this.screens.join.querySelector('.error-text');
    if (el) el.textContent = message;
  }

  prefillJoinCode(code: string): void {
    const input = this.screens.join.querySelector<HTMLInputElement>('.code-input');
    if (input) input.value = code;
  }

  private buildPractice(): void {
    const s = this.screen('practice');
    const p = document.createElement('div');
    p.className = 'panel';
    p.innerHTML =
      '<h2>PRACTICE</h2><p class="subtitle">Explore the school alone against the AI Headmaster. One player, real server, real ghost.</p>';
    const nick = this.nicknameField(this.profile.nickname || 'Student');
    const color = this.colorPicker(this.profile.color, this.profile.unlockedColors);
    const diff = this.difficultySelect('story');
    const go = this.btn('ENTER THE SCHOOL', 'primary', () => {
      const name = nick.input.value.trim() || 'Guest '+String(Math.floor(100+Math.random()*900));
      this.handlers.onNicknameChanged(name);
      this.handlers.onColorChanged(color.get());
      this.handlers.onPractice(name, color.get(), diff.select.value);
    });
    p.append(nick.el, color.el, diff.el, go, this.btn('BACK', 'ghost', () => this.show('menu')));
    s.appendChild(p);
  }

  // ------------------------------------------------------------------
  // Lobby
  // ------------------------------------------------------------------

  private buildLobby(): void {
    const s = this.screen('lobby');
    const p = document.createElement('div');
    p.className = 'panel wide';
    p.innerHTML = '<h2>THE LAST BELL</h2>';

    this.lobbyCodeEl = document.createElement('div');
    this.lobbyCodeEl.className = 'lobby-code';
    this.lobbyCodeEl.title = 'Tap to copy the invitation link';
    this.lobbyCodeEl.addEventListener('click', () => {
      const code = this.lobbyCodeEl.textContent?.trim() ?? '';
      if (!/^\d{6}$/.test(code)) return;
      const link = `${window.location.origin}/?room=${code}`;
      void navigator.clipboard?.writeText(link).then(
        () => this.toast('Invitation link copied.'),
        () => this.toast(`Room code: ${code}`),
      );
    });
    const copyRow = document.createElement('div');
    copyRow.style.textAlign = 'center';copyRow.className='squad-actions';
    const voice=this.btn('VOICE','small',()=>{});voice.id='lobby-voice';
    copyRow.append(this.btn('FRIENDS','small friend-open',()=>{}),voice);
    copyRow.append(
      this.btn('COPY CODE', 'small', () => {
        const code = this.lobbyCodeEl.textContent?.trim() ?? '';
        void navigator.clipboard?.writeText(code).then(() => this.toast('Code copied.'), () => this.toast(code));
      }),
      this.btn('COPY INVITE LINK', 'small', () => {
        const code = this.lobbyCodeEl.textContent?.trim() ?? '';
        void navigator.clipboard?.writeText(`${window.location.origin}/?room=${code}`).then(
          () => this.toast('Invite link copied.'),
          () => this.toast(`Share code ${code}`),
        );
      }),
    );

    this.lobbyPlayers = document.createElement('ul');
    this.lobbyPlayers.className = 'player-list';

    const cfgRow = document.createElement('div');
    cfgRow.style.display = 'flex';
    cfgRow.style.gap = '10px';
    cfgRow.style.flexWrap = 'wrap';
    const diffWrap = document.createElement('div');
    diffWrap.className = 'field';
    diffWrap.style.flex = '1';
    diffWrap.innerHTML = '<label>Difficulty</label>';
    this.lobbyDiffSelect = document.createElement('select');
    for (const d of Object.values(DIFFICULTIES)) {
      const o = document.createElement('option');
      o.value = d.id;
      o.textContent = d.label;
      this.lobbyDiffSelect.appendChild(o);
    }
    this.lobbyDiffSelect.addEventListener('change', () => {
      this.handlers.onLobbySettings({ difficulty: this.lobbyDiffSelect.value });
    });
    diffWrap.appendChild(this.lobbyDiffSelect);
    const maxWrap = document.createElement('div');
    maxWrap.className = 'field';
    maxWrap.style.flex = '1';
    maxWrap.innerHTML = '<label>Max players</label>';
    this.lobbyMaxSelect = document.createElement('select');
    for (const n of [2, 3, 4, 5, 6]) {
      const o = document.createElement('option');
      o.value = String(n);
      o.textContent = String(n);
      this.lobbyMaxSelect.appendChild(o);
    }
    this.lobbyMaxSelect.addEventListener('change', () => {
      this.handlers.onLobbySettings({ maxPlayers: Number(this.lobbyMaxSelect.value) });
    });
    maxWrap.appendChild(this.lobbyMaxSelect);
    cfgRow.append(diffWrap, maxWrap);

    // ---- V0.2: Hunt Your Friends configuration ----
    const huntRow = document.createElement('div');
    huntRow.style.display = 'flex';
    huntRow.style.gap = '10px';
    huntRow.style.flexWrap = 'wrap';
    const modeWrap = document.createElement('div');
    modeWrap.className = 'field';
    modeWrap.style.flex = '1';
    modeWrap.innerHTML = '<label>Game mode</label>';
    this.lobbyModeSelect = document.createElement('select');
    this.lobbyModeSelect.innerHTML = '<option value="classic">CLASSIC ESCAPE</option><option value="hunt">HUNT YOUR FRIENDS</option>';
    this.lobbyModeSelect.addEventListener('change', () => {
      this.handlers.onLobbySettings({ mode: this.lobbyModeSelect.value });
    });
    modeWrap.appendChild(this.lobbyModeSelect);
    const ghostSelWrap = document.createElement('div');
    ghostSelWrap.className = 'field';
    ghostSelWrap.style.flex = '1';
    ghostSelWrap.innerHTML = '<label>Ghost selection</label>';
    this.lobbyGhostSelSelect = document.createElement('select');
    this.lobbyGhostSelSelect.innerHTML =
      '<option value="random">RANDOM</option><option value="volunteer">VOLUNTEER</option><option value="host">HOST SELECTS</option><option value="rotation">ROTATION</option>';
    this.lobbyGhostSelSelect.addEventListener('change', () => {
      this.handlers.onLobbySettings({ ghostSelection: this.lobbyGhostSelSelect.value });
    });
    ghostSelWrap.appendChild(this.lobbyGhostSelSelect);
    const presetWrap = document.createElement('div');
    presetWrap.className = 'field';
    presetWrap.style.flex = '1';
    presetWrap.innerHTML = '<label>Hunt preset</label>';
    this.lobbyPresetSelect = document.createElement('select');
    this.lobbyPresetSelect.innerHTML =
      '<option value="casual">CASUAL</option><option value="normal">NORMAL</option><option value="hard">HARD</option><option value="nightmare">NIGHTMARE</option>';
    this.lobbyPresetSelect.addEventListener('change', () => {
      this.handlers.onLobbySettings({ huntPreset: this.lobbyPresetSelect.value });
    });
    presetWrap.appendChild(this.lobbyPresetSelect);
    huntRow.append(modeWrap, ghostSelWrap, presetWrap);
    cfgRow.append(huntRow);

    // ---- V0.4: ghost configuration panel ----
    const v04 = document.createElement('div');
    v04.className = 'lobby-v04';
    v04.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-top:12px;padding:12px;border:1px solid rgba(160,190,185,0.2);border-radius:8px;';
    const field = (label: string, control: HTMLElement): HTMLDivElement => {
      const w = document.createElement('div');
      w.className = 'field';
      const l = document.createElement('label');
      l.textContent = label;
      w.append(l, control);
      return w;
    };
    const check = (label: string, initial: boolean, onChange: (v: boolean) => void): HTMLInputElement => {
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = initial;
      c.addEventListener('change', () => onChange(c.checked));
      return c;
    };

    this.v04GhostSelect = document.createElement('select');
    this.v04GhostSelect.innerHTML =
      '<option value="random">RANDOM</option>' + GHOST_IDS.map((g) => `<option value="${g}">${GHOST_TYPES[g].name}</option>`).join('');
    this.v04GhostSelect.addEventListener('change', () => this.handlers.onLobbySettings({ ghostType: this.v04GhostSelect.value }));

    this.v04PersSelect = document.createElement('select');
    this.v04PersSelect.innerHTML =
      '<option value="random">RANDOM</option>' +
      GHOST_PERSONALITIES.map((pers: string) => `<option value="${pers}">${pers.toUpperCase()}</option>`).join('');
    this.v04PersSelect.addEventListener('change', () => this.handlers.onLobbySettings({ personality: this.v04PersSelect.value }));

    this.v04DiffSelect = document.createElement('select');
    this.v04DiffSelect.innerHTML =
      '<option value="casual">CASUAL</option><option value="normal">NORMAL</option><option value="hard">HARD</option><option value="nightmare">NIGHTMARE</option>';
    this.v04DiffSelect.addEventListener('change', () => this.handlers.onLobbySettings({ v04Difficulty: this.v04DiffSelect.value }));

    this.v04FreqSelect = document.createElement('select');
    this.v04FreqSelect.innerHTML =
      '<option value="0.6">RARE</option><option value="1">NORMAL</option><option value="1.5">FREQUENT</option>';
    this.v04FreqSelect.addEventListener('change', () =>
      this.handlers.onLobbySettings({ eventFrequency: Number(this.v04FreqSelect.value) }),
    );

    this.v04Adaptive = check('Adaptive intelligence', true, (v) => this.handlers.onLobbySettings({ adaptive: v }));
    this.v04Investigation = check('Investigation enabled', true, (v) => this.handlers.onLobbySettings({ investigation: v }));
    this.v04Hidden = check('Hidden ghost identity', true, (v) => this.handlers.onLobbySettings({ hiddenIdentity: v }));
    this.v04Reduced = check('Reduced horror', false, (v) =>
      this.handlers.onLobbySettings({ horrorIntensity: v ? 0.55 : 1 }),
    );

    this.dossierBtn = this.btn('GHOST DOSSIER', 'small', () => this.openDossier());
    v04.append(
      field('Ghost', this.v04GhostSelect),
      field('Personality', this.v04PersSelect),
      field('AI difficulty', this.v04DiffSelect),
      field('Paranormal events', this.v04FreqSelect),
      field('Adaptive AI', this.v04Adaptive),

      field('Hidden identity', this.v04Hidden),
      field('Reduced horror', this.v04Reduced),
    );
    const dossierRow = document.createElement('div');
    dossierRow.style.cssText = 'margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    const dossierHint = document.createElement('span');
    dossierHint.className = 'hint-text';
    dossierHint.style.margin = '0';
    dossierHint.textContent = 'Five ghosts · six personalities · 30 combinations. The host decides.';
    dossierRow.append(this.dossierBtn, dossierHint);

    // Volunteer + host-select row (visible in hunt mode).
    this.lobbyVolunteerBtn = this.btn('VOLUNTEER TO BE THE GHOST', '', () => {
      const on = this.lobbyVolunteerBtn.dataset.on === '1';
      this.handlers.onVolunteer(!on);
    });
    this.lobbyGhostPickWrap = document.createElement('div');
    this.lobbyGhostPickWrap.className = 'field';
    this.lobbyGhostPickWrap.innerHTML = '<label>Host picks the ghost</label>';
    this.lobbyGhostPickSelect = document.createElement('select');
    this.lobbyGhostPickSelect.addEventListener('change', () => {
      this.handlers.onGhostSelect(this.lobbyGhostPickSelect.value);
    });
    this.lobbyGhostPickWrap.appendChild(this.lobbyGhostPickSelect);

    this.lobbyHint = document.createElement('div');
    this.lobbyHint.className = 'hint-text';

    // Room chat.
    this.lobbyChatLog = document.createElement('div');
    this.lobbyChatLog.className = 'chat-log';
    this.lobbyChatLog.style.maxHeight = '90px';
    const chatRow = document.createElement('div');
    chatRow.className = 'chat-row';
    this.lobbyChatInput = document.createElement('input');
    this.lobbyChatInput.type = 'text';
    this.lobbyChatInput.maxLength = 120;
    this.lobbyChatInput.placeholder = 'Say something to the room…';
    const sendBtn = this.btn('SEND', 'small', () => this.sendLobbyChat());
    this.lobbyChatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.sendLobbyChat();
    });
    chatRow.append(this.lobbyChatInput, sendBtn);

    this.lobbyReadyBtn = this.btn('READY UP', '', () => {
      const me = this.lobbyReadyBtn.dataset.ready === '1';
      this.handlers.onReady(!me);
    });
    this.lobbyStartBtn = this.btn('START MATCH', 'primary', () => this.handlers.onStartMatch());
    const leaveBtn = this.btn('LEAVE ROOM', 'danger', () => this.handlers.onLeaveRoom());

    p.append(
      this.lobbyCodeEl,
      copyRow,
      this.lobbyPlayers,
      cfgRow,
      v04,
      dossierRow,
      this.lobbyVolunteerBtn,
      this.lobbyGhostPickWrap,
      this.lobbyHint,
      this.lobbyChatLog,
      chatRow,
      this.lobbyReadyBtn,
      this.lobbyStartBtn,
      leaveBtn,
    );
    const actions=document.createElement('div');actions.className='squad-ready';
    actions.append(this.lobbyReadyBtn,this.lobbyStartBtn,leaveBtn);
    const nav=document.createElement('nav');nav.className='lobby-nav';
    const pages:HTMLElement[]=[];
    const addPage=(label:string,...nodes:HTMLElement[])=>{
      const page=document.createElement('section');page.className='lobby-page';page.append(...nodes);
      const tab=this.btn(label,'small',()=>{
        for(const other of pages)other.hidden=other!==page;
        for(const el of Array.from(nav.children))el.classList.toggle('selected',el===tab);
        p.scrollTop=0;
        if(label==='Chat'){this.lobbyChatInput.focus();this.lobbyChatLog.scrollTop=this.lobbyChatLog.scrollHeight}
      });
      page.hidden=pages.length>0;tab.classList.toggle('selected',!page.hidden);
      pages.push(page);nav.append(tab);
    };
    const squad=document.createElement('div');squad.className='squad-home';
    const modes=document.createElement('div');
    modes.className='night-modes';
    modes.setAttribute('role','group');
    modes.setAttribute('aria-label','Match mode');
    this.modes=['Door Escape','Survive Until Dawn','School Bus Escape','Helicopter Escape'].map((name,i)=>{
      const escapeMode=i===1?'dawn':i===2?'bus':i===3?'helicopter':'door';
      const button=this.btn(name,'small',()=>this.handlers.onLobbySettings({escapeMode}));
      const detail=document.createElement('small');
      detail.textContent=i===2?'Repair · Board · Drive':i===3?'Flight · Radio · Roof':i===1?'25 min · Midnight to 6 AM':'Power · Chain · Gate';
      button.append(detail);
      modes.append(button);
      return button;
    });
    squad.append(this.lobbyCodeEl,modes,copyRow,actions,this.lobbyHint);
    const settings=document.createElement('div');settings.className='match-options';settings.append(cfgRow,dossierRow);
    addPage('Lobby',squad);addPage('Team',this.lobbyPlayers);addPage('Match',settings);addPage('Ghost',v04);
    addPage('Chat',this.lobbyChatLog,chatRow);
    p.append(nav,...pages);
    this.lobbyChatInput.enterKeyHint='send';
    this.lobbyChatInput.onfocus=()=>this.lobbyChatInput.scrollIntoView({block:'nearest'});
    this.lobbyChatInput.onkeydown=e=>e.stopPropagation();
    this.layoutLobbyShowcase(p);
    s.appendChild(p);
  }

  /**
   * Reflow the existing lobby controls into a full-screen squad lobby. Nothing
   * here owns game state: the original buttons and schema-backed elements are
   * moved into the new layout so readiness, settings, chat and invites keep
   * working exactly as they did before the visual redesign.
   */
  private layoutLobbyShowcase(p: HTMLDivElement): void {
    p.classList.add('lobby-showcase');
    p.querySelector('h2')?.remove();

    const nav = Array.from(p.children).find((el): el is HTMLElement =>
      el instanceof HTMLElement && el.classList.contains('lobby-nav'));
    const pages = Array.from(p.children).filter((el): el is HTMLElement =>
      el instanceof HTMLElement && el.classList.contains('lobby-page'));
    const squad = p.querySelector<HTMLElement>('.squad-home');
    const modes = squad?.querySelector<HTMLElement>('.night-modes');
    const copyRow = squad?.querySelector<HTMLElement>('.squad-actions');
    const actions = squad?.querySelector<HTMLElement>('.squad-ready');
    const chatRow = p.querySelector<HTMLElement>('.chat-row');
    const copyButtons = copyRow ? Array.from(copyRow.querySelectorAll('button')) : [];
    const friendsButton = copyButtons.find((b) => b.classList.contains('friend-open'));
    const voiceButton = copyButtons.find((b) => b.id === 'lobby-voice');
    const otherCopyButtons = copyButtons.filter((b) => b !== friendsButton && b !== voiceButton);

    // Keep the advanced match and ghost controls in a real modal drawer. The
    // primary lobby, team and chat pages are replaced by the showcase below.
    const config = document.createElement('dialog');
    config.className = 'lobby-config-dialog';
    this.lobbyConfigDialog = config;
    const configHead = document.createElement('header');
    configHead.className = 'lobby-config-head';
    const configTitle = document.createElement('strong');
    configTitle.textContent = 'MATCH SETTINGS';
    const general = this.btn('GENERAL SETTINGS', 'small', () => this.openLobbyScreen('settings'));
    const close = this.btn('CLOSE', 'small', () => config.close());
    configHead.append(configTitle, general, close);
    config.append(configHead);
    if (nav) {
      Array.from(nav.querySelectorAll('button')).forEach((button, index) => {
        if (index !== 2 && index !== 3) button.remove();
      });
      config.append(nav);
    }
    const keptPages = pages.filter((_, index) => index === 2 || index === 3);
    for (const page of pages) if (!keptPages.includes(page)) page.remove();
    config.append(...keptPages);
    keptPages.forEach((page, index) => { page.hidden = index !== 0; });
    if (nav) {
      Array.from(nav.querySelectorAll('button')).forEach((button, index) => {
        button.classList.toggle('selected', index === 0);
      });
    }
    config.append(this.lobbyVolunteerBtn, this.lobbyGhostPickWrap);

    // Top navigation and the local profile are real entry points, not decor.
    const top = document.createElement('header');
    top.className = 'lobby-topbar';
    const brand = document.createElement('div');
    brand.className = 'lobby-brand';
    brand.innerHTML = '<span>THE LAST BELL</span><small>SURVIVAL LOBBY</small>';
    const topNav = document.createElement('nav');
    topNav.className = 'lobby-topnav';
    const topButton = (label: string, action: () => void, cls = '') => {
      const button = this.btn(label, `lobby-top-button ${cls}`, action);
      topNav.append(button);
      return button;
    };
    topButton('LOBBY', () => config.close(), 'selected');
    topButton('LOADOUT', () => this.openLobbyScreen('customize'));
    topButton('SETTINGS', () => this.openLobbyConfig());
    topButton('EXIT', () => this.handlers.onLeaveRoom(), 'exit');
    const profile = this.btn('', 'lobby-profile', () => this.openLobbyScreen('customize'));
    const avatar = document.createElement('span');
    avatar.className = 'lobby-avatar';
    avatar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9c.7-4 3-6 7-6s6.3 2 7 6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
    const profileCopy = document.createElement('span');
    profileCopy.className = 'lobby-profile-copy';
    this.lobbyProfileName = document.createElement('span');
    this.lobbyProfileLevel = document.createElement('small');
    profileCopy.append(this.lobbyProfileName, this.lobbyProfileLevel);
    profile.append(avatar, profileCopy);
    top.append(brand, topNav, profile);

    // Left match card: the selected mode and room metadata come from the same
    // state render pass as the old lobby.
    const left = document.createElement('aside');
    left.className = 'lobby-match-card';
    const art = document.createElement('div');
    art.className = 'lobby-match-art';
    art.style.backgroundImage = "url('/lobby-mansion.png')";
    const modeCopy = document.createElement('div');
    modeCopy.className = 'lobby-mode-copy';
    const modeKicker = document.createElement('small');
    modeKicker.textContent = 'GAME MODE';
    this.lobbyModeName = document.createElement('div');
    this.lobbyModeName.className = 'lobby-mode-name';
    this.lobbyModeDescription = document.createElement('p');
    this.lobbyModeDescription.className = 'lobby-mode-description';
    modeCopy.append(modeKicker, this.lobbyModeName, this.lobbyModeDescription);
    left.append(art, modeCopy);

    const metaRow = (label: string, value: HTMLElement, action?: HTMLButtonElement) => {
      const row = document.createElement('div');
      row.className = 'lobby-meta-row';
      const copy = document.createElement('div');
      const key = document.createElement('small');
      key.textContent = label;
      copy.append(key, value);
      row.append(copy);
      if (action) row.append(action);
      left.append(row);
    };
    const mapValue = document.createElement('strong');
    mapValue.textContent = 'SARASWATI SCHOOL';
    metaRow('MAP', mapValue);
    this.lobbyPlayerCount = document.createElement('strong');
    metaRow('PLAYERS', this.lobbyPlayerCount);
    this.lobbyDifficulty = document.createElement('strong');
    metaRow('DIFFICULTY', this.lobbyDifficulty, this.btn('CHANGE', 'small', () => this.openLobbyConfig()));
    this.lobbyRoomType = document.createElement('strong');
    metaRow('ROOM TYPE', this.lobbyRoomType);
    if (modes) left.append(modes);
    const codeWrap = document.createElement('div');
    codeWrap.className = 'lobby-invite-code';
    const codeLabel = document.createElement('small');
    codeLabel.textContent = 'ROOM CODE · TAP TO COPY INVITE';
    codeWrap.append(codeLabel, this.lobbyCodeEl);
    for (const button of otherCopyButtons) {
      button.classList.add('lobby-copy-button');
      codeWrap.append(button);
    }
    left.append(codeWrap, this.lobbyHint);

    // Right rail keeps the live team list and room chat visible together.
    const right = document.createElement('aside');
    right.className = 'lobby-side';
    const teamPanel = document.createElement('section');
    teamPanel.className = 'lobby-side-panel lobby-team-panel';
    const teamHead = document.createElement('header');
    teamHead.className = 'lobby-side-head';
    const teamTitle = document.createElement('strong');
    teamTitle.textContent = 'TEAM';
    this.lobbyTeamCount = document.createElement('span');
    teamHead.append(teamTitle, this.lobbyTeamCount);
    teamPanel.append(teamHead, this.lobbyPlayers);
    const chatPanel = document.createElement('section');
    chatPanel.className = 'lobby-side-panel lobby-chat-panel';
    const chatHead = document.createElement('header');
    chatHead.className = 'lobby-side-head';
    const chatTitle = document.createElement('strong');
    chatTitle.textContent = 'GAME CHAT';
    chatHead.append(chatTitle);
    chatPanel.append(chatHead, this.lobbyChatLog);
    if (chatRow) chatPanel.append(chatRow);
    right.append(teamPanel, chatPanel);

    // The WebGL lineup renders into this transparent stage; its viewport is
    // synchronized to this element's rectangle in Lineup.draw().
    const stage = document.createElement('div');
    stage.className = 'lobby-stage';
    const stageLabel = document.createElement('span');
    stageLabel.className = 'lobby-stage-label';
    stageLabel.textContent = 'SQUAD ASSEMBLY';
    stage.append(stageLabel);

    const bottom = document.createElement('footer');
    bottom.className = 'lobby-bottom';
    const inviteActions = document.createElement('div');
    inviteActions.className = 'lobby-invite-actions';
    if (friendsButton) {
      friendsButton.classList.add('lobby-invite-button');
      friendsButton.textContent = 'INVITE FRIENDS';
      inviteActions.append(friendsButton);
    }
    if (voiceButton) {
      voiceButton.textContent = 'VOICE CHAT';
      inviteActions.append(voiceButton);
    }
    bottom.append(inviteActions);
    if (actions) {
      this.lobbyStartBtn.textContent = 'START GAME';
      const leave = actions.querySelector<HTMLButtonElement>('.danger');
      if (leave) leave.textContent = 'LEAVE LOBBY';
      bottom.append(actions);
    }

    p.append(top, left, stage, right, bottom, config);
  }

  private sendLobbyChat(): void {
    const text = this.lobbyChatInput.value.trim();
    if (!text) return;
    this.handlers.onUiClick();
    this.onChatSend?.(text);
    this.lobbyChatInput.value = '';
  }

  onChatSend: ((text: string) => void) | null = null;

  appendLobbyChat(from: string, text: string): void {
    if (this.settings.chatMuted) return;
    const line = document.createElement('div');
    line.className = 'line';
    const b = document.createElement('b');
    b.textContent = `${from}: `;
    line.append(b, document.createTextNode(text));
    this.lobbyChatLog.appendChild(line);
    while (this.lobbyChatLog.children.length > 30) this.lobbyChatLog.removeChild(this.lobbyChatLog.firstChild!);
    this.lobbyChatLog.scrollTop = this.lobbyChatLog.scrollHeight;
  }

  renderLobby(state: GameStateLike, myId: string): void {
    // The first patch can arrive before the schema reflection handshake
    // completes — wait for a full state instead of throwing.
    if (!state || !state.players || typeof state.code !== 'string') return;
    if(this.lobbyCodeEl.textContent!== (state.practice?'SOLO':String(state.code))){
      this.lobbyCodeEl.textContent=state.practice?'SOLO':String(state.code);
      this.lobbyChatLog.replaceChildren();this.lobbyChatInput.value='';
      this.lobbyConfigDialog?.close();
    }
    this.lobbyCodeEl.closest('.lobby-showcase')?.classList.toggle('solo',!!state.practice);
    this.lobbyCodeEl.parentElement?.classList.toggle('solo',!!state.practice);
    this.lobbyPlayers.innerHTML = '';
    let me = null as { isHost: boolean; ready: boolean } | null;
    let allReady = true;
    let connectedCount = 0;
    state.players.forEach((pl, id) => {
      if (pl.connected !== false) connectedCount++;
      const li = document.createElement('li');
      const dot = document.createElement('span');
      dot.className = 'pcolor';
      dot.style.background = pl.color;
      const name = document.createElement('span');
      name.className = 'pname';
      name.textContent = pl.name + (id === myId ? ' (you)' : '');
      li.append(dot, name);
      if (pl.connected === false) {
        const t = document.createElement('span');
        t.className = 'tag offline';
        t.textContent = 'OFFLINE';
        li.appendChild(t);
      }
      if (pl.isHost) {
        const t = document.createElement('span');
        t.className = 'tag host';
        t.textContent = 'HOST';
        li.appendChild(t);
      }
      if (pl.ready) {
        const t = document.createElement('span');
        t.className = 'tag ready';
        t.textContent = 'READY';
        li.appendChild(t);
      } else {
        allReady = false;
      }
      if (pl.connected === false) allReady = false; // offline players block start below
      if (id === myId) me = { isHost: pl.isHost, ready: pl.ready };
      if (meIsHostLocal(state, myId) && id !== myId) {
        const kick = document.createElement('button');
        kick.className = 'btn small danger';
        kick.textContent = 'KICK';
        kick.style.margin = '0';
        kick.addEventListener('click', () => this.handlers.onKick(id));
        li.appendChild(kick);
      }
      this.lobbyPlayers.appendChild(li);
    });
    const isHost = me?.isHost ?? false;
    const selectedEscapeMode=state.escape?.mode??(state.escape?.coach?'bus':state.escape?.dawn?'dawn':'door');
    const selectedModeIndex=selectedEscapeMode==='bus'?2:selectedEscapeMode==='dawn'?1:selectedEscapeMode==='helicopter'?3:0;
    this.modes.forEach((b,i)=>{
      b.disabled=!isHost || state.matchState!==0;
      b.setAttribute('aria-pressed',String(i===selectedModeIndex));
    });
    const iAmReady = me?.ready ?? false;
    const huntMode = state.mode === 'hunt';
    this.lobbyReadyBtn.textContent = iAmReady ? 'UNREADY' : 'READY UP';
    this.lobbyReadyBtn.dataset.ready = iAmReady ? '1' : '0';
    this.lobbyReadyBtn.className = `btn ${iAmReady ? '' : 'primary'}`;
    this.lobbyStartBtn.style.display = isHost ? 'block' : 'none';
    const minPlayers = state.practice ? 1 : 2;
    const canStart = isHost && connectedCount >= minPlayers && allReady;
    this.lobbyStartBtn.disabled = !canStart;
    this.lobbyDiffSelect.value = state.difficulty;
    this.lobbyMaxSelect.value = String(state.maxPlayers);
    this.lobbyDiffSelect.disabled = !isHost;
    this.lobbyMaxSelect.disabled = !isHost || state.practice;
    // ---- V0.2 hunt configuration ----
    this.lobbyModeSelect.value = state.mode ?? 'classic';
    this.lobbyGhostSelSelect.value = state.ghostSelection ?? 'random';
    this.lobbyPresetSelect.value = state.huntPreset ?? 'normal';
    this.lobbyModeSelect.disabled = !isHost || state.practice;
    this.lobbyGhostSelSelect.disabled = !isHost || state.practice || !huntMode;
    this.lobbyPresetSelect.disabled = !isHost || state.practice || !huntMode;
    // ---- V0.4 configuration sync (server is the source of truth) ----
    const anyState = state as unknown as Record<string, unknown>;
    const hostLocked = !isHost || Boolean(state.practice);
    if (typeof anyState.ghostType === 'string') this.v04GhostSelect.value = anyState.ghostType;
    if(state.practice) this.v04GhostSelect.value='headmaster';
    if (typeof anyState.ghostPersonality === 'string') {
      const pers = String(anyState.ghostPersonality);
      this.v04PersSelect.value = GHOST_PERSONALITIES.includes(pers as never) ? pers : 'patient';
    }
    if (typeof anyState.v04Difficulty === 'string') this.v04DiffSelect.value = anyState.v04Difficulty;
    if (typeof anyState.eventFrequency === 'number') {
      const f = Number(anyState.eventFrequency);
      this.v04FreqSelect.value = f <= 0.8 ? '0.6' : f >= 1.25 ? '1.5' : '1';
    }
    if (typeof anyState.adaptiveAI === 'boolean') this.v04Adaptive.checked = anyState.adaptiveAI;
    if (typeof anyState.investigationEnabled === 'boolean') this.v04Investigation.checked = anyState.investigationEnabled;
    if (typeof anyState.hiddenGhostIdentity === 'boolean') this.v04Hidden.checked = anyState.hiddenGhostIdentity;
    if (typeof anyState.horrorIntensity === 'number') this.v04Reduced.checked = Number(anyState.horrorIntensity) < 0.8;
    for (const el of [
      this.v04GhostSelect,
      this.v04PersSelect,
      this.v04DiffSelect,
      this.v04FreqSelect,
      this.v04Adaptive,
      this.v04Investigation,
      this.v04Hidden,
    ]) {
      el.disabled = hostLocked;
    }
    this.v04Reduced.disabled = false; // a personal preference, not a host rule
    this.lobbyVolunteerBtn.style.display = huntMode && !state.practice ? 'block' : 'none';
    const myVolunteer = state.players.get(myId)?.volunteerGhost ?? false;
    this.lobbyVolunteerBtn.textContent = myVolunteer ? 'UNVOLUNTEER (you will be the ghost)' : 'VOLUNTEER TO BE THE GHOST';
    this.lobbyVolunteerBtn.dataset.on = myVolunteer ? '1' : '0';
    this.lobbyGhostPickWrap.style.display = huntMode && isHost && (state.ghostSelection === 'host') ? 'block' : 'none';
    if (huntMode && isHost && state.ghostSelection === 'host') {
      const current = this.lobbyGhostPickSelect.value;
      this.lobbyGhostPickSelect.innerHTML = '<option value="">— random among players —</option>';
      state.players.forEach((pl, id) => {
        if (pl.connected === false) return;
        const o = document.createElement('option');
        o.value = id;
        o.textContent = pl.name;
        this.lobbyGhostPickSelect.appendChild(o);
      });
      this.lobbyGhostPickSelect.value = state.hostGhostId ?? current ?? '';
    }
    // Volunteer badges in the player list.
    if (huntMode) {
      state.players.forEach((pl, id) => {
        if (!pl.volunteerGhost) return;
        const li = this.lobbyPlayers.children[[...state.players.keys()].indexOf(id)];
        if (li) {
          const t = document.createElement('span');
          t.className = 'tag volunteer';
          t.textContent = 'GHOST?';
          li.appendChild(t);
        }
      });
    }
    const connected = connectedCount;
    this.lobbyHint.textContent = state.practice
      ? 'Practice room — start whenever you are ready.'
      : `Players: ${connected}/${state.maxPlayers}. ${isHost ? (canStart ? 'Everyone is ready — start when you like.' : `Need at least ${minPlayers} players, all ready.`) : 'Waiting for the host to start.'}`;
    if (state.matchState === 1) {
      // COUNTDOWN
      this.lobbyHint.textContent = 'The bell is about to ring…';
      this.lobbyStartBtn.disabled = true;
    }
    this.renderLobbyMeta(state, isHost);
  }

  private renderLobbyMeta(state: GameStateLike, isHost: boolean): void {
    if (!this.lobbyModeName) return;
    const route = state.escape?.mode ?? (state.escape?.coach ? 'bus' : state.escape?.dawn ? 'dawn' : 'door');
    const modeCopy: Record<string, [string, string]> = {
      door: ['DOOR ESCAPE', 'Open the service tunnel. Hold the gate. Survive the night.'],
      helicopter: ['HELICOPTER ESCAPE', 'Reach the roof. Call the helicopter. Survive the extraction.'],
      dawn: ['SURVIVE UNTIL DAWN', 'Hold the school until morning. Keep everyone alive.'],
      bus: ['SCHOOL BUS ESCAPE', 'Repair the bus. Protect the drivers. Reach the road.'],
      combined: ['DOOR + HELICOPTER', 'Choose your route. Survive the extraction.'],
    };
    const [name, description] = modeCopy[route] ?? modeCopy.door;
    this.lobbyModeName.textContent = name;
    this.lobbyModeDescription.textContent = description;
    this.lobbyPlayerCount.textContent = `${state.players.size} / ${state.maxPlayers || 6}`;
    const difficulty = state.difficulty || 'normal';
    this.lobbyDifficulty.textContent = (DIFFICULTIES[difficulty]?.label ?? difficulty).toUpperCase();
    this.lobbyRoomType.textContent = state.practice ? 'PRACTICE' : state.mode === 'hunt' ? 'HUNT' : 'MULTIPLAYER';
    if (this.lobbyTeamCount) this.lobbyTeamCount.textContent = `${state.players.size} SURVIVORS`;
    if (this.lobbyProfileName) this.lobbyProfileName.textContent = this.profile.nickname || 'SURVIVOR';
    if (this.lobbyProfileLevel) this.lobbyProfileLevel.textContent = `LEVEL ${levelForXp(this.profile.xp)} · ONLINE`;
    this.lobbyStartBtn.classList.toggle('is-ready', isHost && this.lobbyReadyBtn.dataset.ready === '1');
  }

  // ------------------------------------------------------------------
  // Settings
  // ------------------------------------------------------------------

  private buildSettings(): void {
    const s = this.screen('settings');
    const p = document.createElement('div');
    p.className = 'panel wide';
    p.innerHTML = '<h2>SETTINGS</h2><p class="subtitle">Saved on this device.</p>';
    const tabs = document.createElement('div');
    tabs.className = 'tabs';
    const body = document.createElement('div');
    body.id = 'settings-body';
    const tabDefs: [string, () => void][] = [
      ['GRAPHICS', () => this.renderGraphicsSettings(body)],
      ['CONTROLS', () => this.renderControlSettings(body)],
      ['ACCESSIBILITY', () => this.renderAccessSettings(body)],
      ['AUDIO', () => this.renderAudioSettings(body)],
    ];
    tabDefs.forEach(([label, render], i) => {
      const t = document.createElement('div');
      t.className = `tab${i === 0 ? ' active' : ''}`;
      t.textContent = label;
      t.addEventListener('click', () => {
        tabs.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
        t.classList.add('active');
        render();
      });
      tabs.appendChild(t);
    });
    p.append(tabs, body, this.btn('BACK', 'ghost', () => {
      const back = this.returnToLobby ? 'lobby' : 'menu';
      this.returnToLobby = false;
      this.show(back);
    }));
    s.appendChild(p);
    this.renderGraphicsSettings(body);
    const pager=document.createElement('div');pager.className='settings-pager';body.after(pager);
    let index=0;
    const layout=()=>{
      const kids=Array.from(body.children) as HTMLElement[];
      const limit=innerHeight<500?4:innerWidth<600?6:10;
      const total=Math.ceil(kids.length/limit);index=Math.max(0,Math.min(index,total-1));
      kids.forEach((k,i)=>k.classList.toggle('paged-out',Math.floor(i/limit)!==index));
      pager.replaceChildren();
      if(total>1){
        const back=this.btn('‹ Prev','small',()=>{index--;layout()});
        const next=this.btn('Next ›','small',()=>{index++;layout()});
        back.disabled=index===0;next.disabled=index===total-1;
        pager.append(back,document.createTextNode((index+1)+' / '+total),next);
      }
    };
    new MutationObserver(()=>{index=0;layout()}).observe(body,{childList:true});
    window.addEventListener('resize',layout);layout();
  }

  private changed(): void {
    saveSettings(this.settings);
    this.handlers.onSettingChanged(this.settings);
  }

  private slider(label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt = (v: number) => v.toFixed(2)): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'field';
    const l = document.createElement('label');
    l.textContent = label;
    const row = document.createElement('div');
    row.className = 'range-row';
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(get());
    const val = document.createElement('span');
    val.className = 'val';
    val.textContent = fmt(get());
    input.addEventListener('input', () => {
      set(Number(input.value));
      val.textContent = fmt(Number(input.value));
      this.changed();
    });
    row.append(input, val);
    el.append(l, row);
    return el;
  }

  private checkbox(label: string, get: () => boolean, set: (v: boolean) => void): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'check-row';
    const span = document.createElement('span');
    span.textContent = label;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = get();
    input.addEventListener('change', () => {
      set(input.checked);
      this.changed();
    });
    el.append(span, input);
    return el;
  }

  /** Segmented choice control (used by the V0.5.1 lighting + HUD options). */
  private choice<T extends string>(
    label: string,
    options: readonly { value: T; label: string }[],
    get: () => T,
    set: (v: T) => void,
  ): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'field';
    const l = document.createElement('label');
    l.textContent = label;
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.gap = '6px';
    row.style.flexWrap = 'wrap';
    for (const opt of options) {
      row.appendChild(
        this.btn(opt.label, `small${get() === opt.value ? ' primary' : ''}`, () => {
          set(opt.value);
          this.changed();
          for (const child of Array.from(row.children)) child.classList.remove('primary');
          (row.children[options.indexOf(opt)] as HTMLElement).classList.add('primary');
        }),
      );
    }
    el.append(l, row);
    return el;
  }

  private renderGraphicsSettings(body: HTMLDivElement): void {
    const g = this.settings.graphics;
    body.innerHTML = '';
    const presetWrap = document.createElement('div');
    presetWrap.className = 'field';
    presetWrap.innerHTML = '<label>Quality preset</label>';
    const presetRow = document.createElement('div');
    presetRow.style.display = 'flex';
    presetRow.style.gap = '6px';
    for (const preset of ['low', 'medium', 'high'] as const) {
      const b = this.btn(preset.toUpperCase(), `small${g.preset === preset ? ' primary' : ''}`, () => {
        Object.assign(this.settings.graphics, PRESETS[preset]);
        this.changed();
        this.renderGraphicsSettings(body);
      });
      presetRow.appendChild(b);
    }
    presetWrap.appendChild(presetRow);
    body.append(
      presetWrap,
      this.slider('Resolution scale', 0.5, 1, 0.05, () => g.resolutionScale, (v) => { g.resolutionScale = v; g.preset = 'custom'; }, (v) => `${Math.round(v * 100)}%`),
      this.slider('Render distance (m)', 20, 80, 2, () => g.renderDistance, (v) => { g.renderDistance = v; g.preset = 'custom'; }, (v) => `${v}m`),
      this.slider('FPS limit (0 = uncapped)', 0, 120, 5, () => g.fpsLimit, (v) => { g.fpsLimit = v; g.preset = 'custom'; }, (v) => (v === 0 ? '∞' : `${v}`)),
      this.checkbox('Shadows (flashlight, expensive)', () => g.shadows, (v) => { g.shadows = v; g.preset = 'custom'; }),
      this.checkbox('Dust particles', () => g.particles, (v) => { g.particles = v; g.preset = 'custom'; }),
      this.checkbox('Anti-aliasing (needs reload)', () => g.antialias, (v) => { g.antialias = v; g.preset = 'custom'; }),
      this.checkbox('Performance monitor overlay (F3)', () => this.settings.showPerfMonitor, (v) => { this.settings.showPerfMonitor = v; }),
    );
    const texWrap = document.createElement('div');
    texWrap.className = 'field';
    texWrap.innerHTML = '<label>Texture quality (applies on next match)</label>';
    const texRow = document.createElement('div');
    texRow.style.display = 'flex';
    texRow.style.gap = '6px';
    for (const size of [256, 512]) {
      texRow.appendChild(
        this.btn(`${size}px`, `small${g.textureSize === size ? ' primary' : ''}`, () => {
          g.textureSize = size;
          g.preset = 'custom';
          this.changed();
          this.renderGraphicsSettings(body);
        }),
      );
    }
    texWrap.appendChild(texRow);
    body.appendChild(texWrap);
  }

  private renderControlSettings(body: HTMLDivElement): void {
    const c = this.settings.controls;
    body.innerHTML = '';
    body.append(
      this.btn('CUSTOMIZE TOUCH CONTROLS', 'primary', () => editLayout(c, () => this.changed())),
      this.slider('Mouse sensitivity', 0.2, 3, 0.1, () => c.mouseSensitivity, (v) => { c.mouseSensitivity = v; }),
      this.slider('Touch sensitivity', 0.2, 3, 0.1, () => c.touchSensitivity, (v) => { c.touchSensitivity = v; }),
      this.checkbox('Invert Y axis', () => c.invertY, (v) => { c.invertY = v; }),
      this.slider('Joystick size', 0.7, 1.4, 0.05, () => c.joystickSize, (v) => { c.joystickSize = v; }),
      this.slider('Button opacity', 0.3, 1, 0.05, () => c.buttonOpacity, (v) => { c.buttonOpacity = v; }, (v) => `${Math.round(v * 100)}%`),
      this.checkbox('Toggle sprint (off = hold)', () => c.toggleSprint, (v) => { c.toggleSprint = v; }),
      this.checkbox('Toggle crouch (off = hold)', () => c.toggleCrouch, (v) => { c.toggleCrouch = v; }),
      this.checkbox('Left-handed touch layout', () => c.leftHanded, (v) => { c.leftHanded = v; }),
      this.choice('Input device', [
        { value: 'auto', label: 'Auto' },
        { value: 'touch', label: 'Touch' },
        { value: 'keyboard', label: 'Keyboard & mouse' },
      ], () => c.inputMode, (v) => { c.inputMode = v; }),
      this.slider('On-screen control scale', 0.8, 1.3, 0.05, () => c.controlScale, (v) => { c.controlScale = v; }, (v) => `${Math.round(v * 100)}%`),
    );
  }

  private renderAccessSettings(body: HTMLDivElement): void {
    const a = this.settings.accessibility;
    body.innerHTML = '';
    body.append(
      this.slider('Brightness', 0.5, 1.8, 0.05, () => a.brightness, (v) => { a.brightness = v; }, (v) => `${Math.round(v * 100)}%`),
      this.slider('Exposure', 0.7, 1.6, 0.05, () => a.exposure, (v) => { a.exposure = v; }, (v) => `${Math.round(v * 100)}%`),
      this.choice('Night visibility', [
        { value: 'atmospheric', label: 'Atmospheric' },
        { value: 'balanced', label: 'Balanced' },
        { value: 'enhanced', label: 'Enhanced' },
      ], () => a.nightVisibility, (v) => { a.nightVisibility = v; }),
      this.choice('Shadow visibility', [
        { value: 'low', label: 'Low' },
        { value: 'normal', label: 'Normal' },
        { value: 'enhanced', label: 'Enhanced' },
      ], () => a.shadowVisibility, (v) => { a.shadowVisibility = v; }),
      this.checkbox('Reduced flashing (lightning, flicker)', () => a.reducedFlashing, (v) => { a.reducedFlashing = v; }),
      this.checkbox('Reduced camera motion', () => a.reducedMotion, (v) => { a.reducedMotion = v; }),
      this.checkbox('Head bobbing', () => a.headBob, (v) => { a.headBob = v; }),
      this.checkbox('Sound subtitles', () => a.subtitles, (v) => { a.subtitles = v; }),
      this.checkbox('High-contrast interaction prompts', () => a.highContrastPrompts, (v) => { a.highContrastPrompts = v; }),
      this.slider('Jumpscare intensity', 0, 1, 0.05, () => a.jumpscareIntensity, (v) => { a.jumpscareIntensity = v; }, (v) => `${Math.round(v * 100)}%`),
      this.checkbox('Mute text chat', () => this.settings.chatMuted, (v) => { this.settings.chatMuted = v; }),
      this.choice('HUD mode', [
        { value: 'minimal', label: 'Minimal' },
        { value: 'standard', label: 'Standard' },
        { value: 'assisted', label: 'Assisted' },
      ], () => this.settings.hud.mode, (v) => { this.settings.hud.mode = v; }),
      this.slider('HUD scale', 0.85, 1.25, 0.05, () => this.settings.hud.scale, (v) => { this.settings.hud.scale = v; }, (v) => `${Math.round(v * 100)}%`),
      this.slider('HUD opacity', 0.5, 1, 0.05, () => this.settings.hud.opacity, (v) => { this.settings.hud.opacity = v; }, (v) => `${Math.round(v * 100)}%`),
      this.slider('Subtitle size', 0.8, 1.3, 0.05, () => this.settings.hud.subtitleSize, (v) => { this.settings.hud.subtitleSize = v; }, (v) => `${Math.round(v * 100)}%`),
      this.checkbox('Numeric battery / stamina', () => this.settings.hud.numericIndicators, (v) => { this.settings.hud.numericIndicators = v; }),
      this.checkbox('Room names', () => this.settings.hud.roomNames, (v) => { this.settings.hud.roomNames = v; }),
      this.checkbox('Auto-fade HUD', () => this.settings.hud.autoFade, (v) => { this.settings.hud.autoFade = v; }),
      this.checkbox('Environment captions ("Distant thunder")', () => this.settings.hud.environmentCaptions, (v) => { this.settings.hud.environmentCaptions = v; }),
    );
  }

  private renderAudioSettings(body: HTMLDivElement): void {
    const a = this.settings.audio;
    body.innerHTML = '';
    body.append(
      this.slider('Master volume', 0, 1, 0.05, () => a.master, (v) => { a.master = v; }, (v) => `${Math.round(v * 100)}%`),
      this.slider('Chase music', 0, 1, 0.05, () => a.music, (v) => { a.music = v; }, (v) => `${Math.round(v * 100)}%`),
      this.slider('Sound effects', 0, 1, 0.05, () => a.effects, (v) => { a.effects = v; }, (v) => `${Math.round(v * 100)}%`),
      this.slider('Ambience', 0, 1, 0.05, () => a.ambience, (v) => { a.ambience = v; }, (v) => `${Math.round(v * 100)}%`),
      this.slider('Communication', 0, 1, 0.05, () => a.communication, (v) => { a.communication = v; }, (v) => `${Math.round(v * 100)}%`),
      this.checkbox('Mute all sound', () => a.muted, (v) => { a.muted = v; }),
    );
  }

  // ------------------------------------------------------------------
  // How to play / Stats / Customize
  // ------------------------------------------------------------------

  private buildHowto(): void {
    const s = this.screen('howto');
    const p = document.createElement('div');
    p.className = 'panel wide';
    p.innerHTML = `
      <h2>HOW TO PLAY</h2>
      <p class="subtitle">Saraswati Residential School. Midnight. The bell has already rung.</p>
      <div class="howto-section">
        <h3>DOOR ESCAPE</h3>
        <p>Collect <b>3 fuses</b> and repair parts. Wire and start the generator. Restore power. Complete the longer gate security chain, pry off the chain with a <b>crowbar</b>, then escape through the main gate.</p>
      </div>
      <div class="howto-section">
        <h3>HELICOPTER ESCAPE</h3>
        <p>Restore power, complete the separate flight, radio and rooftop checklist, then wait for the helicopter. Each survivor must board on the <b>south roof</b>. The main gate is sealed in this mode.</p>
      </div>
      <div class="howto-section">
        <h3>BELLCASTER · ALL MODES</h3>
        <p>Take three cyan relics and gold rounds. Tap Assemble, aim and tap Fire (R on PC). A hit buys 50 seconds. Your team shares three shots.</p>
        <h3>THE HEADMASTER</h3>
        <p>A tall figure patrols the corridors. <b>Sprinting is loud</b> — he hears it. Break line of sight, <b>crouch and hide</b> in metal cupboards when he hunts. Use a medkit when injured. If downed, crawl to a teammate for a revive.</p>
      </div>
      <div class="howto-section">
        <h3>PC CONTROLS</h3>
        <p><span class="keycap">WASD</span> move · <span class="keycap">Mouse</span> look · <span class="keycap">Shift</span> sprint · <span class="keycap">Ctrl</span>/<span class="keycap">C</span> crouch · <span class="keycap">E</span> interact / hold · <span class="keycap">F</span> flashlight · <span class="keycap">G</span> drop item · <span class="keycap">1–4</span> inventory · <span class="keycap">Tab</span> objectives · <span class="keycap">Q</span> quick messages · <span class="keycap">T</span> chat · <span class="keycap">Esc</span> pause</p>
      </div>
      <div class="howto-section">
        <h3>MOBILE</h3>
        <p>Move with your left thumb. Drag right to look. Hold the hand icon to work. Use the wheel to drop items.</p>
      </div>
      <div class="howto-section">
        <h3>SURVIVAL TIPS</h3>
        <ul>
          <li>Your flashlight battery drains while on — spare batteries lie around the school.</li>
          <li>Doors make noise. So do dropped items.</li>
          <li>When the ghost hunts, the bell rings and your heart pounds — run, then hide.</li>
          <li>Fit the lock spindle at the gate. Reset the motor if it jams.</li>
        </ul>
      </div>`;
    p.appendChild(this.btn('BACK', 'ghost', () => this.show('menu')));
    s.appendChild(p);
  }

  private buildStats(): void {
    const s = this.screen('stats');
    const p = document.createElement('div');
    p.className = 'panel wide';
    p.innerHTML = '<h2>STATISTICS</h2><p class="subtitle">Stored on this device only. Not competitive, never authoritative.</p>';
    const body = document.createElement('div');
    body.id = 'stats-body';
    p.append(body, this.btn('BACK', 'ghost', () => this.show('menu')));
    s.appendChild(p);
  }

  private refreshStats(): void {
    const body = this.screens.stats.querySelector('#stats-body')!;
    const pr = this.profile;
    const lvl = levelForXp(pr.xp);
    const nextAt = xpForLevel(lvl + 1);
    const curAt = xpForLevel(lvl);
    const pct = Math.min(100, Math.round(((pr.xp - curAt) / Math.max(1, nextAt - curAt)) * 100));
    body.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'stat-grid';
    const stat = (num: string, lbl: string): HTMLDivElement => {
      const d = document.createElement('div');
      d.className = 'stat-card';
      d.innerHTML = `<div class="num">${num}</div><div class="lbl">${lbl}</div>`;
      return d;
    };
    grid.append(
      stat(String(lvl), 'LEVEL'),
      stat(String(pr.xp), `XP (${pct}% to ${lvl + 1})`),
      stat(String(pr.longest??0),'BEST STREAK'),
      stat(String(pr.matches), 'MATCHES'),
      stat(String(pr.escapes), 'ESCAPES'),
      stat(String(pr.rescues), 'REVIVES'),
      stat(String(pr.objectives), 'OBJECTIVES'),
      stat(pr.bestEscapeTimeSec > 0 ? formatTime(pr.bestEscapeTimeSec) : '—', 'BEST ESCAPE'),
      stat(formatTime(pr.survivalTimeSec), 'TIME SURVIVED'),
    );
    body.appendChild(grid);
    const ghostSeen = Object.keys(pr.ghostSightings);
    const g = document.createElement('p');
    g.className = 'hint-text';
    g.textContent = ghostSeen.length
      ? `Entities encountered: ${ghostSeen.map((x) => (x === 'headmaster' ? 'The Headmaster' : x)).join(', ')}.`
      : 'You have not yet seen the entity that keeps this school.';
    body.appendChild(g);
    const h = document.createElement('h3');
    h.textContent = 'ACHIEVEMENTS';
    h.style.cssText = 'font-size:13px;letter-spacing:2px;color:var(--pale-green);margin-top:14px;';
    body.appendChild(h);
    const badges = document.createElement('div');
    badges.className = 'badge-list';
    for (const a of ACHIEVEMENTS) {
      const b = document.createElement('span');
      b.className = `badge${pr.achievements.includes(a.id) ? ' earned' : ''}`;
      b.textContent = a.label;
      badges.appendChild(b);
    }
    body.appendChild(badges);
  }

  private buildCustomize(): void {
    const s = this.screen('customize');
    const p = document.createElement('div');
    p.className = 'panel';
    p.innerHTML = '<h2>CUSTOMIZE</h2><p class="subtitle">Cosmetic only. Unlocks through play on this device.</p>';
    const body = document.createElement('div');
    body.id = 'customize-body';
    p.append(body, this.btn('BACK', 'ghost', () => {
      const back = this.returnToLobby ? 'lobby' : 'menu';
      this.returnToLobby = false;
      this.show(back);
    }));
    s.appendChild(p);
  }

  private refreshCustomize(): void {
    const body = this.screens.customize.querySelector('#customize-body')!;
    body.innerHTML = '';
    const nick = this.nicknameField(this.profile.nickname);
    nick.input.addEventListener('change', () => this.handlers.onNicknameChanged(nick.input.value.trim() || 'Student'));
    const color = this.colorPicker(this.profile.color, this.profile.unlockedColors);
    color.el.addEventListener('click', () => this.handlers.onColorChanged(color.get()));
    const note = document.createElement('p');
    note.className = 'hint-text';
    note.textContent='Backpack · light tint · title';
    const select=document.createElement('select');
    select.setAttribute('aria-label','Survivor kit');
    KITS.forEach((kit,i)=>{
      const o=new Option(kit.title+' · Lv '+kit.level,String(i));
      o.disabled=levelForXp(this.profile.xp)<kit.level;select.add(o);
    });
    select.value=String(this.profile.kit??0);
    const swatch=document.createElement('div');
    swatch.style.cssText='height:20px;border-radius:5px;margin:10px 0';
    const paint=()=>{const k=KITS[Number(select.value)]??KITS[0];swatch.style.background='linear-gradient(100deg,#'+k.bag.toString(16)+' 48%,#'+k.beam.toString(16)+' 49%)';};
    select.onchange=()=>{this.profile.kit=Number(select.value);saveProfile(this.profile);paint();};
    paint();
    body.append(nick.el,color.el,note,select,swatch);
  }

  // ------------------------------------------------------------------
  // V0.2 — Role reveal (cinematic, server-synchronized)
  // ------------------------------------------------------------------


  // ------------------------------------------------------------------
  // V0.4 — Ghost dossier (human-ghost selection screen)
  // ------------------------------------------------------------------

  private buildDossier(): void {
    const s = this.screen('dossier', 'screen dim');
    const p = document.createElement('div');
    p.className = 'panel wide';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;gap:12px;flex-wrap:wrap';
    const h1 = document.createElement('h1');
    h1.textContent = 'GHOST DOSSIER';
    const spacer = document.createElement('div');
    spacer.style.flex = '1';
    const back = this.btn('BACK', 'small', () => {
      const destination = this.returnToLobby ? 'lobby' : 'menu';
      this.returnToLobby = false;
      this.show(destination);
    });
    head.append(h1, spacer, back);

    const sub = document.createElement('p');
    sub.className = 'hint-text';
    sub.textContent =
      'Five ghosts, six personalities. Pick who you want to be before the match — the host decides the pool, you decide the shape of the night.';

    this.dossierBody = document.createElement('div');
    this.dossierBody.style.cssText = 'display:flex;flex-direction:column;gap:14px';

    p.append(head, sub, this.dossierBody);
    s.appendChild(p);
    this.screens.dossier = s;
    this.root.appendChild(s);
  }

  /** Open the dossier and (re)render every ghost card. */
  openDossier(activeGhost?: string): void {
    this.returnToLobby = this.current === 'lobby';
    this.lobbyConfigDialog?.close();
    this.renderDossier(activeGhost);
    this.show('dossier');
  }

  private renderDossier(activeGhost?: string): void {
    if (!this.dossierBody) return;
    this.dossierBody.innerHTML = '';

    for (const id of GHOST_IDS) {
      const def = GHOST_TYPES[id];
      const card = document.createElement('div');
      card.className = 'dossier-card';
      const selected = activeGhost === id;
      card.style.cssText = `display:grid;grid-template-columns:1.1fr 1fr;gap:16px;padding:14px 16px;border-radius:8px;
        border:1px solid ${selected ? 'rgba(160,230,205,0.65)' : 'rgba(160,190,185,0.22)'};
        background:${selected ? 'rgba(40,60,55,0.5)' : 'rgba(12,15,19,0.6)'};`;

      const left = document.createElement('div');
      const title = document.createElement('div');
      title.style.cssText = 'font-size:15px;letter-spacing:0.16em;font-weight:600;margin-bottom:2px';
      title.textContent = def.name;
      const epithet = document.createElement('div');
      epithet.style.cssText = 'font-size:11px;opacity:0.6;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:8px';
      epithet.textContent = `${def.epithet} · threat ${'★'.repeat(def.threat)}${'☆'.repeat(Math.max(0, 5 - def.threat))}`;
      const desc = document.createElement('div');
      desc.style.cssText = 'font-size:12px;line-height:1.5;opacity:0.82';
      desc.textContent = def.description;
      const beh = document.createElement('div');
      beh.style.cssText = 'font-size:12px;line-height:1.5;opacity:0.7;margin-top:8px';
      beh.textContent = `Behaviour: ${def.behaviour} Hunting: ${def.huntStyle}`;
      const mv = document.createElement('div');
      mv.style.cssText = 'font-size:11px;opacity:0.62;margin-top:8px;letter-spacing:0.06em';
      const m = def.movement;
      const speedBits = [`patrol ${m.patrol}m/s`, `search ${m.search}m/s`, `hunt ${m.hunt}m/s`];
      if (m.darkPatrol !== undefined) speedBits.push(`in darkness ${m.darkPatrol}m/s`);
      if (m.illuminated !== undefined) speedBits.push(`in light ${m.illuminated}m/s`);
      if (m.observed !== undefined) speedBits.push(`observed ${m.observed}m/s`);
      if (m.imitation !== undefined) speedBits.push(`imitating ${m.imitation}m/s`);
      if (m.maxHunt !== undefined) speedBits.push(`cap ${m.maxHunt}m/s`);
      speedBits.push(m.hover > 0 ? `hovers ${m.hover}m` : 'walks');
      mv.textContent = `Movement — ${speedBits.join(' · ')}`;
      const warn = document.createElement('div');
      warn.style.cssText = 'font-size:11px;opacity:0.62;margin-top:4px';
      warn.textContent = `Warning (${def.warning.duration}s): ${def.warning.name} — ${def.warning.cue}`;
      left.append(title, epithet, desc, beh, mv, warn);

      const right = document.createElement('div');
      const abHead = document.createElement('div');
      abHead.style.cssText = 'font-size:10px;letter-spacing:0.22em;text-transform:uppercase;opacity:0.55;margin-bottom:6px';
      abHead.textContent = 'Abilities';
      right.appendChild(abHead);
      for (const ability of abilitiesFor(id)) {
        const a = document.createElement('div');
        a.style.cssText = 'font-size:11px;line-height:1.45;margin-bottom:6px;opacity:0.85';
        a.innerHTML = `<b>${ability.name}</b> · ${ability.cost} energy · ${ability.cooldown}s cooldown${
          ability.duration > 1 ? ` · ${ability.duration}s duration` : ''
        }<div style="opacity:0.7">${ability.description}</div>`;
        right.appendChild(a);
      }
      const weakness = document.createElement('div');
      weakness.style.cssText = 'font-size:11px;margin-top:8px;line-height:1.45';
      weakness.innerHTML = `<b style="color:#9fe8c4">Weaknesses</b><br>${def.weakness.map(escapeUi).join('<br>')}`;
      const counter = document.createElement('div');
      counter.style.cssText = 'font-size:11px;margin-top:6px;line-height:1.45;opacity:0.82';
      counter.innerHTML = `<b>Counterplay</b><br>${def.counterplay.map(escapeUi).join('<br>')}`;
      const ev = document.createElement('div');
      ev.style.cssText = 'font-size:11px;opacity:0.6;margin-top:6px';
      ev.textContent = `Evidence: ${def.evidence.join(', ')}`;
      right.append(weakness, counter, ev);

      card.append(left, right);
      this.dossierBody.appendChild(card);
    }
  }

  private buildReveal(): void {
    const s = this.screen('reveal');
    s.classList.add('reveal-screen');
    const p = document.createElement('div');
    p.className = 'reveal-panel';
    this.revealTitle = document.createElement('div');
    this.revealTitle.className = 'reveal-title';
    this.revealSub = document.createElement('div');
    this.revealSub.className = 'reveal-sub';
    this.revealBody = document.createElement('div');
    this.revealBody.className = 'reveal-body';
    this.revealCountdown = document.createElement('div');
    this.revealCountdown.className = 'reveal-countdown';
    p.append(this.revealTitle, this.revealSub, this.revealBody, this.revealCountdown);
    s.appendChild(p);
  }

  private revealTitle!: HTMLDivElement;
  private revealSub!: HTMLDivElement;
  private revealBody!: HTMLDivElement;
  private revealCountdown!: HTMLDivElement;

  /** Show the cinematic role reveal. Nobody moves until it ends. */
  showRoleReveal(role: 'ghost' | 'survivor', revealEndsAt: number, solo: boolean): void {
    this.show('reveal');
    if (role === 'ghost') {
      this.revealTitle.textContent = 'YOU ARE THE HEADMASTER';
      this.revealTitle.className = 'reveal-title ghost';
      this.revealSub.textContent = 'YOUR SCHOOL. YOUR RULES.';
      this.revealBody.innerHTML = `
        <p>Prevent the survivors from escaping.</p>
        <p class="reveal-controls">WASD move · Mouse look · Shift surge<br>Q manifest · R hunt · 1–6 abilities<br>Left click attack / confirm · Right click cancel</p>
        <p class="reveal-tip">You are invisible in spirit form. Listen for the careless — sprinting, doors, repairs make noise.</p>`;
    } else {
      this.revealTitle.textContent = 'YOU ARE A SURVIVOR';
      this.revealTitle.className = 'reveal-title survivor';
      this.revealSub.textContent = 'TRUST CAREFULLY. ESCAPE BEFORE THE LAST BELL.';
      this.revealBody.innerHTML = `
        <p>${solo ? 'You are hunted alone. Restore power, break the chain and escape.' : 'Restore power. Break the chain. Escape.'}</p>
        <p class="reveal-controls">WASD move · Mouse look · Shift sprint · E interact<br>F flashlight · 1–4 use item · Tab objectives</p>
        <p class="reveal-tip">One of your friends is the ghost. Watch for the one who walks wrong.</p>`;
    }
    const tick = (): void => {
      const remain = Math.max(0, Math.ceil((revealEndsAt - Date.now()) / 1000));
      this.revealCountdown.textContent = remain > 0 ? String(remain) : '…';
      if (remain > 0 && this.current === 'reveal') window.setTimeout(tick, 200);
    };
    tick();
  }

  // ------------------------------------------------------------------
  // Results
  // ------------------------------------------------------------------

  private buildResults(): void {
    const s = this.screen('results');
    const p = document.createElement('div');
    p.className = 'panel wide';
    this.resultsBody = document.createElement('div');
    p.appendChild(this.resultsBody);
    s.appendChild(p);
  }

  renderResults(opts: {
    state: GameStateLike;
    myId: string;
    xpGained: number;
    newAchievements: string[];
    ghostName: string;
  }): void {
    const { state, myId, xpGained, newAchievements, ghostName } = opts;
    this.resultsBody.innerHTML = '';
    const survivorsWon = state.winner === 'survivors';
    const title = document.createElement('div');
    title.className = `results-title ${survivorsWon ? 'win' : 'lose'}`;
    title.textContent = survivorsWon ? 'THE NIGHT RELEASES YOU' : 'THE BELL TOLLS FOR YOU';
    const sub = document.createElement('div');
    sub.className = 'results-sub';
    sub.textContent = state.escape?.coach && survivorsWon ? `${state.escapedCount} made it past the gate.` : state.escape?.dawn && survivorsWon ? `6:00 AM · ${state.aliveCount} survived the night.` : survivorsWon
      ? state.escape?.mode==='helicopter'
        ? `${state.escapedCount} of you escaped by helicopter.`
        : `${state.escapedCount} of you escaped through the main gate.`
      : `${ghostName} keeps the school. Forever.`;
    this.resultsBody.append(title, sub);

    const table = document.createElement('table');
    table.className = 'results-table';
    table.innerHTML = '<tr><th>Player</th><th>Fate</th><th>Objectives</th><th>Items</th><th>Revives</th><th>Assists</th></tr>';
    let mostHelpful = '';
    let bestScore = -1;
    state.players.forEach((pl) => {
      const fate = state.escape?.dawn && !pl.connected ? 'Offline' : pl.state === 3 ? 'Escaped' : pl.state === 2 ? 'Taken' : pl.state === 1 ? 'Fallen' : 'Survived';
      const tr = document.createElement('tr');
      tr.innerHTML = `<td></td><td>${fate}</td><td>${pl.objectivesDone}</td><td>${pl.itemsCollected}</td><td>${pl.rescues}</td><td>${pl.assistCount??0}</td>`;
      tr.querySelector('td')!.textContent = pl.name + (pl.isHost ? ' ★' : '');
      table.appendChild(tr);
      const score = pl.helpfulScore;
      if (score > bestScore) {
        bestScore = score;
        mostHelpful = pl.name;
      }
    });
    this.resultsBody.appendChild(table);

    const stats = document.createElement('div');
    stats.className = 'results-stats';
    const myPlayer = state.players.get(myId);
    // V0.2 hunt aggregates (ghost player + team totals).
    let hunts = 0;
    let traps = 0;
    let attacks = 0;
    let revives = 0;
    let escapes = 0;
    state.players.forEach((pl) => {
      hunts += pl.statHunts ?? 0;
      traps += pl.statTraps ?? 0;
      attacks += pl.statAttacks ?? 0;
      revives += pl.rescues ?? 0;
      if (pl.state === 3) escapes++;
    });
    const detailText =
      state.winDetail === 'allEscaped'
        ? 'Every survivor escaped.'
        : state.winDetail === 'partial'
          ? 'Partial success — some escaped, some were taken.'
          : state.winDetail === 'allEliminated'
            ? 'Every survivor was taken.'
            : state.winDetail === 'timeout'
              ? 'The bell tolled — time ran out.'
              : '';
    stats.innerHTML = `
      <div>Ghost: <b>${ghostName}</b></div>
      <div>Duration: <b>${formatTime(state.matchTime)}</b></div>
      ${state.escape?.coach?'<div>Route · School bus</div>':state.escape?.dawn?'<div>Goal · Survive until dawn</div>':`<div>Fuses installed: <b>${state.fusesInserted}/${state.fusesRequired ?? 3}</b></div>
      <div>Power restored: <b>${state.powerOn ? 'Yes' : 'No'}</b></div>
      <div>Escape route: <b>${state.escape?.mode==='helicopter'?'Helicopter':'Main Gate'}</b></div>`}
      <div>Successful revivals: <b>${revives}</b></div>
      <div>Successful escapes: <b>${escapes}</b></div>
      <div>Most helpful <b data-helper></b></div>
      ${detailText ? `<div>Outcome: <b>${detailText}</b></div>` : ''}`;
    stats.querySelector('[data-helper]')!.textContent=mostHelpful || '—';
    this.resultsBody.appendChild(stats);

    const xp = document.createElement('div');
    xp.className = 'xp-line';
    xp.textContent = `+${xpGained} XP · you are level ${levelForXp(this.profile.xp)}`;
    this.resultsBody.appendChild(xp);
    if (newAchievements.length > 0) {
      const ach = document.createElement('p');
      ach.className = 'hint-text';
      ach.style.textAlign = 'center';
      ach.textContent = `Achievement unlocked: ${newAchievements.join(' · ')}`;
      this.resultsBody.appendChild(ach);
    }

    const btnRow = document.createElement('div');
    let voted = myPlayer?.voteRematch ?? false;
    const again=this.btn(voted?'VOTED ✓':'PLAY AGAIN','primary',()=>{
      voted=!voted;
      again.textContent=voted?'VOTED ✓':'PLAY AGAIN';
      this.handlers.onRematchVote(voted,false);
    });
    btnRow.append(again);
    if(myPlayer?.isHost) btnRow.append(this.btn('RETURN TO LOBBY','',()=>this.handlers.onReturnToLobby()));
    btnRow.append(this.btn('LEAVE ROOM','danger',()=>this.handlers.onLeaveRoom()));
    this.resultsBody.appendChild(btnRow);
    const hint = document.createElement('p');
    hint.className = 'hint-text';
    hint.style.textAlign = 'center';
    hint.textContent = 'A rematch starts when every connected player votes. Item locations can change each match.';
    this.resultsBody.appendChild(hint);
  }

  // ------------------------------------------------------------------
  // Reconnect banner + toast
  // ------------------------------------------------------------------

  private buildReconnectBanner(): void {
    const el = document.createElement('div');
    el.className = 'center-banner';
    el.id = 'reconnect-banner';
    el.style.display = 'none';
    el.innerHTML = '<div class="spin"></div><div id="reconnect-text">Reconnecting…</div>';
    this.root.appendChild(el);
  }

  showReconnect(show: boolean, text = 'Connection lost — reconnecting…'): void {
    const el = this.root.querySelector<HTMLDivElement>('#reconnect-banner')!;
    el.style.display = show ? 'block' : 'none';
    const t = el.querySelector<HTMLDivElement>('#reconnect-text')!;
    t.textContent = text;
  }

  toast(message: string): void {
    let el = this.root.querySelector<HTMLDivElement>('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.style.cssText =
        'position:absolute;left:50%;bottom:calc(24px + var(--safe-bottom));transform:translateX(-50%);background:rgba(8,10,13,0.92);border:1px solid #2c343e;padding:10px 18px;border-radius:8px;z-index:60;font-size:14px;max-width:92vw;text-align:center;';
      this.root.appendChild(el);
    }
    el.textContent = message;
    el.style.display = 'block';
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      el!.style.display = 'none';
    }, 3200);
  }

  /** Big countdown number (3..2..1) in the lobby. */
  showLobbyCountdown(n: number): void {
    this.lobbyHint.textContent = `Match starting in ${n}…`;
  }
}

function meIsHostLocal(state: GameStateLike, myId: string): boolean {
  const me = state.players.get(myId);
  return me?.isHost ?? false;
}

export function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export { QUICK_PHRASES, COLORS, MSG_CHAT, MSG_KICK, MSG_READY, MSG_SETTINGS, MSG_START };
export type { GraphicsPreset };

function escapeUi(v: string): string {
  return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
