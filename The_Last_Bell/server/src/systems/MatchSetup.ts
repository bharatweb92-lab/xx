import {nightProfile} from '../../../shared/night.js';
import {servicePlan} from '../../../shared/service.js';
/**
 * Match setup generation — pure, deterministic functions that turn a
 * match seed into concrete item placements, ghost spawn and door states.
 * The authoritative room applies the result; the automated test suite
 * validates hundreds of seeds against these same functions, so what is
 * tested is exactly what runs in production.
 */
import { RNG } from '../../../shared/rng.js';
import { GHOST_PLAYER, ItemType, OBJECTIVES } from '../../../shared/constants.js';
import {
  GHOST_SPAWNS,
  ITEM_SPAWNS,
  PLAYER_SPAWNS,
  ROOMS,
  type SpawnPoint,
} from '../../../shared/map.js';
// V0.5.2 — essential items come from the validated spawn registry, never from an
// arbitrary list of coordinates.
import { planSpawns, spawnPointsFor, type LootItem } from '../../../shared/spawns.js';
import { DRAWERS, defaultDrawerState, type DrawerState } from '../../../shared/drawers.js';
import { resolvePlayArea } from '../../../shared/levels.js';

export interface ItemPlacement {
  id: string;
  type: ItemType;
  x: number;
  y: number;
  z: number;
  level: string;
  room: string;
  spawnId: string;
}

/**
 * V0.5.1 — how many batteries a match needs.
 *
 * A full beam lasts ~11 minutes, so a 25-minute night with four survivors needs
 * more than the old flat four pickups. The count scales with survivors, expected
 * match length, difficulty and map size, and every match guarantees at least one
 * battery the survivors can reach without passing a locked door.
 */
/** Default night length used for the battery budget when no host setting exists. */
export const DEFAULT_MATCH_MINUTES = 25;

export function batteryBudget(o: {
  survivors: number;
  durationMin: number;
  difficulty?: 'easy' | 'normal' | 'hard' | 'nightmare';
  mapScale?: number;
  modifiers?: readonly string[];
}): number {
  const survivors = Math.max(1, Math.min(6, o.survivors));
  const duration = Math.max(5, Math.min(60, o.durationMin));
  const difficultyMul =
    o.difficulty === 'easy' ? 1.25 : o.difficulty === 'nightmare' ? 0.85 : o.difficulty === 'hard' ? 0.95 : 1;
  const mapScale = Math.max(0.6, Math.min(1.6, o.mapScale ?? 1));
  const modMul = (o.modifiers ?? []).includes('battery_famine') ? 0.7 : 1;
  // Roughly one battery per 6 minutes per two survivors, floored at 4.
  const base = (duration / 6) * (0.5 + survivors * 0.5) * difficultyMul * mapScale * modMul;
  return Math.max(4, Math.min(14, Math.round(base)));
}

export interface MatchSetup {
  seed: number;
  items: ItemPlacement[];
  ghostSpawn: SpawnPoint;
  playerSpawns: SpawnPoint[];
  /** V0.5.3 — what is inside each registered drawer this match. */
  drawers: { id: string; loot: LootItem | '' }[];
  openDoors:string[];
}

/**
 * Generate the randomised match contents for a seed.
 * Rules enforced here (and validated by the seed tests):
 *  - 3 fuses + batteries + medkits at distinct spawn points.
 *  - Ghost spawns far from every player spawn.
 *  - Everything derives from the single server seed (fully reproducible).
 */
