import { describe, expect, it } from "vitest";
import type { Run, Vec } from "../src/core/types";
import { parseLevel } from "../src/levels/parse";
import { newRun, press, advance } from "../src/game/rules";
import { solve, replay } from "../src/game/solver";
import { arrival, checkWing, END, keepFinds, leaveRoom, newWing, roomOf, type WingDef } from "../src/game/wing";
import { WINGS } from "../src/levels/wings";
import { FIRST } from "../src/levels/wings/first";

// Every wing must be finishable by a person: each door reachable from every way into its room,
// at a human pace (a press every other tick), the keys and gems reachable, and locks holding.

const HUMAN = { cooldown: 2, maxTicks: 1200 };

/** every way into a room: its A / B (the wing's start room), and the start of each door into it */
function entries(w: WingDef, id: string): { from: string; start: readonly [Vec, Vec] }[] {
  const def = roomOf(w, id), lv = parseLevel(def);
  const out: { from: string; start: readonly [Vec, Vec] }[] = [];
  if (def.map.some(r => r.includes("A"))) out.push({ from: "start", start: lv.start });
  for (const d of lv.doors) if (d.start) out.push({ from: d.to, start: d.start });
  return out;
}
const allKeys = (w: WingDef) => w.rooms.flatMap(r => (r.keys || []).map(k => k.trim().split(/\s+/)[1]));

for (const w of [FIRST, ...WINGS]) {
  describe(`wing ${w.id}`, () => {
    it("is a sound map: doors lead somewhere, arrivals have starts, locks have keys, there is an end", () => {
      expect(checkWing(w)).toEqual([]);
    });

    for (const def of w.rooms) {
      const lv = parseLevel(def);
      describe(`room ${def.id}`, () => {
        for (const e of entries(w, def.id)) {
          it(`arriving from ${e.from}: alive, and every door can be reached`, () => {
            expect(newRun(lv, { start: e.start }).status).toBe("play");
            lv.doors.forEach((d, i) => {
              const sol = solve(lv, { ...HUMAN, start: e.start, keys: allKeys(w), goal: (r: Run) => r.exit === i });
              expect(sol, `door ${i} to ${d.to}`).not.toBeNull();
            });
          }, 60000);
          for (const [i, k] of lv.keys.entries()) {
            it(`arriving from ${e.from}: key ${k.id} can be picked up`, () => {
              expect(solve(lv, { ...HUMAN, start: e.start, goal: (r: Run) => r.keys.includes(lv.keys[i].id) })).not.toBeNull();
            }, 60000);
          }
          for (const i of lv.gems.keys()) {
            it(`arriving from ${e.from}: gem ${i} can be picked up`, () => {
              expect(solve(lv, { ...HUMAN, start: e.start, goal: (r: Run) => r.gems[i] })).not.toBeNull();
            }, 60000);
          }
        }
        lv.doors.forEach((d, i) => {
          if (!d.lock) return;
          it(`door ${i} stays shut without the ${d.lock} key`, () => {
            for (const e of entries(w, def.id)) {
              expect(solve(lv, { ...HUMAN, start: e.start, goal: (r: Run) => r.exit === i })).toBeNull();
            }
          }, 60000);
        });
      });
    }
  });
}

describe("wing dg1: a whole run, room to room", () => {
  const w = WINGS[0];

  /** play the room you are in to a door (or a key first), as the solver finds it, and leave */
  function through(st: ReturnType<typeof newWing>, goal: (r: Run) => boolean) {
    const lv = parseLevel(roomOf(w, st.room));
    const opts = { start: arrival(w, st), keys: st.keys, solved: st.solved.includes(st.room) };
    const sol = solve(lv, { ...HUMAN, ...opts, goal });
    expect(sol, `in ${st.room}`).not.toBeNull();
    return { lv, r: replay(lv, sol!.actions, opts) };
  }
  const door = (to: string) => (r: Run) => r.exit >= 0 && r.lv.doors[r.exit].to === to;

  it("goes entry → hall → fork → lights → switch → vault (key) → switch → lights → fork → ante → boss → end", () => {
    let st = newWing(w);
    for (const to of ["dg1-hall", "dg1-fork", "dg1-lights", "dg1-switch", "dg1-vault"]) st = leaveRoom(st, through(st, door(to)).r);
    expect(st.room).toBe("dg1-vault");
    // the key, then back out the way you came
    const k = through(st, r => r.keys.includes("gold"));
    st = keepFinds(st, k.r);
    expect(st.keys).toContain("gold");
    st = leaveRoom(st, through(st, door("dg1-switch")).r);
    st = leaveRoom(st, through(st, door("dg1-lights")).r);
    // the lights room was solved on the way in: its doors are open at once
    expect(st.solved).toContain("dg1-lights");
    const back = newRun(parseLevel(roomOf(w, st.room)), { start: arrival(w, st), solved: true });
    expect(back.status).toBe("play");
    for (const to of ["dg1-fork", "dg1-ante", "dg1-boss", END]) st = leaveRoom(st, through(st, door(to)).r);
    expect(st.cleared).toBe(true);
    expect(st.seen.length).toBe(8);                // all but the optional secret room
  }, 120000);

  it("arrives at the door it came through", () => {
    let st = newWing(w);
    st = leaveRoom(st, through(st, door("dg1-hall")).r);
    expect(arrival(w, st)).toEqual(parseLevel(roomOf(w, "dg1-hall")).doors.find(d => d.to === "dg1-entry")!.start);
  }, 60000);
});

