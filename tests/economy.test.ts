import { describe, expect, it } from "vitest";
import { FREE_MODES, isPaidMode } from "../src/game/economy";
import { leaveMatch, M, startMatch, updateMatch } from "../src/game/match";
import { roomsOf } from "../src/levels/rooms";
import { ownsMode, unlockMode } from "../src/storage/wallet";
import { resetSave, save } from "../src/storage/save";
import type { LevelDef } from "../src/core/types";
import { decodeProof } from "../src/game/solver";
import { enterLevel, input, isCleared, leaveLevel, restart, S, TICK_MS, update } from "../src/game/session";

// There is no in-game currency: playing is free, and the only purchases are one-time unlocks of
// paid modes (game/economy.ts).

describe("rooms alone", () => {
  // play a room through the live session with its proof, as a player would
  const win = (def: LevelDef) => {
    for (const a of decodeProof(def.proof!)) {
      if (S.run!.status !== "play") break;
      if (a) input(a === 1 ? 0 : 1);
      update(TICK_MS / 1000);
    }
    expect(S.run!.status).toBe("won");
  };
  const [r1, r2] = roomsOf("destination");

  it("are free to play and retry as often as you like; a clear opens the next", () => {
    resetSave(); leaveLevel();
    expect(enterLevel(r1)).toBe(true);
    restart(); restart();
    win(r1);
    expect(S.first).toBe(true);                          // the first clear (for friends' Activity)
    expect(isCleared(r1.id)).toBe(true);
    expect(enterLevel(r1)).toBe(true);
    win(r1);
    expect(S.first).toBe(false);                         // a replay
    expect(enterLevel(r2)).toBe(true);
  });
});

describe("paid modes", () => {
  it("are Survival and Waves; the rest are free", () => {
    resetSave(); delete save.owned;
    expect(FREE_MODES).toEqual(["destination", "collect", "sequence"]);
    expect(["destination", "collect", "sequence"].every(m => ownsMode(m as never) && !isPaidMode(m as never))).toBe(true);
    expect(ownsMode("survival")).toBe(false);
    expect(ownsMode("waves")).toBe(false);
  });
  it("can't be entered until unlocked, and stay unlocked through Reset progress", () => {
    resetSave(); delete save.owned; leaveLevel();
    const [s1] = roomsOf("survival");
    expect(enterLevel(s1)).toBe(false);
    expect(unlockMode("survival")).toBe(true);          // the dev / test build unlocks for free
    expect(enterLevel(s1)).toBe(true);
    resetSave();
    expect(ownsMode("survival")).toBe(true);
    expect(ownsMode("waves")).toBe(false);
    delete save.owned;
  });
});

describe("rooms in a group", () => {
  it("start and play again without any cost", () => {
    resetSave();
    const [room1] = roomsOf("collect");
    const team = Array.from({ length: 3 }, () => ({ kind: "bot" as const, skill: "hard" as const }));
    startMatch(room1, team);
    for (let i = 0; i < 4000 && M.phase !== "over"; i++) updateMatch(TICK_MS / 1000);
    expect(M.room!.status).toBe("won");
    expect(save.roomBest?.[`${room1.id}/3`]).toBeGreaterThan(0);
    expect(isCleared(room1.id)).toBe(true);
    leaveMatch();
  });
});
