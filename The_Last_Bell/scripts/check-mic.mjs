import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
for(const sampleRate of [44100,48000]){
 let Processor;
 const packets=[];
 vm.runInNewContext(readFileSync('client/public/radio-worklet.js','utf8'),{
  sampleRate,AudioWorkletProcessor:class{port={postMessage:b=>packets.push(new Uint8Array(b))}},
  registerProcessor:(_,p)=>Processor=p});
 const mic=new Processor();
 const input=amp=>mic.process([[Float32Array.from({length:sampleRate},(_,i)=>amp*Math.sin(i*2*Math.PI*440/sampleRate))]]);
 input(.5);assert.equal(packets.length,0);
 mic.port.onmessage({data:true});input(.001);
 assert.equal(packets.length,25);assert.ok(packets.every(p=>p.every(b=>b===0)));
 packets.length=0;input(.18);assert.equal(packets.length,25);
 assert.ok(packets.every(p=>p.length===1280&&p.some(b=>b>0)));
 mic.port.onmessage({data:false});input(.5);assert.equal(packets.length,25);
 console.log('PASS muted capture, low-level noise gate, 40 ms speech frames',sampleRate);
}
