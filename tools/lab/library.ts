import type { SafeDef, SentryDef, SweepDef, SweepDir } from "../../src/core/types";

// ---------------------------------------------------------------------------
// LIBRARY — every grid event has a short name, and a level is a list of names with numbers:
//   wave dir=left start=4 every=10
//   rain start=12 every=3 count=6 density=0.2
// There is one built-in kind per mechanic; which way it goes is a setting (dir, shape, path),
// not a separate event. Your own entries are a kind with some settings:
//   slowRain = rain every=5 density=0.15
// ---------------------------------------------------------------------------

export interface Param {
  k: string; about: string; min: number; max: number; step: number;
  /** a choice: the value is an index into these, written as the word in scripts */
  opts?: string[];
  /** only shown when another setting has one of these values (e.g. size only for a pad) */
  when?: [string, number[]];
}
export interface Kind {
  id: string; about: string;
  /** a sweep: its shape, or the shapes its first choice picks from */
  sweep?: SweepDir; sweepBy?: { k: string; dirs: SweepDir[] };
  /** a sentry: the paths its `path` choice picks from */
  sentry?: boolean;
  /** a safe zone: green tiles no sweep can hurt */
  safe?: boolean;
  params: Param[]; defaults: Record<string, number>;
}
/** a saved event: a kind (or another entry) with settings */
export interface Entry { name: string; base: string; p: Record<string, number>; note?: string }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const P = (k: string, about: string, min: number, max: number, step = 1): Param => ({ k, about, min, max, step });
const CHOICE = (k: string, about: string, opts: string[]): Param => ({ k, about, min: 0, max: opts.length - 1, step: 1, opts });
const TIME = [
  P("start", "beat of the first pass", 0, 400),
  P("every", "beats between passes (0 = once)", 0, 64),
  P("count", "passes (0 = forever)", 0, 99),
  P("warn", "beats of warning glow", 0, 8),
  P("lethal", "beats a tile stays red", 1, 8),
];
const SPEED = [P("speed", "beats per lane (0 = all at once)", 0, 4, 0.25)];
const GAPS = [P("gap", "safe lanes (0 = none)", 0, 6), P("gapAt", "where the gap is", 0, 16), P("gapMove", "gap moves each pass", -4, 4)];
const CENTRE = [P("cx", "centre x (-1 = middle)", -1, 12), P("cy", "centre y (-1 = middle)", -1, 8)];
const T0 = { start: 4, every: 10, count: 0, warn: 3, lethal: 1, speed: 1, gap: 2, gapAt: 2, gapMove: 1, cx: -1, cy: -1 };

/** a sweep whose first setting picks its direction or shape */
function sweepOf(id: string, about: string, choice: { k: string; about: string; opts: string[]; dirs: SweepDir[] } | SweepDir, params: Param[], d: Record<string, number> = {}): Kind {
  if (typeof choice === "string") return { id, about, sweep: choice, params, defaults: { ...T0, ...d } };
  return { id, about, sweepBy: { k: choice.k, dirs: choice.dirs }, params: [CHOICE(choice.k, choice.about, choice.opts), ...params], defaults: { ...T0, [choice.k]: 0, ...d } };
}

export const SENTRY_PATHS = ["row", "column", "loop", "diagonal"] as const;

