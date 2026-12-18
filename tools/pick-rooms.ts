// PICK ROOMS: the 10 rooms of Destination, Sequence and Waves, taken from each mode's 30 solo levels.
//   npm run pick-rooms                 every mode
//   npm run pick-rooms destination     one mode
//
// For every level it writes the starts a group needs: the level's own A / B first (so a group of
// one plays the level exactly as it is, and its proof still holds), then three more pairs on
// empty floor that nothing reaches for the first 4 s. Destination's extra starts are as far from the
// goal as the first, so no pair gets a shorter walk. A level is kept only when bot teams of 2-4
// clear it: Regular and Pro teams every run, Rookie teams at least half (as tests/room.test.ts
// asks of every room). Rooms 1-9 are picked from those along the mode's curve: its first level,
// its last clearable one, and the rest evenly between. Room 10 is the boss: the hardest level
// after them that Pro teams still clear every run (bots press every 375 ms at best, so the
// hardest levels, made for a press every 250 ms, are out of their reach). Writes src/levels/rooms-picked.ts.
import { writeFileSync } from "node:fs";
import type { LevelDef, Mode, Vec } from "../src/core/types";
import { levelsOf } from "../src/levels/levels";
import { parseLevel } from "../src/levels/parse";
import { lethalAt } from "../src/game/hazards";
import { advanceRoom, newRoom } from "../src/game/room";
import { Bot, botsAct, SKILLS, type SkillId } from "../src/game/bot";
import { PICKED as OLD } from "../src/levels/rooms-picked";
import { fromLevel } from "../src/levels/rooms";

const MODES: Mode[] = ["destination", "sequence", "waves"];
const only = process.argv[2] as Mode | undefined;
const SAFE_TICKS = 32;              // 4 s at any beat: nothing reaches a new start before then
const MAX_TICKS = 8 * 240;          // a run that takes 4 minutes is stuck

const cheb = (a: Vec, b: Vec) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** three more starts for a level, after its own A / B */
export function extraStarts(def: LevelDef): string[] {
  const lv = parseLevel(def), [a0, b0] = lv.start;
  const busy = new Set<string>([`${a0.x},${a0.y}`, `${b0.x},${b0.y}`]);
  const floor = (x: number, y: number) => def.map[y]?.[x] === "." && !busy.has(`${x},${y}`)
    && Array.from({ length: SAFE_TICKS }, (_, t) => t).every(t => !lethalAt(lv, x, y, t));
  const cands: [Vec, Vec][] = [];
  for (let y = 0; y < lv.h; y++) for (let x = 0; x + 1 < lv.w; x++) if (floor(x, y) && floor(x + 1, y)) cands.push([{ x, y }, { x: x + 1, y }]);
  const chosen: [Vec, Vec][] = [lv.start];
  const goalD = (p: [Vec, Vec]) => lv.goal ? Math.min(cheb(p[0], lv.goal), cheb(p[1], lv.goal)) : 0;
  const d0 = goalD(lv.start);
  while (chosen.length < 4) {
    const free = cands.filter(c => chosen.every(o => Math.min(...c.flatMap(p => o.map(q => cheb(p, q)))) >= 1));
    if (!free.length) throw new Error(`${def.id}: no room for 4 starts`);
    // Destination: the same walk to the goal first; then spread out, but not too far from the first pair
    const score = (c: [Vec, Vec]) => (lv.goal ? -4 * Math.abs(goalD(c) - d0) : 0)
      + Math.min(3, Math.min(...chosen.map(o => cheb(c[0], o[0])))) - 0.15 * cheb(c[0], lv.start[0]);
    const best = free.reduce((m, c) => (score(c) > score(m) ? c : m));
    chosen.push(best);
    for (const p of best) busy.add(`${p.x},${p.y}`);
  }
  return chosen.slice(1).map(([a, b]) => `${a.x},${a.y} ${b.x},${b.y}`);
}

