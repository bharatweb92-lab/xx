import {isStanding} from './constants.js';
export type Snare={x:number;y:number;z:number;level:string;arm:number;expires:number};
export function catches(t:Snare,p:{x:number;y:number;z:number;level:string;state:number;connected:boolean;hidingSpotId:string;crouching:boolean;snaredUntil:number},time:number){
 return time>=t.arm&&time<t.expires&&p.connected&&isStanding(p.state)&&!p.hidingSpotId&&!p.crouching&&
  p.snaredUntil<=time&&p.level===t.level&&Math.abs(t.y-p.y)<.38&&Math.hypot(t.x-p.x,t.z-p.z)<.73;
}
