// Tries variants of one level of a pack and prints how much room each leaves (see check-pack.ts).
//   npx vite-node tools/lab/try-variants.ts <pack> "<level name>" "<text to replace>" "<variant>" ["<variant>" …]
import { readFileSync } from "node:fs";
import { parseLevel } from "../../src/levels/parse";
import { solve } from "../../src/game/solver";
import { parseLevelScript, parseLibrary, toLevelDef } from "./script";
import { room } from "./room";

const [file, name, old, ...vars] = process.argv.slice(2);
const text = readFileSync(file, "utf8");
const blocks = text.split(/^## /m).slice(1);
const lib = parseLibrary((blocks.find(b => b.startsWith("library")) || "library\n").replace(/^library\n/, "")).lib;
const block = blocks.find(b => b.startsWith("level") && b.includes(`name ${name}\n`))!.replace(/^level\n/, "");
for (const v of vars) {
  const lv = parseLevelScript(block.replace(old, v), lib).lv;
  const L = parseLevel(toLevelDef(lv, lib)), max = lv.survive * lv.beat + 2;
  const ok = [4, 3, 2].map(cd => solve(L, { cooldown: cd, maxTicks: max }) ? "✓" : "·").join(" ");
  const r = room(L, lv.survive * lv.beat, 3);
  console.log(`${ok}  room ${String(r.min).padStart(4)} ${r.avg.toFixed(0).padStart(5)}   ${v.replace(/\n/g, " / ")}`);
}
