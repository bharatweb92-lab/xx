import type {Application} from 'express';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {roomIdForCode} from './networking/RoomRegistry.js';
type User={name:string;friends:string[];requests:string[];blocked:string[]};
export function social(app:Application){
 const path=process.env.BELL_FRIENDS_FILE||'.bell-friends.json';
 const users:Record<string,User>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
 const live=new Map<string,{at:number;status:string}>();
 const invites=new Map<string,{from:string;code:string;expires:number}>();
 const limits=new Map<string,{at:number;n:number}>();
 function save(){writeFileSync(path+'.tmp',JSON.stringify(users),{mode:0o600});renameSync(path+'.tmp',path);}
 app.post('/api/friends',(req,res)=>{
  res.set('Cache-Control','no-store');
  const body=req.body||{},now=Date.now(),token=body.token;
  const fail=(error:string)=>res.status(400).json({error});
  if(typeof token!=='string'||!/^([a-f0-9]{64})$/.test(token))return fail('Invalid profile');
  const ip=req.ip||'local';let rate=limits.get(ip);
  if(!rate||now-rate.at>60000){rate={at:now,n:0};limits.set(ip,rate);}
  if(++rate.n>400)return fail('Try again shortly');
  const id=createHash('sha256').update(token).digest('hex').slice(0,12).toUpperCase();
  const name=String(body.name||'Student').replace(/[^a-zA-Z0-9 _-]/g,'').trim().slice(0,18)||'Student';
  let changed=!users[id]||users[id].name!==name;
  const u=users[id]??={name,friends:[],requests:[],blocked:[]};u.name=name;
  live.set(id,{at:now,status:['Lobby','Playing'].includes(body.status)?body.status:'Online'});
  const action=body.action,to=String(body.to||'').toUpperCase();
  if(action==='dismiss')invites.delete(id);
  else if(action&&action!=='sync'){
   const v=/^[0-9A-F]{12}$/.test(to)?users[to]:undefined;
   if(!v||to===id)return fail('Check friend code');
   const remove=(list:string[],key:string)=>{const i=list.indexOf(key);if(i>=0)list.splice(i,1)};
   if(action==='unblock')remove(u.blocked,to);
   else if(action==='block'||action==='remove'){
    remove(u.friends,to);remove(v.friends,id);remove(u.requests,to);remove(v.requests,id);
    if(action==='block'&&!u.blocked.includes(to))u.blocked.push(to);
    if(invites.get(id)?.from===to)invites.delete(id);
    if(invites.get(to)?.from===id)invites.delete(to);
   }else if(u.blocked.includes(to)||v.blocked.includes(id))return fail('Unavailable');
   else if(action==='request'){
    if(u.friends.includes(to)||v.requests.includes(id))return fail('Already added or pending');
    if(v.requests.length>=50)return fail('Inbox full');
    v.requests.push(id);
   }else if(action==='accept'&&u.requests.includes(to)){
    remove(u.requests,to);remove(v.requests,id);u.friends.push(to);v.friends.push(id);
   }else if(action==='decline')remove(u.requests,to);
   else if(action==='invite'&&u.friends.includes(to)){
    if(!/^\d{6}$/.test(body.code)||!roomIdForCode(body.code))return fail('Lobby unavailable');
    const last=invites.get(to);
    if(last&&last.expires>now+80000)return fail('Invite already sent');
    invites.set(to,{from:id,code:body.code,expires:now+90000});
   }else return fail('Request unavailable');
   changed=changed||action!=='invite';
  }
  if(changed)save();
  const card=(key:string)=>({id:key,name:users[key].name});
  const invite=invites.get(id);
  res.json({id,requests:u.requests.map(card),blocked:u.blocked.map(card),friends:u.friends.map(key=>{
   const last=live.get(key);return {...card(key),status:last&&now-last.at<30000?last.status:'Offline'};
  }),invite:invite&&invite.expires>now&&u.friends.includes(invite.from)&&roomIdForCode(invite.code)?{...invite,name:users[invite.from].name}:null});
 });
}
