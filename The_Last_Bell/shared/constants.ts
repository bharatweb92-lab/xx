/**
 * THE LAST BELL — shared game configuration.
 * Single source of truth for tuning values used by both client and server.
 */

export const GAME_VERSION = "4.6.0";
export const GAME_NAME = 'THE LAST BELL';
export const MAP_NAME = 'SARASWATI RESIDENTIAL SCHOOL';

/** Server simulation rate (ticks per second). */
export const SIM_TICK_RATE = 20;
/** Client input send rate (messages per second). */
export const INPUT_SEND_RATE = 20;

/** Player movement (metres per second). */
export const PLAYER = {
  WALK_SPEED: 3.22,
  SPRINT_SPEED: 5.15,
  CROUCH_SPEED: 1.45,
  DOWNED_SPEED: 0.9,
  // V0.5.1 — 0.30 m body radius: a 1.2 m doorway is comfortably passable and
  // the player no longer catches on door frames (was 0.35).
  RADIUS: 0.30,
  EYE_HEIGHT: 1.62,
  HEIGHT: 1.75,
  MAX_STAMINA: 100,
  STAMINA_DRAIN: 10, // per second while sprinting (~10s of sprint)
  STAMINA_REGEN: 14, // per second while not sprinting
  STAMINA_REGEN_DELAY: 0.45, // seconds after sprint stops
  INTERACT_RANGE: 2.2,
  REVIVE_TIME: 5, // seconds of hold-E to revive
  DOWNED_BLEEDOUT: 90, // seconds before a downed player is eliminated
  REVIVE_PROTECTION: 4, // seconds of ghost immunity after revive
  // V0.5.1 — full battery lasts ~11 minutes on NORMAL, ~20 on LOW, ~5.5 on BOOST.
  FLASHLIGHT_BATTERY_DRAIN: 100 / 660,
  FLASHLIGHT_LOW_BATTERY: 20,
  /** Drain multipliers by beam mode: [LOW, NORMAL, BOOST]. */
  FLASHLIGHT_MODE_DRAIN: [0.55, 1, 2] as const,
  /** V0.5.2 — emergency reserve: 45 s of dim beam when the main battery is dead. */
  EMERGENCY_RESERVE_SECONDS: 45,
  /** Reserve drain while the emergency beam is on (1 s of light per 1 s). */
  EMERGENCY_DRAIN: 1,
  /** Reserve recharge per second while the flashlight is switched off. */
  EMERGENCY_RECHARGE: 0.35,
  /** Emergency beam reach (metres) and brightness fraction of the normal beam. */
  EMERGENCY_RANGE: 3.6,
  EMERGENCY_BRIGHTNESS: 0.26,
  /** Battery pickups restore this many percent. */
  BATTERY_PICKUP_CHARGE: 45,
} as const;

/** Ghost (THE HEADMASTER) tuning. */
export const GHOST = {
  PATROL_SPEED: 2.0,
  INVESTIGATE_SPEED: 3.0,
  CHASE_SPEED: 4.15, // slightly below player sprint (4.6)
  SEARCH_SPEED: 1.6,
  ATTACK_RANGE: 1.7,
  ATTACK_COOLDOWN: 9, // seconds between attacks
  ATTACK_STUN: 1.2, // seconds the ghost pauses after an attack
  SIGHT_RANGE: 26,
  SIGHT_FOV: Math.PI * 0.85, // ~153 degrees
  HEARING_SPRINT: 13, // metres
  HEARING_DOOR: 9,
  HEARING_DROP: 7,
  DORMANT_TIME: 25, // seconds before the ghost wakes
  LOSE_SIGHT_TIME: 4, // seconds of no sight before SEARCH
  SEARCH_TIME: 6, // seconds spent searching before returning to patrol
  WAYPOINT_ARRIVE: 0.6,
} as const;

/** Difficulty presets. */
export interface DifficultyConfig {
  id: string;
  label: string;
  ghostSpeedMul: number;
  sightRangeMul: number;
  hearingMul: number;
  dormantTime: number;
  eventIntervalMul: number;
  description: string;
}

