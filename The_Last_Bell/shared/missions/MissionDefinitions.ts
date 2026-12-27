/**
 * V0.5 — THE FIFTY MISSIONS.
 *
 * Every mission is a data record built from the twelve verified step verbs, so
 * nothing here is decorative: each step is evaluated against the real world by
 * `MissionConditions.ts` and can only be completed by doing the thing.
 *
 * Design rules enforced across the table:
 *  · no mission is "collect N of X" alone — every one has a puzzle, a control,
 *    a cooperation requirement, a survival window or an investigation gate;
 *  · every lock has discoverable clues (the puzzle generator derives them from
 *    the answer, so a clue can never lie);
 *  · nothing requires a zone that the play area does not contain
 *    (`requiredZones` is derived from the step pools and checked by the
 *    validator before a plan is accepted);
 *  · every mission has a failure rule and a recovery rule, because a mission
 *    that can dead-end a match is a bug.
 */
import { ItemType } from '../constants.js';
import type { MissionDefinition, MissionStepDef } from './MissionTypes.js';

const GROUND = 'level:ground';
const FIRST = 'level:first';
const BASEMENT = 'level:basement';
const ROOF = 'level:roof';
const OUTDOOR = 'level:outdoor';

type Draft = Omit<
  MissionDefinition,
  | 'requiredZones'
  | 'requiredItems'
  | 'points'
  | 'prerequisites'
  | 'mode'
  | 'estSeconds'
  | 'instructions'
  | 'optional'
  | 'major'
> &
  Partial<Pick<MissionDefinition, 'instructions' | 'prerequisites' | 'mode' | 'estSeconds' | 'random' | 'optional' | 'major'>>;

function zonesFrom(steps: MissionStepDef[]): string[] {
  const out = new Set<string>();
  for (const step of steps) for (const zone of step.zonePool ?? []) out.add(zone);
  return [...out];
}

function itemsFrom(steps: MissionStepDef[]): ItemType[] {
  const out = new Set<ItemType>();
  for (const step of steps) if (step.item !== undefined) out.add(step.item);
  return [...out];
}

function define(draft: Draft): MissionDefinition {
  const steps = draft.steps;
  const points = steps.reduce((sum, s) => sum + Math.max(1, s.points ?? 1), 0);
  return {
    id: draft.id,
    name: draft.name,
    category: draft.category,
    short: draft.short,
    brief: draft.brief,
    instructions: draft.instructions ?? steps.map((s) => `${s.label} — ${s.detail}`),
    difficulty: draft.difficulty,
    minSurvivors: draft.minSurvivors,
    maxSurvivors: draft.maxSurvivors,
    requiredZones: zonesFrom(steps),
    requiredItems: itemsFrom(steps),
    points,
    prerequisites: draft.prerequisites ?? [],
    alternativeText: draft.alternativeText,
    mode: draft.mode ?? 'all',
    steps,
    estSeconds: draft.estSeconds ?? 90,
    noise: draft.noise,
    noiseRadius: draft.noiseRadius,
    ghostCompat: draft.ghostCompat,
    rewards: draft.rewards,
    failure: draft.failure,
    recovery: draft.recovery,
    optional: draft.optional ?? true,
    major: draft.major ?? false,
    random: draft.random ?? {},
    unlocksRoute: draft.unlocksRoute,
    hidden: draft.hidden,
    excludes: draft.excludes,
    powersZone: draft.powersZone,
    tags: draft.tags,
  };
}

const label = (kind: string, text: string, detail: string, extra: Partial<MissionStepDef> = {}): MissionStepDef => ({
  id: extra.id ?? kind,
  kind: kind as MissionStepDef['kind'],
  label: text,
  detail,
  ...extra,
});

