import {buildColliders3,hasLineOfSight3,type Box3} from '../../../shared/physics3.js';
import type {LevelId} from '../../../shared/levels.js';
import {cuts} from './Cuts.js';
import {visible as campusLOS} from '../../../shared/campus.js';
// Local field recordings, cut into compact banks. Loading begins on the first
// gesture and never blocks simulation or microphone permission.
import type { AudioSettings } from '../../../shared/configuration.js';
import { STATIC_COLLIDERS } from '../../../shared/map.js';
import { hasLineOfSight } from '../../../shared/physics.js';

export type SoundName =
  | 'glimpse' | 'blast' | 'rattle' | 'raggedBreath' | 'metalDrag'
  | 'chainFall' | 'gateMotor'
  | 'bell'
  | 'footstep'
  | 'ghostStep'
  | 'doorCreak'
  | 'doorSlam'
  | 'pickup'
  | 'drop'
  | 'fuse'
  | 'generatorStart'
  | 'heartbeat'
  | 'chaseSting'
  | 'jumpscare'
  | 'thunder'
  | 'creak'
  | 'whisper'
  | 'powerDown'
  | 'powerUp'
  | 'revive'
  | 'downed'
  | 'escape'
  | 'scribble'
  | 'knock'
  | 'uiClick';

export interface SubtitleCue {
  label: string;
  /** Direction relative to the listener: -1 left … 1 right, 0 centre. */
  dir: number;
}

interface Voice {
  gain: GainNode;
  panner: PannerNode | null;
  endsAt: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  wardBlast(own:boolean,hit:boolean){
    this.play('blast',{volume:own?1:.38,subtitle:false});
    if(hit)this.play('chaseSting',{delay:.13,volume:.45,subtitle:false});
  }
  private master!: GainNode;
  private musicBus!: GainNode;
  private effectsBus!: GainNode;
  private ambienceBus!: GainNode;
  private jumpscareBus!: GainNode;
  private commBus!: GainNode;
  private settings: AudioSettings;
  /** Mirrors accessibility.subtitles (set by the app). */
  subtitlesEnabled = true;
  private acousticKey="";
  private acousticBoxes:Box3[]=[];
  setDoorAcoustics(levels:readonly LevelId[],doors:Iterable<[string,{open:boolean}]>){
    const open:Record<string,boolean>={};let key=levels.join(",");
    for(const [id,d] of doors){open[id]=d.open;key+=id+Number(d.open);}
    if(key===this.acousticKey)return;
    this.acousticKey=key;this.acousticBoxes=buildColliders3([...levels],open);
  }
  private listenerPos = { x: 0, y: 1.6, z: 0 };
  private listenerYaw = 0;
  private banks=new Map<string,AudioBuffer>();
  private last=new Map<string,number>();
  private lastAt=new Map<SoundName,number>();
  private campus=false;
  private outdoors=false;
  private powered=false;
  private generator?:{x:number;z:number};
  private rainGain?:GainNode;
  private rain=0;
  setLocation(campus:boolean,outdoors:boolean,rain=0){
    this.campus=campus;
    if(this.outdoors===outdoors&&this.rain===rain)return;
    this.rain=rain;
    this.outdoors=outdoors;this.mixWeather();
  }
  private voices: Voice[] = [];
  private ambienceNodes: AudioNode[] = [];

  private windGain: GainNode | null = null;
  private heartbeatTimer = 0;
  private heartbeatRate = 0; // 0 = off, 1 = calm … 2 = racing
  private creakTimer = 6;
  private genLoop: { noise: AudioBufferSourceNode; gain: GainNode; panner: PannerNode } | null = null;
  private score?:{source:AudioBufferSourceNode;gain:GainNode;amount:number};
  private duckUntil=0;
  private silentSince=-1;
  private started = false;
  setPursuit(pressure:number,reduced=false){
    const c=this.ctx,loop=this.banks.get('pursuit');
    if(!c||!loop)return;
    const amount=this.settings.muted||!this.settings.music?0:Math.round(Math.max(0,Math.min(1,pressure))*16)/16;
    if(!amount){
      if(!this.score)return;
      if(this.silentSince<0)this.silentSince=c.currentTime;
      if(c.currentTime-this.silentSince>3){this.stopPursuit();return}
    }else this.silentSince=-1;
    if(!this.score){
      const source=c.createBufferSource(),gain=c.createGain();
      source.buffer=loop;source.loop=true;
      gain.gain.value=0;source.connect(gain).connect(this.musicBus);
      source.start();this.score={source,gain,amount:-1};
    }
    const score=this.score,now=c.currentTime;
    const goal=amount*(reduced?.34:1)*(now<this.duckUntil?.14:1);
    if(goal===score.amount)return;
    score.gain.gain.setTargetAtTime(goal*.84,now,now<this.duckUntil?.035:.23);
    score.source.playbackRate.setTargetAtTime(.74+.32*amount,now,.38);
    score.amount=goal;
  }
  stopPursuit(){
    const c=this.ctx,s=this.score;
    if(!s||!c)return;
    this.score=undefined;
    s.gain.gain.setTargetAtTime(0,c.currentTime,.14);
    s.source.stop(c.currentTime+.75);
    s.source.onended=()=>s.gain.disconnect();
  }
  private _onSubtitle: ((cue: SubtitleCue) => void) | null = null;

