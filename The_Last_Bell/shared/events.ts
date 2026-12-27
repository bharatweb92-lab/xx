/**
 * Event name constants shared by client and server message handlers.
 * Using constants prevents typos on either side of the protocol.
 */

// Client → server.
export const MSG_INPUT = 'input';
export const MSG_INTERACT = 'interact';
export const MSG_HOLD = 'hold';
export const MSG_READY = 'ready';
export const MSG_SETTINGS = 'settings';
export const MSG_START = 'start';
export const MSG_KICK = 'kick';
export const MSG_CHAT = 'chat';
export const MSG_QUICK = 'quick';
export const MSG_REMATCH = 'rematch';
export const MSG_TO_LOBBY = 'toLobby';
export const MSG_PING = 'ping';

// V0.2 — Hunt Your Friends. Client → server.
export const MSG_GHOST_INPUT = 'ghostInput';
export const MSG_GHOST_ABILITY = 'ghostAbility';
export const MSG_GHOST_ATTACK = 'ghostAttack';
export const MSG_VOLUNTEER = 'volunteer';
export const MSG_LOBBY_CONFIG = 'lobbyConfig';
export const MSG_GHOST_SELECT = 'ghostSelect';

// V0.3 — multi-floor world. Client → server.
export const MSG_SEARCH = 'search';
export const MSG_CCTV = 'cctv';
export const MSG_GENERATOR = 'generator';
export const MSG_BUS = 'bus';

// V0.5.3 — physical furniture. Client → server.
/** { id, action: 'pull' | 'push' | 'take' } on a registered drawer. */
export const MSG_DRAWER = 'drawer';
/** { id } on a hiding spot: entry is a 0.6–1.0 s transition the server owns. */
export const MSG_HIDE = 'hideSpot';

// V0.4 — The Intelligence of Fear. Client → server.
/** Use an investigation tool: { tool, aimX?, aimZ? }. */
export const MSG_INVESTIGATE = 'investigate';
/** Open/refresh the shared journal (server replies with the snapshot). */
export const MSG_JOURNAL = 'journal';
/** Vote a suspected ghost: { ghostId }. */
export const MSG_IDENTIFY = 'identify';
/** Pick a sensor back up: { sensorId }. */
export const MSG_SENSOR_PICKUP = 'sensorPickup';
/** Request the AI debug snapshot (server-gated, dev builds only). */
export const MSG_AI_DEBUG = 'aiDebug';

// V0.4 — server → client.
/** A hallucination aimed at one player (or the team when targetId is ''). */
export const MSG_HALLUCINATION = 'hallucination';
/** Fear/fear-stage update for this client only. */
export const MSG_FEAR = 'fear';
/** Shared investigation journal snapshot. */
export const MSG_JOURNAL_OUT = 'journalState';
/** Result of using a tool. */
export const MSG_TOOL_RESULT = 'toolResult';
/** Developer-only AI debug snapshot. */
export const MSG_AI_DEBUG_OUT = 'aiDebugState';

// Server → client.
export const MSG_PLAY_AREA = 'playArea';
export const MSG_ROLE = 'role';
export const MSG_GHOST_PRIVATE = 'ghostPrivate';
export const MSG_GHOST_DENIED = 'ghostDenied';
export const MSG_NOISE_PING = 'noisePing';
export const MSG_SURVIVOR_VISIBILITY = 'survivorVisibility';
export const MSG_EVENT = 'event';
export const MSG_CHAT_OUT = 'chat';
export const MSG_QUICK_OUT = 'quick';
export const MSG_KICKED = 'kicked';
export const MSG_PONG = 'pong';
