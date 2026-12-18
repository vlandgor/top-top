import type { LevelDef, Mode } from "../core/types";
import { COLLECT_ROOMS } from "./rooms-collect";
import { SURVIVAL_ROOMS } from "./rooms-survival";
import { PICKED } from "./rooms-picked";
import { PROOFS } from "./rooms-proofs";
import { DESTINATION } from "./destination";
import { SEQUENCE } from "./sequence";
import { WAVES } from "./waves";

// ---------------------------------------------------------------------------
// ROOMS — the single rooms: 10 per mode, each played alone or by a group of 2-4 (the room
// adapts: more lights, more shared lives). Alone, a room plays with the solo rules (session.ts);
// a group plays it with the co-op rules (game/room.ts). Collect All and Survival: room 1 is
// handmade here, rooms 2-10 are made by tools/gen-rooms.ts (rooms-collect.ts,
// rooms-survival.ts). Destination, Sequence and Waves: 10 of the mode's solo levels, picked by
// tools/pick-rooms.ts (rooms-picked.ts), with starts added for a group. A room lists one start per player ("ax,ay bx,by", left boot first)
// instead of putting A / B on the map; with fewer players the first starts are used. `more`
// adds lights for a 3rd and 4th player. There's no proof: tests/room.test.ts proves a room
// by having bot teams clear it at every player count and skill.
// ---------------------------------------------------------------------------

const HANDMADE: LevelDef[] = [
  {
    id: "room-c1",
    name: "Light Hunt",
    mode: "collect",
    beat: 4,
    lives: 5,
    limit: 120,                                  // 60 s at 120 bpm
    hint: "Pick up every light as a team. Any player's pickup counts",
    map: [
      "o....o....o",
      "..o.....o..",
      "...........",
      "o....o....o",
      "...........",
      "..o.....o..",
      "o....o....o",
    ],
    more: ["3,0 7,6 5,2", "7,0 3,6 5,4"],
    starts: ["1,2 2,2", "8,2 9,2", "1,4 2,4", "8,4 9,4"],
    sentries: [
      { path: "1,3 9,3", pingpong: true },
      { path: "5,0 5,6", pingpong: true, phase: 3 },
    ],
  },
  {
    id: "room-r1",
    name: "Hot Floor",
    mode: "survival",
    beat: 4,
    lives: 5,
    survive: 88,                                 // 44 s at 120 bpm: ends just before the next pulse
    hint: "Stay alive together until the clock runs out. Every fall costs a shared life",
    map: [
      "...........",
      "...........",
      "...........",
      "...........",
      "...........",
      "...........",
      "...........",
    ],
    starts: ["1,2 2,2", "8,2 9,2", "1,4 2,4", "8,4 9,4"],
    sentries: [
      { path: "0,3 10,3", pingpong: true },
      { path: "5,0 5,6", pingpong: true, phase: 3 },
    ],
    sweeps: [
      // pulses: the safe columns swap between the sides and the middle
      { dir: "all", start: 10, every: 16, warn: 4, gaps: [[1, 2, 8, 9], [3, 4, 6, 7]] },
      // from halfway, a wave down the board with two safe columns that move each pass
      { dir: "down", start: 46, every: 16, warn: 4, gaps: [2, 8], gapShift: 1 },
    ],
  },
];

/** a solo level as a room: its A / B become the first start, the others follow */
export function fromLevel(def: LevelDef, more: string[]): LevelDef {
  let a = "", b = "";
  def.map.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === "A") a = `${x},${y}`; if (ch === "B") b = `${x},${y}`; }));
  if (!a || !b) throw new Error(`${def.id}: a level made into a room needs A and B`);
  return { ...def, map: def.map.map(r => r.replace(/[AB]/g, ".")), starts: [`${a} ${b}`, ...more] };
}
const SOLO: LevelDef[] = [...DESTINATION, ...SEQUENCE, ...WAVES];
const picked = (m: "destination" | "sequence" | "waves"): LevelDef[] =>
  (PICKED[m] || []).map(p => fromLevel(SOLO.find(l => l.id === p.id)!, p.starts));

/** every room, mode by mode in the modes' order */
const GENERATED: LevelDef[] = [...COLLECT_ROOMS, ...SURVIVAL_ROOMS];
const made = (m: Mode) => { const first = HANDMADE.find(r => r.mode === m)!; return [first, ...GENERATED.filter(r => r.mode === m)]; };
/** every room carries a proof that it can be won alone: its level's, or one from rooms-proofs.ts */
export const ROOMS: LevelDef[] = [...picked("destination"), ...made("collect"), ...picked("sequence"), ...made("survival"), ...picked("waves")]
  .map(r => r.proof || !PROOFS[r.id] ? r : { ...r, proof: PROOFS[r.id] });

export function roomById(id: string): LevelDef | undefined { return ROOMS.find(r => r.id === id); }
export function roomsOf(mode: Mode): LevelDef[] { return ROOMS.filter(r => r.mode === mode); }
/** room 10 of each mode is its boss: made for quick hands */
export function isBoss(def: LevelDef): boolean { const list = roomsOf(def.mode); return list.length === 10 && list[9].id === def.id; }

/** a room as played by this many players: its `more` lights added to the map */
export function forPlayers(def: LevelDef, players: number): LevelDef {
  const extra = (def.more || []).slice(0, Math.max(0, players - 2)).join(" ").trim();
  if (!extra) return def;
  const map = def.map.map(r => [...r]);
  for (const p of extra.split(/\s+/)) {
    const [x, y] = p.split(",").map(Number);
    if (map[y]?.[x] !== ".") throw new Error(`${def.id}: extra light ${p} isn't on an empty tile`);
    map[y][x] = "o";
  }
  return { ...def, map: map.map(r => r.join("")) };
}