export const DIFFICULTIES: Record<string, DifficultyConfig> = {
  normal: {
    id: 'normal',
    label: 'Normal',
    ghostSpeedMul: 1.0,
    sightRangeMul: 1.0,
    hearingMul: 1.0,
    dormantTime: GHOST.DORMANT_TIME,
    eventIntervalMul: 1.0,
    description: 'A fair hunt. The Headmaster is awake but not relentless.',
  },
  nightmare: {
    id: 'nightmare',
    label: 'Nightmare',
    ghostSpeedMul: 1.12,
    sightRangeMul: 1.25,
    hearingMul: 1.4,
    dormantTime: 12,
    eventIntervalMul: 0.65,
    description: 'Faster, sharper senses, shorter grace period. For the brave.',
  },
  story: {
    id: 'story',
    label: 'Story',
    ghostSpeedMul: 0.85,
    sightRangeMul: 0.8,
    hearingMul: 0.75,
    dormantTime: 45,
    eventIntervalMul: 1.4,
    description: 'A slower, more forgiving haunting. Learn the school first.',
  },
};

/** Objective tuning for V0.1 (Classic Escape mini-match). */
export const OBJECTIVES = {
  FUSES_REQUIRED: 3,
  GENERATOR_REPAIR_TIME: 8, // seconds of hold-E after all fuses inserted
  FUSE_INSERT_TIME: 2, // seconds per fuse
  GATE_UNLOCK_TIME: 3, // seconds of hold-E with the gate key
  BATTERY_PICKUPS: 4,
  MEDKIT_PICKUPS: 2,
} as const;

/** Player states (synced as numbers for bandwidth). */
export enum PlayerState {
  ALIVE = 0, // healthy
  DOWNED = 1,
  ELIMINATED = 2,
  ESCAPED = 3,
  /** V0.2: first ghost hit — alive, moving, but wounded. Counts as "alive". */
  INJURED = 4,
}

/** True when a player state counts as still in the match on their feet. */
export function isStanding(state: number): boolean {
  return state === PlayerState.ALIVE || state === PlayerState.INJURED;
}

/** Ghost AI states (synced as numbers). */
export enum GhostState {
  DORMANT = 0,
  PATROL = 1,
  INVESTIGATE = 2,
  STALK = 3,
  SEARCH = 4,
  CHASE = 5,
  ATTACK = 6,
  COOLDOWN = 7,
  // ---- V0.4 additions (values appended so older clients keep decoding) ----
  /** Standing still and watching a target it can see but has not committed to. */
  OBSERVE = 8,
  /** Frozen, head cocked, processing a sound (the Headmaster's tell). */
  LISTEN = 9,
  /** Laying a deception: false footsteps, phantom doors, duplicates. */
  DECEIVE = 10,
  /** Visible manifestation — a deliberate display, not an attack. */
  MANIFEST = 11,
  /** The warning window. Nothing can be attacked until it ends. */
  HUNT_WARNING = 12,
  /** An active hunt: faster, wider senses, hunt music, no holds barred. */
  HUNT = 13,
  /** Area denial done; the ghost withdraws to make the survivors commit. */
  RETREAT = 14,
  /** Post-hunt cooldown: slow, quiet, generous. */
  RECOVERY = 15,
}

/** Match states. ROLE_REVEAL (V0.2) plays between COUNTDOWN and PLAYING. */
export enum MatchState {
  WAITING = 0,
  COUNTDOWN = 1,
  LOADING = 2,
  PLAYING = 3,
  FINISHED = 4,
  ROLE_REVEAL = 5,
}

/** Item types. V0.2 adds the three defensive items. */
export enum ItemType {
  FUSE = 0,
  GATE_KEY = 1,
  BATTERY = 2,
  MEDKIT = 3,
  /** EMERGENCY FLASH — one use: stuns a manifested/hunting ghost for 3 s. */
  FLASH = 4,
  /** PROTECTIVE CHALK — use near a doorway: 25 s threshold the ghost cannot cross. */
  CHALK = 5,
  /** DISTRACTION DEVICE — use: knocks echo 12 m away, drawing the ghost. */
  DISTRACTOR = 6,
  /** V0.3 CROWBAR — pries the service-tunnel gate open (escape route). */
  CROWBAR = 7,
  /** V0.5.1 ACCESS CARD — one of the two rear-gate requirements. */
  ACCESS_CARD = 8,
  /** V0.5.1 BUS KEY — starts the school bus escape route. */
  BUS_KEY = 9,
}

