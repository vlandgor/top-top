import type { Mode } from "../core/types";

// ---------------------------------------------------------------------------
// ECONOMY — what levels and rooms cost and pay, as pure functions of their number (1-based
// within a mode). Every number the economy is tuned by lives here; the wallet that holds the
// coins is storage/wallet.ts. "Coins" is a placeholder name for the currency.
// ---------------------------------------------------------------------------

/** what a new player (or one who resets their progress) starts with */
export const START_COINS = 100;

/** solo: the fee of level 2, growing by LEVEL_GROWTH a level (level 1 is free) */
const LEVEL_BASE = 50;
const LEVEL_GROWTH = 1.1;
/** solo: the first clear of level 1, which has no fee to multiply */
const LEVEL_ONE_REWARD = 60;

/** co-op: the fee of room 1, growing by ROOM_GROWTH a room */
const ROOM_BASE = 100;
const ROOM_GROWTH = 1.25;

/** a win pays the fee times this: the first clear, and every clear after it */
const FIRST_CLEAR = 3;
const REPLAY = 1.5;

/** the modes that are free to play; every other mode is a one-time unlock (solo and co-op) */
export const FREE_MODES: readonly Mode[] = ["destination", "collect", "sequence"];
export const isPaidMode = (m: Mode): boolean => !FREE_MODES.includes(m);

/** prices are whole fives */
const round5 = (x: number) => Math.round(x / 5) * 5;

/** coins to enter solo level n of a mode; paid once on entering, retries are free */
export function levelFee(n: number): number {
  return n <= 1 ? 0 : round5(LEVEL_BASE * LEVEL_GROWTH ** (n - 1));
}

/** coins for winning solo level n: more the first time */
export function levelReward(n: number, firstClear: boolean): number {
  if (n <= 1) return firstClear ? LEVEL_ONE_REWARD : 0;
  return round5(levelFee(n) * (firstClear ? FIRST_CLEAR : REPLAY));
}

/** coins each person pays to start co-op room n; bots pay nothing */
export function roomFee(n: number): number {
  return round5(ROOM_BASE * ROOM_GROWTH ** (Math.max(1, n) - 1));
}

/** coins each person gets for the team winning co-op room n */
export function roomReward(n: number, firstClear: boolean): number {
  return round5(roomFee(n) * (firstClear ? FIRST_CLEAR : REPLAY));
}