/** how often bot teams clear the room: [players, skill] -> wins out of runs */
function trial(def: LevelDef): { ok: boolean; pro: boolean; note: string } {
  const runs: string[] = [];
  let ok = true, pro = true;
  for (const sk of ["hard", "normal", "easy"] as SkillId[]) for (let n = 2; n <= 4; n++) {
    if (sk !== "hard" && !pro) break;
    let wins = 0; const seeds = 4;          // the same runs as tests/room.test.ts
    for (let seed = 1; seed <= seeds; seed++) {
      const lv = parseLevel(def), r = newRoom(lv, n);
      const bots = Array.from({ length: n }, (_, i) => new Bot(i, SKILLS[sk], seed * 100 + i));
      while (r.status === "play" && r.tick < MAX_TICKS) { botsAct(r, bots); advanceRoom(r); }
      if (r.status === "won") wins++;
    }
    runs.push(`${n}${sk[0]}:${wins}`);
    if (sk === "hard" && wins < seeds) pro = false;
    if (sk === "easy" ? wins * 2 < seeds : wins < seeds) ok = false;
    if (!ok && sk !== "hard") break;
  }
  return { ok: ok && pro, pro, note: runs.join(" ") };
}

const out: Record<string, { id: string; starts: string[] }[]> = { ...OLD } as never;
for (const mode of MODES.filter(m => !only || m === only)) {
  const levels = levelsOf(mode), pass: number[] = [], proOnly: number[] = [], starts = new Map<string, string[]>();
  levels.forEach((def, i) => {
    const t = Date.now();
    try {
      const st = extraStarts(def); starts.set(def.id, st);
      const room = fromLevel(def, st), res = trial(room);
      console.log(`${def.id.padEnd(4)} ${def.name.padEnd(18)} ${res.ok ? "ok  " : res.pro ? "pro " : "NO  "} ${res.note}  (${Date.now() - t} ms)`);
      if (res.ok) pass.push(i); else if (res.pro) proOnly.push(i);
    } catch (e) { console.log(`${def.id} skipped: ${(e as Error).message}`); }
  });
  // the boss: the hardest level Pro teams clear, after rooms 1-9; failing that, the last clearable one
  const boss = [...proOnly, ...pass].filter(i => i > pass[8]).sort((a, b) => b - a)[0] ?? pass[pass.length - 1];
  const nine = pass.filter(i => i < boss);
  if (nine.length < 9) throw new Error(`${mode}: only ${nine.length} levels clearable by teams before the boss`);
  // rooms 1-9: the first, the last clearable before the boss, and the rest evenly between
  const lo = nine[0], hi = nine[nine.length - 1], picked: number[] = [];
  for (let k = 0; k < 9; k++) {
    const want = lo + (hi - lo) * k / 8;
    const left = nine.filter(i => !picked.length || i > picked[picked.length - 1]);
    const usable = left.slice(0, left.length - (9 - k - 1));   // keep enough after it for the rest
    picked.push(usable.reduce((m, i) => (Math.abs(i - want) < Math.abs(m - want) ? i : m)));
  }
  picked.push(boss);
  out[mode] = picked.map(i => ({ id: levels[i].id, starts: starts.get(levels[i].id)! }));
  console.log(`${mode}: ${picked.map(i => levels[i].id).join(" ")}`);
}

const body = Object.entries(out).map(([m, list]) => `  ${m}: [\n${list.map(r => `    { id: ${JSON.stringify(r.id)}, starts: ${JSON.stringify(r.starts)} },`).join("\n")}\n  ],`).join("\n");
writeFileSync(new URL("../src/levels/rooms-picked.ts", import.meta.url), `// The rooms of Destination, Sequence and Waves: 10 of each mode's solo levels, with a start for
// every player of a group (the level's own A / B first). Written by tools/pick-rooms.ts (npm run
// pick-rooms); the level itself lives in its mode's file, so a change there changes the room too.
export const PICKED: Partial<Record<"destination" | "sequence" | "waves", { id: string; starts: string[] }[]>> = {
${body}
};
`);
