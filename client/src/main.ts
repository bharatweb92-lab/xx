import './style.css';
import * as BABYLON from '@babylonjs/core';
import { Game } from './game/Game';
import { Controls } from './game/Controls';
import { GameAudio } from './game/Audio';
import { loadProfile, saveProfile, VEHICLE_CATALOG, fmtCash, Profile } from './game/Profile';
import { POIS, ROAD as ROAD_M } from './game/World';

function $<T extends HTMLElement = HTMLElement>(id: string): T { return document.getElementById(id) as T; }
const $$ = (sel: string) => [...document.querySelectorAll(sel)] as HTMLElement[];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const IS_TOUCH = window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;

const profile: Profile = loadProfile();
const audio = new GameAudio();
audio.volume = profile.settings.volume / 100;
const canvas = $<HTMLCanvasElement>('gameCanvas');
const controls = new Controls($('camArea'), canvas);
controls.touch.enabled = IS_TOUCH;
controls.onFirstGesture = () => audio.init();

let toastTimer = 0, bigTimer = 0;
function toast(msg: string) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  window.clearTimeout(toastTimer); toastTimer = window.setTimeout(() => el.classList.add('hidden'), 3400);
}
function bigMsg(text: string, kind: string) {
  const el = $('bigCenterMsg'); el.textContent = text; el.className = kind;
  window.clearTimeout(bigTimer); bigTimer = window.setTimeout(() => el.classList.add('hidden'), 2800);
}
function nova(msg: string) {
  $('novaMsg').textContent = `“${msg}” — NOVA`;
}
function appendChat(from: string, text: string, id: string) {
  const box = $('chatBox');
  const row = document.createElement('div');
  row.innerHTML = `<b></b> `;
  (row.querySelector('b') as HTMLElement).textContent = from + ':';
  row.appendChild(document.createTextNode(text));
  box.appendChild(row);
  while (box.children.length > 6) box.firstChild?.remove();
  window.setTimeout(() => row.remove(), 12000);
  const log = $('chatLog');
  const lrow = document.createElement('div');
  lrow.innerHTML = `<b></b> `;
  (lrow.querySelector('b') as HTMLElement).textContent = id === game?.net.myId ? 'You' : from;
  lrow.appendChild(document.createTextNode(text));
  log.appendChild(lrow);
  while (log.children.length > 60) log.firstChild?.remove();
  log.scrollTop = log.scrollHeight;
}

let game: Game;
try {
  game = new Game(canvas, profile, controls, audio, {
    toast, bigMsg, nova,
    chat: (from, text, id) => appendChat(from, text, id),
    onRoom: () => onRoomChanged(),
  });
} catch (err) {
  const f = $('fatalError');
  f.classList.remove('hidden');
  f.innerHTML = `<div><div class="logo-mark sm">AOW</div><p><b>WebGL could not start.</b></p><p>AOW needs a browser with WebGL enabled (Chrome, Edge, Firefox or Safari ≥ 15).</p><p>${String(err)}</p></div>`;
  throw err;
}
game.net.name = profile.character.name;

// ---------------- screen / panel management ----------------
let panelReturnPause = false;
function closeAllPanels() {
  $$('.panel').forEach(p => p.classList.add('hidden'));
  $('scrim').classList.add('hidden');
  if (panelReturnPause && game.mode === 'playing') { $('pauseMenu').classList.remove('hidden'); }
  panelReturnPause = false;
}
function openPanel(id: string) {
  panelReturnPause = game.paused && game.mode === 'playing';
  if (panelReturnPause) $('pauseMenu').classList.add('hidden');
  $$('.panel').forEach(p => p.classList.add('hidden'));
  $(id).classList.remove('hidden');
  $('scrim').classList.remove('hidden');
  game.controlsUnlockForUi();
  audio.click();
  hidePhone();
  if (id === 'panelGarage') renderGarage();
  if (id === 'panelCharacter') renderCharacterPanel();
  if (id === 'panelSettings') loadSettingsInputs();
  if (id === 'panelFounder') renderFounderStats();
}
$$('[data-close]').forEach(b => b.addEventListener('click', closeAllPanels));
$('scrim').addEventListener('click', closeAllPanels);

function showMenu() {
  $('boot').classList.add('hidden');
  $('menu').classList.remove('hidden');
  $('hud').classList.add('hidden');
  $('pauseMenu').classList.add('hidden');
  $('touchUI').classList.add('hidden');
  hidePhone();
  refreshMenuProfile();
}
function showHud() {
  $('menu').classList.add('hidden');
  $('boot').classList.add('hidden');
  $('hud').classList.remove('hidden');
  updateTouchVisibility(null);
  if (IS_TOUCH) tryFullscreen(false);
}
function refreshMenuProfile() {
  $('menuProfile').textContent = `Lv ${profile.level} • ${fmtCash(profile.cash)}`;
  $('hudCash').textContent = fmtCash(profile.cash);
}
function tryFullscreen(_enter: boolean) {
  try { if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined); } catch { /* noop */ }
}

