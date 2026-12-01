import { describe, expect, it } from "vitest";
import { levelFee, levelReward, roomFee, roomReward, START_COINS } from "../src/game/economy";
import { leaveMatch, M, payRoom, roomFeeNow, roomRewardNow, startMatch, updateMatch } from "../src/game/match";
import { roomsOf } from "../src/levels/rooms";
import { canAfford, coins, earn, ownsMode, spend, unlockMode } from "../src/storage/wallet";
import { resetSave, save } from "../src/storage/save";
import type { LevelDef } from "../src/core/types";
import { levelsOf } from "../src/levels/levels";
import { decodeProof } from "../src/game/solver";
import { enterLevel, feeNow, input, leaveLevel, restart, rewardNow, S, TICK_MS, update } from "../src/game/session";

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

describe("solo fees", () => {
  // play a level through the live session with its proof, as a player would
  const win = (def: LevelDef) => {
    for (const a of decodeProof(def.proof!)) {
      if (S.run!.status !== "play") break;
      if (a) input(a === 1 ? 0 : 1);
      update(TICK_MS / 1000);
    }
    expect(S.run!.status).toBe("won");
  };
  const [l1, l2] = levelsOf("destination");

  it("charges on entering, not on retries, and pays a win", () => {
    resetSave(); leaveLevel();
    expect(enterLevel(l1)).toBe(true);
    expect(coins()).toBe(START_COINS);                  // level 1 is free
    win(l1);
    expect(coins()).toBe(START_COINS + levelReward(1, true));
    expect(S.reward).toBe(levelReward(1, true));

    const before = coins();
    expect(enterLevel(l2)).toBe(true);
    expect(coins()).toBe(before - levelFee(2));
    restart(); restart();                               // retries cost nothing
    expect(enterLevel(l2)).toBe(true);                  // nor does Play again before leaving
    expect(coins()).toBe(before - levelFee(2));
    win(l2);
    expect(coins()).toBe(before - levelFee(2) + levelReward(2, true));
    // the win used the entry up: another go pays again, and a replay pays less
    expect(feeNow(l2)).toBe(levelFee(2));
    expect(rewardNow(l2)).toBe(levelReward(2, false));
  });

  it("charges again after leaving, and refuses when the balance is short", () => {
    resetSave(); leaveLevel();
    expect(enterLevel(l2)).toBe(true);
    leaveLevel();
    expect(enterLevel(l2)).toBe(false);                 // 100 - 55 left: 45 < 55
    expect(coins()).toBe(START_COINS - levelFee(2));
  });
});

describe("paid modes", () => {
  it("are Survival and Waves; the rest are free", () => {
    resetSave(); delete save.owned;
    expect(["destination", "collect", "sequence"].every(m => ownsMode(m as never))).toBe(true);
    expect(ownsMode("survival")).toBe(false);
    expect(ownsMode("waves")).toBe(false);
  });
  it("can't be entered until unlocked, and stay unlocked through Reset progress", () => {
    resetSave(); delete save.owned; leaveLevel();
    const [r1] = levelsOf("survival");
    expect(enterLevel(r1)).toBe(false);
    expect(unlockMode("survival")).toBe(true);          // the dev / test build unlocks for free
    expect(enterLevel(r1)).toBe(true);
    resetSave();
    expect(ownsMode("survival")).toBe(true);
    expect(ownsMode("waves")).toBe(false);
    delete save.owned;
  });
});

describe("co-op fees", () => {
  // a room played to the end on this phone by a team of Pro bots
  const playOut = () => { for (let i = 0; i < 4000 && M.phase !== "over"; i++) updateMatch(TICK_MS / 1000); };
  const team = Array.from({ length: 3 }, () => ({ kind: "bot" as const, skill: "hard" as const }));
  const [room1] = roomsOf("collect");

  it("charges each start, pays a win, and Play again after a win pays again", () => {
    resetSave(); leaveMatch();
    expect(roomFeeNow(room1)).toBe(roomFee(1));
    expect(payRoom(room1)).toBe(true);
    expect(coins()).toBe(START_COINS - roomFee(1));
    expect(roomFeeNow(room1)).toBe(0);                 // a restart before winning is free
    startMatch(room1, team); playOut();
    expect(M.room!.status).toBe("won");
    expect(M.reward).toBe(roomReward(1, true));
    expect(coins()).toBe(START_COINS - roomFee(1) + roomReward(1, true));
    expect(roomFeeNow(room1)).toBe(roomFee(1));        // the win used the entry up
    expect(roomRewardNow(room1)).toBe(roomReward(1, false));
    leaveMatch();
  });

  it("won't start a room the player can't pay for", () => {
    resetSave(); leaveMatch();
    save.coins = roomFee(1) - 5;
    expect(payRoom(room1)).toBe(false);
    expect(coins()).toBe(roomFee(1) - 5);
  });
});
