// SPRITES — things that look the same frame after frame, drawn once and then stamped. Glows are
// the reason: a canvas shadow is blurred again every time it is drawn, which is the slowest
// thing a phone does here. Each sprite is drawn at the screen's own resolution, so a stamp
// looks the same as the real thing.
//
// A key must name everything the picture depends on. Animate a stamp with globalAlpha or its
// size; if a glow's colour itself pulses, round it to a few steps first (`steps`), or every
// frame makes a new sprite.
export interface Sprite { cv: HTMLCanvasElement; w: number; h: number }

/** at most this many pixels are kept (4 bytes each: about 32 MB); past it the oldest go */
const BUDGET = 8_000_000;
const kept = new Map<string, Sprite>();
let used = 0;

/** the picture for `key`, `w` x `h` CSS pixels at `k` device pixels each; painted if it's new */
export function sprite(key: string, w: number, h: number, k: number, paint: (c: CanvasRenderingContext2D) => void): Sprite {
  const old = kept.get(key);
  if (old) return old;
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(w * k); cv.height = Math.ceil(h * k);
  const c = cv.getContext("2d")!;
  c.setTransform(k, 0, 0, k, 0, 0);
  paint(c);
  const s = { cv, w: cv.width / k, h: cv.height / k };
  kept.set(key, s); used += cv.width * cv.height;
  for (const [id, o] of kept) {
    if (used <= BUDGET || id === key) break;
    kept.delete(id); used -= o.cv.width * o.cv.height;
  }
  return s;
}

/** 0..1 rounded to eight steps, for a glow whose strength is animated */
export const steps = (v: number): number => Math.round(v * 8) / 8;
