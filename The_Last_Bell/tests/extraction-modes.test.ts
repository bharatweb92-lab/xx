import {describe,expect,it} from 'vitest';
import {freshService} from '../shared/service.js';
import {pickupDelayFor,routes} from '../shared/extraction.js';
import {squadObjective,squadRoleLabel,type SquadProgress} from '../shared/squad.js';

describe('standalone extraction modes',()=>{
 it('gives door and helicopter modes different, longer route lists',()=>{
  for(const seed of [1,42,99])for(const players of [2,4]){
   const door=routes(seed,players,'door');
   const helicopter=routes(seed,players,'helicopter');
   const combined=routes(seed,players,'combined');
   expect(door.air).toEqual([]);
   expect(helicopter.gate).toEqual([]);
   expect(door.gate.length).toBeGreaterThan(combined.gate.length);
   expect(helicopter.air.length).toBeGreaterThan(combined.air.length);
   expect(freshService(seed,'door').mode).toBe('door');
   expect(freshService(seed,'helicopter').mode).toBe('helicopter');
   expect(pickupDelayFor('helicopter')).toBeGreaterThan(pickupDelayFor('door'));
  }
 });

 it('keeps the legacy combined layout deterministic for old snapshots',()=>{
  expect(routes(42,3)).toEqual(routes(42,3,'combined'));
 });

 it('uses helicopter-specific squad guidance and automatic handoffs',()=>{
  const progress:SquadProgress={
   fusesInstalled:3,fusesRequired:3,generatorPhase:'RUNNING',powerOn:true,
   crowbarFound:false,chainRemoved:false,gateOpen:false,hasFuse:false,hasCrowbar:false,
   airProgress:2,airTotal:8,airEta:0,airReady:false,
  };
  expect(squadRoleLabel('gate','helicopter')).toBe('PAD TECHNICIAN');
  const pad=squadObjective('gate',progress,'helicopter');
  expect(pad.roleLabel).toBe('PAD TECHNICIAN');
  expect(pad.target).toBe('pad');
  expect(pad.label).toBe('Prepare the landing pad');
  const waiting=squadObjective('fuse',{...progress,airProgress:8,airEta:120},'helicopter');
  expect(waiting.label).toBe('Survive until rescue');
  const boarding=squadObjective('power',{...progress,airProgress:8,airReady:true},'helicopter');
  expect(boarding.label).toBe('Board the helicopter');
  expect(boarding.target).toBe('pad');
 });
});
