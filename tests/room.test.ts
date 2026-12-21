import { afterEach, describe, expect, it } from "vitest";

// These tests are long and fully synchronous (minutes of bot teams playing rooms). Vitest only
// hears back from its worker between macrotasks, so without a pause it times out after 60 s
// ("Timeout calling onTaskUpdate") even though every test passes. Let it breathe after each.
afterEach(() => new Promise<void>(r => setTimeout(r, 0)));
import type { LevelDef } from "../src/core/types";
import { parseLevel } from "../src/levels/parse";
import { forPlayers, isBoss, ROOMS } from "../src/levels/rooms";
import { advanceRoom, newRoom, pressPair, RESPAWN_TICKS } from "../src/game/room";
import { Bot, botsAct, SKILLS, type SkillId } from "../src/game/bot";

const room = (map: string[], starts: string[], extra: Partial<LevelDef> = {}) =>
  parseLevel({ id: "t", name: "t", mode: "collect", map, starts, ...extra });

describe("room levels", () => {
  it("list a start per player instead of A / B", () => {
    const lv = room(["o....", ".....", "....o"], ["0,1 1,1", "3,1 4,1"]);
    expect(lv.starts).toEqual([[{ x: 0, y: 1 }, { x: 1, y: 1 }], [{ x: 3, y: 1 }, { x: 4, y: 1 }]]);
    expect(lv.start).toEqual(lv.starts[0]);
  });

  it("refuse A / B on the map, and starts whose boots aren't neighbours", () => {
    expect(() => room(["AB..", "...."], ["0,1 1,1"])).toThrow(/no A \/ B/);
    expect(() => room(["....", "...."], ["0,0 2,0"])).toThrow(/neighbours/);
  });
});

describe("co-op rules", () => {
  it("lights are shared: one player's pickup counts for the team", () => {
    const lv = room([".o...", ".....", "....."], ["0,1 1,1", "3,1 4,1"]);
    const r = newRoom(lv, 2);
    pressPair(r, 0, 1);                       // pair 0's right boot, counterclockwise: north-east of A = 1,0
    expect(r.taken[0]).toBe(true);
    expect([r.got, r.pairs[0].got, r.pairs[1].got]).toEqual([1, 1, 0]);
    expect(r.status).toBe("won");
  });

  it("pairs don't block each other: they can stand on the same tiles", () => {
    const lv = room([".....", ".....", ".....", "o...o"], ["1,1 2,1", "1,2 2,2"]);
    const r = newRoom(lv, 2);
    expect(pressPair(r, 1, 1)).toBe(true);    // pair 1's right boot swings to 2,1: pair 0's right boot is there
    expect(r.pairs[1].boots[1]).toEqual({ x: 2, y: 1 });
  });

  it("each player gets three presses per tick, independently", () => {
    const lv = room([".....", ".....", "....o"], ["0,1 1,1", "3,1 4,1"]);
    const r = newRoom(lv, 2);
    expect(pressPair(r, 0, 0)).toBe(true);
    expect(pressPair(r, 0, 1)).toBe(true);
    expect(pressPair(r, 0, 0)).toBe(true);
    expect(pressPair(r, 0, 1)).toBe(false);
    expect(pressPair(r, 1, 0)).toBe(true);
  });

  it("a death costs a shared life; the pair comes back at its start", () => {
    // a sentry standing on 1,0: pair 0's left boot swings clockwise from west of B onto it
    const lv = room([".....", ".....", "....o"], ["0,1 1,1", "3,1 4,1"], { sentries: [{ path: "0,0" }], lives: 3 });
    const r = newRoom(lv, 2);
    pressPair(r, 0, 0);
    expect(r.pairs[0].alive).toBe(false);
    expect(r.lives).toBe(2);
    expect(r.status).toBe("play");            // the team plays on
    expect(pressPair(r, 0, 1)).toBe(false);   // no presses while out
    for (let i = 0; i < RESPAWN_TICKS; i++) advanceRoom(r);
    expect(r.pairs[0].alive).toBe(true);
    expect(r.pairs[0].boots).toEqual([{ x: 0, y: 1 }, { x: 1, y: 1 }]);
  });

  it("the run is lost when the lives run out", () => {
    const lv = room([".....", ".....", "....o"], ["0,1 1,1", "3,1 4,1"], { sentries: [{ path: "0,0" }], lives: 1 });
    const r = newRoom(lv, 2);
    pressPair(r, 0, 0);
    expect([r.status, r.why]).toEqual(["lost", "lives"]);
  });

  it("Destination: a pair on the goal is home and safe; every pair home wins", () => {
    // pair 0's right boot swings counterclockwise onto the goal at 1,0
    const lv = room([".G...", ".....", "....."], ["0,1 1,1", "3,1 4,1"], { mode: "destination" });
    const r = newRoom(lv, 2);
    pressPair(r, 0, 1);
    expect(r.pairs[0].home).toBe(true);
    expect(r.status).toBe("play");                  // pair 1 still has to get there
    expect(pressPair(r, 0, 0)).toBe(false);         // home: no more presses
    r.pairs[1].boots = [{ x: 1, y: 1 }, { x: 2, y: 1 }];
    advanceRoom(r);
    pressPair(r, 1, 0);                             // left boot, clockwise from west of B: 1,0
    expect(r.status).toBe("won");
  });

  it("Sequence: one order for the team; a light out of turn costs a life", () => {
    const lv = room([".2...", ".....", ".1..."], ["0,1 1,1", "3,1 4,1"], { mode: "sequence", lives: 3 });
    const r = newRoom(lv, 2);
    pressPair(r, 0, 1);                             // onto 2 first: a fall
    expect(r.pairs[0].alive).toBe(false);
    expect([r.lives, r.got, r.taken[0] || r.taken[1]]).toEqual([2, 0, false]);
  });

  it("Waves: the team needs `need` lights between them", () => {
    const c = room([".o..o", ".....", "....."], ["0,1 1,1", "3,1 4,1"]);
    const lv = { ...c, def: { ...c.def, mode: "waves" as const }, need: 2 };
    const r = newRoom(lv, 2);
    pressPair(r, 0, 1);                             // pair 0 onto 1,0
    expect([r.got, r.status]).toEqual([1, "play"]);
    pressPair(r, 1, 1);                             // pair 1 onto 4,0
    expect([r.got, r.status]).toEqual([2, "won"]);
  });

  it("the run is lost when the clock runs out", () => {
    const lv = room([".....", ".....", "....o"], ["0,1 1,1", "3,1 4,1"], { limit: 2, beat: 4 });
    const r = newRoom(lv, 2);
    for (let i = 0; i < 8; i++) advanceRoom(r);
    expect([r.status, r.why]).toEqual(["lost", "time"]);
  });
});

