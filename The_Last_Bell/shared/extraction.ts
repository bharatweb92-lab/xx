import {RNG} from './rng.js';
import type {LevelId} from './levels.js';

/**
 * Door Escape and Helicopter Escape are deliberately separate modes. The
 * `combined` value is retained only for old room snapshots and compatibility
 * tests; the lobby exposes the two separate modes.
 */
export type ExtractionMode='door'|'helicopter'|'combined';
export type Path='gate'|'air';
export type Task={label:string;room:string;level:LevelId;x:number;z:number;code:string;reverse:boolean};
export const pad={x:6,z:14};
export const pickupDelay=180;
export const helicopterPickupDelay=240;
export function pickupDelayFor(mode:ExtractionMode):number{
 return mode==='helicopter'?helicopterPickupDelay:pickupDelay;
}

export function routes(seed:number,players:number,mode:ExtractionMode='combined'){
 const r=new RNG(seed^0x471aad);
 const task=(label:string,room:string,level:LevelId,x:number,z:number,n=0,reverse=false):Task=>({
  label,room,level,x,z,reverse,code:Array.from({length:n},()=>r.int(0,3)).join('')
 });
 const digits=players>=4?5:4;
 // Inactive branches are empty, not merely hidden. A client can therefore never
 // send a task for the other mode, and the server has the same authoritative
 // route list to validate against.
 const gate=mode==='helicopter'?[]:[
  task('Read duty log','Records','first',-19,1),
  task('Open key safe','Storage','basement',r.pick([10,18]),-8,digits),
  task('Reset interlock','CCTV','first',20,-7,digits,true)
 ];
 const air=mode==='door'?[]:[
  task('Read flight log','Library','first',-19,-7),
  task('Unlock radio case','Pump room','basement',-12,6,digits),
  task('Take aerial','Science lab','ground',r.pick([36,43]),-6),
  task('Tune distress call','Computer lab','first',-8,-18,digits,true),
  task('Set beacon','East roof','roof',22,-8,digits),
  task('Clear landing pad','South roof','roof',-1,14,3)
 ];
 if(players>=3){
  if(mode!=='helicopter')gate.splice(2,0,task('Recover relay','Music room','ground',39,3));
  if(mode!=='door')air.splice(3,0,task('Find code card','Art room','first',-23,14));
 }
 if(players>=4){
  if(mode!=='helicopter')gate.splice(1,0,task('Verify seal','Print shop','ground',-40,-18,4));
  if(mode!=='door')air.splice(4,0,task('Restore uplink','Workshop','ground',-39,2,4));
 }
 // Each standalone mode has a longer objective chain than the old combined
 // layout. These are real stations on existing floors, not invisible objectives.
 if(mode==='door'){
  gate.splice(1,0,task('Check relay cabinet','CCTV','first',24,-7,digits,true));
  gate.splice(2,0,task('Inspect fuel manifold','Boiler hall','ground',-43,14));
 }
 if(mode==='helicopter'){
  air.splice(2,0,task('Verify flight manifest','Records','first',-19,1));
  air.splice(5,0,task('Align rescue beacon','East roof','roof',28,-8,digits));
 }
 return {gate,air};
}
