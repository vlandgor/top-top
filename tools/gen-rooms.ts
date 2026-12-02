// ---------------------------------------------------------------------------
// ROOM GENERATOR — builds co-op rooms 2-10 of the modes that have co-op rules (Collect All and
// Survival). Room 1 of each is handmade in src/levels/rooms.ts and stays as it is.
//
//   npm run gen-rooms                   both modes
//   npm run gen-rooms survival          just this one
//
// A room has no proof: it is proven the way tests/room.test.ts proves it, by bot teams
// clearing it at every team size (2-4) and skill. For every slot this builds candidates from
// the slot's recipe (more sentries, then sweeps, then faster ones; fewer lives) and keeps the
// first one that passes: Regular and Pro teams win every run, Rookies at least half. A
// Collect room's clock is then set from how long the slowest winning team took, plus a margin.
// Seeded, so the same recipes give the same rooms. Output: src/levels/rooms-<mode>.ts.
// ---------------------------------------------------------------------------
import { writeFileSync } from "node:fs";
import type { LevelDef, SentryDef, SweepDef } from "../src/core/types";
import { parseLevel } from "../src/levels/parse";
import { forPlayers } from "../src/levels/rooms";
import { newRoom, advanceRoom } from "../src/game/room";
import { Bot, botsAct, rng as mulberry, SKILLS, type SkillId } from "../src/game/bot";

const W = 11, H = 7;
/** the same four starts as the handmade rooms: two pairs up top, two below, left and right */
const STARTS = ["1,2 2,2", "8,2 9,2", "1,4 2,4", "8,4 9,4"];
const startTiles = new Set(STARTS.flatMap(s => s.split(" ")));
/** the seeds tests/room.test.ts uses, and a few more so a room isn't won by luck */
const SEEDS = [1, 2, 3, 4, 5, 6];

function rngOf(seed: number){
  const next = mulberry(seed);
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)],
    chance: (p: number) => next() < p,
  };
}
type Rng = ReturnType<typeof rngOf>;

const free = (taken: Set<string>, x: number, y: number) => !startTiles.has(`${x},${y}`) && !taken.has(`${x},${y}`);

/** `n` lights on free tiles, spread out (no two touching) */
function lights(rng: Rng, taken: Set<string>, n: number): string[] {
  const out: string[] = [];
  for (let tries = 0; out.length < n && tries < 500; tries++) {
    const x = rng.int(0, W - 1), y = rng.int(0, H - 1);
    if (!free(taken, x, y)) continue;
    let near = false;
    for (const k of taken) { const [a, b] = k.split(",").map(Number); if (Math.max(Math.abs(a - x), Math.abs(b - y)) < 2) near = true; }
    if (near) continue;
    taken.add(`${x},${y}`); out.push(`${x},${y}`);
  }
  return out;
}

/** a sentry pacing a row or a column, or walking a loop; never on a start row */
function sentry(rng: Rng, kind: "line" | "loop"): SentryDef {
  if (kind === "loop") {
    const x0 = rng.int(0, W - 4), y0 = rng.pick([0, 1, 3]);
    const x1 = rng.int(x0 + 3, Math.min(W - 1, x0 + 6)), y1 = Math.min(H - 1, y0 + rng.int(2, 3));
    return { path: `${x0},${y0} ${x1},${y0} ${x1},${y1} ${x0},${y1}`, phase: rng.int(0, 9) };
  }
  if (rng.chance(0.5)) { const y = rng.pick([0, 1, 3, 5, 6]); return { path: `0,${y} ${W - 1},${y}`, pingpong: true, phase: rng.int(0, 2 * W) }; }
  const x = rng.pick([0, 3, 4, 5, 6, 7, 10]);
  return { path: `${x},0 ${x},${H - 1}`, pingpong: true, phase: rng.int(0, 2 * H) };
}

/** a repeating sweep whose safe gap moves a little each pass */
function sweep(rng: Rng, dir: SweepDef["dir"], o: { start: number; every: number; warn: number; gap: number }): SweepDef {
  const span = dir === "left" || dir === "right" ? H : dir === "diag" || dir === "antidiag" ? W + H - 1 : W;
  const gaps: number[][] = [];
  let at = rng.int(0, span - o.gap);
  for (let p = 0; p < 4; p++) {
    gaps.push(Array.from({ length: o.gap }, (_, j) => at + j));
    at = Math.max(0, Math.min(span - o.gap, at + rng.int(-3, 3)));
  }
  return { dir, start: o.start, every: o.every, warn: o.warn, gaps };
}