describe("room levels for more players", () => {
  it("add their extra lights", () => {
    const def = ROOMS.find(r => r.more?.length)!;
    const lights = (n: number) => parseLevel(forPlayers(def, n)).items.length;
    expect(lights(3)).toBeGreaterThan(lights(2));
    expect(lights(4)).toBeGreaterThan(lights(3));
  });
});

// A room's proof (levels.test.ts) shows it can be won alone; for a group it is proven by bot
// teams clearing it, at every group size and skill. Normal and Hard teams must win every run;
// Easy bots are meant to be a liability, so an Easy team only has to win at least half of its
// runs. A boss room (room 10) only has to be cleared by Hard teams: it is made for quick hands.
describe("rooms can be cleared by bot teams", () => {
  for (const def of ROOMS) {
    for (const skill of (isBoss(def) ? ["hard"] : ["hard", "normal", "easy"]) as SkillId[]) {
      for (let n = 2; n <= (def.starts?.length || 0); n++) {
        it(`${def.id} "${def.name}": ${n} ${skill} bots`, () => {
          const lv = parseLevel(forPlayers(def, n));
          const runs: string[] = [];
          let wins = 0;
          for (let seed = 1; seed <= 4; seed++) {
            const r = newRoom(lv, n);
            const bots = r.pairs.map((_, i) => new Bot(i, SKILLS[skill], seed * 100 + i));
            while (r.status === "play" && r.tick < 8 * 240) { botsAct(r, bots); advanceRoom(r); }
            if (r.status === "won") wins++;
            else if (skill !== "easy") expect(r.status, `seed ${seed}: ${r.why}, ${r.got}/${lv.items.length} lights`).toBe("won");
            runs.push(`${r.status === "won" ? "" : "LOST "}` + `${(r.tick / 8).toFixed(1)}s/${r.pairs.reduce((s, p) => s + p.deaths, 0)}fell`);
          }
          if (process.env.ROOM_STATS) console.log(def.id, skill, n, runs.join(" "));
          expect(wins, runs.join(" ")).toBeGreaterThanOrEqual(2);
        });
      }
    }
  }
});
