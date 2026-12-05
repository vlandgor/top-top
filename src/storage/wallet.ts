import type { Mode } from "../core/types";
import { isPaidMode, START_COINS } from "../game/economy";
import { save, writeSave } from "./save";

// ---------------------------------------------------------------------------
// WALLET — the player's coins. Kept in the save on the phone for now (Reset progress puts
// it back to START_COINS); it moves to the server before real-money purchases, so every
// change goes through spend() and earn() and nothing else writes save.coins.
// It also holds the paid modes the player owns. Until in-app purchases, unlocking is a
// placeholder: free where canUnlock() says so (the dev build), not offered anywhere else.
// ---------------------------------------------------------------------------

/** the balance; a missing or broken value reads as a new player's */
export function coins(): number {
  const c = save.coins;
  return typeof c === "number" && Number.isFinite(c) && c >= 0 ? Math.floor(c) : START_COINS;
}

export const canAfford = (price: number): boolean => coins() >= price;

/** pay a price; false (and nothing paid) if the balance is short */
export function spend(price: number): boolean {
  if (!(price >= 0) || !canAfford(price)) return false;
  save.coins = coins() - Math.floor(price);
  writeSave();
  return true;
}

/** add a reward */
export function earn(amount: number){
  if (!(amount > 0)) return;
  save.coins = coins() + Math.floor(amount);
  writeSave();
}

/** a free mode, or a paid one this player has unlocked (or Unlock everything is on) */
export function ownsMode(m: Mode): boolean {
  return !isPaidMode(m) || !!save.owned?.includes(m) || unlockAll();
}

/** whether unlocking can happen here: until in-app purchases, only in the dev build */
export const canUnlock = (): boolean =>
  import.meta.env?.VITE_CHANNEL === "dev" || !!import.meta.env?.DEV;

/**
 * Settings → Your save → Unlock everything, in the dev build only: every mode, level and room
 * opens. It only changes what is open, never the save, so switching it off shows your real
 * progress again (what you clear meanwhile still counts).
 */
export const unlockAll = (): boolean => canUnlock() && save.devAll === 1;
export function setUnlockAll(on: boolean){
  if (on) save.devAll = 1; else delete save.devAll;
  writeSave();
}

/** unlock a paid mode (the placeholder for a purchase); false where it can't happen yet */
export function unlockMode(m: Mode): boolean {
  if (ownsMode(m)) return true;
  if (!canUnlock()) return false;
  save.owned = [...(save.owned || []), m];
  writeSave();
  return true;
}
