import {serverEndpoint, type NetClient} from '../multiplayer/NetClient.js';
import {Radio} from './Radio.js';
import type {AudioSettings} from '../../../shared/configuration.js';
type Card={id:string;name:string;status?:string};
type List={id:string;friends:Card[];requests:Card[];blocked:Card[];invite?:{code:string;name:string}};
export class Friends{
 private token='';
 private notice=document.createElement('aside');
 private filter=document.createElement('input');
 private pending=false;
 private previous='';
 private open(){if(!this.dialog.open)this.dialog.showModal();this.notice.hidden=true;if(this.data)this.render();void this.sync()}
 private acceptInvite(code:string){
  if(this.mode()==='lobby'&&!confirm('Leave this lobby and join your friend?'))return;
  if(this.dialog.open)this.dialog.close();
  this.notice.hidden=true;this.join(code);void this.sync('dismiss');
 }
 private showNotice(){
  const d=this.data,card=this.notice;
  if(!d||this.dialog.open||!['menu','lobby'].includes(this.mode())){card.hidden=true;return}
  const invite=d.invite,request=d.requests[0];
  if(!invite&&!request){card.hidden=true;this.previous='';return}
  const key=this.mode()+(invite?.code??request.id);
  if(this.previous===key){card.hidden=false;return}
  this.previous=key;card.replaceChildren();card.hidden=false;
  const text=document.createElement('strong');
  text.textContent=invite?invite.name+' invited you · Squad lobby':request.name+' sent a friend request';
  card.append(text);
  if(invite&&this.mode()==='menu')card.append(this.button('Join',()=>{card.hidden=true;this.join(invite.code);void this.sync('dismiss')}));
  else if(!invite)card.append(this.button('Accept',()=>void this.sync('accept',request.id)));
  else card.append(this.button('Switch lobby',()=>this.acceptInvite(invite.code)));
  card.append(this.button(invite?'Dismiss':'Decline',()=>void this.sync(invite?'dismiss':'decline',invite?'':request.id)));
 }

