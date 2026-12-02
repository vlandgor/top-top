// ---------------------------------------------------------------------------
// LEVEL GENERATOR — builds the 30 levels of a mode with a smooth difficulty curve.
//
//   npm run gen-levels                 all five modes
//   npm run gen-levels survival waves  just these
//
// For every slot it builds candidate levels from that slot's recipe (board size, beat speed
// and which hazards are allowed grow slowly, one new idea at a time), throws away unfair ones,
// solves the rest at a human pace, scores them, and picks the candidate that best fits a rising
// difficulty curve. Output goes to src/levels/<mode>.ts with each level's proof (a winning
// input), so the tests can replay every level quickly.
//
// It is seeded, so the same recipes give the same levels. Change a recipe or a seed and
// re-run; edit the output by hand only for names and hints.
//
// Levels 1-20 were the whole game first; 21-30 are a harder tail added later. The rules have
// changed since the first 20 were made, so re-running their recipes would no longer give the
// same levels; to keep everyone's progress, a run keeps the first 20 of a mode's file as they
// are and only builds the tail, continuing the curve from level 20: a second sweep, faster
// repeats, narrower gaps, more lights. FRESH=1 rebuilds all 30 from the recipes.
// ---------------------------------------------------------------------------
import { readFileSync, writeFileSync } from "node:fs";
import type { LevelDef, Mode, SentryDef, SweepDef } from "../src/core/types";
import { parseLevel } from "../src/levels/parse";
import { lethalAt } from "../src/game/hazards";
import { encodeProof, replay, solve } from "../src/game/solver";
import { advance, newRun, press } from "../src/game/rules";

const COUNT = 30;
/** the first levels, whose recipes and curve are fixed: slot BASE-1 is where they end */
const BASE = 20;
const CANDIDATES = Number(process.env.CANDIDATES || 8);
/** rebuild every level, the first 20 too (changes them, and so players' progress) */
const FRESH = !!process.env.FRESH;

// ---- seeded randomness --------------------------------------------------------------------
function rngOf(seed: number){
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),   // inclusive
    pick: <T>(xs: T[]) => xs[Math.floor(next() * xs.length)],
    chance: (p: number) => next() < p,
  };
}
type Rng = ReturnType<typeof rngOf>;

// ---- building blocks ----------------------------------------------------------------------
interface Board { w: number; h: number; ax: number; ay: number; marks: Map<string, string> }
const k = (x: number, y: number) => `${x},${y}`;

/** board size grows from 6x4 to 11x7 across the first 20 slots, and stays at most that */
function boardFor(i: number, rng: Rng, minW = 6, minH = 4): { w: number; h: number } {
  const t = i / (BASE - 1);
  const w = Math.min(11, Math.max(minW, Math.round(6 + 5 * t) + rng.int(-1, 0)));
  const h = Math.min(7, Math.max(minH, Math.round(4 + 3 * t) + rng.int(-1, 0)));
  return { w, h };
}
/** the boots side by side, left boot at (ax, ay) */
function placeBoots(b: { w: number; h: number }, rng: Rng, side: "left" | "any" | "middle"): Board {
  const ax = side === "left" ? rng.int(0, 1) : side === "middle" ? Math.floor(b.w / 2) - 1 : rng.int(0, b.w - 2);
  const ay = side === "middle" ? Math.floor(b.h / 2) : rng.int(0, b.h - 1);
  return { ...b, ax, ay, marks: new Map() };
}
const isStart = (bd: Board, x: number, y: number) => y === bd.ay && (x === bd.ax || x === bd.ax + 1);
/** a free tile at least `minDist` (king moves) from the boots */
function freeTile(bd: Board, rng: Rng, minDist: number, avoid = 1): [number, number] | null {
  for (let tries = 0; tries < 200; tries++) {
    const x = rng.int(0, bd.w - 1), y = rng.int(0, bd.h - 1);
    if (isStart(bd, x, y) || bd.marks.has(k(x, y))) continue;
    const d = Math.min(Math.max(Math.abs(x - bd.ax), Math.abs(y - bd.ay)), Math.max(Math.abs(x - bd.ax - 1), Math.abs(y - bd.ay)));
    if (d < minDist) continue;
    let near = false;
    for (const key of bd.marks.keys()) { const [mx, my] = key.split(",").map(Number); if (Math.max(Math.abs(mx - x), Math.abs(my - y)) < avoid) near = true; }
    if (near) continue;
    return [x, y];
  }
  return null;
}
function mapOf(bd: Board): string[] {
  const rows: string[] = [];
  for (let y = 0; y < bd.h; y++) {
    let r = "";
    for (let x = 0; x < bd.w; x++) r += isStart(bd, x, y) ? (x === bd.ax ? "A" : "B") : bd.marks.get(k(x, y)) || ".";
    rows.push(r);
  }
  return rows;
}

