import type { LevelDef, Run, Vec } from "../core/types";
import { parseLevel } from "../levels/parse";

// ---------------------------------------------------------------------------
// WING — a part of the Dungeon (docs/dungeon-design.md): rooms joined by doors, played in one
// sitting. Each room is an ordinary board with the ordinary rules; this file only knows the
// map between them. Pure (no DOM, no save), so the tests and tools run it too.
//
//   - You start in the wing's first room and leave a room through an open door. The door's
//     twin on the far side (the door there that leads back) says where you stand on arrival.
//   - Every door is a checkpoint: a hit starts the room you are in over, from where you came in.
//   - Keys are kept for the whole wing the moment they are picked up, and open locked doors in
//     any room. Gems are the optional rewards, counted once each.
//   - The wing is cleared by a door to "end", in the boss room.
// ---------------------------------------------------------------------------

export interface WingDef {
  id: string;
  /** in English; other languages name it by id, like a level (i18n names) */
  name: string;
  /** the room the wing starts in; its map has the A and B */
  start: string;
  rooms: LevelDef[];
}

/** where a player is in a wing: kept in the save, so a wing goes on where it was left */
export interface WingState {
  /** the room you are in, and the room you came from (null: the wing's start) */
  room: string;
  from: string | null;
  keys: string[];
  /** gems found, as "room/index" */
  gems: string[];
  /** every room you have been in, for the map, and the rooms whose objective you've met */
  seen: string[];
  solved: string[];
  cleared: boolean;
}

/** the end of a wing: a door to here clears it */
export const END = "end";

export const roomOf = (w: WingDef, id: string): LevelDef => {
  const r = w.rooms.find(x => x.id === id);
  if (!r) throw new Error(`wing ${w.id}: no room "${id}"`);
  return r;
};

export function newWing(w: WingDef): WingState {
  return { room: w.start, from: null, keys: [], gems: [], seen: [w.start], solved: [], cleared: false };
}

/** where you stand on entering the room you are in: at the door back to where you came from */
export function arrival(w: WingDef, st: WingState): readonly [Vec, Vec] {
  const lv = parseLevel(roomOf(w, st.room));
  const back = st.from ? lv.doors.find(d => d.to === st.from && d.start) : null;
  return back ? back.start! : lv.start;
}

/** a room you have just left by a door: what it gave you, and the next room (or the end) */
export function leaveRoom(st: WingState, r: Run): WingState {
  if (r.exit < 0) return st;
  const door = r.lv.doors[r.exit];
  const gems = st.gems.slice();
  r.gems.forEach((got, i) => { const k = `${st.room}/${i}`; if (got && !gems.includes(k)) gems.push(k); });
  const keys = [...new Set([...st.keys, ...r.keys])];
  const solved = st.solved.includes(st.room) ? st.solved : [...st.solved, st.room];
  if (door.to === END) return { ...st, keys, gems, solved, cleared: true };
  return { room: door.to, from: st.room, keys, gems, solved, seen: st.seen.includes(door.to) ? st.seen : [...st.seen, door.to], cleared: false };
}

/** a hit: keys and gems picked up in the room before it are kept (you found them) */
export function keepFinds(st: WingState, r: Run): WingState {
  const gems = st.gems.slice();
  r.gems.forEach((got, i) => { const k = `${st.room}/${i}`; if (got && !gems.includes(k)) gems.push(k); });
  return { ...st, keys: [...new Set([...st.keys, ...r.keys])], gems };
}

/** how many gems a wing hides, and how many of a room's are found */
export const gemsIn = (w: WingDef): number => w.rooms.reduce((n, r) => n + (r.gems?.length || 0), 0);
export const gemFound = (st: WingState, room: string, i: number): boolean => st.gems.includes(`${room}/${i}`);

/**
 * The checks a wing must pass before it ships (tests/wing.test.ts runs them, with the solver
 * proving each door can be reached): every door leads to a room of the wing or to the end; a
 * door you can arrive through has a start; every lock has its key somewhere; the end can be
 * reached from the start.
 */
export function checkWing(w: WingDef): string[] {
  const bad: string[] = [];
  const ids = new Set(w.rooms.map(r => r.id));
  if (!ids.has(w.start)) bad.push(`start room "${w.start}" is missing`);
  const keys = new Set(w.rooms.flatMap(r => (r.keys || []).map(k => k.trim().split(/\s+/)[1])));
  let ends = 0;
  for (const r of w.rooms) {
    try { parseLevel(r); } catch (e) { bad.push(String((e as Error).message)); continue; }
    for (const d of r.doors || []) {
      if (d.to === END) { ends++; continue; }
      if (!ids.has(d.to)) { bad.push(`${r.id}: door to unknown room "${d.to}"`); continue; }
      // arriving: the room on the far side needs a door back to here with a start
      const there = roomOf(w, d.to);
      if (!(there.doors || []).some(b => b.to === r.id && b.start)) bad.push(`${r.id} → ${d.to}: ${d.to} has no door back with a start`);
      if (d.lock && !keys.has(d.lock)) bad.push(`${r.id}: lock "${d.lock}" has no key in the wing`);
    }
  }
  if (!ends) bad.push("no door to the end");
  return bad;
}
