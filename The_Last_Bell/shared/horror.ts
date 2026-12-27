/**
 * V0.4 — fear, private hallucinations and the environmental horror director.
 *
 * Everything here is data + pure functions, shared by the server (which decides
 * what is real) and the client (which decides how it looks). A hallucination is
 * a *message*, never a state change: nothing in this file can move a player,
 * open a door, remove an item or complete an objective.
 */
import type { GhostId } from './ghosts/GhostTypes.js';

/** ------------------------------------------------------------------ fear */

export type FearStage = 'calm' | 'uneasy' | 'disturbed' | 'panicked';

export const FEAR_STAGES: readonly { id: FearStage; name: string; min: number; max: number }[] = [
  { id: 'calm', name: 'CALM', min: 0, max: 25 },
  { id: 'uneasy', name: 'UNEASY', min: 26, max: 50 },
  { id: 'disturbed', name: 'DISTURBED', min: 51, max: 75 },
  { id: 'panicked', name: 'PANICKED', min: 76, max: 100 },
];

export function fearStage(fear: number): FearStage {
  const f = Math.max(0, Math.min(100, fear));
  if (f <= 25) return 'calm';
  if (f <= 50) return 'uneasy';
  if (f <= 75) return 'disturbed';
  return 'panicked';
}

export function fearStageName(fear: number): string {
  const id = fearStage(fear);
  return FEAR_STAGES.find((s) => s.id === id)?.name ?? 'CALM';
}

/** Fear raised by gameplay events (server-authoritative deltas). */
export const FEAR_EVENTS = {
  ghostVisible: 9,
  ghostNearby: 2.4, // per second while inside the dread radius
  hunted: 7, // one-off when a hunt starts on you
  chaseTick: 1.6, // per second while actively chased
  darkness: 0.5, // per second in an unlit room
  isolation: 0.7, // per second alone, further than 14 m from any teammate
  manifestation: 6,
  hallucinationMinor: 3,
  hallucinationMajor: 6,
  teammateDowned: 8,
  doorSlam: 1.5,
  // Reductions
  nearTeammate: -1.1, // per second within 6 m of a standing teammate
  litRoom: -0.35, // per second in a lit room
  objectiveDone: -14,
  escapedHunt: -18,
  safePeriod: -1.4, // per second during a post-hunt recovery window
  revived: -22,
} as const;

/** Visual/audio effects the client applies per stage. Never blocks control. */
export interface FearEffectProfile {
  stage: FearStage;
  /** 0..1 intensity for post-processing / overlay strength. */
  intensity: number;
  heartbeat: number;
  /** Chance per second of a private micro-hallucination. */
  whisperChance: number;
  /** Screen-edge vignette strength. */
  vignette: number;
  /** Does the client add peripheral shadow shapes? */
  peripheral: boolean;
}

export const FEAR_EFFECTS: Record<FearStage, FearEffectProfile> = {
  calm: { stage: 'calm', intensity: 0, heartbeat: 0, whisperChance: 0, vignette: 0, peripheral: false },
  uneasy: { stage: 'uneasy', intensity: 0.25, heartbeat: 0.4, whisperChance: 0.02, vignette: 0.18, peripheral: false },
  disturbed: { stage: 'disturbed', intensity: 0.55, heartbeat: 0.75, whisperChance: 0.06, vignette: 0.34, peripheral: true },
  panicked: { stage: 'panicked', intensity: 0.85, heartbeat: 1, whisperChance: 0.12, vignette: 0.5, peripheral: true },
};

export function fearEffects(fear: number): FearEffectProfile {
  return FEAR_EFFECTS[fearStage(fear)];
}

/** -------------------------------------------------------- hallucination catalogue */

export type HallucinationScope = 'private' | 'team';
export type HallucinationPhase = 'calm' | 'subtle' | 'suspicious' | 'manifest' | 'hunt';

