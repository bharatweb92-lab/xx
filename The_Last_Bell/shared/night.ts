import { RNG } from './rng.js';
// Hidden, seeded variation inside the one Door Escape mode, never a new objective.
export function nightProfile(seed:number){
 const r=new RNG(seed^0x75c91eed);
 return r.pick([
  {id:'quiet',hauntPace:.78,batteryChance:.32,medChance:.15,openDoors:2},
  {id:'restless',hauntPace:1.22,batteryChance:.26,medChance:.18,openDoors:4},
  {id:'blackout',hauntPace:1.05,batteryChance:.34,medChance:.12,openDoors:3},
  {id:'watch',hauntPace:.95,batteryChance:.25,medChance:.21,openDoors:1},
 ]);
}
