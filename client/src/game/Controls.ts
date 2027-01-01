// Unified keyboard / mouse / touch / gamepad input.
export interface InputState {
  moveX: number; moveY: number;      // strafe, forward (keyboard+joystick merged)
  sprint: boolean; jumpPressed: boolean; crouch: boolean;
  attackPressed: boolean; attackHeld: boolean; aimHeld: boolean; reloadPressed: boolean;
  interactPressed: boolean; enterPressed: boolean; phonePressed: boolean; mapPressed: boolean;
  chatPressed: boolean; pausePressed: boolean; cameraPressed: boolean;
  hornHeld: boolean; lightsPressed: boolean; handbrake: boolean;
  throttle: number; steer: number;   // driving axis -1..1
  camDX: number; camDY: number;      // accumulated camera delta (consumed each frame)
  emoteIndex: number;                // -1 none, 0..4
}
export class Controls {
  s: InputState = {
    moveX: 0, moveY: 0, sprint: false, jumpPressed: false, crouch: false,
    attackPressed: false, attackHeld: false, aimHeld: false, reloadPressed: false,
    interactPressed: false, enterPressed: false, phonePressed: false, mapPressed: false,
    chatPressed: false, pausePressed: false, cameraPressed: false,
    hornHeld: false, lightsPressed: false, handbrake: false,
    throttle: 0, steer: 0, camDX: 0, camDY: 0, emoteIndex: -1,
  };
  private keys = new Set<string>();
  touch = { enabled: false, joyX: 0, joyY: 0, attack: false, sprint: false, gas: 0, brake: 0, steerL: false, steerR: false, hand: false, horn: false };
  private camPointer: { id: number; x: number; y: number } | null = null;
  private mouseDownL = false;
  pointerLocked = false;
  onFirstGesture: (() => void) | null = null;
  private gestured = false;
  gyroSteer = 0;

