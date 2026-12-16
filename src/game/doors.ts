import type { Level, Vec } from "../core/types";

// ---------------------------------------------------------------------------
// DOORS — what a dungeon room's doors, keys, gems and plates do, for a solo run (rules.ts) and
// a team's room (room.ts) alike. Pure.
//
//   - a door opens once the room's objective is met (or it was solved on an earlier visit),
//     its key is held, and its plate is down
//   - a plate is down while a boot stands on it. Alone, it stays down for the room's `hold`
//     beats after you step off, so you can run for the door. In a team it is down only while
//     someone stands on it: one holds, another goes through
//   - keys and gems are picked up by stepping on them; keys are the team's, for the whole wing
// ---------------------------------------------------------------------------

/** what a room needs to know about its doors: a solo Run and a team's Room both are one */
export interface DoorHolder {
  lv: Level;
  tick: number;
  keys: string[];
  gems: boolean[];
  solved: boolean;
  plateOn: boolean[];
  plateAt: number[];
}

/** ticks a plate stays down after the last boot left it, playing alone */
export const holdTicks = (lv: Level): number => (lv.def.hold ?? 4) * lv.beat;
/** a fresh room's plates: never stood on */
export const newPlates = (lv: Level): { plateOn: boolean[]; plateAt: number[] } => ({ plateOn: lv.plates.map(() => false), plateAt: lv.plates.map(() => -1e9) });

/** whether plate `i` is holding its doors open now: stood on, or (alone) within its hold */
export function plateDown(h: DoorHolder, i: number, team: boolean): boolean {
  return h.plateOn[i] || (!team && h.tick - h.plateAt[i] <= holdTicks(h.lv));
}
/** how much of a solo plate's hold is left, 1 → 0 (for drawing its countdown) */
export function plateLeft(h: DoorHolder, i: number): number {
  return Math.max(0, 1 - (h.tick - h.plateAt[i]) / Math.max(1, holdTicks(h.lv)));
}

/** door `i` can be gone through now. `met`: the room's objective is met */
export function doorIsOpen(h: DoorHolder, i: number, met: boolean, team: boolean): boolean {
  const d = h.lv.doors[i];
  if (!met && !h.solved) return false;
  if (d.lock && !h.keys.includes(d.lock)) return false;
  if (d.plate && !plateDown(h, h.lv.plates.findIndex(p => p.id === d.plate), team)) return false;
  return true;
}

/** the keys, gems and plates under these boots, after a move or a tick */
export function stepOnFinds(h: DoorHolder, boots: readonly Vec[]): void {
  const lv = h.lv;
  for (const b of boots) {
    for (const k of lv.keys) if (k.x === b.x && k.y === b.y && !h.keys.includes(k.id)) h.keys.push(k.id);
    lv.gems.forEach((g, i) => { if (g.x === b.x && g.y === b.y) h.gems[i] = true; });
  }
  lv.plates.forEach((p, i) => {
    h.plateOn[i] = boots.some(b => b.x === p.x && b.y === p.y);
    if (h.plateOn[i]) h.plateAt[i] = h.tick;
  });
}

/** the first open door one of these boots stands on, or -1 */
export function doorUnder(h: DoorHolder, boots: readonly Vec[], met: boolean, team: boolean): number {
  return h.lv.doors.findIndex((d, i) => boots.some(p => p.x === d.x && p.y === d.y) && doorIsOpen(h, i, met, team));
}
