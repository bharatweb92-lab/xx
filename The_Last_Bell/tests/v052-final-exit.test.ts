/**
 * V0.5.2 "THE FINAL EXIT" — Door Escape progression + item spawn acceptance.
 *
 * These tests play the real escape state machine, in the real player order, with
 * no forced flags: every assertion is produced by the same functions the server
 * runs. The spawn registry tests roll 1,000 randomised matches across the compact,
 * standard and full play areas and prove the four guarantees hold every time.
 */
import { describe, it, expect } from 'vitest';
import {
  defaultProgression,
  pickupFuse,
  dropFuse,
  installFuse,
  tickRepair,
  tickStart,
  activatePower,
  activateGate,
  tickChain,
  tickGate,
  takeCrowbar,
  recordEscape,
  setBlackout,
  canOpenGate,
  gateBlocker,
  gateTraversable,
  gateMotorPowered,
  fuseInvariant,
  validateProgression,
  objectiveView,
  matchResult,
  isSolvable,
  repairSecondsFor,
  chainPrompt,
  FUSES_REQUIRED,
  GATE_OPEN_SECONDS,
  GATE_TRAVERSABLE_AT,
  CHAIN_REMOVE_SECONDS,
  type ProgressionState,
} from '../shared/progression.js';
import {
  SPAWN_POINTS,
  SPAWN_COUNTS,
  validateSpawnRegistry,
  validateSpawnPlan,
  planSpawns,
  spawnPointsFor,
  spawnPointById,
  type SpawnArea,
} from '../shared/spawns.js';
import { ROOMS } from '../shared/map.js';
import { resolvePlayArea } from '../shared/levels.js';

/** Apply a step and fail loudly with the engine's own reason. */
function step(r: { ok: boolean; reason: string; state: ProgressionState }): ProgressionState {
  expect(r.reason).toBe('');
  expect(r.ok).toBe(true);
  return r.state;
}

/** Pick up n fuses the way a survivor would (three separate world pickups). */
function collect(s: ProgressionState, n = FUSES_REQUIRED): ProgressionState {
  let out = s;
  for (let i = 0; i < n; i++) out = step(pickupFuse(out));
  return out;
}

/** Install every fuse currently in hand (a survivor can only sink what they hold). */
function installHeld(s: ProgressionState): ProgressionState {
  let out = s;
  while (out.fusesHeld > 0 && out.fusesInstalled < FUSES_REQUIRED) out = step(installFuse(out));
  return out;
}

/** Collect and install all three fuses, as three separate world pickups. */
function installAllFuses(s: ProgressionState): ProgressionState {
  return installHeld(collect(s, FUSES_REQUIRED));
}

/** Fuses → repair → start → power switch, the electricity half of the escape. */
function electricityHalf(s: ProgressionState, helpers = 1): ProgressionState {
  let out = installAllFuses(s);
  out = step(tickRepair(out, repairSecondsFor(helpers), helpers));
  out = step(tickStart(out, 2));
  out = step(activatePower(out));
  return out;
}

/** Crowbar → chain, the gate half of the escape. */
function chainHalf(s: ProgressionState): ProgressionState {
  let out = step(takeCrowbar(s));
  out = step(tickChain(out, CHAIN_REMOVE_SECONDS, true));
  return out;
}

const AREA_FULL: SpawnArea = (() => {
  const a = resolvePlayArea('full', 6, ROOMS.map((r) => r.id));
  return { levels: a.levels, sections: a.sections, groundRoomIds: a.groundRoomIds };
})();

const AREA_COMPACT: SpawnArea = (() => {
  const a = resolvePlayArea('compact', 1, ROOMS.map((r) => r.id));
  return { levels: a.levels, sections: a.sections, groundRoomIds: a.groundRoomIds };
})();

// ---------------------------------------------------------------------------
// TEST 01 / TEST 02 — one mode, no mission journal
// ---------------------------------------------------------------------------

