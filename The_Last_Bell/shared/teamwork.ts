import { PLAYER, PlayerState as PS } from './constants.js';
export const ASSIST_SECONDS={giveItem:1.1,assistHeal:2.4,assistCharge:1.6} as const;
export type AssistAction=keyof typeof ASSIST_SECONDS;
type Person={x:number;z:number;y?:number;level?:string;connected:boolean;state:number;role:string;hidingSpotId:string};
export function standing(p:Person):boolean {
 return p.connected&&p.role!=='ghost'&&!p.hidingSpotId&&(p.state===PS.ALIVE||p.state===PS.INJURED);
}
export function canAssist(p:Person,q:Person,revive=false):boolean {
 return p!==q&&standing(p)&&q.connected&&q.role!=='ghost'&&!q.hidingSpotId&&
 (revive?q.state===PS.DOWNED:standing(q))&&(p.level||'ground')===(q.level||'ground')&&
 Math.abs((p.y??0)-(q.y??0))<=1.25&&Math.hypot(p.x-q.x,p.z-q.z)<=PLAYER.INTERACT_RANGE+.3;
}