// ---------------- net / rooms ----------------
let pendingStart = false;
let startFallbackTimer = 0;
function updateNetChip() {
  const chip = $('netStatus');
  if (game.net.connected && game.net.room) { chip.textContent = `● ROOM ${game.net.room.code} • ${game.net.room.count}/${game.net.room.max}`; chip.className = 'chip ok'; }
  else if (game.net.connected) { chip.textContent = '● SERVER CONNECTED'; chip.className = 'chip ok'; }
  else { chip.textContent = '○ OFFLINE READY — TAP PLAY ONLINE'; chip.className = 'chip'; }
}
function onRoomChanged() {
  updateNetChip();
  const room = game.net.room;
  if (room) {
    const invite = inviteLink(room.code);
    const res = $('createResult');
    res.classList.remove('hidden');
    res.innerHTML = `Room created!<br>Code: <code>${room.code}</code> &nbsp;•&nbsp; ${room.count}/${room.max} players<br>
      <span class="hint">${invite}</span><br>
      <button id="btnCopyInvite2" class="btn btn-sm">🔗 COPY INVITE LINK</button>
      <button id="btnEnterCreated" class="btn btn-sm btn-primary">▶ ENTER WORLD</button>`;
    $('btnCopyInvite2').addEventListener('click', () => copyText(invite));
    $('btnEnterCreated').addEventListener('click', () => { closeAllPanels(); startGameWorld(); });
    const rq = $('roomQuick');
    rq.classList.remove('hidden');
    rq.innerHTML = `👥 In room <code>${room.code}</code> — ${room.count} player(s). ${game.isHost() ? 'You are the HOST ★' : ''} <button id="btnQuickPlay" class="btn btn-sm btn-primary">▶ ENTER WORLD</button>`;
    $('btnQuickPlay').addEventListener('click', startGameWorld);
    renderPhone();
    if (pendingStart) { pendingStart = false; window.clearTimeout(startFallbackTimer); closeAllPanels(); startGameWorld(); }
  }
}
function inviteLink(code: string): string {
  return `${location.origin}${location.pathname}?room=${code}`;
}
async function copyText(t: string) {
  try { await navigator.clipboard.writeText(t); toast('🔗 Invite link copied — send it to your crew!'); }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta);
    ta.select(); try { document.execCommand('copy'); toast('🔗 Invite link copied!'); } catch { toast(t); }
    ta.remove();
  }
}
function ensureConnected(cb: () => void) {
  game.net.name = profile.character.name;
  if (game.net.connected) { cb(); return; }
  toast('Connecting to the AOW server…');
  game.net.connect((ok) => {
    if (ok) cb();
    else {
      toast('⚠ Multiplayer server unreachable right now — starting OFFLINE free roam (full game, bots-free city).');
      pendingStart = false;
      startGameWorld();
    }
  });
}
function startGameWorld() {
  showHud();
  game.startPlay();
  refreshMenuProfile();
  renderPhone();
}
function quickOnline(mode = 'freeroam') {
  pendingStart = true;
  tryFullscreen(true);
  ensureConnected(() => {
    if (!game.net.room) game.net.createRoom(profile.character.name + "'s Crew", '', mode);
    else { pendingStart = false; startGameWorld(); }
  });
  window.clearTimeout(startFallbackTimer);
  startFallbackTimer = window.setTimeout(() => {
    if (pendingStart) { pendingStart = false; toast('Server took too long — starting offline free roam.'); startGameWorld(); }
  }, 8000);
}

// ---------------- menu wiring ----------------
$('btnOnline').addEventListener('click', () => { audio.init(); quickOnline('freeroam'); });
$('btnCreate').addEventListener('click', () => openPanel('panelCreate'));
$('btnDoCreate').addEventListener('click', () => {
  audio.init(); tryFullscreen(true);
  const roomName = ($('inpRoomName') as HTMLInputElement).value.trim() || profile.character.name + "'s Crew";
  const pass = ($('inpRoomPass') as HTMLInputElement).value;
  const mode = ($('inpMode') as HTMLSelectElement).value;
  pendingStart = false;
  ensureConnected(() => game.net.createRoom(roomName, pass, mode));
  toast('Creating your private room… share the code once it appears.');
});
$('btnJoin').addEventListener('click', () => openPanel('panelJoin'));
$('btnDoJoin').addEventListener('click', () => joinFromInputs());
function joinFromInputs() {
  audio.init(); tryFullscreen(true);
  const code = ($('inpCode') as HTMLInputElement).value.trim().toUpperCase();
  const pass = ($('inpJoinPass') as HTMLInputElement).value;
  const err = $('joinError');
  if (code.length < 3) { err.textContent = 'Enter the room code (looks like AOW123).'; err.classList.remove('hidden'); return; }
  err.classList.add('hidden');
  pendingStart = true;
  ensureConnected(() => game.net.joinRoom(code, pass));
  window.clearTimeout(startFallbackTimer);
  startFallbackTimer = window.setTimeout(() => {
    if (pendingStart) { pendingStart = false; err.textContent = 'Could not reach that room. Check the code — or tap Play Online to host your own.'; err.classList.remove('hidden'); }
  }, 7000);
}
$('btnOffline').addEventListener('click', () => {
  audio.init(); tryFullscreen(true);
  game.net.disconnect(); updateNetChip();
  $('roomQuick').classList.add('hidden');
  startGameWorld();
});
$('btnCharacter').addEventListener('click', () => openPanel('panelCharacter'));
$('btnGarage').addEventListener('click', () => openPanel('panelGarage'));
$('btnSettings').addEventListener('click', () => openPanel('panelSettings'));
$('btnHelp').addEventListener('click', () => openPanel('panelHelp'));
$('btnCredits').addEventListener('click', () => openPanel('panelCredits'));

// ---------------- character customization ----------------
const SKINS = ['#f0c8a0', '#e0ac82', '#c6885a', '#a5714a', '#8d5a3b', '#6e4630'];
const COLORS = ['#1677FF', '#FF7433', '#00E5FF', '#ff4757', '#2ed573', '#ffd32a', '#9b59b6', '#ffffff', '#232b3a', '#7f8c8d', '#1abc9c', '#e84393'];
const HAIR_COLORS = ['#1c140e', '#3a2612', '#6b4530', '#b7950b', '#888888', '#c0392b', '#2471a3', '#e8e8e8'];
const FACE_PRESETS: { name: string; skin: string; hair: string; shirt: string; glasses: boolean }[] = [
  { name: 'Founder', skin: '#c6885a', hair: '#1c140e', shirt: '#1677FF', glasses: true },
  { name: 'Racer', skin: '#8d5a3b', hair: '#0d0d0d', shirt: '#ff4757', glasses: true },
  { name: 'Explorer', skin: '#a5714a', hair: '#6b4530', shirt: '#FF7433', glasses: false },
  { name: 'Pilot', skin: '#f0c8a0', hair: '#3a2612', shirt: '#ffffff', glasses: true },
  { name: 'Mechanic', skin: '#6e4630', hair: '#1c140e', shirt: '#2ed573', glasses: false },
];
function swatchRow(containerId: string, colors: string[], get: () => string, set: (c: string) => void) {
  const box = $(containerId);
  box.innerHTML = '';
  for (const c of colors) {
    const b = document.createElement('button');
    b.className = 'sw' + (get() === c ? ' on' : '');
    b.style.background = c;
    b.title = c;
    b.addEventListener('click', () => { set(c); applyCharacterLive(); box.querySelectorAll('.sw').forEach(x => x.classList.remove('on')); b.classList.add('on'); audio.click(); });
    box.appendChild(b);
  }
}
function applyCharacterLive() {
  const c = profile.character;
  c.name = ($('charName') as HTMLInputElement).value.trim() || 'Avinash';
  c.hairStyle = ($('hairStyle') as HTMLSelectElement).value;
  c.glasses = ($('optGlasses') as HTMLInputElement).checked;
  c.jacket = ($('optJacket') as HTMLInputElement).checked;
  c.helmet = ($('optHelmet') as HTMLInputElement).checked;
  game.net.name = c.name;
  game.refreshPlayerAppearance();
  rebuildSwatches();
}
function rebuildSwatches() {
  const c = profile.character;
  swatchRow('skinSw', SKINS, () => c.skin, (v) => { c.skin = v; });
  swatchRow('shirtSw', COLORS, () => c.shirt, (v) => { c.shirt = v; });
  swatchRow('pantsSw', COLORS, () => c.pants, (v) => { c.pants = v; });
  swatchRow('hairSw', HAIR_COLORS, () => c.hair, (v) => { c.hair = v; });
  swatchRow('shoeSw', COLORS, () => c.shoes, (v) => { c.shoes = v; });
  const fp = $('facePreset'); fp.innerHTML = '';
  for (const p of FACE_PRESETS) {
    const b = document.createElement('button');
    b.className = 'btn btn-sm'; b.textContent = p.name;
    b.addEventListener('click', () => { c.skin = p.skin; c.hair = p.hair; c.shirt = p.shirt; c.glasses = p.glasses; ($('optGlasses') as HTMLInputElement).checked = p.glasses; applyCharacterLive(); });
    fp.appendChild(b);
  }
}
function renderCharacterPanel() {
  const c = profile.character;
  ($('charName') as HTMLInputElement).value = c.name;
  ($('hairStyle') as HTMLSelectElement).value = c.hairStyle;
  ($('optGlasses') as HTMLInputElement).checked = c.glasses;
  ($('optJacket') as HTMLInputElement).checked = c.jacket;
  ($('optHelmet') as HTMLInputElement).checked = c.helmet;
  rebuildSwatches();
  $('charStats').innerHTML = `
    <div>Level <b>${profile.level}</b></div><div>XP <b>${profile.xp}/${100 * profile.level}</b></div>
    <div>Cash <b>${fmtCash(profile.cash)}</b></div><div>Armor <b>${Math.round(profile.armor)}</b></div>
    <div>Missions <b>${profile.stats.missions}</b></div><div>Races <b>${profile.stats.races}</b></div>
    <div>Escapes <b>${profile.stats.escapes}</b></div><div>Arrests <b>${profile.stats.arrests}</b></div>
    <div>Earned (all time) <b>${fmtCash(profile.stats.earned)}</b></div><div>Play time <b>${Math.floor(profile.stats.playSec / 60)} min</b></div>`;
}
$('btnSaveChar').addEventListener('click', () => { applyCharacterLive(); saveProfile(profile); toast(`Character saved — welcome, ${profile.character.name}.`); closeAllPanels(); refreshMenuProfile(); });

