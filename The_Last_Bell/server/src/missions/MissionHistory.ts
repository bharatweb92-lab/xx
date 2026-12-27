/**
 * V0.5 — MISSION HISTORY.
 *
 * Remembers what the room has already played so a rematch is not a rerun:
 * completed and failed missions are down-weighted for the next match, and the
 * archive doubles as the results-screen feed ("The Last Bell" appears rarely).
 */
import type { MissionId, MissionStatus } from '../../../shared/missions/MissionTypes.js';

export interface HistoryEntry {
  uid: string;
  defId: MissionId;
  status: MissionStatus;
  completedBy: string;
  at: number;
  optional: boolean;
  matchIndex: number;
}

export class MissionHistory {
  private entries: HistoryEntry[] = [];
  /** Per-definition counters across this room's lifetime. */
  private played = new Map<MissionId, number>();
  private completed = new Map<MissionId, number>();
  matchIndex = 0;

  /** Start a new match: bump the index so the generator can vary the plan. */
  beginMatch(): number {
    this.matchIndex++;
    return this.matchIndex;
  }

  record(entry: Omit<HistoryEntry, 'matchIndex'>): void {
    this.entries.push({ ...entry, matchIndex: this.matchIndex });
    this.played.set(entry.defId, (this.played.get(entry.defId) ?? 0) + 1);
    if (entry.status === 'completed') this.completed.set(entry.defId, (this.completed.get(entry.defId) ?? 0) + 1);
  }

  /** Missions played in the PREVIOUS match (used to force variety). */
  recent(limit = 8): MissionId[] {
    const last = this.entries.filter((e) => e.matchIndex === this.matchIndex - 1);
    return last.slice(-limit).map((e) => e.defId);
  }

  timesPlayed(defId: MissionId): number {
    return this.played.get(defId) ?? 0;
  }

  timesCompleted(defId: MissionId): number {
    return this.completed.get(defId) ?? 0;
  }

  /** Variety weight: 1 for a fresh mission, lower for repeats. */
  varietyWeight(defId: MissionId): number {
    const played = this.timesPlayed(defId);
    if (played === 0) return 1;
    return Math.max(0.15, 1 / (1 + played * 0.8));
  }

  all(): readonly HistoryEntry[] {
    return this.entries;
  }

  /** Completed ids for prerequisite checks inside one match. */
  completedThisMatch(): Set<MissionId> {
    return new Set(
      this.entries.filter((e) => e.matchIndex === this.matchIndex && e.status === 'completed').map((e) => e.defId),
    );
  }

  summary(): { played: number; completed: number; failed: number; uniqueMissions: number } {
    return {
      played: this.entries.length,
      completed: this.entries.filter((e) => e.status === 'completed').length,
      failed: this.entries.filter((e) => e.status === 'failed').length,
      uniqueMissions: new Set(this.entries.map((e) => e.defId)).size,
    };
  }

  reset(): void {
    this.entries = [];
    this.played.clear();
    this.completed.clear();
    this.matchIndex = 0;
  }
}