describe("dungeon rooms: the rules", () => {
  const room = (extra: object = {}) => parseLevel({
    id: "t", name: "t", mode: "destination", map: ["......", ".AB...", "......"],
    doors: [{ at: "5,1", to: "x" }], ...extra,
  });

  it("a room with nothing to do is left by walking onto its door", () => {
    const r = newRun(room());
    for (let i = 0; i < 40 && r.status === "play"; i++) { press(r, (i % 2) as 0 | 1); advance(r); advance(r); }
    expect(r.status).toBe("won");
    expect(r.exit).toBe(0);
  });

  it("a locked door opens with its key, picked up in the same room", () => {
    const lv = room({ doors: [{ at: "5,1", to: "x", lock: "k" }], keys: ["3,0 k"] });
    expect(solve(lv, { goal: (r: Run) => r.exit === 0, keys: [] })).not.toBeNull();
    const noKey = room({ doors: [{ at: "5,1", to: "x", lock: "k" }] });
    expect(solve(noKey, { goal: (r: Run) => r.exit === 0, keys: [] })).toBeNull();
  });

  it("a trial's doors open only once its objective is met", () => {
    const lv = parseLevel({ id: "t", name: "t", mode: "collect", map: [".....o", ".AB...", "......"], doors: [{ at: "5,2", to: "x" }] });
    const sol = solve(lv, { goal: (r: Run) => r.exit === 0 })!;
    const r = replay(lv, sol.actions);
    expect(r.got).toBe(1);
  });
});

// ---- the live game: the session plays a wing, door to door, with checkpoints and saving ----
import { S, startWing, input, update, TICK_MS } from "../src/game/session";
import { resetSave, save } from "../src/storage/save";

describe("the session plays a wing", () => {
  const w = WINGS[0];
  /** play the room the session is in to `goal`, pressing as the solver found, tick by tick */
  function playTo(goal: (r: Run) => boolean) {
    const st = S.wing!.st;
    const sol = solve(S.lv!, { ...HUMAN, start: arrival(w, st), keys: st.keys, solved: st.solved.includes(st.room), goal });
    expect(sol, `in ${st.room}`).not.toBeNull();
    const run = S.run;
    for (const a of sol!.actions) { if (S.run !== run || run!.status !== "play") break; if (a) input(a === 1 ? 0 : 1); update(TICK_MS / 1000); }
  }
  const door = (to: string) => (r: Run) => r.exit >= 0 && r.lv.doors[r.exit].to === to;
  /** the next room comes in a moment after the door (it may have already) */
  const next = () => { for (let i = 0; i < 10 && S.run!.status === "won" && !S.wing!.st.cleared; i++) update(0.05); };

  it("goes door to door, keeps the key, saves where it is, and clears the wing", () => {
    resetSave();
    startWing(w, true);
    expect(S.wing!.st.room).toBe("dg1-entry");
    for (const to of ["dg1-hall", "dg1-fork", "dg1-lights", "dg1-switch", "dg1-vault"]) { playTo(door(to)); next(); expect(S.wing!.st.room).toBe(to); }
    expect(save.wings?.dg1.room).toBe("dg1-vault");
    // the key, then back out the way you came, in one go
    playTo(r => door("dg1-switch")(r) && r.keys.includes("gold")); next();
    expect(S.wing!.st.keys).toContain("gold");
    playTo(door("dg1-lights")); next();
    for (const to of ["dg1-fork", "dg1-ante", "dg1-boss"]) { playTo(door(to)); next(); }
    S.onWin = () => {};                              // the menus show the results; here, only that they would
    playTo(door(END)); update(1);
    expect(S.wing!.st.cleared).toBe(true);
    expect(S.screen).toBe("won");
    expect(save.wings?.dg1).toBeUndefined();
    expect(save.wingsDone?.dg1.hits).toBe(0);
  }, 120000);

  it("a hit starts the room over from its door, and counts", () => {
    resetSave();
    startWing(w, true);
    playTo(door("dg1-hall")); next();
    const at = S.run!.boots.map(b => ({ ...b }));
    // stand still in the hall until the wall sweeps through
    for (let i = 0; i < 80 && S.run!.status === "play"; i++) update(TICK_MS / 1000);
    expect(S.run!.status).toBe("dead");
    update(1);
    expect(S.wing!.hits).toBe(1);
    expect(S.wing!.st.room).toBe("dg1-hall");
    expect(S.run!.boots).toEqual(at);
  }, 60000);

  it("leaving mid-wing and coming back goes on at the last door", () => {
    resetSave();
    startWing(w, true);
    playTo(door("dg1-hall")); next();
    S.wing = null;
    startWing(w);
    expect(S.wing!.st.room).toBe("dg1-hall");
    expect(S.wing!.st.from).toBe("dg1-entry");
  }, 60000);
});