// ---------------- garage / shop ----------------
function renderGarage() {
  $('garageCash').textContent = fmtCash(profile.cash) + '  •  AOW Cash (earned in-game only — no real money, ever)';
  const list = $('garageList'); list.innerHTML = '';
  for (const id of profile.ownedVehicles) {
    const v = VEHICLE_CATALOG[id]; if (!v) continue;
    const row = document.createElement('div');
    row.className = 'shop-item' + (profile.selectedVehicle === id ? ' sel' : '');
    row.innerHTML = `<div><span class="dot" style="background:${profile.vehiclePaints[id] || '#888'}"></span><span class="shop-name">${v.emoji} ${v.name}</span><div class="shop-sub">Top speed ~${Math.round(v.topSpeed * 3.6)} km/h • ${profile.selectedVehicle === id ? 'SELECTED' : 'owned'}</div></div>`;
    const btn = document.createElement('button'); btn.textContent = profile.selectedVehicle === id ? 'SPAWN' : 'SELECT';
    btn.addEventListener('click', () => {
      profile.selectedVehicle = id; saveProfile(profile);
      if (game.mode === 'playing') { closeAllPanels(); game.spawnGarageVehicle(); }
      else { game.spawnGarageVehicle(); toast(`${v.name} selected — it will spawn beside you in the world.`); renderGarage(); }
      renderGarage();
    });
    row.appendChild(btn); list.appendChild(row);
  }
  const cat = $('catalogList'); cat.innerHTML = '';
  for (const [id, v] of Object.entries(VEHICLE_CATALOG)) {
    if (profile.ownedVehicles.includes(id)) continue;
    const row = document.createElement('div'); row.className = 'shop-item';
    row.innerHTML = `<div><span class="shop-name">${v.emoji} ${v.name}</span><div class="shop-sub">Top speed ~${Math.round(v.topSpeed * 3.6)} km/h • ${fmtCash(v.price)}</div></div>`;
    const btn = document.createElement('button');
    btn.textContent = profile.cash >= v.price ? `BUY ${fmtCash(v.price)}` : 'NEED CASH';
    btn.disabled = profile.cash < v.price;
    btn.addEventListener('click', () => buyVehicle(id));
    row.appendChild(btn); cat.appendChild(row);
  }
  const paints = $('carPaintSw'); paints.innerHTML = '';
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.className = 'sw' + ((profile.vehiclePaints[profile.selectedVehicle] || '') === c ? ' on' : '');
    b.style.background = c;
    b.addEventListener('click', () => { profile.vehiclePaints[profile.selectedVehicle] = c; saveProfile(profile); renderGarage(); audio.click(); });
    paints.appendChild(b);
  }
}
function buyVehicle(id: string) {
  const v = VEHICLE_CATALOG[id]; if (!v) return;
  if (profile.cash < v.price) { toast('Not enough AOW Cash yet — run some jobs from the phone.'); return; }
  profile.cash -= v.price;
  profile.ownedVehicles.push(id);
  profile.selectedVehicle = id;
  if (!profile.vehiclePaints[id]) profile.vehiclePaints[id] = '#1677FF';
  saveProfile(profile);
  audio.cash();
  toast(`🚗 Purchased ${v.name}! Spawn it below.`);
  if (game.mode === 'playing') { closeAllPanels(); game.spawnGarageVehicle(); refreshMenuProfile(); }
  else renderGarage();
  renderPhoneGarage();
}
$('btnSpawnCar').addEventListener('click', () => {
  saveProfile(profile);
  if (game.mode === 'playing') { closeAllPanels(); }
  game.spawnGarageVehicle();
  toast('Vehicle spawned beside you. Press F (or 🚗 ENTER) to drive.');
});

