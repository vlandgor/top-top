import { advance, newRun, press } from "../../src/game/rules";
import type { Level, Run } from "../../src/core/types";

/**
 * How much room a player has: every state (both boots, time since the last press) that is alive
 * at a tick AND can still last to the end, counted per tick at a pace of `cooldown`. The narrowest
 * tick is the level's bottleneck: 1 means one exact path; dozens means plenty of ways through.
 */
export function room(L: Level, ticks: number, cooldown: number){
  const clone = (r: Run): Run => ({ ...r, boots: [{ ...r.boots[0] }, { ...r.boots[1] }], taken: r.taken.slice() });
  const key = (r: Run) => `${r.boots[0].x},${r.boots[0].y},${r.boots[1].x},${r.boots[1].y},${Math.min(r.tick - r.lastMoveTick, cooldown)},${r.got}`;
  const layers: Map<string, { r: Run; next: Set<string> }>[] = [];
  let layer = new Map([[key(newRun(L)), { r: newRun(L), next: new Set<string>() }]]);
  for (let t = 0; t < ticks; t++) {
    layers.push(layer);
    const nxt = new Map<string, { r: Run; next: Set<string> }>();
    for (const n of layer.values()) for (const act of [0, 1, 2]) {
      if (act && n.r.lastMoveTick >= 0 && n.r.tick - n.r.lastMoveTick < cooldown) continue;
      const r = clone(n.r);
      if (act) press(r, act === 1 ? 0 : 1);
      if (r.status === "play") advance(r);
      if (r.status === "dead") continue;
      const k = key(r); n.next.add(k);
      if (!nxt.has(k)) nxt.set(k, { r, next: new Set() });
    }
    layer = nxt;
  }
  // backwards: keep only states with a way to the end
  let good = new Set(layer.keys());
  const widths: number[] = [];
  for (let t = layers.length - 1; t >= 0; t--) {
    const g = new Set<string>();
    for (const [k, n] of layers[t]) if ([...n.next].some(x => good.has(x))) g.add(k);
    widths.push(g.size); good = g;
  }
  widths.reverse();
  const tail = widths.slice(4 * L.beat);           // past the opening beats
  return { min: tail.length ? Math.min(...tail) : 0, avg: tail.length ? tail.reduce((a, b) => a + b, 0) / tail.length : 0 };
}
