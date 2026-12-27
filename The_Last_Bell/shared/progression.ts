/**
 * V0.5.2 "THE FINAL EXIT" — the one canonical escape progression.
 *
 * Before this module the escape was assembled from four unrelated flag sets
 * (`gateUnlocked` / `gateOpen` / `escapeFlags.gateKeyTurned` /
 * `escapeFlags.gateMechanismOpen`), the generator lived in `WorldV3` with its
 * own `priming|running` machine, and the "mission" layer could each write the
 * gate. The result was a game that asked for a *gate key* — a requirement that
 * does not exist in Door Escape — and where the client and the server could
 * disagree about whether the gate was open.
 *
 * Door Escape has exactly one sequence and exactly two gate requirements:
 *
 *   fuses (3) → repair generator → start generator → main power switch
 *   crowbar → remove chain
 *   mainPowerRestored && chainRemoved → gate opens → physically walk out
 *
 * Both progression orders are legal, and different survivors may complete the
 * two halves simultaneously. Nothing else — no key, no mission, no second exit —
 * can open the gate.
 *
 * Every function here is pure: it takes a state, returns a new state plus the
 * events the server should broadcast. No timers, no network, no Three.js, so the
 * whole escape can be unit-tested in milliseconds (tests/v052-progression.test.ts).
 */

// ---------------------------------------------------------------------------
// Constants — the whole progression in one table
// ---------------------------------------------------------------------------

/** Fuses that must be sunk into the generator before it can be repaired. */
export const FUSES_REQUIRED = 3;
/** Exactly one crowbar exists per match, from the first second. */
export const CROWBARS_REQUIRED = 1;
/** Hold time to press one fuse into a socket (s). */
export const FUSE_INSTALL_SECONDS = 1;
/** Generator repair hold time by number of cooperating survivors. */
export const REPAIR_SECONDS: Readonly<Record<number, number>> = { 1: 7, 2: 5, 3: 4 };
/** Hold time to crank the generator once it is repaired (s). */
export const GENERATOR_START_SECONDS = 2;
/** Hold time on the main school power switch (s). */
export const POWER_SWITCH_SECONDS = 1.5;
/** Hold time to lever the chain off the gate with the crowbar (s). */
export const CHAIN_REMOVE_SECONDS = 6;
/** Hold time to press the gate motor button (s). */
export const GATE_ACTIVATE_SECONDS = 2;
/** How long the two leaves take to swing fully open (s). */
export const GATE_OPEN_SECONDS = 8;
/** Gate leaves are traversable as soon as this share of the swing is done. */
export const GATE_TRAVERSABLE_AT = 0.6;
/** Seconds a survivor has to reach the gate after it has fully opened. */
export const FINAL_EXTRACTION_SECONDS = 60;
/** Emergency blackout length bounds (s), rolled by the director. */
export const BLACKOUT_MIN_SECONDS = 4;
export const BLACKOUT_MAX_SECONDS = 12;

export type GeneratorPhase =
  | 'OFFLINE'
  | 'MISSING_FUSES'
  | 'READY_TO_REPAIR'
  | 'REPAIRING'
  | 'REPAIRED'
  | 'STARTING'
  | 'RUNNING';

/** Everything the escape needs to know, and nothing else. */
export interface ProgressionState {
  // Fuse spine. Invariant: fusesWorld + fusesHeld + fusesInstalled === 3.
  fusesWorld: number;
  fusesHeld: number;
  fusesInstalled: number;
  // Generator.
  generatorPhase: GeneratorPhase;
  /** 0..1 repair progress; preserved when a repairer walks away. */
  repairProgress: number;
  /** Survivors currently holding the repair interaction. */
  repairers: number;
  /** 0..1 progress of the "crank" that follows a completed repair. */
  startProgress: number;
  // Electricity.
  mainPowerRestored: boolean;
  /** Supernatural interference — never erases progression. */
  blackout: boolean;
  // Crowbar + chain.
  crowbarFound: boolean;
  chainRemoved: boolean;
  /** 0..1 while the chain is being levered off. */
  chainProgress: number;
  // Gate.
  gateOpening: boolean;
  /** 0..1 swing of the leaves. */
  gateProgress: number;
  gateOpen: boolean;
  /** Session ids that have physically crossed the extraction line. */
  escaped: string[];
}