// ---------------- settings ----------------
function loadSettingsInputs() {
  const s = profile.settings;
  ($('setQuality') as HTMLSelectElement).value = s.quality;
  ($('setShadows') as HTMLSelectElement).value = s.shadows;
  ($('setTraffic') as HTMLInputElement).value = String(s.traffic);
  ($('setPeds') as HTMLInputElement).value = String(s.peds);
  ($('setVol') as HTMLInputElement).value = String(s.volume);
  ($('setTouchOp') as HTMLInputElement).value = String(s.touchOpacity);
  ($('setTouch') as HTMLInputElement).checked = s.touch;
  ($('setInvert') as HTMLInputElement).checked = s.invertY;
  ($('setBattery') as HTMLInputElement).checked = s.battery;
  ($('setPerf') as HTMLInputElement).checked = s.perf;
  updateSettingLabels();
  $('founderGate').classList.toggle('hidden', profile.founderUnlocked);
}
function updateSettingLabels() {
  $('trafficVal').textContent = `(${($('setTraffic') as HTMLInputElement).value})`;
  $('pedsVal').textContent = `(${( $('setPeds') as HTMLInputElement).value})`;
  $('volVal').textContent = `(${($('setVol') as HTMLInputElement).value}%)`;
  $('touchOpVal').textContent = `(${($('setTouchOp') as HTMLInputElement).value}%)`;
}
['setTraffic', 'setPeds', 'setVol', 'setTouchOp'].forEach(id => $(id).addEventListener('input', updateSettingLabels));
$('btnSaveSettings').addEventListener('click', () => {
  const s = profile.settings;
  s.quality = ($('setQuality') as HTMLSelectElement).value;
  s.shadows = ($('setShadows') as HTMLSelectElement).value;
  s.traffic = parseInt(($('setTraffic') as HTMLInputElement).value, 10);
  s.peds = parseInt(($('setPeds') as HTMLInputElement).value, 10);
  s.volume = parseInt(($('setVol') as HTMLInputElement).value, 10);
  s.touchOpacity = parseInt(($('setTouchOp') as HTMLInputElement).value, 10);
  s.touch = ($('setTouch') as HTMLInputElement).checked;
  s.invertY = ($('setInvert') as HTMLInputElement).checked;
  s.battery = ($('setBattery') as HTMLInputElement).checked;
  s.perf = ($('setPerf') as HTMLInputElement).checked;
  saveProfile(profile);
  audio.setVolume(s.volume / 100);
  document.documentElement.style.setProperty('--touch-op', String(s.touchOpacity / 100));
  game.applyQuality();
  $('perf').classList.toggle('hidden', !s.perf);
  updateTouchVisibility(game.pendingHud);
  toast('Settings saved.');
  closeAllPanels();
});
$('btnWipeProfile').addEventListener('click', () => {
  if (confirm('Reset ALL AOW progress on this device? (cash, vehicles, character)')) {
    localStorage.removeItem('aow-profile-v1');
    location.reload();
  }
});

// founder gate
$('btnFounderOpen').addEventListener('click', () => {
  if (profile.founderUnlocked) openPanel('panelFounder');
  else $('founderGate').classList.remove('hidden');
});
$('btnFounderUnlock').addEventListener('click', () => {
  const code = ($('founderCode') as HTMLInputElement).value.trim();
  const expected = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_FOUNDER_CODE || 'AVINASH';
  if (code === expected) {
    profile.founderUnlocked = true; saveProfile(profile);
    toast('★ Founder panel unlocked. Sandbox tools are separate from ranked progression.');
    openPanel('panelFounder');
  } else toast('Incorrect founder code.');
});
$$('#panelFounder [data-admin]').forEach(b => b.addEventListener('click', () => {
  game.founderAction(b.getAttribute('data-admin') || '');
  renderFounderStats();
}));
function renderFounderStats() {
  const el = $('founderStats'); if (!el) return;
  el.innerHTML = `
    <div>Server tick <b>20 Hz</b></div><div>Room <b>${game.roomCode() || 'offline sandbox'}</b></div>
    <div>Host <b>${game.isHost() ? 'YOU ★' : game.net.room ? 'other player' : 'local'}</b></div>
    <div>Sandbox cash <b>${fmtCash(profile.sandboxCash)}</b></div>
    <div>Multiplayer <b>${game.net.connected ? Math.round(game.net.latencyMs) + 'ms' : 'offline'}</b></div>
    <div>Chunks <b>${game.world.loadedCount()}</b></div>`;
}

// ---------------- pause ----------------
function openPause() {
  if (game.mode !== 'playing') return;
  game.setPaused(true);
  $('pauseMenu').classList.remove('hidden');
  $('pauseInfo').textContent = game.net.room ? `Room ${game.net.room.code} • ${game.net.room.count} in crew • progress saved on this device` : 'Offline free roam • progress saved on this device';
  audio.click();
}
function closePause() {
  $('pauseMenu').classList.add('hidden');
  game.setPaused(false);
}
$('btnPauseHud').addEventListener('click', openPause);
$('btnResume').addEventListener('click', closePause);
$('btnPausePhone').addEventListener('click', () => { $('pauseMenu').classList.add('hidden'); togglePhone(true); });
$('btnPauseGarage').addEventListener('click', () => { $('pauseMenu').classList.add('hidden'); openPanel('panelGarage'); panelReturnPause = true; });
$('btnPauseSettings').addEventListener('click', () => { $('pauseMenu').classList.add('hidden'); openPanel('panelSettings'); panelReturnPause = true; });
$('btnQuitMenu').addEventListener('click', () => {
  closePause();
  game.quitToMenu();
  game.net.disconnect();
  updateNetChip();
  $('roomQuick').classList.add('hidden');
  showMenu();
  saveProfile(profile);
  toast('Progress saved. See you in Aurora State, founder.');
});
$('btnPerfHud').addEventListener('click', () => { profile.settings.perf = !profile.settings.perf; saveProfile(profile); $('perf').classList.toggle('hidden', !profile.settings.perf); });
$('btnCamHud').addEventListener('click', () => game.cycleCamera());
$('btnPhoneHud').addEventListener('click', () => togglePhone());

