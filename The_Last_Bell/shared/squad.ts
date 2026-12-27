/**
 * Squad assignments for the standalone extraction modes.
 *
 * Assignments are guidance, not interaction locks. The server owns all task
 * validation; this module only gives each survivor a useful current focus and
 * automatically moves them to remaining work when a branch is finished.
 */

export const SQUAD_ROLES = ['fuse', 'power', 'gate', 'support'] as const;
export type SquadRole = (typeof SQUAD_ROLES)[number];
export type SquadMode = 'door' | 'helicopter' | 'combined';
export type SquadTarget = 'fuses' | 'generator' | 'power' | 'gate' | 'supplies' | 'exit' | 'air' | 'pad';

export const SQUAD_ROLE_LABELS: Record<SquadRole, string> = {
  fuse: 'FUSE SCOUT',
  power: 'POWER ENGINEER',
  gate: 'GATE TECHNICIAN',
  support: 'SQUAD SUPPORT',
};

export const HELICOPTER_SQUAD_ROLE_LABELS: Record<SquadRole, string> = {
  fuse: 'FLIGHT SCOUT',
  power: 'RADIO ENGINEER',
  gate: 'PAD TECHNICIAN',
  support: 'SQUAD SUPPORT',
};

export function squadRoleLabel(role: SquadRole, mode: SquadMode = 'door'): string {
  return mode === 'helicopter' ? HELICOPTER_SQUAD_ROLE_LABELS[role] : SQUAD_ROLE_LABELS[role];
}

/** The information needed to turn a role into a short, current objective. */
export interface SquadProgress {
  fusesInstalled: number;
  fusesRequired: number;
  generatorPhase: string;
  powerOn: boolean;
  crowbarFound: boolean;
  chainRemoved: boolean;
  gateOpen: boolean;
  hasFuse: boolean;
  hasCrowbar: boolean;
  /** Helicopter checklist progress, supplied by the shared service snapshot. */
  airProgress?: number;
  airTotal?: number;
  /** Seconds remaining until the aircraft arrives; zero when it is boarding. */
  airEta?: number;
  airReady?: boolean;
  /** Optional service flags keep this module compatible with older snapshots. */
  wire?: boolean;
  breaker?: boolean;
  latch?: boolean;
  stalled?: boolean;
  generatorPartsFound?: boolean;
  spindleFound?: boolean;
}

export interface SquadObjective {
  role: SquadRole;
  roleLabel: string;
  label: string;
  detail: string;
  target: SquadTarget;
}

/**
 * Two-player rooms split the two independent branches. Three-player rooms add
 * a dedicated power engineer; larger rooms add support and duplicate specialists
 * so nobody is left without something to do. The same deterministic order is
 * reused in helicopter mode, with mode-specific labels and tasks.
 */
export function squadRoleOrder(playerCount: number): SquadRole[] {
  const count = Math.max(0, Math.floor(playerCount));
  if (count <= 1) return [];
  const order: SquadRole[] = count === 2
    ? ['fuse', 'gate']
    : ['fuse', 'power', 'gate', 'support', 'fuse', 'gate'];
  return Array.from({ length: count }, (_, index) => order[index % order.length]);
}

/** Assign roles deterministically while preserving the supplied player order. */
export function assignSquadRoles(playerIds: readonly string[]): Record<string, SquadRole> {
  const ids = [...new Set(playerIds.filter(Boolean))];
  if (ids.length <= 1) return {};
  const roles = squadRoleOrder(ids.length);
  return Object.fromEntries(ids.map((id, index) => [id, roles[index]]));
}

function objective(role: SquadRole, label: string, detail: string, target: SquadTarget, mode: SquadMode = 'door'): SquadObjective {
  return { role, roleLabel: squadRoleLabel(role, mode), label, detail, target };
}

function exitObjective(role: SquadRole, mode: SquadMode = 'door'): SquadObjective {
  if (mode === 'helicopter') {
    return objective(role, 'Board the helicopter', 'Rescue is ready. Go to the south roof and board with your team.', 'pad', mode);
  }
  return objective(role, 'Get to the main gate', 'The way out is open. Bring your team with you.', 'exit', mode);
}

function airObjective(role: SquadRole, p: SquadProgress): SquadObjective {
  const mode: SquadMode = 'helicopter';
  const total = Math.max(1, Math.floor(p.airTotal || 1));
  const progress = Math.max(0, Math.floor(p.airProgress || 0));
  if (p.airReady) return exitObjective(role, mode);
  if ((p.airEta ?? 0) > 0) {
    return objective(role, 'Survive until rescue', 'The helicopter is inbound. Keep the squad alive and gather on the south roof.', 'pad', mode);
  }
  if (progress >= total) {
    return objective(role, 'Wait for rescue', 'The checklist is complete. Gather on the south roof for boarding.', 'pad', mode);
  }
  if (role === 'gate') {
    return objective(role, 'Prepare the landing pad', 'Help clear the south roof and check the rescue beacon.', 'pad', mode);
  }
  if (role === 'power') {
    return objective(role, 'Tune the rescue radio', 'Help the flight scout finish the radio and beacon checklist.', 'air', mode);
  }
  return objective(role, 'Complete the flight checklist', 'Follow the current station and help the squad finish the rescue preparations.', 'air', mode);
}

