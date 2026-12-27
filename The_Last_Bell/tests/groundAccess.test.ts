import { describe,expect,it } from 'vitest';
import { SPAWN_POINTS } from '../shared/spawns.js';
import { route } from './groundRoute.js';
import { DOORS,GENERATOR_POS } from '../shared/map.js';
import { generateMatchSetup } from '../server/src/systems/MatchSetup.js';
import { ItemType } from '../shared/constants.js';
describe('Door Escape reachability',()=>{
 it('finds a walking route from the entrance to each ground spawn, doorway and switch',()=>{
   const missed:string[]=[];
   for(const p of [...SPAWN_POINTS.filter(p=>p.level==='ground'),...DOORS,GENERATOR_POS,{x:31.4,z:1.5}]){
     try { route({x:0,z:19},p); } catch { missed.push(JSON.stringify(p)); }
   }
   expect(missed).toEqual([]);
 },30000);
 it('keeps required items on the active floor when a large team selects compact',()=>{
   for(let seed=0;seed<250;seed++){
     const setup=generateMatchSetup(seed,6,{mode:'compact'});
     expect(setup.items.every(i=>i.level==='ground')).toBe(true);
     expect(setup.items.filter(i=>i.type===ItemType.CROWBAR)).toHaveLength(1);
     expect(setup.items.filter(i=>i.type===ItemType.FUSE)).toHaveLength(3);
   }
 });
});
