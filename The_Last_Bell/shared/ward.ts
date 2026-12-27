// The squad shares one relic. A spent round stays spent after a disconnect.
export const parts=['Bell frame','Prism','Spirit core','Echo round','Echo round','Echo round'];
export type Drop={x:number;y:number;z:number;level:string};
export type Ward={drops:Drop[];taken:number;built:boolean;ammo:number;shots:number;until:number;shooter:string;hit:boolean};
export const freshWard=(drops:Drop[]):Ward=>({drops,taken:0,built:false,ammo:0,shots:0,until:0,shooter:'',hit:false});
export const countParts=(w:Ward)=>Number(!!(w.taken&1))+Number(!!(w.taken&2))+Number(!!(w.taken&4));
export function endurance(value:number,locked:boolean,delay:number,wants:boolean,moving:boolean,crouch:boolean,dt:number,mul=1){
 if(value>=30)locked=false;
 if(value<=0)locked=true;
 const sprinting=wants&&moving&&!crouch&&!locked;
 if(sprinting){
  value=Math.max(0,value-10*dt);
  if(value<.001){value=0;locked=true}
  delay=locked?1.15:.45;
 }else{
  const available=Math.max(0,dt-delay);
  delay=Math.max(0,delay-dt);
  value=Math.min(100,value+available*mul*(!moving?26:crouch?20:14));
  if(value>=30)locked=false;
 }
 return {value,locked,delay,sprinting};
}
