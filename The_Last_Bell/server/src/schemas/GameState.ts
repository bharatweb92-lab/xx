/**
 * Colyseus Schema definitions — the authoritative, bandwidth-efficient
 * state synchronised to every client. Only small primitives and
 * collections are used; transient events travel as room messages instead.
 *
 * Uses the @colyseus/schema v5 `schema()` + `t.*` builder API. Every
 * primitive carries an explicit `.default(...)` so the property always
 * exists on both the encoder and the reflection decoder (v5 does not
 * auto-default primitives).
 *
 * V0.2 INFORMATION PRIVACY — fields tagged `.view()` are encoded ONLY for
 * clients whose `StateView` contains the owning instance (the room manages
 * the memberships). Transform fields are view-tagged so that:
 *  - the invisible (spirit-form) human ghost's coordinates never reach
 *    survivor clients;
 *  - survivor coordinates/hiding spots only reach the ghost player when
 *    the survivor is genuinely detectable (line of sight / noise);
 *  - in Classic mode every player ref is added to every view, so classic
 *    behaviour is bit-for-bit what it was in V0.1.
 * The installed @colyseus/sdk decodes view sections transparently — no
 * client-side view declaration is required.
 */
import { schema, t, type SchemaType } from '@colyseus/schema';

export const PlayerState = schema({
  name: t.string().default(''),
  color: t.string().default('#B03A2E'),
  ready: t.boolean().default(false),
  isHost: t.boolean().default(false),
  connected: t.boolean().default(true),
  // Transform (server-authoritative, VIEW-FILTERED for privacy).
  x: t.number().view().default(0),
  z: t.number().view().default(0),
  // V0.3 — elevation and the level the player is standing on.
  y: t.number().view().default(0),
  level: t.string().view().default('ground'),
  onStair: t.boolean().view().default(false),
  yaw: t.number().view().default(0),
  pitch: t.number().view().default(0),
  speed: t.number().view().default(0), // current horizontal speed (for remote animation)
  // Flags (public — lobby/HUD need them for every player).
  moving: t.boolean().view().default(false),
  sprinting: t.boolean().view().default(false),
  crouching: t.boolean().view().default(false),
  flashMode:t.number().view().default(1),
  snaredUntil:t.number().view().default(0),
  flashlightOn: t.boolean().view().default(false),
  // Gameplay.
  state: t.number().default(0), // PlayerState enum (public: alive/downed feed)
  exhausted:t.boolean().default(false),
  stamina: t.number().default(100),
  battery: t.number().default(100),
  /** V0.5.2 — emergency reserve in seconds (recharges while the light is off). */
  reserve: t.number().default(45),
  /** True while the dim emergency beam is the one burning. */
  emergency: t.boolean().default(false),
  downedTimer: t.number().default(0),
  reviveProgress: t.number().default(0), // 0..1, shown on teammates' HUD
  kit: t.number().default(0),
  hidingSpotId: t.string().view().default(''), // private: ghost must not read it
  interactAction: t.string().view().default(''),
  passageReadyAt:t.number().default(0),
  inventory: t.array('string'),
  // Per-match statistics (results screen).
  rescues: t.number().default(0),
  assistCount: t.number().default(0),
  itemsCollected: t.number().default(0),
  objectivesDone: t.number().default(0),
  voteRematch: t.boolean().default(false),
  // V0.2 — roles and hunt statistics.
  role: t.string().default('survivor'), // 'survivor' | 'ghost' (public in lobby)
  /** Door Escape only: the server-assigned personal focus for this survivor. */
  squadRole: t.string().default(''),
  volunteerGhost: t.boolean().default(false),
  selfRevives: t.number().default(0), // remaining solo self-recoveries
  statHunts: t.number().default(0), // hunts initiated as the ghost
  statTraps: t.number().default(0), // traps triggered (ghost owner)
  statAttacks: t.number().default(0), // successful attacks as the ghost
  helpfulScore: t.number().default(0), // most-helpful-survivor ranking
  // ---- V0.4 psychological horror + investigation ----
  fear: t.number().default(8), // 0..100, server-controlled
  fearStage: t.string().default('calm'), // calm | uneasy | disturbed | panicked
  evidenceFound: t.number().default(0), // confirmed clues contributed
  suspectedGhost: t.string().default(''), // the ghost this player believes in
  xpGained: t.number().default(0), // match XP from investigation
});

