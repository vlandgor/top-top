import { describe, expect, it } from "vitest";
import { cancel, COUNT_S, find, FIRST_FIND, group, isReady, newMatchmaking, NEXT_FIND, ready, READY_S, step, toFind, type Member, type MmEvent } from "../src/game/matchmaking";

const you: Member = { kind: "you", name: "Vlad", skill: "normal" };
const friend: Member = { kind: "friend", name: "Dad", skill: "normal" };
/** a fixed, repeatable "random" */
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };

/** run the clock in small steps until `until`, collecting what happened */
function run(m: ReturnType<typeof newMatchmaking>, from: number, until: number, rand = seq(0.5)): MmEvent[] {
  const out: MmEvent[] = [];
  for (let t = from; t <= until + 1e-9; t += 0.1) out.push(...step(m, t, rand));
  return out;
}

/** run the clock until the group is found (the ready check), returning the time it was found */
function untilGroup(m: ReturnType<typeof newMatchmaking>, from = 0, rand = seq(0.5)): number {
  for (let t = from; t < 60; t += 0.1) { step(m, t, rand); if (m.phase !== "search") return t; }
  throw new Error("no group in 60 s");
}

describe("matchmaking", () => {
  it("alone: finds 3 players one by one, with a delay before each", () => {
    const m = newMatchmaking();
    find(m, "dg1", [you], 0, seq(0.5));
    expect(m.phase).toBe("search");
    expect(toFind(m)).toBe(3);
    // nobody in the first moment
    expect(run(m, 0, FIRST_FIND[0] - 0.2)).toEqual([]);
    const ev: MmEvent[] = [];
    for (let t = FIRST_FIND[0]; m.phase === "search"; t += 0.1) ev.push(...step(m, t, seq(0.5)));
    expect(ev.filter(e => e.kind === "found").length).toBe(3);
    expect(ev.at(-1)).toEqual({ kind: "group" });
    expect(m.phase).toBe("ready");
    // each one took at least the shortest delay after the last
    const at = m.found.map(f => f.joinedAt!);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(NEXT_FIND[0] - 0.11);
    // names are all different, and none is yours
    expect(new Set(group(m).map(x => x.name)).size).toBe(4);
  });

  it("with a friend: only the open seats are filled, and the friend stays", () => {
    const m = newMatchmaking();
    find(m, "dg1", [you, friend], 0);
    untilGroup(m);
    expect(m.found.length).toBe(2);
    expect(group(m).map(x => x.kind)).toEqual(["you", "friend", "found", "found"]);
  });

  it("a full party goes straight to the ready check", () => {
    const m = newMatchmaking();
    const ev = find(m, "dg1", [you, friend, { ...friend, name: "A" }, { ...friend, name: "B" }], 0);
    expect(ev).toEqual([{ kind: "group" }]);
    expect(m.phase).toBe("ready");
  });

  it("the ready check: the others are ready in a moment; Ready counts you in; then the group enters", () => {
    const m = newMatchmaking();
    find(m, "dg1", [you], 0);
    const t0 = untilGroup(m);
    run(m, t0, t0 + 3);
    expect(group(m).filter(x => x.kind !== "you").every(x => isReady(m, x, t0 + 3))).toBe(true);
    expect(m.phase).toBe("ready");                   // still waiting on you
    expect(ready(m, t0 + 3)).toEqual([{ kind: "count" }]);
    expect(run(m, t0 + 3, t0 + 3 + COUNT_S - 0.2).some(e => e.kind === "enter")).toBe(false);
    expect(run(m, t0 + 3 + COUNT_S - 0.1, t0 + 3 + COUNT_S + 0.2)).toContainEqual({ kind: "enter" });
    expect(m.phase).toBe("idle");
  });

  it("not ready in time: the found players go and the search starts over", () => {
    const m = newMatchmaking();
    find(m, "dg1", [you], 0);
    const t0 = untilGroup(m);
    const ev = run(m, t0, t0 + READY_S + 0.15);
    expect(ev).toContainEqual({ kind: "timeout" });
    expect(m.phase).toBe("search");
    expect(m.found).toEqual([]);
  });

  it("cancel stops the search", () => {
    const m = newMatchmaking();
    find(m, "dg1", [you], 0);
    run(m, 0, 5);
    cancel(m);
    expect(m.phase).toBe("idle");
    expect(m.found).toEqual([]);
    expect(run(m, 5, 30)).toEqual([]);
  });
});