export const ITEM_NAMES: Record<number, string> = {
  [ItemType.FUSE]: 'Fuse',
  [ItemType.GATE_KEY]: 'Gate Key',
  [ItemType.BATTERY]: 'Flashlight Battery',
  [ItemType.MEDKIT]: 'Medical Kit',
  [ItemType.FLASH]: 'Emergency Flash',
  [ItemType.CHALK]: 'Protective Chalk',
  [ItemType.DISTRACTOR]: 'Distraction Device',
  [ItemType.CROWBAR]: 'Crowbar',
  [ItemType.ACCESS_CARD]: 'Access card',
  [ItemType.BUS_KEY]: 'Bus key',
};

/** Inventory size. */
export const INVENTORY_SLOTS = 4;

/** Room / match limits. */
export const MAX_PLAYERS = 6;
export const MIN_PLAYERS = 2;
export const RECONNECT_GRACE_SECONDS = 30;

/** XP rewards (local progression). */
export const XP = {
  OBJECTIVE: 25,
  REVIVE: 50,
  ESCAPE: 100,
  COMPLETE_MATCH: 30,
  GHOST_WIN: 120,
  FUSE: 10,
} as const;

/** Visual identity palette. */
export const COLORS = {
  NEAR_BLACK: '#080A0D',
  CHARCOAL: '#15191E',
  DIRTY_WHITE: '#D9D5CA',
  BLOOD_RED: '#8C171B',
  PALE_GREEN: '#8B9D91',
} as const;

/** Avatar colours players can pick (also used for remote player models). */
export const AVATAR_COLORS = [
  '#B03A2E', // faded red
  '#2E5E4E', // school green
  '#2E4A6B', // navy
  '#7A5C2E', // ochre
  '#5B3A6B', // violet
  '#3E6B7A', // teal
  '#8C6D3F', // brass
  '#4A4A4A', // grey
] as const;

/** Quick communication phrases. */
export const QUICK_PHRASES = [
  'Follow me',
  'Help me',
  'Ghost nearby',
  'Search the west wing',
  'Come here',
  'Hide',
  'Run',
  'Stay quiet',
  'Go to generator',
  'Meet at main gate',
  'I need a battery',
  'Revive me',
] as const;


// ===========================================================================
// V0.2 — HUNT YOUR FRIENDS (human-controlled ghost)
// ===========================================================================

/** Game modes. Classic Escape is the V0.1 mode and must keep working. */
export type GameMode = 'classic' | 'hunt';
export const GAME_MODES: { id: GameMode; label: string; description: string }[] = [
  { id: 'classic', label: 'CLASSIC ESCAPE', description: 'The Headmaster is the AI. Restore power and escape together.' },
  { id: 'hunt', label: 'HUNT YOUR FRIENDS', description: 'One of you IS the Headmaster. The rest must survive the night.' },
];

/** Human ghost forms (synced as numbers). */
export enum GhostForm {
  /** Invisible spirit: fast, silent, information-gathering, cannot attack. */
  SPIRIT = 0,
  /** Visible physical form: can attack (after a delay), limited duration. */
  MANIFESTED = 1,
  /** Full Hunt: visible, fast, can attack freely for the hunt duration. */
  HUNTING = 2,
  /** Post-hunt recovery: visible, slowed, cannot attack. */
  RECOVERY = 3,
  /** Stunned by an Emergency Flash. */
  STUNNED = 4,
}

/** The eight supernatural abilities. */
export type GhostAbilityId =
  | 'manifest'
  | 'teleport'
  | 'blackout'
  | 'curse'
  | 'footsteps'
  | 'trap'
  | 'imitate'
  | 'hunt';