export const GhostState = schema({
  x: t.number().default(0),
  z: t.number().default(0),
  // V0.3 — the AI ghost walks the same five floors as the players.
  y: t.number().default(0),
  level: t.string().default('ground'),
  yaw: t.number().default(0),
  speed: t.number().default(0),
  state: t.number().default(0), // GhostState enum
  visible: t.boolean().default(false), // manifested (not fully hidden)
  targetId: t.string().default(''),
  // ---- V0.4 identity + readable intent ----
  ghostType: t.string().default('headmaster'),
  personality: t.string().default('patient'),
  /** Human-readable state name for the HUD ("HUNT_WARNING", "SEARCH"…). */
  stateName: t.string().default('DORMANT'),
  bendUntil:t.number().default(0),
  reachUntil:t.number().default(0),
  intent: t.string().default(''),
  /** Counts down through a hunt warning; 0 when nothing is being announced. */
  warningTimer: t.number().default(0),
  warningName: t.string().default(''),
  warningCue: t.string().default(''),
  /** True while the ghost is frozen by valid observation (Observer). */
  observed: t.boolean().default(false),
  /** True while invisible-hunt is in effect (Echo silent approach). */
  silent: t.boolean().default(false),
});

/**
 * V0.2 — the human-controlled ghost. Non-view fields are public (survivors
 * must know when the Headmaster is manifested / hunting / imitating).
 * Coordinate fields are VIEW-FILTERED: only clients whose view contains
 * this instance receive them — the ghost player always, survivors only
 * while the ghost is physically visible (manifested, hunting, stunned,
 * recovery or imitating).
 */
export const GhostHumanState = schema({
  active: t.boolean().default(false), // a human ghost exists this match
  controlled: t.boolean().default(true), // false while the AI covers a disconnect
  form: t.number().default(0), // GhostForm enum (public — drives warnings)
  manifestProgress: t.number().default(0), // 0..1 gradual appearance
  imitating: t.boolean().default(false),
  imitateName: t.string().default(''), // whose face the ghost is wearing
  imitateColor: t.string().default(''),
  huntTimer: t.number().default(0), // seconds left in the current hunt
  huntWarning: t.number().default(0), // seconds of warning bell remaining
  stunTimer: t.number().default(0),
  attackWindup: t.number().default(0), // >0 while an attack is being telegraphed
  /** True while survivors can physically see the ghost (public, cheap). */
  visible: t.boolean().default(false),
  // VIEW-FILTERED coordinates (see above).
  x: t.number().view().default(0),
  z: t.number().view().default(0),
  y: t.number().view().default(0),
  level: t.string().view().default('ground'),
  yaw: t.number().view().default(0),
  pitch: t.number().view().default(0),
  speed: t.number().view().default(0),
});

export const ItemState = schema({
  type: t.number().default(0), // ItemType enum
  x: t.number().default(0),
  z: t.number().default(0),
  // V0.5.2 — an item knows which floor it is on and how high its surface is, so
  // a fuse in the library can never be picked up from the courtyard below it.
  y: t.number().default(0),
  level: t.string().default('ground'),
  holderId: t.string().default(''), // '' = lying on the ground
  active: t.boolean().default(true),
});

export const DoorState = schema({
  open: t.boolean().default(false),
  locked: t.boolean().default(false),
  // V0.2 — Door Curse ability.
  cursed: t.boolean().default(false),
  cursedTimer: t.number().default(0),
  chalked: t.boolean().default(false),
  brace:t.number().default(0), // 0 available, 1 reinforced, 2 broken this round
  braceDamage:t.number().default(0),
});

