import {it,expect,vi} from 'vitest';
import {TheLastBellRoom} from '../server/src/rooms/TheLastBellRoom.js';
import {MatchState,PlayerState as PS} from '../shared/constants.js';

for(const [difficulty,seconds] of [['story',8],['normal',3.5],['nightmare',0]] as const){
 it('applies '+difficulty+' ghost damage and counts wounded survivors',()=>{
  const p={connected:true,state:PS.ALIVE,name:'Test',flashlightOn:true,hidingSpotId:''};
  const room=Object.assign({applyGhostAttack:(TheLastBellRoom.prototype as any).applyGhostAttack,checkEndConditions:(TheLastBellRoom.prototype as any).checkEndConditions},{
   state:{difficulty,mode:'classic',matchState:MatchState.PLAYING,players:new Map([['a',p]]),escapedCount:0},
   v04Difficulty:'normal',protection:new Map(),casualties:0,broadcast:vi.fn(),endMatch:vi.fn(),fear:{applyEvent:vi.fn()}
  });
  room.applyGhostAttack('a');
  if(seconds){
   expect(p.state).toEqual(PS.INJURED);
   expect(room.protection.get('a')).toBe(seconds);
   room.applyGhostAttack('a');
   room.checkEndConditions();
   expect(room.endMatch).not.toHaveBeenCalled();
   expect(room.state.aliveCount).toBe(1);
   room.protection.clear();
   room.applyGhostAttack('a');
  }
  expect(p.state).toBe(PS.DOWNED);
  expect(room.endMatch).toHaveBeenCalledWith('ghost');
 });
}
