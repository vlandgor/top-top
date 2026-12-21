import type { Level, Safe, Sentry, Sweep, SweepDir, Vec } from "../core/types";

// HAZARDS — where danger is at any moment. Pure functions of the level and the beat, so the
// patterns are exactly the same on every attempt.

export function beatOf(lv: Level, tick: number): number { return Math.floor(tick / lv.beat); }

// ---- sentries: one step along their loop per beat ----------------------------------------
export function sentryAt(s: Sentry, beat: number): Vec {
  const n = s.tiles.length;
  return s.tiles[(((beat + s.phase) % n) + n) % n];
}

// ---- sweeps: a front that crosses the board lane by lane ---------------------------------
// Every sweep, whatever its shape, works the same way: each tile has a lane, and the front
// reaches lane L at start + L*speed on each pass. Some shapes only hit some tiles on a pass
// (inShape): a cross only its arms, checker every other tile, rain a random few.

/** the centre of a centred shape: the middle of the board unless the sweep says */
function centre(sw: { cx?: number; cy?: number }, w: number, h: number): [number, number] {
  return [sw.cx !== undefined && sw.cx >= 0 ? sw.cx : (w - 1) / 2, sw.cy !== undefined && sw.cy >= 0 ? sw.cy : (h - 1) / 2];
}
/** the order a spiral visits the tiles, outside in, clockwise from the top-left */
const spirals = new Map<string, Int16Array>();
function spiralIndex(w: number, h: number): Int16Array {
  const key = `${w}x${h}`;
  let idx = spirals.get(key);
  if (idx) return idx;
  idx = new Int16Array(w * h);
  let x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1, n = 0;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) idx[y0 * w + x] = n++;
    for (let y = y0 + 1; y <= y1; y++) idx[y * w + x1] = n++;
    if (y1 > y0) for (let x = x1 - 1; x >= x0; x--) idx[y1 * w + x] = n++;
    if (x1 > x0) for (let y = y1 - 1; y > y0; y--) idx[y * w + x0] = n++;
    x0++; y0++; x1--; y1--;
  }
  spirals.set(key, idx);
  return idx;
}
/** the clock position of a tile around the centre, 0..1 from twelve o'clock, clockwise */
function clockOf(x: number, y: number, cx: number, cy: number): number {
  const a = Math.atan2(x - cx, -(y - cy));             // 0 at twelve, growing clockwise (y is down)
  return ((a / (2 * Math.PI)) % 1 + 1) % 1;
}

/** how far along the sweep a tile is: the front reaches lane L at start + L*speed */
export function laneOf(sw: { dir: SweepDir; cx?: number; cy?: number; size?: number }, x: number, y: number, w: number, h: number): number {
  const [cx, cy] = centre(sw, w, h);
  const ring = Math.floor(Math.max(Math.abs(x - cx), Math.abs(y - cy)));
  switch (sw.dir) {
    case "down": return y;
    case "up": return h - 1 - y;
    case "right": return x;
    case "left": return w - 1 - x;
    case "diag": return x + y;
    case "antidiag": return (w - 1 - x) + y;
    case "ringOut": case "cross": case "xcross": return ring;
    case "ringIn": return Math.min(x, y, w - 1 - x, h - 1 - y);
    case "diamond": return Math.floor(Math.abs(x - cx) + Math.abs(y - cy));
    case "spiral": return spiralIndex(w, h)[y * w + x];
    case "beam": return Math.floor(clockOf(x, y, cx, cy) * (sw.size || 16));
    default: return 0;                                // all, checker, stripes, bars, rain, bombs
  }
}

