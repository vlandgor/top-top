import { describe, expect, it } from "vitest";
import type { Boot } from "../src/core/types";
import { M, matchInput, remotePress, startOnline, updateMatch, type Slot } from "../src/game/match";
import { advanceRoom, newRoom, pressPair, type Room } from "../src/game/room";
import { TICK_MS } from "../src/game/session";
import { parseLevel } from "../src/levels/parse";
import { forPlayers, ROOMS } from "../src/levels/rooms";
import { rng } from "../src/game/bot";

// Online play: every phone runs the whole room; presses from other phones arrive late and
// are fitted in by rolling back. Whatever order and delay they come in, the room must end up
// exactly as if every press had been there on its tick.

type Press = { t: number; p: number; b: Boot; n: number };

/** the room as it should be: every press on its tick, in pair order */
function reference(def = ROOMS[0], n: number, presses: Press[], ticks: number): Room {
  const r = newRoom(parseLevel(forPlayers(def, n)), n);
  for (let t = 0; t <= ticks && r.status === "play"; t++) {
    for (const x of presses.filter(x => x.t === t).sort((a, b) => a.p - b.p || a.n - b.n)) pressPair(r, x.p, x.b);
    if (t < ticks) advanceRoom(r);
  }
  return r;
}

const summary = (r: Room) => ({
  tick: r.tick, status: r.status, lives: r.lives, got: r.got, taken: r.taken.join(""),
  pairs: r.pairs.map(p => ({ boots: p.boots, alive: p.alive, deaths: p.deaths, got: p.got })),
});

describe("online rooms", () => {
  for (const def of ROOMS) for (const seed of [1, 2, 3]) {
    it(`${def.id}: late presses from other phones end in the same room (seed ${seed})`, () => {
      const rand = rng(seed), n = 3, ticks = 120;
      // a phone with you as pair 1; pairs 0 and 2 are on other phones
      let clock = -500;
      const sent: Press[] = [];
      const slots: Slot[] = [{ kind: "remote", skill: "normal" }, { kind: "you", skill: "normal" }, { kind: "remote", skill: "normal" }];
      startOnline(def, slots, 7, 0, false, { now: () => clock, press: (t, p, b, n) => sent.push({ t, p, b, n }) });

      // the other phones press now and then; each press arrives 0-12 ticks late
      const remote: Press[] = [];
      for (let t = 0; t < ticks; t++) for (const p of [0, 2]) if (rand() < 0.35) {
        // often two or three in one tick, which may arrive in any order
        const many = rand() < 0.5 ? 1 : rand() < 0.6 ? 2 : 3;
        for (let k = 0; k < many; k++) remote.push({ t, p, b: (rand() < 0.5 ? 0 : 1) as Boot, n: k });
      }
      const arrive = remote.map(x => ({ ...x, at: x.t + Math.floor(rand() * 13) }));
      // this phone's player presses too
      const mine = new Map<number, Boot[]>();
      for (let t = 0; t < ticks; t++) if (rand() < 0.4) mine.set(t, (rand() < 0.6 ? [0] : [0, 1]).map(() => (rand() < 0.5 ? 0 : 1) as Boot));

      const dt = TICK_MS / 1000 / 3;
      while (clock < ticks * TICK_MS + 2 * TICK_MS && M.room!.tick < ticks + 20) {
        clock += dt * 1000;
        updateMatch(dt);
        const r = M.room!;
        if (M.phase === "play" && r.tick <= ticks) {
          const b = mine.get(r.tick);
          if (b) { mine.delete(r.tick); b.forEach(matchInput); }
          for (const x of arrive.filter(x => x.at === r.tick)) remotePress(x.t, x.p, x.b, x.n);
        }
        if (r.status !== "play") break;
      }
      // everything that has arrived by now; the room has run on past `ticks`, so compare there
      for (const x of arrive) remotePress(x.t, x.p, x.b, x.n);
      const got = M.room!;
      const all = [...remote, ...sent];
      expect(summary(got)).toEqual(summary(reference(def, n, all, got.tick)));
    });
  }
});
