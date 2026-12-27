import {it,expect,vi} from 'vitest';
import {LocalPlayer} from '../client/src/player/LocalPlayer.js';
import {loadSettings,saveSettings} from '../shared/configuration.js';
import {PLAYER} from '../shared/constants.js';
it('updates stock settings just once and preserves later choices',()=>{
 let raw=JSON.stringify({controls:{touchSensitivity:1},accessibility:{brightness:1}});
 vi.stubGlobal('localStorage',{getItem:()=>raw,setItem:(_:string,s:string)=>{raw=s}});
 try{
   const s=loadSettings();
   expect([s.controls.touchSensitivity,s.accessibility.brightness]).toEqual([2,.5]);
   s.controls.touchSensitivity=1;s.accessibility.brightness=1;saveSettings(s);
   expect(loadSettings().controls.touchSensitivity).toBe(1);
   expect(loadSettings().accessibility.brightness).toBe(1);
 }finally{vi.unstubAllGlobals();}
});
it.each([30,60,90])('responds within 100 ms at %i fps and corrects sideways drift',fps=>{
 const p=new LocalPlayer();
 for(let i=0;i<fps/10;i++)p.predict(1/fps,1,0,false,false,0,false);
 expect(p.speed).toBeGreaterThan(.95*PLAYER.WALK_SPEED);
 const x=p.x;
 p.reconcile(x-.2,.2,1/fps,100,100,0,80);
 expect(p.x).toBeCloseTo(x,5);expect(p.z).toBeGreaterThan(0);
 for(let i=0;i<fps/10;i++)p.predict(1/fps,0,0,false,false,0,false);
 expect(p.speed).toBeLessThan(.04);
});