/** a sentry walking a straight line across the board, or a small loop */
function sentry(bd: Board, rng: Rng, kind: "line" | "loop"): SentryDef {
  if (kind === "loop") {
    const x0 = rng.int(0, bd.w - 3), y0 = rng.int(0, bd.h - 3);
    const x1 = rng.int(x0 + 2, Math.min(bd.w - 1, x0 + 5)), y1 = rng.int(y0 + 2, Math.min(bd.h - 1, y0 + 4));
    const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    if (rng.chance(0.5)) pts.reverse();
    return { path: pts.map(p => p.join(",")).join(" "), phase: rng.int(0, 7) };
  }
  if (rng.chance(0.5)) {                                   // a column, up and down
    const x = rng.int(1, bd.w - 2);
    return { path: `${x},0 ${x},${bd.h - 1}`, phase: rng.int(0, 2 * bd.h) };
  }
  const y = rng.int(0, bd.h - 1);                          // a row, side to side
  return { path: `0,${y} ${bd.w - 1},${y}`, phase: rng.int(0, 2 * bd.w) };
}

/** gap sets for a repeating sweep: each pass's gap a few lanes from the last */
function gapSets(rng: Rng, span: number, width: number, passes: number): number[][] {
  const sets: number[][] = [];
  let at = rng.int(0, span - width);
  for (let p = 0; p < passes; p++) {
    sets.push(Array.from({ length: width }, (_, j) => at + j));
    at = Math.max(0, Math.min(span - width, at + rng.int(-3, 3)));
  }
  return sets;
}
function sweep(bd: Board, rng: Rng, dir: SweepDef["dir"], o: { start: number; every: number; warn: number; gap: number; speed?: number }): SweepDef {
  const span = dir === "left" || dir === "right" ? bd.h : dir === "diag" || dir === "antidiag" ? bd.w + bd.h - 1 : bd.w;
  return { dir, start: o.start, every: o.every, warn: o.warn, speed: o.speed ?? (dir === "all" ? 0 : 1), gaps: gapSets(rng, span, Math.min(o.gap, span - 1), 4) };
}

// ---- the recipes: what each slot of each mode may contain ----------------------------------
// t runs 0..1 over the first 20 slots. Each hazard type arrives alone, slowly, before it is
// mixed. Anything that only the tail (slot >= BASE) uses draws its randomness after the rest,
// so the first 20 slots draw exactly what they always did.
type Recipe = (i: number, rng: Rng) => LevelDef | null;

function hazardsFor(i: number, bd: Board, rng: Rng, d: LevelDef, plan: { sentryFrom: number; sweepFrom: number }){
  const s = i - plan.sentryFrom, w = i - plan.sweepFrom;
  const sentries: SentryDef[] = [];
  const sweeps: SweepDef[] = [];
  if (s >= 0) {
    const n = s < 4 ? 1 : s < 8 ? 2 : 3;
    for (let j = 0; j < n; j++) sentries.push(sentry(bd, rng, s >= 6 && rng.chance(0.4) ? "loop" : "line"));
  }
  if (w >= 0) {
    const dir = rng.pick(w < 2 ? ["diag", "antidiag"] as const : ["diag", "antidiag", "down", "right"] as const);
    sweeps.push(sweep(bd, rng, dir, { start: 5, every: w < 2 ? 12 : i >= BASE + 4 ? 9 : 10, warn: w < 2 ? 4 : 3, gap: w < 2 ? 4 : 3 }));
    if (w < 2) sentries.splice(0);                         // a new hazard is met on its own first
    else if (sentries.length > 2) sentries.splice(2);
    // the tail: a second front crossing the first, then faster, with narrower gaps
    if (i >= BASE + 2) {
      const late = i >= BASE + 6;
      sweeps.push(sweep(bd, rng, rng.pick(["down", "up", "left", "right"] as const), { start: 9, every: late ? 8 : 10, warn: 3, gap: late ? 2 : 3 }));
    }
  }
  if (sentries.length) d.sentries = sentries;
  if (sweeps.length) d.sweeps = sweeps;
  // slow beats while hazards are new
  d.beat = i < plan.sentryFrom + 4 ? 6 : i < plan.sentryFrom + 9 ? 5 : 4;
}