/** V0.3 — searchable furniture (server-seeded, one entry per object). */
export const SearchableState = schema({
  room: t.string().default(''),
  level: t.string().default('ground'),
  kind: t.string().default('cabinet'),
  x: t.number().default(0),
  z: t.number().default(0),
  y: t.number().default(0),
  opened: t.boolean().default(false),
  progress: t.number().default(0), // 0..1 while a player is searching
  searchedBy: t.string().default(''),
  loot: t.string().default(''), // '' | 'battery' | 'fuse' | 'key' | 'tool'
});

/** V0.3 — rooftop weather, driven by the seed so every client agrees. */
export const WeatherState = schema({
  kind: t.string().default('overcast'), // clear | overcast | rain | storm | fog
  windSpeed: t.number().default(0), // m/s
  rainIntensity: t.number().default(0), // 0..1
  fogDensity: t.number().default(0), // 0..1
  lightningTimer: t.number().default(0),
});

/** V0.3 — basement generator state machine. */
export const GeneratorState = schema({
  state: t.string().default('dead'), // dead | priming | running | failing
  fuel: t.number().default(0), // 0..1
  rpm: t.number().default(0), // 0..1 (audio/visual pitch)
  repairs: t.number().default(0), // successful restarts this match
  overload: t.number().default(0), // 0..1, rises while the hunt is active
});

/** V0.3 — escape routes. */
export const EscapeState = schema({
  id: t.string().default(''),
  name: t.string().default(''),
  level: t.string().default('ground'),
  open: t.boolean().default(false),
  requires: t.string().default('gate'), // gate | power | keys | crowbar
  progress: t.number().default(0),
});

/**
 * V0.4 — a deployed motion sensor. Public: the survivor network shares its
 * read-outs, and the indicator lights are visible to everyone.
 */
export const SensorState = schema({
  room: t.string().default(''),
  level: t.string().default('ground'),
  x: t.number().default(0),
  z: t.number().default(0),
  y: t.number().default(0),
  battery: t.number().default(100),
  triggers: t.number().default(0),
  byId: t.string().default(''),
});

/**
 * V0.4 — a supernatural event currently visible to the whole team: decoy
 * silhouettes, warnings, phantom doors. Purely presentational; never authoritative.
 */
export const GhostEventLog = schema({
  kind: t.string().default(''), // decoy | warning | phantomDoor | attendance | …
  name: t.string().default(''),
  x: t.number().default(0),
  y: t.number().default(0),
  z: t.number().default(0),
  level: t.string().default('ground'),
  yaw: t.number().default(0),
  /** Seconds remaining. */
  ttl: t.number().default(0),
  /** Decoys walk along this CSV of "x:y:z:level" steps. */
  path: t.string().default(''),
  look: t.string().default('ghost'),
  copyId: t.string().default(''),
  byId: t.string().default(''),
});

/**
 * V0.5 — a mission as published to every client. Small and public: status,
 * progress, the next step's label and where it is. The journal detail and every
 * puzzle answer stay private (sent per player).
 */
export const MissionState = schema({
  defId: t.string().default(''),
  name: t.string().default(''),
  category: t.string().default('electrical'),
  status: t.string().default('available'),
  optional: t.boolean().default(false),
  progress: t.number().default(0),
  stepLabel: t.string().default(''),
  hint: t.string().default(''),
  discovered: t.boolean().default(false),
  reward: t.string().default(''),
  difficulty: t.number().default(0),
  estSeconds: t.number().default(0),
  failed: t.boolean().default(false),
});

/** V0.5 — a mission crate being carried across the school. */
export const CrateState = schema({
  x: t.number().default(0),
  y: t.number().default(0),
  z: t.number().default(0),
  level: t.string().default('ground'),
  targetX: t.number().default(0),
  targetZ: t.number().default(0),
  targetLevel: t.string().default('ground'),
  carriers: t.string().default(''),
  delivered: t.boolean().default(false),
});

/**
 * V0.5 — every mission field in one nested schema. Colyseus allows 63 fields per
 * schema, so the mission system owns its own subtree instead of widening the
 * top-level state (same reason the ghost and world trees are nested).
 */
