// 16 kHz mono, 40 ms signed PCM. Never monitor the local mic.
class BellRadio extends AudioWorkletProcessor {
 constructor(){
  super();this.on=false;this.port.onmessage=e=>{
   this.on=e.data;this.phase=0;this.buf=new Int16Array(640);this.i=0;this.sum=0;this.n=0;this.env=0;this.gain=0;
  }
 }
 process(inputs){
  if(this.on)for(const a of inputs[0]?.[0]??[]){
   this.sum+=a;this.n++;this.phase+=16000;
   if(this.phase>=sampleRate){
    this.phase-=sampleRate;
    const x=this.sum/this.n;this.sum=this.n=0;
    this.env=Math.max(Math.abs(x),this.env*.9993);
    const target=Math.min(1,Math.max(0,(this.env-.002)/.009));
    this.gain+=(target-this.gain)*(target>this.gain?.04:.002);
    this.buf[this.i++]=Math.round(32767*Math.tanh(x*this.gain*1.35));
    if(this.i===640){this.port.postMessage(new Uint8Array(this.buf.buffer));this.i=0}
   }
  }
  return true;
 }
}
registerProcessor('bell-radio',BellRadio);
