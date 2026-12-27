import type {AABB} from '../../../shared/physics.js';

// Only at level construction. Subtract earlier spans to keep exactly one
// rendering surface at each join without changing physical door openings.
export function wallSurfaces(input:readonly AABB[]){
  const output:AABB[]=[];
  for(const box of input){
    let pieces=[box];
    for(const wall of output){
      pieces=pieces.flatMap(p=>{
        const x=Math.max(p.minX,wall.minX),X=Math.min(p.maxX,wall.maxX);
        const z=Math.max(p.minZ,wall.minZ),Z=Math.min(p.maxZ,wall.maxZ);
        if(X-x<.00001||Z-z<.00001)return [p];
        return [{...p,maxX:x},{...p,minX:X},
          {minX:x,maxX:X,minZ:p.minZ,maxZ:z},
          {minX:x,maxX:X,minZ:Z,maxZ:p.maxZ}]
          .filter(b=>b.maxX-b.minX>.00001&&b.maxZ-b.minZ>.00001);
      });
      if(!pieces.length)break;
    }
    output.push(...pieces);
  }
  return output;
}