function powerObjective(role: SquadRole, p: SquadProgress, allFuses: boolean, mode: SquadMode = 'door'): SquadObjective {
  if (mode !== 'helicopter' && p.gateOpen) return exitObjective(role, mode);
  if (p.powerOn) {
    if (mode === 'helicopter') return airObjective(role, p);
    return objective(role, 'Prepare the main gate', 'Help the gate technician finish the escape.', 'gate', mode);
  }

  const phase = p.generatorPhase || 'OFFLINE';
  if (phase === 'RUNNING') {
    if (p.breaker === false) {
      return objective(role, 'Balance the breakers', 'Use the distribution board beside the generator.', 'power', mode);
    }
    return objective(role, 'Turn on school power', 'The generator is running. Flip the main power switch.', 'power', mode);
  }
  if (phase === 'REPAIRED') {
    return objective(role, 'Start the generator', 'Hold the generator control until it starts.', 'generator', mode);
  }

  if (allFuses) {
    if (p.wire === false) {
      if (p.generatorPartsFound === false) {
        return objective(role, 'Find generator parts', 'Search the marked supply areas for the missing parts.', 'supplies', mode);
      }
      return objective(role, 'Connect starter wiring', 'Use the starter panel in the electrical room.', 'generator', mode);
    }
    return objective(role, 'Repair the generator', 'Help at the generator; nearby teammates can speed the repair.', 'generator', mode);
  }

  // The power engineer has a useful search task even while fuses are being
  // collected elsewhere. Older snapshots simply fall back to fuse guidance.
  if (p.wire === false && p.generatorPartsFound === false) {
    return objective(role, 'Find generator parts', 'Search for the parts needed to repair the generator.', 'supplies', mode);
  }
  if (p.hasFuse) return objective(role, 'Install a fuse', 'Bring the fuse to the generator in the electrical room.', 'generator', mode);
  return objective(role, 'Find a fuse', 'Search the school and bring a fuse to the generator.', 'fuses', mode);
}

function gateObjective(role: SquadRole, p: SquadProgress): SquadObjective {
  if (p.gateOpen) return exitObjective(role);

  if (!p.chainRemoved) {
    if (p.hasCrowbar) {
      return objective(role, 'Remove the gate chain', 'Hold the chain control at the main gate.', 'gate');
    }
    if (p.crowbarFound) {
      return objective(role, 'Bring the crowbar to the gate', 'A teammate has the crowbar. Meet at the main gate or hand it over.', 'gate');
    }
    return objective(role, 'Find the crowbar', 'Search the school. The gate chain cannot be removed without it.', 'supplies');
  }

  if (p.latch === false) {
    if (p.spindleFound === false) {
      return objective(role, 'Find the lock spindle', 'Search the supply areas for the gate lock part.', 'supplies');
    }
    return objective(role, 'Fit the gate lock spindle', 'Use the lock panel at the main gate.', 'gate');
  }
  if (p.stalled) {
    return objective(role, 'Release the motor jam', 'Reset the jam at the main gate motor.', 'gate');
  }
  if (!p.powerOn) {
    return objective(role, 'Help restore power', 'The gate needs electricity. Assist the power engineer.', 'power');
  }
  return objective(role, 'Open the main gate', 'Hold the gate motor control, then get everyone through.', 'gate');
}

/** Return the current personal task without changing any authoritative state. */
export function squadObjective(role: SquadRole, p: SquadProgress, mode: SquadMode = 'door'): SquadObjective {
  if (mode === 'helicopter') {
    const required = Math.max(1, Math.floor(p.fusesRequired || 3));
    return powerObjective(role, p, p.fusesInstalled >= required, mode);
  }
  const required = Math.max(1, Math.floor(p.fusesRequired || 3));
  const allFuses = p.fusesInstalled >= required;
  switch (role) {
    case 'fuse':
      if (p.gateOpen) return exitObjective(role);
      if (!allFuses) {
        if (p.hasFuse) return objective(role, 'Install the fuse', 'Bring it to the generator in the electrical room.', 'generator');
        return objective(role, 'Find a fuse', 'Search a different area from your teammates. Bring it to the generator.', 'fuses');
      }
      // Once the scout has found their fuse, they become part of the power
      // branch instead of being left with nothing to do.
      return powerObjective(role, p, allFuses);
    case 'power':
      return powerObjective(role, p, allFuses);
    case 'gate':
      return gateObjective(role, p);
    case 'support':
      if (p.gateOpen) return exitObjective(role);
      if (p.stalled || (p.chainRemoved && p.latch === false)) return gateObjective(role, p);
      return objective(role, 'Search for supplies', 'Find batteries or medical supplies and help a teammate.', 'supplies');
  }
}
