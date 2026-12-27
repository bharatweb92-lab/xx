/**
 * V0.2 — the ghost player's dedicated HUD.
 *
 * Top centre: match timer, current form, survivors remaining.
 * Bottom centre: supernatural energy bar + the eight ability buttons with
 * circular cooldown indicators and clear unavailability reasons.
 * Bottom right: manifestation + hunt controls. Top right: noise feed.
 * Dark translucent interface, pale blue energy, red hunt accents.
 * On mobile the ability grid collapses into the ability wheel (see
 * MobileControls) — this HUD stays readable on small displays.
 */
import { GHOST_ABILITIES, GHOST_PLAYER, GhostForm } from '../../../shared/constants.js';
import type { GhostAbilityId } from '../../../shared/constants.js';
import type { GhostPrivateState } from '../../../shared/types.js';

export interface GhostHudCallbacks {
  onAbility: (id: GhostAbilityId) => void;
  onAttack: () => void;
}

export class GhostHud {
  root: HTMLDivElement;
  private timerEl: HTMLDivElement;
  private formEl: HTMLDivElement;
  private survivorsEl: HTMLDivElement;
  private energyFill: HTMLDivElement;
  private energyNum: HTMLSpanElement;
  private energyLabel: HTMLDivElement;
  private abilityBtns = new Map<GhostAbilityId, { btn: HTMLButtonElement; cd: HTMLSpanElement; reason: HTMLDivElement }>();
  private attackBtn: HTMLButtonElement;
  private huntBtn: HTMLButtonElement;
  private manifestBtn: HTMLButtonElement;
  private noiseFeed: HTMLDivElement;
  private notifyFeed: HTMLDivElement;
  private targetHint: HTMLDivElement;
  private denialToast: HTMLDivElement;
  private denialTimer = 0;
  private huntOverlay: HTMLDivElement;
  private lastState: GhostPrivateState | null = null;
  private selectedAbility: GhostAbilityId | null = null;

