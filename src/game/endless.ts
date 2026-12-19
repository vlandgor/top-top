import type { Boot, Run, Vec } from "../core/types";
import { rng } from "./bot";
import { beatOf, lethalAt } from "./hazards";

// ---------------------------------------------------------------------------
// ENDLESS — the score of an Endless run, which is one free run a day on the day's board. Every step scores a point when it lands a boot on a tile
// that boot hasn't stood on in its last few steps (so turning in place scores nothing), and now
// and then a tile lights up as a ×10 for a few beats. The board is levels/endless.ts; the
// live session (session.ts) calls these and keeps the score as it goes, so a run's score is
// kept even if the app closes mid-run.
// ---------------------------------------------------------------------------

/** what an ordinary step scores */
export const STEP_POINTS = 1;
/** a step onto the lit tile scores this many times more */
export const BONUS_X = 10;
/** a step scores only if the boot hasn't stood there in its last MEMORY steps */
export const MEMORY = 8;
/** beats the lit tile stays lit, and beats between one going out and the next lighting up */
export const BONUS_BEATS = 8;
const BONUS_GAP: [number, number] = [8, 16];

export interface Bonus { x: number; y: number; until: number }

// ---- the day: one run each, on the same board for everyone ---------------------------------
const pad = (n: number) => String(n).padStart(2, "0");
/** the phone's own date, YYYY-MM-DD: a new run opens at local midnight */
export function today(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
/** the day's board seed: the same date gives everyone the same board */
export function seedOf(day: string): number {
  let h = 2166136261;                              // FNV-1a
  for (const c of day) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** milliseconds until the next run opens */
export function msToTomorrow(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

export const E = {
  /** points this run */
  score: 0,
  steps: 0,
  /** each boot's last MEMORY tiles */
  seen: [[], []] as [Vec[], Vec[]],
  bonus: null as Bonus | null,
  /** the beat the next lit tile appears */
  nextBonus: 0,
  /** recent gains, for the floating +1 / +10 on the board: tile, amount, seconds */
  pops: [] as { x: number; y: number; n: number; at: number }[],
  rand: Math.random,
};

/** what a step to `to` pays, given where that boot has been: 0 for a tile it stood on lately */
export function stepPays(seen: readonly Vec[], to: Vec, bonus: Bonus | null, beat: number): number {
  if (bonus && beat < bonus.until && bonus.x === to.x && bonus.y === to.y) return STEP_POINTS * BONUS_X;
  return seen.some(p => p.x === to.x && p.y === to.y) ? 0 : STEP_POINTS;
}

/** a new run: nothing earned, the boots' start tiles count as stood on */
export function startEndless(r: Run, seed: number){
  E.score = 0; E.steps = 0; E.bonus = null; E.pops = [];
  E.seen = [[{ ...r.boots[0] }], [{ ...r.boots[1] }]];
  E.rand = rng(seed ^ 0x5eed);
  E.nextBonus = 6;
}

/** a boot stepped (it already moved in `r`): the points it scored, 0 for none */
export function endlessStep(r: Run, who: Boot, now: number): number {
  const to = r.boots[who], beat = beatOf(r.lv, r.tick);
  const n = stepPays(E.seen[who], to, E.bonus, beat);
  if (E.bonus && n > STEP_POINTS) { E.bonus = null; E.nextBonus = beat + gap(); }
  const seen = E.seen[who];
  seen.push({ ...to }); if (seen.length > MEMORY) seen.shift();
  E.steps++;
  if (n) { E.score += n; E.pops.push({ x: to.x, y: to.y, n, at: now }); if (E.pops.length > 8) E.pops.shift(); }
  return n;
}

const gap = () => BONUS_GAP[0] + Math.floor(E.rand() * (BONUS_GAP[1] - BONUS_GAP[0] + 1));

/** every tick: the lit tile goes out when its time is up, and a new one lights up when due */
export function endlessTick(r: Run){
  const beat = beatOf(r.lv, r.tick);
  if (E.bonus && beat >= E.bonus.until) { E.bonus = null; E.nextBonus = beat + gap(); }
  if (!E.bonus && beat >= E.nextBonus) {
    const at = bonusTile(r);
    if (at) E.bonus = { ...at, until: beat + BONUS_BEATS };
    else E.nextBonus = beat + 1;                  // nowhere fair right now: try next beat
  }
}

/** a tile 2-4 steps from the pair that is safe right now and for the next beat */
function bonusTile(r: Run): Vec | null {
  const lv = r.lv, out: Vec[] = [];
  const d = (p: Vec, q: Vec) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y));
  for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) {
    const p = { x, y }, near = Math.min(d(p, r.boots[0]), d(p, r.boots[1]));
    if (near < 2 || near > 4) continue;
    if (lethalAt(lv, x, y, r.tick) || lethalAt(lv, x, y, r.tick + lv.beat)) continue;
    out.push(p);
  }
  return out.length ? out[Math.floor(E.rand() * out.length)] : null;
}