const emptyMap = () => Array.from({ length: H }, () => ".".repeat(W));

// ---- the recipes: room 2 to room 10, u from 0 to 1 ------------------------------------------
function collectRoom(i: number, rng: Rng): LevelDef {
  const u = (i - 2) / 8, taken = new Set<string>();
  const base = lights(rng, taken, 12 + Math.round(3 * u));
  const more = [lights(rng, taken, 3).join(" "), lights(rng, taken, 3).join(" ")];
  const map = emptyMap().map((row, y) => [...row].map((c, x) => base.includes(`${x},${y}`) ? "o" : c).join(""));
  const sentries: SentryDef[] = [];
  // more sentries, then sweeps; once a second sweep joins, at most three sentries
  const nSentries = Math.min(i >= 7 ? 3 : 4, 2 + Math.floor(u * 2.2));
  for (let j = 0; j < nSentries; j++) sentries.push(sentry(rng, i >= 5 && rng.chance(0.4) ? "loop" : "line"));
  const sweeps: SweepDef[] = [];
  if (i >= 4) sweeps.push(sweep(rng, rng.pick(["diag", "antidiag", "down", "right"] as const), { start: 12, every: i >= 8 ? 16 : 20, warn: 4, gap: 3 }));
  if (i >= 7) sweeps.push(sweep(rng, rng.pick(["up", "left", "down", "right"] as const), { start: 22, every: i >= 9 ? 16 : 20, warn: 4, gap: 3 }));
  return {
    // a team that has to cross sweeps to collect gets more shared lives; the clock stays tight
    id: `room-c${i}`, name: "", mode: "collect", beat: 4, lives: i >= 9 ? 8 : i >= 4 ? 7 : 5, limit: 0,
    map, more, starts: STARTS, sentries, ...(sweeps.length ? { sweeps } : {}),
  };
}

function survivalRoom(i: number, rng: Rng): LevelDef {
  const u = (i - 2) / 8;
  const sentries: SentryDef[] = [];
  for (let j = 0; j < (i >= 9 ? 3 : 2); j++) sentries.push(sentry(rng, i >= 6 && rng.chance(0.4) ? "loop" : "line"));
  // never more than two sweeps at once: pulses (rooms 2-3), a front joining them (4-5), a
  // waterfall with a front (6-7), then pulses and a front again, faster (8-10). Pulses and
  // waterfalls never meet: where they overlap there can be no safe tile at all
  const pulse = () => sweep(rng, "all", { start: 10, every: Math.round(16 - 4 * u), warn: 4, gap: 4 });
  const front = (start: number) => sweep(rng, rng.pick(["down", "up", "left", "right"] as const), { start, every: Math.round(16 - 3 * u), warn: 4, gap: 3 });
  const fall = (start: number) => sweep(rng, rng.pick(["diag", "antidiag"] as const), { start, every: Math.round(18 - 4 * u), warn: 4, gap: 3 });
  const sweeps: SweepDef[] = i <= 3 ? [pulse()] : i <= 5 || i >= 8 ? [pulse(), front(18)] : [fall(10), front(18)];
  return {
    id: `room-r${i}`, name: "", mode: "survival", beat: 4, lives: i >= 9 ? 8 : i >= 6 ? 7 : i >= 3 ? 6 : 5,
    survive: 88 + 8 * (i - 1),                               // 44 s growing to 80 s
    map: emptyMap(), starts: STARTS, sentries, sweeps,
  };
}

// ---- proving a candidate with bot teams ------------------------------------------------------
interface Proof { ok: boolean; why: string; slowest: number }

function prove(def: LevelDef): Proof {
  let slowest = 0;
  for (const skill of ["hard", "normal", "easy"] as SkillId[]) {
    for (let n = 2; n <= 4; n++) {
      const lv = parseLevel(forPlayers(def, n));
      let wins = 0, testWins = 0;
      for (const seed of SEEDS) {
        const r = newRoom(lv, n);
        const bots = r.pairs.map((_, k) => new Bot(k, SKILLS[skill], seed * 100 + k));
        while (r.status === "play") { botsAct(r, bots); advanceRoom(r); }
        if (r.status === "won") { wins++; if (seed <= 4) testWins++; if (skill !== "easy") slowest = Math.max(slowest, r.tick); }
        else if (skill !== "easy") return { ok: false, why: `${n} ${skill} lost (${r.why})`, slowest };
      }
      if (wins * 2 < SEEDS.length || testWins < 2) return { ok: false, why: `${n} easy won ${wins}/${SEEDS.length}`, slowest };
    }
  }
  return { ok: true, why: "", slowest };
}