export type ProgressionEvent =
  | 'fuse-installed'
  | 'generator-repaired'
  | 'generator-started'
  | 'power-restored'
  | 'chain-removed'
  | 'gate-opening'
  | 'gate-open'
  | 'escaped'
  | 'blackout-start'
  | 'blackout-end';

export interface Step<T = ProgressionState> {
  ok: boolean;
  /** Empty when ok; a short, player-facing reason otherwise. */
  reason: string;
  state: T;
  events: ProgressionEvent[];
}

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

/** A fresh match: nothing done, gate shut, chain on. */
export function defaultProgression(): ProgressionState {
  return {
    fusesWorld: FUSES_REQUIRED,
    fusesHeld: 0,
    fusesInstalled: 0,
    generatorPhase: 'OFFLINE',
    repairProgress: 0,
    repairers: 0,
    startProgress: 0,
    mainPowerRestored: false,
    blackout: false,
    crowbarFound: false,
    chainRemoved: false,
    chainProgress: 0,
    gateOpening: false,
    gateProgress: 0,
    gateOpen: false,
    escaped: [],
  };
}

function clone(s: ProgressionState): ProgressionState {
  return { ...s, escaped: [...s.escaped] };
}

function fail(s: ProgressionState, reason: string): Step {
  return { ok: false, reason, state: clone(s), events: [] };
}

function ok(s: ProgressionState, events: ProgressionEvent[] = []): Step {
  s.generatorPhase = deriveGeneratorPhase(s);
  return { ok: true, reason: '', state: s, events };
}

/**
 * The generator phase is *derived* from the fuse/repair facts, so it can never
 * drift away from them (the V0.5.1 bug where the generator said "running" while
 * the sockets were empty).
 */
export function deriveGeneratorPhase(s: ProgressionState): GeneratorPhase {
  if (s.generatorPhase === 'RUNNING') return 'RUNNING';
  if (s.generatorPhase === 'STARTING' || s.startProgress > 0) return 'STARTING';
  if (s.generatorPhase === 'REPAIRED') return 'REPAIRED';
  if (s.fusesInstalled < FUSES_REQUIRED) return s.fusesInstalled === 0 ? 'OFFLINE' : 'MISSING_FUSES';
  return s.repairers > 0 || s.repairProgress > 0 ? 'REPAIRING' : 'READY_TO_REPAIR';
}

// ---------------------------------------------------------------------------
// Invariants
// ---------------------------------------------------------------------------

/** worldFuses + heldFuses + installedFuses === 3 — never more, never fewer. */
export function fuseInvariant(s: ProgressionState): boolean {
  return s.fusesWorld + s.fusesHeld + s.fusesInstalled === FUSES_REQUIRED;
}

