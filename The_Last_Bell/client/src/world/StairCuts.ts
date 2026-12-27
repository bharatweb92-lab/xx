import {STAIRS,type LevelId} from '../../../shared/levels.js';
type Rect={minX:number;maxX:number;minZ:number;maxZ:number};
export function slabs(room:Rect,level:LevelId,active:readonly LevelId[],ceiling:boolean){
 let pieces:Rect[]=[room];
 for(const stair of STAIRS){
  if((ceiling?stair.from:stair.to)!==level||!active.includes(stair.from)||!active.includes(stair.to)||stair.toY===stair.fromY)continue;
  pieces=pieces.flatMap(r=>{
   const a=Math.max(r.minX,stair.rect.minX),b=Math.min(r.maxX,stair.rect.maxX);
   const c=Math.max(r.minZ,stair.rect.minZ),d=Math.min(r.maxZ,stair.rect.maxZ);
   if(a>=b||c>=d)return [r];
   return [{...r,maxX:a},{...r,minX:b},{...r,minX:a,maxX:b,maxZ:c},{...r,minX:a,maxX:b,minZ:d}].filter(v=>v.maxX>v.minX&&v.maxZ>v.minZ)
  })
 }
 return pieces.map(p=>({x:(p.minX+p.maxX)/2,z:(p.minZ+p.maxZ)/2,w:p.maxX-p.minX,d:p.maxZ-p.minZ}));
}
