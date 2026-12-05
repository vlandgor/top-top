import { afterEach, describe, expect, it, vi } from "vitest";
import { parseLevel } from "../src/levels/parse";
import { endlessLevel } from "../src/levels/endless";
import { newRun, press, advance } from "../src/game/rules";
import { lethalAt } from "../src/game/hazards";
import { newRoom, advanceRoom } from "../src/game/room";
import { Bot, botsAct, SKILLS } from "../src/game/bot";
import { BONUS_X, E, endlessStep, endlessTick, MEMORY, msToTomorrow, seedOf, startEndless, stepPays, STEP_COINS, today } from "../src/game/endless";
import { endlessOpen, endlessToday, input, isEndless, leaveLevel, S, startEndlessRun, TICK_MS, update } from "../src/game/session";
import { coins } from "../src/storage/wallet";
import { resetSave, save } from "../src/storage/save";

const TICKS_PER_S = 1000 / TICK_MS;

describe("endless board", () => {
  it("parses, and nothing reaches the standing pair for the first 8 s", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const lv = parseLevel(endlessLevel(seed));
      for (let t = 0; t < 8 * TICKS_PER_S; t++)
        for (const b of lv.start) expect(lethalAt(lv, b.x, b.y, t), `seed ${seed} tick ${t}`).toBe("");
    }
  });
  it("can be survived for minutes: a Pro bot usually lasts over 90 s", () => {
    const firsts: number[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      const room = newRoom(parseLevel(endlessLevel(seed)), 1); room.lives = 99;
      const bots = [new Bot(0, SKILLS.hard, seed)];
      let first = 150 * TICKS_PER_S;
      for (let t = 0; t < 150 * TICKS_PER_S; t++) {
        botsAct(room, bots); advanceRoom(room);
        if (room.pairs[0].deaths) { first = room.tick; break; }
      }
      firsts.push(first / TICKS_PER_S);
    }
    firsts.sort((a, b) => a - b);
    expect(firsts[0]).toBeGreaterThan(30);                       // never an early, unfair hit
    expect(firsts[firsts.length >> 1]).toBeGreaterThan(90);      // the median run lasts
  }, 60_000);
});

describe("endless coins", () => {
  it("pays a step onto a new tile, nothing for one stood on lately, ×10 for the lit tile", () => {
    const seen = [{ x: 1, y: 1 }, { x: 2, y: 1 }];
    expect(stepPays(seen, { x: 3, y: 1 }, null, 0)).toBe(STEP_COINS);
    expect(stepPays(seen, { x: 2, y: 1 }, null, 0)).toBe(0);
    expect(stepPays(seen, { x: 2, y: 1 }, { x: 2, y: 1, until: 5 }, 4)).toBe(STEP_COINS * BONUS_X);
    expect(stepPays(seen, { x: 4, y: 1 }, { x: 4, y: 1, until: 5 }, 5)).toBe(STEP_COINS);   // gone out
  });
  it("turning in place stops paying once the boots have been round", () => {
    const r = newRun(parseLevel(endlessLevel(3)));
    startEndless(r, 3);
    let paid = 0;
    for (let i = 0; i < 40; i++) { press(r, 0); paid += endlessStep(r, 0, 0); advance(r); }
    expect(paid).toBeLessThanOrEqual(MEMORY);        // the left boot circles 8 tiles at most
  });
  it("lights a ×10 tile near the pair, and only somewhere safe", () => {
    const r = newRun(parseLevel(endlessLevel(4)));
    startEndless(r, 4);
    for (let t = 0; t < 200 && !E.bonus; t++) { advance(r); endlessTick(r); }
    const b = E.bonus!;
    expect(b).toBeTruthy();
    expect(lethalAt(r.lv, b.x, b.y, r.tick)).toBe("");
    const d = Math.min(...r.boots.map(p => Math.max(Math.abs(p.x - b.x), Math.abs(p.y - b.y))));
    expect(d).toBeGreaterThanOrEqual(2);
  });
});

describe("an endless run", () => {
  it("is free, banks coins as they come, and ends on a hit", () => {
    leaveLevel(); resetSave();                         // end the last test's run first, or it lands in the fresh save
    let over = 0;
    S.onEndlessOver = () => over++;
    startEndlessRun();
    expect(isEndless()).toBe(true);
    expect(coins()).toBe(100);
    // walk: alternating presses, a beat apart, until something hits
    for (let i = 0; i < 4000 && S.run!.status === "play"; i++) {
      if (i % 4 === 0) input(((i / 4) % 2) as 0 | 1);
      update(TICK_MS / 1000);
    }
    expect(E.coins).toBeGreaterThan(0);
    expect(coins()).toBe(100 + E.coins);
    expect(S.run!.status).toBe("dead");
    for (let i = 0; i < 10; i++) update(0.1);          // no retry: the results show
    expect(over).toBe(1);
    expect(save.endlessBest).toBe(E.coins);
    S.onEndlessOver = null;
  });
});

describe("the daily run", () => {
  afterEach(() => { vi.useRealTimers(); leaveLevel(); });
  const at = (iso: string) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(iso)); };

  it("is the same board for everyone on the same day, and a new one the next day", () => {
    expect(today(new Date(2026, 11, 2, 9))).toBe("2026-12-02");
    expect(JSON.stringify(endlessLevel(seedOf("2026-12-02")))).toBe(JSON.stringify(endlessLevel(seedOf("2026-12-02"))));
    expect(JSON.stringify(endlessLevel(seedOf("2026-12-02")))).not.toBe(JSON.stringify(endlessLevel(seedOf("2026-12-03"))));
    expect(msToTomorrow(new Date(2026, 11, 2, 23, 30))).toBe(30 * 60 * 1000);
  });

  it("can be played once a day: starting it uses the day up, even if the player leaves", () => {
    leaveLevel(); resetSave();                         // end the last test's run first, or it lands in the fresh save
    at("2026-12-02T10:00:00");
    expect(endlessOpen()).toBe(true);
    expect(startEndlessRun()).toBe(true);
    for (let i = 0; i < 40; i++) { if (i % 4 === 0) input(((i / 4) % 2) as 0 | 1); update(TICK_MS / 1000); }
    const earned = E.coins;
    expect(earned).toBeGreaterThan(0);
    leaveLevel();                                        // walked away mid-run
    expect(endlessOpen()).toBe(false);
    expect(startEndlessRun()).toBe(false);
    expect(endlessToday()).toBe(earned);
    expect(save.endlessBest).toBe(earned);
    // the dev build may play the day's board again; it is the same board
    const board = JSON.stringify(S.def);
    expect(startEndlessRun(true)).toBe(true);
    expect(JSON.stringify(S.def)).toBe(board);
    leaveLevel();
    // tomorrow it opens again
    at("2026-12-03T00:00:01");
    expect(endlessOpen()).toBe(true);
    expect(endlessToday()).toBe(0);
  });
});
