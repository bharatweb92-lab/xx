import * as BABYLON from '@babylonjs/core';

export const CHUNK = 96;
export const ROAD = 48;
export const SPAWN = new BABYLON.Vector3(10, 0, 12);

export interface Collider { minX: number; maxX: number; minZ: number; maxZ: number; }
export interface POI { id: string; name: string; x: number; z: number; icon: string; color: string; }

export const POIS: POI[] = [
  { id: 'police', name: 'Nova Police HQ', x: -72, z: -120, icon: 'P', color: '#ff5348' },
  { id: 'hospital', name: 'City Hospital', x: 168, z: -72, icon: 'H', color: '#ffffff' },
  { id: 'garage', name: 'AOW Garage & Dealership', x: 72, z: 72, icon: 'G', color: '#00E5FF' },
  { id: 'mall', name: 'Nova Mall', x: -24, z: -24, icon: 'M', color: '#FF7433' },
  { id: 'bharatweb', name: 'BharatWeb Tower', x: 24, z: -72, icon: 'B', color: '#1677FF' },
  { id: 'fuel', name: 'Fuel Station', x: 120, z: 24, icon: 'F', color: '#ffd32a' },
  { id: 'cafe', name: 'Sunset Café & Dhaba', x: -120, z: 72, icon: 'C', color: '#3dff8f' },
  { id: 'bank', name: 'Aurora Bank', x: 72, z: -24, icon: '₹', color: '#3dff8f' },
  { id: 'pier', name: 'Sunset Pier', x: -520, z: 120, icon: '⚓', color: '#00E5FF' },
  { id: 'airport', name: 'Aurora Intl. Airport', x: 1050, z: -1050, icon: '✈', color: '#ffffff' },
  { id: 'mansion', name: 'Avinash Heights Mansion', x: 430, z: -430, icon: '★', color: '#FF7433' },
  { id: 'island', name: 'AOW Island — Stunt Park', x: -760, z: 720, icon: '🏝', color: '#00E5FF' },
  { id: 'village', name: 'Greenfield Village', x: 120, z: 560, icon: '⌂', color: '#3dff8f' },
  { id: 'factory', name: 'Ironport Industrial', x: 560, z: -120, icon: '⚙', color: '#ffb03a' },
];