  constructor(settings: AudioSettings) {
    this.settings = settings;
  }

  get onSubtitle(): ((cue: SubtitleCue) => void) | null {
    return this._onSubtitle;
  }
  set onSubtitle(cb: ((cue: SubtitleCue) => void) | null) {
    this._onSubtitle = cb;
  }

  /** Must be called from a user gesture (button tap/click). */
  init(): void {
    if (this.started) return;
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
    } catch {
      return; // Web Audio unavailable — game stays playable, silent.
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    const limiter=ctx.createDynamicsCompressor();
    limiter.threshold.value=-9;limiter.knee.value=8;limiter.ratio.value=10;
    limiter.attack.value=.004;limiter.release.value=.16;
    this.master.connect(limiter).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.effectsBus = ctx.createGain();
    this.ambienceBus = ctx.createGain();
    this.jumpscareBus = ctx.createGain();
    this.commBus = ctx.createGain();
    for (const b of [this.musicBus, this.effectsBus, this.ambienceBus, this.jumpscareBus, this.commBus]) {
      b.connect(this.master);
    }
    this.applySettings(this.settings);

    for(const id of ['steps','strikes','apparition','building','pursuit','rain','wind','diesel'])void this.load(id,ctx);
    this.started = true;
  }

  get available(): boolean {
    return this.ctx !== null;
  }

  applySettings(s: AudioSettings): void {
    this.settings = s;
    if (!this.ctx) return;
    const m = s.muted ? 0 : s.master;
    this.master.gain.value = m;
    this.musicBus.gain.value = s.music;
    this.effectsBus.gain.value = s.effects;
    this.ambienceBus.gain.value = s.ambience;
    this.jumpscareBus.gain.value = s.effects; // scaled again per-sting by intensity
    this.commBus.gain.value = s.communication;
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  suspend(): void {
    if (this.ctx?.state === 'running') void this.ctx.suspend();
  }

  setListener(x: number, y: number, z: number, yaw: number): void {
    this.listenerPos = { x, y, z };
    this.listenerYaw = yaw;
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = x;
      l.positionY.value = y;
      l.positionZ.value = z;
      l.forwardX.value = -Math.sin(yaw);
      l.forwardY.value = 0;
      l.forwardZ.value = -Math.cos(yaw);
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      // Legacy API (older Safari).
      (l as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z);
      (l as unknown as { setOrientation(a: number, b: number, c: number, d: number, e: number, f: number): void }).setOrientation(
        -Math.sin(yaw), 0, -Math.cos(yaw), 0, 1, 0,
      );
    }
  }

  // ------------------------------------------------------------------
  // Ambience beds
  // ------------------------------------------------------------------

  private async load(id:string,c:AudioContext){
    for(let attempt=0;attempt<2&&this.ctx===c;attempt++){
      try{
        const res=await fetch('/foley/'+id+'.mp3');
        if(!res.ok)throw Error(String(res.status));
        const b=await c.decodeAudioData(await res.arrayBuffer());
        if(this.ctx!==c)return;
        this.banks.set(id,b);
        if(id==='wind'||id==='rain'){
          const loop=c.createBufferSource(),gain=c.createGain();
          loop.buffer=b;loop.loop=true;gain.gain.value=0;
          loop.connect(gain).connect(this.ambienceBus);
          if(id==='rain')this.rainGain=gain;else this.windGain=gain;
          loop.start(0,Math.random()*b.duration);
          this.ambienceNodes.push(loop);this.mixWeather();
        }else if(id==='diesel'&&this.generator)this.setGeneratorRunning(true,this.generator.x,this.generator.z);
        return;
      }catch(e){
        if(attempt)console.warn('Could not decode recording bank',id,e);
        else await new Promise(r=>setTimeout(r,850));
      }
    }
  }