describe('V0.5.2 Door Escape: one mode, no missions', () => {
  it('starts from a single canonical state with the gate shut and the chain on', () => {
    const s = defaultProgression();
    expect(s.gateOpen).toBe(false);
    expect(s.gateOpening).toBe(false);
    expect(s.chainRemoved).toBe(false);
    expect(s.mainPowerRestored).toBe(false);
    expect(s.fusesInstalled).toBe(0);
    expect(s.fusesWorld).toBe(3);
    expect(s.crowbarFound).toBe(false);
    expect(fuseInvariant(s)).toBe(true);
    expect(validateProgression(s)).toEqual([]);
  });

  it('never exposes a gate key, a mission route or a second exit', () => {
    const view = objectiveView(defaultProgression());
    const labels = view.steps.map((s) => s.label);
    expect(labels).toEqual(['Fuses', 'Generator', 'Power', 'Crowbar', 'Chain', 'Gate']);
    expect(JSON.stringify(view).toLowerCase()).not.toContain('key');
    expect(JSON.stringify(view).toLowerCase()).not.toContain('mission');
    // Short, human lines only — the game must be playable without paragraphs.
    expect(view.line.length).toBeLessThanOrEqual(20);
    for (const s of view.steps) expect(s.label.length).toBeLessThanOrEqual(10);
  });
});

// ---------------------------------------------------------------------------
// TEST 08 / 09 / 12 / 13 — fuses, ownership, duplicate protection
// ---------------------------------------------------------------------------