export interface AbilityDef {
  id: GhostAbilityId;
  /** Desktop key label (also shown on the HUD button). */
  key: string;
  name: string;
  description: string;
  /** Original single-glyph icon (rendered as text, no external assets). */
  icon: string;
  energyCost: number;
  cooldown: number;
  /** Seconds; 0 = instant/toggle. */
  duration: number;
  range: number;
  /** Whether activating opens a targeting flow (click to confirm). */
  needsTarget: boolean;
  /** Can be used while in spirit form. */
  usableInSpirit: boolean;
  /** Can be used during a Full Hunt. */
  usableInHunt: boolean;
}

/**
 * THE centralized ghost balance configuration. Every tunable number for the
 * human ghost lives here; the server enforces it, the client displays it.
 */
export const GHOST_PLAYER = {
  // Movement (m/s) — smooth supernatural floating, never outside the map.
  SPIRIT_SPEED: 3.8,
  MANIFEST_SPEED: 3.0,
  HUNT_SPEED: 4.8,
  ACCELERATION: 6.5, // gradual acceleration factor
  TURN_SMOOTHING: 10, // smooth turning factor
  HOVER_AMPLITUDE: 0.035, // metres of subtle vertical hovering
  HOVER_FREQUENCY: 0.8, // Hz
  RADIUS: 0.4,
  // Energy.
  MAX_ENERGY: 100,
  START_ENERGY: 50,
  ENERGY_REGEN: 2, // per second
  MANIFEST_REGEN_MUL: 0.5, // reduced regen while manifested
  HUNT_REGEN_MUL: 0, // no regen during hunt
  // Manifestation.
  MANIFEST_COST: 15,
  MANIFEST_COOLDOWN: 12,
  MANIFEST_DURATION: 15,
  MANIFEST_ATTACK_DELAY: 2.5, // no attacks this soon after appearing
  // Shadow teleportation.
  TELEPORT_COST: 30,
  TELEPORT_COOLDOWN: 30,
  TELEPORT_DELAY: 1.2, // disappear → materialize
  TELEPORT_MIN_SURVIVOR_DIST: 5, // cannot teleport this close to a survivor
  TELEPORT_ARRIVE_ATTACK_DELAY: 3, // arrival protection: no attacks for 3 s
  // Electrical blackout.
  BLACKOUT_COST: 25,
  BLACKOUT_COOLDOWN: 40,
  BLACKOUT_DURATION: 18,
  BLACKOUT_RESTORE_TIME: 4, // hold time at the switchboard to end it early
  // Door curse.
  CURSE_COST: 15,
  CURSE_COOLDOWN: 20,
  CURSE_DURATION: 8,
  CURSE_MAX: 2, // simultaneous cursed doors
  // False footsteps.
  FOOTSTEPS_COST: 10,
  FOOTSTEPS_COOLDOWN: 12,
  FOOTSTEPS_DURATION: 7,
  FOOTSTEPS_RANGE: 14,
  FOOTSTEPS_POINTS: 6,
  // Paranormal trap.
  TRAP_COST: 20,
  TRAP_COOLDOWN: 25,
  TRAP_LIFETIME: 90,
  TRAP_RADIUS: 1.2,
  TRAP_MAX: 3,
  TRAP_SLOW_DURATION: 3, // survivor movement slowdown on trigger
  TRAP_SLOW_MUL: 0.55,
  // Survivor imitation.
  IMITATE_COST: 40,
  IMITATE_COOLDOWN: 65,
  IMITATE_DURATION: 20,
  IMITATE_ATTACK_DELAY: 3,
  IMITATE_RANGE: 30, // max range to pick the survivor to copy
  // Full hunt.
  HUNT_COST: 60,
  HUNT_COOLDOWN: 75,
  HUNT_DURATION: 20,
  HUNT_WARNING: 4, // warning bells before the hunt is live
  HUNT_RECOVERY: 5, // vulnerable recovery after the hunt
  // Attacks (server-validated).
  ATTACK_RANGE: 1.6,
  ATTACK_ANGLE_DEG: 80,
  ATTACK_WINDUP: 0.45, // visible preparation — survivors can react
  ATTACK_COOLDOWN: 2.5,
  HIT_IMMUNITY: 3, // seconds of protection after being hit
  STUN_DURATION: 3, // Emergency Flash stun
  // Survivor states in hunt mode.
  RESCUE_TIMER: 60, // downed → eliminated countdown
  REVIVE_TIME: 5,
  REVIVE_PROTECTION: 6, // longer than classic — anti re-down
  SOLO_SELF_REVIVE_TIME: 8, // 2-player self-recovery hold time
  SOLO_SELF_REVIVES: 1, // limited self-recovery opportunities
  // Information / noise.
  NOISE_PING_DURATION: 4, // how long a noise marker stays in ghost vision
  SIGHT_RANGE: 26, // ghost client render range for survivors
  // Anti-camping.
  CAMP_RADIUS: 4,
  CAMP_GRACE: 25, // seconds near a downed survivor/spawn before penalty
  CAMP_REGEN_MUL: 0.35, // energy regeneration while camping
  // Two-player balance (1 ghost vs 1 survivor) — applied multiplicatively.
  SOLO_GHOST_COOLDOWN_MUL: 1.5,
  SOLO_GHOST_SPEED_MUL: 0.85,
  SOLO_SURVIVOR_STAMINA_REGEN_MUL: 1.4,
  SOLO_FUSES_REQUIRED: 2,
  SOLO_REPAIR_TIME_MUL: 0.6,
} as const;

