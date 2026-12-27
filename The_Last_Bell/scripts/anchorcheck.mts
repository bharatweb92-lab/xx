import { isBlocked, roomNameAt, HIDING_SPOTS, PLAYER_SPAWNS } from '../shared/map.js';
const candidates: [string, number, number][] = [
  ['classroom2 corner', -12.8, -20.5],
  ['classroom4 corner', 17.5, -20.5],
  ['storage shadow', -21, 4.8],
  ['washroom north', 28, -4.2],
];
for (const [name, x, z] of candidates) {
  console.log(`${name.padEnd(20)} (${x},${z}) blocked=${isBlocked(x, z, 0.5)} room=${roomNameAt(x, z)}`);
  for (const h of HIDING_SPOTS) if (Math.hypot(h.x - x, h.z - z) < 2.5) console.log('  near hide', h.id);
  for (const s of PLAYER_SPAWNS) if (Math.hypot(s.x - x, s.z - z) < 6) console.log('  near spawn', s.id);
}
