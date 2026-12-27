/**
 * Procedural CanvasTexture generation. Every surface in the school is
 * painted here at runtime — no external image assets are required.
 * Texture size follows the graphics preset (256 / 512).
 */
import * as THREE from 'three';

export interface TextureSet {
  plaster: THREE.Texture; // damp, peeling walls
  plasterLower: THREE.Texture; // painted lower wall band
  floorCorridor: THREE.Texture; // oxide/red flooring
  floorRoom: THREE.Texture; // dull grey floor
  floorCourtyard: THREE.Texture; // grass + dirt
  ceiling: THREE.Texture;
  wood: THREE.Texture; // doors, desks
  woodDark: THREE.Texture; // benches, frames
  metal: THREE.Texture; // cupboards
  metalRust: THREE.Texture; // shelves, generator
  tiles: THREE.Texture; // washroom
  blackboard: THREE.Texture; // with chalk writing
  posterA: THREE.Texture; // educational poster
  posterB: THREE.Texture;
  posterC: THREE.Texture;
  noticeBoard: THREE.Texture;
  clock: THREE.Texture;
  gate: THREE.Texture; // metal bars
  uniform: THREE.Texture; // ghost coat
  sky: THREE.Texture;
  grass: THREE.Texture;
  moon: THREE.Texture;
  spot: THREE.Texture; // soft round sprite (particles / blobs)
  nameplateBg: THREE.Texture;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

/** Small deterministic noise helper (mulberry32) so textures are stable. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function speckle(ctx: CanvasRenderingContext2D, size: number, rand: () => number, count: number, colors: string[], maxR: number, alpha: number): void {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * rand();
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const r = 0.5 + rand() * maxR;
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function stains(ctx: CanvasRenderingContext2D, size: number, rand: () => number, count: number, color: string): void {
  for (let i = 0; i < count; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = size * (0.02 + rand() * 0.06);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.globalAlpha = 0.5 + rand() * 0.5;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

function baseToTexture(canvas: HTMLCanvasElement, repeat: number): THREE.Texture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

export function buildTextures(size: number): TextureSet {
  const S = size;
  const rand = rng(20040817); // the school closed in 2004

  // --- Damp peeling plaster (upper wall) ---
  const [pc, p] = makeCanvas(S);
  p.fillStyle = '#b8b2a2';
  p.fillRect(0, 0, S, S);
  speckle(p, S, rand, S * 3, ['#a49e8e', '#c9c3b3', '#8f897b'], 1.6, 0.5);
  stains(p, S, rand, 7, 'rgba(58,54,44,0.55)');
  // Peeling patches reveal darker plaster beneath.
  for (let i = 0; i < 14; i++) {
    p.fillStyle = rand() > 0.5 ? '#948e7e' : '#a29c8c';
    p.globalAlpha = 0.8;
    const x = rand() * S;
    const y = rand() * S;
    p.beginPath();
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const r = S * (0.02 + rand() * 0.05);
      p.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7);
    }
    p.closePath();
    p.fill();
  }
  p.globalAlpha = 1;
  // Cracks.
  p.strokeStyle = 'rgba(40,38,32,0.7)';
  p.lineWidth = Math.max(1, S / 256);
  for (let i = 0; i < 5; i++) {
    let x = rand() * S;
    let y = rand() * S;
    p.beginPath();
    p.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (rand() - 0.5) * S * 0.12;
      y += rand() * S * 0.1;
      p.lineTo(x, y);
    }
    p.stroke();
  }
  // Damp gradient rising from the floor edge (v = 1 at bottom of canvas).
  const dg = p.createLinearGradient(0, S * 0.55, 0, S);
  dg.addColorStop(0, 'rgba(0,0,0,0)');
  dg.addColorStop(1, 'rgba(30,34,26,0.55)');
  p.fillStyle = dg;
  p.fillRect(0, 0, S, S);
  const plaster = baseToTexture(pc, 1);

  // --- Painted lower wall band (old maroon/ochre school paint) ---
  const [lc, l] = makeCanvas(S);
  l.fillStyle = '#6d4a38';
  l.fillRect(0, 0, S, S);
  speckle(l, S, rand, S * 2, ['#5d3d2d', '#7c5744', '#4e3427'], 1.4, 0.6);
  stains(l, S, rand, 6, 'rgba(20,16,10,0.5)');
  const lg = l.createLinearGradient(0, S * 0.6, 0, S);
  lg.addColorStop(0, 'rgba(0,0,0,0)');
  lg.addColorStop(1, 'rgba(12,12,8,0.6)');
  l.fillStyle = lg;
  l.fillRect(0, 0, S, S);
  const plasterLower = baseToTexture(lc, 1);
  plaster.anisotropy=plasterLower.anisotropy=4;

  // --- Corridor floor: classic red-oxide flooring, scuffed ---
  const [fc, f] = makeCanvas(S);
  f.fillStyle = '#6b3a30';
  f.fillRect(0, 0, S, S);
  speckle(f, S, rand, S * 4, ['#5c3028', '#7a453a', '#4e2a22'], 1.5, 0.55);
  stains(f, S, rand, 7, 'rgba(18,12,8,0.3)');
  // Worn path down the middle of corridors.
  f.globalAlpha = 0.25;
  f.fillStyle = '#8a5a4c';
  f.fillRect(0, S * 0.3, S, S * 0.4);
  f.globalAlpha = 1;
  // Tile seams.
  f.strokeStyle = 'rgba(20,10,8,0.6)';
  f.lineWidth = Math.max(1, S / 128);
  f.strokeRect(0, 0, S / 2, S / 2);
  f.strokeRect(S / 2, S / 2, S / 2, S / 2);
  const floorCorridor = baseToTexture(fc, 1);

  // --- Room floor: dull grey stone mosaic ---
  const [rc, rf] = makeCanvas(S);
  rf.fillStyle = '#5d5c56';
  rf.fillRect(0, 0, S, S);
  speckle(rf, S, rand, S * 5, ['#4e4d48', '#6b6a63', '#41403c', '#77766e'], 1.3, 0.6);
  stains(rf, S, rand, 8, 'rgba(15,14,10,0.35)');
  rf.strokeStyle = 'rgba(25,24,20,0.7)';
  rf.lineWidth = 1;
  const step = S / 8;
  for (let x = 0; x <= S; x += step) {
    rf.beginPath();
    rf.moveTo(x, 0);
    rf.lineTo(x, S);
    rf.stroke();
    rf.beginPath();
    rf.moveTo(0, x);
    rf.lineTo(S, x);
    rf.stroke();
  }
  const floorRoom = baseToTexture(rc, 1);

  // --- Courtyard: cracked ground with grass pushing through ---
  const [cc, cg] = makeCanvas(S);
  cg.fillStyle = '#3a352c';
  cg.fillRect(0, 0, S, S);
  speckle(cg, S, rand, S * 3, ['#2f2b23', '#453f33', '#26221c'], 2, 0.6);
  for (let i = 0; i < 40; i++) {
    cg.strokeStyle = `rgba(52,74,40,${0.4 + rand() * 0.4})`;
    cg.lineWidth = 1 + rand() * 1.5;
    const x = rand() * S;
    const y = rand() * S;
    cg.beginPath();
    cg.moveTo(x, y);
    cg.lineTo(x + (rand() - 0.5) * 6, y - 3 - rand() * 6);
    cg.stroke();
  }
  stains(cg, S, rand, 6, 'rgba(10,12,8,0.5)');
  const floorCourtyard = baseToTexture(cc, 1);

  // --- Ceiling: flaking whitewash with water damage ---
  const [cec, ce] = makeCanvas(S);
  ce.fillStyle = '#8f8c82';
  ce.fillRect(0, 0, S, S);
  speckle(ce, S, rand, S * 2, ['#7d7a70', '#9d9a8f', '#6b6961'], 1.4, 0.5);
  stains(ce, S, rand, 10, 'rgba(30,28,20,0.6)');
  const ceiling = baseToTexture(cec, 1);

  // --- Wood (doors/desks): planks with grain ---
  const [wc, w] = makeCanvas(S);
  w.fillStyle = '#5f4128';
  w.fillRect(0, 0, S, S);
  for (let i = 0; i < S; i += Math.max(2, S / 64)) {
    w.strokeStyle = `rgba(${40 + rand() * 40},${26 + rand() * 26},${14 + rand() * 14},0.6)`;
    w.lineWidth = 1 + rand();
    w.beginPath();
    w.moveTo(0, i + Math.sin(i * 0.2) * 2);
    w.lineTo(S, i + Math.cos(i * 0.15) * 2);
    w.stroke();
  }
  stains(w, S, rand, 5, 'rgba(15,8,4,0.45)');
  // Plank seams.
  w.strokeStyle = 'rgba(20,12,6,0.8)';
  w.lineWidth = Math.max(1.5, S / 100);
  for (let x = 0; x <= S; x += S / 4) {
    w.beginPath();
    w.moveTo(x, 0);
    w.lineTo(x, S);
    w.stroke();
  }
  const wood = baseToTexture(wc, 1);

  const [wdc, wd] = makeCanvas(S);
  wd.fillStyle = '#3e2c1c';
  wd.fillRect(0, 0, S, S);
  for (let i = 0; i < S; i += Math.max(2, S / 48)) {
    wd.strokeStyle = `rgba(28,18,10,${0.3 + rand() * 0.4})`;
    wd.lineWidth = 1 + rand();
    wd.beginPath();
    wd.moveTo(0, i);
    wd.lineTo(S, i);
    wd.stroke();
  }
  speckle(wd, S, rand, S, ['#2c1e12', '#4c3722'], 1.2, 0.5);
  const woodDark = baseToTexture(wdc, 1);

  // --- Painted metal (cupboards): institutional green-grey, chipped ---
  const [mc, m] = makeCanvas(S);
  m.fillStyle = '#4a544c';
  m.fillRect(0, 0, S, S);
  speckle(m, S, rand, S * 2, ['#3d463f', '#57625a', '#333b35'], 1.3, 0.55);
  for (let i = 0; i < 12; i++) {
    m.fillStyle = '#2e2a24';
    m.globalAlpha = 0.7;
    m.fillRect(rand() * S, rand() * S, 2 + rand() * 5, 2 + rand() * 5);
  }
  m.globalAlpha = 1;
  stains(m, S, rand, 6, 'rgba(20,16,10,0.5)');
  const metal = baseToTexture(mc, 1);

  // --- Rusted metal ---
  const [rmc, rm] = makeCanvas(S);
  rm.fillStyle = '#4f4438';
  rm.fillRect(0, 0, S, S);
  speckle(rm, S, rand, S * 3, ['#6e4a2e', '#7d5636', '#3c342a', '#8a5f38'], 2, 0.6);
  stains(rm, S, rand, 8, 'rgba(60,30,10,0.55)');
  const metalRust = baseToTexture(rmc, 1);

  // --- Washroom tiles ---
  const [tc, tt] = makeCanvas(S);
  tt.fillStyle = '#9aa3a0';
  tt.fillRect(0, 0, S, S);
  const ts = S / 8;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const on = (x + y) % 2 === 0;
      tt.fillStyle = on ? '#8f9996' : '#77817e';
      tt.fillRect(x * ts, y * ts, ts, ts);
      tt.strokeStyle = 'rgba(40,46,44,0.8)';
      tt.strokeRect(x * ts, y * ts, ts, ts);
    }
  }
  stains(tt, S, rand, 9, 'rgba(30,34,26,0.5)');
  const tiles = baseToTexture(tc, 1);

  // --- Blackboard with faded chalk writing ---
  const [bc, b] = makeCanvas(S);
  b.fillStyle = '#1f2a24';
  b.fillRect(0, 0, S, S);
  speckle(b, S, rand, S * 2, ['#26332b', '#1a231e'], 1.4, 0.5);
  b.fillStyle = 'rgba(226,224,210,0.75)';
  const fs = Math.round(S / 14);
  b.font = `italic ${fs}px Georgia, serif`;
  b.fillText('SARASWATI RESIDENTIAL SCHOOL', S * 0.06, S * 0.18);
  b.font = `italic ${Math.round(fs * 0.8)}px Georgia, serif`;
  b.fillText('Class V — Attendance: 42 / 42', S * 0.08, S * 0.38);
  b.fillText('Homework: Lesson 7 — "The Long Night"', S * 0.08, S * 0.52);
  b.fillText('สอบ  —  MATHEMATICS — Monday', S * 0.08, S * 0.66);
  b.fillText('20 · 08 · 2004', S * 0.62, S * 0.85);
  // Chalk dust smears.
  b.globalAlpha = 0.16;
  b.fillStyle = '#dfe0d8';
  for (let i = 0; i < 6; i++) {
    b.fillRect(rand() * S, rand() * S, S * 0.2, S * 0.05);
  }
  b.globalAlpha = 1;
  const blackboard = baseToTexture(bc, 1);

  // --- Educational posters (original designs) ---
  const poster = (bg: string, title: string, lines: string[], accent: string): THREE.Texture => {
    const [c, x] = makeCanvas(S);
    x.fillStyle = bg;
    x.fillRect(0, 0, S, S);
    x.strokeStyle = accent;
    x.lineWidth = Math.max(3, S / 40);
    x.strokeRect(S * 0.04, S * 0.04, S * 0.92, S * 0.92);
    x.fillStyle = '#26221c';
    x.font = `bold ${Math.round(S / 11)}px Georgia, serif`;
    x.textAlign = 'center';
    x.fillText(title, S / 2, S * 0.2);
    x.font = `${Math.round(S / 16)}px Georgia, serif`;
    lines.forEach((line, i) => x.fillText(line, S / 2, S * (0.36 + i * 0.13)));
    stains(x, S, rand, 4, 'rgba(40,34,22,0.35)');
    return baseToTexture(c, 1);
  };
  const posterA = poster('#c9bfa4', 'TRUTH ALONE TRIUMPHS', ['Speak the truth.', 'Fear no darkness.', 'Honesty is our motto.'], '#7a5c2e');
  const posterB = poster('#b9c2ad', 'OUR SCHOOL PRAYER', ['We learn with light.', 'We rise with discipline.', 'Saraswati guide us.'], '#3e5a46');
  const posterC = poster('#c2b49b', 'SCIENCE FAIR 2004', ['Physics · Chemistry · Biology', 'Prize distribution — Friday', 'Bring your project on time.'], '#8c171b');

  // --- Notice board: cork with pinned papers ---
  const [nc, n] = makeCanvas(S);
  n.fillStyle = '#6e5638';
  n.fillRect(0, 0, S, S);
  speckle(n, S, rand, S * 2, ['#5d4a30', '#7e6444'], 1.5, 0.5);
  for (let i = 0; i < 6; i++) {
    const pw = S * (0.16 + rand() * 0.1);
    const ph = S * (0.2 + rand() * 0.12);
    const px = S * 0.06 + rand() * (S * 0.88 - pw);
    const py = S * 0.06 + rand() * (S * 0.88 - ph);
    n.fillStyle = ['#cfc9b4', '#c2bda9', '#d8d2bd'][Math.floor(rand() * 3)];
    n.fillRect(px, py, pw, ph);
    n.strokeStyle = 'rgba(60,56,44,0.6)';
    for (let l = 1; l < 5; l++) {
      n.beginPath();
      n.moveTo(px + pw * 0.12, py + (ph * l) / 6);
      n.lineTo(px + pw * 0.88, py + (ph * l) / 6);
      n.stroke();
    }
    n.fillStyle = '#8c171b';
    n.beginPath();
    n.arc(px + pw / 2, py + ph * 0.06, Math.max(2, S / 90), 0, Math.PI * 2);
    n.fill();
  }
  const noticeBoard = baseToTexture(nc, 1);

  // --- Wall clock: stopped at 11:47 ---
  const [clc, cl] = makeCanvas(S / 2 | 0 || 128);
  const cs = clc.width;
  cl.fillStyle = '#d5d0c0';
  cl.fillRect(0, 0, cs, cs);
  cl.strokeStyle = '#2a2620';
  cl.lineWidth = cs / 20;
  cl.beginPath();
  cl.arc(cs / 2, cs / 2, cs * 0.44, 0, Math.PI * 2);
  cl.stroke();
  cl.fillStyle = '#2a2620';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    cl.beginPath();
    cl.arc(cs / 2 + Math.sin(a) * cs * 0.36, cs / 2 - Math.cos(a) * cs * 0.36, cs / 40, 0, Math.PI * 2);
    cl.fill();
  }
  cl.lineWidth = cs / 26;
  cl.beginPath(); // hour hand ~ 11:47
  cl.moveTo(cs / 2, cs / 2);
  cl.lineTo(cs * 0.32, cs * 0.38);
  cl.stroke();
  cl.lineWidth = cs / 34;
  cl.beginPath(); // minute hand
  cl.moveTo(cs / 2, cs / 2);
  cl.lineTo(cs * 0.68, cs * 0.62);
  cl.stroke();
  const clock = baseToTexture(clc, 1);

  // --- Gate: rusted vertical bars ---
  const [gc, g] = makeCanvas(S);
  g.fillStyle = '#241f1a';
  g.fillRect(0, 0, S, S);
  const bars = 8;
  for (let i = 0; i < bars; i++) {
    const x = (i + 0.5) * (S / bars);
    const grad = g.createLinearGradient(x - S / bars / 2, 0, x + S / bars / 2, 0);
    grad.addColorStop(0, '#3f372c');
    grad.addColorStop(0.5, '#6b5c48');
    grad.addColorStop(1, '#332c22');
    g.fillStyle = grad;
    g.fillRect(x - S / bars / 3, 0, (S / bars / 3) * 2, S);
  }
  speckle(g, S, rand, S, ['#5a4a36', '#2c261e'], 1.6, 0.4);
  const gate = baseToTexture(gc, 1);

  // --- Ghost uniform: old dark school coat ---
  const [uc, u] = makeCanvas(S / 2 | 0 || 128);
  const us = uc.width;
  u.fillStyle = '#15181c';
  u.fillRect(0, 0, us, us);
  u.fillStyle = '#1d2126';
  for (let y = 0; y < us; y += us / 10) u.fillRect(0, y, us, us / 22);
  // Buttons + belt.
  u.fillStyle = '#3a3f45';
  for (let i = 0; i < 4; i++) {
    u.beginPath();
    u.arc(us / 2, us * (0.18 + i * 0.16), us / 60, 0, Math.PI * 2);
    u.fill();
  }
  u.fillStyle = '#0e1013';
  u.fillRect(0, us * 0.62, us, us * 0.08);
  speckle(u, us, rand, us, ['#0c0e10', '#22262b'], 1.2, 0.4);
  const uniform = baseToTexture(uc, 1);

  // --- Night sky gradient with stars ---
  const [sc, sk] = makeCanvas(S);
  const skyGrad = sk.createLinearGradient(0, 0, 0, S);
  skyGrad.addColorStop(0, '#05070c');
  skyGrad.addColorStop(0.7, '#0a0f16');
  skyGrad.addColorStop(1, '#10161d');
  sk.fillStyle = skyGrad;
  sk.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) {
    sk.fillStyle = `rgba(200,210,225,${0.3 + rand() * 0.7})`;
    sk.fillRect(rand() * S, rand() * S * 0.75, 1, 1);
  }
  const sky = baseToTexture(sc, 1);

  // --- Grass (courtyard exterior) ---
  const [grc, gr] = makeCanvas(S);
  gr.fillStyle = '#22301e';
  gr.fillRect(0, 0, S, S);
  speckle(gr, S, rand, S * 3, ['#2a3a25', '#1a2618', '#324229'], 1.6, 0.6);
  const grass = baseToTexture(grc, 1);

  // --- Moon sprite ---
  const ms = 128;
  const [moc, mo] = makeCanvas(ms);
  const mg = mo.createRadialGradient(ms / 2, ms / 2, ms * 0.1, ms / 2, ms / 2, ms * 0.5);
  mg.addColorStop(0, '#e8ecf2');
  mg.addColorStop(0.45, '#c8d0da');
  mg.addColorStop(0.5, 'rgba(190,200,214,0.4)');
  mg.addColorStop(1, 'rgba(190,200,214,0)');
  mo.fillStyle = mg;
  mo.fillRect(0, 0, ms, ms);
  mo.fillStyle = 'rgba(150,160,175,0.5)';
  mo.beginPath();
  mo.arc(ms * 0.4, ms * 0.42, ms * 0.06, 0, Math.PI * 2);
  mo.arc(ms * 0.6, ms * 0.58, ms * 0.08, 0, Math.PI * 2);
  mo.fill();
  const moon = new THREE.CanvasTexture(moc);
  moon.colorSpace = THREE.SRGBColorSpace;

  // --- Soft round spot (particles, blob shadows, glows) ---
  const ps = 64;
  const [spc, sp] = makeCanvas(ps);
  const sg = sp.createRadialGradient(ps / 2, ps / 2, 1, ps / 2, ps / 2, ps / 2);
  sg.addColorStop(0, 'rgba(255,255,255,1)');
  sg.addColorStop(0.6, 'rgba(255,255,255,0.35)');
  sg.addColorStop(1, 'rgba(255,255,255,0)');
  sp.fillStyle = sg;
  sp.fillRect(0, 0, ps, ps);
  const spot = new THREE.CanvasTexture(spc);

  // --- Nameplate background ---
  const [npc, np] = makeCanvas(128);
  np.fillStyle = 'rgba(8,10,13,0.72)';
  np.fillRect(0, 0, 128, 128);
  np.strokeStyle = '#8B9D91';
  np.lineWidth = 6;
  np.strokeRect(3, 3, 122, 122);
  const nameplateBg = new THREE.CanvasTexture(npc);

  return {
    plaster, plasterLower, floorCorridor, floorRoom, floorCourtyard, ceiling,
    wood, woodDark, metal, metalRust, tiles, blackboard,
    posterA, posterB, posterC, noticeBoard, clock, gate, uniform, sky, grass, moon, spot, nameplateBg,
  };
}
