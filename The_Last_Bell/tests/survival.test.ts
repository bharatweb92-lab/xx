import {it,expect} from 'vitest';
import {lightRequest,bearing} from '../client/src/core/survival.js';
import {stepFlashlight} from '../shared/flashlight.js';
it('releases an exhausted beam, recharges and waits for a fresh tap',()=>{
 const dead=stepFlashlight({battery:0,reserve:.01,on:true,emergency:true},{requested:true,mode:1},.1);
 const request=lightRequest(true,false,dead.battery,dead.reserve);
 expect(request).toBe(false);
 const charged=stepFlashlight(dead,{requested:request,mode:1},5);
 expect(charged.reserve).toBeGreaterThan(0);
 expect(lightRequest(request,false,0,charged.reserve)).toBe(false);
 expect(lightRequest(request,true,0,charged.reserve)).toBe(true);
 expect(lightRequest(false,true,0,0)).toBe(false);
});
it('keeps the bearing aligned after turns and full rotations',()=>{
 expect(bearing(0,-2,0)).toBe('↑');
 expect(bearing(3,0,0)).toBe('→');
 expect(bearing(-3,0,Math.PI/2)).toBe('↑');
 expect(bearing(0,3,8*Math.PI)).toBe('↓');
});
