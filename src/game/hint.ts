import type { Boot, Run, Vec } from "../core/types";
import { doorOpen, nextTileOf, objectiveMet } from "./rules";

// ---------------------------------------------------------------------------
// HINT — which button to press next, for the first launch's safe rooms: the shortest way from
// where the boots are to the nearest light, or to an open door once every light is found. It
// knows nothing of hazards, so it is only asked where there are none. Pure.
// ---------------------------------------------------------------------------

/** the next press on the shortest way; -1 if there is none */
export function pressToward(r: Run): Boot | -1 {
  const lv = r.lv, want = new Set<number>(), at = (p: Vec) => p.y * lv.w + p.x;
  if (objectiveMet(r)) lv.doors.forEach((d, i) => { if (doorOpen(r, i)) want.add(at(d)); });
  else lv.items.forEach((it, i) => { if (!r.taken[i]) want.add(at(it)); });
  // the button pressed last comes first, so of two equal ways the hint doesn't change its mind
  const order: Boot[] = r.last?.boot === 0 ? [0, 1] : [1, 0];
  let layer: { b: [Vec, Vec]; first: Boot | -1 }[] = [{ b: [r.boots[0], r.boots[1]], first: -1 }];
  const seen = new Set<number>([at(r.boots[0]) * lv.w * lv.h + at(r.boots[1])]);
  while (layer.length) {
    const next: typeof layer = [];
    for (const n of layer) for (const who of order) {
      const p = nextTileOf(lv, n.b, who), b: [Vec, Vec] = [n.b[0], n.b[1]];
      b[who] = { x: p.x, y: p.y };
      const first = n.first < 0 ? who : n.first;
      if (want.has(at(p))) return first;
      const k = at(b[0]) * lv.w * lv.h + at(b[1]);
      if (!seen.has(k)) { seen.add(k); next.push({ b, first }); }
    }
    layer = next;
  }
  return -1;
}

/** the same button again, if pressing it over and over reaches a light still to find: a turn in place */
export function turnToward(r: Run): Boot | -1 {
  const who: Boot = r.last?.boot ?? 1, b: [Vec, Vec] = [r.boots[0], r.boots[1]];
  for (let i = 0; i < 8; i++) {
    const p = nextTileOf(r.lv, b, who);
    b[who] = { x: p.x, y: p.y };
    if (r.lv.items.some((it, k) => !r.taken[k] && it.x === p.x && it.y === p.y)) return who;
  }
  return -1;
}
