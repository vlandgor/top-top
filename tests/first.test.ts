import { describe, expect, it } from "vitest";
import type { Boot, Run } from "../src/core/types";
import { advance, newRun, nextTileOf, press } from "../src/game/rules";
import { input, S, startWing, TICK_MS, update } from "../src/game/session";
import { solve } from "../src/game/solver";
import { arrival } from "../src/game/wing";
import { parseLevel } from "../src/levels/parse";
import { FIRST } from "../src/levels/wings/first";
import { resetSave, save } from "../src/storage/save";

// First Steps, the first launch: each room teaches its one idea, nobody gets stuck, and the
// last door leads straight into The Threshold.
const room = (id: string) => parseLevel(FIRST.rooms.find(r => r.id === id)!);
const HUMAN = { cooldown: 2, maxTicks: 600 };

/** press the two boots in turn, `first` first, up to n times: the presses it took, or null */
function alternate(id: string, first: Boot, n: number): number | null {
  const r = newRun(room(id));
  for (let i = 0; i < n; i++) { press(r, ((i + first) % 2) as Boot); if (r.status === "won") return i + 1; advance(r); }
  return null;
}

describe("First Steps", () => {
  it("walk: alternating gets there, whichever boot goes first", () => {
    expect(alternate("first-walk", 0, 10)).not.toBeNull();
    expect(alternate("first-walk", 1, 10)).not.toBeNull();
  });
  it("turn: the quickest way starts by pressing one button twice", () => {
    const acts = solve(room("first-turn"))!.actions.filter(Boolean);
    expect(acts.slice(0, 2)).toEqual([2, 2]);
  });
  it("the edge: there is no way out without a step back", () => {
    const lv = room("first-edge"), seen = new Set<string>();
    let open = [lv.start], out = false;
    while (open.length) {
      const next: typeof open = [];
      for (const b of open) for (const who of [0, 1] as Boot[]) {
        const t = nextTileOf(lv, b, who);
        if (t.back) continue;
        const nb = [{ ...b[0] }, { ...b[1] }] as typeof b; nb[who] = { x: t.x, y: t.y };
        if (nb.some(p => p.x === lv.doors[0].x && p.y === lv.doors[0].y)) out = true;
        const k = JSON.stringify(nb); if (!seen.has(k)) { seen.add(k); next.push(nb); }
      }
      open = next;
    }
    expect(out).toBe(false);
  });
  it("no safe room traps a player who only alternates", () => {
    for (const id of ["first-turn", "first-edge"]) for (const who of [0, 1] as Boot[]) expect(alternate(id, who, 40), id).not.toBeNull();
  });
  it("danger: standing still is safe for 5 s, and always, where you arrive", () => {
    const r = newRun(room("first-danger"));
    for (let i = 0; i < 400; i++) advance(r);
    expect(r.status).toBe("play");
  });
  it("leads room to room into The Threshold, alone, saved there, and isn't kept as a wing", () => {
    resetSave();
    startWing(FIRST);
    const visited: string[] = [];
    for (let k = 0; k < 4; k++) {
      visited.push(S.wing!.st.room);
      const run = S.run, sol = solve(S.lv!, { ...HUMAN, start: arrival(S.wing!.def, S.wing!.st), goal: (r: Run) => r.exit >= 0 })!;
      for (const a of sol.actions) { if (S.run !== run || run!.status !== "play") break; if (a) input(a === 1 ? 0 : 1); update(TICK_MS / 1000); }
      for (let i = 0; i < 10 && S.run === run; i++) update(0.05);
    }
    expect(visited).toEqual(FIRST.rooms.map(r => r.id));
    expect(S.wing!.def.id).toBe("dg1");
    expect(S.wing!.st.room).toBe("dg1-entry");
    expect(S.screen).toBe("play");
    expect(save.wings?.first).toBeUndefined();
    expect(save.wings?.dg1.room).toBe("dg1-entry");
    expect(save.wingsDone).toBeUndefined();
  }, 60000);
});
