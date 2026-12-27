import {it,expect} from 'vitest';
import {BusRun} from '../server/src/systems/BusRun.js';
import {GameState,PlayerState} from '../server/src/schemas/GameState.js';
import {PlayerState as Life} from '../shared/constants.js';
import {lockers,type BusSnapshot} from '../shared/campus.js';
function setup(){
 const state=new GameState();state.seed=55;
 for(const name of ['a','b']){const p=new PlayerState();p.connected=true;p.state=Life.ALIVE;state.players.set(name,p)}
 const hits:string[]=[];
 const run=new BusRun(state,id=>hits.push(id),()=>{});
 const at=(id:string,q:{x:number,z:number})=>{const p=state.players.get(id)!;p.x=q.x;p.z=q.z};
 const act=(id:string,job:number)=>{const s=run.plan[job];at(id,s);return run.action(id,{job,step:run.j.step,code:s.code})};
 const snap=():BusSnapshot=>JSON.parse(state.escape.route);
 return {run,act,at,state,snap,hits}
}
it('parallel deliveries, cargo limits and convergence',()=>{
 const {run,act,snap}=setup();act('a',0);expect(snap().jobs).toHaveLength(5);
 act('a',1);act('b',5);expect(act('a',8)).toBeTruthy();act('b',6);act('b',7);
 expect(snap().step).toBe(2);expect(snap().jobs).toHaveLength(4);
 act('a',2);act('b',2);expect(snap().fitted).toBe(1);
 for(const i of [12,13,14,15,16,17,18,8,9,10,11,3,4])act('a',i);
 expect(run.j.step).toBe(19);expect(snap().jobs).toHaveLength(1)
});
it('unseen hiding breaks sight, witnessed entry can lead to physical capture',()=>{
 const {run,state,at,hits}=setup();const l=lockers[0];at('a',l);
 const hide=()=>run.action('a',{step:0,hide:0});
 hide();Object.assign(state.ghost,{x:l.x,z:l.z-1,yaw:0,visible:true});
 state.matchTime=22;run.tick(.05);expect(state.ghost.targetId).toBe('');
 hide();hide();run.tick(.05);expect(state.ghost.targetId).toBe('a');expect(hits).toHaveLength(0);
 state.matchTime=24;run.tick(.05);expect(hits).toEqual(['a'])
});
