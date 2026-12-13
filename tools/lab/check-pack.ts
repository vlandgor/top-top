// Checks a lab pack (the Backup text format: ## library, ## level …) with the game's solver and
// prints how hard each level is, so a set of levels can be tuned to a curve.
//   npx vite-node tools/lab/check-pack.ts tools/lab/packs/survival.txt
//
// 500 / 375 / 250: can it be beaten with a press at most every 500 / 375 / 250 ms
// presses:          the fewest presses it needs at 250 ms
// room min / avg:   how many ways through there are at 375 ms, at the narrowest moment and on
//                   average (room.ts). The narrowest moment is the best single measure of how hard
//                   a level feels: 1 means one exact path
// danger:           how much of the board is deadly, on average and at the worst beat
import { readFileSync } from "node:fs";
import { parseLevel } from "../../src/levels/parse";
import { solve } from "../../src/game/solver";
import { lethalAt } from "../../src/game/hazards";
import { room } from "./room";
import { readPack, toLevelDef } from "./script";

const file = process.argv[2];
const { lib, levels } = readPack(readFileSync(file, "utf8"));
console.log("  #  name                  board beat  len | 500 375 250 | presses | room min/avg | danger avg/peak");
levels.forEach(({ lv, problems }, i) => {
  if (problems.length) console.log(`  ${i + 1}: PROBLEMS ${problems.map(p => `line ${p.line}: ${p.msg}`).join("; ")}`);
  const L = parseLevel(toLevelDef(lv, lib));
  const max = lv.survive * lv.beat + 2;
  const at = (cd: number) => solve(L, { cooldown: cd, maxTicks: max });
  const s4 = at(4), s3 = at(3), s2 = at(2);
  let sum = 0, peak = 0;
  for (let b = 0; b < lv.survive; b++) {
    let k = 0;
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (lethalAt(L, x, y, b * L.beat)) k++;
    const d = k / (L.w * L.h); sum += d; peak = Math.max(peak, d);
  }
  const mark = (s: unknown) => (s ? " ✓ " : " · ");
  const rm = room(L, lv.survive * lv.beat, 3);
  console.log(`${String(i + 1).padStart(3)}  ${lv.name.padEnd(20).slice(0, 20)}  ${`${lv.w}x${lv.h}`.padStart(5)} ${String(lv.beat).padStart(4)} ${String(lv.survive).padStart(4)} |${mark(s4)}${mark(s3)}${mark(s2)}| ${String(s2?.presses ?? "-").padStart(7)} | ${String(rm.min).padStart(5)} ${rm.avg.toFixed(0).padStart(5)}  | ${(sum / lv.survive * 100).toFixed(0).padStart(4)}% ${(peak * 100).toFixed(0).padStart(4)}%`);
});
