import { arrange, bounds, position, type Box } from './layout.js';
/**
 * Mobile landscape controls: dynamic joystick (left), swipe-look (right),
 * action buttons and inventory slots. True multitouch via Pointer Events —
 * each pointer is tracked independently so move + look + interact work
 * simultaneously. Supports left-handed layout, size/opacity settings and
 * safe-area insets. Portrait orientation shows a rotate-device prompt.
 */
import type { ControlSettings } from '../../../shared/configuration.js';
import { GHOST_ABILITIES, type GhostAbilityId } from '../../../shared/constants.js';
import type { InputManager } from '../player/Input.js';

/** V0.5.2 — original inline SVG icons (no emoji, no downloads). */
export const ICONS: Record<string, string> = {
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3v14H7zm7 0h3v14h-3z" fill="currentColor"/></svg>',
  interact: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3.5a2 2 0 0 1 4 0v6.2h.6V6.2a1.8 1.8 0 1 1 3.6 0v3.5h.5V8.4a1.7 1.7 0 0 1 3.4 0V15a6 6 0 0 1-6 6h-1.2a5.4 5.4 0 0 1-4.2-2l-3.6-4.6a1.8 1.8 0 0 1 2.5-2.5L9 13.4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  flash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v3.2l-2.4 2.6v10.6a1.6 1.6 0 0 1-1.6 1.6h-2a1.6 1.6 0 0 1-1.6-1.6V8.8L7 6.2z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.4 11.4h5.2" stroke="currentColor" stroke-width="1.6"/></svg>',
  crouch: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="4.6" r="2.1" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 8v4.4l-3.3 2.2 1.4 4.9M12 12.4l3.3 2.2-1.4 4.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  wheel: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 3.8v3M12 17.2v3M3.8 12h3M17.2 12h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  journal: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14.5L12 16l-6 3.5V5A1.5 1.5 0 0 1 6 3.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  ghost: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 20V11a6 6 0 0 1 12 0v9l-2-1.6-2 1.6-2-1.6-2 1.6-2-1.6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="9.8" cy="10.6" r="1" fill="currentColor"/><circle cx="14.2" cy="10.6" r="1" fill="currentColor"/></svg>',
  tool: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5 14.5 9M16.4 3.6a4.4 4.4 0 0 0-5.9 5.2L4.4 15l4.6 4.6 6.2-6.1a4.4 4.4 0 0 0 5.2-5.9l-2.6 2.6-2.9-.6-.6-2.9z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  drop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5v11M8.4 11.2 12 14.8l3.6-3.6M5 19.5h14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5.5h15v10h-8l-4.5 4v-4h-2.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
};

export interface MobileActions {
  onPause: () => void;
  onQuick: () => void;
  onText?:()=>void;
  onObjectives: () => void;
  onInteractDown: () => void;
  onInteractUp: () => void;
  onSlot: (i: number) => void;
  /** V0.4 — open the ghost journal. */
  onJournal?: () => void;
  /** V0.4 — use an investigation tool from the mobile wheel. */
  onUseTool?: (tool: string) => void;
  /** V0.5 — open the mission journal. */
  onMissionJournal?: () => void;
}

export interface GhostMobileActions {
  onAttack: () => void;
  onManifest: () => void;
  onHunt: () => void;
  onAbility: (id: GhostAbilityId) => void;
}