const RECIPES: Record<Mode, Recipe> = {
  destination: (i, rng) => {
    const bd = placeBoots(boardFor(i, rng), rng, "left");
    const g = freeTile(bd, rng, Math.max(3, Math.round(bd.w * (i < 3 ? 0.5 : 0.65))));
    if (!g) return null;
    bd.marks.set(k(g[0], g[1]), "G");
    const d: LevelDef = { id: "", name: "", mode: "destination", map: [] };
    hazardsFor(i, bd, rng, d, { sentryFrom: 3, sweepFrom: 13 });
    d.map = mapOf(bd);
    return d;
  },
  collect: (i, rng) => {
    const bd = placeBoots(boardFor(i, rng), rng, "any");
    const n = Math.min(7, 2 + Math.floor(i / 4));         // 7 by level 20; the tail adds hazards instead
    for (let j = 0; j < n; j++) { const p = freeTile(bd, rng, 2, 2); if (!p) return null; bd.marks.set(k(p[0], p[1]), "o"); }
    const d: LevelDef = { id: "", name: "", mode: "collect", map: [] };
    hazardsFor(i, bd, rng, d, { sentryFrom: 3, sweepFrom: 14 });
    d.map = mapOf(bd);
    return d;
  },
  sequence: (i, rng) => {
    const bd = placeBoots(boardFor(i, rng), rng, "any");
    const n = Math.min(7, 2 + Math.floor(i / 4));
    for (let j = 1; j <= n; j++) { const p = freeTile(bd, rng, 2, 2); if (!p) return null; bd.marks.set(k(p[0], p[1]), String(j)); }
    const d: LevelDef = { id: "", name: "", mode: "sequence", map: [] };
    hazardsFor(i, bd, rng, d, { sentryFrom: 3, sweepFrom: 14 });
    d.map = mapOf(bd);
    return d;
  },
  survival: (i, rng) => {
    const bd = placeBoots(boardFor(i, rng, 7, 5), rng, "middle");
    const d: LevelDef = { id: "", name: "", mode: "survival", map: [], survive: Math.round(14 + 26 * i / (BASE - 1)) };
    const sentries: SentryDef[] = [], sweeps: SweepDef[] = [];
    if (i < 4) {                                           // sentries only, slow, crossing where you stand
      sentries.push({ path: `0,${bd.ay} ${bd.w - 1},${bd.ay}`, phase: rng.int(0, 2 * bd.w) });
      if (i >= 2) { const x = rng.pick([bd.ax - 1, bd.ax + 2]); sentries.push({ path: `${x},0 ${x},${bd.h - 1}`, phase: rng.int(0, 2 * bd.h) }); }
      d.beat = 6;
    } else if (i < 8) {                                    // whole-board pulses with wide gaps
      sweeps.push(sweep(bd, rng, "all", { start: 5, every: 9, warn: 4, gap: 3 }));
      d.beat = 5;
    } else if (i < 12) {                                   // pulses plus a sentry
      sweeps.push(sweep(bd, rng, "all", { start: 5, every: 8, warn: 3, gap: 2 }));
      sentries.push(sentry(bd, rng, "line"));
      d.beat = 5;
    } else if (i < 16) {                                   // waterfalls
      sweeps.push(sweep(bd, rng, rng.pick(["diag", "antidiag"] as const), { start: 4, every: 9, warn: 3, gap: 3 }));
      if (i >= 14) sweeps.push(sweep(bd, rng, rng.pick(["down", "right"] as const), { start: 8, every: 9, warn: 3, gap: 3 }));
      d.beat = 4;
    } else {                                               // everything
      const late = i >= BASE + 5;                          // the tail's second half: faster, tighter
      sweeps.push(sweep(bd, rng, rng.pick(["diag", "antidiag", "all"] as const), { start: 4, every: late ? 7 : 8, warn: 3, gap: late ? 2 : 3 }));
      sweeps.push(sweep(bd, rng, rng.pick(["down", "right", "up", "left"] as const), { start: 8, every: late ? 7 : 8, warn: 3, gap: 2 }));
      sentries.push(sentry(bd, rng, rng.pick(["line", "loop"] as const)));
      if (i >= BASE + 2) sentries.push(sentry(bd, rng, rng.pick(["line", "loop"] as const)));
      d.beat = 4;
    }
    if (sentries.length) d.sentries = sentries;
    if (sweeps.length) d.sweeps = sweeps;
    d.map = mapOf(bd);
    return d;
  },
  waves: (i, rng) => {
    const t = i / (BASE - 1);
    const b = { w: Math.min(11, 7 + Math.round(4 * t)), h: Math.min(7, 5 + Math.round(2 * t)) };
    const bd = placeBoots(b, rng, "middle");
    bd.ay = b.h - 2;
    const span = b.w, gap = i < 8 ? 3 : 2;
    const sets = gapSets(rng, span, gap, 4);
    const sw: SweepDef = { dir: "down", start: 3, every: Math.round(14 - 4 * t), warn: i < 6 ? 4 : i < 14 ? 3 : 2, speed: i < 10 ? 1 : 0.5, gaps: sets };
    const drops: string[] = [];
    for (let p = 0; p < 4; p++) {
      const n = i < 8 || i >= 15 ? 2 : 3, pts: string[] = [];
      for (let j = 0; j < n; j++) pts.push(`${rng.int(0, b.w - 1)},${rng.int(0, b.h - 1)}`);
      drops.push([...new Set(pts)].join(" "));
    }
    const d: LevelDef = { id: "", name: "", mode: "waves", map: mapOf(bd), need: 3 + Math.floor(i / 4), sweeps: [sw], drops, beat: i < 6 ? 5 : 4 };
    if (i >= 14) { const y = rng.int(0, 1); d.sentries = [{ path: `0,${y} ${b.w - 1},${y}`, phase: rng.int(0, 8) }]; }
    // the tail: a second sentry down a column, and the wave's warning shortens
    if (i >= BASE + 2) { const x = rng.int(1, b.w - 2); d.sentries!.push({ path: `${x},0 ${x},${b.h - 1}`, pingpong: true, phase: rng.int(0, 8) }); }
    return d;
  },
};

