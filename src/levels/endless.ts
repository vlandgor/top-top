import type { LevelDef, SweepDef, SweepDir } from "../core/types";
import { rng } from "../game/bot";

// ---------------------------------------------------------------------------
// ENDLESS — the board for an Endless run, made fresh from a seed every run. It is a Survival
// level that never ends: one sentry walks a ring from the start, and repeating sweeps join one
// by one the longer the run lasts, each leaving wide safe gaps that move a little every pass. Slower
// (100 bpm) and gentler than the levels; the coins it pays are in game/endless.ts.
// ---------------------------------------------------------------------------

export const ENDLESS_W = 9, ENDLESS_H = 6;
/** ticks per beat: 100 bpm, gentler than most levels */
const BEAT = 5;
/** never reached: a run ends on a hit */
const FOREVER = 1e9;

/**
 * `n` picks of `width` neighbouring lanes out of `span`, one per pass. Each pass's gap moves,
 * but at most `drift` lanes from the last one, so it can be reached in the warning time.
 */
function gapsFor(rand: () => number, span: number, width: number, drift = 3, n = 6): number[][] {
  const out: number[][] = [];
  const max = span - width;
  // the first gap is near the middle, where the pair starts
  let s = Math.max(0, Math.min(max, Math.round(max / 2 + (rand() * 2 - 1))));
  for (let i = 0; i < n; i++) {
    out.push(Array.from({ length: width }, (_, k) => s + k));
    let next: number;
    do next = Math.max(0, Math.min(max, s + Math.round((rand() * 2 - 1) * drift))); while (next === s);
    s = next;
  }
  return out;
}

export function endlessLevel(seed: number): LevelDef {
  const rand = rng(seed), W = ENDLESS_W, H = ENDLESS_H;
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  // the pair starts in the middle; the sentry's ring never crosses its row
  const map = Array.from({ length: H }, (_, y) => y === 3 ? "....AB..." : ".".repeat(W));

  // lanes across a sweep: columns for down / up / all, rows for left / right, diagonals for the rest
  const span = (d: SweepDir) => d === "left" || d === "right" ? H : d === "diag" || d === "antidiag" ? W + H - 1 : W;
  const sweep = (dir: SweepDir, start: number, every: number, warn: number, width: number): SweepDef =>
    ({ dir, start, every, speed: dir === "all" ? 0 : 1, warn, lethal: 1, gaps: gapsFor(rand, span(dir), width) });

  const across = pick<SweepDir>(["down", "up"]), side = pick<SweepDir>(["left", "right"]);
  const first = rand() < 0.5 ? across : side, second = first === across ? side : across;
  return {
    id: "endless", name: "Endless", mode: "survival", endless: true,
    map, beat: BEAT, survive: FOREVER,
    sentries: [{ path: "1,1 7,1 7,4 1,4", phase: Math.floor(rand() * 18) }],
    // in beats of 0.625 s. For the first minute or so one thing happens at a time: the first
    // front at 10 s, then every 11 s a front or a pulse, never both at once. Then a waterfall
    // (1:12), a second, faster front (2:00) and a faster pulse (2:45) join and start to overlap
    sweeps: [
      sweep(first, 16, 36, 4, 3),
      sweep("all", 70, 36, 6, 3),
      sweep(pick<SweepDir>(["diag", "antidiag"]), 115, 30, 4, 3),
      sweep(second, 192, 16, 4, 2),
      sweep("all", 264, 20, 5, 2),
    ],
  };
}