  private mixWeather(){
    if(!this.ctx)return;
    const t=this.ctx.currentTime;
    this.rainGain?.gain.setTargetAtTime(this.rain*(this.outdoors?.235:this.powered?.068:.102),t,.85);
    this.windGain?.gain.setTargetAtTime(this.outdoors?.16:this.powered?.05:.091,t,1.25);
  }

  setPowerHum(powerOn:boolean){this.powered=powerOn;this.mixWeather()}

  private rotor?:{node:AudioBufferSourceNode;gain:GainNode};
  rescueSound(strength:number){
    const c=this.ctx;
    if(!c)return;
    if(strength<=0){
      if(this.rotor){
        const {node,gain}=this.rotor;
        gain.gain.setTargetAtTime(0,c.currentTime,.09);
        node.stop(c.currentTime+.6);node.onended=()=>gain.disconnect();this.rotor=undefined;
      }
      return;
    }
    if(!this.rotor){
      const buffer=this.banks.get('diesel');
      if(!buffer)return;
      const node=c.createBufferSource(),gain=c.createGain();
      node.buffer=buffer;node.loop=true;node.playbackRate.value=1.34;
      gain.gain.value=0;node.connect(gain).connect(this.ambienceBus);node.start();this.rotor={node,gain};
    }
    this.rotor.gain.gain.setTargetAtTime(.28*strength,c.currentTime,.15);
  }

  setGeneratorRunning(running:boolean,x:number,z:number){
    this.generator=running?{x,z}:undefined;
    const c=this.ctx,buffer=this.banks.get('diesel');
    if(!c||!buffer)return;
    if(running&&!this.genLoop){
      const noise=c.createBufferSource(),gain=c.createGain(),panner=c.createPanner();
      noise.buffer=buffer;noise.loop=true;panner.distanceModel='exponential';
      panner.refDistance=2;panner.rolloffFactor=1.15;
      panner.positionX.value=x;panner.positionY.value=1;panner.positionZ.value=z;
      gain.gain.value=0;noise.connect(gain).connect(panner).connect(this.ambienceBus);
      noise.start();gain.gain.setTargetAtTime(.51,c.currentTime,.46);
      this.genLoop={noise,panner,gain};
    }else if(!running&&this.genLoop){
      const gl=this.genLoop;this.genLoop=null;
      gl.gain.gain.setTargetAtTime(0,c.currentTime,.13);
      gl.noise.stop(c.currentTime+.75);gl.noise.onended=()=>gl.panner.disconnect();
    }
  }

  // ------------------------------------------------------------------
  // One-shot sounds
  // ------------------------------------------------------------------