// ---------------- phone (NOVA OS) ----------------
let phoneOpen = false;
function hidePhone() { if (phoneOpen) { phoneOpen = false; $('phone').classList.add('hidden'); } }
function togglePhone(forceOpen?: boolean) {
  phoneOpen = forceOpen !== undefined ? forceOpen : !phoneOpen;
  $('phone').classList.toggle('hidden', !phoneOpen);
  if (phoneOpen) {
    game.controlsUnlockForUi();
    audio.open();
    renderPhone();
    switchTab('friends');
  } else {
    if (game.mode === 'playing' && !game.paused) game.controlsLockAgain();
  }
}
$('btnPhoneClose').addEventListener('click', () => togglePhone(false));
$$('#phoneTabs button').forEach(b => b.addEventListener('click', () => switchTab(b.getAttribute('data-tab') || 'friends')));
function switchTab(tab: string) {
  $$('#phoneTabs button').forEach(b => b.classList.toggle('on', b.getAttribute('data-tab') === tab));
  $$('.ppage').forEach(p => p.classList.toggle('on', p.id === 'tab-' + tab));
  renderPhoneTab(tab);
}
function renderPhone() {
  if (!phoneOpen) return;
  const active = $('.ppage.on')?.id.replace('tab-', '') || 'friends';
  renderPhoneTab(active);
  $('phoneOwner').textContent = profile.character.name;
}
function renderPhoneTab(tab: string) {
  if (tab === 'friends') renderFriends();
  else if (tab === 'missions') renderMissions();
  else if (tab === 'bank') renderBank();
  else if (tab === 'garage') renderPhoneGarage();
  else if (tab === 'weather') renderWeatherTab();
  else if (tab === 'more') renderMoreTab();
}
function renderFriends() {
  const box = $('friendsList'); box.innerHTML = '';
  const list = game.getPlayerList();
  for (const p of list) {
    const row = document.createElement('div'); row.className = 'friend-row';
    row.innerHTML = `<div><b>${escapeHtml(p.name)}</b> ${p.host ? '★ HOST' : ''}<div class="st">● in Aurora State</div></div>`;
    if (p.id !== (game.net.myId || 'you')) {
      const b = document.createElement('button'); b.textContent = 'KICK';
      b.title = 'Host only';
      b.addEventListener('click', () => {
        if (!game.isHost()) { toast('Only the host can kick players.'); return; }
        game.net.sendAdmin('kick', p.id);
        toast('Kick sent.');
      });
      row.appendChild(b);
    }
    box.appendChild(row);
  }
  if (!game.net.room) {
    const hint = document.createElement('p'); hint.className = 'hint';
    hint.textContent = 'Offline free roam — create a private room from the main menu and share the invite link to play with real friends.';
    box.appendChild(hint);
  }
  const em = $('emoteRow'); em.innerHTML = '';
  const emotes: [string, string][] = [['wave', '👋'], ['dance', '💃'], ['point', '👉'], ['salute', '🫡']];
  for (const [name, icon] of emotes) {
    const b = document.createElement('button'); b.textContent = icon; b.title = `Emote: ${name} (keys 1–4)`;
    b.addEventListener('click', () => game.doEmote(name));
    em.appendChild(b);
  }
}
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}
$('btnCopyInvite').addEventListener('click', () => {
  if (game.net.room) copyText(inviteLink(game.net.room.code));
  else toast('Create a room first (main menu → Create Private Room) to get an invite link.');
});
function renderMissions() {
  const box = $('missionsList'); box.innerHTML = '';
  const cur = game.missions.current;
  if (cur) {
    const row = document.createElement('div'); row.className = 'mission-row';
    const st = game.missions.currentTarget();
    row.innerHTML = `<div><b>▶ ACTIVE: ${escapeHtml(cur.title)}</b><div class="hint">${escapeHtml(st?.label || '')} • reward ${fmtCash(cur.reward)}</div></div>`;
    const b = document.createElement('button'); b.textContent = 'ABANDON';
    b.addEventListener('click', () => { game.abandonMission(); renderMissions(); });
    row.appendChild(b); box.appendChild(row);
  }
  {
    const raceBtnRow = document.createElement('div'); raceBtnRow.className = 'mission-row';
    raceBtnRow.innerHTML = `<div><b>🏁 Crew Race Night</b><div class="hint">${game.net.room ? (game.isHost() ? 'You are host — start a synced checkpoint race for the whole room!' : 'Host can start a synced crew race for everyone.') : 'Offline: starts a local checkpoint race. Online: host launches it for the whole crew.'}</div></div>`;
    const rb = document.createElement('button'); rb.textContent = 'START RACE';
    rb.addEventListener('click', () => { game.founderAction('race'); window.setTimeout(renderMissions, 400); });
    raceBtnRow.appendChild(rb); box.appendChild(raceBtnRow);
  }
  if (!game.missions.offers.length) {
    box.innerHTML += '<p class="hint">NOVA is lining up new jobs… (accepted jobs appear here automatically over time)</p>';
  }
  for (const m of game.missions.offers) {
    const row = document.createElement('div'); row.className = 'mission-row';
    row.innerHTML = `<div><b>${escapeHtml(m.title)}</b><div class="hint">${escapeHtml(m.desc)}</div><div class="hint">Reward <b style="color:#3dff8f">${fmtCash(m.reward)}</b> • +${m.xp} XP • ${m.timeLimit}s${m.vehicleRecommended ? ' • 🚗 recommended' : ''}</div></div>`;
    const b = document.createElement('button'); b.textContent = 'ACCEPT'; b.disabled = !!cur;
    b.addEventListener('click', () => { game.acceptMission(m); renderMissions(); });
    row.appendChild(b); box.appendChild(row);
  }
}
function renderBank() {
  const el = $('bankInfo');
  el.innerHTML = `
    <div class="kv"><span>Balance (AOW Cash)</span><b>${fmtCash(profile.cash)}</b></div>
    <div class="kv"><span>Sandbox balance</span><b>${fmtCash(profile.sandboxCash)}</b></div>
    <div class="kv"><span>Level</span><b>${profile.level}</b></div>
    <div class="kv"><span>Lifetime earned</span><b>${fmtCash(profile.stats.earned)}</b></div>
    <div class="kv"><span>Missions / Races</span><b>${profile.stats.missions} / ${profile.stats.races}</b></div>
    <div class="kv"><span>Police escapes / arrests</span><b>${profile.stats.escapes} / ${profile.stats.arrests}</b></div>
    <div class="kv"><span>Vehicles owned</span><b>${profile.ownedVehicles.length}</b></div>
    <p class="hint">AOW Cash is earned by playing — missions, races, fares and crew events. There are NO real-money purchases in AOW. Ever.</p>`;
}
function renderPhoneGarage() {
  const box = $('garagePhoneList'); if (!box) return;
  box.innerHTML = '';
  for (const id of profile.ownedVehicles) {
    const v = VEHICLE_CATALOG[id]; if (!v) continue;
    const row = document.createElement('div'); row.className = 'friend-row';
    row.innerHTML = `<div><b>${v.emoji} ${v.name}</b><div class="hint">${fmtCash(profile.cash)} bank • paint <span class="dot" style="background:${profile.vehiclePaints[id] || '#888'}"></span>${profile.vehiclePaints[id] || ''}</div></div>`;
    const b = document.createElement('button'); b.textContent = 'SPAWN';
    b.addEventListener('click', () => {
      profile.selectedVehicle = id; saveProfile(profile);
      togglePhone(false);
      game.spawnGarageVehicle();
    });
    row.appendChild(b); box.appendChild(row);
  }
  const hint = document.createElement('p'); hint.className = 'hint';
  hint.textContent = 'Buy more vehicles in the Garage (pause menu or main menu).';
  box.appendChild(hint);
}
function renderWeatherTab() {
  const hud = game.pendingHud;
  $('weatherInfo').innerHTML = `
    <div class="kv"><span>Now</span><b>${hud?.weatherLabel || game.weather}</b></div>
    <div class="kv"><span>Time</span><b>${hud?.clock || ''}</b></div>
    <div class="kv"><span>Chaos modifier</span><b>${game.chaos ? game.chaos.replace(/-/g, ' ') : 'none — every 60s in Chaos rooms'}</b></div>
    <p class="hint">${game.isHost() || !game.net.room ? 'You control the sky here (host/founder). Changes sync to the whole crew.' : 'Only the room host can change weather & time. Improvise, crew.'}</p>`;
  const btns = $('weatherBtns'); btns.innerHTML = '';
  for (const w of ['clear', 'cloudy', 'rain', 'storm', 'fog', 'sandstorm']) {
    const b = document.createElement('button'); b.textContent = w;
    b.addEventListener('click', () => { game.founderAction('weather:' + w); window.setTimeout(renderWeatherTab, 300); });
    btns.appendChild(b);
  }
}
function renderMoreTab() {
  $('moreInfo').innerHTML = `
    <div class="kv"><span>Player</span><b>${escapeHtml(profile.character.name)}</b></div>
    <div class="kv"><span>Room</span><b>${game.net.room ? game.net.room.code + ' (' + game.net.room.count + '/10)' : 'offline'}</b></div>
    <div class="kv"><span>Role</span><b>${game.isHost() ? '★ HOST / FOUNDER' : game.net.room ? 'Crew member' : 'Solo sandbox'}</b></div>
    <div class="kv"><span>Server</span><b>${game.net.connected ? Math.round(game.net.latencyMs) + 'ms' : 'offline'}</b></div>
    <p class="hint">NOVA tip: “Police activity detected” means wanted stars are rising. Break line of sight for 7+ seconds to cool down.</p>
    <button id="btnRecoverVeh" class="btn wide">🚑 RECOVER MY VEHICLE TO ROAD</button>
    <button id="btnRespawnGarage" class="btn wide">🚗 BRING MY GARAGE CAR TO ME</button>`;
  $('btnRecoverVeh').addEventListener('click', () => {
    // teleport player (and vehicle if driving) to nearest road point
    const p = game.inVehicle ? game.inVehicle.pos : game.pos;
    const rx = Math.round(p.x / ROAD_M) * ROAD_M + 5, rz = Math.round(p.z / ROAD_M) * ROAD_M + 5;
    if (game.inVehicle) game.inVehicle.setPos(new BABYLON.Vector3(rx, 0, rz), game.inVehicle.heading);
    game.teleportPlayer(new BABYLON.Vector3(rx, 0, rz), game.heading);
    toast('Recovered to the nearest road.');
    togglePhone(false);
  });
  $('btnRespawnGarage').addEventListener('click', () => { togglePhone(false); game.spawnGarageVehicle(); });
}
$('btnPhoneSettings').addEventListener('click', () => { hidePhone(); openPanel('panelSettings'); });
$('btnPhoneFounder').addEventListener('click', () => {
  hidePhone();
  if (profile.founderUnlocked) openPanel('panelFounder');
  else { openPanel('panelSettings'); $('founderGate').classList.remove('hidden'); toast('Enter the founder code to unlock (demo code in README).'); }
});
// phone chat
function sendChatText(text: string) {
  const clean = text.trim(); if (!clean) return;
  if (clean.startsWith('/')) { handleSlashCommand(clean); return; }
  if (game.net.connected && game.net.room) game.net.sendChat(clean);
  else appendChat(profile.character.name, clean, 'you');
}
function handleSlashCommand(text: string) {
  const parts = text.slice(1).split(/\s+/);
  const cmd = parts[0]?.toLowerCase();
  if (cmd === 'weather' && parts[1]) { game.founderAction('weather:' + parts[1]); appendChat('NOVA', `Weather → ${parts[1]}`, 'nova'); }
  else if (cmd === 'time' && parts[1]) game.founderAction('time:' + parts[1]);
  else if (cmd === 'chaos') game.founderAction('chaos');
  else if (cmd === 'help') appendChat('NOVA', 'Commands (host): /weather rain|storm|fog|clear • /time 19 • /chaos', 'nova');
  else appendChat('NOVA', 'Unknown command. Try /help', 'nova');
}
$('btnPhoneSend').addEventListener('click', () => {
  const inp = $('phoneChatInput') as HTMLInputElement;
  sendChatText(inp.value); inp.value = '';
});
$('phoneChatInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.stopPropagation(); sendChatText(($('phoneChatInput') as HTMLInputElement).value); ($('phoneChatInput') as HTMLInputElement).value = ''; }
});
$('chatInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.stopPropagation();
    sendChatText(($('chatInput') as HTMLInputElement).value);
    ($('chatInput') as HTMLInputElement).value = '';
    $('chatWrap').classList.add('hidden');
    game.controlsLockAgain();
  }
});

