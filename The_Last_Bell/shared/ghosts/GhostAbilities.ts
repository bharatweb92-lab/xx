/**
 * V0.4 — ability table for the five ghosts.
 *
 * Two consumers:
 *  - the AI brain, which decides when to spend an ability (server/src/ghosts);
 *  - the human ghost HUD, which renders the same entries as cooldown rings.
 *
 * Every ability is server-validated. The costs/cooldowns here are the single
 * source of truth for both, so a human ghost and an AI ghost of the same type
 * play by identical rules.
 */
import type { AiAbilityId, GhostId } from './GhostTypes.js';
import { GHOST_TYPES } from './GhostTypes.js';

export const AI_ABILITIES: Record<AiAbilityId, import('./GhostTypes.js').AiAbilityDef> = {
  // ---------------------------------------------------------------- HEADMASTER
  lockdown: {
    id: 'lockdown',
    ghost: 'headmaster',
    name: 'DISCIPLINARY LOCKDOWN',
    cost: 25,
    cooldown: 35,
    duration: 7,
    range: 12,
    description: 'Locks nearby classroom doors for 7 s. Never seals every exit — at least one door to an occupied room stays usable.',
  },
  attendance: {
    id: 'attendance',
    needsTarget: true,
    ghost: 'headmaster',
    name: 'ATTENDANCE CALL',
    cost: 20,
    cooldown: 40,
    duration: 6,
    range: 30,
    description: 'An announcement calls a survivor by their in-game nickname and marks them present. Environmental activity follows that player.',
  },
  silence: {
    id: 'silence',
    ghost: 'headmaster',
    name: 'SILENCE ORDER',
    cost: 30,
    cooldown: 45,
    duration: 15,
    range: 0,
    description: 'For 15 s, running and loud interactions are heard from much further away.',
  },

  // -------------------------------------------------------------------- HOLLOW
  shadowTransition: {
    id: 'shadowTransition',
    needsTarget: true,
    ghost: 'hollow',
    name: 'SHADOW TRANSITION',
    cost: 30,
    cooldown: 35,
    duration: 1.4,
    range: 45,
    description: 'Step between eligible dark anchor points. Never lands within 6 m of a survivor, never inside geometry.',
  },
  powerDrain: {
    id: 'powerDrain',
    needsTarget: true,
    ghost: 'hollow',
    name: 'POWER DRAIN',
    cost: 25,
    cooldown: 40,
    duration: 18,
    range: 14,
    description: 'Weaken local electrical lighting for 18 s without cutting the building supply.',
  },
  darknessAcceleration: {
    id: 'darknessAcceleration',
    ghost: 'hollow',
    name: 'DARKNESS ACCELERATION',
    cost: 0,
    cooldown: 0,
    duration: 0,
    range: 0,
    passive: true,
    description: 'Passive: movement speed climbs while in darkness, up to the ghost\'s configured cap.',
  },
  lightInterference: {
    id: 'lightInterference',
    needsTarget: true,
    ghost: 'hollow',
    name: 'LIGHT INTERFERENCE',
    cost: 15,
    cooldown: 25,
    duration: 10,
    range: 18,
    description: 'Survivor flashlights near the Hollow flicker and dim. Never fully dark — navigation stays possible.',
  },

  // ---------------------------------------------------------------------- ECHO
  falseMovement: {
    id: 'falseMovement',
    needsTarget: true,
    ghost: 'echo',
    name: 'FALSE MOVEMENT',
    cost: 15,
    cooldown: 22,
    duration: 5,
    range: 28,
    description: 'Footsteps walk a real navigation path away from the Echo, audible to the survivors it is aimed at.',
  },
  phantomDoor: {
    id: 'phantomDoor',
    needsTarget: true,
    ghost: 'echo',
    name: 'PHANTOM DOOR',
    cost: 12,
    cooldown: 26,
    duration: 3,
    range: 24,
    description: 'The sound and light of a door opening, with no door state change at all.',
  },
  falseTeammate: {
    id: 'falseTeammate',
    needsTarget: true,
    ghost: 'echo',
    name: 'FALSE TEAMMATE SIGNAL',
    cost: 18,
    cooldown: 30,
    duration: 6,
    range: 26,
    description: 'A misleading in-world teammate marker. Always rendered as a supernatural effect, never as a real player or chat message.',
  },
  silentApproach: {
    id: 'silentApproach',
    ghost: 'echo',
    name: 'SILENT APPROACH',
    cost: 20,
    cooldown: 40,
    duration: 8,
    range: 0,
    description: 'The Echo stops emitting its own movement sounds for 8 s. A distinct warning still plays before any attack.',
  },

  // ------------------------------------------------------------------ OBSERVER
  unseenMovement: {
    id: 'unseenMovement',
    ghost: 'observer',
    name: 'UNSEEN MOVEMENT',
    cost: 0,
    cooldown: 0,
    duration: 0,
    range: 0,
    passive: true,
    description: 'Passive: near-zero speed while validly observed, high speed while unobserved.',
  },
  distraction: {
    id: 'distraction',
    needsTarget: true,
    ghost: 'observer',
    name: 'DISTRACTION',
    cost: 15,
    cooldown: 28,
    duration: 4,
    range: 20,
    description: 'A distant visual disturbance that encourages survivors to look away — the only way the Observer gains ground.',
  },
  flickeringPresence: {
    id: 'flickeringPresence',
    ghost: 'observer',
    name: 'FLICKERING PRESENCE',
    cost: 20,
    cooldown: 32,
    duration: 9,
    range: 16,
    description: 'The Observer becomes intermittently visible under unstable lighting, breaking confident observation.',
  },
  watchersPatience: {
    id: 'watchersPatience',
    ghost: 'observer',
    name: 'WATCHER\'S PATIENCE',
    cost: 25,
    cooldown: 50,
    duration: 2,
    range: 12,
    description: 'After being observed for a long time, reposition a short distance away from nearby survivors. Never into their line of sight.',
  },

  // ----------------------------------------------------------------- IMITATOR
  identityImitation: {
    id: 'identityImitation',
    needsTarget: true,
    ghost: 'imitator',
    name: 'IDENTITY IMITATION',
    cost: 30,
    cooldown: 65,
    duration: 25,
    range: 40,
    description: 'Wear a living survivor\'s in-game appearance, colour and walk. Cannot attack, cannot send messages, cannot touch objectives.',
  },
  duplicateTeammate: {
    id: 'duplicateTeammate',
    needsTarget: true,
    ghost: 'imitator',
    name: 'FALSE TEAMMATE',
    cost: 20,
    cooldown: 35,
    duration: 8,
    range: 30,
    description: 'A duplicate of a real teammate walks a real navigation path nearby.',
  },
  deceptiveFollowing: {
    id: 'deceptiveFollowing',
    ghost: 'imitator',
    name: 'DECEPTIVE FOLLOWING',
    cost: 0,
    cooldown: 0,
    duration: 0,
    range: 0,
    passive: true,
    description: 'Passive: while imitating, the Imitator keeps survivor walking speed and follows groups at a plausible distance.',
  },
  distortionReveal: {
    id: 'distortionReveal',
    ghost: 'imitator',
    name: 'DISTORTION REVEAL',
    cost: 0,
    cooldown: 0,
    duration: 3,
    range: 0,
    description: 'Return to the true form with a 3 s warning animation before any attack becomes possible.',
  },
};

export const abilityDef = (id: AiAbilityId): import('./GhostTypes.js').AiAbilityDef => AI_ABILITIES[id];

/** The abilities a given ghost owns, in HUD order. */
export function abilitiesFor(ghost: GhostId): import('./GhostTypes.js').AiAbilityDef[] {
  return GHOST_TYPES[ghost].abilities.map((id) => AI_ABILITIES[id]);
}

/** True when the ability is passive (no trigger, no cooldown, no cost). */
export function isPassive(id: AiAbilityId): boolean {
  return AI_ABILITIES[id].passive === true;
}
