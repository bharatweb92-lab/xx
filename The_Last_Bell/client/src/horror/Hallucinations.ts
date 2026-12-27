/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * Client-side renderer for the 54 hallucination events.
 *
 * Rules this file obeys (hard requirements, not preferences):
 *  - It is a *view*. It never touches collision, inventory, objectives, doors,
 *    items or the netcode. Nothing here can hurt, block, reveal or mislead in a
 *    way that survives the event.
 *  - It never imitates real system UI: hallucination text is styled as an
 *    in-world/unreliable layer (italic chalk, wavering), always inside a
 *    bordered "unreliable" frame, never as a notification, chat message, error,
 *    payment prompt or account warning.
 *  - Everything is pooled and allocated once. Budget scales with quality.
 *  - `reduced` (lobby "reduced horror" / accessibility) turns figures into
 *    faint whispers and shortens every effect.
 */
import * as THREE from 'three';
import type { AudioEngine } from '../audio/AudioEngine.js';
import type { HallucinationDef } from '../../../shared/horror.js';

export interface HallucinationEvent {
  id: string;
  index: number;
  name: string;
  category: string;
  render: HallucinationDef['render'] | string;
  scope: 'private' | 'team' | string;
  intensity: number;
  duration: number;
  x: number;
  y: number;
  z: number;
  level: string;
  room: string;
  targetId: string;
  text: string;
  yaw: number;
  fear: number;
}

interface FigSprite {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  fadeIn: number;
}

const AUDIO_FOR: Record<string, import('../audio/AudioEngine.js').SoundName> = {
  west_knock:'knock',
  roll_call:'whisper',
  night_shift:'chainFall',
  iron_door:'doorSlam',
  back_steps:'ghostStep',
  penalty:'scribble',
  desk_fall:'drop',
  locker_rattle:'chainFall',
  crossing:'ghostStep',
  kneeling:'creak',
  tilt:'whisper',
  porter:'knock',
  march:'footstep',
  line_up:'bell',
  choir:'whisper',
  last_bus:'creak',
  failing_ballast:'powerDown',
  lantern:'powerUp',
  red_lens:'fuse',
  arc:'thunder',
  spare_seat:'scribble',
  detention:'bell',
  wrong_name:'whisper',
  absence:'knock',
  following_footsteps: 'ghostStep',
  cupboard_knocking: 'knock',
  unexpected_telephone: 'bell',
  library_disturbance: 'drop',
  last_bell: 'bell',
  basement_whisper: 'whisper',
  classroom_attendance: 'scribble',
};

export class HallucinationLayer {
  private scene: THREE.Scene;
  private audio: AudioEngine;
  private group = new THREE.Group();
  private figures: FigSprite[] = [];
  private beams: { sprite: THREE.Sprite; life: number }[] = [];
  private overlay: HTMLDivElement;
  private textBox: HTMLDivElement;
  private styleEl: HTMLStyleElement;
  private reduced: boolean;
  private quality: 'low' | 'medium' | 'high';
  /** Local set of active overlays, cleared when they expire. */
  private activeOverlays = new Map<string, number>();
  private figureTex: THREE.Texture;