// ---------------- touch controls ----------------
function updateTouchVisibility(hud: { driving: boolean } | null) {
  const show = game.mode === 'playing' && profile.settings.touch && IS_TOUCH && !phoneOpen;
  $('touchUI').classList.toggle('hidden', !show);
  const driving = !!hud?.driving;
  $('touchDrive').classList.toggle('hidden', !driving);
  $('touchOnFoot').classList.toggle('hidden', driving);
  controls.touch.enabled = IS_TOUCH;
}
function bindHold(id: string, down: () => void, up?: () => void) {
  const el = $(id);
  const on = (e: PointerEvent) => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('held'); down(); };
  const off = (e: PointerEvent) => { el.classList.remove('held'); up?.(); void e; };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off);
  el.addEventListener('lostpointercapture', () => el.classList.remove('held'));
}
bindHold('tJump', () => { controls.s.jumpPressed = true; });
bindHold('tSprint', () => { controls.touch.sprint = true; }, () => { controls.touch.sprint = false; });
bindHold('tAttack', () => { controls.touch.attack = true; controls.s.attackPressed = true; controls.s.attackHeld = true; }, () => { controls.touch.attack = false; controls.s.attackHeld = false; });
bindHold('tAim', () => { controls.s.aimHeld = true; }, () => { controls.s.aimHeld = false; });
bindHold('tInteract', () => { controls.s.interactPressed = true; });
bindHold('tEnter', () => { controls.s.enterPressed = true; });
bindHold('tLeft', () => { controls.touch.steerL = true; }, () => { controls.touch.steerL = false; });
bindHold('tRight', () => { controls.touch.steerR = true; }, () => { controls.touch.steerR = false; });
bindHold('tGas', () => { controls.touch.gas = 1; }, () => { controls.touch.gas = 0; });
bindHold('tBrake', () => { controls.touch.brake = 1; }, () => { controls.touch.brake = 0; });
bindHold('tHand', () => { controls.touch.hand = true; }, () => { controls.touch.hand = false; });
bindHold('tHorn', () => { controls.touch.horn = true; }, () => { controls.touch.horn = false; });
bindHold('tLights', () => { controls.s.lightsPressed = true; });
bindHold('tExit', () => { controls.s.enterPressed = true; });
// joystick
(() => {
  const base = $('joyBase'), stick = $('joyStick');
  let pid: number | null = null;
  const setFromEvent = (e: PointerEvent) => {
    const r = base.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const max = r.width / 2 - 8;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    stick.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    controls.touch.joyX = dx / max; controls.touch.joyY = dy / max;
  };
  base.addEventListener('pointerdown', (e) => { pid = e.pointerId; base.setPointerCapture(e.pointerId); setFromEvent(e); });
  base.addEventListener('pointermove', (e) => { if (e.pointerId === pid) setFromEvent(e); });
  const reset = () => { pid = null; controls.touch.joyX = 0; controls.touch.joyY = 0; stick.style.transform = 'translate(-50%,-50%)'; };
  base.addEventListener('pointerup', reset);
  base.addEventListener('pointercancel', reset);
})();
// canvas click (desktop): lock pointer when playing & not on UI
canvas.addEventListener('pointerdown', () => {
  if (game.mode === 'playing' && !game.paused && !phoneOpen && !IS_TOUCH) controls.lockPointer();
});