export class MobileControls {
  private root: HTMLDivElement;
  private stickZone: HTMLDivElement;
  private lookZone: HTMLDivElement;
  private stickBase: HTMLDivElement;
  private stickKnob: HTMLDivElement;
  private interactBtn: HTMLButtonElement;
  private sprintBtn: HTMLButtonElement;
  private crouchBtn: HTMLButtonElement;
  private flashBtn: HTMLButtonElement;
  private dropBtn: HTMLButtonElement;
  private quickBtn: HTMLButtonElement;
  private objBtn: HTMLButtonElement;
  private journalBtn: HTMLButtonElement;
  private missionBtn: HTMLButtonElement;
  private toolBtn: HTMLButtonElement;
  private pauseBtn: HTMLButtonElement;
  private rotateOverlay: HTMLDivElement;
  private input: InputManager;
  private controls: ControlSettings;
  private actions: MobileActions;
  private stickPointer = -1;
  private lookPointer = -1;
  private stickOrigin = { x: 0, y: 0 };
  private lookLast = { x: 0, y: 0 };
  visible = false;
  private deviceTouch = false;
  private inMatch = false;
  // ---- V0.2 ghost controls ----
  private ghostMode = false;
  private utilityOverlay!: HTMLDivElement;
  private ghostActions: GhostMobileActions | null = null;
  private attackBtn: HTMLButtonElement;
  private manifestBtn: HTMLButtonElement;
  private huntBtn: HTMLButtonElement;
  private wheelBtn: HTMLButtonElement;
  private wheelOverlay: HTMLDivElement;
  private wheelButtons: { id: GhostAbilityId; el: HTMLButtonElement }[] = [];
  private wheelPointer = -1;
  private wheelHighlighted: GhostAbilityId | null = null;

  constructor(parent: HTMLElement, input: InputManager, controls: ControlSettings, actions: MobileActions) {
    this.input = input;
    this.controls = controls;
    this.actions = actions;

    this.root = document.createElement('div');
    this.root.id = 'mobile-controls';
    this.root.style.display = 'none';

    this.stickZone = document.createElement('div');
    this.stickZone.id = 'stick-zone';
    this.stickZone.className = 'touch-zone';
    this.lookZone = document.createElement('div');
    this.lookZone.id = 'look-zone';
    this.lookZone.className = 'touch-zone';
    this.root.append(this.stickZone, this.lookZone);

    this.stickBase = document.createElement('div');
    this.stickBase.className = 'stick-base';
    this.stickBase.style.display = 'none';
    this.stickKnob = document.createElement('div');
    this.stickKnob.className = 'stick-knob';
    this.stickBase.appendChild(this.stickKnob);
    this.root.appendChild(this.stickBase);

    const mkBtn = (label: string, cls: string): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = `mbtn ${cls}`;
      if (Object.values(ICONS).includes(label)) b.innerHTML = label;
      else b.textContent = label;
      b.style.pointerEvents = 'auto';
      this.root.appendChild(b);
      return b;
    };
    // V0.5.2 — exactly four permanent actions on the right, icon-only.
    this.interactBtn = mkBtn(ICONS.interact, 'big act-use');
    this.interactBtn.setAttribute('aria-label', 'Interact');
    this.crouchBtn = mkBtn(ICONS.crouch, 'small act-duck');
    this.crouchBtn.setAttribute('aria-label', 'Crouch');
    this.flashBtn = mkBtn(ICONS.flash, 'small act-flash');
    this.flashBtn.setAttribute('aria-label', 'Flashlight');
    this.wheelBtn = mkBtn(ICONS.wheel, 'small act-wheel');
    this.wheelBtn.setAttribute('aria-label', 'Utility wheel');
    // Legacy buttons still exist for the ghost layout and for keyboard parity,
    // but they are never shown permanently: the wheel drives them now.
    this.sprintBtn = mkBtn('RUN', 'small legacy');
    this.dropBtn = mkBtn('DROP', 'small legacy');
    this.quickBtn = mkBtn('💬', 'small legacy');
    this.objBtn = mkBtn('📜', 'small legacy');
    this.journalBtn = mkBtn('📖', 'small legacy');
    this.toolBtn = mkBtn('📡', 'small legacy');
    this.missionBtn = mkBtn('🗂', 'small legacy');
    for (const b of [this.sprintBtn, this.dropBtn, this.quickBtn, this.objBtn, this.journalBtn, this.toolBtn, this.missionBtn]) {
      b.style.display = 'none';
    }
    const text=mkBtn(ICONS.chat,'small text-chat');
    text.setAttribute('aria-label','Text chat');
    text.onclick=()=>this.actions.onText?.();
    this.pauseBtn = mkBtn(ICONS.pause, 'small util-pause');
    this.pauseBtn.setAttribute('aria-label', 'Pause');

