// HARD LEVEL SEARCH — looks for the hardest fair Destination level it can find, for a final
// "boss" level. It builds many candidates on the largest board with every hazard at once, keeps
// only fair ones (nothing reaches the start for 2 s, the hazards must matter, beatable at a
// human pace), and scores how narrow the way through is:
//
//   - fast:   no win at a press every 3 ticks (375 ms), so the route needs quick fingers
//   - exact:  presses on the winning route that must land on one exact tick (125 ms window)
//   - tight:  presses whose window is 2 ticks
//   - width:  how many different states of the pair can still win, on average, per tick
//
//   npm run hard-level            (SEEDS=400 by default; SEED0 picks where to start)
import type { LevelDef, SentryDef, SweepDef } from "../src/core/types";
import { parseLevel } from "../src/levels/parse";
import { lethalAt } from "../src/game/hazards";
import { encodeProof, replay, solve, type Action } from "../src/game/solver";
import { advance, newRun, press } from "../src/game/rules";
import type { Level, Run } from "../src/core/types";

function rngOf(seed: number){
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)] };
}
type Rng = ReturnType<typeof rngOf>;

const W = 11, H = 7;
function gapSets(rng: Rng, span: number, width: number, passes: number): number[][] {
  const sets: number[][] = [];
  let at = rng.int(0, span - width);
  for (let p = 0; p < passes; p++) {
    sets.push(Array.from({ length: width }, (_, j) => at + j));
    at = Math.max(0, Math.min(span - width, at + rng.int(-4, 4)));
  }
  return sets;
}
function sentry(rng: Rng): SentryDef {
  const kind = rng.pick(["row", "col", "loop", "diag"] as const);
  if (kind === "row") { const y = rng.int(1, H - 2); return { path: `0,${y} ${W - 1},${y}`, phase: rng.int(0, 2 * W) }; }
  if (kind === "col") { const x = rng.int(2, W - 2); return { path: `${x},0 ${x},${H - 1}`, phase: rng.int(0, 2 * H) }; }
  if (kind === "diag") { const x = rng.int(2, W - 7); return { path: `${x},0 ${x + 6},6`, phase: rng.int(0, 12) }; }
  const x0 = rng.int(1, W - 4), y0 = rng.int(0, H - 3);
  const x1 = rng.int(x0 + 2, Math.min(W - 1, x0 + 5)), y1 = rng.int(y0 + 2, Math.min(H - 1, y0 + 4));
  const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  if (rng.next() < 0.5) pts.reverse();
  return { path: pts.map(p => p.join(",")).join(" "), phase: rng.int(0, 11) };
}
function sweep(rng: Rng, dir: SweepDef["dir"], start: number, every: number, gap: number): SweepDef {
  const span = dir === "left" || dir === "right" ? H : dir === "diag" || dir === "antidiag" ? W + H - 1 : W;
  return { dir, start, every, warn: 3, speed: dir === "all" ? 0 : 1, gaps: gapSets(rng, span, gap, 4) };
}

function candidate(seed: number): LevelDef {
  const rng = rngOf(seed);
  const map = Array.from({ length: H }, () => ".".repeat(W).split(""));
  map[H - 1][0] = "A"; map[H - 1][1] = "B"; map[0][W - 1] = "G";
  const sentries: SentryDef[] = [];
  const ns = rng.int(2, 3);
  for (let i = 0; i < ns; i++) sentries.push(sentry(rng));
  const sweeps: SweepDef[] = [
    sweep(rng, rng.pick(["diag", "antidiag"] as const), rng.int(1, 5), rng.int(7, 9), rng.int(2, 3)),
    sweep(rng, rng.pick(["down", "up", "left", "right"] as const), rng.int(2, 9), rng.int(7, 9), 2),
  ];
  if (rng.next() < 0.7) sweeps.push(sweep(rng, rng.pick(["down", "up", "left", "right"] as const), rng.int(3, 12), rng.int(7, 11), 2));
  return { id: "d30", name: "Summit", mode: "destination", beat: 4, map: map.map(r => r.join("")), sentries, sweeps };
}

// ---- the whole space of play: which states can still win -----------------------------------
function clone(r: Run): Run { return { ...r, boots: [{ ...r.boots[0] }, { ...r.boots[1] }], taken: r.taken.slice() }; }
const keyOf = (r: Run, cool: number) => `${r.boots[0].x},${r.boots[0].y},${r.boots[1].x},${r.boots[1].y},${r.lastMoveTick < 0 ? cool : Math.min(r.tick - r.lastMoveTick, cool)}`;

