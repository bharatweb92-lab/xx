// Exercise room-local consent and distance filtering with silent PCM.
import {Client} from '@colyseus/sdk'
import assert from 'node:assert/strict'
const wait=async f=>{for(let i=0;i<320;i++){if(f())return;await new Promise(r=>setTimeout(r,60))}throw Error('Timed out')}
const addr=process.env.TEST_SERVER??'ws://localhost:2567'
const host=await new Client(addr).create('the-last-bell-private',{name:'A',maxPlayers:6})
const rooms=[host],frames=new Map()
try{
 host.onMessage('*',()=>{})
 for(let i=1;i<6;i++){
  const r=await new Client(addr).joinById(host.roomId,{name:'Test'+i})
  r.onMessage('*',()=>{});rooms.push(r)
 }
 for(const r of rooms){
  r.onMessage('radio',m=>frames.set(r.sessionId,m))
  r.send('ready',{ready:true})
 }
 await wait(()=>host.state.players.size===6&&Array.from(host.state.players.values()).every(p=>p.ready))
 for(const r of rooms.slice(0,2))r.send('radio',{join:true});
 await new Promise(r=>setTimeout(r,250));
 host.send('radio',{frame:Buffer.alloc(1280,0).toString('base64')});
 await wait(()=>frames.has(rooms[1].sessionId));assert.equal(frames.size,1);frames.clear();console.log('PASS lobby voice consent');
 host.send('start')
 await wait(()=>rooms.every(r=>r.state.matchState===3))
 const player=r=>host.state.players.get(r.sessionId)
 const sender=rooms.find(r=>player(r).x===-10)
 const near=rooms.find(r=>player(r).x===-5)
 const far=rooms.find(r=>player(r).x===10)
 const silent=Buffer.alloc(1280,0).toString('base64')
 for(const r of [sender,near,far])r.send('radio',{join:true})
 await new Promise(r=>setTimeout(r,300))
 for(let i=0;i<10&&!frames.has(near.sessionId);i++){
  sender.send('radio',{frame:silent})
  await new Promise(r=>setTimeout(r,200))
 }
 assert.ok(frames.has(near.sessionId))
 assert.equal(frames.size,1)
 assert.equal(frames.get(near.sessionId).frame,silent)
 assert.equal(frames.get(near.sessionId).from,sender.sessionId)
 frames.clear()
 near.send('radio',{join:false})
 await new Promise(r=>setTimeout(r,250))
 sender.send('radio',{frame:silent})
 await new Promise(r=>setTimeout(r,300))
 assert.equal(frames.size,0)
 sender.send("radio",{frame:silent,team:true});await wait(()=>frames.has(far.sessionId));assert.equal(frames.size,1);assert.equal(frames.get(far.sessionId).volume,1);console.log("PASS whole-team voice across campus with opt-out")
 console.log('PASS voice opt-in, attribution, distance and opt-out')
}finally{await Promise.all(rooms.map(r=>r.leave()))}
