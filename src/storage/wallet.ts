import { START_COINS } from "../game/economy";
import { save, writeSave } from "./save";

// ---------------------------------------------------------------------------
// WALLET — the player's coins. Kept in the save on the phone for now (Reset progress puts
// it back to START_COINS); it moves to the server before real-money purchases, so every
// change goes through spend() and earn() and nothing else writes save.coins.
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