/** Ability metadata used by HUD, controls and server validation. */
export const GHOST_ABILITIES: readonly AbilityDef[] = [
  {
    id: 'manifest', key: 'Q', name: 'MANIFESTATION', icon: '👁',
    description: 'Take visible physical form. You can attack after 2.5 s. Limited duration.',
    energyCost: GHOST_PLAYER.MANIFEST_COST, cooldown: GHOST_PLAYER.MANIFEST_COOLDOWN,
    duration: GHOST_PLAYER.MANIFEST_DURATION, range: 0, needsTarget: false,
    usableInSpirit: true, usableInHunt: false,
  },
  {
    id: 'teleport', key: '1', name: 'SHADOW TELEPORT', icon: '🌀',
    description: 'Vanish and reappear at a shadow anchor far from survivors.',
    energyCost: GHOST_PLAYER.TELEPORT_COST, cooldown: GHOST_PLAYER.TELEPORT_COOLDOWN,
    duration: GHOST_PLAYER.TELEPORT_DELAY, range: 60, needsTarget: true,
    usableInSpirit: true, usableInHunt: false,
  },
  {
    id: 'blackout', key: '2', name: 'ELECTRICAL BLACKOUT', icon: '⚡',
    description: 'Kill the lights in an electrical zone for 18 s. Survivors can restore it early.',
    energyCost: GHOST_PLAYER.BLACKOUT_COST, cooldown: GHOST_PLAYER.BLACKOUT_COOLDOWN,
    duration: GHOST_PLAYER.BLACKOUT_DURATION, range: 60, needsTarget: true,
    usableInSpirit: true, usableInHunt: false,
  },
  {
    id: 'curse', key: '3', name: 'DOOR CURSE', icon: '🔒',
    description: 'Lock a door shut for 8 s. Marks appear. Never seals every exit.',
    energyCost: GHOST_PLAYER.CURSE_COST, cooldown: GHOST_PLAYER.CURSE_COOLDOWN,
    duration: GHOST_PLAYER.CURSE_DURATION, range: 3.2, needsTarget: true,
    usableInSpirit: true, usableInHunt: false,
  },
  {
    id: 'footsteps', key: '4', name: 'FALSE FOOTSTEPS', icon: '👣',
    description: 'Phantom steps circle a nearby place. Hunters hear what is not there.',
    energyCost: GHOST_PLAYER.FOOTSTEPS_COST, cooldown: GHOST_PLAYER.FOOTSTEPS_COOLDOWN,
    duration: GHOST_PLAYER.FOOTSTEPS_DURATION, range: GHOST_PLAYER.FOOTSTEPS_RANGE, needsTarget: true,
    usableInSpirit: true, usableInHunt: false,
  },
  {
    id: 'trap', key: '5', name: 'PARANORMAL TRAP', icon: '🕸',
    description: 'Lay an invisible snare. It slows and reveals whoever steps in.',
    energyCost: GHOST_PLAYER.TRAP_COST, cooldown: GHOST_PLAYER.TRAP_COOLDOWN,
    duration: GHOST_PLAYER.TRAP_LIFETIME, range: 3.5, needsTarget: true,
    usableInSpirit: true, usableInHunt: false,
  },
  {
    id: 'imitate', key: '6', name: 'SURVIVOR IMITATION', icon: '🎭',
    description: 'Wear a survivor\'s face for 20 s. Their friends will not know who is real.',
    energyCost: GHOST_PLAYER.IMITATE_COST, cooldown: GHOST_PLAYER.IMITATE_COOLDOWN,
    duration: GHOST_PLAYER.IMITATE_DURATION, range: GHOST_PLAYER.IMITATE_RANGE, needsTarget: true,
    usableInSpirit: true, usableInHunt: false,
  },
  {
    id: 'hunt', key: 'R', name: 'FULL HUNT', icon: '🔔',
    description: 'Ring the bell. Run them down. The lights will hide nothing.',
    energyCost: GHOST_PLAYER.HUNT_COST, cooldown: GHOST_PLAYER.HUNT_COOLDOWN,
    duration: GHOST_PLAYER.HUNT_DURATION, range: 0, needsTarget: false,
    usableInSpirit: false, usableInHunt: false, // activates from manifested form
  },
];