  constructor(scene: THREE.Scene, audio: AudioEngine, opts: { reduced: boolean; quality?: 'low' | 'medium' | 'high' }) {
    this.scene = scene;
    this.audio = audio;
    this.reduced = opts.reduced;
    this.quality = opts.quality ?? 'medium';

    this.styleEl = document.createElement('style');
    this.styleEl.textContent = `
      .hallu-layer { position:absolute; inset:0; pointer-events:none; z-index:60; }
      .hallu-text {
        position:absolute; left:50%; top:26%; transform:translateX(-50%);
        max-width:min(560px, 74vw); padding:10px 16px;
        font-family: var(--font-hand, "Georgia", serif);
        font-style: italic; font-size:22px; line-height:1.35;
        letter-spacing:0.06em; color:#e8e2d4;
        text-shadow:0 0 12px rgba(0,0,0,0.95), 0 0 2px rgba(255,255,255,0.35);
        border:1px dashed rgba(232,226,212,0.28);
        border-radius:2px; opacity:0; transition:opacity 380ms ease;
        text-align:center; white-space:pre-wrap;
      }
      .hallu-text.show { opacity:0.92; }
      .hallu-text .tag {
        display:block; font-size:10px; letter-spacing:0.28em; text-transform:uppercase;
        opacity:0.5; font-style:normal; margin-bottom:6px;
      }
      .hallu-grade { position:absolute; inset:0; opacity:0; transition:opacity 600ms ease; }
      .hallu-grade.mirror { background:linear-gradient(180deg, rgba(120,160,180,0.14), rgba(0,0,0,0.34)); backdrop-filter:none; }
      .hallu-grade.shadow { background:radial-gradient(circle at 50% 60%, rgba(0,0,0,0) 38%, rgba(0,0,0,0.55) 100%); }
      .hallu-grade.cctv { background:repeating-linear-gradient(0deg, rgba(255,255,255,0.05) 0 1px, rgba(0,0,0,0) 1px 3px); }
      .hallu-grade.show { opacity:1; }
    `;
    document.head.appendChild(this.styleEl);

    const root = document.getElementById('ui-root') ?? document.body;
    this.overlay = document.createElement('div');
    this.overlay.className = 'hallu-layer';
    this.textBox = document.createElement('div');
    this.textBox.className = 'hallu-text';
    this.overlay.append(this.textBox);
    root.appendChild(this.overlay);

    this.figureTex = makeFigureTexture();
    const budget = this.quality === 'low' ? 4 : this.quality === 'medium' ? 6 : 8;
    for (let i = 0; i < budget; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.figureTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0x0c0d10,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(0.9, 1.9, 1);
      sprite.visible = false;
      this.group.add(sprite);
      this.figures.push({ sprite, life: 0, maxLife: 1, vx: 0, vy: 0, fadeIn: 0.4 });
    }
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.figureTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        color: 0xffe4b0,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(2.4, 2.4, 1);
      sprite.visible = false;
      this.group.add(sprite);
      this.beams.push({ sprite, life: 0 });
    }
    this.scene.add(this.group);
  }

  setReduced(v: boolean): void {
    this.reduced = v;
  }

  // ------------------------------------------------------------------
  // Spawning
  // ------------------------------------------------------------------

  spawn(ev: HallucinationEvent): void {
    if (!ev || !ev.id) return;
    const duration = Math.max(0.8, this.reduced ? Math.min(3, ev.duration * 0.6) : ev.duration);
    if(ev.render!=='audio' && AUDIO_FOR[ev.id])this.playAudioFor(ev);
    switch (ev.render) {
      case 'silhouette':
        this.spawnFigure(ev, duration, 1);
        break;
      case 'crowd': {
        const count = this.reduced ? 2 : ev.intensity >= 3 ? 6 : 4;
        this.spawnFigure(ev, duration, count);
        break;
      }
      case 'light':
        this.spawnBeam(ev, duration);
        break;
      case 'text':
        this.showText(ev, duration);
        break;
      case 'overlay':
        this.showGrade(ev, duration, ev.id === 'distorted_cctv' ? 'cctv' : ev.id === 'mirror_delay' ? 'mirror' : 'shadow');
        break;
      case 'photo':
        this.showText(ev, duration);
        this.showGrade(ev, duration * 0.6, 'mirror');
        break;
      case 'audio':
        this.playAudioFor(ev);
        break;
      case 'object':
      default:
        this.spawnProp(ev, duration);
        break;
    }

  }

  private spawnFigure(ev: HallucinationEvent, duration: number, count: number): void {
    let placed = 0;
    for (const f of this.figures) {
      if (placed >= count) break;
      if (f.life > 0) continue;
      const spread = count > 1 ? (placed - (count - 1) / 2) * 1.1 : 0;
      const a = ev.yaw + Math.PI / 2;
      f.sprite.position.set(
        ev.x + Math.cos(a) * spread + (Math.random() - 0.5) * 0.4,
        (ev.y || 0) + 0.95,
        ev.z + Math.sin(a) * spread + (Math.random() - 0.5) * 0.4,
      );
      // Hallucinated figures never block, never collide, never cast shadows.
      f.sprite.scale.set(0.85, 1.85, 1);
      (f.sprite.material as THREE.SpriteMaterial).color.setHex(0x0c0d10);
      (f.sprite.material as THREE.SpriteMaterial).opacity = 0;
      f.maxLife = duration;
      f.life = duration;
      f.fadeIn = 0.5;
      f.vx=this.reduced?0:(ev.id==='crossing'||ev.id==='corridor_crossing')?1.25:ev.id==='march'?-.86:ev.id==='porter'?-.38:0;
      f.vy=0;
      f.sprite.material.rotation=ev.id==='tilt'?.46:0;
      if(ev.id==='kneeling'){f.sprite.scale.y=1;f.sprite.position.y-=.45;}
      if(ev.id==='last_bus'){f.sprite.scale.set(.56,1.28,1);f.sprite.position.y-=.29;}
      if(ev.id==='choir')f.sprite.position.y+=.23*(placed%2);
      f.sprite.visible = true;
      placed++;
    }
  }

  private spawnBeam(ev: HallucinationEvent, duration: number): void {
    const b = this.beams.find((x) => x.life <= 0);
    if (!b) return;
    b.sprite.position.set(ev.x, (ev.y || 0) + 1.4, ev.z);
    (b.sprite.material as THREE.SpriteMaterial).opacity = 0;
    b.sprite.material.color.setHex(ev.id==='red_lens'?0xe6654f:ev.id==='arc'?0x92cbff:0xffe4b0);
    b.sprite.scale.set(ev.id==='lantern'?.75:2.4,ev.id==='arc'?3.6:2.4,1);
    b.life = duration;
    b.sprite.visible = true;
  }

  private spawnProp(ev: HallucinationEvent, duration: number): void {
    // Object-level illusions reuse a figure slot with a short, low, drifting
    // shape — enough to catch the eye in peripheral vision, gone immediately.
    const f = this.figures.find((x) => x.life <= 0);
    if (!f) {
      this.playAudioFor(ev);
      return;
    }
    f.sprite.position.set(ev.x, (ev.y || 0) + 0.45, ev.z);
    f.sprite.scale.set(0.5, 0.5, 1);
    (f.sprite.material as THREE.SpriteMaterial).color.setHex(0x15161a);
    (f.sprite.material as THREE.SpriteMaterial).opacity = 0;
    f.life = Math.min(duration, 3.2);
    f.maxLife = f.life;
    f.fadeIn = 0.3;
    f.vx = ev.id === 'moving_chair' || ev.id === 'torn_curtain' ? 0.35 : 0;
    f.vy = 0;
    f.sprite.visible = true;
  }

  private showText(ev: HallucinationEvent, duration: number): void {
    const text = (ev.text || ev.name || '').replace(/\{name\}/g, 'you');
    if (!text) return;
    this.textBox.innerHTML = '';
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = 'unreliable';
    const body = document.createElement('span');
    body.textContent = text;
    this.textBox.append(tag, body);
    this.textBox.classList.add('show');
    const key = `text:${ev.index}`;
    this.activeOverlays.set(key, duration);
    window.setTimeout(() => this.textBox.classList.remove('show'), duration * 1000);
  }

  private showGrade(ev: HallucinationEvent, duration: number, kind: 'mirror' | 'shadow' | 'cctv'): void {
    const el = document.createElement('div');
    el.className = `hallu-grade ${kind}`;
    this.overlay.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    window.setTimeout(() => {
      el.classList.remove('show');
      window.setTimeout(() => el.remove(), 700);
    }, duration * 1000);
  }

  private playAudioFor(ev: HallucinationEvent): void {
    const cue = AUDIO_FOR[ev.id] ?? 'creak';
    this.audio.play(cue, {
      x: ev.x,
      y:ev.y+1.1,
      z: ev.z,
      volume: this.reduced ? 0.3 : 0.55 + ev.intensity * 0.1,
      subtitle: true,
      label: ev.id === 'following_footsteps' ? 'Footsteps behind you. They stop when you do.' : ev.name,
    });
  }

  // ------------------------------------------------------------------
  // Frame
  // ------------------------------------------------------------------

  update(dt: number, time: number, camPos: THREE.Vector3): void {
    for (const f of this.figures) {
      if (f.life <= 0) {
        if (f.sprite.visible) f.sprite.visible = false;
        continue;
      }
      f.life -= dt;
      f.sprite.position.x += f.vx * dt;
      f.sprite.position.y += f.vy * dt;
      const mat = f.sprite.material as THREE.SpriteMaterial;
      const t = Math.max(0, f.life / f.maxLife);
      const fadeIn = Math.min(1, (1 - t) / Math.max(0.01, f.fadeIn / f.maxLife));
      // Hallucinations fade out as you look at them, then are gone.
      const look = Math.max(0, 1 - camPos.distanceTo(f.sprite.position) / 26);
      const base = this.reduced ? 0.35 : 0.85;
      mat.opacity = base * Math.min(fadeIn, 1) * Math.min(1, t * 2.2) * (0.55 + look * 0.45);
      // Subtle vertical waver so it never looks like a static billboard.
      f.sprite.position.y += Math.sin(time * 1.7 + f.sprite.id) * dt * 0.05;
      if (f.life <= 0) f.sprite.visible = false;
    }
    for (const b of this.beams) {
      if (b.life <= 0) {
        b.sprite.visible = false;
        continue;
      }
      b.life -= dt;
      const mat = b.sprite.material as THREE.SpriteMaterial;
      const k = Math.max(0, b.life / 4);
      mat.opacity = (this.reduced ? 0.08 : 0.22) * Math.sin(Math.PI * k);
      b.sprite.material.rotation += dt * 0.4;
    }
    for (const [key, left] of this.activeOverlays) {
      const next = left - dt;
      if (next <= 0) this.activeOverlays.delete(key);
      else this.activeOverlays.set(key, next);
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const f of this.figures) (f.sprite.material as THREE.SpriteMaterial).dispose();
    for (const b of this.beams) (b.sprite.material as THREE.SpriteMaterial).dispose();
    this.figures = [];
    this.beams = [];
    this.figureTex.dispose();
    this.overlay.remove();
    this.styleEl.remove();
  }
}

/** A soft, featureless standing-figure texture drawn once on a canvas. */
function makeFigureTexture(): THREE.Texture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size * 2;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  const grad = g.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.2, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.75, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  // Head
  g.beginPath();
  g.ellipse(size / 2, size * 0.22, size * 0.2, size * 0.22, 0, 0, Math.PI * 2);
  g.fill();
  // Torso + trailing robe
  g.beginPath();
  g.moveTo(size * 0.28, size * 0.42);
  g.quadraticCurveTo(size * 0.1, size * 0.9, size * 0.16, size * 1.85);
  g.lineTo(size * 0.84, size * 1.85);
  g.quadraticCurveTo(size * 0.9, size * 0.9, size * 0.72, size * 0.42);
  g.closePath();
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}
