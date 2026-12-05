import { describe, expect, it } from "vitest";
import type { SweepDir } from "../src/core/types";
import { parseLevel } from "../src/levels/parse";
import { laneOf, lethalAt } from "../src/game/hazards";

// The event shapes from the sandbox: each one hits where its name says.
const board = (w: number, h: number) => Array.from({ length: h }, (_, y) => (y === h - 1 ? "AB" + ".".repeat(w - 2) : ".".repeat(w)));
/** the tiles a one-pass sweep hits at some point, as "x,y" */
function hitTiles(dir: SweepDir, w = 9, h = 7, extra: object = {}): Set<string> {
  const lv = parseLevel({ id: "t", name: "t", mode: "destination", beat: 1, map: board(w, h), sweeps: [{ dir, start: 3, warn: 0, speed: 1, ...extra }] });
  const out = new Set<string>();
  for (let t = 0; t < 200; t++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (lethalAt(lv, x, y, t)) out.add(`${x},${y}`);
  return out;
}

describe("event shapes", () => {
  it("a spiral visits every tile once, in from the edge", () => {
    const seen = new Set<number>();
    for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) seen.add(laneOf({ dir: "spiral" }, x, y, 6, 5));
    expect(seen.size).toBe(30);
    expect(laneOf({ dir: "spiral" }, 0, 0, 6, 5)).toBe(0);
    expect(laneOf({ dir: "spiral" }, 5, 0, 6, 5)).toBe(5);
  });

  it("rings, walls and the diamond cover the board; the cross and the X only their arms", () => {
    for (const d of ["ringOut", "ringIn", "diamond", "spiral"] as const) expect(hitTiles(d).size, d).toBe(63);
    const cross = hitTiles("cross");
    expect(cross.has("4,0") && cross.has("0,3") && cross.has("8,3")).toBe(true);
    expect(cross.has("1,1")).toBe(false);
    const x = hitTiles("xcross");
    expect(x.has("1,0") && x.has("7,6") && x.has("4,3")).toBe(true);
    expect(x.has("4,0")).toBe(false);
  });

  it("the beam never hits its hub", () => {
    const b = hitTiles("beam", 9, 7, { size: 16 });
    expect(b.has("4,3")).toBe(false);
    expect(b.size).toBe(62);
  });

  it("checker hits half the board on a pass; rain and bombs are the same every time", () => {
    expect(hitTiles("checker", 8, 6).size).toBe(24);
    expect([...hitTiles("rain", 9, 7, { seed: 5, density: 0.3 })]).toEqual([...hitTiles("rain", 9, 7, { seed: 5, density: 0.3 })]);
    expect(hitTiles("bombs", 9, 7, { seed: 2, size: 1 }).size).toBeLessThanOrEqual(9);
  });

  it("a snake's tail is as deadly as its head", () => {
    const lv = parseLevel({ id: "t", name: "t", mode: "destination", beat: 1, map: board(8, 4), sentries: [{ path: "0,1 7,1", len: 3 }] });
    // at beat 5 the head is on 5,1 and the tail on 4,1 and 3,1
    expect(lethalAt(lv, 5, 1, 5)).toBe("sentry");
    expect(lethalAt(lv, 3, 1, 5)).toBe("sentry");
    expect(lethalAt(lv, 2, 1, 5)).toBe("");
  });
});
