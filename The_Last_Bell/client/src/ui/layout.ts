import type { ControlSettings } from '../../../shared/configuration.js';

export type Layout = NonNullable<ControlSettings['touchLayout']>;
export type Key = keyof Layout;
export const labels = {use:'Interact',flash:'Flashlight',duck:'Crouch',wheel:'Utility wheel',stick:'Joystick',inventory:'Inventory',pause:'Pause'};
export const keys = Object.keys(labels) as Key[];
export const clamp = (v:number, lo:number, hi:number) => Math.max(lo, Math.min(hi,v));
export function bounds() {
  const style = getComputedStyle(document.documentElement);
  const edge = (side:string) => (parseFloat(style.getPropertyValue('--safe-'+side))||0)+6;
  const x=edge('left'),y=edge('top');
  return {x,y,w:innerWidth-x-edge('right'),h:innerHeight-y-edge('bottom')};
}
export type Area = ReturnType<typeof bounds>;
export function geometry(c:ControlSettings,l:Layout,a:Area,k:Key) {
  const small=a.h<=408, s=c.controlScale, conf=l[k]??{};
  const scale=Number.isFinite(conf.scale)?clamp(conf.scale!,0.65,1.8):1;
  const big=(small?60:64)*s, normal=(small?44:46)*s;
  const base=k==='stick'?110*(.8+.35*c.joystickSize):k==='inventory'?(small?40:46):k==='use'?big:normal;
  const h=Math.min(a.h, k==='inventory'?a.w/4.6:a.w,Math.max(k==='stick'?70:k==='pause'?40:32,Math.round(base*scale)));
  const w=k==='inventory'?Math.round(h*4.5):h;
  const spread=Math.min(s,a.w/570,a.h/285);
  const defaults:Record<Key,number[]> = {
    use:[a.w-106*spread,a.h-89*spread],duck:[a.w-31*spread,a.h-114*spread],
    flash:[a.w-174*spread,a.h-151*spread],wheel:[a.w-174*spread,a.h-72*spread],
    pause:[a.w-32,Math.min(70,a.h*.18)],stick:[a.w*.16,a.h*.65],inventory:[a.w*.5,a.h-h/2-6]
  };
  const fixed=Number.isFinite(conf.x)&&Number.isFinite(conf.y);
  const [dx,dy]=defaults[k];
  const x=fixed?conf.x!*a.w:dx, y=fixed?conf.y!*a.h:dy;
  return {x:a.x+clamp(c.leftHanded?a.w-x:x,w/2,a.w-w/2),y:a.y+clamp(y,h/2,a.h-h/2),w,h,
    hidden:k!=='pause' && conf.hidden===true, fixed};
}
export type Box=ReturnType<typeof geometry>;
export function position(el:HTMLElement,b:Box) {
  Object.assign(el.style,{left:(b.x-b.w/2)+'px',top:(b.y-b.h/2)+'px',right:'auto',bottom:'auto',
    width:b.w+'px',height:b.h+'px',minWidth:'0',minHeight:'0',margin:'0',transform:'none',visibility:b.hidden?'hidden':''});
}
// Keep the pause button accessible even after changing aspect ratio.
export function arrange(c:ControlSettings,l:Layout,a:Area,editing?:Key) {
  const boxes={} as Record<Key,Box>;
  const used:Box[]=[];
  const order=[...keys].sort((u,v)=>Number(Number.isFinite(l[v]?.x))-Number(Number.isFinite(l[u]?.x)));
  for(const k of order){
    const b=boxes[k]=geometry(c,l,a,k);
    if(b.hidden) continue;
    const hits=(x:number,y:number)=>used.some(o=>Math.abs(x-o.x)<(b.w+o.w)/2+2&&Math.abs(y-o.y)<(b.h+o.h)/2+2);
    if(!editing && hits(b.x,b.y)){
      let best=Infinity,bx=b.x,by=b.y;
      for(let y=a.y+b.h/2;y<=a.y+a.h-b.h/2;y+=8)
        for(let x=a.x+b.w/2;x<=a.x+a.w-b.w/2;x+=8){
          const d=(x-b.x)**2+(y-b.y)**2;
          if(d<best&&!hits(x,y)){best=d;bx=x;by=y;}
        }
      b.x=bx;b.y=by;
    }
    used.push(b);
  }
  return boxes;
}
