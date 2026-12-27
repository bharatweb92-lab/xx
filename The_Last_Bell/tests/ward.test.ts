import {it,expect} from 'vitest';
import {Ward} from '../server/src/systems/Ward.js';
import {GameState,PlayerState,ItemState} from '../server/src/schemas/GameState.js';
import {resolvePlayArea} from '../shared/levels.js';
import {ROOMS} from '../shared/map.js';
import {MatchState} from '../shared/constants.js';
import {endurance} from '../shared/ward.js';
import {generateMatchSetup} from '../server/src/systems/MatchSetup.js';
const area=resolvePlayArea('compact',2,ROOMS.map(r=>r.id));
it('10s sprint, no rapid sprint pulses, sprint unlocks at 30, still recovers faster',()=>{
 let v=100,d=0,l=false;
 for(let i=0;i<200;i++){
  const e=endurance(v,l,d,true,true,false,.05);
  v=e.value;d=e.delay;l=e.locked;expect(e.sprinting).toBe(true);
 }
 expect(v).toBe(0);expect(l).toBe(true);
 for(let i=0;i<66;i++){
  const e=endurance(v,l,d,true,true,false,.05);
  v=e.value;d=e.delay;l=e.locked;expect(e.sprinting).toBe(false);
 }
 expect(l).toBe(false);expect(endurance(v,l,d,true,true,false,.05).sprinting).toBe(true);
 expect(endurance(40,false,0,false,false,false,1).value).toBe(66);
 expect(endurance(40,false,0,false,true,true,1).value).toBe(60);
});
it('six distinct relic spawns in compact layouts',()=>{
 for(let seed=1;seed<=100;seed++){
  const s=new GameState();s.seed=seed;
  for(const pt of generateMatchSetup(seed,2,area).items)s.items.set(pt.id,Object.assign(new ItemState(),{x:pt.x,z:pt.z}));
  const w=new Ward(s,area,()=>true);
  expect(new Set(w.data.drops.map(p=>p.x+','+p.z)).size).toBe(6);
 }
});
it.each([true,false])('relic shared, rejects duplicate, hidden and blocked attacks, 50s expiry, campus %s',coach=>{
 const s=new GameState();s.escape.coach=coach;s.matchState=MatchState.PLAYING;
 let clear=true;
 const w=new Ward(s,area,()=>clear);
 const a=new PlayerState(),b=new PlayerState();
 for(const [id,p] of [['a',a],['b',b]] as const){
  p.connected=true;p.level='ground';s.players.set(id,p);
 }
 w.act('a',{action:'build'});expect(w.data.built).toBe(false);
 for(const [index,d] of w.data.drops.entries()){
  Object.assign(a,{x:d.x,z:d.z,y:0});
  w.act('a',{action:'take',index});w.act('a',{action:'take',index});
 }
 expect(w.data.ammo).toBe(3);w.act('b',{action:'build'});expect(w.data.built).toBe(true);
 Object.assign(b,{x:0,z:5,y:0,yaw:0,pitch:0});
 Object.assign(s.ghost,{x:0,z:0,y:0,level:'ground',visible:true});
 const shoot=()=>w.act('b',{action:'fire'});
 b.hidingSpotId='locker';shoot();expect(w.data.ammo).toBe(3);
 b.hidingSpotId='';clear=false;shoot();expect(w.gone).toBe(false);
 clear=true;s.matchTime=2;shoot();expect(w.gone).toBe(true);expect(s.ghost.visible).toBe(false);
 s.matchTime=51.95;shoot();expect(w.data.ammo).toBe(1);expect(w.gone).toBe(true);
 s.matchTime=52;let n=0;w.tick(()=>n++);w.tick(()=>n++);
 expect(n).toBe(1);expect(w.gone).toBe(false);expect(s.ghost.visible).toBe(true);
});
it('stopping ignores stale server positions for one round trip, then converges',async()=>{
 const {LocalPlayer}=await import('../client/src/player/LocalPlayer.js');
 const p=new LocalPlayer();p.predict(1/60,0,1,false,false,0,false);
 const z=p.z;expect(z).toBeLessThan(-.05);
 p.predict(1/60,0,0,false,false,0,false);
 p.reconcile(0,z+.3,1/60,100,100,0,90);
 expect(p.z).toBe(z);
 for(let i=0;i<90;i++){p.predict(1/60,0,0,false,false,0,false);p.reconcile(0,z+.3,1/60,100,100,0,90)}
 expect(Math.abs(p.z-z-.3)).toBeLessThan(.03);
});