export interface Analysis { exact: number; tight: number; width: number; winTick: number }
/** forward over every tick, then back from the wins: what can still win, and how narrow it is */
export function analyse(lv: Level, actions: Action[], maxTicks: number, COOL = 2): Analysis {
  const key = (r: Run) => keyOf(r, COOL);
  type Edge = [Action, string];               // child key, or "W" for a win
  const layers: Map<string, Edge[]>[] = [];
  let cur = new Map<string, Run>([[key(newRun(lv)), newRun(lv)]]);
  for (let t = 0; t < maxTicks && cur.size; t++) {
    const edges = new Map<string, Edge[]>(), next = new Map<string, Run>();
    for (const [k, r0] of cur) {
      const out: Edge[] = [];
      for (const a of [0, 1, 2] as Action[]) {
        if (a && r0.lastMoveTick >= 0 && r0.tick - r0.lastMoveTick < COOL) continue;
        const r = clone(r0);
        if (a) press(r, a === 1 ? 0 : 1);
        if (r.status === "play") advance(r);
        if (r.status === "dead") continue;
        if (r.status === "won") { out.push([a, "W"]); continue; }
        const ck = key(r); out.push([a, ck]);
        if (!next.has(ck)) next.set(ck, r);
      }
      edges.set(k, out);
    }
    layers.push(edges); cur = next;
  }
  // back from the end: a state can win if one of its actions wins or leads to a state that can
  const can: Set<string>[] = layers.map(() => new Set());
  for (let t = layers.length - 1; t >= 0; t--)
    for (const [k, out] of layers[t]) if (out.some(([, c]) => c === "W" || can[t + 1]?.has(c))) can[t].add(k);
  // walk the solver's route: for each press, how many ticks around it would also have worked
  const r = newRun(lv);
  let exact = 0, tight = 0, widthSum = 0, n = 0;
  for (let t = 0; t < actions.length; t++) {
    const k = key(r);
    widthSum += can[t].size; n++;
    if (actions[t]) {
      const ok = layers[t].get(k)!.filter(([, c]) => c === "W" || can[t + 1]?.has(c));
      // the press is forced now if waiting this tick can no longer win
      const waitOk = ok.some(([a]) => a === 0);
      if (!waitOk) {
        // and if it couldn't have come a tick earlier either (look back one tick on the route)
        const prevWaitOnly = t > 0 && !actions[t - 1];
        if (!prevWaitOnly) exact++;
        else {
          // was pressing this same boot a tick earlier also a winning move?
          const rb = replay(lv, actions.slice(0, t - 1));
          const kb = key(rb);
          const want = actions[t];
          const early = layers[t - 1].get(kb)?.some(([a, c]) => a === want && (c === "W" || can[t]?.has(c)));
          if (early) tight++; else exact++;
        }
      }
      press(r, actions[t] === 1 ? 0 : 1);
    }
    if (r.status === "play") advance(r);
  }
  return { exact, tight, width: widthSum / Math.max(1, n), winTick: actions.length };
}

function fair(lv: Level): boolean {
  for (let t = 0; t < 16; t++) for (const p of lv.start) if (lethalAt(lv, p.x, p.y, t)) return false;
  return true;
}

{
  const SEEDS = Number(process.env.SEEDS || 400), SEED0 = Number(process.env.SEED0 || 1);
  const best: { seed: number; score: number; def: LevelDef; info: string }[] = [];
  for (let s = SEED0; s < SEED0 + SEEDS; s++) {
    const def = candidate(s), lv = parseLevel(def);
    if (!fair(lv)) continue;
    const sol = solve(lv, { cooldown: 2, maxTicks: 900 });
    if (!sol) continue;
    const calm = solve(parseLevel({ ...def, sentries: [], sweeps: [] }), { cooldown: 2 });
    if (calm && replay(lv, calm.actions).status === "won") continue;
    const c3 = solve(lv, { cooldown: 3, maxTicks: 900 });
    // a very fast tapper (a press every tick, 8 a second) must not be able to outrun it all
    const fast = solve(lv, { cooldown: 1, maxTicks: 900 })!;
    if (fast.ticks < 64) continue;
    const a = analyse(lv, sol.actions, sol.ticks + 60);
    const f = analyse(lv, fast.actions, fast.ticks + 60, 1);
    const score = sol.presses + (c3 ? 0 : 15) + 4 * a.exact + 2 * a.tight + Math.round(40 / Math.max(1, a.width))
      + Math.round(sol.ticks / 16) + 3 * f.exact + f.tight + Math.round(60 / Math.max(1, f.width)) + Math.round(fast.ticks / 8);
    const info = `presses ${sol.presses}, ${(sol.ticks / 8).toFixed(1)} s, ${c3 ? "c3 ok" : "needs c2"}, exact ${a.exact}, tight ${a.tight}, width ${a.width.toFixed(1)} | fastest ${(fast.ticks / 8).toFixed(1)} s, exact ${f.exact}, width ${f.width.toFixed(1)}`;
    best.push({ seed: s, score, def: { ...def, proof: encodeProof(sol.actions) }, info });
    best.sort((p, q) => q.score - p.score); best.splice(5);
    console.log(`seed ${s}: score ${score}  ${info}`);
  }
  console.log("\nBEST");
  for (const b of best) console.log(`seed ${b.seed} score ${b.score}: ${b.info}\n${JSON.stringify(b.def)}`);
}