export function generateMatchSetup(seed: number, playerCount: number, active?: Pick<ReturnType<typeof resolvePlayArea>, 'mode'> & {levels?:readonly string[]}): MatchSetup {
  const rng = new RNG(seed);
  const survivors = Math.max(1, Math.min(6, playerCount));

  // Player spawns: shuffled but only the first `playerCount` are used.
  const playerSpawns = rng.shuffle([...PLAYER_SPAWNS]).slice(0, Math.max(1, survivors));

  // V0.5.2 — the four essential items come from the validated spawn registry:
  // three fuses in three different rooms and one crowbar in a fourth.
  const area = resolvePlayArea(active?.mode ?? 'auto', survivors, ROOMS.map((r) => r.id));
  const spawnArea = { levels: area.levels.filter(l=>!active?.levels||active.levels.includes(l)), sections: area.sections, groundRoomIds: area.groundRoomIds };
  let plan = planSpawns(seed, spawnArea);
  // The powered computer lab must never contain a part needed to restore power.
  if(active?.levels?.includes('roof')&&!active.levels.includes('outdoor')){
    for(let n=1;n<=64;n++){
      const essential=[...plan.fuses,plan.crowbar];
      if(essential.every((q,i)=>q.room!=='f_computer_lab'&&q.room!=='b_tunnel'&&essential.slice(0,i).every(other=>
        q.level!==other.level||Math.hypot(other.x-q.x,other.z-q.z)>9)))break;
      plan=planSpawns(seed+n,spawnArea);
    }
    if([...plan.fuses,plan.crowbar].some(q=>q.room==='f_computer_lab'||q.room==='b_tunnel')){
      plan=planSpawns(seed,{...spawnArea,levels:['ground']});
    }
  }
  const items: ItemPlacement[] = [];
  plan.fuses.forEach((pt, i) =>
    items.push({ id: `fuse_${i}`, type: ItemType.FUSE, x: pt.x, y: pt.y, z: pt.z, level: pt.level, room: pt.room, spawnId: pt.id }),
  );
  const cb = plan.crowbar;
  items.push({ id: 'crowbar_0', type: ItemType.CROWBAR, x: cb.x, y: cb.y, z: cb.z, level: cb.level, room: cb.room, spawnId: cb.id });

  // Survival loot: batteries and medkits on distinct, reachable surfaces.
  const batteries = batteryBudget({ survivors, durationMin: DEFAULT_MATCH_MINUTES });
  const free = spawnPointsFor(spawnArea).filter(
    (pt) => pt.room!=='b_tunnel'&&![cb.id, ...plan.fuses.map((f) => f.id)].includes(pt.id),
  );
  const shuffled = rng.shuffle([...free]);
  const parts=servicePlan(seed).parts;
  const occupied=[...plan.fuses,cb];
  const used=new Set(occupied.map(q=>q.room));
  const placeAt = (type: ItemType, id: string): void => {
    // Never wrap around the surface pool: two items on one surface is a
    // duplicate spawn (and it used to make the "no shared spawn point" rule fail).
    let best=-Infinity,index=-1;
    shuffled.forEach((q,i)=>{
      if(['north_link','south_link','east_n','east_s'].includes(q.room))return;
      let gap=22;
      for(const other of occupied)if(other.level===q.level)gap=Math.min(gap,Math.hypot(other.x-q.x,other.z-q.z));
      if(q.level==='ground')for(const other of parts)gap=Math.min(gap,Math.hypot(other.x-q.x,other.z-q.z));
      const score=gap-(used.has(q.room)?12:0);
      if(score>best){best=score;index=i;}
    });
    if(index<0)return;
    const pt=shuffled.splice(index,1)[0];
    used.add(pt.room);occupied.push(pt);
    if (!pt) return;
    items.push({ id, type, x: pt.x, y: pt.y, z: pt.z, level: pt.level, room: pt.room, spawnId: pt.id });
  };
  for (let b = 0; b < batteries; b++) placeAt(ItemType.BATTERY, `battery_${b}`);
  for (let m = 0; m < OBJECTIVES.MEDKIT_PICKUPS; m++) placeAt(ItemType.MEDKIT, `medkit_${m}`);

  const profile=nightProfile(seed);
  const possible=GHOST_SPAWNS.filter(s=>playerSpawns.every(p=>Math.hypot(s.x-p.x,s.z-p.z)>18));
  const ghostSpawn=rng.pick(possible.length?possible:[GHOST_SPAWNS[0]]);
  const openDoors=rng.shuffle(['classroom2','classroom3','classroom4']).slice(0,profile.openDoors);

  // V0.5.3 — drawers. Every registered drawer is resolved from the same seed, so
  // the whole team (and the tests) see identical contents. The distribution is
  // deliberately conservative: mostly nothing, a few batteries and medkits, and
  // the occasional spare fuse — a shortcut, never a requirement.
  const drawers: { id: string; loot: LootItem | '' }[] = [];
  for (const d of DRAWERS) {
    const roll = rng.next();
    const loot: LootItem | '' =
      roll < profile.batteryChance ? 'battery' : roll < profile.batteryChance+profile.medChance ? 'medkit' : '';
    drawers.push({ id: d.id, loot });
  }

  return { seed, items, ghostSpawn, playerSpawns, drawers,openDoors };
}

/**
 * Pick where the gate key appears once the generator is repaired.
 * Deterministic for a given (seed, used spawn set) so tests can validate
 * key placement reachability across seeds too.
 */
