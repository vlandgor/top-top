import { beforeEach, describe, expect, it } from "vitest";
import { input, S, startLevel, TICK_MS, update } from "../src/game/session";
import { M, matchInput, startMatch, updateMatch } from "../src/game/match";
import { LEVELS } from "../src/levels/levels";
import { ROOMS } from "../src/levels/rooms";
import { resetSave } from "../src/storage/save";

// A press must move the boot inside the call that brings it, never on a later tick: any wait
// here is an input delay under the player's thumb.
beforeEach(() => { resetSave(); });

describe("a press is instant", () => {
  it("alone: two thumbs in the same tick both move at once, wherever in the tick they land", () => {
    for (const at of [0, 0.3, 0.9]) {
      startLevel(LEVELS[0]);
      update((at * TICK_MS) / 1000);
      input(0); expect(S.run!.moves).toBe(1);
      input(1); expect(S.run!.moves).toBe(2);
      expect(S.anim!.idx).toBe(1);
    }
  });
  it("fast alternating, 10 presses a second for a while: none waits, none is lost", () => {
    startLevel(LEVELS[0]);
    let n = 0;
    for (let ms = 0; ms < 3000 && S.run!.status === "play"; ms += 10) {
      if (ms % 100 === 0) { input((n % 2) as 0 | 1); n++; expect(S.run!.moves).toBe(n); }
      update(0.01);
    }
    expect(n).toBeGreaterThan(5);
  });
  it("in a room with others, the same", () => {
    startMatch(ROOMS.find(r => r.mode === "collect")!, [{ kind: "you", skill: "normal" }, { kind: "bot", skill: "easy" }]);
    while (M.phase === "count") updateMatch(0.05);
    const p = () => M.room!.pairs[M.you].moves;
    const was = p();
    matchInput(0); expect(p()).toBe(was + 1);
    matchInput(1); expect(p()).toBe(was + 2);
  });
});
