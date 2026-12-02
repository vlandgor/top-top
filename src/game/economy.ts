import type { Mode } from "../core/types";

// ---------------------------------------------------------------------------
// ECONOMY — what levels and rooms pay and cost, as pure functions of their number (1-based
// within a mode). Every number the economy is tuned by lives here; the wallet that holds the
// coins is storage/wallet.ts. "Coins" is a placeholder name for the currency.
//
// Where coins come from: the first clear of each solo level (solo levels are free to play,
// and each pays once), the daily Endless run, and co-op wins. Where they go: co-op, where
// every attempt costs each person the room's fee.
// ---------------------------------------------------------------------------

/** what a new player (or one who resets their progress) starts with */
export const START_COINS = 100;

/** solo: the first clear of level 1, then of level 2 growing by LEVEL_GROWTH a level */
const LEVEL_ONE_REWARD = 60;
const LEVEL_BASE = 165;
const LEVEL_GROWTH = 1.1;

/** co-op: the fee of room 1, growing by ROOM_GROWTH a room */
const ROOM_BASE = 100;
const ROOM_GROWTH = 1.25;
/** a co-op win pays the room's fee times this: the first clear, and every clear after it */
const ROOM_FIRST_CLEAR = 3;
const ROOM_REPLAY = 1.5;

/** the modes that are free to play; every other mode is a one-time unlock (solo and co-op) */
export const FREE_MODES: readonly Mode[] = ["destination", "collect", "sequence"];
export const isPaidMode = (m: Mode): boolean => !FREE_MODES.includes(m);

/** prices are whole fives */
const round5 = (x: number) => Math.round(x / 5) * 5;

/** coins for the first clear of solo level n; replays pay nothing (playing is free) */
export function levelReward(n: number): number {
  return n <= 1 ? LEVEL_ONE_REWARD : round5(LEVEL_BASE * LEVEL_GROWTH ** (n - 2));
}

/** coins each person pays for every attempt at co-op room n; bots pay nothing */
export function roomFee(n: number): number {
  return round5(ROOM_BASE * ROOM_GROWTH ** (Math.max(1, n) - 1));
}

/** coins each person gets for the team winning co-op room n */
export function roomReward(n: number, firstClear: boolean): number {
  return round5(roomFee(n) * (firstClear ? ROOM_FIRST_CLEAR : ROOM_REPLAY));
}
