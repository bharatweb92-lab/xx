import {GhostState as GS} from '../../../shared/constants.js';

// A distant teammate's pursuit shouldn't notify everyone on the map.
export function pressure(state:number, targeted:boolean, visible:boolean, metres:number, quiet:boolean){
  if(quiet || !Number.isFinite(metres))return 0;
  const near=Math.min(1,Math.max(0,1-metres/16));
  const chasing=state===GS.CHASE||state===GS.HUNT||state===GS.ATTACK;
  if(chasing&&targeted)return .58+.42*near;
  if(!visible||metres>=14)return 0;
  if(chasing)return near*.82;
  if(state===GS.LISTEN)return near*.14;
  if(state===GS.INVESTIGATE)return near*.27;
  if(state===GS.SEARCH)return near*.32;
  if(state===GS.HUNT_WARNING||state===GS.STALK||state===GS.OBSERVE)return near*.48;
  return 0;
}