export const KINDS: Kind[] = [
  sweepOf("wave", "a front crossing the board a lane at a time",
    { k: "dir", about: "which way it travels", opts: ["down", "up", "right", "left", "downRight", "downLeft"], dirs: ["down", "up", "right", "left", "diag", "antidiag"] },
    [...TIME, ...SPEED, ...GAPS]),
  sweepOf("pulse", "the whole board at once, but the gaps", "all", [...TIME, ...GAPS], { gap: 3, speed: 0 }),
  sweepOf("rings", "rings from the centre out, or from the edges in",
    { k: "dir", about: "out from the centre, in from the edges, or diamond rings out", opts: ["out", "in", "diamond"], dirs: ["ringOut", "ringIn", "diamond"] },
    [...TIME, ...SPEED, ...GAPS, ...CENTRE], { gap: 0 }),
  sweepOf("cross", "arms growing out from the centre",
    { k: "shape", about: "a plus or an X", opts: ["plus", "x"], dirs: ["cross", "xcross"] },
    [...TIME, ...SPEED, ...CENTRE], { gap: 0 }),
  sweepOf("spiral", "one tile after another, round and in", "spiral", [...TIME, ...SPEED], { speed: 0.25, every: 0, warn: 2, lethal: 2, gap: 0 }),
  sweepOf("beam", "a wedge turning round the centre", "beam", [...TIME, ...SPEED, P("size", "steps a turn", 4, 32, 2), ...CENTRE], { speed: 0.5, every: 8, size: 16, gap: 0 }),
  sweepOf("checker", "every other tile, then the other half", "checker", TIME, { every: 4, warn: 2, gap: 0, speed: 0 }),
  sweepOf("lines", "every n columns or rows, moving over each pass",
    { k: "dir", about: "columns or rows", opts: ["columns", "rows"], dirs: ["stripes", "bars"] },
    [...TIME, P("size", "every n lines", 2, 6)], { every: 3, warn: 2, size: 3, gap: 0, speed: 0 }),
  sweepOf("rain", "random tiles each pass", "rain", [...TIME, P("density", "share of tiles", 0.05, 0.7, 0.05), P("seed", "pattern", 1, 99)], { every: 3, warn: 2, density: 0.2, seed: 1, gap: 0, speed: 0 }),
  sweepOf("bombs", "random 3x3 blasts each pass", "bombs", [...TIME, P("size", "blasts a pass", 1, 6), P("seed", "pattern", 1, 99)], { every: 5, warn: 3, size: 2, seed: 1, gap: 0, speed: 0 }),
  {
    id: "sentry", about: "a tile walking a path; longer ones drag a deadly tail", sentry: true,
    params: [
      CHOICE("path", "the path it walks", [...SENTRY_PATHS]),
      P("at", "which row / column / inset", 0, 12), P("phase", "beats into its path at the start", 0, 60),
      P("len", "tiles long (the tail is deadly)", 1, 10), P("pingpong", "back and forth (1) or loop (0)", 0, 1),
    ],
    defaults: { path: 0, at: 2, phase: 0, len: 1, pingpong: 0 },
  },
];
// ---- safe events: the opposite of danger. Green tiles that no sweep can hurt -----------------
export const SAFE_SHAPES = ["pad", "lines", "cross", "random"] as const;
const W = (k: string, ...v: number[]): [string, number[]] => [k, v];
const withWhen = (p: Param, when: [string, number[]]): Param => ({ ...p, when });
KINDS.push({
  id: "safe", about: "green tiles no sweep can hurt while they hold (sentries still can)", safe: true,
  params: [
    CHOICE("shape", "a block, whole rows / columns, the row and column through a point, or a block somewhere new each pass", [...SAFE_SHAPES]),
    withWhen(CHOICE("dir", "rows or columns", ["rows", "columns"]), W("shape", 1)),
    withWhen(P("x", "left edge / column (-1 = middle)", -1, 12), W("shape", 0, 2)),
    withWhen(P("y", "top edge / row (-1 = middle)", -1, 8), W("shape", 0, 2)),
    withWhen(P("at", "first row / column (-1 = middle)", -1, 12), W("shape", 1)),
    withWhen(P("w", "width", 1, 6), W("shape", 0, 3)),
    withWhen(P("h", "height", 1, 6), W("shape", 0, 3)),
    withWhen(P("n", "how many lines", 1, 6), W("shape", 1)),
    withWhen(P("spacing", "lines apart", 1, 6), W("shape", 1)),
    P("start", "beat it turns green", 0, 400),
    P("every", "beats between passes (0 = once)", 0, 64),
    P("count", "passes (0 = forever)", 0, 99),
    P("last", "beats it stays green", 1, 32),
    P("warn", "beats of outline before it turns green", 0, 8),
    withWhen(P("move", "tiles it shifts each pass", -4, 4), W("shape", 0, 1)),
    withWhen(P("seed", "pattern", 1, 99), W("shape", 3)),
  ],
  defaults: { shape: 0, dir: 0, x: -1, y: -1, at: -1, w: 2, h: 1, n: 1, spacing: 2, start: 4, every: 10, count: 0, last: 4, warn: 2, move: 0, seed: 1 },
});
export const kindById = new Map(KINDS.map(k => [k.id, k]));

/** whether a setting applies, given the others (hidden ones still keep their value) */
export function shows(q: Param, p: Record<string, number>): boolean {
  return !q.when || q.when[1].includes(Math.round(p[q.when[0]] ?? 0));
}

export function toSafe(p: Record<string, number>): SafeDef {
  const shape = SAFE_SHAPES[clamp(Math.round(p.shape ?? 0), 0, 3)];
  const d: SafeDef = { shape: shape === "lines" ? (p.dir ? "columns" : "rows") : shape, start: p.start, last: p.last, warn: p.warn };
  if (p.every) d.every = p.every;
  if (p.every && p.count) d.count = p.count;
  if (shape === "pad" || shape === "cross") { d.x = p.x; d.y = p.y; }
  if (shape === "lines") { if (p.dir) d.x = p.at; else d.y = p.at; d.n = p.n; d.spacing = p.spacing; }
  if (shape === "pad" || shape === "random") { d.w = p.w; d.h = p.h; }
  if ((shape === "pad" || shape === "lines") && p.move) d.move = p.move;
  if (shape === "random") d.seed = p.seed;
  return d;
}