// ---------------- minimap & phone map ----------------
function drawMap(cv: HTMLCanvasElement, rangeM: number, detailed: boolean) {
  const g = cv.getContext('2d'); if (!g) return;
  const W = cv.width, H = cv.height;
  const cx = W / 2, cy = H / 2;
  const scale = (W / 2) / rangeM;
  const p = game.pos;
  g.fillStyle = '#101c28'; g.fillRect(0, 0, W, H);
  // sea west
  g.fillStyle = '#123a5c';
  const seaX = cx + (-420 - p.x) * scale;
  if (seaX > -50) g.fillRect(0, 0, Math.max(0, seaX), H);
  // city blocks (cheap grid)
  if (rangeM <= 400) {
    g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 2;
    const x0 = Math.floor((p.x - rangeM) / ROAD_M) * ROAD_M, z0 = Math.floor((p.z - rangeM) / ROAD_M) * ROAD_M;
    for (let x = x0; x < p.x + rangeM; x += ROAD_M) {
      const sx = cx + (x - p.x) * scale;
      g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, H); g.stroke();
    }
    for (let z = z0; z < p.z + rangeM; z += ROAD_M) {
      const sz = cy + (z - p.z) * scale;
      g.beginPath(); g.moveTo(0, sz); g.lineTo(W, sz); g.stroke();
    }
    g.strokeStyle = 'rgba(0,229,255,0.5)'; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, rangeM * 0.4 * scale, 0, Math.PI * 2); g.stroke();
  } else {
    g.fillStyle = 'rgba(255,255,255,0.18)';
    for (const poi of POIS) {
      const sx = cx + (poi.x - p.x) * scale, sy = cy + (poi.z - p.z) * scale;
      if (sx < -10 || sy < -10 || sx > W + 10 || sy > H + 10) continue;
      g.beginPath(); g.arc(sx, sy, 3, 0, Math.PI * 2); g.fill();
    }
  }
  const blips = game.getMapBlips(detailed);
  for (const b of blips) {
    const sx = cx + (b.x - p.x) * scale, sy = cy + (b.z - p.z) * scale;
    if (sx < -14 || sy < -14 || sx > W + 14 || sy > H + 14) continue;
    g.fillStyle = b.color;
    if (b.kind === 'mission') {
      g.save(); g.translate(sx, sy); g.rotate(Math.PI / 4); g.fillRect(-5, -5, 10, 10); g.restore();
    } else if (b.kind === 'poi') {
      g.font = 'bold 11px sans-serif'; g.fillStyle = b.color; g.textAlign = 'center';
      g.fillText(b.label.slice(0, 1), sx, sy + 3);
    } else { g.beginPath(); g.arc(sx, sy, b.kind === 'police' ? 4 : 5, 0, Math.PI * 2); g.fill(); }
    if (detailed && b.kind === 'crew') { g.font = '10px sans-serif'; g.fillStyle = '#bffbff'; g.textAlign = 'center'; g.fillText(b.label, sx, sy - 9); }
  }
  // player arrow (heading up = north-up map; rotate arrow by heading)
  g.save(); g.translate(cx, cy); g.rotate(-game.heading);
  g.fillStyle = '#ffffff';
  g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(-6, 7); g.closePath(); g.fill();
  g.fillStyle = '#1677FF'; g.beginPath(); g.moveTo(0, -4); g.lineTo(3, 5); g.lineTo(-3, 5); g.closePath(); g.fill();
  g.restore();
}

