/**
 * V0.5 — MISSION REWARDS.
 *
 * Rewards are described here and APPLIED by the server (`MissionManager` calls
 * the room's reward sink). They are deliberately concrete: XP for the player who
 * finished it, real items into real inventory, real power into real zones, real
 * escape routes opened, real fear relief. Nothing is cosmetic-only.
 */
import { ITEM_NAMES, ItemType } from '../constants.js';
import type { MissionDefinition, MissionReward } from './MissionTypes.js';

export function describeReward(reward: MissionReward): string {
  switch (reward.kind) {
    case 'xp':
      return `+${reward.amount ?? 0} XP`;
    case 'item':
      return `${ITEM_NAMES[reward.item ?? ItemType.BATTERY] ?? 'Item'} in hand`;
    case 'power':
      return `power restored${reward.zone ? ` to ${reward.zone.replace(/_/g, ' ')}` : ''}`;
    case 'lighting':
      return reward.zone ? `emergency lighting in ${reward.zone.replace(/_/g, ' ')}` : 'emergency lighting';
    case 'route':
      return `escape route open: ${reward.route ?? 'unknown'}`;
    case 'reveal':
      return 'a signal location revealed on the map';
    case 'calm':
      return `fear relieved (-${reward.amount ?? 10})`;
    case 'capacity':
      return `+${reward.amount ?? 1} generator capacity`;
    default:
      return reward.text;
  }
}

export function rewardSummary(def: MissionDefinition): string {
  return def.rewards.map(describeReward).join(' · ');
}

/** Total XP a mission pays out (used by tests and the results screen). */
export function xpFor(def: MissionDefinition): number {
  return def.rewards.filter((r) => r.kind === 'xp').reduce((sum, r) => sum + (r.amount ?? 0), 0);
}

/** Split item rewards so the finishing player does not get everything twice. */
export function itemRewards(def: MissionDefinition): ItemType[] {
  return def.rewards.filter((r) => r.kind === 'item' && r.item !== undefined).map((r) => r.item as ItemType);
}

/** Reward lines for the journal. */
export function rewardLines(def: MissionDefinition): string[] {
  return def.rewards.map((r) => (r.text ? r.text : describeReward(r)));
}
