/**
 * THE LAST BELL — V0.4 "THE INTELLIGENCE OF FEAR"
 * Ghost identity layer (shared by client and server).
 *
 * Five ghosts, each a genuinely different gameplay proposition. Everything
 * that makes them different — movement envelope, senses, abilities, warning
 * tell, evidence fingerprint, weakness, hunt style — lives here as data, so
 * the server brain, the human-ghost controller, the lobby panel, the evidence
 * journal and the client renderer all read from one table.
 *
 * There is deliberately NO per-ghost logic in this file: only the numbers and
 * the words. Behaviour lives in `server/src/ghosts/types/*`.
 */

export type GhostId = 'headmaster' | 'hollow' | 'echo' | 'observer' | 'imitator';

export const GHOST_IDS: readonly GhostId[] = ['headmaster', 'hollow', 'echo', 'observer', 'imitator'];

export const isGhostId = (v: unknown): v is GhostId =>
  typeof v === 'string' && (GHOST_IDS as readonly string[]).includes(v);

/** Secondary personality modifier, rolled per match (5 × 6 = 30 combinations). */
export type GhostPersonality =
  | 'patient'
  | 'aggressive'
  | 'curious'
  | 'deceptive'
  | 'territorial'
  | 'unpredictable';

export const GHOST_PERSONALITIES: readonly GhostPersonality[] = [
  'patient',
  'aggressive',
  'curious',
  'deceptive',
  'territorial',
  'unpredictable',
];

export const isGhostPersonality = (v: unknown): v is GhostPersonality =>
  typeof v === 'string' && (GHOST_PERSONALITIES as readonly string[]).includes(v);

/** Ability ids used by the AI-controlled ghosts. */
export type AiAbilityId =
  // THE HEADMASTER
  | 'lockdown'
  | 'attendance'
  | 'silence'
  // THE HOLLOW
  | 'shadowTransition'
  | 'powerDrain'
  | 'darknessAcceleration'
  | 'lightInterference'
  // THE ECHO
  | 'falseMovement'
  | 'phantomDoor'
  | 'falseTeammate'
  | 'silentApproach'
  // THE OBSERVER
  | 'unseenMovement'
  | 'distraction'
  | 'flickeringPresence'
  | 'watchersPatience'
  // THE IMITATOR
  | 'identityImitation'
  | 'duplicateTeammate'
  | 'deceptiveFollowing'
  | 'distortionReveal';

export interface AiAbilityDef {
  id: AiAbilityId;
  ghost: GhostId;
  name: string;
  /** Energy cost for the human-controlled ghost (0 = AI-only passive). */
  cost: number;
  /** Cooldown in seconds (0 = passive, always on). */
  cooldown: number;
  /** Effect duration in seconds (0 = instant). */
  duration: number;
  /** Range in metres (0 = self / global). */
  range: number;
  passive?: boolean;
  /** True when the ability needs a world point or a player target. */
  needsTarget?: boolean;
  description: string;
}

/** Movement envelope — the single most readable difference between ghosts. */
export interface GhostMovement {
  patrol: number;
  search: number;
  hunt: number;
  /** THE HOLLOW: speed while standing in darkness (and the illuminated one). */
  darkPatrol?: number;
  illuminated?: number;
  /** THE OBSERVER: speed while a valid observer is looking at it. */
  observed?: number;
  /** THE IMITATOR: speed while wearing a survivor's shape. */
  imitation?: number;
  /** Hard ceiling for any speed bonus (Hollow darkness acceleration). */
  maxHunt?: number;
  /** Acceleration / turn character, used by the client animation. */
  turnRate: number;
  hover: number;
}

export interface GhostSenses {
  /** Radians, full cone width. */
  fov: number;
  huntFov: number;
  range: number;
  huntRange: number;
  hearingMul: number;
  /** How long a partially-seen target takes to resolve into a positive ID. */
  detectTime: number;
  /** Does this ghost's sight ignore darkness? (Hollow: yes, in the dark.) */
  seesInDark?: boolean;
}

export interface GhostWarning {
  id: string;
  name: string;
  /** Audio + visual cue the client plays, plus the accessible text. */
  cue: string;
  duration: number;
}

export interface GhostTypeDef {
  id: GhostId;
  name: string;
  epithet: string;
  /** 1–5 stars, shown in the lobby. */
  threat: number;
  model: string;
  accent: number; // 0xRRGGBB
  secondary: number;
  description: string;
  behaviour: string;
  huntStyle: string;
  movement: GhostMovement;
  senses: GhostSenses;
  warning: GhostWarning;
  abilities: readonly AiAbilityId[];
  weakness: readonly string[];
  counterplay: readonly string[];
  evidence: readonly string[];
  /** Client-side animation profile key (see client/src/ghosts/GhostAnimations.ts). */
  animation: 'rigid' | 'smoke' | 'echo' | 'frozen' | 'fluid';
}

