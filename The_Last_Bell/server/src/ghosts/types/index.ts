/**
 * V0.4 — strategy registry. One factory per ghost, fresh instance per match so
 * each ghost's own little memories (last distraction, who is being imitated) cannot
 * leak between matches or players.
 */
import type { GhostId } from '../../../../shared/ghosts/GhostTypes.js';
import type { GhostStrategy } from '../GhostEvents.js';
import { makeHeadmasterStrategy } from './Headmaster.js';
import { makeHollowStrategy } from './Hollow.js';
import { makeEchoStrategy } from './Echo.js';
import { makeObserverStrategy } from './Observer.js';
import { makeImitatorStrategy } from './Imitator.js';

export interface StrategyBundle {
  strategy: GhostStrategy;
}

const FACTORIES: Record<GhostId, () => GhostStrategy> = {
  headmaster: makeHeadmasterStrategy,
  hollow: makeHollowStrategy,
  echo: makeEchoStrategy,
  observer: makeObserverStrategy,
  imitator: makeImitatorStrategy,
};

export function createStrategy(id: GhostId): StrategyBundle {
  const factory = FACTORIES[id] ?? FACTORIES.headmaster;
  return { strategy: factory() };
}

export {
  makeHeadmasterStrategy,
  makeHollowStrategy,
  makeEchoStrategy,
  makeObserverStrategy,
  makeImitatorStrategy,
};