export const MissionInfo = schema({
  enabled: t.boolean().default(true),
  mode: t.string().default('auto'), // auto | compact | standard | full | custom
  major: t.number().default(0),
  optional: t.number().default(0),
  completed: t.number().default(0),
  /** Generator capacity available to the power-distribution missions. */
  capacity: t.number().default(3),
  /** zoneId -> 1 when a mission has routed power there. */
  power: t.map('number'),
  missions: t.map(MissionState),
  crates: t.map(CrateState),
});

/**
 * V0.5.2 THE FINAL EXIT — the Door Escape progression, published as its own
 * subtree. GameState already carries the maximum 63 fields, so (exactly like
 * MissionInfo and the ghost trees) the escape owns a nested schema instead of
 * widening the root. Fields the client must draw live here; the authoritative
 * numbers behind them live in shared/progression.ts on the server.
 */
export const EscapeProgress = schema({
  coach: t.boolean().default(false),
  snares:t.string().default(''),
  ward:t.string().default(""),
  route: t.string().default(""),
  dawn: t.boolean().default(false),
  /** Separate extraction modes: door | helicopter | combined (legacy). */
  mode: t.string().default('door'),
  /** Fuses sunk into the generator (0..3). */
  fusesInstalled: t.number().default(0),
  /** V0.5.3 — live horror stage 1..6, derived from real completion. */
  tensionStage: t.number().default(1),
  /** The crowbar has been picked up (the only chain tool in the game). */
  crowbarFound: t.boolean().default(false),
  /** The chain is off the gate. Permanent for the match. */
  chainRemoved: t.boolean().default(false),
  /** 0..1 swing of the two gate leaves. */
  gateProgress: t.number().default(0),
  /** Canonical generator phase (mirrors shared/progression.ts). */
  service: t.string().default(''),
  generatorPhase: t.string().default('OFFLINE'),
  /** 0..1 cooperative repair progress (survives an interrupted repair). */
  repairProgress: t.number().default(0),
  /** How many survivors are holding the repair right now (co-op timing). */
  repairers: t.number().default(0),
});

/**
 * V0.5.3 — one physical drawer. `pull` is the authoritative slide (0..1); the
 * client only interpolates towards it, so two survivors can never disagree about
 * how far a drawer is open or whether loot is reachable.
 */
export const DrawerState = schema({
  pull: t.number().default(0),
  target: t.number().default(0),
  open: t.boolean().default(false),
  loot: t.string().default(''),
  looted: t.boolean().default(false),
  by: t.string().default(''),
});

/**
 * V0.5.3 — one hiding spot's live occupancy and transition progress.
 */
export const HideSpotState = schema({
  /** 0 = outside, 1 = fully inside; the transition itself is server-timed. */
  fill: t.number().default(0),
  occupant: t.string().default(''),
  /** Somebody is in the middle of getting in or out. */
  busy: t.boolean().default(false),
});