  /**
   * Play a recorded cue. When x/z are provided the sound is
   * positional with attenuation + wall occlusion; otherwise it is 2D.
   */
  play(name: SoundName, opts: { x?: number; y?:number; z?: number; delay?:number; volume?: number; subtitle?: boolean; label?: string } = {}): void {
    if (!this.ctx || !this.started) return;
    const ctx = this.ctx;
    const now = ctx.currentTime+Math.min(3,Math.max(0,opts.delay??0));
    const sourceY=opts.y??this.listenerPos.y;
    const volume = opts.volume ?? 1;
    const positional = opts.x !== undefined && opts.z !== undefined;
    let dir = 0;
    let occ = 1;

    // Direction + occlusion relative to the listener.
    if (positional) {
      const dx = opts.x! - this.listenerPos.x;
      const dz = opts.z! - this.listenerPos.z;
      const dist = Math.hypot(dx, sourceY-this.listenerPos.y,dz);
      if (dist > 34) return; // clearly inaudible — saves work
      const ang = Math.atan2(-dx, -dz); // world angle to source
      let rel = ang - this.listenerYaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      dir = Math.max(-1, Math.min(1, -Math.sin(rel)));
      occ = (this.campus?campusLOS(this.listenerPos,{x:opts.x!,z:opts.z!}):this.acousticBoxes.length?hasLineOfSight3(this.listenerPos,{x:opts.x!,y:sourceY,z:opts.z!},this.acousticBoxes):hasLineOfSight(this.listenerPos.x,this.listenerPos.z,opts.x!,opts.z!,STATIC_COLLIDERS)) ? 1 : 0.35;
    }

    const [variants,level,baseRate,minGap]=cues[name];
    if(minGap>0&&now-(this.lastAt.get(name)??-10)<minGap&&!opts.delay)return;
    const prev=this.last.get(name)??-1;
    const index=prev<0?Math.floor(Math.random()*variants.length):(prev+1+Math.floor(Math.random()*(variants.length-1)))%variants.length;
    let [bank,offset,duration]=cuts[variants[index]];
    const strike=name==='jumpscare'||name==='glimpse';
    if(strike&&!this.banks.has(bank)){
      [bank,offset,duration]=cuts[index?'scream2':'scream1'];
    }
    const buffer=this.banks.get(bank);
    const scare=name==='jumpscare'||name==='glimpse'||name==='chaseSting';
    const intensity=scare?this.jumpscareScale:1;
    if(!intensity||!volume)return;

    // Subtitles for important cues.
    if (this.subtitlesEnabled && opts.subtitle !== false) {
      const label = opts.label ?? DEFAULT_LABELS[name];
      if (label && (positional ? true : opts.subtitle === true)) {
        this._onSubtitle?.({ label, dir });
      }
    }

    if(!buffer)return;
    if(strike){
      this.duckUntil=now+(name==='glimpse'?.55:1.06);
      if(this.score){
        this.score.gain.gain.setTargetAtTime(.03,now,.02);
        this.score.amount=-1;
      }
    }
    this.last.set(name,index);this.lastAt.set(name,now);
    // Build the voice graph: envelope → (panner) → bus.
    const env = ctx.createGain();
    const rate=baseRate*(.974+Math.random()*.052);
    const sample=ctx.createBufferSource();
    sample.buffer=buffer;sample.playbackRate.value=rate;sample.connect(env);
    let dest: AudioNode = this.effectsBus;
    if (scare) dest = this.jumpscareBus;
    if (name === 'whisper' || name === 'creak' || name === 'thunder') dest = this.ambienceBus;

    let out: AudioNode = env;
    let panner: PannerNode | null = null;
    if (positional) {
      panner = ctx.createPanner();
      panner.panningModel = name==='footstep'?'equalpower':'HRTF';
      panner.distanceModel = 'exponential';
      panner.refDistance = 1.6;
      panner.rolloffFactor = name==='ghostStep'||name==='raggedBreath'||name==='whisper'?.89:1.25;
      panner.positionX.value = opts.x!;
      panner.positionY.value = sourceY;
      panner.positionZ.value = opts.z!;
      if (occ < 1) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        env.connect(lp).connect(panner);
      } else {
        env.connect(panner);
      }
      out = panner;
    }
    out.connect(dest);
    env.gain.value=occ*level*volume*intensity;
    sample.start(now,offset,duration);
    this.voices.push({gain:env,panner,endsAt:now+duration/rate+.08});
    if (this.voices.length > 24) {
      const v = this.voices.shift();
      try {
        v?.gain.disconnect();
        v?.panner?.disconnect();
      } catch {
        /* already gone */
      }
    }
  }

  /** How loud stings are, from the accessibility setting. */
  private jumpscareScale = 0.7;
  setJumpscareIntensity(v: number): void {
    this.jumpscareScale = v;
  }

  /** Communication blip for quick messages / chat. */
  commBlip(): void {
    const c=this.ctx,b=this.banks.get('steps');
    if(!c||!b)return;
    const n=c.createBufferSource(),g=c.createGain();
    n.buffer=b;g.gain.value=.28;n.connect(g).connect(this.commBus);
    n.start(0,cuts.click[1],cuts.click[2]);
  }

  // Per-frame ambience scheduling
  // ------------------------------------------------------------------

  /** fear: 0..1 drives the heartbeat rate (proximity of the ghost). */
  update(dt: number, fear: number): void {
    if (!this.ctx || !this.started) return;
    // Heartbeat.
    if (fear > 0.05) {
      this.heartbeatRate = 0.7 + fear * 1.3;
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        this.play('heartbeat', { volume: 0.35 + fear * 0.5, subtitle: false });
        this.heartbeatTimer = 1.1 / this.heartbeatRate;
      }
    } else {
      this.heartbeatTimer = 0;
    }
    // Random building creaks.
    this.creakTimer -= dt;
    if (this.creakTimer <= 0) {
      this.creakTimer = 9 + Math.random() * 16;
      this.play('creak', { x: this.listenerPos.x + (Math.random() - 0.5) * 20, z: this.listenerPos.z + (Math.random() - 0.5) * 20, volume: 0.8 });
    }
    // Cleanup expired voices.
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => {
      if (v.endsAt < now) {
        try {
          v.gain.disconnect();
          v.panner?.disconnect();
        } catch {
          /* noop */
        }
        return false;
      }
      return true;
    });
  }

  /** Stop all looping ambience (used when leaving a match). */
  stopLoops(): void {
    this.rescueSound(0);this.stopPursuit();this.duckUntil=0;
    this.setLocation(false,false);
    this.lastAt.clear();
    for(const v of this.voices){v.gain.disconnect();v.panner?.disconnect()}
    this.voices=[];
    this.setPowerHum(false);
    this.setGeneratorRunning(false, 0, 0);
  }

  dispose(): void {
    this.stopLoops();
    try {
      for (const n of this.ambienceNodes) (n as OscillatorNode).stop?.();
    } catch {
      /* noop */
    }
    this.ambienceNodes = [];
    this.banks.clear();this.rainGain=undefined;this.windGain=null;this.genLoop=null;this.generator=undefined;
    void this.ctx?.close();
    this.ctx = null;
    this.started = false;
  }
}

