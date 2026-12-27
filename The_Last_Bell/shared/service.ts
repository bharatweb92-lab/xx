import {RNG} from './rng.js';
import type {ExtractionMode} from './extraction.js';
export type Stage='wire'|'breaker'|'latch'|'jam';
export const panels:Stage[]=['wire','breaker','latch','jam'];
export const station={wire:{x:27,z:1.5},breaker:{x:31.4,z:1.5},latch:{x:0,z:21},jam:{x:0,z:21}};
export const titles={wire:'Starter wiring',breaker:'Distribution board',latch:'Gate lock',jam:'Motor jam'};
export const supplies=[
 {x:-43,z:-18,room:'Print shop'},{x:-35,z:-18,room:'Print shop'},
 {x:-43,z:-8,room:'Archive'},{x:-35,z:-5,room:'Archive'},
 {x:-43,z:1,room:'Workshop'},{x:-35,z:4,room:'Workshop'},
 {x:-43,z:14,room:'Boiler hall'},{x:-35,z:18,room:'Boiler hall'},
 {x:35,z:-18,room:'Art studio'},{x:45,z:-18,room:'Art studio'},
 {x:35,z:-8,room:'Science lab'},{x:45,z:-5,room:'Science lab'},
 {x:35,z:1,room:'Music room'},{x:45,z:4,room:'Music room'},
 {x:35,z:14,room:'Auditorium'},{x:45,z:18,room:'Auditorium'},
 {x:-12,z:-19,room:'Classroom 2'},{x:12,z:-19,room:'Classroom 3'},
 {x:-10,z:17,room:'Entrance Hall'},{x:10,z:17,room:'Entrance Hall'}
];
export function servicePlan(seed:number){
 const r=new RNG(seed^0x3548a);
 const fault=r.pick(['Starter coil','Drive belt','Fuel pump','Ignition relay']);
 const sites=r.shuffle([r.int(0,3),r.int(4,7),r.int(8,9)]);
 const parts=['Fuel can',fault,'Lock spindle'].map((name,i)=>({...supplies[2*sites[i]+r.int(0,1)],name}));
 const codes={wire:r.shuffle([0,1,2]),breaker:r.shuffle([0,1,2]),latch:[r.int(0,3),r.int(0,3),r.int(0,3)],jam:r.shuffle([0,1,2])};
 return {parts,codes,jams:r.next()<.45};
}
export function freshService(seed:number,mode:ExtractionMode='combined'){
 return {seed,party:1,air:0,gate:0,eta:0,found:0,wire:false,breaker:false,latch:false,jam:false,stalled:false,errors:0,mode};
}
export type Service=ReturnType<typeof freshService>;
export function correct(stage:Stage,seed:number,answer:unknown){
 const expected=servicePlan(seed).codes[stage];
 return Array.isArray(answer)&&answer.length===expected.length&&expected.every((n,i)=>n===answer[i]);
}