export const GameState = schema({
  matchState: t.number().default(0), // MatchState enum
  matchTime: t.number().default(0), // seconds since match start
  countdown: t.number().default(0), // seconds remaining in COUNTDOWN
  seed: t.number().default(0),
  difficulty: t.string().default('normal'),
  practice: t.boolean().default(false),
  code: t.string().default(''),
  maxPlayers: t.number().default(6),
  // Objectives.
  fusesInserted: t.number().default(0),
  fusesRequired: t.number().default(3), // V0.2: scaled by survivor count / host config
  generatorProgress: t.number().default(0), // 0..1 repair progress
  powerOn: t.boolean().default(false),
  gateOpen: t.boolean().default(false),
  escapedCount: t.number().default(0),
  aliveCount: t.number().default(0),
  winner: t.string().default(''), // '' | 'survivors' | 'ghost'
  winDetail: t.string().default(''), // V0.2: 'allEscaped'|'partial'|'allEliminated'|'timeout'|'genius'
  // V0.2 — mode + lobby configuration (all public lobby information).
  mode: t.string().default('classic'), // 'classic' | 'hunt'
  ghostSelection: t.string().default('random'),
  hostGhostId: t.string().default(''), // host's pick for 'host' selection
  huntPreset: t.string().default('normal'),
  matchDuration: t.number().default(0), // hunt time limit (s), 0 = none
  revivalEnabled: t.boolean().default(true),
  roleReveal: t.number().default(0), // seconds remaining in ROLE_REVEAL
  soloBalance: t.boolean().default(false), // 2-player hunt balance active
  blackoutZones: t.map('number'), // zoneId -> seconds of blackout remaining
  // Collections.
  players: t.map(PlayerState),
  ghost: t.ref(GhostState), // Classic-mode AI ghost (V0.1)
  ghostHuman: t.ref(GhostHumanState), // V0.2 human ghost
  items: t.map(ItemState),
  // V0.5.3 — physical furniture: drawers and shared hiding spots.
  drawers: t.map(DrawerState),
  hideSpots: t.map(HideSpotState),
  doors: t.map(DoorState),
  // ---- V0.3 multi-floor world ----
  playArea: t.string().default('standard'), // compact | standard | full | custom
  activeLevels: t.string().default('ground'), // comma list, same for every client
  ceilingHeight: t.number().default(3.5),
  weather: t.ref(WeatherState),
  generator: t.ref(GeneratorState),
  searchables: t.map(SearchableState),
  escapeRoutes: t.map(EscapeState),
  activeCctv: t.string().default(''), // camera id the CCTV room is watching
  cctvPower: t.boolean().default(false),
  secretPassages: t.array('string'),
  // ---- V0.4 THE INTELLIGENCE OF FEAR ----
  ghostType: t.string().default('headmaster'),
  ghostPersonality: t.string().default('patient'),
  /** V0.4 lobby configuration (public). */
  adaptiveAI: t.boolean().default(true),
  investigationEnabled: t.boolean().default(true),
  hiddenGhostIdentity: t.boolean().default(true),
  horrorIntensity: t.number().default(1), // 0.4 .. 1.6
  eventFrequency: t.number().default(1), // 0.4 .. 2
  v04Difficulty: t.string().default('normal'), // casual | normal | hard | nightmare
  /** Director state, broadcast so the HUD and debug overlay agree. */
  horrorPhase: t.string().default('calm'),
  horrorLevel: t.number().default(0.15), // director intensity 0..1
  avgFear: t.number().default(0),
  /** Collective investigation state. */
  evidenceCount: t.number().default(0),
  identifiedGhost: t.string().default(''), // '' until the fingerprint is complete
  suspectedGhost: t.string().default(''),
  /** Active ghost abilities with expiry, e.g. silence / light interference. */
  silentUntil: t.number().default(0),
  lockdownCount: t.number().default(0),
  // Collections.
  sensors: t.map(SensorState),
  ghostEvents: t.map(GhostEventLog),
  // ---- V0.5 EVERY NIGHT IS DIFFERENT ----
  mission: t.ref(MissionInfo),
  // ---- V0.5.2 THE FINAL EXIT ----
  escape: t.ref(EscapeProgress),
});

export type PlayerState = SchemaType<typeof PlayerState>;
export type GhostState = SchemaType<typeof GhostState>;
export type GhostHumanState = SchemaType<typeof GhostHumanState>;
export type ItemState = SchemaType<typeof ItemState>;
export type DoorState = SchemaType<typeof DoorState>;
export type SearchableState = SchemaType<typeof SearchableState>;
export type WeatherState = SchemaType<typeof WeatherState>;
export type GeneratorState = SchemaType<typeof GeneratorState>;
export type EscapeState = SchemaType<typeof EscapeState>;
export type SensorState = SchemaType<typeof SensorState>;
export type GhostEventLog = SchemaType<typeof GhostEventLog>;
export type MissionInfo = SchemaType<typeof MissionInfo>;
export type EscapeProgress = SchemaType<typeof EscapeProgress>;
export type MissionState = SchemaType<typeof MissionState>;
export type CrateState = SchemaType<typeof CrateState>;
export type GameState = SchemaType<typeof GameState>;