const DEFAULT_LABELS: Partial<Record<SoundName, string>> = {
  bell: '🔔 The school bell rings',
  ghostStep: '👣 Slow, heavy footsteps',
  doorCreak: '🚪 A door creaks',
  doorSlam: '🚪 A door slams shut',
  chaseSting: 'The ghost cries out',
  thunder: '⛈ Distant thunder',
  creak: '🪵 The building creaks',
  whisper: '🗣 A whisper in the dark',
  knock: '🚪 Knocking from inside',
  generatorStart: '⚡ The generator rumbles',
  powerDown: '⚡ The power dies',
  powerUp: '⚡ The power returns',
  jumpscare: '❗ A sudden presence!',
};

// Recordings, relative gain, playback rate and minimum gap in seconds.
const cues:Record<SoundName,[string[],number,number,number]>={
 footstep:[Array.from({length:8},(_,i)=>'sole'+i),.68,1,.0],
 ghostStep:[Array.from({length:5},(_,i)=>'heavy'+i),1.14,.79,.12],
 whisper:[['whisper1','whisper2','whisper3'],.96,.98,2.6],
 raggedBreath:[['breath1','breath2','breath3'],.88,.92,1.6],
 jumpscare:[['strikeA','strikeB'],1.14,1,.5],
 glimpse:[['flashA','flashB'],.93,1,.5],
 chaseSting:[['wail','howl'],.85,1,3.6],
 downed:[['breath1','breath3'],.66,.9,1.3],
 heartbeat:[['pulse'],.67,1,.36],
 thunder:[['storm','roll'],.72,1,6],
 bell:[['ring'],.46,.89,3],
 doorCreak:[['hinge','groan'],.6,1,.42],
 creak:[['creak','hinge','groan'],.69,.83,1.7],
 doorSlam:[['slam','thump'],.81,1,.16],
 knock:[['knock','rap'],.88,.97,.65],
 rattle:[['links'],.6,1,.56],
 metalDrag:[['drag'],.8,.74,1.15],
 chainFall:[['chain'],.91,.88,1.8],
 gateMotor:[['motor'],.82,.74,1.75],
 generatorStart:[['motor'],.89,1,1.35],
 powerDown:[['off'],.74,.74,.35],
 powerUp:[['clack'],.74,1,.35],
 blast:[['impact'],.9,1,.26],
 escape:[['ring'],.46,1,.8],
 uiClick:[['click'],.26,1,.05],
 pickup:[['clack'],.47,1.04,.05],
 drop:[['thump'],.37,1.12,.1],
 fuse:[['off'],.82,1,.11],
 revive:[['breath2'],.53,1,.8],
 scribble:[['creak'],.42,1.23,.7],
};
