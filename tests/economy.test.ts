import { describe, expect, it } from "vitest";
import { levelReward, roomFee, roomReward, START_COINS } from "../src/game/economy";
import { leaveMatch, M, payRoom, roomFeeNow, roomRewardNow, startMatch, updateMatch } from "../src/game/match";
import { roomsOf } from "../src/levels/rooms";
import { canAfford, coins, earn, ownsMode, spend, unlockMode } from "../src/storage/wallet";
import { resetSave, save } from "../src/storage/save";
import type { LevelDef } from "../src/core/types";
import { decodeProof } from "../src/game/solver";
import { enterLevel, input, leaveLevel, restart, rewardNow, S, TICK_MS, update } from "../src/game/session";

describe("economy", () => {
  it("pays more for every later solo level, in whole fives", () => {
    for (let n = 2; n <= 30; n++) {
      expect(levelReward(n)).toBeGreaterThan(levelReward(n - 1));
      expect(levelReward(n) % 5).toBe(0);
    }
  });
  it("lets a new player try the first room, and the first clears pay for more tries", () => {
    expect(START_COINS).toBeGreaterThanOrEqual(roomFee(1));
    expect(levelReward(1) + levelReward(2)).toBeGreaterThanOrEqual(roomFee(1));
  });
  it("prices co-op rooms on a rising curve, and a win pays more than a try costs", () => {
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

describe("solo levels", () => {
  // play a level through the live session with its proof, as a player would
  const win = (def: LevelDef) => {
    for (const a of decodeProof(def.proof!)) {
      if (S.run!.status !== "play") break;
      if (a) input(a === 1 ? 0 : 1);
      update(TICK_MS / 1000);
    }
    expect(S.run!.status).toBe("won");
  };
  // the rooms of a mode: a room alone pays by its number in the mode
  const [l1, l2] = roomsOf("destination");

  it("are free to play and retry, and pay their first clear once", () => {
    resetSave(); leaveLevel();
    save.coins = 0;
    expect(enterLevel(l2)).toBe(true);                  // free, even with no coins
    restart(); restart();
    expect(coins()).toBe(0);
    expect(rewardNow(l2)).toBe(levelReward(2));
    win(l2);
    expect(S.reward).toBe(levelReward(2));
    expect(coins()).toBe(levelReward(2));
    // a replay is free and pays nothing
    expect(rewardNow(l2)).toBe(0);
    expect(enterLevel(l2)).toBe(true);
    win(l2);
    expect(S.reward).toBe(0);
    expect(coins()).toBe(levelReward(2));
  });

  it("pays level 1's first clear too", () => {
    resetSave(); leaveLevel();
    expect(enterLevel(l1)).toBe(true);
    win(l1);
    expect(coins()).toBe(START_COINS + levelReward(1));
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
    const [r1] = roomsOf("survival");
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

  it("charges every attempt, restarts included, and pays a win", () => {
    resetSave(); leaveMatch();
    save.coins = 1000;
    expect(roomFeeNow(room1)).toBe(roomFee(1));
    expect(payRoom(room1)).toBe(true);
    expect(roomFeeNow(room1)).toBe(roomFee(1));        // a restart costs the fee again
    expect(payRoom(room1)).toBe(true);
    expect(coins()).toBe(1000 - 2 * roomFee(1));
    startMatch(room1, team); playOut();
    expect(M.room!.status).toBe("won");
    expect(M.reward).toBe(roomReward(1, true));
    expect(coins()).toBe(1000 - 2 * roomFee(1) + roomReward(1, true));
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