/** Problems with a state, for tests and the server's sanity checks. */
export function validateProgression(s: ProgressionState): string[] {
  const problems: string[] = [];
  if (!fuseInvariant(s)) {
    problems.push(`fuse invariant broken: ${s.fusesWorld}+${s.fusesHeld}+${s.fusesInstalled}`);
  }
  if (s.fusesInstalled > FUSES_REQUIRED) problems.push('too many installed fuses');
  if (s.fusesHeld < 0 || s.fusesWorld < 0) problems.push('negative fuse count');
  if (s.gateOpen && !(s.mainPowerRestored && s.chainRemoved)) problems.push('gate open without requirements');
  if (s.chainRemoved && !s.crowbarFound) problems.push('chain removed without a crowbar');
  if (s.mainPowerRestored && s.generatorPhase !== 'RUNNING') problems.push('power restored without a running generator');
  for (const [k, v] of Object.entries({ repairProgress: s.repairProgress, gateProgress: s.gateProgress, chainProgress: s.chainProgress, startProgress: s.startProgress })) {
    if (!(v >= 0 && v <= 1)) problems.push(`${k} out of range: ${v}`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Fuses
// ---------------------------------------------------------------------------

/** Pick a fuse up from the world (or a searched container). */
export function pickupFuse(s: ProgressionState): Step {
  if (s.fusesWorld <= 0) return fail(s, 'There are no fuses left to find.');
  const next = clone(s);
  next.fusesWorld -= 1;
  next.fusesHeld += 1;
  return ok(next);
}

/** Drop a held fuse on the floor (it returns to the world pool). */
export function dropFuse(s: ProgressionState): Step {
  if (s.fusesHeld <= 0) return fail(s, 'You are not carrying a fuse.');
  const next = clone(s);
  next.fusesHeld -= 1;
  next.fusesWorld += 1;
  return ok(next);
}

/**
 * Press a held fuse into a socket. The caller must already have validated
 * distance, floor and line of sight; this guards ownership and ordering so two
 * survivors racing for the last socket cannot both win.
 */
export function installFuse(s: ProgressionState): Step {
  if (s.fusesInstalled >= FUSES_REQUIRED) return fail(s, 'All three sockets are full.');
  if (s.fusesHeld <= 0) return fail(s, 'You are not carrying a fuse.');
  if (s.generatorPhase === 'RUNNING') return fail(s, 'The generator is already running.');
  const next = clone(s);
  next.fusesHeld -= 1;
  next.fusesInstalled += 1;
  return ok(next, ['fuse-installed']);
}

// ---------------------------------------------------------------------------
// Generator repair + startup
// ---------------------------------------------------------------------------

/** Repair hold time for a given number of helpers (1 → 7 s … 3+ → 4 s). */
export function repairSecondsFor(helpers: number): number {
  const n = Math.max(1, Math.min(3, Math.floor(helpers)));
  return REPAIR_SECONDS[n] ?? 7;
}

export function canRepair(s: ProgressionState): boolean {
  return s.fusesInstalled === FUSES_REQUIRED && (s.generatorPhase === 'READY_TO_REPAIR' || s.generatorPhase === 'REPAIRING');
}

/**
 * Advance a repair by `dt` seconds with `helpers` survivors cooperating.
 * Progress is preserved when everyone stops, so a hunt always costs time but
 * never wipes the work (test 16).
 */
export function tickRepair(s: ProgressionState, dt: number, helpers: number): Step {
  if (!canRepair(s)) return fail(s, 'The generator needs all three fuses first.');
  if (dt <= 0) return fail(s, 'No repair time elapsed.');
  const next = clone(s);
  next.repairers = Math.max(0, Math.floor(helpers));
  next.repairProgress = Math.min(1, next.repairProgress + dt / repairSecondsFor(helpers));
  const events: ProgressionEvent[] = [];
  if (next.repairProgress >= 1 && next.generatorPhase !== 'REPAIRED') {
    next.generatorPhase = 'REPAIRED';
    next.repairers = 0;
    events.push('generator-repaired');
  }
  return ok(next, events);
}

/** A survivor letting go of the repair — progress stays where it is. */
export function releaseRepair(s: ProgressionState, helpers: number): Step {
  const next = clone(s);
  next.repairers = Math.max(0, Math.floor(helpers));
  return ok(next);
}

/** Crank the repaired generator (2 s hold). */
export function tickStart(s: ProgressionState, dt: number): Step {
  if (s.generatorPhase === 'RUNNING') return fail(s, 'The generator is already running.');
  if (s.generatorPhase !== 'REPAIRED' && s.generatorPhase !== 'STARTING') {
    return fail(s, 'Repair the generator first.');
  }
  const next = clone(s);
  next.generatorPhase = 'STARTING';
  next.startProgress = Math.min(1, next.startProgress + dt / GENERATOR_START_SECONDS);
  const events: ProgressionEvent[] = [];
  if (next.startProgress >= 1) {
    next.generatorPhase = 'RUNNING';
    events.push('generator-started');
  }
  return ok(next, events);
}

export function generatorRunning(s: ProgressionState): boolean {
  return s.generatorPhase === 'RUNNING';
}

// ---------------------------------------------------------------------------
// Main power switch
// ---------------------------------------------------------------------------

/** The switch only works once the generator is actually running. */
export function canActivatePower(s: ProgressionState): boolean {
  return generatorRunning(s) && !s.mainPowerRestored;
}

export function activatePower(s: ProgressionState): Step {
  if (s.mainPowerRestored) return fail(s, 'The power is already on.');
  if (!generatorRunning(s)) return fail(s, 'No power — start the generator first.');
  const next = clone(s);
  next.mainPowerRestored = true;
  return ok(next, ['power-restored']);
}

/** The gate motor has electricity: power on, generator running, no blackout. */
export function gateMotorPowered(s: ProgressionState): boolean {
  return s.mainPowerRestored && generatorRunning(s) && !s.blackout;
}

// ---------------------------------------------------------------------------
// Crowbar + chain
// ---------------------------------------------------------------------------

export function takeCrowbar(s: ProgressionState): Step {
  if (s.crowbarFound) return fail(s, 'The crowbar has already been found.');
  const next = clone(s);
  next.crowbarFound = true;
  return ok(next);
}

export function canRemoveChain(s: ProgressionState, hasCrowbar: boolean): boolean {
  return hasCrowbar && !s.chainRemoved;
}

/**
 * Lever the chain off (6 s hold). Deliberately independent of the power spine:
 * ORDER B — chain first, electricity later — must work identically (test 21).
 */
export function tickChain(s: ProgressionState, dt: number, hasCrowbar: boolean): Step {
  if (s.chainRemoved) return fail(s, 'The chain is already off.');
  if (!hasCrowbar) return fail(s, 'Crowbar Required');
  const next = clone(s);
  next.chainProgress = Math.min(1, next.chainProgress + dt / CHAIN_REMOVE_SECONDS);
  const events: ProgressionEvent[] = [];
  if (next.chainProgress >= 1) {
    next.chainRemoved = true;
    events.push('chain-removed');
  }
  return ok(next, events);
}

/** Chain progress is lost if the survivor walks away (it is a physical pry). */
export function cancelChain(s: ProgressionState): Step {
  const next = clone(s);
  next.chainProgress = 0;
  return ok(next);
}

// ---------------------------------------------------------------------------
// The gate — exactly two requirements, no key, no mission
// ---------------------------------------------------------------------------

/**
 * canOpenGate = mainPowerRestored && chainRemoved && !gateOpening && !gateOpen
 * — verbatim from the design, and the only place the rule is expressed.
 */
export function canOpenGate(s: ProgressionState): boolean {
  return s.mainPowerRestored && s.chainRemoved && !s.gateOpening && !s.gateOpen;
}

/** Why the gate button refuses to move, in the order the player should fix it. */
export function gateBlocker(s: ProgressionState): string {
  if (s.gateOpen || s.gateOpening) return '';
  if (!s.chainRemoved) return 'Remove Chain';
  if (!s.mainPowerRestored) return 'Restore Power';
  return '';
}

export function activateGate(s: ProgressionState): Step {
  if (canOpenGate(s)) {
    const next = clone(s);
    next.gateOpening = true;
    next.gateProgress = 0;
    return ok(next, ['gate-opening']);
  }
  const blocker = gateBlocker(s);
  return fail(s, blocker || 'The gate will not move.');
}

/** Advance the swing; the leaves stay solid until GATE_TRAVERSABLE_AT. */
export function tickGate(s: ProgressionState, dt: number): Step {
  if (!s.gateOpening || s.gateOpen) return fail(s, 'The gate is not moving.');
  const next = clone(s);
  next.gateProgress = Math.min(1, next.gateProgress + dt / GATE_OPEN_SECONDS);
  const events: ProgressionEvent[] = [];
  if (next.gateProgress >= 1) {
    next.gateOpen = true;
    next.gateOpening = false;
    events.push('gate-open');
  }
  return ok(next, events);
}

/** Enough clearance to physically walk through. */
export function gateTraversable(s: ProgressionState): boolean {
  return s.gateOpen || s.gateProgress >= GATE_TRAVERSABLE_AT;
}

/**
 * A survivor crossing the extraction line. Returns a new state with the session
 * recorded; the caller decides whether the crossing counts (server authority).
 */
export function recordEscape(s: ProgressionState, sessionId: string): Step {
  if (!gateTraversable(s)) return fail(s, 'The gate is not open yet.');
  if (s.escaped.includes(sessionId)) return fail(s, 'Already out.');
  const next = clone(s);
  next.escaped.push(sessionId);
  return ok(next, ['escaped']);
}

// ---------------------------------------------------------------------------
// Blackouts must never erase progress (2.11)
// ---------------------------------------------------------------------------

export function setBlackout(s: ProgressionState, on: boolean): Step {
  const next = clone(s);
  if (next.blackout === on) return { ok: false, reason: '', state: next, events: [] };
  next.blackout = on;
  return ok(next, [on ? 'blackout-start' : 'blackout-end']);
}

// ---------------------------------------------------------------------------
// Minimal HUD / prompts — the game must be playable without paragraphs (5.2)
// ---------------------------------------------------------------------------

export interface ObjectiveView {
  /** One short line, e.g. "Fuses 1/3". */
  line: string;
  /** Optional second parallel line, e.g. "Crowbar ✓". */
  sub: string;
  /** The checklist, in plain language, no paragraphs. */
  steps: { label: string; done: boolean; counter?: string }[];
  /** What to type on the interaction prompt when facing the gate. */
  gatePrompt: string;
}

const done = (b: boolean) => b;

export function objectiveView(s: ProgressionState): ObjectiveView {
  const steps = [
    { label: 'Fuses', done: done(s.fusesInstalled >= FUSES_REQUIRED), counter: `${s.fusesInstalled}/3` },
    { label: 'Generator', done: done(generatorRunning(s)) },
    { label: 'Power', done: done(s.mainPowerRestored) },
    { label: 'Crowbar', done: done(s.crowbarFound) },
    { label: 'Chain', done: done(s.chainRemoved) },
    { label: 'Gate', done: done(s.gateOpen) },
  ];
  let line: string;
  if (!s.gateOpen) {
    if (s.chainRemoved && !s.mainPowerRestored) line = 'Restore Power';
    else if (s.mainPowerRestored && !s.chainRemoved) line = 'Remove Chain';
    else if (s.mainPowerRestored && s.chainRemoved) line = 'Open Gate';
    else if (generatorRunning(s)) line = 'Turn On Power';
    else if (s.generatorPhase === 'REPAIRED') line = 'Start Generator';
    else if (s.fusesInstalled >= FUSES_REQUIRED) line = 'Repair Generator';
    else line = `Fuses ${s.fusesInstalled}/${FUSES_REQUIRED}`;
  } else line = 'Escape';
  const sub = s.crowbarFound ? 'Crowbar ✓' : '';
  return { line, sub, steps, gatePrompt: s.gateOpen ? 'Escape' : gateBlocker(s) || 'Open Gate' };
}

/** Context prompt for the gate motor, given what the player carries. */
export function chainPrompt(s: ProgressionState, hasCrowbar: boolean): string {
  if (s.chainRemoved) return gateMotorPowered(s) ? 'Open Gate' : 'No Power';
  return hasCrowbar ? 'Remove Chain' : 'Crowbar Required';
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export type MatchResult = 'ESCAPED' | 'PARTIAL ESCAPE' | 'DEFEATED';

export function matchResult(escaped: number, survivors: number): MatchResult {
  if (survivors > 0 && escaped >= survivors) return 'ESCAPED';
  if (escaped > 0) return 'PARTIAL ESCAPE';
  return 'DEFEATED';
}

// ---------------------------------------------------------------------------
// The dead-end guard: a state that can no longer be finished is a bug
// ---------------------------------------------------------------------------

/** True when the match can still be completed from here (no soft locks). */
export function isSolvable(s: ProgressionState): boolean {
  if (!fuseInvariant(s)) return false;
  if (s.fusesInstalled + s.fusesHeld + s.fusesWorld !== FUSES_REQUIRED) return false;
  if (s.gateOpen && !s.chainRemoved) return false;
  return true;
}