// ---- judging a candidate ------------------------------------------------------------------
interface Judged { def: LevelDef; score: number; presses: number; beats: number; proof: string; bumps: number }

function judge(def: LevelDef, i: number): Judged | null {
  let lv;
  try { lv = parseLevel({ ...def, id: "gen" }); } catch { return null; }
  // fair start: standing still is safe for 3 s in the first ten levels of a mode, 2 s after,
  // so there is time to read the board (and the tip) before anything arrives
  const graceTicks = (i < 10 ? 3000 : 2000) / 125;
  for (let t = 0; t < graceTicks; t++)
    for (const [x, y] of [[lv.start[0].x, lv.start[0].y], [lv.start[1].x, lv.start[1].y]])
      if (lethalAt(lv, x, y, t)) return null;
  const sol = solve(lv, { cooldown: 2, maxTicks: 900 });
  if (!sol) return null;
  if (replay(lv, sol.actions).status !== "won") return null;
  const hasHazards = !!(def.sentries?.length || def.sweeps?.length);
  // the hazards must matter: the best route on an empty board has to die on this one
  if (hasHazards && def.mode !== "survival" && def.mode !== "waves") {
    const calm = solve(parseLevel({ ...def, id: "gen", sentries: [], sweeps: [] }), { cooldown: 2, maxTicks: 900 });
    if (calm && replay(lv, calm.actions).status === "won") return null;
  }
  // survival has to make you move
  if (def.mode === "survival" && sol.presses < 2) return null;
  // timing pressure: harder if a slower player (a press every 3 or 4 ticks) could not make it
  let score = sol.presses;
  if (hasHazards && def.mode !== "waves") {
    if (!solve(lv, { cooldown: 3, maxTicks: 900 })) score += 12;
    else if (!solve(lv, { cooldown: 4, maxTicks: 900 })) score += 6;
  }
  // and every time the best route has to stop and wait for something to pass
  const proof = encodeProof(sol.actions).replace(/\d+$/, "");
  score += 2 * (proof.match(/(?:[2-9]|\d\d+)(?=[LR])/g) || []).length;
  score += (def.sentries?.length || 0) * 2 + (def.sweeps?.length || 0) * 4;
  // how often the winning route bumps into the edge (for the hint that explains it)
  const r = newRun(lv); let bumps = 0;
  for (const a of sol.actions) { if (a) { press(r, a === 1 ? 0 : 1); if (r.last?.result === "back") bumps++; } if (r.status === "play") advance(r); }
  return { def, score, presses: sol.presses, beats: sol.ticks / lv.beat, proof: encodeProof(sol.actions), bumps };
}

