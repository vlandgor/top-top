import { describe, expect, it } from "vitest";
import type { Boot, Run, Vec } from "../src/core/types";
import { pressToward, turnToward } from "../src/game/hint";
import { advance, doorOpen, newRun, nextTileOf, objectiveMet, press } from "../src/game/rules";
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

const SAFE = ["first-wake", "first-walk", "first-turn", "first-edge"];
/** press by a rule until the door is gone through, up to n times: the presses it took, or null */
function play(id: string, who: (r: Run, i: number) => Boot, n: number): number | null {
  const r = newRun(room(id));
  for (let i = 0; i < n; i++) { press(r, who(r, i)); if (r.status === "won") return i + 1; advance(r); }
  return null;
}
const alternate = (first: Boot) => (_r: Run, i: number) => ((i + first) % 2) as Boot;

describe("First Steps", () => {
  it("every room starts with its door shut, and its objective opens it", () => {
    for (const d of FIRST.rooms) {
      const r = newRun(parseLevel(d));
      expect(objectiveMet(r), d.id).toBe(false);
      expect(doorOpen(r, 0), d.id).toBe(false);
    }
  });
  it("wake up: one press of each boot, in either order, wakes both", () => {
    for (const order of [[0, 1], [1, 0]] as Boot[][]) {
      const r = newRun(room("first-wake"));
      for (const who of order) { press(r, who); advance(r); }
      expect(objectiveMet(r)).toBe(true);
    }
  });
  it("walk: alternating gets there, whichever boot goes first; one button alone never does", () => {
    for (const who of [0, 1] as Boot[]) {
      expect(play("first-walk", alternate(who), 16)).not.toBeNull();
      expect(play("first-walk", () => who, 100)).toBeNull();
    }
  });
  it("turn: either button, pressed over and over, finds all four lights", () => {
    for (const who of [0, 1] as Boot[]) {
      const r = newRun(room("first-turn"));
      for (let i = 0; i < 7; i++) { press(r, who); advance(r); }
      expect(objectiveMet(r)).toBe(true);
    }
  });
  it("the edge: the lights can't both be had without a step back", () => {
    const lv = room("first-edge"), seen = new Set<string>();
    let open = [{ b: lv.start as [Vec, Vec], got: 0 }], all = false;
    while (open.length) {
      const next: typeof open = [];
      for (const n of open) for (const who of [0, 1] as Boot[]) {
        const t = nextTileOf(lv, n.b, who);
        if (t.back) continue;
        const b = [{ ...n.b[0] }, { ...n.b[1] }] as [Vec, Vec]; b[who] = { x: t.x, y: t.y };
        const got = lv.items.reduce((g, it, i) => it.x === t.x && it.y === t.y ? g | (1 << i) : g, n.got);
        if (got === 3) all = true;
        const k = JSON.stringify([b, got]); if (!seen.has(k)) { seen.add(k); next.push({ b, got }); }
      }
      open = next;
    }
    expect(all).toBe(false);
  });
  it("following the pulsing button gets out of every safe room", () => {
    const hint = (r: Run): Boot => {
      const turn = r.lv.def.id === "first-turn" ? turnToward(r) : -1, who = turn >= 0 ? turn : pressToward(r);
      expect(who).not.toBe(-1);
      return who as Boot;
    };
    for (const id of SAFE) expect(play(id, hint, 30), id).not.toBeNull();
  });
  it("no safe room traps a player who only alternates", () => {
    for (const id of SAFE) for (const who of [0, 1] as Boot[]) expect(play(id, alternate(who), 60), id).not.toBeNull();
  });
  it("standing still where you arrive is always safe, and the test has no tip", () => {
    for (const d of FIRST.rooms) {
      const r = newRun(parseLevel(d));
      for (let i = 0; i < 400; i++) advance(r);
      expect(r.status, d.id).toBe("play");
      expect(!!d.hint, d.id).toBe(d.id !== "first-test");
    }
  });
  it("leads room to room into The Threshold, alone, saved there, and isn't kept as a wing", () => {
    resetSave();
    startWing(FIRST);
    const visited: string[] = [];
    for (let k = 0; k < FIRST.rooms.length; k++) {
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