describe('V0.5.2 Door Escape: fuses', () => {
  it('keeps exactly three fuses across world, hands and sockets', () => {
    let s = defaultProgression();
    s = collect(s, 1);
    expect([s.fusesWorld, s.fusesHeld, s.fusesInstalled]).toEqual([2, 1, 0]);
    s = step(installFuse(s));
    expect([s.fusesWorld, s.fusesHeld, s.fusesInstalled]).toEqual([2, 0, 1]);
    s = collect(s, 2);
    s = installHeld(s);
    expect([s.fusesWorld, s.fusesHeld, s.fusesInstalled]).toEqual([0, 0, 3]);
    expect(fuseInvariant(s)).toBe(true);
    expect(validateProgression(s)).toEqual([]);
  });

  it('cannot install a fuse nobody is carrying, and cannot over-fill the sockets', () => {
    const empty = installFuse(defaultProgression());
    expect(empty.ok).toBe(false);
    expect(empty.state.fusesInstalled).toBe(0);

    let s = installAllFuses(defaultProgression());
    const extra = installFuse(s);
    expect(extra.ok).toBe(false);
    expect(extra.reason).toMatch(/full/i);
  });

  it('lets two survivors race for the last socket with exactly one winner', () => {
    // Two fuses in hand, one socket left: the survivor who holds the last fuse
    // wins it, and the same fuse can never be installed twice.
    let s = collect(defaultProgression(), FUSES_REQUIRED);
    s = step(installFuse(s)); // 1/3
    s = step(installFuse(s)); // 2/3
    expect(s.fusesHeld).toBe(1);
    const winner = installFuse(s);
    expect(winner.ok).toBe(true);
    expect(winner.state.fusesInstalled).toBe(3);
    expect(winner.state.fusesHeld).toBe(0);
    // The same fuse, offered again by the loser's client, is refused.
    const duplicate = installFuse(winner.state);
    expect(duplicate.ok).toBe(false);
    expect(duplicate.reason).toMatch(/full|carrying/i);
    expect(fuseInvariant(winner.state)).toBe(true);
  });

  it('returns a dropped fuse to the world pool', () => {
    let s = collect(defaultProgression(), 1);
    s = step(dropFuse(s));
    expect([s.fusesWorld, s.fusesHeld]).toEqual([3, 0]);
    expect(fuseInvariant(s)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// TEST 14 / 15 / 16 / 17 — repair, cooperation, interruption, startup
// ---------------------------------------------------------------------------

describe('V0.5.2 Door Escape: generator', () => {
  it('refuses repair until all three fuses are installed', () => {
    let s = collect(defaultProgression());
    s = step(installFuse(s));
    const early = tickRepair(s, 10, 1);
    expect(early.ok).toBe(false);
    expect(early.reason).toMatch(/fuses/i);
    expect(early.state.repairProgress).toBe(0);
  });

  it('repairs in 7 s solo, 5 s with a partner and 4 s with three helpers', () => {
    expect(repairSecondsFor(1)).toBe(7);
    expect(repairSecondsFor(2)).toBe(5);
    expect(repairSecondsFor(3)).toBe(4);
    expect(repairSecondsFor(6)).toBe(4); // never faster than three
    for (const [helpers, seconds] of [[1, 7], [2, 5], [3, 4]] as const) {
      const ready = installAllFuses(defaultProgression());
      const notYet = tickRepair(ready, seconds - 0.2, helpers);
      expect(notYet.state.generatorPhase).toBe('REPAIRING');
      const done = tickRepair(notYet.state, 0.2, helpers);
      expect(done.state.generatorPhase).toBe('REPAIRED');
    }
  });

  it('preserves partial repair when every survivor walks away', () => {
    const ready = installAllFuses(defaultProgression());
    const half = tickRepair(ready, 3.5, 1);
    expect(half.state.repairProgress).toBeCloseTo(0.5, 5);
    // Everyone lets go: progress stays, and work resumes from there.
    const resumed = tickRepair(half.state, 3.5, 1);
    expect(resumed.state.generatorPhase).toBe('REPAIRED');
  });

  it('starts only after a completed repair, then runs', () => {
    const ready = installAllFuses(defaultProgression());
    expect(tickStart(ready, 2).ok).toBe(false); // not repaired yet
    const repaired = tickRepair(ready, 7, 1).state;
    const cranking = tickStart(repaired, 1);
    expect(cranking.state.generatorPhase).toBe('STARTING');
    expect(cranking.state.generatorPhase).not.toBe('RUNNING');
    const running = tickStart(cranking.state, 1);
    expect(running.state.generatorPhase).toBe('RUNNING');
    expect(running.events).toContain('generator-started');
  });

  it('keeps the fuse installation when the generator starts', () => {
    const s = electricityHalf(defaultProgression());
    expect(s.fusesInstalled).toBe(3);
    expect(s.generatorPhase).toBe('RUNNING');
    expect(fuseInvariant(s)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// TEST 18 / 19 — main power switch
// ---------------------------------------------------------------------------

describe('V0.5.2 Door Escape: electricity', () => {
  it('refuses the switch while the generator is off', () => {
    const r = activatePower(defaultProgression());
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/generator/i);
  });

  it('restores power only once the generator runs, and powers the gate motor', () => {
    let s = installAllFuses(defaultProgression());
    s = tickRepair(s, 7, 1).state;
    s = tickStart(s, 2).state;
    expect(gateMotorPowered(s)).toBe(false);
    s = step(activatePower(s));
    expect(s.mainPowerRestored).toBe(true);
    expect(gateMotorPowered(s)).toBe(true);
  });

  it('never lets a blackout erase progression (2.11)', () => {
    let s = electricityHalf(defaultProgression());
    s = step(setBlackout(s, true));
    expect(gateMotorPowered(s)).toBe(false); // the motor is dead while it lasts
    expect(s.mainPowerRestored).toBe(true);
    expect(s.fusesInstalled).toBe(3);
    expect(s.generatorPhase).toBe('RUNNING');
    s = step(setBlackout(s, false));
    expect(gateMotorPowered(s)).toBe(true);
    expect(validateProgression(s)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// TEST 20 / 21 / 22 / 23 / 24 / 25 / 26 — the gate
// ---------------------------------------------------------------------------

describe('V0.5.2 Door Escape: the gate has exactly two requirements', () => {
  it('ORDER A — electricity first, then the crowbar and chain, then the gate', () => {
    let s = electricityHalf(defaultProgression());
    expect(gateBlocker(s)).toBe('Remove Chain');
    expect(activateGate(s).ok).toBe(false); // chain still on
    s = chainHalf(s);
    expect(canOpenGate(s)).toBe(true);
    s = step(activateGate(s));
    expect(s.gateOpening).toBe(true);
    s = tickGate(s, GATE_OPEN_SECONDS).state;
    expect(s.gateOpen).toBe(true);
    expect(validateProgression(s)).toEqual([]);
  });

  it('ORDER B — chain first, then fuses, generator and power', () => {
    let s = chainHalf(defaultProgression());
    expect(s.chainRemoved).toBe(true);
    expect(gateBlocker(s)).toBe('Restore Power');
    expect(activateGate(s).ok).toBe(false); // no power yet
    s = electricityHalf(s);
    expect(canOpenGate(s)).toBe(true);
    const opened = step(activateGate(s));
    expect(tickGate(opened, GATE_OPEN_SECONDS).state.gateOpen).toBe(true);
  });

  it('ORDER C — two survivors finish both halves at the same time', () => {
    // Player A carries the crowbar, player B carries the fuses; neither has to
    // wait for the other, and the gate still requires both halves.
    let s = defaultProgression();
    s = step(takeCrowbar(s)); // A finds the crowbar early
    s = collect(s, 1); // B picks up a fuse
    s = step(installFuse(s)); // B installs it
    s = step(tickChain(s, 3, true)); // A is halfway through the chain
    expect(s.chainRemoved).toBe(false);
    s = collect(s, 2);
    s = installHeld(s);
    s = step(tickRepair(s, 7, 2)); // both repair together (5 s table, 7 s of work)
    s = step(tickStart(s, 2));
    s = step(activatePower(s));
    s = step(tickChain(s, 3, true)); // A finishes the chain
    expect(s.chainRemoved).toBe(true);
    expect(canOpenGate(s)).toBe(true);
  });

  it('never opens on the chain alone or on the power alone (TEST 23/24)', () => {
    const chainOnly = chainHalf(defaultProgression());
    expect(chainOnly.chainRemoved).toBe(true);
    expect(canOpenGate(chainOnly)).toBe(false);
    expect(activateGate(chainOnly).ok).toBe(false);

    const powerOnly = electricityHalf(defaultProgression());
    expect(powerOnly.mainPowerRestored).toBe(true);
    expect(canOpenGate(powerOnly)).toBe(false);
    expect(activateGate(powerOnly).ok).toBe(false);
    expect(gateBlocker(powerOnly)).toBe('Remove Chain');
  });

  it('needs no key and no item other than the crowbar (TEST 26)', () => {
    let s = electricityHalf(defaultProgression());
    s = chainHalf(s);
    // The only thing that ever gated the chain is the crowbar, and it is on the
    // map from the first second (design 3.1) — no key is ever consulted.
    expect(activateGate(s).ok).toBe(true);
  });

  it('demands the crowbar for the chain (no crowbar → no chain removal)', () => {
    const noTool = tickChain(defaultProgression(), 10, false);
    expect(noTool.ok).toBe(false);
    expect(noTool.reason).toBe('Crowbar Required');
    expect(noTool.state.chainRemoved).toBe(false);
    expect(chainPrompt(defaultProgression(), false)).toBe('Crowbar Required');
    expect(chainPrompt(defaultProgression(), true)).toBe('Remove Chain');
  });
});

// ---------------------------------------------------------------------------
// TEST 27 / 28 / 29 / 30 / 31 — the swing and the physical crossing
// ---------------------------------------------------------------------------

describe('V0.5.2 Door Escape: opening and extraction', () => {
  function openGateState(): ProgressionState {
    let s = chainHalf(electricityHalf(defaultProgression()));
    s = step(activateGate(s));
    return s;
  }

  it('swings progressively and becomes traversable before it is fully open', () => {
    let s = openGateState();
    expect(gateTraversable(s)).toBe(false);
    s = tickGate(s, GATE_OPEN_SECONDS * (GATE_TRAVERSABLE_AT - 0.05)).state;
    expect(s.gateProgress).toBeGreaterThan(0);
    expect(s.gateProgress).toBeLessThan(1);
    expect(gateTraversable(s)).toBe(false); // still solid
    s = tickGate(s, GATE_OPEN_SECONDS * 0.1).state;
    expect(gateTraversable(s)).toBe(true); // enough clearance to walk through
    expect(s.gateOpen).toBe(false);
    s = tickGate(s, GATE_OPEN_SECONDS).state;
    expect(s.gateOpen).toBe(true);
    expect(s.gateProgress).toBe(1);
  });

  it('refuses to open twice and refuses an escape through a shut gate', () => {
    const s = openGateState();
    expect(activateGate(s).ok).toBe(false);
    expect(recordEscape(defaultProgression(), 'p1').ok).toBe(false);
  });

  it('marks only the survivor who physically crossed (TEST 31)', () => {
    let s = tickGate(openGateState(), GATE_OPEN_SECONDS).state;
    s = step(recordEscape(s, 'player-a'));
    expect(s.escaped).toEqual(['player-a']);
    expect(recordEscape(s, 'player-a').ok).toBe(false); // no double escape
    s = step(recordEscape(s, 'player-b'));
    expect(s.escaped).toEqual(['player-a', 'player-b']);
    expect(matchResult(s.escaped.length, 2)).toBe('ESCAPED');
    expect(matchResult(1, 2)).toBe('PARTIAL ESCAPE');
    expect(matchResult(0, 2)).toBe('DEFEATED');
  });

  it("reports the right prompt in the gate's own words (design 3.5)", () => {
    expect(gateBlocker(chainHalf(defaultProgression()))).toBe('Restore Power');
    expect(gateBlocker(electricityHalf(defaultProgression()))).toBe('Remove Chain');
    const both = chainHalf(electricityHalf(defaultProgression()));
    expect(gateBlocker(both)).toBe(''); // no blocker: "Open Gate"
    expect(objectiveView(both).gatePrompt).toBe('Open Gate');
  });
});

// ---------------------------------------------------------------------------
// Solvability, invariants, and the objective line
// ---------------------------------------------------------------------------

describe('V0.5.2 Door Escape: invariants and the minimal HUD', () => {
  it('shows one short objective line and ticks the checklist as work lands', () => {
    let s = defaultProgression();
    expect(objectiveView(s).line).toBe('Fuses 0/3');
    s = installHeld(collect(s, 1));
    expect(objectiveView(s).line).toBe('Fuses 1/3');
    s = installHeld(collect(s, 2)); // the other two fuses arrive from teammates
    expect(objectiveView(s).line).toBe('Repair Generator');
    s = step(tickRepair(s, 7, 1));
    expect(objectiveView(s).line).toBe('Start Generator');
    s = step(tickStart(s, 2));
    expect(objectiveView(s).line).toBe('Turn On Power');
    s = step(activatePower(s));
    expect(objectiveView(s).line).toBe('Remove Chain');
    s = step(takeCrowbar(s));
    expect(objectiveView(s).sub).toBe('Crowbar ✓');
    expect(objectiveView(s).steps.find((x) => x.label === 'Crowbar')!.done).toBe(true);
  });

  it('stays solvable at every step of both orders', () => {
    for (const half of [electricityHalf, chainHalf]) {
      let s = defaultProgression();
      expect(isSolvable(s)).toBe(true);
      s = half(s);
      expect(isSolvable(s)).toBe(true);
    }
  });

  it('flags a corrupted state instead of trusting it', () => {
    const bad = { ...defaultProgression(), fusesWorld: 5 };
    expect(validateProgression(bad).length).toBeGreaterThan(0);
    const magicallyOpen = { ...defaultProgression(), gateOpen: true };
    expect(validateProgression(magicallyOpen)).toContain('gate open without requirements');
  });
});

// ---------------------------------------------------------------------------
// TEST 08 / 09 / 10 — item spawn registry and 1,000 validated configurations
// ---------------------------------------------------------------------------

describe('V0.5.2 Door Escape: item spawn registry', () => {
  it('registers at least 80 validated spawn locations across the campus', () => {
    expect(validateSpawnRegistry()).toEqual([]);
    expect(SPAWN_COUNTS.total).toBeGreaterThanOrEqual(80);
    expect(SPAWN_COUNTS.total).toBe(SPAWN_POINTS.length);
    // Every spawn point has a unique id and a real room.
    expect(new Set(SPAWN_POINTS.map((p) => p.id)).size).toBe(SPAWN_POINTS.length);
    for (const p of SPAWN_POINTS) {
      expect(spawnPointById(p.id)).toBe(p);
      expect(p.surface).toBeLessThanOrEqual(1.5);
      expect(p.room.length).toBeGreaterThan(0);
    }
  });

  it('scales the candidate pool with the number of survivors (2.2)', () => {
    const compact = spawnPointsFor(AREA_COMPACT).length;
    const full = spawnPointsFor(AREA_FULL).length;
    expect(compact).toBeGreaterThanOrEqual(20);
    expect(compact).toBeLessThanOrEqual(30);
    expect(full).toBeGreaterThanOrEqual(60);
    expect(full).toBeGreaterThan(compact);
  });

  it('validates 1,000 randomised configurations for 1–6 survivors (2.2 / 6.8)', () => {
    let checked = 0;
    let fallbacks = 0;
    for (let survivors = 1; survivors <= 6; survivors++) {
      const area = survivors <= 2 ? AREA_COMPACT : survivors <= 4 ? ((): SpawnArea => {
        const a = resolvePlayArea('standard', survivors, ROOMS.map((r) => r.id));
        return { levels: a.levels, sections: a.sections, groundRoomIds: a.groundRoomIds };
      })() : AREA_FULL;
      for (let i = 0; i < 167; i++) {
        const seed = (survivors * 7919 + i * 104729) >>> 0;
        const plan = planSpawns(seed, area);
        expect(validateSpawnPlan(plan)).toEqual([]);
        expect(plan.fuses).toHaveLength(3);
        expect(new Set(plan.fuses.map((f) => f.room)).size).toBe(3);
        expect(plan.crowbar).toBeTruthy();
        expect(plan.fuses.some((f) => f.room === plan.crowbar.room)).toBe(false);
        if (plan.fallback) fallbacks++;
        checked++;
      }
    }
    expect(checked).toBe(1002);
    // The randomised roll should essentially always succeed on its own.
    expect(fallbacks / checked).toBeLessThan(0.05);
  });

  it('rolls different layouts on different nights but never repeats a room', () => {
    const a = planSpawns(1234, AREA_FULL);
    const b = planSpawns(9999, AREA_FULL);
    expect(a.fuses.map((f) => f.id)).not.toEqual(b.fuses.map((f) => f.id));
    // Same seed, same night.
    expect(planSpawns(1234, AREA_FULL).fuses.map((f) => f.id)).toEqual(a.fuses.map((f) => f.id));
    // Recent rooms are avoided when the pool allows it.
    const recent = [...a.fuses, a.crowbar].map((p) => p.room);
    const c = planSpawns(5150, AREA_FULL, { avoidRooms: recent });
    const reused = [...c.fuses, c.crowbar].filter((p) => recent.includes(p.room));
    expect(reused.length).toBeLessThanOrEqual(1);
  });

  it('never spawns an essential item in the gate room or on the generator', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const plan = planSpawns(seed, AREA_FULL);
      for (const p of [...plan.fuses, plan.crowbar]) {
        expect(['entrance_hall', 'gate_plaza', 'generator_room', 'b_generator']).not.toContain(p.room);
      }
    }
  });
});
