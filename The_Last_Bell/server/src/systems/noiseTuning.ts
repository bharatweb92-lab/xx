/**
 * Which levels have metal stairs. Running on these is genuinely louder — the
 * Headmaster hears you crossing the basement grate two floors away.
 */
import type { LevelId } from '../../../shared/levels.js';

export const LEVELS_METAL: ReadonlySet<LevelId> = new Set<LevelId>(['basement', 'roof']);