// ---- a team: plates, and the whole wing played by bots through the live match -------------
import { newRoom, pressPair, advanceRoom, roomDoorOpen } from "../src/game/room";
import { M, startWingMatch, updateMatch } from "../src/game/match";

describe("a team in a dungeon room", () => {
  const plateRoom = () => parseLevel({
    id: "t", name: "t", mode: "destination", map: ["......", "AB....", "......", "......"],
    plates: ["1,0 p"], hold: 4, doors: [{ at: "5,1", to: "x", plate: "p" }],
  });
  it("a plate holds its door only while someone stands on it", () => {
    const lv = plateRoom();
    const room = newRoom(lv, 2, { starts: [[{ x: 0, y: 1 }, { x: 1, y: 1 }], [{ x: 3, y: 2 }, { x: 4, y: 2 }]] });
    expect(roomDoorOpen(room, 0)).toBe(false);
    // pair 0's right boot swings up onto the plate
    pressPair(room, 0, 1);
    expect(room.pairs[0].boots[1]).toEqual({ x: 1, y: 0 });
    expect(roomDoorOpen(room, 0)).toBe(true);
    advanceRoom(room);
    expect(roomDoorOpen(room, 0)).toBe(true);      // still standing there
    pressPair(room, 0, 1);                          // and off again
    expect(roomDoorOpen(room, 0)).toBe(false);      // no hold for a team
  });
  it("alone, a plate keeps its door open for the room's hold", () => {
    const lv = plateRoom(), r = newRun(lv, { start: [{ x: 0, y: 1 }, { x: 1, y: 1 }] });
    press(r, 1); expect(r.plateOn[0]).toBe(true);
    advance(r); advance(r); press(r, 1);            // stepped off at tick 2: last stood on at tick 2
    expect(r.plateOn[0]).toBe(false);
    while (r.tick < 2 + 16) advance(r);
    expect(doorOpenNow(r)).toBe(true);              // 4 beats of 4 ticks: still open at tick 18
    advance(r);
    expect(doorOpenNow(r)).toBe(false);             // and shut at 19
  });
});
import { doorOpen } from "../src/game/rules";
const doorOpenNow = (r: Run) => doorOpen(r, 0);

describe("bots play the whole wing as a team", () => {
  const w = WINGS[0];
  // where the leading bot (standing in for the person) goes in each room, in order
  const ROUTE = ["dg1-hall", "dg1-fork", "dg1-lights", "dg1-switch", "dg1-vault", "dg1-switch", "dg1-lights", "dg1-fork", "dg1-ante", "dg1-boss", END];

  for (const n of [2, 4]) {
    it(`with ${n} pairs: the plate held, the key fetched, every door gone through, the wing cleared`, () => {
      resetSave();
      const route = ROUTE.slice();
      let rooms = 0;
      M.onWingNote = note => { if (note.kind === "room") { rooms++; M.bots[0]!.dest = route.shift() ?? null; } };
      M.onOver = null;
      startWingMatch(w, Array.from({ length: n }, () => ({ kind: "bot" as const, skill: "hard" as const })), true);
      for (let i = 0; i < 60000 && !M.wing!.st.cleared; i++) updateMatch(TICK_MS / 1000);
      expect(M.wing!.st.cleared, `stuck in ${M.wing!.st.room} with ${M.wing!.hits} wipes`).toBe(true);
      expect(rooms).toBe(ROUTE.length);
      expect(M.wing!.st.keys).toContain("gold");
    }, 120000);
  }
});