// ---- names and tips -----------------------------------------------------------------------
const NAMES: Record<Mode, string[]> = {
  destination: ["First Steps", "Side Step", "Into the Corner", "Patrol", "Crosswalk", "Night Shift", "Two Step", "Double Guard",
    "Back and Forth", "Checkpoint", "Box Step", "Ring Road", "Gridlock", "Waterfall", "Undercurrent", "Downpour",
    "Floodlight", "Last Dance", "Stage Dive", "Encore",
    "Rush Hour", "Crossroads", "Night Train", "Switchback", "Spiral", "Labyrinth", "Overpass", "Long Way Home", "Gauntlet", "Summit"],
  collect: ["Pick Up", "Pair of Lights", "Scatter", "Watchman", "Lantern Walk", "Fireflies", "Spotlights", "Night Market",
    "Glow Sticks", "Two Patrols", "Neon Garden", "Light Show", "Laser Grid", "Strobe", "Rain Lights", "Sweep Up",
    "Afterglow", "Full House", "Blackout", "Grand Finale",
    "Starfall", "Lightning Bugs", "Constellation", "Chandelier", "Sparklers", "Neon Rain", "Supernova", "Aurora", "Prism", "Galaxy"],
  sequence: ["One Two", "Count Up", "Zig Zag", "Watch the Order", "Steady Count", "Choreography", "Step Pattern", "Routine",
    "Counterpoint", "Call and Response", "Combination", "Rehearsal", "Syncopation", "Cascade", "Off Beat", "Rondo",
    "Crescendo", "Polyrhythm", "Showcase", "Curtain Call",
    "Fugue", "Tango", "Bolero", "Waltz Time", "Quickstep", "Cha-Cha", "Paso Doble", "Breakdown", "Grand Jeté", "Last Bow"],
  survival: ["Hold On", "Keep Moving", "Crossfire", "Night Watch", "Pulse", "Heartbeat", "Breathe", "Bassline",
    "Flicker", "Strobe Guard", "Drop", "Overdrive", "Waterfall", "Riptide", "Two Fronts", "Maelstrom",
    "Storm", "Tempest", "Hurricane", "Eye of the Storm",
    "Cyclone", "Whirlwind", "Thunder", "Avalanche", "Monsoon", "Typhoon", "Wildfire", "Earthquake", "Meltdown", "Last Stand"],
  waves: ["First Wave", "Tide Pool", "Shoreline", "Low Tide", "Ripple", "Breakers", "Swell", "Surf",
    "Crosscurrent", "Undertow", "Rip Current", "High Tide", "Rogue Wave", "Surge", "Whitecaps", "Squall",
    "Tsunami", "Deep Water", "Perfect Storm", "Ocean",
    "Spring Tide", "Backwash", "Breakwater", "Storm Surge", "King Tide", "Monster Wave", "Groundswell", "Big Wave", "Abyss", "Seven Seas"],
};