function hash2(x: number, z: number): number {
  let h = (x * 374761393 + z * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0; h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const sstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function rawHeight(x: number, z: number): number {
  // Blackridge mountains to the north
  const north = sstep(-380, -1300, z);
  let h = north * (70 + 34 * Math.sin(x * 0.004 + z * 0.002) + 18 * Math.sin(x * 0.013) * Math.cos(z * 0.009));
  // gentle greenfield roll to the south
  h += sstep(360, 900, z) * (3.2 * Math.sin(x * 0.01) * Math.cos(z * 0.008) + 3);
  // Redstone dunes south-east
  const desert = sstep(620, 1000, x) * sstep(620, 1000, z);
  h += desert * (7 * Math.sin(x * 0.018) * Math.sin(z * 0.015) + 6);
  // Sunset Coast: dips into the sea westward
  const coast = sstep(-360, -760, x);
  h -= coast * coast * 9;
  // AOW Island bump
  const di = Math.hypot(x + 760, z - 720);
  if (di < 260) h += 5.5 * Math.cos((di / 260) * Math.PI * 0.5);
  return h;
}
export function groundHeight(x: number, z: number): number {
  let h = rawHeight(x, z);
  // Nova City + Ironport pad: perfectly flat city plateau
  const cityPad = sstep(560, 420, Math.abs(x)) * sstep(560, 420, Math.abs(z));
  const portPad = sstep(900, 700, Math.abs(x - 560)) * sstep(500, 380, Math.abs(z + 60));
  const airportPad = sstep(500, 300, Math.abs(x - 1050)) * sstep(500, 300, Math.abs(z + 1050));
  const flat = Math.max(cityPad, portPad * 0.95, airportPad);
  h = h * (1 - flat);
  // roads flatten locally in the city
  if (Math.abs(x) < 460 && Math.abs(z) < 460) {
    const drx = Math.abs(((x % ROAD) + ROAD) % ROAD); const drz = Math.abs(((z % ROAD) + ROAD) % ROAD);
    const dRoad = Math.min(drx, ROAD - drx, drz, ROAD - drz);
    h *= sstep(6, 14, dRoad) * 0.85 + 0.0 + (1 - sstep(6, 14, dRoad)) * 0;
    if (dRoad < 7) h = 0;
  }
  return h;
}
export function regionAt(x: number, z: number): string {
  if (x < -350 && Math.abs(z) < 900) return 'coast';
  if (z < -380) return 'blackridge';
  if (x > 620 && z > 620) return 'desert';
  if (x > 430 && Math.abs(z + 60) < 420) return 'ironport';
  if (z > 380) return 'greenfield';
  if (Math.abs(x - 1050) < 420 && Math.abs(z + 1050) < 420) return 'airport';
  return 'nova';
}
export function isUrban(x: number, z: number): boolean {
  const r = regionAt(x, z);
  return r === 'nova' || r === 'ironport';
}

function canvasTexture(scene: BABYLON.Scene, name: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false): BABYLON.DynamicTexture {
  const tex = new BABYLON.DynamicTexture(name, { width: w, height: h }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  draw(ctx);
  tex.update(false);
  if (repeat) { tex.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE; tex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE; }
  tex.hasAlpha = false;
  return tex;
}
function facadeTexture(scene: BABYLON.Scene, name: string, base: string, lit: string, seed: number): BABYLON.DynamicTexture {
  return canvasTexture(scene, name, 256, 512, (g) => {
    const r = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, 256, 512);
    // subtle panel noise
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`; g.fillRect(r() * 256, r() * 512, 3, 3); }
    for (let y = 14; y < 500; y += 30) for (let x = 12; x < 244; x += 30) {
      const litWin = r() < 0.32;
      g.fillStyle = litWin ? lit : '#10161f';
      g.fillRect(x, y, 18, 20);
      g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(x, y, 18, 4);
    }
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, 256, 10); g.fillRect(0, 502, 256, 10);
  }, true);
}
function signTexture(scene: BABYLON.Scene, text: string, bg: string, fg: string): BABYLON.DynamicTexture {
  return canvasTexture(scene, 'sign_' + text, 512, 96, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, 512, 96);
    g.fillStyle = fg; g.font = '900 52px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 52);
  });
}

interface Chunk { key: string; cx: number; cz: number; meshes: BABYLON.Mesh[]; colliders: Collider[]; }

export class World {
  scene: BABYLON.Scene;
  sun!: BABYLON.DirectionalLight;
  hemi!: BABYLON.HemisphericLight;
  sunDisc!: BABYLON.Mesh;
  chunks = new Map<string, Chunk>();
  private queue: { cx: number; cz: number; d: number }[] = [];
  radiusChunks = 2;
  windowMats: BABYLON.StandardMaterial[] = [];
  lampHeadMat!: BABYLON.StandardMaterial;
  tlRed!: BABYLON.StandardMaterial; tlYellow!: BABYLON.StandardMaterial; tlGreen!: BABYLON.StandardMaterial;
  private tlPhase = 0;
  private clouds: BABYLON.Mesh[] = [];
  private mats: Record<string, BABYLON.StandardMaterial> = {};
  private facadeTex: BABYLON.Texture[] = [];
  private signTex: Record<string, BABYLON.Texture> = {};
  private staticMeshes: BABYLON.Mesh[] = [];

  constructor(scene: BABYLON.Scene) {
    this.scene = scene;
    this.buildMaterials();
    this.buildSkyAndFar();
  }

  private matCache = new Map<string, BABYLON.StandardMaterial>();
  private signMatCache = new Map<string, BABYLON.StandardMaterial>();
  private mat(name: string, color: string, opts: { tex?: BABYLON.Texture; rough?: number; spec?: number; emissive?: string; alpha?: number } = {}): BABYLON.StandardMaterial {
    const sig = color + '|' + (opts.tex?.name || '') + '|' + (opts.rough ?? '') + '|' + (opts.spec ?? '') + '|' + (opts.emissive || '') + '|' + (opts.alpha ?? '');
    const cached = this.matCache.get(sig);
    if (cached) return cached;
    const m = new BABYLON.StandardMaterial(name, this.scene);
    if (opts.tex) m.diffuseTexture = opts.tex;
    m.diffuseColor = BABYLON.Color3.FromHexString(color);
    m.specularColor = new BABYLON.Color3(opts.spec ?? 0.08, opts.spec ?? 0.08, opts.spec ?? 0.08);
    m.roughness = opts.rough ?? 0.9;
    if (opts.emissive) m.emissiveColor = BABYLON.Color3.FromHexString(opts.emissive);
    if (opts.alpha !== undefined) { m.alpha = opts.alpha; }
    this.matCache.set(sig, m);
    return m;
  }

  private buildMaterials() {
    const s = this.scene;
    const grassTex = canvasTexture(s, 'grassTex', 256, 256, (g) => {
      g.fillStyle = '#4a7c3a'; g.fillRect(0, 0, 256, 256);
      const r = rng(77);
      for (let i = 0; i < 2600; i++) { g.fillStyle = r() < 0.5 ? 'rgba(30,70,22,0.35)' : 'rgba(140,190,90,0.3)'; g.fillRect(r() * 256, r() * 256, 3, 3); }
    }, true); grassTex.uScale = 18; grassTex.vScale = 18;
    const roadTex = canvasTexture(s, 'roadTex', 128, 256, (g) => {
      g.fillStyle = '#2b2f36'; g.fillRect(0, 0, 128, 256);
      const r = rng(41);
      for (let i = 0; i < 700; i++) { g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(r() * 128, r() * 256, 2, 2); }
      g.fillStyle = '#e8e8e8'; g.fillRect(4, 0, 5, 256); g.fillRect(119, 0, 5, 256);
      g.fillStyle = '#ffd32a'; for (let y = 6; y < 256; y += 42) g.fillRect(61, y, 6, 24);
    }, true);
    const dirtTex = canvasTexture(s, 'dirtTex', 256, 256, (g) => {
      g.fillStyle = '#9a7d55'; g.fillRect(0, 0, 256, 256);
      const r = rng(9);
      for (let i = 0; i < 1600; i++) { g.fillStyle = r() < 0.5 ? 'rgba(110,82,48,0.4)' : 'rgba(190,160,110,0.35)'; g.fillRect(r() * 256, r() * 256, 4, 4); }
    }, true); dirtTex.uScale = 10; dirtTex.vScale = 10;
    const sandTex = canvasTexture(s, 'sandTex', 256, 256, (g) => {
      g.fillStyle = '#e3c98f'; g.fillRect(0, 0, 256, 256);
      const r = rng(5);
      for (let i = 0; i < 1400; i++) { g.fillStyle = 'rgba(170,140,80,0.3)'; g.fillRect(r() * 256, r() * 256, 3, 3); }
    }, true); sandTex.uScale = 14; sandTex.vScale = 14;

    this.mats.grass = this.mat('grassMat', '#ffffff', { tex: grassTex });
    this.mats.dirt = this.mat('dirtMat', '#ffffff', { tex: dirtTex });
    this.mats.sand = this.mat('sandMat', '#ffffff', { tex: sandTex });
    this.mats.rock = this.mat('rockMat', '#7d7468', { rough: 1 });
    this.mats.road = this.mat('roadMat', '#ffffff', { tex: roadTex, rough: 0.95 });
    this.mats.roadEW = this.mat('roadMatEW', '#ffffff', { tex: roadTex, rough: 0.95 });
    this.mats.sidewalk = this.mat('walkMat', '#9aa0a8');
    this.mats.roof = this.mat('roofMat', '#3a3f47');
    this.mats.trunk = this.mat('trunkMat', '#6b4530');
    this.mats.leaf = this.mat('leafMat', '#3e7d32');
    this.mats.leaf2 = this.mat('leafMat2', '#57a047');
    this.mats.pine = this.mat('pineMat', '#2c5f3a');
    this.mats.metal = this.mat('metalMat', '#8b98a8', { spec: 0.5, rough: 0.45 });
    this.mats.pole = this.mat('poleMat', '#4a4238');
    this.lampHeadMat = this.mat('lampHeadMat', '#888888', { emissive: '#ffd98a' });
    this.lampHeadMat.emissiveColor = new BABYLON.Color3(0, 0, 0);
    this.tlRed = this.mat('tlRed', '#551111', { emissive: '#ff2211' }); this.tlRed.emissiveColor = new BABYLON.Color3(0.05, 0, 0);
    this.tlYellow = this.mat('tlYellow', '#554411', { emissive: '#ffbb00' }); this.tlYellow.emissiveColor = new BABYLON.Color3(0.05, 0.04, 0);
    this.tlGreen = this.mat('tlGreen', '#114411', { emissive: '#22ff44' }); this.tlGreen.emissiveColor = new BABYLON.Color3(0, 0.05, 0);
    this.mats.water = this.mat('waterMat', '#1477b8', { spec: 0.9, rough: 0.25, alpha: 0.92 });
    this.mats.white = this.mat('whiteMat', '#f2f4f6');
    this.mats.glassDark = this.mat('glassDark', '#18222e', { spec: 0.7, rough: 0.2 });
    this.mats.crossArm = this.mat('crossArmMat', '#5d4c39');

    const facades: [string, string][] = [
      ['#b8bcc2', '#ffd98a'], ['#8d99ae', '#bfe9ff'], ['#c9a68a', '#ffca7a'], ['#6f7f96', '#cfe6ff'], ['#a8b2c1', '#ffe9b0'],
    ];
    facades.forEach(([base, lit], i) => {
      const tex = facadeTexture(s, 'facade' + i, base, lit, 100 + i * 37);
      tex.uScale = 1; tex.vScale = 1;
      this.facadeTex.push(tex);
      const m = this.mat('facadeMat' + i, '#ffffff', { tex });
      m.emissiveTexture = tex; m.emissiveColor = new BABYLON.Color3(0, 0, 0);
      this.windowMats.push(m);
    });
    const signs: [string, string, string][] = [
      ['BHARATWEB', '#0b3d91', '#7df9ff'], ['NOVA MALL', '#3a0d5e', '#ff9df0'], ['AOW HQ', '#090B10', '#00E5FF'],
      ['POLICE', '#8f1410', '#ffffff'], ['HOSPITAL', '#0d5c36', '#ffffff'], ['GARAGE', '#8a3b00', '#ffd32a'],
      ['TEA • DHABA', '#6b2d0c', '#ffe9a8'], ['AURORA BANK', '#123a5e', '#ffd76a'], ['FUEL 24×7', '#5c4a00', '#ffe97a'],
      ['SUNSET CAFÉ', '#5e1a34', '#ffb3cd'],
    ];
    for (const [t, bg, fg] of signs) this.signTex[t] = signTexture(s, t, bg, fg);
  }

  private buildSkyAndFar() {
    const s = this.scene;
    this.hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0, 1, 0), s);
    this.hemi.intensity = 0.75;
    this.sun = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(-0.6, -1, -0.4), s);
    this.sun.intensity = 1.1;
    this.sun.position = new BABYLON.Vector3(300, 400, 200);
    this.sun.diffuse = new BABYLON.Color3(1, 0.95, 0.85);
    const sg = new BABYLON.ShadowGenerator(1024, this.sun);
    sg.useBlurExponentialShadowMap = true; sg.blurKernel = 16;
        this.sun.shadowMinZ = 10; this.sun.shadowMaxZ = 900;
    sg.setDarkness(0.45);

    this.sunDisc = BABYLON.MeshBuilder.CreateSphere('sunDisc', { diameter: 90, segments: 12 }, s);
    const sm = new BABYLON.StandardMaterial('sunMat', s);
    sm.emissiveColor = new BABYLON.Color3(1, 0.9, 0.6); sm.diffuseColor = new BABYLON.Color3(0, 0, 0); sm.disableLighting = true;
    this.sunDisc.material = sm; this.sunDisc.isPickable = false;

    // sea (west)
    const sea = BABYLON.MeshBuilder.CreateGround('sea', { width: 2600, height: 4200, subdivisionsX: 4, subdivisionsY: 4 }, s);
    sea.position = new BABYLON.Vector3(-1750, -1.5, 0);
    sea.material = this.mats.water; sea.receiveShadows = false;
    this.staticMeshes.push(sea);

    // Far mountain ring + snow caps
    const r = rng(2024);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + r() * 0.2;
      const dist = 2600 + r() * 900;
      const x = Math.cos(a) * dist, z = Math.sin(a) * dist;
      if (x < -1200) continue; // leave the sea open
      const hgt = 260 + r() * 320, rad = 380 + r() * 340;
      const mtn = BABYLON.MeshBuilder.CreateIcoSphere('farMtn' + i, { radius: rad, subdivisions: 1 }, s);
      mtn.scaling.y = hgt / rad; mtn.position = new BABYLON.Vector3(x, -40, z);
      mtn.material = this.mats.rock; mtn.isPickable = false;
      const cap = BABYLON.MeshBuilder.CreateIcoSphere('farCap' + i, { radius: rad * 0.42, subdivisions: 1 }, s);
      cap.scaling.y = (hgt / rad) * 0.55; cap.position = new BABYLON.Vector3(x, hgt * 0.62, z);
      cap.material = this.mats.white; cap.isPickable = false;
      this.staticMeshes.push(mtn, cap);
    }
    // Clouds
    const cloudMat = new BABYLON.StandardMaterial('cloudMat', s);
    cloudMat.diffuseColor = new BABYLON.Color3(1, 1, 1); cloudMat.alpha = 0.55; cloudMat.specularColor = new BABYLON.Color3(0, 0, 0);
    for (let i = 0; i < 14; i++) {
      const c = BABYLON.MeshBuilder.CreateIcoSphere('cloud' + i, { radius: 40 + r() * 55, subdivisions: 1 }, s);
      c.scaling.y = 0.32;
      c.position = new BABYLON.Vector3((r() - 0.5) * 2600, 230 + r() * 120, (r() - 0.5) * 2600);
      c.material = cloudMat; c.isPickable = false;
      this.clouds.push(c);
    }
  }

  setShadows(mode: string, lowPower: boolean) { this.enableShadows(mode !== 'off' && !lowPower); }
  enableShadows(on: boolean) {
    // One ShadowGenerator is created at startup; shadowEnabled toggles its cost.
    this.sun.shadowEnabled = on;
  }

  // ---------- chunk streaming ----------
  update(center: BABYLON.Vector3, dt: number) {
    const pcx = Math.round(center.x / CHUNK), pcz = Math.round(center.z / CHUNK);
    // build desired list
    const want = new Set<string>();
    for (let dx = -this.radiusChunks; dx <= this.radiusChunks; dx++)
      for (let dz = -this.radiusChunks; dz <= this.radiusChunks; dz++)
        want.add(`${pcx + dx},${pcz + dz}`);
    for (const key of [...this.chunks.keys()]) if (!want.has(key)) this.disposeChunk(key);
    this.queue = this.queue.filter(q => want.has(`${q.cx},${q.cz}`));
    for (let dx = -this.radiusChunks; dx <= this.radiusChunks; dx++) for (let dz = -this.radiusChunks; dz <= this.radiusChunks; dz++) {
      const cx = pcx + dx, cz = pcz + dz, key = `${cx},${cz}`;
      if (!this.chunks.has(key) && !this.queue.some(q => q.cx === cx && q.cz === cz))
        this.queue.push({ cx, cz, d: Math.hypot(dx, dz) });
    }
    this.queue.sort((a, b) => a.d - b.d);
    const t0 = performance.now();
    let built = 0;
    while (this.queue.length && built < 2 && performance.now() - t0 < 10) {
      const q = this.queue.shift()!;
      if (!this.chunks.has(`${q.cx},${q.cz}`)) { this.buildChunk(q.cx, q.cz); built++; }
    }
    // clouds drift
    for (const c of this.clouds) { c.position.x += dt * 2.2; if (c.position.x - center.x > 1500) c.position.x -= 2600; }
    // traffic light phase (14s cycle: 6 green EW, 1 yellow, 6 green NS, 1 yellow)
    this.tlPhase = (this.tlPhase + dt) % 14;
    const ph = this.tlPhase;
    const ewGreen = ph < 6, yellow = (ph >= 6 && ph < 7) || ph >= 13;
    this.tlGreen.emissiveColor = new BABYLON.Color3(0, ewGreen ? 0.85 : 0.04, 0.1);
    this.tlYellow.emissiveColor = new BABYLON.Color3(yellow ? 0.9 : 0.04, yellow ? 0.65 : 0.03, 0);
    this.tlRed.emissiveColor = new BABYLON.Color3(!ewGreen && !yellow ? 0.9 : 0.05, 0, 0);
  }

  private disposeChunk(key: string) {
    const ch = this.chunks.get(key); if (!ch) return;
    for (const m of ch.meshes) m.dispose(false, false);
    this.chunks.delete(key);
  }
  loadedCount() { return this.chunks.size; }
  allColliders(): Collider[] {
    const out: Collider[] = [];
    for (const ch of this.chunks.values()) out.push(...ch.colliders);
    return out;
  }
  collideCircle(pos: BABYLON.Vector3, radius: number, colliders?: Collider[]): BABYLON.Vector3 {
    const list = colliders || this.allColliders();
    let x = pos.x, z = pos.z;
    for (const c of list) {
      if (x > c.minX - radius && x < c.maxX + radius && z > c.minZ - radius && z < c.maxZ + radius) {
        const dxl = x - (c.minX - radius), dxr = (c.maxX + radius) - x;
        const dzl = z - (c.minZ - radius), dzr = (c.maxZ + radius) - z;
        const m = Math.min(dxl, dxr, dzl, dzr);
        if (m === dxl) x = c.minX - radius; else if (m === dxr) x = c.maxX + radius;
        else if (m === dzl) z = c.minZ - radius; else z = c.maxZ + radius;
      }
    }
    return new BABYLON.Vector3(x, pos.y, z);
  }

  private box(parent: BABYLON.Mesh[], name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: BABYLON.Material, ry = 0, cast = true): BABYLON.Mesh {
    const m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    m.position.set(x, y, z); m.rotation.y = ry; m.material = mat; m.receiveShadows = true; m.isPickable = false;
    parent.push(m); return m;
  }

  private buildChunk(cx: number, cz: number) {
    const key = `${cx},${cz}`;
    const meshes: BABYLON.Mesh[] = [];
    const colliders: Collider[] = [];
    const x0 = cx * CHUNK - CHUNK / 2, z0 = cz * CHUNK - CHUNK / 2;
    const cxm = cx * CHUNK, czm = cz * CHUNK;
    const region = regionAt(cxm, czm);
    const r = rng(Math.floor(hash2(cx, cz) * 1e9) + 7);

    // ---- terrain sheet conforming to groundHeight ----
    const ground = BABYLON.MeshBuilder.CreateGround('terr_' + key, { width: CHUNK + 2, height: CHUNK + 2, subdivisionsX: 10, subdivisionsY: 10, updatable: true }, this.scene);
    const pos = ground.getVerticesData(BABYLON.VertexBuffer.PositionKind)!;
    for (let i = 0; i < pos.length; i += 3) {
      const wx = x0 + pos[i] + CHUNK / 2 + 0; // local->world (ground centered at chunk center below)
      const wz = z0 + pos[i + 2] + CHUNK / 2 + 0;
      pos[i + 1] = groundHeight(wx, wz);
    }
    ground.updateVerticesData(BABYLON.VertexBuffer.PositionKind, pos);
    ground.position.set(cxm, 0, czm);
    ground.material = region === 'coast' ? this.mats.sand : region === 'desert' ? this.mats.dirt : region === 'blackridge' ? this.mats.rock : region === 'greenfield' ? this.mats.grass : this.mats.sidewalk;
    ground.receiveShadows = true; ground.isPickable = false;
    meshes.push(ground);

    const urban = isUrban(cxm, czm) || (region === 'greenfield' && Math.abs(cxm - 120) < 300 && Math.abs(czm - 560) < 300);
    const ruralRoad = !urban && region !== 'coast' && hash2(cx * 3 + 1, cz * 5 + 2) < 0.55;

    if (urban) {
      // road strips along the 48m grid inside/around this chunk
      const roadAt = (alongX: boolean, line: number, off: number) => {
        const len = CHUNK + 2, wid = 11;
        const road = BABYLON.MeshBuilder.CreateGround('road_' + key + line + alongX, { width: alongX ? len : wid, height: alongX ? wid : len, subdivisionsX: alongX ? 8 : 1, subdivisionsY: alongX ? 1 : 8, updatable: true }, this.scene);
        const p = road.getVerticesData(BABYLON.VertexBuffer.PositionKind)!;
        for (let i = 0; i < p.length; i += 3) {
          const wx = alongX ? cxm + p[i] : line + p[i];
          const wz = alongX ? line + p[i + 2] : czm + p[i + 2];
          p[i + 1] = groundHeight(wx, wz) + off;
        }
        road.updateVerticesData(BABYLON.VertexBuffer.PositionKind, p);
        road.position.set(alongX ? cxm : line, 0, alongX ? line : czm);
        road.material = alongX ? this.mats.roadEW : this.mats.road;
        road.receiveShadows = true; road.isPickable = false;
        meshes.push(road);
      };
      for (let i = -1; i <= 1; i++) {
        roadAt(true, czm + i * ROAD + (czm % ROAD === 0 ? 0 : 0), 0.07);
        roadAt(false, cxm + i * ROAD, 0.1);
      }
      // correct road line positions (multiples of 48)
      // (roads drawn above at chunk-relative offsets; visually aligned to grid because chunk=96=2*48)
    } else if (ruralRoad) {
      const horizontal = hash2(cx, cz + 9) < 0.5;
      const road = BABYLON.MeshBuilder.CreateGround('rroad_' + key, { width: horizontal ? CHUNK + 2 : 8, height: horizontal ? 8 : CHUNK + 2, subdivisionsX: horizontal ? 10 : 1, subdivisionsY: horizontal ? 1 : 10, updatable: true }, this.scene);
      const p = road.getVerticesData(BABYLON.VertexBuffer.PositionKind)!;
      for (let i = 0; i < p.length; i += 3) {
        const wx = horizontal ? cxm + p[i] : cxm + p[i];
        const wz = horizontal ? czm + p[i + 2] : czm + p[i + 2];
        p[i + 1] = groundHeight(wx, wz) + 0.08;
      }
      road.updateVerticesData(BABYLON.VertexBuffer.PositionKind, p);
      road.position.set(cxm, 0, czm); road.material = this.mats.dirt; road.receiveShadows = true; road.isPickable = false;
      meshes.push(road);
    }

    if (urban) {
      // 2x2 blocks of 48m cells
      for (let bx = 0; bx < 2; bx++) for (let bz = 0; bz < 2; bz++) {
        const cellX = x0 + bx * ROAD + ROAD / 2, cellZ = z0 + bz * ROAD + ROAD / 2;
        const cr = rng(Math.floor(hash2(cx * 2 + bx, cz * 2 + bz) * 1e9) + 3);
        const distC = Math.hypot(cellX, cellZ);
        const kindRoll = cr();
        // pavement slab (footpath)
        const slab = BABYLON.MeshBuilder.CreateGround('slab', { width: ROAD - 11, height: ROAD - 11, subdivisionsX: 2, subdivisionsY: 2 }, this.scene);
        slab.position.set(cellX, 0.13, cellZ); slab.material = this.mats.sidewalk; slab.receiveShadows = true; slab.isPickable = false;
        meshes.push(slab);

        if (kindRoll < 0.16) { // park
          const n = 5 + Math.floor(cr() * 5);
          for (let i = 0; i < n; i++) this.tree(meshes, colliders, cellX + (cr() - 0.5) * 30, cellZ + (cr() - 0.5) * 30, 0.9 + cr() * 0.5, region);
          const lawn = BABYLON.MeshBuilder.CreateGround('lawn', { width: 30, height: 30 }, this.scene);
          lawn.position.set(cellX, 0.18, cellZ); lawn.material = this.mats.grass; lawn.receiveShadows = true; lawn.isPickable = false; meshes.push(lawn);
          continue;
        }
        if (region === 'ironport') {
          if (kindRoll < 0.62) { // container yard
            const cols = ['#b03a2e', '#2471a3', '#1e8449', '#d4820a', '#7d3c98'];
            for (let i = 0; i < 7; i++) {
              const cm = this.mat('cont_' + key + i, cols[Math.floor(cr() * cols.length)], { rough: 0.6, spec: 0.3 });
              const wx = cellX + (cr() - 0.5) * 26, wz = cellZ + (cr() - 0.5) * 26;
              const lvl = cr() < 0.35 ? 2 : 1;
              for (let L = 0; L < lvl; L++) this.box(meshes, 'container', 12, 2.6, 2.5, wx, 1.4 + L * 2.65, wz, cm, cr() < 0.5 ? 0 : Math.PI / 2);
              colliders.push({ minX: wx - 6.2, maxX: wx + 6.2, minZ: wz - 1.6, maxZ: wz + 1.6 });
            }
          } else { // warehouse
            const w = 22 + cr() * 10, d = 16 + cr() * 8, h = 7 + cr() * 3;
            this.box(meshes, 'warehouse', w, h, d, cellX, h / 2 + 0.15, cellZ, this.mats.metal);
            this.box(meshes, 'warehouseRoof', w + 1, 0.5, d + 1, cellX, h + 0.35, cellZ, this.mats.roof);
            colliders.push({ minX: cellX - w / 2, maxX: cellX + w / 2, minZ: cellZ - d / 2, maxZ: cellZ + d / 2 });
          }
          continue;
        }
        // city buildings: 1 tower or 2-3 mid-rise
        const downtown = distC < 230;
        const tower = downtown && cr() < 0.45;
        const spots = tower ? [[0, 0]] : cr() < 0.55 ? [[-9, -8], [10, 9]] : [[-9, -9], [10, -9], [0, 10]];
        for (const [ox, oz] of spots) {
          const wx = cellX + ox, wz = cellZ + oz;
          const w = tower ? 20 + cr() * 8 : 12 + cr() * 7;
          const d = tower ? 20 + cr() * 8 : 12 + cr() * 7;
          const hgt = tower ? 34 + cr() * 34 : downtown ? 12 + cr() * 16 : 6 + cr() * 9;
          const fm = this.windowMats[Math.floor(cr() * this.windowMats.length)];
          const b = this.box(meshes, 'bldg_' + key, w, hgt, d, wx, hgt / 2 + 0.12, wz, fm);
          b.computeWorldMatrix(true);
          this.box(meshes, 'bldgRoof', w + 0.7, 0.7, d + 0.7, wx, hgt + 0.45, wz, this.mats.roof);
          if (cr() < 0.5) this.box(meshes, 'roofAC', 3 + cr() * 3, 1.4, 3, wx + (cr() - 0.5) * w * 0.5, hgt + 1.3, wz + (cr() - 0.5) * d * 0.5, this.mats.metal);
          // ground-floor storefront + awning
          if (hgt > 7 && cr() < 0.6) {
            this.box(meshes, 'shopfront', w * 0.8, 3.4, 1.2, wx, 1.8, wz + d / 2 + 0.4, this.mats.glassDark, 0, false);
            const signNames = ['TEA • DHABA', 'SUNSET CAFÉ', 'AURORA BANK', 'GARAGE', 'NOVA MALL'];
            const st = this.signTex[signNames[Math.floor(cr() * signNames.length)]];
            let sm = this.signMatCache.get('shop_' + st.name);
            if (!sm) { sm = new BABYLON.StandardMaterial('signMat', this.scene); sm.emissiveColor = new BABYLON.Color3(0.5, 0.5, 0.5); this.signMatCache.set('shop_' + st.name, sm); }
            sm.diffuseTexture = st; sm.emissiveTexture = st;
            this.box(meshes, 'signboard', w * 0.7, 1.5, 0.25, wx, 4.1, wz + d / 2 + 0.55, sm, 0, false);
          }
          colliders.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2 });
        }
        // corner trees
        if (cr() < 0.8) this.tree(meshes, colliders, cellX - 17, cellZ + 17, 0.8 + cr() * 0.4, region);
        if (cr() < 0.8) this.tree(meshes, colliders, cellX + 17, cellZ - 17, 0.8 + cr() * 0.4, region);
      }
      // streetlights + traffic lights along this chunk's roads
      for (let i = -1; i <= 1; i++) {
        for (let j = 0; j < 4; j++) {
          const lx = x0 + j * 24 + 12;
          this.streetlight(meshes, lx, czm + i * ROAD + 6.4);
          this.streetlight(meshes, cxm + i * ROAD + 6.4, z0 + j * 24 + 12);
        }
        if (hash2(cx + i, cz) < 0.7) this.trafficLight(meshes, cxm + i * ROAD + 7, czm + i * ROAD + 7);
      }
    } else if (region === 'greenfield') {
      const village = Math.abs(cxm - 120) < 300 && Math.abs(czm - 560) < 300;
      const n = village ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const wx = cxm + (r() - 0.5) * 70, wz = czm + (r() - 0.5) * 70;
        const hy = groundHeight(wx, wz);
        if (hash2(cx * 7 + i, cz * 3 + i) < 0.3 + (village ? 0.35 : 0)) {
          // house: walls + prism roof
          const w = 6 + r() * 3, d = 5 + r() * 2.5, h = 3 + r() * 1.2;
          const wallCol = ['#d9c8a9', '#c9b8e8', '#a8d8b9', '#f0d0a8'][Math.floor(r() * 4)];
          const wm = this.mat('house_' + key + i, wallCol);
          this.box(meshes, 'house', w, h, d, wx, hy + h / 2, wz, wm);
          const roof = BABYLON.MeshBuilder.CreateCylinder('hroof', { height: d + 0.8, diameter: w * 0.78, tessellation: 3 }, this.scene);
          roof.rotation.x = Math.PI / 2; roof.rotation.y = Math.PI;
          roof.position.set(wx, hy + h + w * 0.16, wz);
          roof.material = this.mat('roofCol_' + key + i, '#a0522d'); roof.receiveShadows = true; roof.isPickable = false;
          meshes.push(roof);
          colliders.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2 });
        } else {
          // crop field
          const fw = 26 + r() * 24, fd = 20 + r() * 20;
          const fm2 = this.mat('field_' + key + i, r() < 0.5 ? '#d9b84a' : '#5da244');
          const fld = BABYLON.MeshBuilder.CreateGround('field', { width: fw, height: fd, subdivisionsX: 6, subdivisionsY: 6, updatable: true }, this.scene);
          const p = fld.getVerticesData(BABYLON.VertexBuffer.PositionKind)!;
          for (let k = 0; k < p.length; k += 3) p[k + 1] = groundHeight(wx + p[k], wz + p[k + 2]) + 0.12;
          fld.updateVerticesData(BABYLON.VertexBuffer.PositionKind, p);
          fld.position.set(wx, 0, wz); fld.material = fm2; fld.receiveShadows = true; fld.isPickable = false;
          meshes.push(fld);
          if (r() < 0.6) { // hay bale
            const bale = BABYLON.MeshBuilder.CreateCylinder('bale', { height: 1.4, diameter: 1.6, tessellation: 10 }, this.scene);
            bale.rotation.z = Math.PI / 2;
            bale.position.set(wx + (r() - 0.5) * fw * 0.6, groundHeight(wx, wz) + 0.9, wz + (r() - 0.5) * fd * 0.6);
            bale.material = this.mats.dirt; bale.isPickable = false; meshes.push(bale);
          }
        }
      }
      for (let i = 0; i < 5; i++) this.tree(meshes, colliders, cxm + (r() - 0.5) * 84, czm + (r() - 0.5) * 84, 0.9 + r() * 0.6, region);
    } else if (region === 'coast') {
      const beach = cxm > -640;
      for (let i = 0; i < (beach ? 7 : 2); i++) {
        const wx = cxm + (r() - 0.5) * 84, wz = czm + (r() - 0.5) * 84;
        if (groundHeight(wx, wz) < -0.6) continue;
        this.tree(meshes, colliders, wx, wz, 0.9 + r() * 0.5, 'coast');
      }
      if (beach && r() < 0.5) { // umbrella
        const wx = cxm + (r() - 0.5) * 60, wz = czm + (r() - 0.5) * 60;
        const y = groundHeight(wx, wz);
        const um = this.mat('umbrella_' + key, ['#ff5348', '#00b8d9', '#ffb03a'][Math.floor(r() * 3)]);
        const cone = BABYLON.MeshBuilder.CreateCylinder('umbrella', { height: 0.5, diameter: 3.4, tessellation: 8 }, this.scene);
        cone.position.set(wx, y + 2, wz); cone.material = um; cone.isPickable = false; meshes.push(cone);
        this.box(meshes, 'umbPole', 0.12, 2, 0.12, wx, y + 1, wz, this.mats.metal, 0, false);
      }
    } else if (region === 'blackridge') {
      for (let i = 0; i < 10; i++) {
        const wx = cxm + (r() - 0.5) * 88, wz = czm + (r() - 0.5) * 88;
        this.tree(meshes, colliders, wx, wz, 1 + r() * 0.8, 'blackridge');
      }
      for (let i = 0; i < 4; i++) { // rocks
        const wx = cxm + (r() - 0.5) * 84, wz = czm + (r() - 0.5) * 84;
        const rock = BABYLON.MeshBuilder.CreateIcoSphere('rock', { radius: 1 + r() * 2.4, subdivisions: 1 }, this.scene);
        rock.position.set(wx, groundHeight(wx, wz) + 0.5, wz);
        rock.rotation.set(r() * 3, r() * 3, r() * 3);
        rock.material = this.mats.rock; rock.receiveShadows = true; rock.isPickable = false;
        meshes.push(rock);
        colliders.push({ minX: wx - 1.6, maxX: wx + 1.6, minZ: wz - 1.6, maxZ: wz + 1.6 });
      }
    } else if (region === 'desert') {
      for (let i = 0; i < 4; i++) { // cacti
        const wx = cxm + (r() - 0.5) * 84, wz = czm + (r() - 0.5) * 84, y = groundHeight(wx, wz);
        const c = BABYLON.MeshBuilder.CreateCylinder('cactus', { height: 2.6 + r() * 1.6, diameter: 0.55, tessellation: 7 }, this.scene);
        c.position.set(wx, y + 1.5, wz); c.material = this.mats.pine; c.isPickable = false; meshes.push(c);
        colliders.push({ minX: wx - 0.5, maxX: wx + 0.5, minZ: wz - 0.5, maxZ: wz + 0.5 });
      }
      if (r() < 0.35) { // abandoned ruin
        const wx = cxm + (r() - 0.5) * 60, wz = czm + (r() - 0.5) * 60, y = groundHeight(wx, wz);
        this.box(meshes, 'ruin', 9, 4.5, 7, wx, y + 2.2, wz, this.mats.dirt);
        colliders.push({ minX: wx - 4.5, maxX: wx + 4.5, minZ: wz - 3.5, maxZ: wz + 3.5 });
      }
    } else if (region === 'airport') {
      // runway along the chunk diagonal strip near POI center handled by landmark chunk; elsewhere hangars/fields
      if (r() < 0.4) {
        const wx = cxm + (r() - 0.5) * 60, wz = czm + (r() - 0.5) * 60;
        this.box(meshes, 'hangar', 26, 9, 18, wx, 4.6, wz, this.mats.metal);
        this.box(meshes, 'hangarDoor', 20, 6, 0.6, wx, 3, wz + 9.2, this.mats.glassDark, 0, false);
        colliders.push({ minX: wx - 13, maxX: wx + 13, minZ: wz - 9, maxZ: wz + 9 });
      } else {
        for (let i = 0; i < 3; i++) this.tree(meshes, colliders, cxm + (r() - 0.5) * 80, czm + (r() - 0.5) * 80, 1, region);
      }
    }

    this.buildLandmarks(meshes, colliders, cx, cz);
    const merged = this.mergeChunkMeshes(meshes);
    this.chunks.set(key, { key, cx, cz, meshes: merged, colliders });
  }

  private tree(meshes: BABYLON.Mesh[], colliders: Collider[], x: number, z: number, s: number, region: string) {
    const y = groundHeight(x, z);
    if (region === 'coast' && y < -0.4) return;
    if (region === 'coast') { // palm: leaning trunk + fronds
      const trunk = BABYLON.MeshBuilder.CreateCylinder('palmTrunk', { height: 5.2 * s, diameter: 0.4 * s, tessellation: 6 }, this.scene);
      trunk.position.set(x, y + 2.5 * s, z); trunk.rotation.z = 0.22;
      trunk.material = this.mats.trunk; trunk.isPickable = false; meshes.push(trunk);
      for (let i = 0; i < 5; i++) {
        const frond = BABYLON.MeshBuilder.CreateCylinder('frond', { height: 2.8 * s, diameter: 0.5 * s, tessellation: 4 }, this.scene);
        frond.position.set(x - 0.5 * s + Math.cos(i * 1.26) * 1.1 * s, y + 5.1 * s, z + Math.sin(i * 1.26) * 1.1 * s);
        frond.rotation.z = Math.PI / 2.4; frond.rotation.y = -i * 1.26;
        frond.material = this.mats.leaf2; frond.scaling.z = 0.25; frond.isPickable = false; meshes.push(frond);
      }
    } else if (region === 'blackridge') { // pine
      const trunk = BABYLON.MeshBuilder.CreateCylinder('pineTrunk', { height: 2.4 * s, diameter: 0.4 * s, tessellation: 6 }, this.scene);
      trunk.position.set(x, y + 1.2 * s, z); trunk.material = this.mats.trunk; trunk.isPickable = false; meshes.push(trunk);
      for (let i = 0; i < 3; i++) {
        const cone = BABYLON.MeshBuilder.CreateCylinder('pineCone', { height: 2.6 * s, diameter: (3.4 - i * 0.8) * s, tessellation: 8 }, this.scene);
        cone.position.set(x, y + (2.6 + i * 1.5) * s, z); cone.material = this.mats.pine; cone.isPickable = false; meshes.push(cone);
      }
    } else {
      const trunk = BABYLON.MeshBuilder.CreateCylinder('trunk', { height: 2.2 * s, diameter: 0.42 * s, tessellation: 6 }, this.scene);
      trunk.position.set(x, y + 1.1 * s, z); trunk.material = this.mats.trunk; trunk.isPickable = false; meshes.push(trunk);
      const canopy = BABYLON.MeshBuilder.CreateIcoSphere('canopy', { radius: 1.9 * s, subdivisions: 1 }, this.scene);
      canopy.position.set(x, y + (3.2 + 0.5 * s) * s, z); canopy.scaling.y = 0.85;
      canopy.material = Math.abs(x) % 2 < 1 ? this.mats.leaf : this.mats.leaf2; canopy.isPickable = false; meshes.push(canopy);
    }
    colliders.push({ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5 });
  }

  private streetlight(meshes: BABYLON.Mesh[], x: number, z: number) {
    const y = groundHeight(x, z);
    const pole = BABYLON.MeshBuilder.CreateCylinder('lampPole', { height: 6, diameter: 0.22, tessellation: 6 }, this.scene);
    pole.position.set(x, y + 3, z); pole.material = this.mats.metal; pole.isPickable = false; meshes.push(pole);
    this.box(meshes, 'lampArm', 1.9, 0.14, 0.14, x - 0.8, y + 5.9, z, this.mats.metal, 0, false);
    this.box(meshes, 'lampHead', 1.1, 0.18, 0.4, x - 1.7, y + 5.85, z, this.lampHeadMat, 0, false);
  }
  private trafficLight(meshes: BABYLON.Mesh[], x: number, z: number) {
    const y = groundHeight(x, z);
    const pole = BABYLON.MeshBuilder.CreateCylinder('tlPole', { height: 4.6, diameter: 0.24, tessellation: 6 }, this.scene);
    pole.position.set(x, y + 2.3, z); pole.material = this.mats.pole; pole.isPickable = false; meshes.push(pole);
    this.box(meshes, 'tlBox', 0.5, 1.5, 0.5, x, y + 4.4, z, this.mats.pole, 0, false);
    const cols: [BABYLON.StandardMaterial, number][] = [[this.tlRed, 0.45], [this.tlYellow, 0], [this.tlGreen, -0.45]];
    for (const [m, dy] of cols) {
      const bulb = BABYLON.MeshBuilder.CreateSphere('tlBulb', { diameter: 0.34, segments: 8 }, this.scene);
      bulb.position.set(x - 0.3, y + 4.4 + dy, z); bulb.material = m; bulb.isPickable = false; meshes.push(bulb);
    }
  }

  private mergeChunkMeshes(meshes: BABYLON.Mesh[]): BABYLON.Mesh[] {
    const skipName = ['terr_', 'road_', 'rroad_', 'slab', 'lawn', 'field', 'runway', 'pool', 'sea'];
    const skipMat = ['waterMat', 'signMat'];
    const keep: BABYLON.Mesh[] = [];
    const groups = new Map<string, BABYLON.Mesh[]>();
    const seen = new Set<BABYLON.Mesh>();
    for (const m of meshes) {
      if (seen.has(m)) continue; seen.add(m);
      const mn = m.material?.name || '';
      const skip = m.parent !== null || !m.material || skipName.some(p => m.name.startsWith(p)) || skipMat.includes(mn) || mn.startsWith('lmSign');
      if (skip) { keep.push(m); continue; }
      const g = groups.get(mn) || [];
      g.push(m); groups.set(mn, g);
    }
    for (const [matName, group] of groups) {
      if (group.length < 3) { keep.push(...group); continue; }
      try {
        for (const m of group) { m.computeWorldMatrix(true); m.bakeCurrentTransformIntoVertices(); }
        const merged = BABYLON.Mesh.MergeMeshes(group, true);
        if (merged) { merged.name = 'merged_' + matName; merged.receiveShadows = true; merged.isPickable = false; keep.push(merged); }
        else keep.push(...group);
      } catch { keep.push(...group); }
    }
    return keep;
  }
  private landmarkSign(meshes: BABYLON.Mesh[], text: string, x: number, y: number, z: number, w = 14, ry = 0) {
    const tex = this.signTex[text]; if (!tex) return;
    let sm = this.signMatCache.get('lm_' + text);
    if (!sm) { sm = new BABYLON.StandardMaterial('lmSign_' + text, this.scene); sm.emissiveColor = new BABYLON.Color3(0.65, 0.65, 0.65); this.signMatCache.set('lm_' + text, sm); }
    sm.diffuseTexture = tex; sm.emissiveTexture = tex;
    this.box(meshes, 'lmSign', w, w * 0.19, 0.3, x, y, z, sm, ry, false);
  }

  private buildLandmarks(meshes: BABYLON.Mesh[], colliders: Collider[], cx: number, cz: number) {
    const inChunk = (x: number, z: number) => Math.round(x / CHUNK) === cx && Math.round(z / CHUNK) === cz;
    const C = (minX: number, maxX: number, minZ: number, maxZ: number) => colliders.push({ minX, maxX, minZ, maxZ });

    if (inChunk(24, -72)) { // BharatWeb Tower
      const x = 24, z = -72, h = 72;
      this.box(meshes, 'bharatwebTower', 24, h, 24, x, h / 2, z, this.windowMats[1]);
      this.box(meshes, 'bwRoof', 26, 2, 26, x, h + 1, z, this.mats.roof);
      this.landmarkSign(meshes, 'BHARATWEB', x, h - 6, z + 12.3, 20);
      this.landmarkSign(meshes, 'BHARATWEB', x, h - 6, z - 12.3, 20, Math.PI);
      C(x - 12, x + 12, z - 12, z + 12);
    }
    if (inChunk(-72, -120)) { // Police HQ
      const x = -72, z = -120;
      this.box(meshes, 'policeHQ', 30, 16, 20, x, 8, z, this.windowMats[3]);
      this.landmarkSign(meshes, 'POLICE', x, 13.5, z + 10.3, 18);
      this.box(meshes, 'phRoof', 32, 1.2, 22, x, 16.6, z, this.mats.roof);
      // blue beacon
      const bc = BABYLON.MeshBuilder.CreateSphere('policeBeacon', { diameter: 1.6, segments: 10 }, this.scene);
      bc.position.set(x, 18.4, z); bc.material = this.tlRed; bc.isPickable = false; meshes.push(bc);
      C(x - 15, x + 15, z - 10, z + 10);
    }
    if (inChunk(168, -72)) { // Hospital — white block + red cross
      const x = 168, z = -72;
      this.box(meshes, 'hospital', 28, 20, 18, x, 10, z, this.windowMats[0]);
      this.landmarkSign(meshes, 'HOSPITAL', x, 17, z + 9.3, 18);
      const crossMat = this.mat('crossMat', '#ffffff', { emissive: '#ff2233' });
      this.box(meshes, 'crossV', 1.2, 5, 0.4, x, 21.5, z + 9.2, crossMat, 0, false);
      this.box(meshes, 'crossH', 5, 1.2, 0.4, x, 21.5, z + 9.2, crossMat, 0, false);
      C(x - 14, x + 14, z - 9, z + 9);
    }
    if (inChunk(72, 72)) { // AOW Garage + dealership canopy
      const x = 72, z = 72;
      this.box(meshes, 'garageBldg', 26, 8, 16, x, 4, z - 6, this.windowMats[4]);
      this.landmarkSign(meshes, 'GARAGE', x, 7.2, z + 2.3, 18);
      const canopy = this.box(meshes, 'garageCanopy', 30, 0.5, 18, x, 5.4, z + 10, this.mats.white);
      canopy.rotation.x = 0.06;
      for (const ox of [-13, 13]) this.box(meshes, 'canopyPole', 0.5, 5.4, 0.5, x + ox, 2.7, z + 17, this.mats.metal, 0, false);
      C(x - 13, x + 13, z - 14, z + 2);
    }
    if (inChunk(-24, -24)) { // Nova Mall
      const x = -24, z = -24;
      this.box(meshes, 'mall', 34, 14, 26, x, 7, z, this.windowMats[2]);
      this.landmarkSign(meshes, 'NOVA MALL', x, 12.4, z + 13.3, 24);
      this.box(meshes, 'mallRoof', 36, 1.4, 28, x, 14.6, z, this.mats.roof);
      C(x - 17, x + 17, z - 13, z + 13);
    }
    if (inChunk(120, 24)) { // Fuel station
      const x = 120, z = 24;
      this.box(meshes, 'fuelBldg', 16, 5, 10, x, 2.6, z - 4, this.white2());
      this.landmarkSign(meshes, 'FUEL 24×7', x, 6.4, z + 1.3, 14);
      this.box(meshes, 'fuelCanopy', 20, 0.45, 12, x, 4.8, z + 6, this.mats.white);
      for (const ox of [-8, 8]) this.box(meshes, 'fuelPole', 0.4, 4.8, 0.4, x + ox, 2.4, z + 10, this.mats.metal, 0, false);
      C(x - 8, x + 8, z - 9, z + 1);
    }
    if (inChunk(-520, 120)) { // Sunset Pier — deck into the sea
      for (let i = 0; i < 9; i++) {
        const x = -470 - i * 14, y = Math.max(groundHeight(x, 120), -1.2);
        this.box(meshes, 'pierDeck', 14.5, 0.5, 7, x, y + 1.6, 120, this.mats.crossArm, 0, false);
        this.box(meshes, 'pierPost', 0.5, 4, 0.5, x - 6, y, 117, this.mats.trunk, 0, false);
        this.box(meshes, 'pierPost2', 0.5, 4, 0.5, x - 6, y, 123, this.mats.trunk, 0, false);
      }
    }
    if (inChunk(1050, -1050)) { // Airport runway + terminal + plane
      const x = 1050, z = -1050;
      const runway = BABYLON.MeshBuilder.CreateGround('runway', { width: 700, height: 46, subdivisionsX: 12, subdivisionsY: 1 }, this.scene);
      runway.position.set(x, 0.25, z - 120); runway.material = this.mats.road; runway.receiveShadows = true; runway.isPickable = false; meshes.push(runway);
      this.box(meshes, 'terminal', 90, 14, 26, x, 7, z + 40, this.windowMats[1]);
      this.landmarkSign(meshes, 'AURORA INTL', x, 12, z + 53.3, 40);
      C(x - 45, x + 45, z + 27, z + 53);
      // parked aircraft (stylized original)
      const plane = new BABYLON.TransformNode('plane', this.scene);
      const fus = BABYLON.MeshBuilder.CreateCylinder('fus', { height: 34, diameter: 4.2, tessellation: 12 }, this.scene);
      fus.rotation.z = Math.PI / 2; fus.material = this.mats.white; fus.isPickable = false; meshes.push(fus);
      const wing = BABYLON.MeshBuilder.CreateBox('wing', { width: 6, height: 0.4, depth: 30 }, this.scene);
      wing.position.y = -0.6; wing.material = this.mats.metal; wing.isPickable = false; meshes.push(wing);
      const tail = BABYLON.MeshBuilder.CreateBox('tailfin', { width: 0.4, height: 6, depth: 5 }, this.scene);
      tail.position.set(-15, 2.6, 0); tail.material = this.mat('tailMat', '#1677FF'); tail.isPickable = false; meshes.push(tail);
      for (const m of [fus, wing, tail]) { m.parent = plane; }
      plane.position.set(x - 60, 3.4, z - 60); plane.rotation.y = 0.4;
      meshes.push(fus, wing, tail);
      C(x - 80, x - 40, z - 72, z - 46);
    }
    if (inChunk(430, -430)) { // Avinash Heights mansion
      const x = 430, z = -430, y = groundHeight(x, z);
      this.box(meshes, 'mansion', 26, 9, 18, x, y + 4.6, z, this.white2());
      this.box(meshes, 'mansionRoof', 28, 1, 20, x, y + 9.6, z, this.mats.roof);
      const pool = BABYLON.MeshBuilder.CreateGround('pool', { width: 16, height: 8 }, this.scene);
      pool.position.set(x + 4, y + 0.35, z + 22); pool.material = this.mats.water; pool.isPickable = false; meshes.push(pool);
      const pad = BABYLON.MeshBuilder.CreateCylinder('helipad', { height: 0.5, diameter: 11, tessellation: 18 }, this.scene);
      pad.position.set(x - 24, y + 0.3, z + 10); pad.material = this.mats.roof; pad.isPickable = false; meshes.push(pad);
      this.landmarkSign(meshes, 'AOW HQ', x, y + 8, z + 9.3, 16);
      C(x - 13, x + 13, z - 9, z + 9);
    }
    if (inChunk(-760, 720)) { // AOW Island stunt park structures
      const x = -760, z = 720, y = groundHeight(x, z);
      for (let i = 0; i < 3; i++) { // mega ramps
        const ramp = BABYLON.MeshBuilder.CreateBox('ramp' + i, { width: 7, height: 0.6, depth: 16 }, this.scene);
        ramp.position.set(x - 30 + i * 30, y + 2.2, z - 20); ramp.rotation.x = -0.42;
        ramp.material = this.mats.metal; ramp.isPickable = false; meshes.push(ramp);
      }
      this.box(meshes, 'islandHQ', 18, 7, 12, x, y + 3.6, z + 35, this.windowMats[0]);
      this.landmarkSign(meshes, 'AOW HQ', x, y + 6.2, z + 41.3, 14);
      C(x - 9, x + 9, z + 29, z + 41);
      const ring = BABYLON.MeshBuilder.CreateCylinder('stuntBowl', { height: 1.2, diameter: 26, tessellation: 20 }, this.scene);
      ring.position.set(x + 45, y + 0.6, z + 20); ring.material = this.mats.roof; ring.isPickable = false; meshes.push(ring);
    }
  }
  private white2(): BABYLON.StandardMaterial { return this.mats.white; }
}