    // ---- V0.2 ghost buttons (hidden until ghost mode) ----
    // The ghost reuses the same four slots with its own actions.
    this.attackBtn = mkBtn('🗡', 'big act-use ghost');
    this.manifestBtn = mkBtn('👁', 'small act-duck ghost');
    this.huntBtn = mkBtn('🔔', 'small act-flash ghost');
    for (const b of [this.attackBtn, this.manifestBtn, this.huntBtn]) b.style.display = 'none';

    // ---- V0.2 ability wheel: hold to open, drag to select, release to
    // confirm, cancel button to abort. NOT eight permanent buttons. ----
    this.wheelOverlay = document.createElement('div');
    this.wheelOverlay.id = 'ability-wheel';
    this.wheelOverlay.style.display = 'none';
    const wheelCenter = document.createElement('div');
    wheelCenter.className = 'wheel-center';
    wheelCenter.textContent = 'ABILITIES';
    this.wheelOverlay.appendChild(wheelCenter);
    for (const ability of GHOST_ABILITIES) {
      if (ability.id === 'manifest' || ability.id === 'hunt') continue; // dedicated buttons
      const b = document.createElement('button');
      b.className = 'wheel-btn';
      b.innerHTML = `<span class="wheel-icon">${ability.icon}</span><span class="wheel-name">${ability.name}</span>`;
      b.dataset.ability = ability.id;
      b.style.pointerEvents = 'none'; // selection is by drag position, not taps
      this.wheelOverlay.appendChild(b);
      this.wheelButtons.push({ id: ability.id, el: b });
    }
    const cancel = document.createElement('button');
    cancel.className = 'wheel-cancel';
    cancel.textContent = 'CANCEL';
    cancel.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.closeWheel();
    });
    this.wheelOverlay.appendChild(cancel);
    this.root.appendChild(this.wheelOverlay);

    // V0.5.2 — utility wheel: everything that used to be a permanent button
    // (drop, journals, tools, chat, objectives) lives here instead.
    this.utilityOverlay = document.createElement('div');
    this.utilityOverlay.id = 'utility-wheel';
    this.utilityOverlay.style.display = 'none';
    const utilTitle = document.createElement('div');
    utilTitle.className = 'wheel-center';
    utilTitle.textContent = 'UTILITY';
    this.utilityOverlay.appendChild(utilTitle);
    const UTIL: Array<{ id: string; label: string; icon: string; run: () => void }> = [
      { id: 'drop', label: 'Drop', icon: ICONS.drop, run: () => { this.input.mobileDropQueued = true; } },
      // V0.5.2 — no mission journal entry: Door Escape shows one objective line.
      { id: 'chat', label: 'Call out', icon: ICONS.chat, run: () => this.actions.onQuick() },
      { id: 'objectives', label: 'Summary', icon: ICONS.wheel, run: () => this.actions.onObjectives() },
    ];
    UTIL.forEach((entry, i) => {
      const b = document.createElement('button');
      b.className = 'wheel-btn util-entry';
      b.innerHTML = `<span class="wheel-icon">${entry.icon}</span><span class="wheel-name">${entry.label}</span>`;
      b.dataset.util = entry.id;
      const step = (Math.PI * 2) / UTIL.length;
      const a = -Math.PI / 2 + step * i;
      b.style.left = `calc(50% + ${Math.cos(a) * 108}px)`;
      b.style.top = `calc(50% + ${Math.sin(a) * 108}px)`;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.closeUtilityWheel();
        entry.run();
      });
      this.utilityOverlay.appendChild(b);
    });
    const utilClose = document.createElement('button');
    utilClose.className = 'wheel-cancel';
    utilClose.textContent = 'CLOSE';
    utilClose.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.closeUtilityWheel();
    });
    this.utilityOverlay.appendChild(utilClose);
    this.root.appendChild(this.utilityOverlay);

    parent.appendChild(this.root);

    // Rotate-device overlay (portrait phones).
    this.rotateOverlay = document.createElement('div');
    this.rotateOverlay.id = 'rotate-overlay';
    this.rotateOverlay.innerHTML =
      '<div class="phone">📱</div><h2>Rotate your device</h2><p>THE LAST BELL is played in landscape mode.</p>';
    this.rotateOverlay.style.display = 'none';
    document.body.appendChild(this.rotateOverlay);

    this.bind();
    this.applyControls(controls);
    window.addEventListener('resize', () => {this.layoutButtons();this.checkOrientation();});
    window.addEventListener('orientationchange', () => this.checkOrientation());
  }

  applyControls(c: ControlSettings): void {
    this.controls = c;
    // V0.5.1 — one scale for every on-screen target, plus the left-handed swap.
    this.root.style.setProperty('--ctl-scale', String(c.controlScale ?? 1));
    this.root.classList.toggle('left-handed', c.leftHanded);
    document.body.classList.toggle('left-handed', c.leftHanded);
    document.documentElement.style.setProperty('--btn-opacity', String(c.buttonOpacity));
    this.stickPointer=this.lookPointer=-1;
    this.input.touchMoveX=this.input.touchMoveZ=0;
    this.input.touchSprint=false;
    this.stickBase.classList.remove('sprinting');
    this.layoutButtons();
  }

  private stickBox?:Box;
  private layoutButtons(): void {
    const boxes=arrange(this.controls,this.controls.touchLayout??{},bounds());
    position(this.interactBtn,boxes.use);
    position(this.crouchBtn,boxes.duck);
    position(this.flashBtn,boxes.flash);
    position(this.pauseBtn,boxes.pause);
    this.pauseBtn.style.zIndex='25';
    position(this.wheelBtn,boxes.wheel);
    position(this.attackBtn,boxes.use);
    position(this.huntBtn,boxes.flash);
    position(this.manifestBtn,boxes.duck);
    const inv=document.querySelector<HTMLElement>('#hud .hud-inv');
    if(inv){
      if(this.visible && !this.ghostMode){
        position(inv,boxes.inventory);
        inv.classList.add('touch-inventory');
      }else if(inv.classList.contains('touch-inventory')){
        inv.classList.remove('touch-inventory');
        inv.removeAttribute('style');
      }
    }
    const b=this.stickBox=boxes.stick;
    const size=b.w, knob=size*.43;
    Object.assign(this.stickBase.style,{width:size+'px',height:size+'px',display:b.fixed&&!b.hidden?'block':'none'});
    Object.assign(this.stickKnob.style,{width:knob+'px',height:knob+'px'});
    this.positionStick(b.x,b.y,0,0);
    this.stickZone.removeAttribute('style');
    if(b.fixed){
      position(this.stickZone,b);
      this.stickZone.style.zIndex='1';
      this.stickZone.style.borderRadius='50%';
    }
    this.stickZone.style.display=b.hidden?'none':'block';
    this.lookZone.style.width=b.fixed||b.hidden?'100%':'58%';
  }

  private bind(): void {
    // Joystick.
    this.stickZone.addEventListener('pointerdown', (e) => {
      if (this.stickPointer !== -1) return;
      e.preventDefault();
      this.stickPointer = e.pointerId;
      this.stickZone.setPointerCapture(e.pointerId);
      this.stickOrigin = this.stickBox?.fixed ? {x:this.stickBox.x,y:this.stickBox.y} : {x:e.clientX,y:e.clientY};
      this.stickBase.style.display = 'block';
      this.positionStick(this.stickOrigin.x, this.stickOrigin.y, 0, 0);
    });
    this.stickZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointer) return;
      const dx = e.clientX - this.stickOrigin.x;
      const dy = e.clientY - this.stickOrigin.y;
      const max = (this.stickBox?.w ?? 110) * .42;
      const len = Math.hypot(dx, dy);
      const clamped = Math.min(len, max);
      const nx = len > 0 ? (dx / len) * (clamped / max) : 0;
      const ny = len > 0 ? (dy / len) * (clamped / max) : 0;
      const gain=Math.min(1.65,max/Math.max(1,clamped));
      this.input.touchMoveX = nx*gain;
      this.input.touchMoveZ = -ny*gain; // up on screen = forward
      // V0.5.2 — sprint is part of the joystick: past ~90 % of the travel the
      // survivor breaks into a run (still gated by stamina on the server).
      this.input.touchSprint = len >= max * (this.input.touchSprint ? .79 : .9);
      this.stickBase.classList.toggle('sprinting', this.input.touchSprint);
      this.positionStick(this.stickOrigin.x, this.stickOrigin.y, nx * max, ny * max);
    });
    const stickEnd = (e: PointerEvent): void => {
      if (e.pointerId !== this.stickPointer) return;
      this.stickPointer = -1;
      this.input.touchMoveX = 0;
      this.input.touchMoveZ = 0;
      this.input.touchSprint = false;
      this.stickBase.classList.remove('sprinting');
      if(this.stickBox?.fixed)this.positionStick(this.stickBox.x,this.stickBox.y,0,0);
      else this.stickBase.style.display='none';
    };
    this.stickZone.addEventListener('pointerup', stickEnd);
    this.stickZone.addEventListener('pointercancel', stickEnd);

    // Look area.
    this.lookZone.addEventListener('pointerdown', (e) => {
      if (this.lookPointer !== -1) return;
      e.preventDefault();
      this.lookPointer = e.pointerId;
      this.lookZone.setPointerCapture(e.pointerId);
      this.lookLast = { x: e.clientX, y: e.clientY };
    });
    this.lookZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointer) return;
      const dx = e.clientX - this.lookLast.x;
      const dy = e.clientY - this.lookLast.y;
      this.input.addTouchLook(dx, dy);
      this.lookLast = { x: e.clientX, y: e.clientY };
    });
    const lookEnd = (e: PointerEvent): void => {
      if (e.pointerId !== this.lookPointer) return;
      this.lookPointer = -1;
    };
    this.lookZone.addEventListener('pointerup', lookEnd);
    this.lookZone.addEventListener('pointercancel', lookEnd);

    // Buttons.
    const stop = (e: Event): void => e.preventDefault();
    this.interactBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.interactBtn.setPointerCapture(e.pointerId);
      this.input.mobileInteractQueued = true;
      this.input.mobileInteractHeld = true;
      this.actions.onInteractDown();
    });
    const interactUp = (e: Event): void => {
      stop(e);
      this.input.mobileInteractHeld = false;
      this.actions.onInteractUp();
    };
    this.interactBtn.addEventListener('pointerup', interactUp);
    this.interactBtn.addEventListener('pointercancel', interactUp);

    this.sprintBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.input.touchSprint = !this.input.touchSprint;
      this.sprintBtn.style.borderColor = this.input.touchSprint ? '#8B9D91' : 'rgba(217,213,202,0.4)';
    });
    this.crouchBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.input.touchCrouch = !this.input.touchCrouch;
      this.crouchBtn.style.borderColor = this.input.touchCrouch ? '#8B9D91' : 'rgba(217,213,202,0.4)';
    });
    this.flashBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.input.mobileFlashQueued = true;
    });
    this.dropBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.input.mobileDropQueued = true;
    });
    this.quickBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.actions.onQuick();
    });
    this.objBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.actions.onObjectives();
    });
    this.journalBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.actions.onJournal?.();
    });
    this.missionBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.actions.onMissionJournal?.();
    });
    this.toolBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.actions.onUseTool?.('emf');
    });
    this.pauseBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.actions.onPause();
    });

    // V0.5.2 — tap opens the utility wheel; holding it opens the ghost ability
    // wheel in hunt mode. One button, two meanings, no extra clutter.
    let wheelHoldTimer = 0;
    let wheelHeld = false;
    this.wheelBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      wheelHeld = false;
      wheelHoldTimer = window.setTimeout(() => {
        wheelHeld = true;
        if (this.ghostMode) this.openWheel();
        else this.openUtilityWheel();
      }, 180);
    });
    const wheelUp = (e: Event): void => {
      stop(e);
      window.clearTimeout(wheelHoldTimer);
      if (wheelHeld) return;
      if (this.ghostMode) this.openWheel();
      else if (this.isUtilityWheelOpen()) this.closeUtilityWheel();
      else this.openUtilityWheel();
    };
    this.wheelBtn.addEventListener('pointerup', wheelUp);
    this.wheelBtn.addEventListener('pointercancel', () => window.clearTimeout(wheelHoldTimer));

    // ---- V0.2 ghost buttons ----
    this.attackBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.input.mobileGhostAttackQueued = true;
      this.ghostActions?.onAttack();
    });
    this.manifestBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.ghostActions?.onManifest();
    });
    this.huntBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      this.ghostActions?.onHunt();
    });
    // Ability wheel: hold to open, drag to select, release to confirm.
    this.wheelBtn.addEventListener('pointerdown', (e) => {
      stop(e);
      if (!this.ghostMode) return;
      if (this.wheelPointer !== -1) return;
      this.wheelPointer = e.pointerId;
      this.wheelBtn.setPointerCapture(e.pointerId);
      this.openWheel();
      this.updateWheelSelection(e.clientX, e.clientY);
    });
    this.wheelBtn.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.wheelPointer) return;
      this.updateWheelSelection(e.clientX, e.clientY);
    });
    const wheelEnd = (e: PointerEvent): void => {
      if (e.pointerId !== this.wheelPointer) return;
      this.wheelPointer = -1;
      const id = this.wheelHighlighted;
      this.closeWheel();
      if (id) this.ghostActions?.onAbility(id);
    };
    this.wheelBtn.addEventListener('pointerup', wheelEnd);
    this.wheelBtn.addEventListener('pointercancel', wheelEnd);

    // Prevent page scroll/zoom gestures during gameplay.
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('touchmove', (e) => {
      if (this.visible && !(e.target as Element)?.closest?.(".layout-editor")) e.preventDefault();
    }, { passive: false });
  }

  private positionStick(cx: number, cy: number, kx: number, ky: number): void {
    const rect = this.root.getBoundingClientRect();
    const size = parseFloat(this.stickBase.style.width) || 110;
    this.stickBase.style.left = `${cx - rect.left - size / 2}px`;
    this.stickBase.style.top = `${cy - rect.top - size / 2}px`;
    const knob = parseFloat(this.stickKnob.style.width) || 48;
    this.stickKnob.style.left = `${(size - knob) / 2 + kx}px`;
    this.stickKnob.style.top = `${(size - knob) / 2 + ky}px`;
  }

  /**
   * V0.2: swap the survivor control layout for the ghost layout (joystick +
   * look stay; attack/manifest/hunt/wheel replace the survivor buttons).
   */
  setGhostMode(v: boolean, actions?: GhostMobileActions): void {
    this.ghostMode = v;
    this.layoutButtons();
    if (actions) this.ghostActions = actions;
    if (!v) this.ghostActions = null;
    const survivorBtns = [this.interactBtn, this.crouchBtn, this.flashBtn, this.dropBtn, this.journalBtn, this.toolBtn, this.missionBtn];
    const ghostBtns = [this.attackBtn, this.manifestBtn, this.huntBtn];
    for (const b of survivorBtns) b.style.display = v ? 'none' : '';
    for (const b of ghostBtns) b.style.display = v ? '' : 'none';
    if (v) {
      // The ghost has no inventory, battery or crouch — the sprint toggle
      // becomes spirit acceleration.
      this.sprintBtn.textContent = 'SURGE';
    } else {
      this.sprintBtn.textContent = 'RUN';
      this.closeWheel();
    }
  }

  private openWheel(): void {
    this.wheelOverlay.style.display = 'flex';
    this.wheelHighlighted = null;
    this.layoutWheel();
    for (const { el } of this.wheelButtons) el.classList.remove('highlighted');
  }

  /** Arrange the ability buttons evenly on a ring around the wheel centre. */
  private layoutWheel(): void {
    const n = this.wheelButtons.length;
    if (n === 0) return;
    const radius = Math.min(window.innerWidth, window.innerHeight) * 0.22;
    this.wheelButtons.forEach(({ el }, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      el.style.left = `calc(50% + ${Math.cos(a) * radius}px)`;
      el.style.top = `calc(55% + ${Math.sin(a) * radius}px)`;
    });
  }

  private closeWheel(): void {
    this.wheelOverlay.style.display = 'none';
    this.wheelHighlighted = null;
    this.wheelPointer = -1;
  }

  private updateWheelSelection(clientX: number, clientY: number): void {
    // Pick the wheel button nearest the drag point (within the overlay).
    let best: GhostAbilityId | null = null;
    let bestD = Infinity;
    for (const { id, el } of this.wheelButtons) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.hypot(clientX - cx, clientY - cy);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    // Only select when the finger is reasonably close to a button.
    this.wheelHighlighted = bestD < 90 ? best : null;
    for (const { id, el } of this.wheelButtons) {
      el.classList.toggle('highlighted', id === this.wheelHighlighted);
    }
  }

  setInteractLabel(label: string): void {
    this.interactBtn.setAttribute('aria-label', label || 'Interact');
  }

  /**
   * V0.5.1 — two separate gates. `setVisible` answers "is this a touch device?",
   * `setInMatch` answers "are we actually playing?". Both must be true before a
   * touch zone is allowed on screen: the joystick and look zones cover half the
   * viewport each and would otherwise swallow taps meant for the menu, lobby or
   * results screen (they did exactly that before this fix).
   */
  /** V0.5.2 — the utility wheel replaces the old permanent utility buttons. */
  openUtilityWheel(): void {
    if (!this.visible || this.ghostMode) return;
    this.utilityOverlay.style.display = 'flex';
  }

  closeUtilityWheel(): void {
    this.utilityOverlay.style.display = 'none';
  }

  isUtilityWheelOpen(): boolean {
    return this.utilityOverlay?.style.display !== 'none';
  }

  setVisible(v: boolean): void {
    this.deviceTouch = v;
    this.refreshVisibility();
  }

  setInMatch(v: boolean): void {
    this.inMatch = v;
    this.refreshVisibility();
  }

  private refreshVisibility(): void {
    const v = this.deviceTouch && this.inMatch;
    this.visible = v;
    this.root.style.display = v ? 'block' : 'none';
    this.layoutButtons();
    if (!v) {
      this.input.touchMoveX = 0;
      this.input.touchMoveZ = 0;
      this.input.touchSprint = false;
      this.input.touchCrouch = false;
      this.sprintBtn.style.borderColor = 'rgba(217,213,202,0.4)';
      this.crouchBtn.style.borderColor = 'rgba(217,213,202,0.4)';
    }
    this.checkOrientation();
  }

  /** Show the rotate prompt on portrait touch devices while playing. */
  checkOrientation(): void {
    if (!this.input.isTouchDevice || !this.visible) {
      this.rotateOverlay.style.display = 'none';
      return;
    }
    const portrait = window.innerHeight > window.innerWidth;
    this.rotateOverlay.style.display = portrait ? 'flex' : 'none';
  }

  dispose(): void {
    this.root.remove();
    this.rotateOverlay.remove();
  }
}
