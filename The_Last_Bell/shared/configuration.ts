/**
 * Client settings: shape, defaults, persistence and automatic graphics
 * detection. Stored in LocalStorage under `tlb.settings.v1`.
 */

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'custom';

export interface GraphicsSettings {
  preset: GraphicsPreset;
  /** Render resolution scale relative to the canvas (0.5..1). */
  resolutionScale: number;
  shadows: boolean;
  /** Texture resolution: 256 | 512 | 1024. */
  textureSize: number;
  /** Render distance in metres (fog far plane). */
  renderDistance: number;
  /** FPS limiter: 30 | 60 | 120 | 0 (uncapped). */
  fpsLimit: number;
  particles: boolean;
  antialias: boolean;
  /** Device pixel ratio cap. */
  dprCap: number;
}

export type ShadowVisibility = 'low' | 'normal' | 'enhanced';
export type NightVisibility = 'atmospheric' | 'balanced' | 'enhanced';
export type HudMode = 'minimal' | 'standard' | 'assisted';
export type InputMode = 'auto' | 'touch' | 'keyboard';

export interface ControlSettings {
  touchLayout?: Partial<Record<"use" | "flash" | "duck" | "wheel" | "pause" | "stick" | "inventory", { x?: number; y?: number; scale?: number; hidden?: boolean }>>;
  mouseSensitivity: number; // 0.2..3
  touchSensitivity: number; // 0.2..3
  invertY: boolean;
  joystickSize: number; // 0.7..1.4
  buttonOpacity: number; // 0.3..1
  toggleSprint: boolean;
  toggleCrouch: boolean;
  leftHanded: boolean;
  /** AUTO detects the device; TOUCH/KEYBOARD force a layout (V0.5.1). */
  inputMode: InputMode;
  /** On-screen control scale, 0.8..1.3 (V0.5.1). */
  controlScale: number;
}

export interface AccessibilitySettings {
  brightness: number; // 0.5..1.8
  /** Tone-mapping exposure multiplier, 0.7..1.6 (V0.5.1). */
  exposure: number;
  /** Shadow visibility: low | normal | enhanced (V0.5.1). */
  shadowVisibility: ShadowVisibility;
  /** Night visibility preset: atmospheric | balanced | enhanced (V0.5.1). */
  nightVisibility: NightVisibility;
  reducedFlashing: boolean;
  reducedMotion: boolean;
  headBob: boolean;
  subtitles: boolean;
  highContrastPrompts: boolean;
  jumpscareIntensity: number; // 0..1
}

export interface HudSettings {
  mode: HudMode;
  scale: number; // 0.85..1.25
  opacity: number; // 0.5..1
  subtitleSize: number; // 0.8..1.3
  numericIndicators: boolean;
  roomNames: boolean;
  autoFade: boolean;
  /** Environment captions ("Distant thunder") — off by default (V0.5.1). */
  environmentCaptions: boolean;
}

export interface AudioSettings {
  master: number;
  music: number;
  effects: number;
  ambience: number;
  /** Chat / quick-message volume. */
  communication: number;
  muted: boolean;
}

export interface GameSettings {
  graphics: GraphicsSettings;
  controls: ControlSettings;
  accessibility: AccessibilitySettings;
  hud: HudSettings;
  audio: AudioSettings;
  showPerfMonitor: boolean;
  chatMuted: boolean;
}

export const SETTINGS_KEY = 'tlb.settings.v1';

export const PRESETS: Record<Exclude<GraphicsPreset, 'custom'>, GraphicsSettings> = {
  low: {
    preset: 'low',
    resolutionScale: 0.9,
    shadows: false,
    textureSize: 256,
    renderDistance: 34,
    fpsLimit: 60,
    particles: false,
    antialias: false,
    dprCap: 1,
  },
  medium: {
    preset: 'medium',
    resolutionScale: 0.85,
    shadows: false,
    textureSize: 512,
    renderDistance: 48,
    fpsLimit: 60,
    particles: true,
    antialias: true,
    dprCap: 1.25,
  },
  high: {
    preset: 'high',
    resolutionScale: 1,
    shadows: true,
    textureSize: 512,
    renderDistance: 70,
    fpsLimit: 0,
    particles: true,
    antialias: true,
    dprCap: 2,
  },
};

/** Best-effort device classification for the default preset. */
export function detectPreset(): Exclude<GraphicsPreset, 'custom'> {
  if (typeof navigator === 'undefined') return 'medium';
  const ua = navigator.userAgent ?? '';
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator as Navigator & { maxTouchPoints?: number }).maxTouchPoints! > 1;
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  if (!mobile) return cores >= 4 ? 'high' : 'medium';
  if (memory <= 2 || cores <= 4) return 'low';
  if (memory >= 6 && cores >= 8) return 'high';
  return 'medium';
}

export function defaultSettings(): GameSettings {
  const preset = detectPreset();
  return {
    graphics: { ...PRESETS[preset] },
    controls: {
      mouseSensitivity: 1,
      touchSensitivity: 2,
      invertY: false,
      joystickSize: 1,
      buttonOpacity: 0.85,
      toggleSprint: true,
      toggleCrouch: true,
      leftHanded: false,
      inputMode: 'auto',
      controlScale: 1,
    },
    accessibility: {
      brightness: 0.5,
      exposure: 1,
      shadowVisibility: 'normal',
      nightVisibility: 'balanced',
      reducedFlashing: false,
      reducedMotion: false,
      headBob: true,
      subtitles: false,
      highContrastPrompts: false,
      jumpscareIntensity: 0.7,
    },
    hud: {
      mode: 'standard',
      scale: 1,
      opacity: 0.9,
      subtitleSize: 1,
      numericIndicators: true,
      roomNames: true,
      autoFade: true,
      environmentCaptions: false,
    },
    audio: {
      master: 0.8,
      music: 0.6,
      effects: 0.8,
      ambience: 0.7,
      communication: 0.8,
      muted: false,
    },
    showPerfMonitor: false,
    chatMuted: false,
  };
}

/** Load settings, merging saved values over defaults (forward compatible). */
export function loadSettings(): GameSettings {
  const defaults = defaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<GameSettings>;
    if(saved.graphics?.preset==="low"&&saved.graphics.fpsLimit===30&&saved.graphics.resolutionScale===.7)saved.graphics={...PRESETS.low};
    if ((saved as {controlVersion?:number}).controlVersion !== 27) {
      if(saved.controls?.touchSensitivity===1) saved.controls.touchSensitivity=2;
      if(saved.accessibility?.brightness===1) saved.accessibility.brightness=.5;
    }
    return {
      graphics: { ...defaults.graphics, ...saved.graphics },
      controls: { ...defaults.controls, ...saved.controls },
      accessibility: { ...defaults.accessibility, ...saved.accessibility,
        subtitles: (saved as {captionVersion?:number}).captionVersion===2 && !!saved.accessibility?.subtitles },
      hud: { ...defaults.hud, ...saved.hud },
      audio: { ...defaults.audio, ...saved.audio },
      showPerfMonitor: saved.showPerfMonitor ?? defaults.showPerfMonitor,
      chatMuted: saved.chatMuted ?? defaults.chatMuted,
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(s: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({...s,captionVersion:2,controlVersion:27}));
  } catch {
    // Private browsing / storage full — settings simply won't persist.
  }
}