  constructor(parent: HTMLElement, cb: GhostHudCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'ghost-hud';
    this.root.className = 'ghost-hud';
    this.root.style.display = 'none';

    // --- Top centre: timer / form / survivors ---
    const top = document.createElement('div');
    top.className = 'gh-top';
    this.timerEl = document.createElement('div');
    this.timerEl.className = 'gh-timer';
    this.formEl = document.createElement('div');
    this.formEl.className = 'gh-form';
    this.survivorsEl = document.createElement('div');
    this.survivorsEl.className = 'gh-survivors';
    top.append(this.formEl, this.timerEl, this.survivorsEl);

    // --- Top right: noise + notifications ---
    this.noiseFeed = document.createElement('div');
    this.noiseFeed.className = 'gh-noise';
    this.notifyFeed = document.createElement('div');
    this.notifyFeed.className = 'gh-notify';

    // --- Bottom centre: energy + abilities ---
    const bottom = document.createElement('div');
    bottom.className = 'gh-bottom';
    this.energyLabel = document.createElement('div');
    this.energyLabel.className = 'gh-energy-label';
    this.energyLabel.textContent = 'SUPERNATURAL ENERGY';
    const energyBar = document.createElement('div');
    energyBar.className = 'gh-energy-bar';
    this.energyFill = document.createElement('div');
    this.energyFill.className = 'gh-energy-fill';
    this.energyNum = document.createElement('span');
    this.energyNum.className = 'gh-energy-num';
    energyBar.append(this.energyFill, this.energyNum);
    this.energyLabel.appendChild(this.energyNum);

    const grid = document.createElement('div');
    grid.className = 'gh-abilities';
    for (const ability of GHOST_ABILITIES) {
      const btn = document.createElement('button');
      btn.className = 'gh-ability';
      btn.title = `${ability.name} — ${ability.description}`;
      const icon = document.createElement('span');
      icon.className = 'gh-ability-icon';
      icon.textContent = ability.icon;
      const key = document.createElement('span');
      key.className = 'gh-ability-key';
      key.textContent = ability.key;
      const cd = document.createElement('span');
      cd.className = 'gh-ability-cd';
      const reason = document.createElement('div');
      reason.className = 'gh-ability-reason';
      const name = document.createElement('div');
      name.className = 'gh-ability-name';
      name.textContent = ability.name;
      btn.append(icon, key, cd, name, reason);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        cb.onAbility(ability.id);
      });
      grid.appendChild(btn);
      this.abilityBtns.set(ability.id, { btn, cd, reason });
    }

    // --- Bottom right: attack / manifest / hunt ---
    const actions = document.createElement('div');
    actions.className = 'gh-actions';
    this.attackBtn = document.createElement('button');
    this.attackBtn.className = 'gh-action gh-attack';
    this.attackBtn.innerHTML = '<span class="gh-action-icon">🗡</span><span>ATTACK</span><span class="gh-key">LMB</span>';
    this.attackBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cb.onAttack();
    });
    this.manifestBtn = document.createElement('button');
    this.manifestBtn.className = 'gh-action';
    this.manifestBtn.innerHTML = '<span class="gh-action-icon">👁</span><span>MANIFEST</span><span class="gh-key">Q</span>';
    this.manifestBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cb.onAbility('manifest');
    });
    this.huntBtn = document.createElement('button');
    this.huntBtn.className = 'gh-action gh-hunt';
    this.huntBtn.innerHTML = '<span class="gh-action-icon">🔔</span><span>HUNT</span><span class="gh-key">R</span>';
    this.huntBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cb.onAbility('hunt');
    });
    actions.append(this.attackBtn, this.manifestBtn, this.huntBtn);

    // --- Targeting hint + denial toast ---
    this.targetHint = document.createElement('div');
    this.targetHint.className = 'gh-target-hint';
    this.targetHint.style.display = 'none';
    this.denialToast = document.createElement('div');
    this.denialToast.className = 'gh-denial';
    this.denialToast.style.display = 'none';

    // --- Hunt red edge overlay ---
    this.huntOverlay = document.createElement('div');
    this.huntOverlay.className = 'gh-hunt-overlay';

    bottom.append(this.energyLabel, energyBar, grid);
    bottom.append(actions);
    this.root.append(this.huntOverlay, top, this.noiseFeed, this.notifyFeed, bottom, this.targetHint, this.denialToast);
    parent.appendChild(this.root);
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? 'block' : 'none';
  }

  setTargetHint(text: string | null): void {
    if (!text) {
      this.targetHint.style.display = 'none';
      return;
    }
    this.targetHint.style.display = 'block';
    this.targetHint.textContent = text;
  }

  toastDenial(reason: string): void {
    this.denialToast.textContent = reason;
    this.denialToast.style.display = 'block';
    this.denialTimer = 2;
  }

  setSelected(id: GhostAbilityId | null): void {
    this.selectedAbility = id;
  }

  /** Update from the private server state (~10/s) + per-frame timers. */
  update(dt: number, priv: GhostPrivateState | null, matchTime: number, survivorsRemaining: number): void {
    if (this.denialTimer > 0) {
      this.denialTimer -= dt;
      if (this.denialTimer <= 0) this.denialToast.style.display = 'none';
    }
    const mm = Math.floor(matchTime / 60);
    const ss = Math.floor(matchTime % 60);
    this.timerEl.textContent = `${mm}:${ss.toString().padStart(2, '0')}`;
    this.survivorsEl.textContent = `SURVIVORS REMAINING: ${survivorsRemaining}`;
    if (!priv) return;
    this.lastState = priv;

    // Form banner.
    const formNames: Record<number, string> = {
      [GhostForm.SPIRIT]: 'SPIRIT FORM — invisible',
      [GhostForm.MANIFESTED]: `MANIFESTED — ${Math.ceil(priv.manifestTimer)}s`,
      [GhostForm.HUNTING]: priv.huntTimer > 0 ? `HUNTING — ${Math.ceil(priv.huntTimer)}s` : 'THE BELL IS RINGING…',
      [GhostForm.RECOVERY]: 'RECOVERING',
      [GhostForm.STUNNED]: `STUNNED — ${Math.ceil(priv.stunTimer)}s`,
    };
    this.formEl.textContent = formNames[priv.form] ?? '';
    this.formEl.className = `gh-form gh-form-${priv.form}`;
    this.huntOverlay.style.opacity = priv.form === GhostForm.HUNTING ? '1' : '0';

    // Energy.
    const pct = Math.max(0, Math.min(100, (priv.energy / GHOST_PLAYER.MAX_ENERGY) * 100));
    this.energyFill.style.width = `${pct}%`;
    this.energyNum.textContent = `${Math.floor(priv.energy)} / ${GHOST_PLAYER.MAX_ENERGY}`;
    this.energyFill.classList.toggle('low', priv.energy < 20);
    this.energyLabel.textContent = priv.campPenalty ? 'SUPERNATURAL ENERGY — CAMPING PENALTY' : 'SUPERNATURAL ENERGY';

    // Abilities: cooldowns + denial reasons straight from the server.
    for (const ability of GHOST_ABILITIES) {
      const refs = this.abilityBtns.get(ability.id)!;
      const cd = priv.cooldowns[ability.id] ?? 0;
      const denial = (priv as GhostPrivateState & { denial?: Record<string, string> }).denial?.[ability.id] ?? '';
      refs.cd.textContent = cd > 0 ? String(Math.ceil(cd)) : '';
      const selected = this.selectedAbility === ability.id;
      refs.btn.classList.toggle('selected', selected);
      refs.btn.classList.toggle('unavailable', !!denial);
      refs.btn.classList.toggle('active-glow', (ability.id === 'manifest' && priv.form === GhostForm.MANIFESTED) || (ability.id === 'hunt' && priv.form === GhostForm.HUNTING));
      refs.reason.textContent = denial;
    }

    // Attack button state.
    const attackReady = priv.attackReadyIn <= 0 && (priv.form === GhostForm.MANIFESTED || (priv.form === GhostForm.HUNTING));
    this.attackBtn.classList.toggle('ready', attackReady);
    this.attackBtn.classList.toggle('windup', !attackReady && priv.attackReadyIn > 0);
    if (priv.form === GhostForm.SPIRIT) this.attackBtn.classList.remove('ready');

    // Noise feed (recent first, fading with age).
    const noiseLines = priv.noises
      .filter((n) => n.age < GHOST_PLAYER.NOISE_PING_DURATION)
      .slice(-4)
      .reverse()
      .map((n) => {
        const arrow = this.directionArrow(n.x, n.z);
        const label = n.kind === 'sprint' ? 'Running footsteps' : n.kind === 'door' ? 'A door moved' : n.kind === 'drop' ? 'Something dropped' : n.kind === 'repair' ? 'Tools on the generator' : n.kind === 'revive' ? 'A struggle, a whisper' : n.kind === 'trap' ? 'A trap was sprung' : n.kind === 'distraction' ? 'Distant knocking' : 'A noise';
        return `${arrow} ${label}`;
      });
    this.noiseFeed.innerHTML = noiseLines.map((l) => `<div class="gh-noise-line">${l}</div>`).join('');

    const notifyLines = priv.notifications
      .filter((n) => n.age < 6)
      .slice(-3)
      .map((n) => n.text);
    this.notifyFeed.innerHTML = notifyLines.map((l) => `<div class="gh-notify-line">${l}</div>`).join('');
  }

  /** Direction arrow from ghost → noise, relative to the camera. */
  private playerYaw = 0;
  private playerX = 0;
  private playerZ = 0;

  setView(x: number, z: number, yaw: number): void {
    this.playerX = x;
    this.playerZ = z;
    this.playerYaw = yaw;
  }

  private directionArrow(nx: number, nz: number): string {
    const dx = nx - this.playerX;
    const dz = nz - this.playerZ;
    // Project convention: forward = (-sin yaw, -cos yaw).
    const fx = -Math.sin(this.playerYaw);
    const fz = -Math.cos(this.playerYaw);
    const rx = Math.cos(this.playerYaw);
    const rz = -Math.sin(this.playerYaw);
    const fwd = dx * fx + dz * fz;
    const right = dx * rx + dz * rz;
    if (Math.abs(fwd) < 0.5 && Math.abs(right) < 0.5) return '•';
    if (Math.abs(right) > Math.abs(fwd) * 1.4) return right > 0 ? '→' : '←';
    return fwd > 0 ? '↑' : '↓';
  }

  get state(): GhostPrivateState | null {
    return this.lastState;
  }
}
