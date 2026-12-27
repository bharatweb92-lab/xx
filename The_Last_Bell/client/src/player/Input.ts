/**
 * Unified input: keyboard + mouse (pointer lock) on desktop, virtual
 * joystick + touch-look + action buttons on mobile. Produces an input
 * intention sample consumed by the local player and sent to the server.
 */
import type { ControlSettings, InputMode } from '../../../shared/configuration.js';

export interface InputSample {
  mx: number; // strafe -1..1
  mz: number; // forward -1..1
  sprint: boolean;
  crouch: boolean;
  interactPressed: boolean; // E/tap pressed this frame
  interactHeld: boolean;
  flashlightPressed: boolean;
  /** V0.5.1 — cycle the beam mode (LOW → NORMAL → BOOST). */
  flashModePressed: boolean;
  dropPressed: boolean;
  slotPressed: number; // -1, or 0..3
  /** V0.2 ghost controls: ability key pressed this frame ('' = none). */
  ghostAbilityPressed: string;
  /** V0.2 ghost controls: attack clicked this frame. */
  ghostAttackPressed: boolean;
  /** V0.2 ghost controls: cancel targeting (right click). */
  ghostCancelPressed: boolean;
}

export interface InputCallbacks {
  onLook: (dx: number, dy: number) => void;
  onPause: () => void;
  onQuickChat: () => void;
  onChat: () => void;
  onObjectives: () => void;
  onTogglePerf: () => void;
  /** V0.3 dev overlay: draw the navigation graph. */
  onToggleNav?: () => void;
  /** V0.4 — use an investigation tool (emf, thermometer, radio, uv, camera, motion, sound). */
  onUseTool?: (tool: string) => void;
  /** V0.4 — open/close the ghost journal. */
  onJournal?: () => void;
  /** V0.5 — open/close the mission journal. */
  onMissionJournal?: () => void;
  /** V0.5 — a key the puzzle panel wants first (returns true when consumed). */
  onUiKey?: (e: KeyboardEvent) => boolean;
  /** V0.4 — dev-only AI overlay (F10). */
  onToggleAiDebug?: () => void;
  /** V0.5.1 — the layout changed because the input device changed. */
  onInputModeChanged?: (touch: boolean) => void;
  onAnyInput: () => void;
}

export class InputManager {
  private keys = new Set<string>();
  private controls: ControlSettings;
  private cb: InputCallbacks;
  private canvas: HTMLCanvasElement;
  locked = false;
  enabled = false; // gameplay input enabled (false in menus)

  // Mobile state (written by MobileControls).
  touchMoveX = 0;
  touchMoveZ = 0;
  touchSprint = false;
  touchCrouch = false;
  mobileInteractQueued = false;
  mobileInteractHeld = false;
  mobileFlashQueued = false;
  mobileDropQueued = false;
  mobileSlotQueued = -1;
  isTouchDevice = false;
  // V0.2 mobile ghost actions (written by MobileControls).
  mobileGhostAbility = '';
  mobileGhostAttackQueued = false;
  mobileGhostCancelQueued = false;
  /** V0.2: true while the local player IS the ghost — keys reroute. */
  ghostMode = false;

  // Edge-trigger latches.
  private interactPressedLatch = false;
  private flashPressedLatch = false;
  private dropPressedLatch = false;
  private flashModePressedLatch = false;
  private slotLatch = -1;
  // V0.2 ghost latches.
  private ghostAbilityLatch = '';
  private ghostAttackLatch = false;
  private ghostCancelLatch = false;
  private sprintToggled = false;
  private crouchToggled = false;
  private lookDx = 0;
  private lookDy = 0;

  constructor(canvas: HTMLCanvasElement, controls: ControlSettings, cb: InputCallbacks) {
    this.canvas = canvas;
    this.controls = controls;
    this.cb = cb;
    this.isTouchDevice = InputManager.detectTouch(controls.inputMode ?? 'auto');
    this.bind();
  }

  /**
   * V0.5.1 — real input-device detection. AUTO trusts the hardware (a coarse
   * pointer plus touch points means a phone/tablet); the settings can force
   * either layout for testing or for tablets with a keyboard attached.
   */
  static detectTouch(mode: InputMode = 'auto'): boolean {
    if (mode === 'touch') return true;
    if (mode === 'keyboard') return false;
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 820;
    return hasTouch && (coarse || smallScreen);
  }

