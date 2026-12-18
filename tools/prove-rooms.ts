// PROVE ROOMS: every room must be clearable alone (a group of one plays it with the solo rules).
//   npm run prove-rooms
// The rooms taken from solo levels carry their level's proof. For the others (Collect All and
// Survival, made for teams), a bot plays the room alone with no falls allowed, and its presses
// are replayed through the solo rules: the input that wins is the room's proof, kept in
// src/levels/rooms-proofs.ts and replayed by tests/levels.test.ts like a level's.
import { writeFileSync } from "node:fs";
import { ROOMS } from "../src/levels/rooms";
import { PROOFS } from "../src/levels/rooms-proofs";
import { parseLevel } from "../src/levels/parse";
import { advanceRoom, newRoom, pressPair, type Room } from "../src/game/room";
import { Bot, rng, SKILLS, type Action, type Skill } from "../src/game/bot";
import type { Level } from "../src/core/types";
import { encodeProof, replay } from "../src/game/solver";

const QUICK: Skill = { pace: 2, react: 1, slip: 0 };
const out: Record<string, string> = { ...PROOFS };
let missing = 0;
for (const def of ROOMS) {
  if (def.proof) continue;
  const lv0 = parseLevel(def);
  if (out[def.id] && replay(lv0, decode(out[def.id])).status === "won") { console.log(`${def.id} kept`); continue; }
  // one life, no clock: a fall ends the try, as it does alone
  const lv = parseLevel({ ...def, lives: 1, limit: 0 });
  // a Pro bot first (a press every 375 ms at best), then one at the pace solo levels are proved at (250 ms)
  const found = search(lv, lv0, SKILLS.hard) || search(lv, lv0, QUICK);
  console.log(`${def.id} ${def.name}: ${found ? "proved" : "NOT PROVED"}`);
  if (found) out[def.id] = found; else missing++;
}
/**
 * A Pro bot plays the room alone. When it falls, the run goes back a little (further each time it
 * falls near the same place), the bot hesitates a few ticks and plans again. Returns the proof.
 */
function search(lv: Level, solo: Level, skill: Skill): string {
  const rand = rng(7);
  const r0 = newRoom(lv, 1);
  const snaps: Room[] = [copy(r0)], acts: Action[] = [];
  let r = r0, bot = new Bot(0, skill, 1), hold = 0, budget = 400000, falls = 0;
  while (budget-- > 0) {
    if (r.status === "won") { const p = encodeProof(acts); return replay(solo, acts).status === "won" ? p : ""; }
    if (r.status === "lost" || r.tick > 8 * 300) {
      falls++;
      const back = Math.min(acts.length, 4 + Math.floor(rand() * Math.min(80, 8 + falls)));
      acts.length -= back; snaps.length = acts.length + 1;
      r = copy(snaps[snaps.length - 1]);
      bot = new Bot(0, skill, falls); hold = 1 + Math.floor(rand() * 5);
      continue;
    }
    let a = bot.act(r, [bot]);
    if (hold > 0) { hold--; a = 0; }
    acts.push(a && pressPair(r, 0, a === 1 ? 0 : 1) ? a : 0);
    advanceRoom(r);
    snaps.push(copy(r));
  }
  return "";
}
function copy(r: Room): Room {
  return { ...r, taken: r.taken.slice(), keys: r.keys.slice(), gems: r.gems.slice(), plateOn: r.plateOn.slice(), plateAt: r.plateAt.slice(),
    pairs: r.pairs.map(p => ({ ...p, boots: [{ ...p.boots[0] }, { ...p.boots[1] }], start: p.start, last: p.last && { ...p.last }, diedAt: p.diedAt && [{ ...p.diedAt[0] }, { ...p.diedAt[1] }] })) };
}
function decode(p: string): Action[] {
  const o: Action[] = [];
  for (const m of p.matchAll(/(\d+)|L|R/g)) { if (m[1]) for (let i = 0; i < +m[1]; i++) o.push(0); else o.push(m[0] === "L" ? 1 : 2); }
  return o;
}
writeFileSync(new URL("../src/levels/rooms-proofs.ts", import.meta.url), `// A winning input for every room made for teams, played alone with the solo rules (the format of
// LevelDef.proof). Written by tools/prove-rooms.ts (npm run prove-rooms); tests/levels.test.ts
// replays each one.
export const PROOFS: Record<string, string> = {
${Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}
};
`);
if (missing) { console.log(`${missing} rooms not proved`); process.exit(1); }