 private dialog=document.createElement('dialog');
 private list=document.createElement('div');
 private code=document.createElement('code');
 private input=document.createElement('input');
 private message=document.createElement('p');
 private radio?:Radio;
 private serial=0;
 private data?:List;
 constructor(private net:NetClient,private audio:AudioSettings,private mode:()=>string,private name:()=>string,private join:(code:string)=>void,private create:()=>void,private toast:(s:string)=>void){
  const d=this.dialog;d.className='service-panel friends-panel';document.body.append(d);
  this.notice.className='squad-notice';this.notice.hidden=true;document.body.append(this.notice);
  const title=document.createElement('h2');title.textContent='Friends';
  this.filter.placeholder='Search friends';this.filter.type='search';this.filter.oninput=()=>this.render();
  d.onclose=()=>this.showNotice();
  d.onclick=e=>{if(e.target===d&&e.clientX>d.getBoundingClientRect().right)d.close()};
  let startX=0,startY=0;
  d.ontouchstart=e=>{startX=e.touches[0].clientX;startY=e.touches[0].clientY};
  d.ontouchend=e=>{const t=e.changedTouches[0];if(startX-t.clientX>80&&Math.abs(startY-t.clientY)<45)d.close()};
  this.input.placeholder='Friend code';this.input.maxLength=12;this.input.autocomplete='off';
  d.append(title,this.code,this.button('Copy code',async()=>{try{await navigator.clipboard.writeText(this.code.textContent||'');this.message.textContent='Copied'}catch{this.message.textContent='Select your code to copy it'}}),
   document.createElement('hr'),this.input,this.button('Add friend',()=>void this.sync('request',this.input.value.trim())),this.message,this.filter,this.list);d.prepend(this.button('Close',()=>d.close()));
  for(const b of document.querySelectorAll<HTMLButtonElement>('.friend-open'))b.onclick=()=>this.open();
  const voice=document.querySelector<HTMLButtonElement>('#lobby-voice')!;
  voice.onclick=()=>{if(this.mode()!=='lobby'||this.net.state?.practice)return;
   this.radio??=new Radio(this.net,this.audio,this.toast,true);this.radio.toggle()};
  setInterval(()=>{voice.hidden=!!this.net.state?.practice;if(this.mode()!=='lobby'&&this.radio)this.leaveVoice();this.showNotice()},300);
  setInterval(()=>{if(this.token&&!document.hidden&&!this.pending)void this.sync()},3000);
  try{this.token=localStorage.getItem('bell.friend.key')||''}catch{}
  if(this.token)void this.sync();
 }
 leaveVoice(){this.radio?.dispose();this.radio=undefined;if(this.dialog.open)this.dialog.close()}
 takeVoice(){const r=this.radio;this.radio=undefined;this.dialog.close();return r}
 private button(label:string,fn:()=>void){const b=document.createElement('button');b.textContent=label;b.onclick=fn;return b}
 private async sync(action='sync',to=''){
  this.pending=true;const seq=++this.serial;
  try{
   if(!this.token){this.token=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');localStorage.setItem('bell.friend.key',this.token)}
   const mode=this.mode();
   const res=await fetch(serverEndpoint().http+'/api/friends',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:this.token,name:this.name(),action,to,status:mode==='lobby'?'Lobby':mode==='game'?'Playing':'Online',code:this.net.state?.code})});
   const data=await res.json();if(seq!==this.serial)return;
   if(!res.ok){this.message.textContent=data.error;return}
   this.data=data;this.code.textContent=data.id;this.showNotice();
   if(action!=='sync')this.message.textContent=action==='request'?'Request sent':action==='invite'?'Invite sent':'';
   const n=data.requests.length+Number(!!data.invite);
   document.querySelectorAll<HTMLButtonElement>('.friend-open').forEach(b=>{
   const label=b.classList.contains('lobby-invite-button')?'INVITE FRIENDS':'FRIENDS';
   b.textContent=n?label+' ('+n+')':label;
  });
   if(this.dialog.open)this.render();
  }catch{this.message.textContent='Friends unavailable. Check connection and browser storage.'}finally{if(seq===this.serial)this.pending=false}
 }
 private render(){
  if(!this.data)return;const d=this.data;const scroll=this.dialog.scrollTop;this.list.replaceChildren();
  const row=(text:string,...buttons:HTMLButtonElement[])=>{const r=document.createElement('div');r.className='friend-row';const s=document.createElement('span');s.textContent=text;r.append(s,...buttons);this.list.append(r)};
  const act=(label:string,action:string,id:string)=>this.button(label,()=>void this.sync(action,id));
  if(d.invite){const code=d.invite.code;row(d.invite.name+' · Squad lobby',this.button(this.mode()==='menu'?'Join':'Switch lobby',()=>this.acceptInvite(code)),act('Dismiss','dismiss',''))}
  for(const p of d.requests)row(p.name+' · '+p.id,act('Accept','accept',p.id),act('Decline','decline',p.id),act('Block','block',p.id));
  if(this.mode()==='menu')row('Squad lobby',this.button('Create lobby',()=>{this.dialog.close();this.create()}));
  if(!d.friends.length)row('Share your code with a friend to get started.');
  for(const p of [...d.friends].sort((a,b)=>Number(a.status==='Offline')-Number(b.status==='Offline')||a.name.localeCompare(b.name))){
   if(!(p.name+' '+p.id).toLowerCase().includes(this.filter.value.trim().toLowerCase()))continue;
   const buttons=[act('Remove','remove',p.id),act('Block','block',p.id)];
   if(this.mode()==='lobby'&&!this.net.state?.practice&&p.status!=='Offline')buttons.unshift(act('Invite','invite',p.id));
   row(p.name+' · '+p.status,...buttons);
  }
  for(const p of d.blocked)row(p.name,act('Unblock','unblock',p.id));this.dialog.scrollTop=scroll;
 }
}
