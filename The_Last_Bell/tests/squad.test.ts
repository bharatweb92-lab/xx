import { describe, expect, it } from 'vitest';
import {
  assignSquadRoles,
  squadObjective,
  squadRoleOrder,
  type SquadProgress,
} from '../shared/squad.js';

function progress(overrides: Partial<SquadProgress> = {}): SquadProgress {
  return {
    fusesInstalled: 0,
    fusesRequired: 3,
    generatorPhase: 'OFFLINE',
    powerOn: false,
    crowbarFound: false,
    chainRemoved: false,
    gateOpen: false,
    hasFuse: false,
    hasCrowbar: false,
    ...overrides,
  };
}

describe('Door Escape squad assignments', () => {
  it('keeps solo play on the original flow', () => {
    expect(squadRoleOrder(0)).toEqual([]);
    expect(squadRoleOrder(1)).toEqual([]);
    expect(assignSquadRoles(['solo'])).toStrictEqual({});
  });

  it('splits two players across the independent fuse and gate branches', () => {
    expect(squadRoleOrder(2)).toEqual(['fuse', 'gate']);
    const assignments = assignSquadRoles(['alpha', 'beta']);
    expect(assignments).toEqual({ alpha: 'fuse', beta: 'gate' });

    const fuse = squadObjective('fuse', progress());
    const gate = squadObjective('gate', progress());
    expect(fuse.label).toBe('Find a fuse');
    expect(fuse.target).toBe('fuses');
    expect(gate.label).toBe('Find the crowbar');
    expect(gate.target).toBe('supplies');
  });

  it('lets the gate branch advance while power is still offline', () => {
    const gate = squadObjective('gate', progress({ hasCrowbar: true, crowbarFound: true }));
    expect(gate.label).toBe('Remove the gate chain');
    expect(gate.target).toBe('gate');
    expect(gate.detail).toContain('main gate');
  });

  it('moves a fuse scout into generator help after all fuses are installed', () => {
    const task = squadObjective('fuse', progress({
      fusesInstalled: 3,
      generatorPhase: 'READY_TO_REPAIR',
      wire: true,
    }));
    expect(task.label).toBe('Repair the generator');
    expect(task.target).toBe('generator');
  });

  it('gives a power engineer distinct parts and startup tasks', () => {
    const parts = squadObjective('power', progress({ wire: false, generatorPartsFound: false }));
    expect(parts.label).toBe('Find generator parts');

    const repair = squadObjective('power', progress({
      fusesInstalled: 3,
      generatorPhase: 'READY_TO_REPAIR',
      wire: true,
    }));
    expect(repair.label).toBe('Repair the generator');

    const start = squadObjective('power', progress({
      fusesInstalled: 3,
      generatorPhase: 'REPAIRED',
      wire: true,
    }));
    expect(start.label).toBe('Start the generator');

    const breakers = squadObjective('power', progress({
      fusesInstalled: 3,
      generatorPhase: 'RUNNING',
      wire: true,
      breaker: false,
    }));
    expect(breakers.label).toBe('Balance the breakers');

    const power = squadObjective('power', progress({
      fusesInstalled: 3,
      generatorPhase: 'RUNNING',
      wire: true,
      breaker: true,
    }));
    expect(power.label).toBe('Turn on school power');
  });

  it('keeps gate guidance accurate through the final extraction', () => {
    const waitingForPower = squadObjective('gate', progress({ chainRemoved: true, latch: true }));
    expect(waitingForPower.label).toBe('Help restore power');

    const openGate = squadObjective('gate', progress({
      chainRemoved: true,
      latch: true,
      powerOn: true,
    }));
    expect(openGate.label).toBe('Open the main gate');

    const escaped = squadObjective('gate', progress({
      chainRemoved: true,
      latch: true,
      powerOn: true,
      gateOpen: true,
    }));
    expect(escaped.target).toBe('exit');
  });

  it('assigns support to larger teams without invalid roles', () => {
    const roles = squadRoleOrder(6);
    expect(roles).toHaveLength(6);
    expect(roles).toContain('support');
    expect(roles.every((role) => ['fuse', 'power', 'gate', 'support'].includes(role))).toBe(true);
    expect(squadObjective('support', progress()).label).toBe('Search for supplies');
  });
});
