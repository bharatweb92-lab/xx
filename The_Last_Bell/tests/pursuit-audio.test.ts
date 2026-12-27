import {expect,it} from 'vitest';
import {GhostState as G} from '../shared/constants.js';
import {pressure} from '../client/src/audio/Pursuit.js';
import {cuts} from '../client/src/audio/Cuts.js';
import {statSync} from 'node:fs';
it('increases chase music with proximity and respects quiet states',()=>{
 expect(pressure(G.CHASE,true,true,2,false)).toBeGreaterThan(pressure(G.CHASE,true,true,15,false));
 expect(pressure(G.CHASE,true,true,2,true)).toBe(0);
 expect(pressure(G.CHASE,false,true,25,false)).toBe(0);
 expect(pressure(G.PATROL,false,true,2,false)).toBe(0);
 expect(pressure(G.STALK,false,true,7,false)).toBeGreaterThan(0);
});
it('ships the recorded strike and chase files',()=>{
 for(const bank of new Set(['pursuit','rain','wind','diesel',...Object.values(cuts).map(x=>x[0])])){
 expect(statSync('client/public/foley/'+bank+'.mp3').size).toBeGreaterThan(10000);
 }
 for(const id of ['strikeA','strikeB','flashA','flashB'])expect(cuts[id][0]).toBe('strikes');
});
