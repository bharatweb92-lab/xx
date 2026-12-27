import type {NetClient} from '../multiplayer/NetClient.js';
import type {AudioSettings} from '../../../shared/configuration.js';

export class Radio {
  private ctx?:AudioContext;
  private output?:DynamicsCompressorNode;
  private activeSources=new Map<string,Set<AudioBufferSourceNode>>();
  private silence(id:string){
    for(const src of this.activeSources.get(id)??[])try{src.stop()}catch{}
    this.activeSources.delete(id);this.cursor.delete(id);
  }
  private mic?:MediaStream;
  private work?:AudioWorkletNode;
  private muted=new Set<string>();
  private cursor=new Map<string,number>();
  private talking=false;
  private team=true;
  private channel=document.createElement('button');
  private speaker=document.createElement('span');
  private speakingUntil=0;
  private timer=0;
  private label(){
    this.channel.textContent=this.lobby?'Lobby ▾':this.team?'Team ▾':'Near ▾';
    this.hold.textContent=this.busy&&!this.ctx?'Allow…':this.talking?'● LIVE':this.ctx?'Muted':'Mic off';
    this.hold.setAttribute('aria-pressed',String(this.talking));
  }
  enterGame(){
    this.lobby=false;this.screen.close();
    if(this.ctx)this.net.send('radio',{join:true});
    this.label();
  }
  toggle(){
    if(this.ctx)this.press(!this.talking);
    else if(!this.busy)void this.enable();
  }
  private busy=false;
  private hold=document.createElement('button');
  private screen=document.createElement('dialog');
  private status=document.createElement('p');
  private listeners=new AbortController();
  constructor(private net:NetClient,private settings:AudioSettings,private notify:(s:string)=>void,private lobby=false){
    this.hold.className='talk-key';this.channel.className='talk-key voice-mode';
    this.speaker.className='voice-speaker';
    this.screen.className='service-panel';
    this.label();
    document.body.append(this.screen,this.hold,this.channel,this.speaker);
    const opt={signal:this.listeners.signal};
    this.hold.onclick=()=>this.toggle();
    this.channel.onclick=()=>{document.exitPointerLock?.();this.menu()};
    this.hold.setAttribute('aria-label','Toggle microphone');
    window.addEventListener('keydown',e=>{if(e.code==='KeyV'&&!e.repeat&&!(e.target instanceof HTMLInputElement)&&!document.querySelector('dialog[open]'))this.toggle()},opt);
    window.addEventListener('blur',()=>{if(this.talking)this.press(false)},opt);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.press(false)},opt);
    this.timer=window.setInterval(()=>{if(performance.now()>this.speakingUntil&&this.speaker.textContent)this.speaker.textContent=''},300);
    net.radio=(m)=>{
      if(m.report){this.notify(m.report);return;}
      const ctx=this.ctx;
      if(!ctx||this.settings.muted||this.muted.has(m.from)||typeof m.frame!=='string'||m.frame.length!==1708||!this.output)return;
      const bytes=atob(m.frame);
      const buf=ctx.createBuffer(1,640,16000),a=buf.getChannelData(0);
      for(let i=0;i<a.length;i++)a[i]=((bytes.charCodeAt(i*2)|(bytes.charCodeAt(i*2+1)<<8))<<16>>16)/32768;
      if(a.some(v=>Math.abs(v)>.017)){
        this.speakingUntil=performance.now()+450;
        const name=this.net.state?.players.get(m.from)?.name;
        if(name&&this.speaker.textContent!==name)this.speaker.textContent=name;
      }
      const src=ctx.createBufferSource(),gain=ctx.createGain();
      gain.gain.value=this.settings.master*Math.min(.7,m.volume);
      src.buffer=buf;src.connect(gain).connect(this.output);
      const last=this.cursor.get(m.from)??0;
      const t=last>ctx.currentTime+.005?last:ctx.currentTime+.078;
      if(t-ctx.currentTime>.45)return;
      const queue=this.activeSources.get(m.from)??new Set<AudioBufferSourceNode>();
      this.activeSources.set(m.from,queue);queue.add(src);src.onended=()=>queue.delete(src);
      this.cursor.set(m.from,t+buf.duration);src.start(t);
    };
  }
  private press(on:boolean){
    if(on&&this.ctx?.state!=='running')void this.ctx?.resume().catch(()=>this.notify('Tap Voice and rejoin'));
    this.talking=!!this.work&&on;
    this.work?.port.postMessage(this.talking);
    if(this.mic)for(const tr of this.mic.getTracks())tr.enabled=this.talking;
    this.label();
    this.hold.style.background=this.talking?'#982d27':'#141c22';
  }
  private async enable(){
    if(this.busy)return;
    if(!isSecureContext){this.notify("Voice needs HTTPS");this.status.textContent='Microphone requires HTTPS. Open the secure game link in your browser.';return}
    if(!navigator.mediaDevices?.getUserMedia){this.notify("Use a browser with microphone access");this.status.textContent='Open the game directly in Chrome or Safari to enable the microphone.';return}
    this.busy=true;this.label();this.status.textContent='Allow microphone access in your browser…';
    let ctx:AudioContext|undefined,stream:MediaStream|undefined;
    try{
      ctx=new AudioContext({latencyHint:'interactive'});
      const resume=ctx.resume();void resume.catch(()=>{});
      stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:{ideal:1},echoCancellation:{ideal:true},noiseSuppression:{ideal:true},autoGainControl:{ideal:false}}});
      if(this.listeners.signal.aborted||document.hidden)throw Error('Cancelled');
      if(!ctx.audioWorklet)throw Error('Audio processing needs a modern browser.');
      await Promise.all([resume,ctx.audioWorklet.addModule('/radio-worklet.js?v=36')]);
      if(this.listeners.signal.aborted||document.hidden)throw Error('Cancelled');
      this.mic=stream;this.ctx=ctx;
      const work=this.work=new AudioWorkletNode(ctx,'bell-radio');
      work.port.onmessage=e=>{if(this.talking)this.net.send('radio',{team:this.team,frame:btoa(String.fromCharCode(...e.data))})};
      const hp=ctx.createBiquadFilter(),lp=ctx.createBiquadFilter();
      hp.type='highpass';hp.frequency.value=110;lp.type='lowpass';lp.frequency.value=6700;
      const silent=ctx.createGain();silent.gain.value=0;
      ctx.createMediaStreamSource(stream).connect(hp).connect(lp).connect(work).connect(silent).connect(ctx.destination);
      this.output=ctx.createDynamicsCompressor();this.output.threshold.value=-12;this.output.ratio.value=6;this.output.connect(ctx.destination);
      stream.getAudioTracks()[0].onended=()=>{this.disable();this.notify('Microphone disconnected. Rejoin voice.')};
      this.net.send('radio',{join:true});this.press(true);this.screen.close();
    }catch(err){
      stream?.getTracks().forEach(t=>t.stop());this.disable();if(ctx&&ctx.state!=='closed')void ctx.close();
      const name=(err as Error).name;
      this.status.textContent=name==='NotAllowedError'?'Microphone blocked. Check site permissions and your browser’s microphone permission in phone settings.':
       name==='NotFoundError'?'No microphone detected. Connect a microphone and retry.':
       name==='NotReadableError'?'Microphone busy. Close other audio apps and retry.':'Voice could not start. Reload in Chrome or Safari and retry.';
          if(!this.listeners.signal.aborted)this.notify(this.status.textContent);
    }finally{this.busy=false;this.label();}
  }
  private disable(){
    this.press(false);
    for(const id of this.activeSources.keys())this.silence(id);
    this.output=undefined;
    if(this.ctx)this.net.send('radio',{join:false});
    this.mic?.getTracks().forEach(t=>t.stop());this.mic=undefined;
    this.work?.disconnect();this.work=undefined;
    if(this.ctx)void this.ctx.close();this.ctx=undefined;this.label();this.cursor.clear();
  }
  menu(){
    this.press(false);
    const d=this.screen;d.replaceChildren(this.status);
    const button=(label:string,run:()=>void)=>{const b=document.createElement('button');b.textContent=label;b.onclick=run;d.append(b);};
    this.status.textContent=this.lobby?'Lobby voice · tap mic to speak':'Choose who hears you · mic muted';
    if(!this.lobby){
      button((this.team?'✓ ':'')+'Team',()=>{this.team=true;this.label();d.close()});
      button((this.team?'':'✓ ')+'Nearby · 14 m',()=>{this.team=false;this.label();d.close()});
    }
    button(this.ctx?'Leave voice':'Enable microphone',()=>{if(this.ctx){this.disable();d.close()}else void this.enable()});
    this.net.state?.players.forEach((p,id)=>{
      if(id===this.net.sessionId)return;
      const row=document.createElement('p');row.textContent=p.name;d.append(row);
      button(this.muted.has(id)?'Unmute':'Mute',()=>{if(this.muted.has(id))this.muted.delete(id);else {this.muted.add(id);this.silence(id)}this.menu()});
      button('Report to host',()=>{this.muted.add(id);this.silence(id);this.net.send('radio',{report:id});this.menu();this.status.textContent='Muted · report requested'});
    });
    button('Back',()=>d.close());
    if(!d.open)d.showModal();
  }
  dispose(){
    clearInterval(this.timer);this.speaker.remove();this.channel.remove();this.listeners.abort();this.disable();this.net.radio=undefined;this.screen.close();this.screen.remove();this.hold.remove();
  }
}
