import type {ControlSettings} from '../../../shared/configuration.js';
import {ICONS} from './MobileControls.js';
import {arrange,bounds,keys,labels,position,clamp,type Key,type Layout} from './layout.js';

export function editLayout(c:ControlSettings, commit:()=>void) {
  if(document.querySelector('.layout-editor')) return;
  let draft:Layout=JSON.parse(JSON.stringify(c.touchLayout??{})), selected:Key='use';
  const panel=document.createElement('dialog');
  panel.className='layout-editor';
  panel.setAttribute('aria-label','Touch layout');
  panel.innerHTML=`<div class="layout-field"></div><div class="layout-tools">
    <div class="layout-row"><select aria-label="Control"></select>
    <button data-hide>Hide</button><button data-reset>Reset all</button>
    <button data-dock aria-label="Move toolbar" title="Move toolbar">⇅</button>
    <button data-cancel>Cancel</button><button data-save>Save</button></div>
    <div class="layout-row"><label for="control-size">Size</label>
    <input id="control-size" type="range" min="65" max="180" step="5">
    <output></output><button data-default>Default</button></div>
    <div class="layout-hint" role="status"></div></div>`;
  const field=panel.querySelector<HTMLElement>('.layout-field')!;
  const choose=panel.querySelector('select')!, size=panel.querySelector('input')!;
  const hide=panel.querySelector<HTMLButtonElement>('[data-hide]')!;
  const hint=panel.querySelector<HTMLElement>('.layout-hint')!;
  const nodes={} as Record<Key,HTMLButtonElement>;
  let drag:{id:number,dx:number,dy:number,key:Key}|undefined;
  function draw(){
    const boxes=arrange(c,draft,bounds(),drag?.key);
    for(const k of keys){
      const el=nodes[k], b=boxes[k];
      position(el,b);
      el.classList.toggle('selected',k===selected);
      el.style.fontSize=Math.round(b.h*.33)+'px';
      choose.options[keys.indexOf(k)].text=labels[k]+(b.hidden?' · hidden':'');
    }
    choose.value=selected;
    size.value=String(Math.round((draft[selected]?.scale??1)*100));
    panel.querySelector('output')!.textContent=size.value+'%';
    hide.disabled=selected==='pause';
    hide.textContent=boxes[selected].hidden?'Show':'Hide';
    hint.textContent=selected==='pause'?'Pause stays available. Drag to reposition.':
      selected==='stick'?(boxes.stick.fixed?'Fixed joystick · Default restores floating':'Floating joystick · Drag to fix in place'):
      boxes[selected].hidden?'Choose Show to bring this control back.':'Drag controls to move · ⇅ moves this panel';
  }
  for(const k of keys){
    choose.add(new Option(labels[k],k));
    const el=nodes[k]=document.createElement('button');
    el.className='layout-item layout-'+k;
    el.setAttribute('aria-label',labels[k]);
    el.innerHTML=k==='stick'?'<i></i>':k==='inventory'?'<b>1</b><b>2</b><b>3</b><b>4</b>':ICONS[k==='use'?'interact':k==='duck'?'crouch':k];
    field.append(el);
    el.onpointerdown=e=>{
      if(drag || e.button!==0)return;
      e.preventDefault();
      selected=k;
      const r=el.getBoundingClientRect();
      el.setPointerCapture(e.pointerId);
      draw();
      drag={id:e.pointerId,key:k,dx:e.clientX-r.left-r.width/2,dy:e.clientY-r.top-r.height/2};
    };
    el.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      const a=bounds();
      const x=clamp((e.clientX-drag.dx-a.x)/a.w,0,1);
      draft[k]={...draft[k],x:c.leftHanded?1-x:x,y:clamp((e.clientY-drag.dy-a.y)/a.h,0,1)};
      draw();
    };
    el.onlostpointercapture=e=>{if(drag?.id===e.pointerId){drag=undefined;draw();}};
    el.onclick=()=>{selected=k;draw();};
  }
  choose.onchange=()=>{selected=choose.value as Key;draw();};
  size.oninput=()=>{draft[selected]={...draft[selected],scale:Number(size.value)/100};draw();};
  hide.onclick=()=>{if(selected!=='pause'){draft[selected]={...draft[selected],hidden:!draft[selected]?.hidden};draw();}};
  panel.querySelector<HTMLButtonElement>('[data-default]')!.onclick=()=>{delete draft[selected];draw();};
  panel.querySelector<HTMLButtonElement>('[data-reset]')!.onclick=()=>{draft={};draw();};
  panel.querySelector<HTMLButtonElement>('[data-dock]')!.onclick=()=>panel.classList.toggle('dock-bottom');
  panel.querySelector<HTMLButtonElement>('[data-save]')!.onclick=()=>{c.touchLayout=draft;commit();panel.close();};
  panel.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick=()=>panel.close();
  const keydown=(e:KeyboardEvent)=>{e.stopImmediatePropagation();if(e.key==='Escape'){e.preventDefault();panel.close();}};
  window.addEventListener('keydown',keydown,true);
  window.addEventListener('resize',draw);
  panel.onclose=()=>{window.removeEventListener('keydown',keydown,true);window.removeEventListener('resize',draw);panel.remove();};
  document.body.append(panel);panel.showModal();draw();
}
