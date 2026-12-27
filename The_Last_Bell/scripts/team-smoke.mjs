import {Client} from '@colyseus/sdk'
import assert from 'node:assert/strict'
const wait=async f=>{for(let i=0;i<350;i++){if(f())return;await new Promise(r=>setTimeout(r,60))}throw Error('Timed out')};
const address=process.env.TEST_SERVER ?? 'ws://localhost:2567'
for(let count of [4,6]){
const a=await new Client(address).create('the-last-bell-private',{name:'Host',maxPlayers:count})
a.onMessage('*',()=>{})
await wait(()=>a.state.code)
let rooms=[a]
for(let i=1;i<count;i++){
 const r=await new Client(address).joinById(a.roomId,{name:'Survivor'+i})
 r.onMessage('*',()=>{})
 rooms.push(r)
}
await wait(()=>rooms.every(r=>r.state.players?.size===count))
for(let p of rooms)p.send('ready',{ready:true})
await wait(()=>Array.from(a.state.players.values()).every(p=>p.ready))
a.send('start')
await wait(()=>rooms.every(r=>r.state.matchState===3))
for(let p of rooms){
 assert.equal(p.state.seed,a.state.seed)
 assert.equal(p.state.doors.size,44)
 let items=[...p.state.items.values()]
 assert.equal(items.filter(i=>i.type===0).length,3)
 assert.equal(items.filter(i=>i.type===7).length,1)
 assert(items.every(i=>p.state.activeLevels.split(',').includes(i.level)))
}
await new Promise(r=>setTimeout(r,4100))
for(const r of rooms) for(const p of r.state.players.values()){assert.equal(p.level,"ground");assert.equal(p.y,0)}
const initial=rooms.map(r=>r.state.players.get(r.sessionId).z)
for(let i=0;i<24;i++){
 for(let r of rooms)r.send('input',{mx:0,mz:1,yaw:0,pitch:0,sprint:false,crouch:false,flashlight:true,flashMode:1})
 await new Promise(r=>setTimeout(r,70))
}
await wait(()=>rooms.every(r=>rooms.every((peer,i)=>{let p=r.state.players.get(peer.sessionId);return p.flashlightOn && Math.abs(p.z-initial[i])>.2})))
console.log('Everyone sees movement and light',count)
console.log('PASS standalone',count,a.state.playArea,a.state.activeLevels)
await Promise.all(rooms.map(r=>r.leave()))
}