export interface HallucinationDef {
  id: string;
  index: number;
  name: string;
  category: 'figure' | 'object' | 'sound' | 'light' | 'writing' | 'reflection' | 'crowd' | 'system';
  /** Rendered by the client with one of these primitives. */
  render: 'silhouette' | 'crowd' | 'object' | 'text' | 'audio' | 'light' | 'overlay' | 'photo';
  scope: HallucinationScope;
  /** 1 = atmospheric, 2 = noticeable, 3 = alarming. */
  intensity: 1 | 2 | 3;
  /** Earliest director phase this event may fire in. */
  phase: HallucinationPhase;
  minInterval: number;
  weight: number;
  duration: number;
  /** Preferred ghost (undefined = any). Used only to weight, never to force. */
  ghost?: GhostId;
  /** Room ids the event needs, if any. */
  rooms?: readonly string[];
  text?: string;
  description: string;
}

let nextEvent=0;
const H = (d: Omit<HallucinationDef, 'index'>): HallucinationDef => ({ ...d, index: nextEvent++ });

/** Door Escape events, in the order of the design catalogue. */
export const HALLUCINATIONS: readonly HallucinationDef[] = [
  H({ id: 'extra_teammate', name: 'Extra teammate', category: 'figure', render: 'silhouette', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 40, weight: 1.2, duration: 5, description: 'A survivor-shaped silhouette stands with the group and is gone when counted.' }),
  H({ id: 'distant_figure', name: 'Distant figure', category: 'figure', render: 'silhouette', scope: 'private', intensity: 1, phase: 'subtle', minInterval: 30, weight: 1.6, duration: 6, description: 'A motionless figure at the end of the corridor, gone after you look twice.' }),
  H({ id: 'blackboard_message', name: 'Blackboard message', category: 'writing', render: 'text', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 55, weight: 1.1, duration: 7, text: 'SOMEONE IS STILL ABSENT', description: 'Chalk writes itself on a classroom board.' }),
  H({ id: 'wrong_clock', name: 'Incorrect clock', category: 'object', render: 'object', scope: 'private', intensity: 1, phase: 'calm', minInterval: 45, weight: 1.0, duration: 8, description: 'A wall clock ticks backwards for a few seconds.' }),
  H({ id: 'moving_chair', name: 'Moving chair', category: 'object', render: 'object', scope: 'private', intensity: 1, phase: 'calm', minInterval: 35, weight: 1.3, duration: 3, description: 'A chair shifts a hand-span with nobody near it.' }),
  H({ id: 'following_footsteps', name: 'Following footsteps', category: 'sound', render: 'audio', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 40, weight: 1.5, duration: 6, description: 'Footsteps behind you that stop when you stop.' }),
  H({ id: 'window_silhouette', name: 'Window silhouette', category: 'figure', render: 'silhouette', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 50, weight: 1.1, duration: 5, description: 'Something stands outside a window, facing in.' }),
  H({ id: 'mirror_delay', name: 'Mirror delay', category: 'reflection', render: 'overlay', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 60, weight: 0.9, duration: 6, description: 'A reflection answers a beat late.' }),
  H({ id: 'empty_classroom', name: 'Occupied empty classroom', category: 'figure', render: 'crowd', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 65, weight: 0.9, duration: 5, description: 'An empty classroom is briefly full of motionless students.' }),
  H({ id: 'false_flashlight', name: 'False flashlight', category: 'light', render: 'light', scope: 'private', intensity: 1, phase: 'calm', minInterval: 30, weight: 1.4, duration: 6, description: 'A teammate\'s torch beam from a corridor they are not in.' }),
  H({ id: 'cupboard_knocking', name: 'Cupboard knocking', category: 'sound', render: 'audio', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 40, weight: 1.2, duration: 4, description: 'Three quiet knocks from inside a closed cupboard.' }),
  H({ id: 'teachers_desk', name: 'Register opens', category: 'object', render: 'object', scope: 'private', intensity: 1, phase: 'subtle', minInterval: 50, weight: 1.0, duration: 4, description: 'The register on the teacher\'s desk falls open by itself.' }),
  H({ id: 'wrong_floor_number', name: 'Wrong floor number', category: 'object', render: 'text', scope: 'private', intensity: 1, phase: 'calm', minInterval: 45, weight: 0.9, duration: 6, text: 'FLOOR -1', description: 'A floor sign reads a floor that does not exist.' }),
  H({ id: 'dark_corridor', name: 'Dark corridor', category: 'light', render: 'light', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 35, weight: 1.3, duration: 6, description: 'The lights ahead fade locally, then come back.' }),
  H({ id: 'unexpected_telephone', name: 'Unexpected telephone', category: 'sound', render: 'audio', scope: 'team', intensity: 2, phase: 'suspicious', minInterval: 120, weight: 0.8, duration: 6, description: 'The reception telephone rings on a dead line.' }),
  H({ id: 'distorted_cctv', name: 'Distorted CCTV', category: 'system', render: 'overlay', scope: 'private', intensity: 2, phase: 'suspicious', minInterval: 90, weight: 0.7, duration: 5, description: 'An authorised camera feed shows a silhouette in an empty room.' }),
  H({ id: 'torn_curtain', name: 'Curtain movement', category: 'object', render: 'object', scope: 'private', intensity: 1, phase: 'calm', minInterval: 40, weight: 1.1, duration: 4, description: 'A classroom curtain lifts with no wind in the building.' }),
  H({ id: 'classroom_attendance', name: 'Attendance call', category: 'writing', render: 'text', scope: 'team', intensity: 3, phase: 'suspicious', minInterval: 150, weight: 0.6, duration: 7, text: 'ATTENDANCE: {name}', description: 'An announcement takes attendance and reads out a player\'s nickname.' }),
  H({ id: 'shadow_movement', name: 'Shadow movement', category: 'light', render: 'overlay', scope: 'private', intensity: 1, phase: 'calm', minInterval: 30, weight: 1.5, duration: 4, description: 'A shadow moves against the object casting it.' }),
  H({ id: 'fake_door_movement', name: 'Fake door movement', category: 'object', render: 'object', scope: 'private', intensity: 1, phase: 'subtle', minInterval: 35, weight: 1.2, duration: 4, description: 'A distant door shifts, and is closed a second later.' }),
  H({ id: 'ceiling_fan', name: 'Ceiling fan', category: 'object', render: 'object', scope: 'private', intensity: 1, phase: 'calm', minInterval: 45, weight: 1.0, duration: 6, description: 'A stopped fan begins to turn on its own.' }),
  H({ id: 'library_disturbance', name: 'Library disturbance', category: 'sound', render: 'audio', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 55, weight: 1.0, duration: 5, description: 'Books fall from a shelf two rows away.' }),
  H({ id: 'bus_figure', name: 'Bus figure', category: 'figure', render: 'silhouette', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 70, weight: 0.8, duration: 6, rooms: ['bus_bay'], description: 'A silhouette takes a seat inside the abandoned bus.' }),
  H({ id: 'duplicate_survivor', name: 'Duplicate survivor', category: 'figure', render: 'silhouette', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 60, weight: 1.0, duration: 5, description: 'A distant copy of a teammate walks a short way and dissolves.' }),
  H({ id: 'last_bell', name: 'The last bell', category: 'sound', render: 'audio', scope: 'team', intensity: 2, phase: 'suspicious', minInterval: 140, weight: 0.7, duration: 6, description: 'The bell rings although the rope has not moved.' }),
  H({ id: 'unexpected_shadow', name: 'Unexpected shadow', category: 'light', render: 'overlay', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 50, weight: 1.2, duration: 4, description: 'A second shadow appears behind you, with no second body.' }),
  H({ id: 'moving_photograph', name: 'Moving photograph', category: 'object', render: 'photo', scope: 'private', intensity: 1, phase: 'subtle', minInterval: 55, weight: 0.9, duration: 5, description: 'A framed staff photograph has one more face than it did.' }),
  H({ id: 'basement_whisper', name: 'Basement whisper', category: 'sound', render: 'audio', scope: 'private', intensity: 2, phase: 'subtle', minInterval: 60, weight: 1.0, duration: 6, description: 'A whisper in the stairwell below the basement door.' }),
  H({ id: 'distant_handprint', name: 'Distant handprint', category: 'object', render: 'object', scope: 'private', intensity: 1, phase: 'subtle', minInterval: 50, weight: 1.0, duration: 8, description: 'A handprint appears on a window, from the outside.' }),
  H({ id: 'empty_courtyard', name: 'Assembly of silhouettes', category: 'crowd', render: 'crowd', scope: 'team', intensity: 3, phase: 'suspicious', minInterval: 160, weight: 0.5, duration: 8, rooms: ['courtyard'], description: 'A crowd of silhouettes stands at the assembly platform, then is gone.' }),
  H({id:'west_knock', name:'Three taps in the pipes', category:'sound', render:'audio', scope:'team', intensity:1, phase:'subtle', minInterval:55, weight:.95, duration:2, description:'Three taps in the pipes'}),
  H({id:'roll_call', name:'Someone calls roll', category:'sound', render:'audio', scope:'private', intensity:2, phase:'suspicious', minInterval:56, weight:.95, duration:3, description:'Someone calls roll'}),
  H({id:'night_shift', name:'Caretaker’s keys', category:'sound', render:'audio', scope:'private', intensity:3, phase:'manifest', minInterval:57, weight:.95, duration:4, description:'Caretaker’s keys'}),
  H({id:'iron_door', name:'Steel door slams', category:'sound', render:'audio', scope:'team', intensity:1, phase:'subtle', minInterval:58, weight:.95, duration:5, description:'Steel door slams'}),
  H({id:'back_steps', name:'Steps on the landing', category:'sound', render:'audio', scope:'private', intensity:2, phase:'suspicious', minInterval:59, weight:.95, duration:6, description:'Steps on the landing'}),
  H({id:'penalty', name:'Chalk scratches', category:'sound', render:'audio', scope:'private', intensity:3, phase:'manifest', minInterval:60, weight:.95, duration:2, description:'Chalk scratches'}),
  H({id:'desk_fall', name:'Desk tips over', category:'sound', render:'audio', scope:'team', intensity:1, phase:'subtle', minInterval:61, weight:.95, duration:3, description:'Desk tips over'}),
  H({id:'locker_rattle', name:'Locker rattles', category:'sound', render:'audio', scope:'private', intensity:2, phase:'suspicious', minInterval:62, weight:.95, duration:4, description:'Locker rattles'}),
  H({id:'crossing', name:'The crossing monitor', category:'figure', render:'silhouette', scope:'private', intensity:3, phase:'manifest', minInterval:63, weight:.95, duration:5, description:'The crossing monitor'}),
  H({id:'kneeling', name:'Under the desk', category:'figure', render:'silhouette', scope:'team', intensity:1, phase:'subtle', minInterval:64, weight:.95, duration:6, description:'Under the desk'}),
  H({id:'tilt', name:'Crooked prefect', category:'figure', render:'silhouette', scope:'private', intensity:2, phase:'suspicious', minInterval:65, weight:.95, duration:2, description:'Crooked prefect'}),
  H({id:'porter', name:'The night porter', category:'figure', render:'silhouette', scope:'private', intensity:3, phase:'manifest', minInterval:66, weight:.95, duration:3, description:'The night porter'}),
  H({id:'march', name:'Silent procession', category:'crowd', render:'crowd', scope:'team', intensity:1, phase:'subtle', minInterval:67, weight:.95, duration:4, description:'Silent procession'}),
  H({id:'line_up', name:'The punishment line', category:'crowd', render:'crowd', scope:'private', intensity:2, phase:'suspicious', minInterval:68, weight:.95, duration:5, description:'The punishment line'}),
  H({id:'choir', name:'The missing class', category:'crowd', render:'crowd', scope:'private', intensity:3, phase:'manifest', minInterval:69, weight:.95, duration:6, description:'The missing class'}),
  H({id:'last_bus', name:'Children at the window', category:'crowd', render:'crowd', scope:'team', intensity:1, phase:'subtle', minInterval:70, weight:.95, duration:2, description:'Children at the window'}),
  H({id:'failing_ballast', name:'Tube light fails', category:'light', render:'light', scope:'private', intensity:2, phase:'suspicious', minInterval:71, weight:.95, duration:3, description:'Tube light fails'}),
  H({id:'lantern', name:'Searching lantern', category:'light', render:'light', scope:'private', intensity:3, phase:'manifest', minInterval:72, weight:.95, duration:4, description:'Searching lantern'}),
  H({id:'red_lens', name:'Red inspection light', category:'light', render:'light', scope:'team', intensity:1, phase:'subtle', minInterval:73, weight:.95, duration:5, description:'Red inspection light'}),
  H({id:'arc', name:'Blue arc', category:'light', render:'light', scope:'private', intensity:2, phase:'suspicious', minInterval:74, weight:.95, duration:6, description:'Blue arc'}),
  H({id:'spare_seat', name:'Your seat is still warm', category:'writing', render:'text', scope:'private', intensity:3, phase:'manifest', minInterval:75, weight:.95, duration:2, description:'Your seat is still warm'}),
  H({id:'detention', name:'Nobody signed out', category:'writing', render:'text', scope:'team', intensity:1, phase:'subtle', minInterval:76, weight:.95, duration:3, description:'Nobody signed out'}),
  H({id:'wrong_name', name:'That is not your name', category:'writing', render:'text', scope:'private', intensity:2, phase:'suspicious', minInterval:77, weight:.95, duration:4, description:'That is not your name'}),
  H({id:'absence', name:'Present. Present. Present.', category:'writing', render:'text', scope:'private', intensity:3, phase:'manifest', minInterval:78, weight:.95, duration:5, description:'Present. Present. Present.'}),
];

