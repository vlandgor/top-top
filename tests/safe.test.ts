import { describe, expect, it } from "vitest";
import { lethalAt, safeAt } from "../src/game/hazards";
import { parseLevel } from "../src/levels/parse";
import { solve } from "../src/game/solver";
import type { LevelDef } from "../src/core/types";

// a pulse that hits the whole board every 6 beats: nobody survives it without a safe zone
const base: LevelDef = {
  id: "t", name: "t", mode: "survival", survive: 20, beat: 4,
  map: [".....", ".....", "..AB."],
  sweeps: [{ dir: "all", start: 4, every: 6, warn: 2 }],
};

describe("safe zones", () => {
  it("a green tile is not hit by a sweep, its neighbours are", () => {
    const lv = parseLevel({ ...base, safes: [{ shape: "pad", x: 2, y: 2, w: 2, h: 1, start: 3, every: 6, last: 3 }] });
    const t = 4 * lv.beat;                          // the first pulse
    expect(safeAt(lv, 2, 2, 4).safe).toBe(true);
    expect(lethalAt(lv, 2, 2, t)).toBe("");
    expect(lethalAt(lv, 3, 2, t)).toBe("");
    expect(lethalAt(lv, 1, 2, t)).toBe("sweep");
    expect(lethalAt(lv, 4, 2, t)).toBe("sweep");
  });
  it("it warns before it turns green, and goes after `last` beats", () => {
    const lv = parseLevel({ ...base, safes: [{ shape: "pad", x: 0, y: 0, start: 3, last: 2, warn: 2 }] });
    expect(safeAt(lv, 0, 0, 2).safe).toBe(false);
    expect(safeAt(lv, 0, 0, 2).soon).toBeGreaterThan(0);
    expect(safeAt(lv, 0, 0, 4).safe).toBe(true);
    expect(safeAt(lv, 0, 0, 5).safe).toBe(false);
  });
  it("rows, columns and a moving pad cover the right tiles", () => {
    const rows = parseLevel({ ...base, safes: [{ shape: "rows", y: 0, n: 2, spacing: 2, start: 0 }] });
    expect([0, 1, 2].map(y => safeAt(rows, 1, y, 0).safe)).toEqual([true, false, true]);
    const cols = parseLevel({ ...base, safes: [{ shape: "columns", x: 4, start: 0 }] });
    expect(safeAt(cols, 4, 1, 0).safe && !safeAt(cols, 3, 1, 0).safe).toBe(true);
    const pad = parseLevel({ ...base, safes: [{ shape: "pad", x: 0, y: 0, start: 0, every: 4, last: 2, move: 1 }] });
    expect(safeAt(pad, 0, 0, 0).safe).toBe(true);
    expect(safeAt(pad, 1, 0, 4).safe && !safeAt(pad, 0, 0, 4).safe).toBe(true);
  });
  it("turns an impossible level into one the solver can survive", () => {
    expect(solve(parseLevel(base), { cooldown: 2 })).toBeNull();
    const withSafe = parseLevel({ ...base, safes: [{ shape: "pad", x: 2, y: 2, start: 3, every: 6, last: 3 }] });
    expect(solve(withSafe, { cooldown: 2 })).not.toBeNull();
  });
});