export function abilityDef(id: GhostAbilityId): AbilityDef {
  return GHOST_ABILITIES.find((a) => a.id === id)!;
}

/** How the ghost role is chosen in HUNT YOUR FRIENDS. */
export type GhostSelectionMethod = 'random' | 'volunteer' | 'host' | 'rotation';
export const GHOST_SELECTION_METHODS: { id: GhostSelectionMethod; label: string }[] = [
  { id: 'random', label: 'Random' },
  { id: 'volunteer', label: 'Volunteer' },
  { id: 'host', label: 'Host picks' },
  { id: 'rotation', label: 'Rotation' },
];

/**
 * Host-customizable match settings for Hunt mode. The server clamps every
 * value into these bounds — invalid settings can never break a match.
 */
export interface HuntSettings {
  /** Match time limit in seconds (ghost wins if it expires). 0 = no limit. */
  matchDuration: number;
  ghostSelection: GhostSelectionMethod;
  ghostSpeedMul: number;
  energyRegenMul: number;
  huntDuration: number;
  huntCooldown: number;
  survivorStaminaMul: number;
  fusesRequired: number;
  revivalEnabled: boolean;
  batteryDrainMul: number;
  paranormalMul: number;
  roleReveal: boolean;
}

export interface HuntSettingBounds {
  min: number;
  max: number;
}

export const HUNT_SETTING_BOUNDS: Record<string, HuntSettingBounds> = {
  matchDuration: { min: 180, max: 1800 },
  ghostSpeedMul: { min: 0.7, max: 1.3 },
  energyRegenMul: { min: 0.5, max: 2 },
  huntDuration: { min: 12, max: 40 },
  huntCooldown: { min: 40, max: 150 },
  survivorStaminaMul: { min: 0.7, max: 1.6 },
  fusesRequired: { min: 1, max: 3 },
  batteryDrainMul: { min: 0.4, max: 2 },
  paranormalMul: { min: 0, max: 2 },
};

export type HuntPresetId = 'casual' | 'normal' | 'hard' | 'nightmare' | 'custom';