/** a stable random number 0..1 from a few integers */
function hash(...ns: number[]): number {
  let h = 0x9e3779b9;
  for (const n of ns) { h = Math.imul(h ^ (n | 0), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; }
  return (h >>> 0) / 4294967296;
}
/** whether this pass of the sweep hits this tile at all */
function inShape(sw: Sweep, cycle: number, x: number, y: number, w: number, h: number): boolean {
  switch (sw.dir) {
    case "cross": { const [cx, cy] = centre(sw, w, h); return Math.abs(x - cx) < 1 || Math.abs(y - cy) < 1; }
    case "xcross": { const [cx, cy] = centre(sw, w, h); return Math.abs(Math.abs(x - cx) - Math.abs(y - cy)) < 1; }
    case "beam": { const [cx, cy] = centre(sw, w, h); return Math.max(Math.abs(x - cx), Math.abs(y - cy)) >= 1; }  // the hub is safe
    case "checker": return (x + y + cycle) % 2 === 0;
    case "stripes": return (x + cycle) % Math.max(2, sw.size || 3) === 0;
    case "bars": return (y + cycle) % Math.max(2, sw.size || 3) === 0;
    case "rain": return hash(sw.seed, cycle, x, y) < sw.density;
    case "bombs": {
      for (let i = 0; i < Math.max(1, sw.size || 3); i++) {
        const bx = Math.floor(hash(sw.seed, cycle, i, 1) * w), by = Math.floor(hash(sw.seed, cycle, i, 2) * h);
        if (Math.abs(x - bx) <= 1 && Math.abs(y - by) <= 1) return true;
      }
      return false;
    }
    default: return true;
  }
}

/** position across the sweep, which is what `gaps` refers to */
function crossOf(sw: Sweep, x: number, y: number, w: number, h: number): [number, number] {
  switch (sw.dir) {
    case "left": case "right": return [y, h];
    case "diag": return [x - y + h - 1, w + h - 1];
    case "antidiag": return [x + y, w + h - 1];
    case "down": case "up": case "all": return [x, w];
    case "ringOut": case "ringIn": case "diamond": case "cross": case "xcross": {
      const [cx, cy] = centre(sw, w, h);
      return [Math.floor(clockOf(x, y, cx, cy) * 8), 8];          // eight slices round the centre
    }
    case "spiral": case "beam": {
      const [cx, cy] = centre(sw, w, h);
      return [Math.floor(Math.max(Math.abs(x - cx), Math.abs(y - cy))), Math.ceil(Math.max(w, h) / 2)];   // rings out from the centre
    }
    default: return [0, 1];
  }
}
export function sweepHit(sw: Sweep, cycle: number, lane: number): number {
  return sw.start + cycle * sw.every + lane * sw.speed;
}
function inGap(sw: Sweep, cycle: number, x: number, y: number, w: number, h: number): boolean {
  if (!sw.gaps.length) return false;
  const [c, span] = crossOf(sw, x, y, w, h);
  const shifted = (((c - cycle * sw.gapShift) % span) + span) % span;
  return sw.gaps[cycle % sw.gaps.length].includes(shifted);
}

export interface SweepState {
  /** lethal right now */
  lethal: boolean;
  /** 0..1 warning glow (1 = about to turn lethal), 0 when quiet */
  warn: number;
}
const QUIET: SweepState = { lethal: false, warn: 0 };

/** state of one tile for one sweep at a (fractional) beat */
export function sweepAt(sw: Sweep, x: number, y: number, beat: number, w: number, h: number): SweepState {
  const lane = laneOf(sw, x, y, w, h);
  const base = beat - sw.start - lane * sw.speed;
  if (base < -sw.warn) return QUIET;
  const c0 = sw.every ? Math.floor(base / sw.every) : 0;
  let best = QUIET;
  for (let c = c0 - 1; c <= c0 + 1; c++) {
    if (c < 0 || c >= sw.count) continue;
    const hit = sweepHit(sw, c, lane);
    if (beat < hit - sw.warn || beat >= hit + sw.lethal) continue;
    if (!inShape(sw, c, x, y, w, h) || inGap(sw, c, x, y, w, h)) continue;
    if (beat >= hit) return { lethal: true, warn: 1 };
    const wv = 1 - (hit - beat) / sw.warn;
    if (wv > best.warn) best = { lethal: false, warn: wv };
  }
  return best;
}

// ---- safe zones: green tiles no sweep can hurt ---------------------------------------------
const wrap = (v: number, n: number) => ((v % n) + n) % n;
/** whether this pass of the zone covers this tile */
function safeCovers(z: Safe, cycle: number, x: number, y: number, w: number, h: number): boolean {
  const mv = cycle * z.move;
  switch (z.shape) {
    case "pad": {
      const px = wrap((z.x < 0 ? Math.floor((w - z.w) / 2) : z.x) + mv, Math.max(1, w - z.w + 1));
      const py = z.y < 0 ? Math.floor((h - z.h) / 2) : Math.min(z.y, h - z.h);
      return x >= px && x < px + z.w && y >= py && y < py + z.h;
    }
    case "rows": case "columns": {
      const rows = z.shape === "rows", span = rows ? h : w, c = rows ? y : x;
      const first = (rows ? z.y : z.x) < 0 ? Math.floor(span / 2) : (rows ? z.y : z.x);
      for (let k = 0; k < z.n; k++) if (wrap(first + mv + k * z.spacing, span) === c) return true;
      return false;
    }
    case "cross": {
      const cx = z.x < 0 ? Math.floor((w - 1) / 2) : z.x, cy = z.y < 0 ? Math.floor((h - 1) / 2) : z.y;
      return x === cx || y === cy;
    }
    case "random": {
      const px = Math.floor(hash(z.seed, cycle, 7) * (w - z.w + 1)), py = Math.floor(hash(z.seed, cycle, 9) * (h - z.h + 1));
      return x >= px && x < px + z.w && y >= py && y < py + z.h;
    }
  }
}

export interface SafeState {
  /** green now: no sweep can hurt this tile */
  safe: boolean;
  /** 0..1 as it is about to turn green (faint outline), 0 otherwise */
  soon: number;
  /** beats of green left, for the blink before it goes */
  left: number;
}
const UNSAFE: SafeState = { safe: false, soon: 0, left: 0 };

/** state of one tile for one zone at a (fractional) beat */
export function safeZoneAt(z: Safe, x: number, y: number, beat: number, w: number, h: number): SafeState {
  const base = beat - z.start;
  if (base < -z.warn) return UNSAFE;
  const c0 = z.every ? Math.floor(base / z.every) : 0;
  let best = UNSAFE;
  for (let c = c0 - 1; c <= c0 + 1; c++) {
    if (c < 0 || c >= z.count) continue;
    const on = z.start + c * z.every;
    if (beat < on - z.warn || beat >= on + z.last) continue;
    if (!safeCovers(z, c, x, y, w, h)) continue;
    if (beat >= on) return { safe: true, soon: 0, left: on + z.last - beat };
    const k = z.warn ? 1 - (on - beat) / z.warn : 1;
    if (k > best.soon) best = { safe: false, soon: k, left: 0 };
  }
  return best;
}
/** a tile across every zone of the level */
export function safeAt(lv: Level, x: number, y: number, beat: number): SafeState {
  let best = UNSAFE;
  for (const z of lv.safes) {
    const s = safeZoneAt(z, x, y, beat, lv.w, lv.h);
    if (s.safe && (!best.safe || s.left > best.left)) best = s;
    else if (!best.safe && s.soon > best.soon) best = s;
  }
  return best;
}

// Danger depends only on the level and the beat, so each beat's map of deadly tiles is worked
// out once and kept (1 = sentry, 2 = sweep). The solver asks millions of times; this makes
// every ask after the first a lookup.
const maskCache = new WeakMap<Level, Map<number, Uint8Array>>(), sweptCache = new WeakMap<Level, Map<number, Uint8Array>>();
/** the tiles any sweep is deadly on at this beat, green tiles or not, by y * w + x */
export function sweptAt(lv: Level, b: number): Uint8Array {
  let byBeat = sweptCache.get(lv); if (!byBeat) sweptCache.set(lv, byBeat = new Map());
  let m = byBeat.get(b);
  if (!m) {
    byBeat.set(b, m = new Uint8Array(lv.w * lv.h));
    for (const sw of lv.sweeps) for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++)
      if (sweepAt(sw, x, y, b, lv.w, lv.h).lethal) m[y * lv.w + x] = 2;
  }
  return m;
}
function dangerMap(lv: Level, b: number): Uint8Array {
  let byBeat = maskCache.get(lv); if (!byBeat) maskCache.set(lv, byBeat = new Map());
  let m = byBeat.get(b);
  if (!m) {
    m = sweptAt(lv, b).slice();
    // green tiles are safe from sweeps (sentries, set below, still hit)
    if (lv.safes.length) for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++)
      if (m[y * lv.w + x] === 2 && safeAt(lv, x, y, b).safe) m[y * lv.w + x] = 0;
    for (const s of lv.sentries) for (let k = 0; k < s.len; k++) { const p = sentryAt(s, b - k); m[p.y * lv.w + p.x] = 1; }
    byBeat.set(b, m);
  }
  return m;
}

/** every tile at this tick, by y * w + x: 0 is safe. Shared and cached: don't change it */
export function dangerAt(lv: Level, tick: number): Uint8Array { return dangerMap(lv, beatOf(lv, tick)); }

/** is this tile deadly at this tick? the one rule every death goes through */
export function lethalAt(lv: Level, x: number, y: number, tick: number): "" | "sentry" | "sweep" {
  const v = dangerMap(lv, beatOf(lv, tick))[y * lv.w + x];
  return v === 1 ? "sentry" : v === 2 ? "sweep" : "";
}