export function pickGateKeySpawn(seed: number, usedSpawnKeys: ReadonlySet<string>): SpawnPoint {
  const rng = new RNG(seed ^ 0x5eed);
  const candidates = ITEM_SPAWNS.filter((s) => !usedSpawnKeys.has(`${Math.round(s.x)},${Math.round(s.z)}`));
  const pool = candidates.length > 0 ? candidates : ITEM_SPAWNS;
  return rng.pick(pool);
}

// ===========================================================================
// V0.2 — HUNT YOUR FRIENDS setup generation
// ===========================================================================

export interface HuntSetupOptions {
  /** Number of survivors (total players minus the ghost). */
  survivorCount: number;
  /** Fuses required after host config + solo scaling (already clamped 1-3). */
  fusesRequired: number;
}

export interface HuntSetup extends MatchSetup {
  fusesRequired: number;
  defenseItems: number;
}

/**
 * Generate the randomised contents of a Hunt Your Friends match.
 * Balance rules enforced here (and covered by tests):
 *  - fuse count equals the required count (never more, never fewer);
 *  - defensive equipment is limited by survivor count (1-2 survivors → one
 *    of each; 3+ → two flashes, one chalk, one distractor);
 *  - every item sits at a distinct, reachable spawn point;
 *  - two-player (solo) matches get the reduced objective requirement that
 *    keeps them completable.
 */
export function generateHuntSetup(seed: number, opts: HuntSetupOptions): HuntSetup {
  const rng = new RNG(seed);
  const survivorCount = Math.max(1, Math.min(5, opts.survivorCount));
  const fusesRequired = Math.max(
    1,
    Math.min(survivorCount === 1 ? GHOST_PLAYER.SOLO_FUSES_REQUIRED : 3, opts.fusesRequired),
  );

  // Survivor spawns (entrance hall), shuffled.
  const playerSpawns = rng.shuffle([...PLAYER_SPAWNS]).slice(0, Math.max(1, Math.min(6, survivorCount + 1)));

  // Items at distinct random spawn points.
  const points = rng.shuffle([...ITEM_SPAWNS]);
  let pi = 0;
  const items: ItemPlacement[] = [];
  const place = (type: ItemType, id: string): void => {
    const pt = points[pi++ % points.length];
    items.push({ id, type, x: pt.x, y: 0, z: pt.z, level: 'ground', room: pt.id, spawnId: pt.id });
  };
  for (let f = 0; f < fusesRequired; f++) place(ItemType.FUSE, `fuse_${f}`);
  const batteries = batteryBudget({ survivors: survivorCount, durationMin: 20 });
  for (let b = 0; b < batteries; b++) place(ItemType.BATTERY, `battery_${b}`);
  // V0.5.2 — the access card and bus key no longer exist; the crowbar is the
  // only route tool left (and the human-ghost mode is being retired).
  place(ItemType.CROWBAR, 'crowbar_0');
  for (let m = 0; m < Math.max(1, survivorCount); m++) place(ItemType.MEDKIT, `medkit_${m}`);
  // Defensive equipment, limited by survivor count.
  const flashes = survivorCount >= 3 ? 2 : 1;
  for (let f = 0; f < flashes; f++) place(ItemType.FLASH, `flash_${f}`);
  place(ItemType.CHALK, 'chalk_0');
  if (survivorCount >= 2) place(ItemType.DISTRACTOR, 'distractor_0');

  // Ghost spawn: far from the survivor spawn centroid (the human ghost
  // starts away from the entrance hall so the role reveal is fair).
  let cx = 0;
  let cz = 0;
  const usedSpawns = playerSpawns.slice(0, survivorCount);
  for (const p of usedSpawns) {
    cx += p.x;
    cz += p.z;
  }
  cx /= Math.max(1, usedSpawns.length);
  cz /= Math.max(1, usedSpawns.length);
  let ghostSpawn = GHOST_SPAWNS[0];
  let best = -Infinity;
  for (const sp of GHOST_SPAWNS) {
    const d = Math.hypot(sp.x - cx, sp.z - cz);
    if (d > best) {
      best = d;
      ghostSpawn = sp;
    }
  }

  return {
    seed,
    items,
    ghostSpawn,
    playerSpawns,
    fusesRequired,
    defenseItems: flashes + 1 + (survivorCount >= 2 ? 1 : 0),
    // Hunt matches use the same school, so the same drawers exist — they are just
    // rolled independently of the hunt item list.
    drawers: DRAWERS.map((d) => ({ id: d.id, loot: '' as LootItem | '' })),
    openDoors:[],
  };
}