/** a Collect room's clock: the slowest Regular / Pro team's time, plus a third, in whole 10 beats */
function withClock(def: LevelDef): LevelDef | null {
  const open = { ...def, limit: 9999 };
  const p = prove(open);
  if (!p.ok) { if (process.env.VERBOSE) console.log(`  ${def.id}: ${p.why}`); return null; }
  const beats = Math.ceil(p.slowest / (def.beat || 4));
  const limit = Math.ceil((beats * 1.33 + 6) / 10) * 10;
  const timed = { ...def, limit };
  return prove(timed).ok ? timed : null;
}

const NAMES = {
  collect: ["Glow Party", "Lantern Row", "Night Lights", "Star Map", "Beacon", "Firefly Field", "Neon Maze", "Light Storm", "Last Light"],
  survival: ["Heat Wave", "Lava Lamp", "Fire Drill", "Hold the Line", "Back to Back", "Crossfire Club", "Pressure", "Inferno", "Final Stand"],
};

function generate(mode: "collect" | "survival"): LevelDef[] {
  const rng = rngOf(mode === "collect" ? 7101 : 7404);
  const out: LevelDef[] = [];
  for (let i = 2; i <= 10; i++) {
    let found: LevelDef | null = null;
    for (let tries = 1; tries <= 80 && !found; tries++) {
      const cand = mode === "collect" ? collectRoom(i, rng) : survivalRoom(i, rng);
      if (mode === "collect") found = withClock(cand);
      else { const p = prove(cand); if (p.ok) found = cand; else if (process.env.VERBOSE) console.log(`  ${cand.id} try ${tries}: ${p.why}`); }
      if (found) process.stdout.write(`${mode} room ${i}: try ${tries}${found.limit ? `, ${found.limit} beats` : ""}\n`);
    }
    if (!found) throw new Error(`${mode} room ${i}: no candidate the bot teams can clear`);
    found.name = NAMES[mode][i - 2];
    out.push(found);
  }
  return out;
}

function ts(def: LevelDef): string {
  const lines = [`  {`, `    id: ${JSON.stringify(def.id)},`, `    name: ${JSON.stringify(def.name)},`, `    mode: ${JSON.stringify(def.mode)},`,
    `    beat: ${def.beat}, lives: ${def.lives},` + (def.limit ? ` limit: ${def.limit},` : "") + (def.survive ? ` survive: ${def.survive},` : ""),
    `    map: [`, ...def.map.map(r => `      ${JSON.stringify(r)},`), `    ],`];
  if (def.more) lines.push(`    more: ${JSON.stringify(def.more)},`);
  lines.push(`    starts: ${JSON.stringify(def.starts)},`);
  if (def.sentries?.length) lines.push(`    sentries: [`, ...def.sentries.map(s => `      ${JSON.stringify(s).replace(/"(\w+)":/g, "$1: ")},`), `    ],`);
  if (def.sweeps?.length) lines.push(`    sweeps: [`, ...def.sweeps.map(s => `      ${JSON.stringify(s).replace(/"(\w+)":/g, "$1: ")},`), `    ],`);
  lines.push(`  },`);
  return lines.join("\n");
}

const modes = (process.argv.slice(2).length ? process.argv.slice(2) : ["collect", "survival"]) as ("collect" | "survival")[];
for (const mode of modes) {
  const rooms = generate(mode);
  writeFileSync(`src/levels/rooms-${mode}.ts`, `import type { LevelDef } from "../core/types";

// Co-op rooms 2-10 of ${mode === "collect" ? "Collect All" : "Survival"}, written by tools/gen-rooms.ts (npm run gen-rooms ${mode}).
// Each was cleared by bot teams of every size and skill before it was kept; tests/room.test.ts
// checks that again. Names can be edited here; to change a room, change its recipe and re-run.
export const ${mode.toUpperCase()}_ROOMS: LevelDef[] = [
${rooms.map(ts).join("\n")}
];
`);
}