/** a tip on the first level of a mode, and wherever something appears for the first time */
function hints(mode: Mode, picked: Judged[]): (string | undefined)[] {
  let sentrySeen = false, sweepSeen = false, bumpSeen = false;
  return picked.map((j, i) => {
    const d = j.def, out: string[] = [];
    if (i === 0) out.push({
      destination: "Left button swings the left boot, right button the right one. Alternate them to walk",
      collect: "Pick up every light. Either boot can grab them",
      sequence: "Pick up the lights in order. Touch the wrong one and you restart",
      survival: "No goal here. Stay alive until the clock runs out",
      waves: "Each wave leaves lights behind it. Grab them, then find the gap in the next",
    }[mode]);
    if (d.sweeps?.length && !sweepSeen && mode !== "waves") out.push("Glowing tiles warn you. They only kill when they flash solid");
    else if (d.sentries?.length && !sentrySeen) out.push("Sentries step on the beat. The faint tile is where they go next");
    else if (mode === "destination" && j.bumps && !bumpSeen) out.push("When the edge is in the way, the boot steps back and makes room for the other one");
    sweepSeen ||= !!d.sweeps?.length; sentrySeen ||= !!d.sentries?.length; bumpSeen ||= j.bumps > 0;
    return out[0];
  });
}

// ---- choosing 20 levels on a curve --------------------------------------------------------
const PREFIX: Record<Mode, string> = { destination: "d", collect: "c", sequence: "s", survival: "r", waves: "w" };
const SEED: Record<Mode, number> = { destination: 101, collect: 202, sequence: 303, survival: 404, waves: 505 };

/**
 * The first BASE levels as the mode's file has them, with the difficulty each was given when
 * it was made (from its comment), for the curve to go on from. They aren't judged again: the
 * rules changed since, and they are kept whatever today's judge would say.
 */
async function kept(mode: Mode): Promise<Judged[]> {
  const defs: LevelDef[] = (await import(`../src/levels/${mode}.ts`))[mode.toUpperCase()];
  if (defs.length < BASE) throw new Error(`${mode}: the file has ${defs.length} levels, not ${BASE}; run with FRESH=1`);
  const scores = [...readFileSync(`src/levels/${mode}.ts`, "utf8").matchAll(/\/\/ *(\d+)\. difficulty (\d+)/g)]
    .reduce((m, x) => m.set(Number(x[1]), Number(x[2])), new Map<number, number>());
  return defs.slice(0, BASE).map((def, i) => ({ def, score: scores.get(i + 1) ?? 0, presses: 0, beats: 0, proof: def.proof || "", bumps: 0 }));
}

function generate(mode: Mode, keep: Judged[] = []): Judged[] {
  const rng = rngOf(SEED[mode] + (keep.length ? 7 : 0));
  const pools: Judged[][] = [];
  for (let i = keep.length; i < COUNT; i++) {
    const pool: Judged[] = [];
    // the tail's levels are slow to solve: fewer candidates each
    const want = i >= BASE ? Math.max(3, CANDIDATES >> 1) : CANDIDATES;
    for (let tries = 0; pool.length < want && tries < want * 12; tries++) {
      const d = RECIPES[mode](i, rng);
      const j = d && judge(d, i);
      if (j) pool.push(j);
    }
    if (!pool.length) throw new Error(`${mode} slot ${i + 1}: no fair, solvable candidate`);
    pools[i] = pool.sort((a, b) => a.score - b.score);
    process.stdout.write(`${mode} ${i + 1}/${COUNT}: ${pool.length} candidates, scores ${pool[0].score}..${pool[pool.length - 1].score}\n`);
  }
  // a gently rising curve from the easiest first level to a hard-but-fair level 20, exactly as
  // when there were 20 levels; then on from level 20 to the hardest fair tail level
  const picked: Judged[] = [...keep];
  let prev = keep.length ? keep[keep.length - 1].score : -Infinity;
  const follow = (from: number, to: number, lo: number, hi: number, bend: number) => {
    for (let i = from; i <= to; i++) {
      const target = lo + (hi - lo) * Math.pow((i - from + (from ? 1 : 0)) / (to - from + (from ? 1 : 0)), bend);
      const ok = pools[i].filter(c => c.score >= prev);
      const pool = ok.length ? ok : pools[i];
      const best = pool.reduce((a, b) => Math.abs(b.score - target) < Math.abs(a.score - target) ? b : a);
      picked.push(best); prev = best.score;
    }
  };
  const at60 = (p: Judged[]) => p[Math.floor(p.length * 0.6)].score;
  if (!keep.length) follow(0, BASE - 1, pools[0][0].score, at60(pools[BASE - 1]), 1.35);
  if (COUNT > BASE) follow(BASE, COUNT - 1, prev, Math.max(prev + 1, at60(pools[COUNT - 1])), 1.1);
  // the tail's pools are small, so its picks can jump about: put them in order of difficulty,
  // so every level is harder than the one before
  const tail = picked.splice(BASE).sort((a, b) => a.score - b.score);
  return [...picked, ...tail];
}