/** names from before the kinds were merged: old name -> new kind and the setting that picks the old one */
export const OLD_NAMES: Record<string, [string, Record<string, number>]> = {
  waveDown: ["wave", { dir: 0 }], waveUp: ["wave", { dir: 1 }], waveRight: ["wave", { dir: 2 }], waveLeft: ["wave", { dir: 3 }],
  waterfall: ["wave", { dir: 4 }], waterfallBack: ["wave", { dir: 5 }],
  ripple: ["rings", { dir: 0 }], closingWalls: ["rings", { dir: 1 }], diamond: ["rings", { dir: 2 }],
  xcross: ["cross", { shape: 1 }],
  stripes: ["lines", { dir: 0 }], bars: ["lines", { dir: 1 }],
  rowSentry: ["sentry", { path: 0, at: 2 }], colSentry: ["sentry", { path: 1, at: 4 }], loopSentry: ["sentry", { path: 2, at: 1 }],
  diagSentry: ["sentry", { path: 3, at: 0 }], snake: ["sentry", { path: 2, at: 1, len: 4 }],
};

/** a few entries to start the library with, so it shows how saving works */
export const STARTER: Entry[] = [
  { name: "slowRain", base: "rain", p: { every: 5, density: 0.15, warn: 3 }, note: "gentle opener" },
  { name: "heavyRain", base: "rain", p: { every: 2, density: 0.3, warn: 2 } },
  { name: "lanePulse", base: "pulse", p: { every: 8, gap: 2, gapMove: 2 }, note: "pulse with a moving safe lane" },
  { name: "ringOfFire", base: "sentry", p: { path: 2, at: 0, len: 6 } },
  { name: "safePair", base: "safe", p: {}, note: "a 2-tile shelter in the middle" },
  { name: "safeLanes", base: "safe", p: { shape: 1, n: 2, spacing: 3, at: 1 }, note: "two rows to hide in" },
];

export interface Resolved { kind: Kind; p: Record<string, number>; chain: string[] }

/** a name to its kind and full settings: kind defaults, then each entry on the way */
export function resolve(name: string, lib: Entry[], depth = 0): Resolved | null {
  const k = kindById.get(name);
  if (k) return { kind: k, p: { ...k.defaults }, chain: [k.id] };
  const e = lib.find(x => x.name === name);
  if (!e || depth > 8) return null;
  const base = resolve(e.base, lib, depth + 1);
  if (!base) return null;
  return { kind: base.kind, p: { ...base.p, ...e.p }, chain: [...base.chain, e.name] };
}

/** how a setting is written: the word for a choice, the number otherwise */
export function showValue(k: Kind, key: string, v: number): string {
  const opts = k.params.find(x => x.k === key)?.opts;
  if (opts) return opts[Math.round(v)] ?? String(v);
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
}

const has = (k: Kind, key: string) => k.params.some(x => x.k === key);

export function toSweep(k: Kind, p: Record<string, number>): SweepDef {
  const dir = k.sweepBy ? k.sweepBy.dirs[clamp(Math.round(p[k.sweepBy.k] ?? 0), 0, k.sweepBy.dirs.length - 1)] : k.sweep!;
  const d: SweepDef = { dir, start: p.start, warn: p.warn, lethal: p.lethal, speed: has(k, "speed") ? p.speed : 0 };
  if (p.every) d.every = p.every;
  if (p.every && p.count) d.count = p.count;
  if (has(k, "gap") && p.gap > 0) { d.gaps = [Array.from({ length: p.gap }, (_, i) => p.gapAt + i)]; if (p.gapMove) d.gapShift = p.gapMove; }
  for (const key of ["cx", "cy", "size", "density", "seed"] as const) if (has(k, key) && p[key] !== undefined) d[key] = p[key];
  return d;
}

export function toSentry(p: Record<string, number>, w: number, h: number): SentryDef {
  let path: string;
  switch (SENTRY_PATHS[clamp(Math.round(p.path ?? 0), 0, 3)]) {
    case "row": { const y = clamp(p.at, 0, h - 1); path = `0,${y} ${w - 1},${y}`; break; }
    case "column": { const x = clamp(p.at, 0, w - 1); path = `${x},0 ${x},${h - 1}`; break; }
    case "diagonal": { const x = clamp(p.at, 0, w - 2), n = Math.min(w - 1 - x, h - 1); path = `${x},0 ${x + n},${n}`; break; }
    default: {
      const i = clamp(p.at, 0, Math.floor((Math.min(w, h) - 2) / 2));
      path = `${i},${i} ${w - 1 - i},${i} ${w - 1 - i},${h - 1 - i} ${i},${h - 1 - i}`;
    }
  }
  const d: SentryDef = { path };
  if (p.phase) d.phase = p.phase;
  if (p.len > 1) d.len = p.len;
  if (p.pingpong) d.pingpong = true;
  return d;
}