export function hallucinationById(id: string): HallucinationDef | undefined {
  return HALLUCINATIONS.find((h) => h.id === id);
}

export const HALLUCINATION_COUNT = HALLUCINATIONS.length;

/** Events that may only ever be shown in an authorised CCTV feed. */
export const CCTV_ONLY_HALLUCINATIONS = ['distorted_cctv'] as const;

/** ------------------------------------------------------------- director tuning */

export const DIRECTOR = {
  /** Minor paranormal event cadence (seconds). */
  minorInterval: [25, 70] as [number, number],
  /** Major paranormal event cadence (seconds). */
  majorInterval: [90, 180] as [number, number],
  /** Nothing intense for this long after a hunt ends. */
  postHuntRecovery: [20, 40] as [number, number],
  /** Global cap on simultaneous private hallucinations. */
  maxConcurrent: 2,
  /** Never repeat the same event within this many seconds. */
  repeatLockout: 75,
  /** Per-player lockout between their own hallucinations. */
  playerLockout: 18,
  /** Minimum seconds between two team-wide events. */
  teamLockout: 90,
  /**
   * Tension cycle. The director walks these in order and only escalates when
   * the match supports it (progress, fear, time elapsed).
   */
  phases: ['calm', 'subtle', 'suspicious', 'manifest', 'hunt', 'recovery'] as const,
  phaseDurations: { calm: 45, subtle: 60, suspicious: 70, manifest: 40, hunt: 60, recovery: 30 },
  /** Fear multipliers per difficulty id (V0.4 presets). */
  fearMulByDifficulty: { casual: 0.7, story: 0.8, normal: 1, hard: 1.2, nightmare: 1.45 } as Record<string, number>,
} as const;

export type DirectorPhase = (typeof DIRECTOR.phases)[number];

/** Fear-adjusted event weights: panic makes quiet events rarer, dread rarer still. */
export function weightForEvent(def: HallucinationDef, ctx: { phase: DirectorPhase; avgFear: number; ghost?: GhostId }): number {
  const phaseOrder: DirectorPhase[] = ['calm', 'subtle', 'suspicious', 'manifest', 'hunt', 'recovery'];
  const need = phaseOrder.indexOf(def.phase);
  const have = phaseOrder.indexOf(ctx.phase);
  if (need > have + 1) return 0;
  let w = def.weight;
  if (ctx.ghost && def.ghost === ctx.ghost) w *= 1.6;
  // At high fear subtle events lose value and alarming ones gain it.
  if (ctx.avgFear > 70) w *= def.intensity >= 2 ? 1.35 : 0.6;
  if (ctx.avgFear < 25) w *= def.intensity >= 3 ? 0.5 : 1.1;
  return w;
}