export const HUNT_PRESETS: Record<Exclude<HuntPresetId, 'custom'>, HuntSettings> = {
  casual: {
    matchDuration: 1200, ghostSelection: 'random', ghostSpeedMul: 0.85, energyRegenMul: 1.4,
    huntDuration: 16, huntCooldown: 100, survivorStaminaMul: 1.3, fusesRequired: 2,
    revivalEnabled: true, batteryDrainMul: 0.6, paranormalMul: 0.5, roleReveal: true,
  },
  normal: {
    matchDuration: 900, ghostSelection: 'random', ghostSpeedMul: 1, energyRegenMul: 1,
    huntDuration: 20, huntCooldown: 75, survivorStaminaMul: 1, fusesRequired: 3,
    revivalEnabled: true, batteryDrainMul: 1, paranormalMul: 1, roleReveal: true,
  },
  hard: {
    matchDuration: 720, ghostSelection: 'random', ghostSpeedMul: 1.12, energyRegenMul: 0.8,
    huntDuration: 26, huntCooldown: 60, survivorStaminaMul: 0.9, fusesRequired: 3,
    revivalEnabled: true, batteryDrainMul: 1.3, paranormalMul: 1.3, roleReveal: true,
  },
  nightmare: {
    matchDuration: 600, ghostSelection: 'random', ghostSpeedMul: 1.25, energyRegenMul: 0.65,
    huntDuration: 32, huntCooldown: 45, survivorStaminaMul: 0.8, fusesRequired: 3,
    revivalEnabled: false, batteryDrainMul: 1.8, paranormalMul: 1.6, roleReveal: true,
  },
};

/** Clamp arbitrary (possibly hostile) settings into the legal ranges. */
export function sanitizeHuntSettings(raw: Partial<HuntSettings>, base: HuntSettings): HuntSettings {
  const out: HuntSettings = { ...base };
  const num = (v: unknown, b: HuntSettingBounds, fallback: number): number => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(b.min, Math.min(b.max, n));
  };
  if (raw.matchDuration !== undefined) out.matchDuration = num(raw.matchDuration, HUNT_SETTING_BOUNDS.matchDuration, base.matchDuration);
  if (raw.ghostSpeedMul !== undefined) out.ghostSpeedMul = num(raw.ghostSpeedMul, HUNT_SETTING_BOUNDS.ghostSpeedMul, base.ghostSpeedMul);
  if (raw.energyRegenMul !== undefined) out.energyRegenMul = num(raw.energyRegenMul, HUNT_SETTING_BOUNDS.energyRegenMul, base.energyRegenMul);
  if (raw.huntDuration !== undefined) out.huntDuration = num(raw.huntDuration, HUNT_SETTING_BOUNDS.huntDuration, base.huntDuration);
  if (raw.huntCooldown !== undefined) out.huntCooldown = num(raw.huntCooldown, HUNT_SETTING_BOUNDS.huntCooldown, base.huntCooldown);
  if (raw.survivorStaminaMul !== undefined) out.survivorStaminaMul = num(raw.survivorStaminaMul, HUNT_SETTING_BOUNDS.survivorStaminaMul, base.survivorStaminaMul);
  if (raw.fusesRequired !== undefined) out.fusesRequired = Math.round(num(raw.fusesRequired, HUNT_SETTING_BOUNDS.fusesRequired, base.fusesRequired));
  if (raw.batteryDrainMul !== undefined) out.batteryDrainMul = num(raw.batteryDrainMul, HUNT_SETTING_BOUNDS.batteryDrainMul, base.batteryDrainMul);
  if (raw.paranormalMul !== undefined) out.paranormalMul = num(raw.paranormalMul, HUNT_SETTING_BOUNDS.paranormalMul, base.paranormalMul);
  if (typeof raw.revivalEnabled === 'boolean') out.revivalEnabled = raw.revivalEnabled;
  if (typeof raw.roleReveal === 'boolean') out.roleReveal = raw.roleReveal;
  if (raw.ghostSelection && GHOST_SELECTION_METHODS.some((m) => m.id === raw.ghostSelection)) out.ghostSelection = raw.ghostSelection;
  return out;
}

/** Role reveal screen duration (seconds). */
export const ROLE_REVEAL_TIME = 5;

export const KITS=[
 {title:'Student',bag:0x50382a,beam:0xdfe8f2,level:1},
 {title:'Prefect',bag:0x284948,beam:0xb6f6ec,level:1},
 {title:'Groundskeeper',bag:0x7e5126,beam:0xffdfb4,level:2},
 {title:'Archivist',bag:0x604168,beam:0xe6d5ff,level:3},
 {title:'Night watch',bag:0x20365a,beam:0xb6ddff,level:4}
];