/**
 * The five ghosts. Numbers follow the V0.4 design brief; the movement table is
 * what the server reads when it decides how fast to walk, so a balance change
 * is a one-line edit here and never a code change in a behaviour file.
 */
export const GHOST_TYPES: Record<GhostId, GhostTypeDef> = {
  headmaster: {
    id: 'headmaster',
    name: 'THE HEADMASTER',
    epithet: 'The strict authority',
    threat: 2,
    model: 'headmaster',
    accent: 0x8c171b,
    secondary: 0xc9d4c2,
    description:
      'A tall figure in a damaged formal coat, an old identification card still clipped to the lapel. It keeps the building the way it kept the register: by noticing.',
    behaviour:
      'Patrols corridors and classrooms, investigates running, loud conversation, doors that were just used and the school bell. Repeated disturbances inside one corridor make it suspicious of that corridor.',
    huntStyle: 'Direct pursuit. Closes doors behind it and calls your name before it comes.',
    movement: { patrol: 1.7, search: 2.4, hunt: 4.5, turnRate: 5, hover: 0.0 },
    senses: { fov: (105 * Math.PI) / 180, huntFov: (125 * Math.PI) / 180, range: 18, huntRange: 25, hearingMul: 1.15, detectTime: 0.35 },
    warning: { id: 'bell', name: 'The bell', cue: 'A bell rings out of sequence and the corridor lights stutter.', duration: 4 },
    abilities: ['lockdown', 'attendance', 'silence'],
    weakness: ['Quiet movement', 'Crouching', 'Staying still outside its vision', 'Closing doors carefully', 'Distant distractions'],
    counterplay: ['Walk, never run, near the corridors it is patrolling', 'Close doors behind you quietly', 'Throw a distraction to the far side of the building'],
    evidence: ['moving_chalk', 'attendance_register', 'bell_activity'],
    animation: 'rigid',
  },

  hollow: {
    id: 'hollow',
    name: 'THE HOLLOW',
    epithet: 'The dark made a body',
    threat: 3,
    model: 'hollow',
    accent: 0x1b2a33,
    secondary: 0x6f8f9c,
    description:
      'A silhouette with smoke where its edges should be. Its lower body never quite resolves, and the light does not fall on it so much as through it.',
    behaviour:
      'Prefers unlit rooms, avoids brightly lit corridors, visits the electrical rooms, waits at dark intersections and moves between pools of shadow. It separates groups by killing the lights under one of them.',
    huntStyle: 'Ambush from darkness. Accelerates the longer it stays unlit.',
    movement: { patrol: 2.0, search: 2.8, hunt: 5.0, darkPatrol: 2.8, illuminated: 2.0, maxHunt: 5.4, turnRate: 3.4, hover: 0.05 },
    senses: { fov: (100 * Math.PI) / 180, huntFov: (120 * Math.PI) / 180, range: 17, huntRange: 24, hearingMul: 0.9, detectTime: 0.5, seesInDark: true },
    warning: { id: 'drain', name: 'Power drain', cue: 'The lights near you brown out one tube at a time.', duration: 4.5 },
    abilities: ['shadowTransition', 'powerDrain', 'darknessAcceleration', 'lightInterference'],
    weakness: ['Restoring generator power', 'Emergency lighting', 'Stationary light sources', 'Coordinated flashlight use'],
    counterplay: ['Restart the generator', 'Keep a battery for the lights', 'Two flashlights on the same corridor'],
    evidence: ['emf_surge', 'cold_zone', 'shadow_residue'],
    animation: 'smoke',
  },

  echo: {
    id: 'echo',
    name: 'THE ECHO',
    epithet: 'The voice that is not there',
    threat: 3,
    model: 'echo',
    accent: 0x4a4258,
    secondary: 0xb7aec4,
    description:
      'A pale outline that arrives a half-second late, duplicated at the shoulder. You hear it before you see it, and you hear it in the wrong place.',
    behaviour:
      'Works sound before it works bodies: false footsteps on real navigation paths, doors that sound like they open, a teammate signal where nobody stands. It separates survivors by making them chase the wrong corridor.',
    huntStyle: 'Misleading approach. Silences its own footsteps, then announces itself once.',
    movement: { patrol: 2.0, search: 2.8, hunt: 4.4, turnRate: 4.5, hover: 0.03 },
    senses: { fov: (110 * Math.PI) / 180, huntFov: (125 * Math.PI) / 180, range: 16, huntRange: 23, hearingMul: 1.35, detectTime: 0.4 },
    warning: { id: 'echo', name: 'Repeated footsteps', cue: 'Footsteps that are not yours, walking the same line twice.', duration: 3.5 },
    abilities: ['falseMovement', 'phantomDoor', 'falseTeammate', 'silentApproach'],
    weakness: ['Visual confirmation', 'Coordinated movement', 'Sound detector equipment', 'Recognising repeated acoustic patterns'],
    counterplay: ['Verify with your eyes, never with your ears', 'Use the sound detector', 'Walk in pairs and count your own footsteps'],
    evidence: ['radio_interference', 'direction_anomaly', 'phantom_door'],
    animation: 'echo',
  },

  observer: {
    id: 'observer',
    name: 'THE OBSERVER',
    epithet: 'The thing that only moves unwatched',
    threat: 4,
    model: 'observer',
    accent: 0x59605e,
    secondary: 0xd6d9d2,
    description:
      'A weathered grey figure that stands where you last looked away. Its face barely animates; its head turns just enough to be wrong.',
    behaviour:
      'Freezes whenever an eligible survivor genuinely has it in view, and covers ground the instant nobody does. It tests your attention, not your speed.',
    huntStyle: 'Displacement. Attacks only after an unobserved approach and a visible preparation.',
    movement: { patrol: 1.9, search: 2.6, hunt: 5.5, observed: 0.2, turnRate: 2.2, hover: 0.0 },
    senses: { fov: (95 * Math.PI) / 180, huntFov: (115 * Math.PI) / 180, range: 20, huntRange: 26, hearingMul: 0.85, detectTime: 0.3 },
    warning: { id: 'statue', name: 'Statue', cue: 'A motionless silhouette where the corridor was empty, and interference in your eyes.', duration: 5 },
    abilities: ['unseenMovement', 'distraction', 'flickeringPresence', 'watchersPatience'],
    weakness: ['Coordinated observation', 'Teammate communication', 'Reliable lighting', 'Careful corner movement'],
    counterplay: ['Take turns watching it', 'Call out its position to a teammate', 'Never let two of you look away at once'],
    evidence: ['motion_anomaly', 'photo_silhouette', 'observation_shift'],
    animation: 'frozen',
  },

  imitator: {
    id: 'imitator',
    name: 'THE IMITATOR',
    epithet: 'The one wearing your friend',
    threat: 5,
    model: 'imitator',
    accent: 0x2c2434,
    secondary: 0x9f6f8f,
    description:
      'Unformed material in a human outline — until it decides to be someone. Then it is your teammate\'s colour, your teammate\'s walk, and a nameplate that is almost right.',
    behaviour:
      'Watches groups from a distance, approaches whoever is alone, copies a teammate who is somewhere else, and follows the group at a convincing distance until someone notices',
    huntStyle: 'Infiltration. Reveals itself with a warning animation, then hunts.',
    movement: { patrol: 2.2, search: 2.9, hunt: 4.6, imitation: 3.1, turnRate: 4, hover: 0.02 },
    senses: { fov: (108 * Math.PI) / 180, huntFov: (128 * Math.PI) / 180, range: 19, huntRange: 25, hearingMul: 1.1, detectTime: 0.45 },
    warning: { id: 'distortion', name: 'Distortion', cue: 'A teammate\'s shape slips out of register for a heartbeat.', duration: 3 },
    abilities: ['identityImitation', 'duplicateTeammate', 'deceptiveFollowing', 'distortionReveal'],
    weakness: ['Incorrect flashlight behaviour', 'Animation delays', 'Unusual movement', 'Inconsistent reflections', 'Evidence tools', 'Verifying with a quick message'],
    counterplay: ['Check the flashlight — it never behaves right', 'Verify with a quick message', 'Photograph it'],
    evidence: ['duplicate_silhouette', 'distorted_photo', 'inconsistent_reflection'],
    animation: 'fluid',
  },
};

export const GHOST_TYPE_LIST: readonly GhostTypeDef[] = GHOST_IDS.map((id) => GHOST_TYPES[id]);

/** Human-controlled ghost: which AI abilities a player may actually trigger. */
export const HUMAN_USABLE_ABILITIES: Record<GhostId, readonly AiAbilityId[]> = {
  headmaster: ['lockdown', 'attendance', 'silence'],
  hollow: ['shadowTransition', 'powerDrain', 'lightInterference'],
  echo: ['falseMovement', 'phantomDoor', 'falseTeammate', 'silentApproach'],
  observer: ['distraction', 'flickeringPresence', 'watchersPatience'],
  imitator: ['identityImitation', 'duplicateTeammate', 'distortionReveal'],
};