  constructor(private camArea: HTMLElement | null, private canvas: HTMLCanvasElement | null) {
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseDownL = false; });
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === this.canvas; });
    window.addEventListener('mousemove', (e) => {
      if (this.pointerLocked) { this.s.camDX += e.movementX; this.s.camDY += e.movementY; }
    });
    if (canvas) {
      canvas.addEventListener('mousedown', (e) => {
        this.gesture();
        if (e.button === 0) { this.mouseDownL = true; this.s.attackHeld = true; this.s.attackPressed = true; }
        if (e.button === 2) this.s.aimHeld = true;
      });
      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) { this.mouseDownL = false; this.s.attackHeld = false; }
        if (e.button === 2) this.s.aimHeld = false;
      });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    if (camArea) {
      camArea.addEventListener('pointerdown', (e) => {
        this.gesture();
        if (this.camPointer) return;
        this.camPointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
        camArea.setPointerCapture(e.pointerId);
      });
      camArea.addEventListener('pointermove', (e) => {
        if (!this.camPointer || e.pointerId !== this.camPointer.id) return;
        this.s.camDX += (e.clientX - this.camPointer.x) * 2.4;
        this.s.camDY += (e.clientY - this.camPointer.y) * 2.4;
        this.camPointer.x = e.clientX; this.camPointer.y = e.clientY;
      });
      const end = (e: PointerEvent) => { if (this.camPointer && e.pointerId === this.camPointer.id) this.camPointer = null; };
      camArea.addEventListener('pointerup', end); camArea.addEventListener('pointercancel', end);
    }
    window.addEventListener('deviceorientation', (e) => {
      if (e.gamma !== null) this.gyroSteer = Math.max(-1, Math.min(1, e.gamma / 35));
    }, true);
  }
  gesture() { if (!this.gestured) { this.gestured = true; this.onFirstGesture?.(); } }
  lockPointer() {
    try {
      const p = this.canvas?.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    } catch { /* unsupported / too soon after unlock */ }
  }
  unlockPointer() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch { /* noop */ } }

  private key(e: KeyboardEvent, down: boolean) {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      if (e.code === 'Enter' || e.code === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    this.gesture();
    const code = e.code;
    if (down) {
      this.keys.add(code);
      switch (code) {
        case 'Space': this.s.jumpPressed = true; e.preventDefault(); break;
        case 'KeyF': this.s.enterPressed = true; break;
        case 'KeyE': this.s.interactPressed = true; break;
        case 'KeyR': this.s.reloadPressed = true; break;
        case 'KeyP': this.s.phonePressed = true; break;
        case 'KeyM': this.s.mapPressed = true; break;
        case 'KeyT': this.s.chatPressed = true; break;
        case 'KeyC': if (!e.ctrlKey && !e.metaKey) this.s.cameraPressed = true; break;
        case 'KeyV': this.s.cameraPressed = true; break;
        case 'KeyL': this.s.lightsPressed = true; break;
        case 'Escape': this.s.pausePressed = true; break;
        case 'Tab': e.preventDefault(); this.s.reloadPressed = this.s.reloadPressed; this.s.chatPressed = this.s.chatPressed; (window as unknown as { __aowTab?: boolean }).__aowTab = true; break;
        case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5':
          this.s.emoteIndex = parseInt(code.slice(-1), 10) - 1; break;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
    } else this.keys.delete(code);
    void code;
  }

  pollGamepad() {
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of gps) {
      if (!gp) continue;
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.abs(ax) > 0.15) this.s.camDX += ax * 6;
      if (Math.abs(ay) > 0.15) this.s.camDY += ay * 6;
      if (gp.buttons[0]?.pressed) this.s.jumpPressed = true;
      if (gp.buttons[2]?.pressed) this.s.attackPressed = true;
      if (gp.buttons[3]?.pressed) this.s.enterPressed = true;
      if (gp.buttons[9]?.pressed) this.s.pausePressed = true;
      return { ax, ay, rt: gp.buttons[7]?.value || 0, lt: gp.buttons[6]?.value || 0 };
    }
    return null;
  }

  /** Merge all sources into InputState for this frame. Returns gamepad axes for driving. */
  update(): { padX: number; padY: number; padRT: number; padLT: number } {
    const k = this.keys;
    const has = (...codes: string[]) => codes.some(c => k.has(c));
    let mx = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0);
    let my = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
    if (this.touch.enabled) { mx += this.touch.joyX; my += -this.touch.joyY; }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    this.s.moveX = mx; this.s.moveY = my;
    this.s.sprint = has('ShiftLeft', 'ShiftRight') || this.touch.sprint;
    this.s.crouch = has('ControlLeft', 'ControlRight') || has('KeyC') && k.has('KeyC');
    this.s.hornHeld = has('KeyH') || this.touch.horn;
    this.s.handbrake = has('Space') && false; // space is jump on foot; handbrake via touch/Shift in car handled by game
    const pad = this.pollGamepad();
    let padX = 0, padY = 0, padRT = 0, padLT = 0;
    if (pad) {
      if (Math.abs(pad.ax) > 0.18) padX = pad.ax;
      if (Math.abs(pad.ay) > 0.18) padY = -pad.ay;
      padRT = pad.rt; padLT = pad.lt;
    }
    // driving axes: keyboard
    let thr = 0, str = 0;
    if (has('KeyW', 'ArrowUp')) thr += 1;
    if (has('KeyS', 'ArrowDown')) thr -= 1;
    if (has('KeyA', 'ArrowLeft')) str -= 1;
    if (has('KeyD', 'ArrowRight')) str += 1;
    if (this.touch.enabled) {
      thr += this.touch.gas - this.touch.brake;
      if (this.touch.steerL) str -= 1;
      if (this.touch.steerR) str += 1;
      if (Math.abs(this.touch.joyX) > 0.25 && this.touch.gas === 0 && this.touch.brake === 0) str += this.touch.joyX;
    }
    thr += padRT - padLT;
    if (padX) str += padX;
    this.s.throttle = Math.max(-1, Math.min(1, thr));
    this.s.steer = Math.max(-1, Math.min(1, str)) + (Math.abs(this.gyroSteer) > 0.3 && this.touch.enabled && Math.abs(this.s.throttle) > 0 ? this.gyroSteer * 0.6 : 0);
    this.s.steer = Math.max(-1, Math.min(1, this.s.steer));
    if (this.touch.enabled && this.touch.attack) { this.s.attackHeld = true; }
    void this.mouseDownL;
    return { padX, padY, padRT, padLT };
  }
  consumeCamera(): { dx: number; dy: number } {
    const r = { dx: this.s.camDX, dy: this.s.camDY };
    this.s.camDX = 0; this.s.camDY = 0;
    return r;
  }
  clearEdges() {
    this.s.jumpPressed = false; this.s.attackPressed = false; this.s.reloadPressed = false;
    this.s.interactPressed = false; this.s.enterPressed = false; this.s.phonePressed = false;
    this.s.mapPressed = false; this.s.chatPressed = false; this.s.pausePressed = false;
    this.s.cameraPressed = false; this.s.lightsPressed = false; this.s.emoteIndex = -1;
    (window as unknown as { __aowTab?: boolean }).__aowTab = false;
  }
}
