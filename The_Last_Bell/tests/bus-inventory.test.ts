import {it,expect} from 'vitest';
import {BusRun} from '../server/src/systems/BusRun.js';
import {GameState,PlayerState} from '../server/src/schemas/GameState.js';
import {PlayerState as Life} from '../shared/constants.js';
import type {BusSnapshot} from '../shared/campus.js';

it.each(['offline','downed'])('recovers both tyres across %s carrier and rejects stale taps',reason=>{
 const state=new GameState();
 state.seed=2918619069;
 const a=new PlayerState(),b=new PlayerState();
 state.players.set('a',a);state.players.set('b',b);
 for(const p of [a,b]){p.state=Life.ALIVE;p.connected=true}
 const run=new BusRun(state,()=>{},()=>{});
 const read=():BusSnapshot=>JSON.parse(state.escape.route);
 const move=(p:typeof a)=>{const {x,z}=read().stop;p.x=x;p.z=z};
 move(a);run.action('a',{step:0});
 expect(read().stop).toMatchObject({x:71,z:-58,cargo:'Tyre'});
 a.x=43;a.z=-46;
 expect(run.action('a',{step:1})).toBeTruthy();
 expect(read().step).toBe(1);
 move(a);run.action('a',{step:1});run.action('a',{step:1});
 expect(read()).toMatchObject({step:2,carrier:'a',cargo:'Tyre',fitted:0});
 move(b);run.action('b',{step:2,code:read().stop.code});
 expect(read().step).toBe(2);
 if(reason==='offline')a.connected=false;else a.state=Life.DOWNED;
 run.tick(.05,true);
 expect(read().carrier).toBe('b');
 run.action('b',{step:2,code:read().stop.code});
 expect(read()).toMatchObject({step:3,cargo:'',carrier:'',fitted:1});
 move(b);run.action('b',{step:3});
 expect(read()).toMatchObject({step:4,cargo:'Tyre',carrier:'b',fitted:1});
 move(b);run.action('b',{step:4,code:read().stop.code});
 expect(read()).toMatchObject({step:5,cargo:'',carrier:'',fitted:2});
});