// ---------------- HUD apply loop ----------------
const labelPool: HTMLElement[] = [];
function applyMarkers() {
  const markers = game.getMarkers();
  while (labelPool.length < markers.length) {
    const d = document.createElement('div');
    d.className = 'nameplate';
    $('labels').appendChild(d);
    labelPool.push(d);
  }
  labelPool.forEach((el, i) => {
    const m = markers[i];
    if (!m) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    el.className = 'nameplate ' + (m.kind === 'crew' ? 'crew' : m.kind === 'police' ? 'police' : '');
    el.textContent = m.label;
    if (m.kind === 'mission' || m.kind === 'vehicle') { el.classList.add('marker3d'); el.textContent = ''; el.style.background = m.kind === 'mission' ? '#FF7433' : '#00E5FF'; }
    else el.style.background = '';
    el.style.left = m.x + 'px';
    el.style.top = (m.y - (m.kind === 'crew' || m.kind === 'police' ? 10 : 0)) + 'px';
  });
}
let lastHudJson = '';
function applyHud() {
  const hud = game.pendingHud;
  // keyboard flags from Controls (consumed each frame by game loop)
  const w = window as unknown as { __aowPhone?: boolean; __aowChat?: boolean; __aowMap?: boolean; __aowPause?: boolean };
  if (w.__aowPause) {
    w.__aowPause = false;
    if (game.mode === 'playing') {
      if (phoneOpen) togglePhone(false);
      else if (!$('panelCreate').classList.contains('hidden') || !$('panelSettings').classList.contains('hidden') || !$('panelGarage').classList.contains('hidden') || !$('panelCharacter').classList.contains('hidden') || !$('panelFounder').classList.contains('hidden') || !$('panelHelp').classList.contains('hidden') || !$('panelCredits').classList.contains('hidden') || !$('panelJoin').classList.contains('hidden')) closeAllPanels();
      else if (game.paused) closePause();
      else openPause();
    }
  }
  if (w.__aowPhone) { w.__aowPhone = false; if (game.mode === 'playing') togglePhone(); }
  if (w.__aowMap) { w.__aowMap = false; if (game.mode === 'playing') { togglePhone(true); switchTab('map'); } }
  if (w.__aowChat) {
    w.__aowChat = false;
    if (game.mode === 'playing') {
      const wrap = $('chatWrap');
      const opening = wrap.classList.contains('hidden');
      wrap.classList.toggle('hidden', !opening);
      if (opening) { game.controlsUnlockForUi(); window.setTimeout(() => ($('chatInput') as HTMLInputElement).focus(), 30); }
      else game.controlsLockAgain();
    }
  }
  if (!hud || game.mode !== 'playing') return;
  const sig = `${hud.health | 0}|${hud.cash}|${hud.stars}|${hud.speedKmh}|${hud.objective?.title || ''}|${hud.prompt?.text || ''}|${hud.chaos}|${hud.driving}`;
  if (sig !== lastHudJson) {
    lastHudJson = sig;
    ($('fillHealth') as HTMLElement).style.width = hud.health + '%';
    ($('fillArmor') as HTMLElement).style.width = hud.armor + '%';
    ($('fillStamina') as HTMLElement).style.width = hud.stamina + '%';
    $('hudCash').textContent = fmtCash(hud.cash);
    $('hudLevel').textContent = `LV ${hud.level}`;
    $('hudStars').textContent = hud.stars > 0 ? '★'.repeat(hud.stars) + '☆'.repeat(6 - hud.stars) : '';
    $('hudClock').textContent = `${hud.clock} • ${hud.weatherLabel}`;
    if (hud.objective) {
      $('objective').classList.remove('hidden');
      $('objectiveTitle').textContent = hud.objective.title;
      $('objectiveSub').textContent = hud.objective.sub;
      $('missionTimer').textContent = hud.objective.timer;
    } else $('objective').classList.add('hidden');
    $('wantedMsg').textContent = hud.wantedMsg;
    $('wantedMsg').classList.toggle('hidden', !hud.wantedMsg);
    if (hud.chaos) { $('chaosBadge').classList.remove('hidden'); $('chaosBadge').textContent = `🎲 CHAOS: ${hud.chaos.replace(/-/g, ' ').toUpperCase()}`; }
    else $('chaosBadge').classList.add('hidden');
    if (hud.prompt) {
      $('prompt').classList.remove('hidden');
      $('prompt').innerHTML = `<b>${hud.prompt.key}</b>${escapeHtml(hud.prompt.text)}`;
    } else $('prompt').classList.add('hidden');
    $('speedo').classList.toggle('hidden', !hud.driving);
    if (hud.driving) {
      $('speedVal').textContent = String(hud.speedKmh);
      $('speedGear').textContent = hud.gear;
      ($('fillVehicle') as HTMLElement).style.width = (hud.vehHealth * 100) + '%';
    }
    $('crosshair').classList.toggle('hidden', !hud.aiming);
    // touch clusters
    $('touchDrive').classList.toggle('hidden', !hud.driving);
    $('touchOnFoot').classList.toggle('hidden', hud.driving);
    $('tEnter').classList.toggle('hidden', !(hud.prompt && !hud.driving));
    // equipment wheel
    const wheel = $('equipWheel');
    wheel.classList.toggle('hidden', !hud.wheelOpen);
    if (hud.wheelOpen) {
      wheel.innerHTML = `<button data-eq="fists">👊 FISTS</button><button data-eq="blaster" class="${hud.equipment.startsWith('blaster') ? 'on' : ''}">🔫 STUNT BLASTER ${hud.equipment.includes('•') ? hud.equipment.split('•')[1] : ''}</button>`;
      wheel.querySelectorAll('button').forEach(b => b.addEventListener('click', () => game.setEquipment(b.getAttribute('data-eq') as 'fists' | 'blaster')));
    }
    refreshMenuProfile();
  }
  if (phoneOpen && $('.ppage.on')?.id === 'tab-map') drawMap($('phoneMap') as HTMLCanvasElement, 900, true);
}

// ---------------- intervals / boot ----------------
document.documentElement.style.setProperty('--touch-op', String(profile.settings.touchOpacity / 100));
$('perf').classList.toggle('hidden', !profile.settings.perf);
window.setInterval(() => { applyHud(); applyMarkers(); }, 60);
window.setInterval(() => {
  if (game.mode === 'playing') drawMap($('minimap') as HTMLCanvasElement, 240, false);
  if (phoneOpen) { $('phoneClock').textContent = game.pendingHud?.clock || ''; renderPhone(); }
  if (profile.settings.perf) $('perf').textContent = game.getPerfText();
  updateNetChip();
  // portrait hint
  const portrait = window.innerHeight > window.innerWidth && window.innerWidth < 760;
  $('rotateHint').classList.toggle('hidden', !(portrait && game.mode === 'playing' && !phoneOpen));
}, 180);
window.addEventListener('resize', () => game.resize());
window.addEventListener('beforeunload', () => saveProfile(profile));

// invite link param (?room=CODE or /play?room=CODE)
(() => {
  const q = new URLSearchParams(location.search);
  const code = q.get('room');
  if (code) {
    ($('inpCode') as HTMLInputElement).value = code.toUpperCase();
    window.setTimeout(() => { openPanel('panelJoin'); toast(`🎉 Invite received! Room ${code.toUpperCase()} — tap JOIN ROOM.`); }, 400);
  }
})();

// boot sequence: progress tied to real world streaming + a minimum cinematic beat
const bootTips = ['Loading Nova City…', 'Streaming Aurora State chunks…', 'Warming up Sunset Coast…', 'Your crew lobby is ready…', 'Releasing you into Nova City…'];
let bootIdx = 0;
const bootTimer = window.setInterval(() => {
  bootIdx++;
  const chunks = game.world.loadedCount();
  const pct = clamp(12 + chunks * 9 + bootIdx * 7, 0, 100);
  ($('loadBar') as HTMLElement).style.width = pct + '%';
  $('bootTip').textContent = bootTips[Math.min(bootTips.length - 1, Math.floor(pct / 25))];
  if (pct >= 100 && bootIdx > 4) {
    window.clearInterval(bootTimer);
    $('boot').classList.add('fade');
    window.setTimeout(() => { $('boot').classList.add('hidden'); showMenu(); }, 650);
  }
}, 260);
refreshMenuProfile();
updateNetChip();
renderPhone();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}
// debug/testing handle
(window as unknown as { AOW?: unknown }).AOW = { game, profile, THREEless: BABYLON };
console.log('%cAOW — Avinash\'s Open World%c\nYour World. Your Rules. Your Crew.\nDebug handle: window.AOW.game', 'color:#00E5FF;font-weight:bold', 'color:#fff');