function write(mode: Mode, picked: Judged[], keep: number){
  const lines: string[] = [];
  const tips = hints(mode, picked);
  picked.forEach((j, i) => {
    if (i < keep) return;                                  // kept as they are in the file
    const d = j.def;
    d.id = PREFIX[mode] + (i + 1);
    d.name = NAMES[mode][i];
    const hint = keep ? undefined : tips[i];             // the tail brings nothing new to explain
    const o: Record<string, unknown> = { id: d.id, name: d.name, mode: d.mode };
    if (d.survive) o.survive = d.survive;
    if (d.need) o.need = d.need;
    if (d.beat && d.beat !== 4) o.beat = d.beat;
    if (hint) o.hint = hint;
    o.map = d.map;
    if (d.sentries) o.sentries = d.sentries;
    if (d.sweeps) o.sweeps = d.sweeps;
    if (d.drops) o.drops = d.drops;
    o.proof = j.proof;
    lines.push(`  // ${String(i + 1).padStart(2)}. difficulty ${j.score}: ${j.presses} presses, ${j.beats.toFixed(0)} beats\n  ${tsValue(o, 2)},`);
  });
  if (keep) {
    // the kept levels stay exactly as written (names and tips edited by hand included)
    const file = readFileSync(`src/levels/${mode}.ts`, "utf8");
    const cut = file.search(new RegExp(`\\n  // ${keep + 1}\\. `));
    const head = cut >= 0 ? file.slice(0, cut) : file.slice(0, file.lastIndexOf("\n];"));
    writeFileSync(`src/levels/${mode}.ts`, `${head}\n${lines.join("\n")}\n];\n`);
    return;
  }
  const title = mode[0].toUpperCase() + mode.slice(1);
  const src = `import type { LevelDef } from "../core/types";

// ${title} levels, written by tools/gen-levels.ts (npm run gen-levels ${mode}). Names and hints
// can be edited here; to change a layout, change its recipe in the tool and re-run it.
export const ${mode.toUpperCase()}: LevelDef[] = [
${lines.join("\n")}
];
`;
  writeFileSync(`src/levels/${mode}.ts`, src);
}

/** a readable TypeScript literal: the level object one field per line, maps one row per line */
function tsValue(v: unknown, ind: number, top = true): string {
  const pad = " ".repeat(ind);
  if (Array.isArray(v)) {
    if (v.length && v.every(x => typeof x === "string" && /^[.ABGo0-9]+$/.test(x)))
      return "[\n" + v.map(x => `${pad}    ${JSON.stringify(x)},`).join("\n") + `\n${pad}  ]`;
    return "[" + v.map(x => tsValue(x, ind, false)).join(", ") + "]";
  }
  if (v && typeof v === "object") {
    const parts = Object.entries(v).map(([key, val]) => `${key}: ${tsValue(val, ind, false)}`);
    return top ? "{\n" + parts.map(p => `${pad}  ${p},`).join("\n") + `\n${pad}}` : "{ " + parts.join(", ") + " }";
  }
  return JSON.stringify(v);
}

const modes = (process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(RECIPES)) as Mode[];
for (const m of modes) {
  const keep = FRESH ? [] : await kept(m);
  write(m, generate(m, keep), keep.length);
}