export const MISSION_DEFINITIONS: readonly MissionDefinition[] = [
  // =====================================================================
  // CATEGORY A — ELECTRICAL AND POWER
  // =====================================================================
  define({
    id: 'M01',
    name: 'Restore Main Generator',
    category: 'electrical',
    short: 'Bring the school back to life.',
    brief:
      'The generator is dead and its parts have been scattered. Find the components, key the control symbols in the right order, and hold the breaker until the building wakes up.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Or restore the backup generator in the pump room (Mission 06) instead.',
    steps: [
      label('search', 'Find the generator components', 'Search the basement storeroom and corridor for two missing parts.', {
        id: 'find',
        count: 2,
        zonePool: [BASEMENT, 'b_storage', 'b_corridor'],
      }),
      label('puzzle', 'Key the control symbols', 'The generator panel needs its symbol sequence entered in order.', {
        id: 'symbols',
        puzzle: 'rotateTile',
        puzzleDifficulty: 'normal',
        zonePool: ['b_generator', BASEMENT],
      }),
      label('interact', 'Hold the breaker', 'Hold the breaker shut for five seconds while the set spins up.', {
        id: 'breaker',
        seconds: 5,
        zonePool: ['b_generator'],
      }),
    ],
    estSeconds: 150,
    noise: 'startGenerator',
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 1, text: 'The main supply returns', zone: 'zone_electrical' },
      { kind: 'capacity', amount: 1, text: '+1 generator capacity' },
      { kind: 'xp', amount: 90, text: '+90 XP' },
    ],
    failure: { interruptible: true, timeout: 0 },
    recovery: { kind: 'retry', description: 'The panel stays where it is — walk back and try again.', seconds: 0 },
    random: { symbols: 4, variants: 3 },
    major: true,
    optional: false,
    powersZone: 'zone_electrical',
    tags: ['power', 'core'],
  }),

  define({
    id: 'M02',
    name: 'Missing Fuses',
    category: 'electrical',
    short: 'Find the fuses, find their sockets.',
    brief:
      'Three fuses were pulled and hidden in the classrooms. Each one belongs to a different socket in the distribution board — the board will tell you which, if you read it properly.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'A single survivor can carry all three fuses; the board does not care who inserts them.',
    steps: [
      label('search', 'Recover three fuses', 'Search classroom furniture across the school.', {
        id: 'fuses',
        count: 3,
        zonePool: [GROUND, 'classroom1', 'classroom2', 'classroom3', 'classroom4', 'storage'],
      }),
      label('puzzle', 'Match the fuse sockets', 'Read the board and set each fuse in its matching socket.', {
        id: 'board',
        puzzle: 'symbolMatch',
        puzzleDifficulty: 'normal',
        zonePool: ['electrical', GROUND],
      }),
      label('interact', 'Energise the zones', 'Hold the distribution lever until the sockets take.', {
        id: 'lever',
        seconds: 4,
        zonePool: ['electrical'],
      }),
    ],
    estSeconds: 170,
    noise: 'searchDrawer',
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 3, text: 'Three zones energised', zone: 'zone_classrooms' },
      { kind: 'item', item: ItemType.BATTERY, text: 'A spare battery in the board' },
      { kind: 'xp', amount: 70, text: '+70 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Fuses already recovered stay recovered.', seconds: 0 },
    random: { symbols: 3, clues: 3 },
    major: true,
    optional: false,
    powersZone: 'zone_classrooms',
    tags: ['power'],
  }),

  define({
    id: 'M03',
    name: 'Power Distribution',
    category: 'electrical',
    short: 'There is not enough power for everything.',
    brief:
      'The school has five sections and the generator can carry three. Choose what lives: the library, the basement, the main gate, the CCTV room or the laboratory. You can re-route later, but somebody has to walk to the board to do it.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Restoring extra capacity (Mission 01 or 06) lets you power everything instead.',
    steps: [
      label('puzzle', 'Balance the load', 'Set the breaker bank inside its safe band.', {
        id: 'balance',
        puzzle: 'rotateTile',
        puzzleDifficulty: 'normal',
        zonePool: ['electrical'],
      }),
      label('sync', 'Throw both feed switches', 'One switch is in the electrical room, the other by the generator.', {
        id: 'feeds',
        points: 2,
        window: 6,
        zonePool: ['electrical', 'b_generator', GROUND],
      }),
      label('interact', 'Commit the allocation', 'Hold the commit handle to lock the routing.', {
        id: 'commit',
        seconds: 3,
        zonePool: ['electrical'],
      }),
    ],
    estSeconds: 150,
    noise: 'repairGenerator',
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 3, text: 'Three sections routed' },
      { kind: 'reveal', text: 'The unpowered sections are marked on the map' },
      { kind: 'xp', amount: 80, text: '+80 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The board can be re-routed at any time without losing progress.', seconds: 0 },
    random: { variants: 5 },
    major: true,
    optional: false,
    tags: ['power', 'choice'],
  }),

  define({
    id: 'M04',
    name: 'Emergency Lighting',
    category: 'electrical',
    short: 'Give the corridors a fighting chance.',
    brief:
      'Emergency batteries sit in cupboards all over the school. Two panels, one on each floor that matters, will bring the corridor lights up — and a lit corridor is a corridor the ghost cannot cross unseen.',
    difficulty: 1,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Any survivor can fit both batteries; the panels are far apart, not locked.',
    steps: [
      label('search', 'Find emergency batteries', 'Search cupboards for two battery units.', {
        id: 'batteries',
        count: 2,
        zonePool: [GROUND, FIRST, 'storage', 'staffroom'],
      }),
      label('interact', 'Fit the first panel', 'Hold the panel clips closed.', {
        id: 'panel_a',
        seconds: 4,
        zonePool: [GROUND, 'south_corridor'],
      }),
      label('deliver', 'Fit the second panel', 'Carry a battery to the second panel.', {
        id: 'panel_b',
        item: ItemType.BATTERY,
        zonePool: [FIRST, GROUND],
      }),
    ],
    estSeconds: 120,
    noise: 'doorSlow',
    ghostCompat: 'any',
    rewards: [
      { kind: 'lighting', text: 'Emergency lighting in the corridors', zone: 'zone_main_corridor' },
      { kind: 'calm', amount: 12, text: 'Fear settles in the lit corridors' },
      { kind: 'xp', amount: 60, text: '+60 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Panels keep their batteries once fitted.', seconds: 0 },
    random: {},
    major: false,
    optional: true,
    powersZone: 'zone_main_corridor',
    tags: ['power', 'safety'],
  }),

  define({
    id: 'M05',
    name: 'Circuit Sequence',
    category: 'electrical',
    short: 'Order matters, and the school is listening.',
    brief:
      'Five switches, one correct order. A wrong attempt throws the breakers and the whole corridor hears it — which is exactly what a ghost wants.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The sequence is chalked in the classroom the switch board serves.',
    steps: [
      label('puzzle', 'Find the sequence', 'Read the chalk order written in the room.', {
        id: 'seq',
        puzzle: 'symbolMatch',
        puzzleDifficulty: 'normal',
        zonePool: [GROUND, 'classroom2', 'classroom3'],
      }),
      label('interact', 'Throw the switches', 'Hold the last switch of the sequence.', {
        id: 'throw',
        seconds: 4,
        zonePool: ['electrical', GROUND],
      }),
    ],
    estSeconds: 110,
    noise: 'doorSlam',
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 1, text: 'The circuit holds', zone: 'zone_main_corridor' },
      { kind: 'xp', amount: 55, text: '+55 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Wrong sequences cost a lockout of a few seconds, never a fail.', seconds: 4 },
    random: { symbols: 5 },
    major: false,
    optional: true,
    tags: ['power', 'risk'],
  }),

  define({
    id: 'M06',
    name: 'Backup Generator',
    category: 'electrical',
    short: 'An older, angrier way to get the lights on.',
    brief:
      'The pump room has a diesel backup that nobody has serviced since 1998. Line up the fuel pipes, prime it and hold the starter. It is loud, it is slow, and it works.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Counts as restoring power for every mission that needs it.',
    prerequisites: [],
    steps: [
      label('reach', 'Find the pump room', 'Get to the basement pump room.', { id: 'find', zonePool: ['b_pump', BASEMENT] }),
      label('puzzle', 'Align the fuel pipes', 'Rotate the pipe segments until fuel flows to the engine.', {
        id: 'pipes',
        puzzle: 'pipes',
        puzzleDifficulty: 'normal',
        zonePool: ['b_pump'],
      }),
      label('interact', 'Prime and start', 'Hold the starter until it catches.', {
        id: 'start',
        seconds: 6,
        zonePool: ['b_pump'],
      }),
    ],
    estSeconds: 160,
    noise: 'startGenerator',
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 1, text: 'The backup supply comes online' },
      { kind: 'capacity', amount: 1, text: '+1 generator capacity' },
      { kind: 'xp', amount: 85, text: '+85 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The pipes stay aligned; only the starter needs reholding.', seconds: 0 },
    random: { variants: 2 },
    major: true,
    optional: false,
    tags: ['power', 'alternative'],
  } as Draft),

  define({
    id: 'M07',
    name: 'Failed Electrical Zone',
    category: 'electrical',
    short: 'One section is dark and the log says why.',
    brief:
      'A panel log records which section blew. Compare the entries, find the one that does not belong, and restore that zone.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'If the log is unreadable, the dead section is visible from the corridor lights.',
    steps: [
      label('puzzle', 'Read the panel log', 'Compare the maintenance entries and pick the anomaly.', {
        id: 'log',
        puzzle: 'documents',
        puzzleDifficulty: 'easy',
        zonePool: ['electrical', GROUND],
      }),
      label('interact', 'Restore the zone', 'Hold the zone breaker closed.', {
        id: 'restore',
        seconds: 4,
        zonePool: ['electrical'],
      }),
    ],
    estSeconds: 100,
    noise: 'doorSlow',
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 1, text: 'The dead section lights up' },
      { kind: 'xp', amount: 50, text: '+50 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The log stays on the wall.', seconds: 0 },
    random: { variants: 4 },
    major: false,
    optional: true,
    tags: ['power', 'investigation'],
  }),

  define({
    id: 'M08',
    name: 'Battery Distribution',
    category: 'electrical',
    short: 'Two batteries, three things that need them.',
    brief:
      'Charge goes to the CCTV room, the emergency lights or the gate motor. You cannot have all three, and you can change your mind — allocation is never permanent progress lost.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Batteries found elsewhere in the match can top the total up.',
    steps: [
      label('search', 'Gather battery units', 'Search for two battery units.', {
        id: 'units',
        count: 2,
        zonePool: [GROUND, 'storage', 'washroom'],
      }),
      label('puzzle', 'Set the allocation lock', 'Dial the allocation code and commit.', {
        id: 'alloc',
        puzzle: 'safe',
        puzzleDifficulty: 'easy',
        zonePool: ['electrical'],
      }),
      label('interact', 'Insert the cells', 'Hold the cell tray shut.', {
        id: 'insert',
        seconds: 3,
        zonePool: ['electrical', 'f_cctv'],
      }),
    ],
    estSeconds: 120,
    noise: 'dropSmall',
    ghostCompat: 'any',
    rewards: [
      { kind: 'lighting', text: 'The chosen system powers up' },
      { kind: 'route', route: 'rear_gate', text: 'The gate motor will accept a charge' },
      { kind: 'xp', amount: 65, text: '+65 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Re-allocation is always allowed and never loses the cells.', seconds: 0 },
    random: { comboLength: 3 },
    major: false,
    optional: true,
    tags: ['power', 'choice'],
  }),

  define({
    id: 'M09',
    name: 'Overloaded Grid',
    category: 'electrical',
    short: 'Keep every gauge inside the band.',
    brief:
      'The grid is running hot. Bring the gauges into their marked bands without letting one drift out while you fix another.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'A second survivor can hold one gauge steady while you trim the other.',
    steps: [
      label('puzzle', 'Trim the gauges', 'Aim each indicator into its safe band.', {
        id: 'gauges',
        puzzle: 'signal',
        puzzleDifficulty: 'normal',
        zonePool: ['electrical'],
      }),
      label('interact', 'Lock the grid', 'Hold the lock lever.', {
        id: 'lock',
        seconds: 4,
        zonePool: ['electrical'],
      }),
    ],
    estSeconds: 120,
    noise: 'repairGenerator',
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 2, text: 'The grid stabilises' },
      { kind: 'calm', amount: 8, text: 'The flickering stops' },
      { kind: 'xp', amount: 75, text: '+75 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Gauges drift slowly; nothing is lost by waiting.', seconds: 0 },
    random: { variants: 3 },
    major: false,
    optional: true,
    tags: ['power', 'precision'],
  }),

  define({
    id: 'M10',
    name: 'Remote Power Activation',
    category: 'electrical',
    short: 'Two terminals, one grid.',
    brief:
      'The main feed needs two terminals thrown together: one in the electrical room, one in the basement. Two survivors can do it at once; one survivor can do it in sequence, slowly.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'A solo survivor may throw the terminals one after the other.',
    steps: [
      label('puzzle', 'Unlock the terminal pair', 'The consoles share one split code.', {
        id: 'code',
        puzzle: 'cooperative',
        puzzleDifficulty: 'normal',
        zonePool: ['electrical', 'b_generator'],
      }),
      label('sync', 'Throw both terminals', 'Hold both terminals open at the same time, or in sequence if alone.', {
        id: 'throw',
        points: 2,
        window: 7,
        zonePool: ['electrical', 'b_generator', GROUND],
      }),
    ],
    estSeconds: 140,
    noise: 'repairGenerator',
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 2, text: 'The remote feed engages' },
      { kind: 'xp', amount: 85, text: '+85 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'If a terminal is unreachable, the split code can be re-issued at the other console.', seconds: 10 },
    random: { symbols: 4 },
    major: true,
    optional: false,
    tags: ['power', 'coop'],
  }),

  // =====================================================================
  // CATEGORY B — INVESTIGATION AND MYSTERY
  // =====================================================================
  define({
    id: 'M11',
    name: 'Missing Attendance Register',
    category: 'investigation',
    short: 'Someone was marked present who was not.',
    brief:
      'The attendance register has a name that is not on any class list. Find the register, compare the entries, and identify the entry that does not exist.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The class lists are pinned up in the classroom the register belongs to.',
    steps: [
      label('search', 'Find the register', 'Search the office furniture.', {
        id: 'find',
        count: 2,
        zonePool: ['principal', 'staffroom', GROUND],
      }),
      label('puzzle', 'Identify the false entry', 'Compare the register copies and pick the odd one.', {
        id: 'compare',
        puzzle: 'documents',
        puzzleDifficulty: 'normal',
        zonePool: ['principal', 'classroom2', GROUND],
      }),
      label('interact', 'File the correction', 'Hold the register drawer shut to mark it found.', {
        id: 'file',
        seconds: 3,
        zonePool: ['principal'],
      }),
    ],
    estSeconds: 130,
    noise: 'searchDrawer',
    ghostCompat: 'any',
    rewards: [
      { kind: 'xp', amount: 70, text: '+70 XP' },
      { kind: 'reveal', text: 'A hidden compartment is marked on the map' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The register stays where it was found.', seconds: 0 },
    random: { variants: 4, clues: 3 },
    major: true,
    optional: false,
    tags: ['mystery'],
  }),

  define({
    id: 'M12',
    name: 'The Last Examination',
    category: 'investigation',
    short: 'The final paper hides a code.',
    brief:
      'An examination sheet left on a desk has a pattern pressed into it. Work out the pattern and the safe in the office opens.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The paper is duplicated in the staff room if the classroom copy is destroyed.',
    steps: [
      label('search', 'Find the exam sheet', 'Search desks in the classrooms.', {
        id: 'paper',
        count: 2,
        zonePool: ['classroom1', 'classroom4', GROUND],
      }),
      label('puzzle', 'Read the pattern', 'Enter the symbol pattern pressed into the paper.', {
        id: 'pattern',
        puzzle: 'symbolMatch',
        puzzleDifficulty: 'normal',
        zonePool: ['principal', GROUND],
      }),
      label('puzzle', 'Open the safe', 'Use the code the pattern points at.', {
        id: 'safe',
        puzzle: 'safe',
        puzzleDifficulty: 'easy',
        zonePool: ['principal'],
      }),
    ],
    estSeconds: 150,
    noise: 'searchDrawer',
    ghostCompat: 'any',
    rewards: [
      { kind: 'item', item: ItemType.GATE_KEY, text: 'A key in the safe' },
      { kind: 'xp', amount: 80, text: '+80 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The paper and the safe persist; wrong codes only lock the dial.', seconds: 5 },
    random: { symbols: 4, comboLength: 3 },
    major: false,
    optional: true,
    tags: ['mystery'],
  }),

  define({
    id: 'M13',
    name: "Principal's Secret",
    category: 'investigation',
    short: 'Calendar, register, photograph — one combination.',
    brief:
      'The principal kept a safe behind a framed photograph. Three different documents in three different rooms each give one number.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Each document survives independently, so losing one does not close the safe.',
    steps: [
      label('search', 'Collect the three documents', 'Search the office, staff room and classroom for the calendar, register and photograph.', {
        id: 'docs',
        count: 3,
        zonePool: ['principal', 'staffroom', 'classroom2', GROUND],
      }),
      label('puzzle', 'Open the safe', 'Dial the combination the three documents give.', {
        id: 'safe',
        puzzle: 'safe',
        puzzleDifficulty: 'normal',
        zonePool: ['principal'],
      }),
      label('interact', 'Take the contents', 'Hold the safe handle.', {
        id: 'take',
        seconds: 3,
        zonePool: ['principal'],
      }),
    ],
    estSeconds: 180,
    noise: 'searchDrawer',
    ghostCompat: 'any',
    rewards: [
      { kind: 'item', item: ItemType.GATE_KEY, text: 'A gate key in the safe' },
      { kind: 'reveal', text: 'The principal\'s notes mark a secret passage' },
      { kind: 'xp', amount: 95, text: '+95 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Documents stay collected; the dial only locks for a few seconds.', seconds: 5 },
    random: { comboLength: 4, clues: 3 },
    major: true,
    optional: false,
    tags: ['mystery', 'reward'],
  }),

  define({
    id: 'M14',
    name: 'The Missing Photograph',
    category: 'investigation',
    short: 'Three fragments, one face, one location.',
    brief:
      'A class photograph was torn into three and hidden. Reassembled, the background shows where something was buried.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Two fragments plus the frame still show enough of the background.',
    steps: [
      label('search', 'Find the fragments', 'Search three rooms for pieces of the photograph.', {
        id: 'fragments',
        count: 3,
        zonePool: [GROUND, FIRST, 'f_library', 'classroom3'],
      }),
      label('puzzle', 'Reassemble the photograph', 'Match each fragment to its place.', {
        id: 'assemble',
        puzzle: 'assembly',
        puzzleDifficulty: 'normal',
        zonePool: ['f_library', GROUND],
      }),
      label('reach', 'Follow the background', 'Go to the place the photograph shows.', {
        id: 'locus',
        zonePool: [OUTDOOR, 'courtyard', GROUND],
      }),
    ],
    estSeconds: 170,
    noise: 'dropSmall',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The burial spot is marked' },
      { kind: 'item', item: ItemType.CROWBAR, text: 'A crowbar by the loose slab' },
      { kind: 'xp', amount: 80, text: '+80 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Fragments stay collected.', seconds: 0 },
    random: { variants: 3 },
    major: false,
    optional: true,
    tags: ['mystery', 'exploration'],
  }),

  define({
    id: 'M15',
    name: 'The Forgotten Locker',
    category: 'investigation',
    short: 'Records narrow it down — do not open all forty.',
    brief:
      'The missing component is in one of the basement lockers. The classroom records name the student who hid it; the locker number is beside the name.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Searching lockers blindly still works — it is just slow and very loud.',
    steps: [
      label('puzzle', 'Read the locker records', 'Compare the records to find the right locker.', {
        id: 'records',
        puzzle: 'documents',
        puzzleDifficulty: 'normal',
        zonePool: ['principal', 'f_records', GROUND],
      }),
      label('search', 'Open the named locker', 'Search the basement storage.', {
        id: 'locker',
        count: 1,
        zonePool: ['b_storage', BASEMENT, 'storage'],
      }),
      label('interact', 'Take the component', 'Hold the locker door open.', {
        id: 'take',
        seconds: 3,
        zonePool: ['b_storage'],
      }),
    ],
    estSeconds: 130,
    noise: 'openCupboard',
    ghostCompat: 'any',
    rewards: [
      { kind: 'item', item: ItemType.FUSE, text: 'A fuse from the locker' },
      { kind: 'xp', amount: 65, text: '+65 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'The records can be re-read at the office at any time.', seconds: 0 },
    random: { variants: 5 },
    major: false,
    optional: true,
    tags: ['mystery'],
  }),

  define({
    id: 'M16',
    name: 'Library Archive',
    category: 'investigation',
    short: 'One book, one shelf, one number.',
    brief:
      'A catalogue card describes a book by its shelf, its identification number and its cover. Find it, pull it, and see what the shelf was hiding.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The catalogue card is duplicated in the records room.',
    steps: [
      label('puzzle', 'Read the catalogue', 'Find the one card that matches the book you can see.', {
        id: 'catalogue',
        puzzle: 'documents',
        puzzleDifficulty: 'easy',
        zonePool: ['f_library', 'f_records'],
      }),
      label('search', 'Pull the correct book', 'Search the library shelves.', {
        id: 'book',
        count: 1,
        zonePool: ['f_library', FIRST],
      }),
      label('interact', 'Open the shelf', 'Hold the shelf catch.', {
        id: 'shelf',
        seconds: 4,
        zonePool: ['f_library'],
      }),
    ],
    estSeconds: 140,
    noise: 'openCupboard',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'A passage behind the shelf is marked' },
      { kind: 'xp', amount: 70, text: '+70 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The card and the shelf keep their state.', seconds: 0 },
    random: { variants: 4 },
    major: false,
    optional: true,
    tags: ['mystery', 'passage'],
  }),

  define({
    id: 'M17',
    name: 'Hidden Message',
    category: 'investigation',
    short: 'Only the UV torch sees it.',
    brief:
      'Someone wrote on these walls in fluorescent ink. The marks are only visible under the UV torch, and they must be pressed in the order they were written.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Without a UV torch the marks can be found by touch — much slower.',
    steps: [
      label('evidence', 'Reveal the UV writing', 'Record the fluorescent residue with the UV torch.', {
        id: 'uv',
        count: 1,
        evidence: ['shadow_residue', 'inconsistent_reflection', 'attendance_register'],
        zonePool: [GROUND, FIRST, 'north_corridor'],
      }),
      label('puzzle', 'Enter the message', 'Press the symbols in the written order.', {
        id: 'message',
        puzzle: 'symbolMatch',
        puzzleDifficulty: 'normal',
        zonePool: ['north_corridor', GROUND],
      }),
      label('interact', 'Open the panel', 'Hold the concealed panel.', {
        id: 'panel',
        seconds: 3,
        zonePool: ['north_corridor', GROUND],
      }),
    ],
    estSeconds: 150,
    noise: 'flashlightClick',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The message names a room' },
      { kind: 'xp', amount: 75, text: '+75 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'The UV evidence can be recorded anywhere the ghost has been active.', seconds: 0 },
    random: { symbols: 4 },
    major: false,
    optional: true,
    tags: ['mystery', 'uv'],
  }),

  define({
    id: 'M18',
    name: 'The Wrong Timetable',
    category: 'investigation',
    short: 'Four timetables, one lie.',
    brief:
      'Somebody rewrote a timetable to keep a room empty at a certain hour. Find the copy that disagrees, and the hour it protects.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Any copy of the timetable works; they are pinned in every classroom.',
    steps: [
      label('puzzle', 'Find the odd timetable', 'Compare the copies and pick the odd one out.', {
        id: 'odd',
        puzzle: 'documents',
        puzzleDifficulty: 'normal',
        zonePool: ['classroom1', 'classroom2', 'classroom3', 'classroom4', GROUND],
      }),
      label('interact', 'Unlock the mechanism', 'Hold the shutter release in the room that should have been empty.', {
        id: 'shutter',
        seconds: 4,
        zonePool: [GROUND, 'classroom3', 'classroom4'],
      }),
    ],
    estSeconds: 110,
    noise: 'doorSlow',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The empty room is marked' },
      { kind: 'xp', amount: 55, text: '+55 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Timetables stay pinned.', seconds: 0 },
    random: { variants: 4 },
    major: false,
    optional: true,
    tags: ['mystery'],
  }),

  define({
    id: 'M19',
    name: 'School Records',
    category: 'investigation',
    short: 'One admission number, one folder.',
    brief:
      'The records room holds folders by admission number. One number appears in a document elsewhere — find the matching folder rather than emptying the whole room.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The admission number is also written on a brass plate by the office door.',
    steps: [
      label('search', 'Find the admission number', 'Search the office for a document quoting an admission number.', {
        id: 'number',
        count: 2,
        zonePool: ['principal', 'reception', GROUND],
      }),
      label('puzzle', 'Match the folder', 'Compare the record folders and pick the match.', {
        id: 'folder',
        puzzle: 'documents',
        puzzleDifficulty: 'hard',
        zonePool: ['f_records', FIRST],
      }),
      label('interact', 'Take the file', 'Hold the drawer open.', {
        id: 'take',
        seconds: 3,
        zonePool: ['f_records'],
      }),
    ],
    estSeconds: 160,
    noise: 'searchDrawer',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'A name is crossed out on the map' },
      { kind: 'item', item: ItemType.GATE_KEY, text: 'A key taped inside the folder' },
      { kind: 'xp', amount: 85, text: '+85 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Folders keep their place.', seconds: 0 },
    random: { variants: 5 },
    major: false,
    optional: true,
    tags: ['mystery', 'reward'],
  }),

  define({
    id: 'M20',
    name: 'Final Announcement',
    category: 'investigation',
    short: 'Reassemble the last thing the school said.',
    brief:
      'The announcement terminal needs a message rebuilt from fragments scattered across the building. Every fragment is captioned on screen — nothing depends on hearing it.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The fragments can be collected in any order.',
    steps: [
      label('search', 'Collect the message fragments', 'Search three rooms for printed fragments.', {
        id: 'fragments',
        count: 3,
        zonePool: [GROUND, FIRST, 'reception', 'staffroom'],
      }),
      label('puzzle', 'Reconstruct the message', 'Press the fragments in order.', {
        id: 'rebuild',
        puzzle: 'memory',
        puzzleDifficulty: 'normal',
        zonePool: ['reception', GROUND],
      }),
      label('interact', 'Broadcast', 'Hold the announce key.', {
        id: 'broadcast',
        seconds: 4,
        zonePool: ['reception'],
      }),
    ],
    estSeconds: 165,
    noise: 'schoolBell',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The announcement names the ghost\'s room' },
      { kind: 'xp', amount: 80, text: '+80 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Fragments stay collected; the sequence can be replayed.', seconds: 0 },
    random: { symbols: 5 },
    major: false,
    optional: true,
    tags: ['mystery', 'coop'],
  }),

  // =====================================================================
  // CATEGORY C — COOPERATIVE
  // =====================================================================
  define({
    id: 'M21',
    name: 'Two Keys, One Door',
    category: 'cooperative',
    short: 'Split up, then meet at the lock.',
    brief:
      'The security door needs both sides of its mechanism turned: one inside the corridor, one in the maintenance passage. Two survivors do it together; one survivor does it in sequence.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'A lone survivor can turn both sides one after the other.',
    steps: [
      label('reach', 'Reach the inner barrel', 'Get to the inner mechanism.', { id: 'inner', zonePool: ['south_corridor', GROUND] }),
      label('reach', 'Reach the outer barrel', 'Get to the outer mechanism.', { id: 'outer', zonePool: ['north_corridor', GROUND] }),
      label('sync', 'Turn both barrels', 'Hold both barrels at once, or sequentially if alone.', {
        id: 'turn',
        points: 2,
        window: 6,
        zonePool: ['south_corridor', 'north_corridor'],
      }),
    ],
    estSeconds: 120,
    noise: 'doorSlam',
    ghostCompat: 'any',
    rewards: [
      { kind: 'route', route: 'rear_gate', text: 'The security door is off the latch' },
      { kind: 'xp', amount: 75, text: '+75 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'The barrels can be re-thrown any number of times.', seconds: 0 },
    random: {},
    major: true,
    optional: false,
    tags: ['coop', 'route'],
  }),

  define({
    id: 'M22',
    name: 'CCTV Guidance',
    category: 'cooperative',
    short: 'One sees, one walks.',
    brief:
      'A room is marked with symbols you can only read from the CCTV room. One survivor watches the feed and talks the other through the sequence.',
    difficulty: 3,
    minSurvivors: 2,
    maxSurvivors: 6,
    alternativeText: 'Solo, the console reveals its own half after a delay.',
    steps: [
      label('interact', 'Staff the CCTV desk', 'Hold the monitor desk to bring the feed up.', {
        id: 'desk',
        seconds: 3,
        zonePool: ['f_cctv'],
      }),
      label('puzzle', 'Read the room through the feed', 'One seat sees the sequence, the other has the buttons.', {
        id: 'split',
        puzzle: 'cooperative',
        puzzleDifficulty: 'normal',
        zonePool: ['f_cctv', FIRST],
      }),
      label('reach', 'Meet at the marked room', 'Both survivors regroup at the room.', {
        id: 'meet',
        zonePool: [FIRST, GROUND],
      }),
    ],
    estSeconds: 150,
    noise: 'walk',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The room\'s hiding place is marked' },
      { kind: 'xp', amount: 80, text: '+80 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'The feed can be re-opened; the split console keeps its state.', seconds: 0 },
    random: { symbols: 4 },
    major: true,
    optional: false,
    tags: ['coop', 'cctv'],
  }),

  define({
    id: 'M23',
    name: 'Distant Switches',
    category: 'cooperative',
    short: 'Both switches, one window.',
    brief:
      'Two switches in separate wings must be held together. The window scales with how far apart they are and how many survivors you have.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'A solo survivor gets a generous window and may do them in sequence.',
    steps: [
      label('sync', 'Hold both switches', 'Hold one switch in each wing at the same time.', {
        id: 'switches',
        points: 2,
        window: 9,
        zonePool: [GROUND, FIRST, 'classroom1', 'classroom4'],
      }),
      label('interact', 'Confirm the circuit', 'Hold the confirm lever at either switch.', {
        id: 'confirm',
        seconds: 3,
        zonePool: [GROUND, 'north_corridor'],
      }),
    ],
    estSeconds: 130,
    noise: 'doorSlam',
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 1, text: 'The wing circuit engages' },
      { kind: 'xp', amount: 70, text: '+70 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Nothing is consumed by a missed window.', seconds: 0 },
    random: {},
    major: false,
    optional: true,
    tags: ['coop', 'power'],
  }),

  define({
    id: 'M24',
    name: 'Radio Coordination',
    category: 'cooperative',
    short: 'One reads, one presses.',
    brief:
      'The radio room shows a symbol pattern; the relay room has the matching controls. Talk each other through it.',
    difficulty: 3,
    minSurvivors: 2,
    maxSurvivors: 6,
    alternativeText: 'Solo, the relay console shows its own half after a delay.',
    steps: [
      label('puzzle', 'Relay the pattern', 'Split console: one seat reads, one presses.', {
        id: 'radio',
        puzzle: 'cooperative',
        puzzleDifficulty: 'normal',
        zonePool: ['staffroom', 'reception', GROUND],
      }),
      label('interact', 'Key the microphone', 'Hold the mic key at the relay.', {
        id: 'mic',
        seconds: 3,
        zonePool: ['reception', 'staffroom'],
      }),
      label('interact', 'Lock the channel', 'Hold the channel lock at the other end.', {
        id: 'channel',
        seconds: 3,
        zonePool: ['staffroom', 'reception'],
      }),
    ],
    estSeconds: 140,
    noise: 'radioHiss' as never,
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The ghost\'s last known room is broadcast' },
      { kind: 'xp', amount: 75, text: '+75 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'Both ends can be re-keyed at any time.', seconds: 0 },
    random: { symbols: 5 },
    major: false,
    optional: true,
    tags: ['coop', 'comms'],
  }),

  define({
    id: 'M25',
    name: 'Carry the Equipment',
    category: 'cooperative',
    short: 'Heavy, slow, and worth it.',
    brief:
      'A crate of equipment must reach the workshop. Two survivors carry it at walking pace; one survivor drags it, slower and louder.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'A single survivor can drag the crate, at half speed.',
    steps: [
      label('carry', 'Move the crate', 'Carry the equipment crate to the workshop.', {
        id: 'crate',
        points: 1,
        radius: 2.8,
        zonePool: ['b_storage', 'storage', GROUND],
      }),
      label('interact', 'Unpack and set up', 'Hold the crate lid once it is in position.', {
        id: 'unpack',
        seconds: 4,
        zonePool: ['storage', 'b_storage'],
      }),
    ],
    estSeconds: 150,
    noise: 'dropHeavy',
    ghostCompat: 'any',
    rewards: [
      { kind: 'item', item: ItemType.BATTERY, text: 'Equipment from the crate' },
      { kind: 'capacity', amount: 1, text: '+1 repair capacity' },
      { kind: 'xp', amount: 70, text: '+70 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'A dropped crate stays where it was dropped.', seconds: 0 },
    random: {},
    major: true,
    optional: false,
    tags: ['coop', 'carry'],
  }),

  define({
    id: 'M26',
    name: 'Protect the Repair',
    category: 'cooperative',
    short: 'Someone has to stand still for a long time.',
    brief:
      'The junction box needs a thirty-second repair, and the ghost will hear it. Somebody repairs; everybody else watches the doors, sets distractors or keeps the lights on.',
    difficulty: 4,
    minSurvivors: 2,
    maxSurvivors: 6,
    alternativeText: 'A lone survivor may repair in two halves.',
    steps: [
      label('interact', 'Complete the repair', 'Hold the junction box repair for its full duration.', {
        id: 'repair',
        seconds: 30,
        zonePool: ['electrical', 'b_generator', GROUND],
      }),
      label('survive', 'Keep the repairman alive', 'Stay in the area, alive, until the repair finishes.', {
        id: 'guard',
        seconds: 30,
        zonePool: ['electrical', 'north_corridor'],
      }),
    ],
    estSeconds: 180,
    noise: 'repairGenerator',
    noiseRadius: 18,
    ghostCompat: 'any',
    rewards: [
      { kind: 'power', amount: 2, text: 'The junction holds' },
      { kind: 'xp', amount: 100, text: '+100 XP' },
    ],
    failure: { interruptible: true, onAllDowned: true },
    recovery: { kind: 'retry', description: 'Repair progress is kept for ten seconds after an interruption.', seconds: 10 },
    random: {},
    major: true,
    optional: false,
    tags: ['coop', 'risk'],
  }),

  define({
    id: 'M27',
    name: 'Multi-Room Symbol Puzzle',
    category: 'cooperative',
    short: 'The answer is spread across three rooms.',
    brief:
      'Each of three rooms holds one symbol of the sequence. Nobody sees the whole thing alone — the journal updates for everybody as each part is found.',
    difficulty: 3,
    minSurvivors: 2,
    maxSurvivors: 6,
    alternativeText: 'A solo survivor can visit all three rooms.',
    steps: [
      label('search', 'Collect the symbols', 'Search three rooms for carved symbols.', {
        id: 'parts',
        count: 3,
        zonePool: [GROUND, 'classroom1', 'classroom2', 'classroom3'],
      }),
      label('puzzle', 'Enter the sequence', 'Press the collected symbols in order.', {
        id: 'sequence',
        puzzle: 'symbolMatch',
        puzzleDifficulty: 'hard',
        zonePool: ['courtyard', GROUND],
      }),
    ],
    estSeconds: 160,
    noise: 'searchDrawer',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The courtyard compartment is marked' },
      { kind: 'xp', amount: 80, text: '+80 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Collected symbols stay in the shared journal.', seconds: 0 },
    random: { symbols: 5 },
    major: false,
    optional: true,
    tags: ['coop', 'exploration'],
  }),

  define({
    id: 'M28',
    name: 'The Pressure Plates',
    category: 'cooperative',
    short: 'Weight where it counts.',
    brief:
      'Two floor plates must be held down at once. Survivors work, but so do crates — if you can find one and move it.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'A crate on one plate lets a single survivor stand on the other.',
    steps: [
      label('sync', 'Load both plates', 'Weight both plates at the same time.', {
        id: 'plates',
        points: 2,
        window: 8,
        zonePool: ['courtyard', GROUND, 'storage'],
      }),
      label('puzzle', 'Set the mechanism', 'Slide the blocks into the stamped order.', {
        id: 'slide',
        puzzle: 'sliding',
        puzzleDifficulty: 'normal',
        zonePool: ['courtyard', 'storage'],
      }),
    ],
    estSeconds: 170,
    noise: 'dropHeavy',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'A below-floor compartment is marked' },
      { kind: 'item', item: ItemType.CROWBAR, text: 'A crowbar in the compartment' },
      { kind: 'xp', amount: 85, text: '+85 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Plates reset harmlessly when nobody stands on them.', seconds: 0 },
    random: { variants: 3 },
    major: false,
    optional: true,
    tags: ['coop', 'physics'],
  }),

  define({
    id: 'M29',
    name: 'Communication Tower',
    category: 'cooperative',
    short: 'Roof and laboratory, together.',
    brief:
      'The rooftop aerial needs the computer lab to hold its indicator. One survivor on the roof, one at the lab, and the signal comes home.',
    difficulty: 4,
    minSurvivors: 2,
    maxSurvivors: 6,
    alternativeText: 'Solo, the lab indicator holds itself for twenty seconds at a time.',
    steps: [
      label('interact', 'Access the rooftop terminal', 'Hold the rooftop terminal.', {
        id: 'roof',
        seconds: 4,
        zonePool: ['r_utility', ROOF],
      }),
      label('interact', 'Steady the lab indicator', 'Hold the lab indicator at the same time.', {
        id: 'lab',
        seconds: 4,
        zonePool: ['f_computer_lab', FIRST],
      }),
      label('sync', 'Align the link', 'Both ends held together.', {
        id: 'link',
        points: 2,
        window: 8,
        zonePool: ['r_utility', 'f_computer_lab'],
      }),
    ],
    estSeconds: 200,
    noise: 'radioHiss' as never,
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'Every escape route is marked on the map' },
      { kind: 'xp', amount: 95, text: '+95 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Both terminals can be re-held.', seconds: 0 },
    random: {},
    major: true,
    optional: false,
    tags: ['coop', 'route'],
  }),

  define({
    id: 'M30',
    name: 'Emergency Evacuation',
    category: 'cooperative',
    short: 'Four jobs, four people, one route.',
    brief:
      'Prepare an escape route in parallel: restore access, ready the equipment, activate the route, and assemble at the extraction point. Any order, any split.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'One survivor may complete the subtasks in sequence.',
    steps: [
      label('interact', 'Restore access', 'Hold the access panel by the route.', {
        id: 'access',
        seconds: 4,
        zonePool: [OUTDOOR, 'o_maintenance_building', 'entrance_hall'],
      }),
      label('deliver', 'Ready the equipment', 'Bring a battery to the route.', {
        id: 'equipment',
        item: ItemType.BATTERY,
        zonePool: [OUTDOOR, 'o_service_yard'],
      }),
      label('interact', 'Activate the route', 'Hold the route release.', {
        id: 'activate',
        seconds: 5,
        zonePool: [OUTDOOR, 'o_maintenance_building'],
      }),
      label('reach', 'Assemble at extraction', 'Everybody regroups at the extraction area.', {
        id: 'assemble',
        zonePool: [OUTDOOR, 'o_approach'],
      }),
    ],
    estSeconds: 190,
    noise: 'doorSlam',
    ghostCompat: 'any',
    rewards: [
      { kind: 'route', route: 'main_gate', text: 'An escape route is prepared' },
      { kind: 'xp', amount: 90, text: '+90 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Each subtask keeps its own progress.', seconds: 0 },
    random: {},
    major: true,
    optional: false,
    tags: ['coop', 'route', 'escape'],
  }),

  // =====================================================================
  // CATEGORY D — EXPLORATION AND ENVIRONMENT
  // =====================================================================
  define({
    id: 'M31',
    name: 'Secret Bookshelf',
    category: 'exploration',
    short: 'Pull them in the right order.',
    brief:
      'Three books, one order, and the library shelf swings away from the wall. The order is written inside a book that is not one of the three.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The order is also scratched inside the reading desk.',
    steps: [
      label('puzzle', 'Find the order', 'Read the sequence hidden in the books.', {
        id: 'order',
        puzzle: 'symbolMatch',
        puzzleDifficulty: 'normal',
        zonePool: ['f_library'],
      }),
      label('interact', 'Pull the books', 'Hold the shelf release.', {
        id: 'pull',
        seconds: 4,
        zonePool: ['f_library'],
      }),
      label('reach', 'Enter the passage', 'Step into the space behind the shelf.', {
        id: 'enter',
        zonePool: ['f_library', 'f_records'],
      }),
    ],
    estSeconds: 150,
    noise: 'openCupboard',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The library passage is open' },
      { kind: 'xp', amount: 75, text: '+75 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The shelf stays unlocked once pulled.', seconds: 0 },
    random: { symbols: 3 },
    major: false,
    optional: true,
    tags: ['passage', 'exploration'],
  }),

  define({
    id: 'M32',
    name: 'Underground Access',
    category: 'exploration',
    short: 'Do not use the stairs this time.',
    brief:
      'There is another way down, behind the maintenance building. The clue is in the yard: which door has been used this century?',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The tunnel can also be reached through the basement pump room.',
    steps: [
      label('reach', 'Find the maintenance building', 'Search the service yard.', {
        id: 'find',
        zonePool: ['o_maintenance_building', OUTDOOR],
      }),
      label('puzzle', 'Work the hatch', 'Slide the hatch bolts into line.', {
        id: 'hatch',
        puzzle: 'sliding',
        puzzleDifficulty: 'easy',
        zonePool: ['o_maintenance_building'],
      }),
      label('interact', 'Open the hatch', 'Hold the hatch handle.', {
        id: 'open',
        seconds: 4,
        zonePool: ['o_maintenance_building'],
      }),
    ],
    estSeconds: 140,
    noise: 'metalStairs',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The basement shortcut is marked' },
      { kind: 'xp', amount: 65, text: '+65 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The hatch keeps its state.', seconds: 0 },
    random: { variants: 2 },
    major: false,
    optional: true,
    tags: ['route', 'exploration'],
  }),

  define({
    id: 'M33',
    name: 'Drainage Restoration',
    category: 'exploration',
    short: 'Clear the water, open the way.',
    brief:
      'The flooded sump blocks the tunnel. Align the pipes, drain it, and the passage under the school becomes usable.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The sump can be drained from the pump room as well as the sump itself.',
    steps: [
      label('puzzle', 'Align the drainage', 'Connect intake to drain.', {
        id: 'pipes',
        puzzle: 'pipes',
        puzzleDifficulty: 'normal',
        zonePool: ['b_pump', BASEMENT],
      }),
      label('interact', 'Start the pump', 'Hold the pump starter.', {
        id: 'pump',
        seconds: 5,
        zonePool: ['b_pump'],
      }),
      label('reach', 'Check the tunnel', 'Walk the tunnel to confirm it is passable.', {
        id: 'tunnel',
        zonePool: ['b_tunnel', BASEMENT],
      }),
    ],
    estSeconds: 170,
    noise: 'repairGenerator',
    ghostCompat: 'any',
    rewards: [
      { kind: 'route', route: 'tunnel', text: 'The service tunnel is passable' },
      { kind: 'xp', amount: 80, text: '+80 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Drained water stays drained.', seconds: 0 },
    random: {},
    major: true,
    optional: false,
    unlocksRoute: 'tunnel',
    tags: ['route', 'exploration'],
  }),

  define({
    id: 'M34',
    name: 'The Sealed Classroom',
    category: 'exploration',
    short: 'One of four ways in.',
    brief:
      'A classroom is sealed from the inside. There is a window, a service hatch, a key in the staff room, or the wall panel behind the blackboard — take your pick.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Any of the four ways in completes the mission.',
    mode: 'any',
    steps: [
      label('puzzle', 'Read the seal note', 'Work out which way in is still usable.', {
        id: 'note',
        puzzle: 'documents',
        puzzleDifficulty: 'easy',
        zonePool: ['classroom4', GROUND],
      }),
      label('search', 'Find the staff room key', 'Search the staff room for the classroom key.', {
        id: 'key',
        count: 1,
        zonePool: ['staffroom'],
        alternatives: ['window', 'hatch'],
      }),
      label('reach', 'Enter through the window', 'Climb in through the broken window.', {
        id: 'window',
        zonePool: ['classroom4', GROUND],
      }),
      label('interact', 'Open the service hatch', 'Hold the hatch panel.', {
        id: 'hatch',
        seconds: 3,
        zonePool: ['classroom4'],
      }),
    ],
    estSeconds: 120,
    noise: 'glass',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The classroom\'s contents are marked' },
      { kind: 'xp', amount: 60, text: '+60 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'The other entrances remain available.', seconds: 0 },
    random: { variants: 4 },
    major: false,
    optional: true,
    tags: ['exploration', 'choice'],
  }),

  define({
    id: 'M35',
    name: 'Maintenance Tunnel',
    category: 'exploration',
    short: 'A second way to move through the school.',
    brief:
      'The maintenance tunnel controls are behind a panel in the basement. Find the access note, key the release, and a second navigation route opens.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The panel can be forced with a crowbar, loudly.',
    steps: [
      label('search', 'Find the access note', 'Search the basement and office for the note.', {
        id: 'note',
        count: 2,
        zonePool: [BASEMENT, 'principal', GROUND],
      }),
      label('puzzle', 'Key the release', 'Enter the panel code.', {
        id: 'release',
        puzzle: 'safe',
        puzzleDifficulty: 'normal',
        zonePool: ['b_tunnel_entry', BASEMENT],
      }),
      label('interact', 'Open the tunnel', 'Hold the tunnel shutter.', {
        id: 'shutter',
        seconds: 4,
        zonePool: ['b_tunnel_entry'],
      }),
    ],
    estSeconds: 160,
    noise: 'metalStairs',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The maintenance route is marked' },
      { kind: 'xp', amount: 75, text: '+75 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The note stays found and the code stays on the panel.', seconds: 5 },
    random: { comboLength: 4 },
    major: false,
    optional: true,
    tags: ['route', 'exploration'],
  }),

  define({
    id: 'M36',
    name: 'Rooftop Signal',
    category: 'exploration',
    short: 'Point the dish, hear the school.',
    brief:
      'The rooftop antenna can pick up the school\'s old radio band — if you can aim it. The alignment log gives you the bearing.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Trial and error works: the readout says whether you are getting warmer.',
    steps: [
      label('reach', 'Reach the antenna', 'Get up to the roof utility area.', { id: 'roof', zonePool: ['r_utility', ROOF] }),
      label('puzzle', 'Align the dish', 'Turn azimuth and elevation until the signal locks.', {
        id: 'align',
        puzzle: 'signal',
        puzzleDifficulty: 'normal',
        zonePool: ['r_utility'],
      }),
      label('interact', 'Lock the bearing', 'Hold the azimuth clamp.', {
        id: 'clamp',
        seconds: 3,
        zonePool: ['r_utility'],
      }),
    ],
    estSeconds: 160,
    noise: 'radioHiss' as never,
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'A second mission location is revealed' },
      { kind: 'xp', amount: 80, text: '+80 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The dish keeps its angle.', seconds: 0 },
    random: { variants: 3 },
    major: false,
    optional: true,
    tags: ['exploration', 'reveal'],
  }),

  define({
    id: 'M37',
    name: 'Abandoned School Bus',
    category: 'exploration',
    short: 'Seats, storage, dashboard.',
    brief:
      'The bus in the yard still has its keys somewhere — or a document that tells you where they went. Check the seats, the luggage bay and the dashboard.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Any of the three hiding places can hold the keys.',
    mode: 'any',
    steps: [
      label('search', 'Search the bus', 'Search the seats, the luggage bay and the dashboard.', {
        id: 'bus',
        count: 3,
        zonePool: ['o_bus_yard', OUTDOOR],
      }),
      label('puzzle', 'Open the dash locker', 'Dial the locker code from the bus plate.', {
        id: 'locker',
        puzzle: 'safe',
        puzzleDifficulty: 'easy',
        zonePool: ['o_bus_yard'],
      }),
      label('interact', 'Take the keys', 'Hold the ignition cover.', {
        id: 'keys',
        seconds: 3,
        zonePool: ['o_bus_yard'],
      }),
    ],
    estSeconds: 150,
    noise: 'searchDrawer',
    ghostCompat: 'any',
    rewards: [
      { kind: 'route', route: 'school_bus', text: 'The bus can be started' },
      { kind: 'item', item: ItemType.GATE_KEY, text: 'The bus key ring' },
      { kind: 'xp', amount: 70, text: '+70 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The bus does not move.', seconds: 5 },
    random: { comboLength: 3 },
    major: false,
    optional: true,
    unlocksRoute: 'school_bus',
    tags: ['route', 'exploration'],
  }),

  define({
    id: 'M38',
    name: 'Movable Furniture',
    category: 'exploration',
    short: 'Move the crates, find the space.',
    brief:
      'Something is behind the stacked furniture in the storeroom. Move the crates into the marked positions to open a way through — and do not wall yourselves in doing it.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Two survivors can shift a crate in half the time.',
    steps: [
      label('puzzle', 'Clear the storeroom', 'Slide the crates into the stamped order.', {
        id: 'crates',
        puzzle: 'sliding',
        puzzleDifficulty: 'normal',
        zonePool: ['storage', 'b_storage'],
      }),
      label('reach', 'Get behind the furniture', 'Step into the space you cleared.', {
        id: 'behind',
        zonePool: ['storage', 'b_storage'],
      }),
    ],
    estSeconds: 130,
    noise: 'dropHeavy',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'A concealed area is marked' },
      { kind: 'xp', amount: 60, text: '+60 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The sliding mechanism can always be reset.', seconds: 0 },
    random: { variants: 2 },
    major: false,
    optional: true,
    tags: ['exploration', 'puzzle'],
  }),

  define({
    id: 'M39',
    name: 'School Bell Mechanism',
    category: 'exploration',
    short: 'The pattern nobody has rung since 2004.',
    brief:
      'The bell mechanism takes a pattern, not a key. The pattern is carved into the bell housing. Ring it wrong and the whole school hears.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The pattern is also in the caretaker\'s notebook.',
    steps: [
      label('puzzle', 'Learn the pattern', 'Read the pattern from the housing.', {
        id: 'pattern',
        puzzle: 'memory',
        puzzleDifficulty: 'normal',
        zonePool: ['entrance_hall', GROUND, 'r_utility'],
      }),
      label('interact', 'Ring the pattern', 'Hold the bell pull to commit the pattern.', {
        id: 'ring',
        seconds: 4,
        zonePool: ['entrance_hall', 'r_utility'],
      }),
    ],
    estSeconds: 130,
    noise: 'schoolBell',
    noiseRadius: 22,
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The bell wakes something and marks its room' },
      { kind: 'xp', amount: 70, text: '+70 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The pattern can be replayed as often as needed.', seconds: 0 },
    random: { symbols: 5 },
    major: false,
    optional: true,
    tags: ['exploration', 'risk'],
  }),

  define({
    id: 'M40',
    name: 'The Hidden Courtyard',
    category: 'exploration',
    short: 'Tree, platform, flagpole, wall.',
    brief:
      'Four landmarks in the courtyard, one of them hides a compartment. Investigate them and find the one that has been disturbed.',
    difficulty: 2,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Any survivor can investigate all four landmarks.',
    steps: [
      label('search', 'Investigate the landmarks', 'Search the courtyard landmarks.', {
        id: 'landmarks',
        count: 2,
        zonePool: ['courtyard', GROUND, OUTDOOR],
      }),
      label('puzzle', 'Open the compartment', 'Match the symbols on the compartment door.', {
        id: 'compartment',
        puzzle: 'symbolMatch',
        puzzleDifficulty: 'easy',
        zonePool: ['courtyard'],
      }),
      label('interact', 'Take the contents', 'Hold the compartment lid.', {
        id: 'take',
        seconds: 3,
        zonePool: ['courtyard'],
      }),
    ],
    estSeconds: 130,
    noise: 'openCupboard',
    ghostCompat: 'any',
    rewards: [
      { kind: 'item', item: ItemType.CROWBAR, text: 'A crowbar in the compartment' },
      { kind: 'xp', amount: 65, text: '+65 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Landmarks stay investigated.', seconds: 0 },
    random: { symbols: 3, variants: 4 },
    major: false,
    optional: true,
    tags: ['exploration'],
  }),

  // =====================================================================
  // CATEGORY E — SUPERNATURAL AND HIGH RISK
  // =====================================================================
  define({
    id: 'M41',
    name: 'Identify the Entity',
    category: 'supernatural',
    short: 'Two confirmed clues, one name.',
    brief:
      'Collect enough verified evidence to name the ghost. Two confirmed clues that agree is the threshold — one is never enough, and suspecting out loud costs nothing.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Photographs count as evidence; the camera is not required if the tools agree twice.',
    steps: [
      label('evidence', 'Confirm two clues', 'Record any two confirmed pieces of evidence.', {
        id: 'clues',
        count: 2,
        zonePool: [GROUND, FIRST, BASEMENT],
      }),
      label('interact', 'File the identification', 'Hold the journal desk to file the identification.', {
        id: 'file',
        seconds: 3,
        zonePool: [GROUND, 'f_records', 'staffroom'],
      }),
    ],
    estSeconds: 170,
    noise: 'searchDrawer',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The ghost\'s name is known' },
      { kind: 'xp', amount: 110, text: '+110 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'Any evidence in the building counts, so the mission can always progress.', seconds: 0 },
    random: {},
    major: true,
    optional: false,
    tags: ['evidence', 'core'],
  }),

  define({
    id: 'M42',
    name: 'Photograph the Entity',
    category: 'supernatural',
    short: 'Get it in frame and keep your hands steady.',
    brief:
      'A photograph only counts if the ghost is genuinely visible and close enough. The server checks the shot: distance, line of sight and the manifestation itself.',
    difficulty: 4,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'If the ghost never manifests, a confirmed reading from any tool counts instead.',
    steps: [
      label('evidence', 'Capture a manifestation', 'Photograph the ghost when it is visible.', {
        id: 'photo',
        count: 1,
        evidence: ['photo_silhouette', 'distorted_photo', 'moving_chalk'],
        zonePool: [GROUND, FIRST, BASEMENT, ROOF],
      }),
      label('interact', 'Develop the frame', 'Hold the gallery tray to develop it.', {
        id: 'develop',
        seconds: 4,
        zonePool: [GROUND, 'f_records'],
      }),
    ],
    estSeconds: 180,
    noise: 'flashlightClick',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The photograph pins the ghost\'s room' },
      { kind: 'xp', amount: 95, text: '+95 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'Any confirmed evidence can substitute if the ghost stops manifesting.', seconds: 0 },
    random: {},
    major: false,
    optional: true,
    tags: ['evidence', 'risk'],
  }),

  define({
    id: 'M43',
    name: 'Investigate the Favourite Room',
    category: 'supernatural',
    short: 'Find where it likes to stand.',
    brief:
      'The ghost returns to one room more than the others. Find it with the tools, then stay in it long enough to observe the pattern.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The room heats mark the favourite area even when the ghost is elsewhere.',
    steps: [
      label('evidence', 'Find the residue', 'Record evidence of the ghost\'s presence.', {
        id: 'residue',
        count: 1,
        evidence: ['cold_zone', 'shadow_residue', 'motion_anomaly', 'observation_shift'],
        zonePool: [GROUND, FIRST, BASEMENT],
      }),
      label('survive', 'Observe the room', 'Stay in the room and watch for the pattern.', {
        id: 'observe',
        seconds: 25,
        zonePool: [GROUND, FIRST, BASEMENT],
      }),
    ],
    estSeconds: 180,
    noise: 'crouchStep',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The favourite room is marked on every map' },
      { kind: 'xp', amount: 90, text: '+90 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'Observation time accumulates across attempts.', seconds: 0 },
    random: { variants: 3 },
    major: true,
    optional: false,
    tags: ['evidence', 'risk'],
  }),

  define({
    id: 'M44',
    name: 'Supernatural Residue',
    category: 'supernatural',
    short: 'The UV torch does not lie.',
    brief:
      'Marks that only the UV torch can see are spread through the quiet rooms. Record two sets of residue to map where the thing has been.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The residue also shows on camera at low exposure.',
    steps: [
      label('evidence', 'Record the residue', 'Record two UV-visible residues.', {
        id: 'uv',
        count: 2,
        evidence: ['shadow_residue', 'inconsistent_reflection', 'attendance_register'],
        zonePool: [GROUND, FIRST, 'b_corridor'],
      }),
      label('interact', 'Chart the marks', 'Hold the chart table to record the map.', {
        id: 'chart',
        seconds: 3,
        zonePool: [FIRST, GROUND],
      }),
    ],
    estSeconds: 170,
    noise: 'flashlightClick',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'Ghost activity is charted' },
      { kind: 'xp', amount: 85, text: '+85 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'Residue accumulates across the whole match.', seconds: 0 },
    random: {},
    major: false,
    optional: true,
    tags: ['evidence', 'uv'],
  }),

  define({
    id: 'M45',
    name: 'Motion Tracking',
    category: 'supernatural',
    short: 'Let the sensors watch instead of you.',
    brief:
      'Place motion sensors where the ghost moves and let them record. If the building stays quiet, the log itself becomes the evidence.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'A quiet building is recoverable: the log can be filed after a wait.',
    steps: [
      label('sensor', 'Record three triggers', 'Deploy sensors and let them trip three times.', {
        id: 'triggers',
        count: 3,
        zonePool: [GROUND, FIRST, 'north_corridor'],
      }),
      label('interact', 'Collect the log', 'Hold the sensor log.', {
        id: 'log',
        seconds: 3,
        zonePool: [GROUND, FIRST],
      }),
    ],
    estSeconds: 200,
    noise: 'crouchStep',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The ghost\'s route is logged' },
      { kind: 'xp', amount: 90, text: '+90 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'alternate', description: 'After 90 quiet seconds the log is accepted as "no movement".', seconds: 90 },
    random: {},
    major: false,
    optional: true,
    tags: ['evidence', 'sensors'],
  }),

  define({
    id: 'M46',
    name: 'Survive the Lockdown',
    category: 'supernatural',
    short: 'Wait it out, keep a way out.',
    brief:
      'Something shuts a section down and holds it. Stay alive, keep access to a safe route, and wait for it to pass — nothing here is a permanent prison.',
    difficulty: 4,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Leaving the zone early is allowed; the timer resumes when you come back.',
    steps: [
      label('survive', 'Hold the zone', 'Stay alive in the affected zone.', {
        id: 'survive',
        seconds: 45,
        zonePool: [GROUND, FIRST, BASEMENT],
      }),
      label('reach', 'Reach the safe exit', 'Regroup at the corridor outside the zone.', {
        id: 'exit',
        zonePool: [GROUND, 'north_corridor', 'south_corridor'],
      }),
    ],
    estSeconds: 210,
    noise: 'scream',
    ghostCompat: 'any',
    rewards: [
      { kind: 'calm', amount: 20, text: 'The zone releases and the team breathes' },
      { kind: 'xp', amount: 105, text: '+105 XP' },
    ],
    failure: { interruptible: true, onAllDowned: true },
    recovery: { kind: 'retry', description: 'The lockdown timer keeps its progress between attempts.', seconds: 0 },
    random: {},
    major: true,
    optional: false,
    tags: ['risk', 'survival'],
  }),

  define({
    id: 'M47',
    name: 'Recover the Lost Equipment',
    category: 'supernatural',
    short: 'A device is out there, still beeping.',
    brief:
      'An investigation device was dropped somewhere and is still transmitting. Follow the signal strength to the room, then bring it back.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'The device can be carried by anybody who finds it.',
    steps: [
      label('search', 'Follow the signal', 'Search the rooms where the signal is strongest.', {
        id: 'signal',
        count: 2,
        zonePool: [FIRST, GROUND, 'f_records', 'f_staff_lounge'],
      }),
      label('deliver', 'Return the device', 'Carry the recovered device to the store room.', {
        id: 'return',
        item: ItemType.BATTERY,
        zonePool: ['storage', GROUND],
      }),
      label('interact', 'Recharge it', 'Hold the charging cradle.', {
        id: 'charge',
        seconds: 4,
        zonePool: ['storage'],
      }),
    ],
    estSeconds: 170,
    noise: 'dropSmall',
    ghostCompat: 'any',
    rewards: [
      { kind: 'item', item: ItemType.FLASH, text: 'A charged device' },
      { kind: 'reveal', text: 'The device\'s last recording is marked' },
      { kind: 'xp', amount: 85, text: '+85 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The device stays where it is dropped.', seconds: 0 },
    random: { variants: 3 },
    major: false,
    optional: true,
    tags: ['risk', 'item'],
  }),

  define({
    id: 'M48',
    name: 'Destabilize the Apparition',
    category: 'supernatural',
    short: 'Take one of its tricks away.',
    brief:
      'The ghost draws power from something in the building. Work out what, cut it, and one of its abilities goes dark for the rest of the match.',
    difficulty: 4,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Evidence knowledge makes the choice obvious; guessing just wastes time.',
    steps: [
      label('evidence', 'Learn what feeds it', 'Confirm one clue that points at its power source.', {
        id: 'learn',
        count: 1,
        evidence: ['emf_surge', 'bell_activity', 'radio_interference', 'direction_anomaly', 'observation_shift'],
        zonePool: [GROUND, FIRST, BASEMENT],
      }),
      label('puzzle', 'Cut the feed', 'Dial the sequence that shuts the feed down.', {
        id: 'feed',
        puzzle: 'safe',
        puzzleDifficulty: 'hard',
        zonePool: ['electrical', 'b_generator'],
      }),
      label('interact', 'Hold the cut', 'Hold the feed lever until it dies.', {
        id: 'hold',
        seconds: 6,
        zonePool: ['electrical', 'b_generator'],
      }),
    ],
    estSeconds: 200,
    noise: 'repairGenerator',
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'One ghost ability is disabled for the match' },
      { kind: 'xp', amount: 120, text: '+120 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The dial keeps its lockout, never the answer.', seconds: 5 },
    random: { comboLength: 4 },
    major: true,
    optional: false,
    tags: ['risk', 'reward'],
  }),

  define({
    id: 'M49',
    name: 'The Final Recording',
    category: 'supernatural',
    short: 'Three fragments of one night.',
    brief:
      'Three recording fragments, three rooms, one reconstruction. The waveform is drawn as symbols — nothing needs to be heard to be understood.',
    difficulty: 3,
    minSurvivors: 1,
    maxSurvivors: 6,
    alternativeText: 'Fragments keep their state; the reconstruction can be replayed.',
    steps: [
      label('search', 'Collect the fragments', 'Search three rooms for recording fragments.', {
        id: 'fragments',
        count: 3,
        zonePool: [GROUND, FIRST, 'f_records', 'f_music'],
      }),
      label('puzzle', 'Reconstruct it', 'Read the waveform symbols in order.', {
        id: 'reconstruct',
        puzzle: 'memory',
        puzzleDifficulty: 'hard',
        zonePool: ['f_music', FIRST],
      }),
      label('interact', 'Play it back', 'Hold the tape deck.', {
        id: 'play',
        seconds: 4,
        zonePool: ['f_music', 'f_records'],
      }),
    ],
    estSeconds: 190,
    noise: 'radioHiss' as never,
    ghostCompat: 'any',
    rewards: [
      { kind: 'reveal', text: 'The night is pieced together' },
      { kind: 'xp', amount: 110, text: '+110 XP' },
    ],
    failure: { interruptible: true },
    recovery: { kind: 'retry', description: 'The tape does not erase.', seconds: 0 },
    random: { symbols: 6 },
    major: false,
    optional: true,
    tags: ['risk', 'story'],
  }),

  define({
    id: 'M50',
    name: 'The Last Bell',
    category: 'supernatural',
    short: 'The finale. Not every night gets one.',
    brief:
      'Power, a hidden record, a bell sequence nobody has rung since the school closed, and whatever comes when it rings. Multiple paths lead to the same last bell — the school only requires that somebody survives it.',
    difficulty: 5,
    minSurvivors: 2,
    maxSurvivors: 6,
    alternativeText:
      'Power may come from the main generator (M01) or the backup (M06); the record may be found in the records room or the principal\'s safe; the sequence can be read from the housing or the caretaker\'s notebook.',
    steps: [
      label('interact', 'Restore the bell circuit', 'Hold the bell circuit breaker.', {
        id: 'circuit',
        seconds: 5,
        zonePool: ['electrical', 'b_generator', GROUND],
      }),
      label('search', 'Recover the hidden record', 'Find the school record that names the bell sequence.', {
        id: 'record',
        count: 2,
        zonePool: ['f_records', 'principal', 'r_utility'],
      }),
      label('puzzle', 'Set the bell sequence', 'Enter the sequence on the bell mechanism.', {
        id: 'sequence',
        puzzle: 'symbolMatch',
        puzzleDifficulty: 'hard',
        zonePool: ['entrance_hall', 'r_utility', GROUND],
      }),
      label('interact', 'Ring the last bell', 'Hold the bell pull.', {
        id: 'ring',
        seconds: 6,
        zonePool: ['entrance_hall'],
      }),
      label('survive', 'Survive what answers', 'Stay alive while the school answers the bell.', {
        id: 'survive',
        seconds: 40,
        zonePool: ['entrance_hall', GROUND, 'north_corridor'],
      }),
      label('reach', 'Reach an escape route', 'Get to any open escape route.', {
        id: 'escape',
        zonePool: [OUTDOOR, 'entrance_hall', 'b_tunnel'],
      }),
    ],
    estSeconds: 420,
    noise: 'schoolBell',
    noiseRadius: 30,
    ghostCompat: 'any',
    hidden: true,
    rewards: [
      { kind: 'route', route: 'main_gate', text: 'Every route opens for the finale' },
      { kind: 'xp', amount: 250, text: '+250 XP' },
      { kind: 'calm', amount: 30, text: 'The school is quiet for the first time' },
    ],
    failure: { interruptible: true, onAllDowned: true },
    recovery: { kind: 'retry', description: 'The finale can be resumed at the bell as long as somebody stands.', seconds: 0 },
    random: { symbols: 6, variants: 3 },
    major: true,
    optional: false,
    tags: ['finale'],
  }),
];

/** Fast lookup by id. */
export const MISSION_BY_ID: Record<string, MissionDefinition> = Object.fromEntries(
  MISSION_DEFINITIONS.map((m) => [m.id, m]),
);

export const MISSION_COUNT = MISSION_DEFINITIONS.length;

/** Missions per category (used by tests and the docs). */
export function missionsByCategory(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of MISSION_DEFINITIONS) out[m.category] = (out[m.category] ?? 0) + 1;
  return out;
}
