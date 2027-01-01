// AOW persistent profile — local-first (IndexedDB/localStorage adapter).
// Production: swap save() for Firebase Firestore behind this same interface.
// Firestore is NEVER used for movement sync (WebSocket server handles that).
export interface Characterization {
  name: string; skin: string; shirt: string; pants: string; hair: string; shoes: string;
  hairStyle: string; glasses: boolean; jacket: boolean; helmet: boolean;
}
export interface Settings {
  quality: string; shadows: string; traffic: number; peds: number; volume: number;
  touchOpacity: number; touch: boolean; invertY: boolean; battery: boolean; perf: boolean;
}
export interface Profile {
  character: Characterization;
  cash: number; xp: number; level: number; armor: number;
  ownedVehicles: string[]; vehiclePaints: Record<string, string>;
  selectedVehicle: string;
  settings: Settings;
  stats: { missions: number; races: number; arrests: number; escapes: number; earned: number; playSec: number };
  sandboxCash: number;
  founderUnlocked: boolean;
}
export const VEHICLE_CATALOG: Record<string, { name: string; price: number; topSpeed: number; kind: string; emoji: string }> = {
  hatch:    { name: 'AOW Sparrow Hatch',   price: 0,      topSpeed: 38, kind: 'hatch', emoji: '🚗' },
  sedan:    { name: 'Nova City Sedan',     price: 6000,   topSpeed: 46, kind: 'sedan', emoji: '🚙' },
  suv:      { name: 'Blackridge SUV 4×4',  price: 14000,  topSpeed: 44, kind: 'suv', emoji: '🛻' },
  auto:     { name: 'Desi Auto Rickshaw',  price: 3500,   topSpeed: 26, kind: 'auto', emoji: '🛺' },
  moto:     { name: 'Street Hawk Bike',    price: 4500,   topSpeed: 52, kind: 'moto', emoji: '🏍' },
  sports:   { name: 'Sunset GT Sports',    price: 38000,  topSpeed: 66, kind: 'sports', emoji: '🏎' },
  pickup:   { name: 'Ironport Pickup',     price: 11000,  topSpeed: 42, kind: 'pickup', emoji: '🛻' },
  taxi:     { name: 'City Taxi Van',       price: 9000,   topSpeed: 40, kind: 'taxi', emoji: '🚕' },
  truck:    { name: 'Highway Hauler Truck', price: 26000, topSpeed: 34, kind: 'truck', emoji: '🚚' },
  supercar: { name: 'Aurora Phantom Hypercar', price: 120000, topSpeed: 82, kind: 'supercar', emoji: '🏎' },
};
const KEY = 'aow-profile-v1';
export function defaultProfile(): Profile {
  return {
    character: { name: 'Avinash', skin: '#c6885a', shirt: '#1677FF', pants: '#232b3a', hair: '#1c140e', shoes: '#e8e8e8', hairStyle: 'short', glasses: true, jacket: false, helmet: false },
    cash: 2500, xp: 0, level: 1, armor: 50,
    ownedVehicles: ['hatch'], vehiclePaints: { hatch: '#1677FF' }, selectedVehicle: 'hatch',
    settings: { quality: 'auto', shadows: 'low', traffic: 14, peds: 14, volume: 70, touchOpacity: 85, touch: true, invertY: false, battery: false, perf: false },
    stats: { missions: 0, races: 0, arrests: 0, escapes: 0, earned: 0, playSec: 0 },
    sandboxCash: 0, founderUnlocked: false,
  };
}
export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultProfile();
    const p = { ...defaultProfile(), ...(JSON.parse(raw) as Profile) };
    p.character = { ...defaultProfile().character, ...(p.character || {}) };
    p.settings = { ...defaultProfile().settings, ...(p.settings || {}) };
    p.stats = { ...defaultProfile().stats, ...(p.stats || {}) };
    return p;
  } catch { return defaultProfile(); }
}
export function saveProfile(p: Profile): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage full / private mode */ }
}
export function addXp(p: Profile, amt: number): boolean { // returns leveled up
  p.xp += amt;
  const need = 100 * p.level;
  if (p.xp >= need) { p.xp -= need; p.level++; return true; }
  return false;
}
export const fmtCash = (n: number) => '$' + Math.floor(n).toLocaleString('en-IN');