  applyControls(c: ControlSettings): void {
    const wasTouch = this.isTouchDevice;
    this.isTouchDevice = InputManager.detectTouch(c.inputMode ?? 'auto');
    if (wasTouch !== this.isTouchDevice) this.cb.onInputModeChanged?.(this.isTouchDevice);
    this.controls = c;
  }

  private bind(): void {
    window.addEventListener('keydown', (e) => {
      if (this.isTyping() || document.querySelector('dialog[open]')) return;
      if (e.code === 'F3') {
        e.preventDefault();
        this.cb.onTogglePerf();
        return;
      }
      // V0.3 — F9 visualises the multi-floor navigation graph (dev tool).
      if (e.code === 'F9') {
        e.preventDefault();
        this.cb.onToggleNav?.();
        return;
      }
      // V0.4 — F10: developer AI overlay (the server still gates the payload).
      if (e.code === 'F10') {
        e.preventDefault();
        this.cb.onToggleAiDebug?.();
        return;
      }
      // A modal panel (puzzle, journal) gets first refusal on every key.
      if (this.cb.onUiKey?.(e)) {
        e.preventDefault();
        return;
      }
      if (!this.enabled) return;
      this.cb.onAnyInput();
      switch (e.code) {
        case 'KeyE':
          if (!e.repeat) this.interactPressedLatch = true;
          this.keys.add('KeyE');
          break;
        case 'KeyF':
          if (!e.repeat && !this.ghostMode) this.flashPressedLatch = true;
          break;
        case 'KeyG':
          if (!e.repeat && !this.ghostMode) this.dropPressedLatch = true;
          break;
        case 'KeyL':
          if (!e.repeat && !this.ghostMode) this.flashModePressedLatch = true;
          break;
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
          if (!e.repeat) {
            if (this.ghostMode) {
              const ghostMap: Record<number, string> = { 1: 'teleport', 2: 'blackout', 3: 'curse', 4: 'footsteps' };
              this.ghostAbilityLatch = ghostMap[Number(e.code.slice(5))] ?? '';
            } else {
              this.slotLatch = Number(e.code.slice(5)) - 1;
            }
          }
          break;
        case 'Digit5':
        case 'Digit6':
          if (!e.repeat) {
            if (this.ghostMode) {
              const ghostMap: Record<number, string> = { 5: 'trap', 6: 'imitate' };
              this.ghostAbilityLatch = ghostMap[Number(e.code.slice(5))] ?? '';
            } else {
              // V0.4 investigation tools (survivor only).
              this.cb.onUseTool?.(Number(e.code.slice(5)) === 5 ? 'emf' : 'thermometer');
            }
          }
          break;
        case 'Digit7':
        case 'Digit8':
        case 'Digit9':
        case 'Digit0':
          if (!e.repeat && !this.ghostMode) {
            const toolMap: Record<string, string> = {
              Digit7: 'radio',
              Digit8: 'uv',
              Digit9: 'camera',
              Digit0: 'motion',
            };
            this.cb.onUseTool?.(toolMap[e.code] ?? 'emf');
          }
          break;
        case 'Minus':
        case 'NumpadSubtract':
          if (!e.repeat && !this.ghostMode) this.cb.onUseTool?.('sound');
          break;
        case 'KeyJ':
          if (!e.repeat) this.cb.onJournal?.();
          break;
        case 'KeyM':
          if (!e.repeat) this.cb.onMissionJournal?.();
          break;
        case 'KeyQ':
          if (!e.repeat) {
            if (this.ghostMode) this.ghostAbilityLatch = 'manifest';
            else this.cb.onQuickChat();
          }
          break;
        case 'KeyR':
          if (!e.repeat && this.ghostMode) this.ghostAbilityLatch = 'hunt';
          break;
        case 'KeyT':
        case 'Enter':
          if (!e.repeat) this.cb.onChat();
          break;
        case 'Tab':
          e.preventDefault();
          if (!e.repeat) this.cb.onObjectives();
          break;
        case 'Escape':
          if (!e.repeat) this.cb.onPause();
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          if (!e.repeat && this.controls.toggleSprint) this.sprintToggled = !this.sprintToggled;
          this.keys.add(e.code);
          break;
        case 'ControlLeft':
        case 'ControlRight':
        case 'KeyC':
          e.preventDefault();
          if (!e.repeat && this.controls.toggleCrouch) this.crouchToggled = !this.crouchToggled;
          this.keys.add(e.code);
          break;
        default:
          this.keys.add(e.code);
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.keys.clear());

    // Mouse look via pointer lock.
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || !this.enabled) return;
      const s = 0.0022 * this.controls.mouseSensitivity;
      this.lookDx += -e.movementX * s;
      this.lookDy += -e.movementY * s * (this.controls.invertY ? -1 : 1);
    });
    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.locked || !this.enabled) return;
      if (e.button === 0) this.ghostAttackLatch = true;
      if (e.button === 2) this.ghostCancelLatch = true;
    });
    this.canvas.addEventListener('contextmenu', (e) => {
      if (this.enabled) e.preventDefault();
    });
    this.canvas.addEventListener('click', () => {
      this.cb.onAnyInput();
      if (this.enabled && !this.locked && !this.isTouchDevice) {
        this.canvas.requestPointerLock();
      }
    });
  }

  private isTyping(): boolean {
    const el = document.activeElement;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
  }

  requestLock(): void {
    if (!this.isTouchDevice && this.enabled && !this.locked) {
      this.canvas.requestPointerLock();
    }
  }

  exitLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Touch look delta (from MobileControls). */
  addTouchLook(dx: number, dy: number): void {
    const s = 0.0042 * this.controls.touchSensitivity;
    this.lookDx += -dx * s;
    this.lookDy += -dy * s * (this.controls.invertY ? -1 : 1);
  }

  sample(): InputSample {
    const k = this.keys;
    let mx = 0;
    let mz = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) mz += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    mx += this.touchMoveX;
    mz += this.touchMoveZ;
    mx = Math.max(-1, Math.min(1, mx));
    mz = Math.max(-1, Math.min(1, mz));

    const sprintHeld = k.has('ShiftLeft') || k.has('ShiftRight');
    const crouchHeld = k.has('ControlLeft') || k.has('ControlRight') || k.has('KeyC');
    const sprint = this.controls.toggleSprint ? this.sprintToggled || this.touchSprint : sprintHeld || this.touchSprint;
    const crouch = this.controls.toggleCrouch ? this.crouchToggled || this.touchCrouch : crouchHeld || this.touchCrouch;

    const sample: InputSample = {
      mx,
      mz,
      sprint,
      crouch,
      interactPressed: this.interactPressedLatch || this.mobileInteractQueued,
      interactHeld: k.has('KeyE') || this.mobileInteractHeld,
      flashlightPressed: this.flashPressedLatch || this.mobileFlashQueued,
      flashModePressed: this.flashModePressedLatch,
      dropPressed: this.dropPressedLatch || this.mobileDropQueued,
      slotPressed: this.slotLatch >= 0 ? this.slotLatch : this.mobileSlotQueued,
      ghostAbilityPressed: this.ghostAbilityLatch || this.mobileGhostAbility,
      ghostAttackPressed: this.ghostAttackLatch || this.mobileGhostAttackQueued,
      ghostCancelPressed: this.ghostCancelLatch || this.mobileGhostCancelQueued,
    };
    this.interactPressedLatch = false;
    this.flashPressedLatch = false;
    this.flashModePressedLatch = false;
    this.dropPressedLatch = false;
    this.slotLatch = -1;
    this.mobileInteractQueued = false;
    this.mobileFlashQueued = false;
    this.mobileDropQueued = false;
    this.mobileSlotQueued = -1;
    this.ghostAbilityLatch = '';
    this.ghostAttackLatch = false;
    this.ghostCancelLatch = false;
    this.mobileGhostAbility = '';
    this.mobileGhostAttackQueued = false;
    this.mobileGhostCancelQueued = false;
    return sample;
  }

  /** Consume accumulated look rotation. */
  consumeLook(): { dx: number; dy: number } {
    const r = { dx: this.lookDx, dy: this.lookDy };
    this.lookDx = 0;
    this.lookDy = 0;
    return r;
  }

  resetToggles(): void {
    this.sprintToggled = false;
    this.crouchToggled = false;
    this.touchSprint = false;
    this.touchCrouch = false;
  }
}
