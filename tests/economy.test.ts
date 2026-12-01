import { describe, expect, it } from "vitest";
import { levelFee, levelReward, roomFee, roomReward, START_COINS } from "../src/game/economy";
import { canAfford, coins, earn, spend } from "../src/storage/wallet";
import { resetSave, save } from "../src/storage/save";

describe("economy", () => {
  it("makes solo level 1 free and every later level dearer, in whole fives", () => {
    expect(levelFee(1)).toBe(0);
    for (let n = 2; n <= 30; n++) {
      expect(levelFee(n)).toBeGreaterThan(levelFee(n - 1));
      expect(levelFee(n) % 5).toBe(0);
    }
  });
  it("pays a first clear enough for the next level, and a replay less but still a profit", () => {
    for (let n = 1; n < 30; n++) {
      expect(levelReward(n, true)).toBeGreaterThanOrEqual(levelFee(n + 1));
      expect(levelReward(n, true)).toBeGreaterThan(levelReward(n, false));
      if (n > 1) expect(levelReward(n, false)).toBeGreaterThan(levelFee(n));
    }
  });
  it("lets a new player afford the first levels", () => {
    expect(START_COINS).toBeGreaterThanOrEqual(levelFee(2));
  });
  it("prices co-op rooms the same way", () => {
    for (let n = 2; n <= 10; n++) expect(roomFee(n)).toBeGreaterThan(roomFee(n - 1));
    for (let n = 1; n <= 10; n++) {
      expect(roomFee(n) % 5).toBe(0);
      expect(roomReward(n, true)).toBeGreaterThan(roomReward(n, false));
      expect(roomReward(n, false)).toBeGreaterThan(roomFee(n));
    }
  });
});

describe("wallet", () => {
  it("starts a new player with START_COINS and reads a broken value the same way", () => {
    resetSave();
    expect(coins()).toBe(START_COINS);
    save.coins = NaN; expect(coins()).toBe(START_COINS);
    save.coins = -5; expect(coins()).toBe(START_COINS);
  });
  it("spends only what it has", () => {
    resetSave();
    expect(spend(START_COINS + 1)).toBe(false);
    expect(coins()).toBe(START_COINS);
    expect(spend(30)).toBe(true);
    expect(coins()).toBe(START_COINS - 30);
    expect(canAfford(START_COINS)).toBe(false);
    expect(spend(-10)).toBe(false);
  });
  it("earns rewards and goes back to the start on Reset progress", () => {
    resetSave();
    earn(250); earn(-40);
    expect(coins()).toBe(START_COINS + 250);
    resetSave();
    expect(coins()).toBe(START_COINS);
  });
});
