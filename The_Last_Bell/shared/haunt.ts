/** Thirty original environmental cue sequences. No cue damages or moves a player. */
import {RNG} from './rng.js';
type CueSound='rattle'|'raggedBreath'|'metalDrag'|'chainFall'|'bell'|'footstep'|'ghostStep'|'doorCreak'|'doorSlam'|'drop'|'fuse'|'thunder'|'creak'|'whisper'|'powerDown'|'powerUp'|'scribble'|'knock';
export type HauntCue={id:string;sounds:readonly CueSound[];visual:'none'|'shadow'|'dim'|'glimpse';strength:number;interval:number};
const c=(id:string,sounds:CueSound[],visual:HauntCue['visual']='none',strength=.55,interval=.42):HauntCue=>({id,sounds,visual,strength,interval});
export const HAUNT_CUES:readonly HauntCue[]=[
 c('hall_echo',['ghostStep','ghostStep','ghostStep'],'none',.68,.62),
 c('locker_reply',['knock','knock','rattle'],'none',.66,.29),
 c('last_period',['bell','creak'],'none',.65,.9),
 c('dragging_chair',['metalDrag','drop'],'none',.68,.75),
 c('unseen_breath',['raggedBreath','whisper'],'none',.63,.85),
 c('door_at_distance',['doorCreak','doorSlam'],'none',.74,.95),
 c('corridor_crossing',['ghostStep','creak'],'shadow',.58),
 c('ballast_dying',['fuse','powerDown'],'dim',.49),
 c('chain_slips',['chainFall','rattle'],'none',.68),
 c('chalk_behind',['scribble','knock'],'none',.52,.8),
 c('wrong_footfall',['footstep','ghostStep'],'none',.68,.34),
 c('knock_answer',['knock','knock','knock'],'none',.62,.8),
 c('visitor',['doorCreak','raggedBreath'],'shadow',.57),
 c('far_thunder',['thunder','rattle'],'dim',.53,.65),
 c('returning_steps',['ghostStep','ghostStep','raggedBreath'],'none',.7,.5),
 c('window_tap',['knock','creak'],'shadow',.52,.67),
 c('dark_corner',['whisper','metalDrag'],'glimpse',.62,.5),
 c('loose_grille',['rattle','metalDrag'],'none',.64,.7),
 c('electric_echo',['powerDown','powerUp'],'dim',.52,1.0),
 c('room_next_door',['drop','doorSlam'],'none',.7,.55),
 c('late_bell',['bell','bell'],'none',.48,1.2),
 c('footsteps_stop',['footstep','footstep','whisper'],'none',.54,.3),
 c('stair_landing',['metalDrag','ghostStep'],'shadow',.66,.6),
 c('empty_desk',['scribble','drop'],'none',.54,.95),
 c('hidden_locker',['rattle','knock','raggedBreath'],'none',.64,.57),
 c('shadow_turn',['doorCreak','ghostStep'],'glimpse',.68,.5),
 c('unreliable_light',['fuse','creak'],'dim',.56,.6),
 c('silence_breaks',['doorSlam','raggedBreath'],'glimpse',.68,.75),
 c('metal_clank',['chainFall','knock'],'none',.66,.38),
 c('after_the_bell',['bell','whisper','ghostStep'],'shadow',.6,.7),
];
export class HauntDeck {
 private rng=new RNG(1);
 private deck:number[]=[];private last=-1;
 private next=30;private count=0;
 reset(seed:number){this.rng=new RNG(seed^0xe946cf71);this.deck=[];this.last=-1;this.count=0;this.next=this.rng.range(28,42);}
 pick(now:number,progress:number,frequency:number,available:boolean):number|null {
  if(!available||now<this.next)return null;
  if(!this.deck.length){
   this.deck=this.rng.shuffle(HAUNT_CUES.map((_,i)=>i));
   if(this.deck[0]===this.last)this.deck.push(this.deck.shift()!);
  }
  this.last=this.deck.shift()!;this.count++;
  const pace=Math.max(.5,Math.min(1.6,frequency||1));
  this.next=now+this.rng.range(21,38)*(1-progress*.28)*(this.count%3===0?1.65:1)/pace;
  return this.last;
 }
}
