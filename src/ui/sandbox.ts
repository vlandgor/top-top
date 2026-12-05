import type { Boot, LevelDef, Run, SentryDef, SweepDef, SweepDir } from "../core/types";
import { sfx } from "../audio/audio";
import { advance, newRun, press } from "../game/rules";
import { beatOf } from "../game/hazards";
import { TICK_MS } from "../game/session";
import { parseLevel } from "../levels/parse";
import { drawDemo } from "../render/draw";
import { $, screenOn, show } from "./menus";

// ---------------------------------------------------------------------------
// EVENT SANDBOX — dev builds only (Settings → Developer). A board to try the grid events on
// before they go into levels: pick an event from the catalogue, change its settings with the
// steppers and watch it (and walk in it) at once. Events stack as layers, so combinations can
// be tried too. Each kind of event can be rated Keep / Maybe / Drop, and Export copies the
// setup and the ratings as JSON, ready to turn into levels.
//
// Everything here runs through the real rules (game/hazards.ts): what works here works in a
// level, and the solver can check it. English only, like the rest of the dev tools.
// ---------------------------------------------------------------------------

interface Param { k: string; label: string; min: number; max: number; step: number }
interface Kind {
  id: string; name: string; about: string;
  /** a grid-wide sweep, or a sentry walking a path */
  sweep?: SweepDir; sentry?: "row" | "column" | "loop" | "diagonal";
  params: Param[]; defaults: Record<string, number>;
}
interface Layer { kind: string; on: boolean; p: Record<string, number> }
type Rating = "keep" | "maybe" | "drop";
interface Setup { w: number; h: number; beat: number; god: boolean; layers: Layer[]; sel: number; ratings: Record<string, Rating> }

// ---- the catalogue -----------------------------------------------------------------------
const P = (k: string, label: string, min: number, max: number, step = 1): Param => ({ k, label, min, max, step });
const TIME = [P("start", "Start beat", 0, 24), P("every", "Every (0 once)", 0, 24), P("warn", "Warning", 0, 6), P("lethal", "Red for", 1, 6)];
const LANE = [...TIME, P("speed", "Beats / lane", 0, 2, 0.25)];
const GAPS = [P("gap", "Gap width", 0, 5), P("gapAt", "Gap at", 0, 12), P("gapMove", "Gap moves", -3, 3)];
const CENTRE = [P("cx", "Centre x (−1 mid)", -1, 10), P("cy", "Centre y (−1 mid)", -1, 6)];
const T0 = { start: 4, every: 10, warn: 3, lethal: 1, speed: 1, gap: 2, gapAt: 2, gapMove: 1, cx: -1, cy: -1 };
const sweep = (id: string, name: string, about: string, dir: SweepDir, params: Param[], defaults: Record<string, number> = {}): Kind =>
  ({ id, name, about, sweep: dir, params, defaults: { ...T0, ...defaults } });
const SENTRY = [P("at", "Row / col / inset", 0, 10), P("phase", "Phase", 0, 30), P("len", "Length", 1, 8), P("pingpong", "Back & forth", 0, 1)];
const sentry = (id: string, name: string, about: string, path: Kind["sentry"], defaults: Record<string, number> = {}): Kind =>
  ({ id, name, about, sentry: path, params: SENTRY, defaults: { at: 1, phase: 0, len: 1, pingpong: 0, ...defaults } });

const KINDS: Kind[] = [
  sweep("down", "Wave down", "A row at a time, top to bottom", "down", [...LANE, ...GAPS]),
  sweep("up", "Wave up", "A row at a time, bottom to top", "up", [...LANE, ...GAPS]),
  sweep("right", "Wave right", "A column at a time, left to right", "right", [...LANE, ...GAPS]),
  sweep("left", "Wave left", "A column at a time, right to left", "left", [...LANE, ...GAPS]),
  sweep("diag", "Waterfall", "A diagonal front from the top-left corner", "diag", [...LANE, ...GAPS]),
  sweep("antidiag", "Waterfall ↙", "A diagonal front from the top-right corner", "antidiag", [...LANE, ...GAPS]),
  sweep("all", "Pulse", "The whole board at once, but the gaps", "all", [...TIME, ...GAPS], { gap: 3 }),
  sweep("ringOut", "Ripple", "Square rings out from the centre", "ringOut", [...LANE, ...GAPS, ...CENTRE], { gap: 0 }),
  sweep("ringIn", "Closing walls", "Rings in from the edges to the centre", "ringIn", [...LANE, ...GAPS], { gap: 0 }),
  sweep("diamond", "Diamond", "Diamond rings out from the centre", "diamond", [...LANE, ...GAPS, ...CENTRE], { gap: 0 }),
  sweep("cross", "Cross", "A plus growing out along its arms", "cross", [...LANE, ...CENTRE], { gap: 0 }),
  sweep("xcross", "X", "An X growing out along its diagonals", "xcross", [...LANE, ...CENTRE], { gap: 0 }),
  sweep("spiral", "Spiral", "One tile after another, round and in", "spiral", [...LANE], { speed: 0.25, every: 0, warn: 2, lethal: 2 }),
  sweep("beam", "Beam", "A wedge turning round the centre like a clock hand", "beam", [...LANE, P("size", "Steps a turn", 4, 32, 2), ...CENTRE], { speed: 0.5, every: 8, size: 16, gap: 0 }),
  sweep("checker", "Checker", "Every other tile, then the other half", "checker", TIME, { every: 4, warn: 2 }),
  sweep("stripes", "Stripes", "Every few columns, moving over each pass", "stripes", [...TIME, P("size", "Every n columns", 2, 6)], { every: 3, warn: 2, size: 3 }),
  sweep("bars", "Bars", "Every few rows, moving down each pass", "bars", [...TIME, P("size", "Every n rows", 2, 6)], { every: 3, warn: 2, size: 3 }),
  sweep("rain", "Rain", "Random tiles each pass", "rain", [...TIME, P("density", "Share", 0.05, 0.7, 0.05), P("seed", "Pattern", 1, 99)], { every: 3, warn: 2, density: 0.2, seed: 1 }),
  sweep("bombs", "Bombs", "Random 3×3 blasts each pass", "bombs", [...TIME, P("size", "Blasts", 1, 6), P("seed", "Pattern", 1, 99)], { every: 5, warn: 3, size: 2, seed: 1 }),
  sentry("sRow", "Sentry: row", "A tile walking a row and back", "row", { at: 2 }),
  sentry("sCol", "Sentry: column", "A tile walking a column and back", "column", { at: 4 }),
  sentry("sLoop", "Sentry: loop", "A tile walking round a rectangle", "loop", { at: 1 }),
  sentry("sDiag", "Sentry: diagonal", "A tile walking a 45° line and back", "diagonal", { at: 0 }),
  sentry("snake", "Snake", "A long sentry: its tail is deadly too", "loop", { at: 1, len: 4 }),
];
const kindOf = (id: string) => KINDS.find(k => k.id === id)!;

// ---- setup, kept between visits ----------------------------------------------------------
const KEY = "topTop.sandbox";
const DEFAULT: Setup = { w: 9, h: 6, beat: 4, god: true, layers: [{ kind: "ringOut", on: true, p: { ...kindOf("ringOut").defaults } }], sel: 0, ratings: {} };
let S: Setup = load();
function load(): Setup {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && Array.isArray(s.layers)) return { ...DEFAULT, ...s, layers: s.layers.filter((l: Layer) => KINDS.some(k => k.id === l.kind)) };
  } catch { /* blocked or broken: start fresh */ }
  return structuredClone(DEFAULT);
}
function keep(){ try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* full or blocked */ } }

// ---- turning layers into a level ---------------------------------------------------------
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function sweepOf(l: Layer, k: Kind): SweepDef {
  const p = l.p, d: SweepDef = { dir: k.sweep!, start: p.start, every: p.every, warn: p.warn, lethal: p.lethal, speed: k.params.some(x => x.k === "speed") ? p.speed : 0 };
  if (p.gap > 0 && k.params.some(x => x.k === "gap")) { d.gaps = [Array.from({ length: p.gap }, (_, i) => p.gapAt + i)]; d.gapShift = p.gapMove; }
  for (const key of ["cx", "cy", "size", "density", "seed"] as const) if (p[key] !== undefined && k.params.some(x => x.k === key)) d[key] = p[key];
  return d;
}
function sentryOf(l: Layer, k: Kind, w: number, h: number): SentryDef {
  const p = l.p;
  let path: string;
  switch (k.sentry) {
    case "row": { const y = clamp(p.at, 0, h - 1); path = `0,${y} ${w - 1},${y}`; break; }
    case "column": { const x = clamp(p.at, 0, w - 1); path = `${x},0 ${x},${h - 1}`; break; }
    case "diagonal": { const x = clamp(p.at, 0, w - 2), n = Math.min(w - 1 - x, h - 1); path = `${x},0 ${x + n},${n}`; break; }
    default: {
      const i = clamp(p.at, 0, Math.floor((Math.min(w, h) - 2) / 2));
      path = `${i},${i} ${w - 1 - i},${i} ${w - 1 - i},${h - 1 - i} ${i},${h - 1 - i}`;
    }
  }
  return { path, phase: p.phase, len: p.len, pingpong: !!p.pingpong };
}
/** the board as a level: the pair at the bottom middle, no goal, every layer that is on */
export function levelOf(s: Setup = S): LevelDef {
  const rows = Array.from({ length: s.h }, () => ".".repeat(s.w).split(""));
  const ax = Math.floor(s.w / 2) - 1;
  rows[s.h - 1][ax] = "A"; rows[s.h - 1][ax + 1] = "B";
  const on = s.layers.filter(l => l.on);
  const sweeps = on.filter(l => kindOf(l.kind).sweep).map(l => sweepOf(l, kindOf(l.kind)));
  const sentries = on.filter(l => kindOf(l.kind).sentry).map(l => sentryOf(l, kindOf(l.kind), s.w, s.h));
  return { id: "sandbox", name: "Sandbox", mode: "destination", beat: s.beat, map: rows.map(r => r.join("")), sweeps, sentries };
}

// ---- the board: live, through the real rules ---------------------------------------------
let run: Run;
let t0 = 0, deadAt = 0, hits = 0, hitAt = -9, best = 0;
let queued: Boot | -1 = -1;

function rebuild(){
  try { run = newRun(parseLevel(levelOf())); }
  catch { run = newRun(parseLevel({ ...levelOf(), sweeps: [], sentries: [] })); }
  if (run.status === "dead") run.status = "play";          // standing on a hazard at the start
  t0 = performance.now() / 1000; deadAt = 0; hits = 0; hitAt = -9; queued = -1;
}

/** God mode: a hit is counted and you play on, instead of starting over */
function survive(){
  if (run.status !== "dead" || !S.god) return;
  run.status = "play";
  const now = performance.now() / 1000;
  if (now - hitAt > 0.3) { hits++; sfx("bump"); }
  hitAt = now;
}

function tap(who: Boot){
  if (!screenOn("sSbx") || run.status !== "play") return;
  if (!press(run, who)) { queued = who; return; }
  sfx(run.last?.result === "back" ? "bump" : who === 0 ? "stepL" : "stepR");
  survive();
}

export function drawSandbox(){
  if (!screenOn("sSbx")) return;
  const now = performance.now() / 1000, t = now - t0;
  if (run.status === "dead") {
    if (!deadAt) { deadAt = now; sfx("die"); best = Math.max(best, run.tick); }
    else if (now - deadAt > 0.6) rebuild();
  } else {
    const want = Math.floor((t * 1000) / TICK_MS);
    while (run.tick < want && run.status === "play") {
      advance(run); survive();
      const q = queued;
      if (q !== -1 && press(run, q)) { queued = -1; survive(); }
    }
  }
  const secs = (run.tick * TICK_MS / 1000).toFixed(1);
  $("sbxClock").textContent = `beat ${beatOf(run.lv, run.tick)} · ${secs} s` + (S.god ? ` · hits ${hits}` : best ? ` · best ${(best * TICK_MS / 1000).toFixed(1)} s` : "");
  $("sbxClock").classList.toggle("hit", now - hitAt < 0.4 || run.status === "dead");
  const cv = $<HTMLCanvasElement>("sbxCv");
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const c = cv.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawDemo(c, w, h, run, t, TICK_MS);
}

// ---- the panel ---------------------------------------------------------------------------
/** what the left panel shows: the open layer's settings, or the catalogue to add one */
let view: "layer" | "add" = "layer";
let copied = 0;

const fmt = (v: number) => Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, "");
const stepper = (id: string, label: string, v: number) =>
  `<div class="sbxp"><span>${label}</span><button data-dn="${id}">−</button><b>${fmt(v)}</b><button data-up="${id}">+</button></div>`;
const RATE: [Rating, string][] = [["keep", "Keep"], ["maybe", "Maybe"], ["drop", "Drop"]];

function render(){
  const lay = S.layers[S.sel];
  // the board and the layers
  let html = `<div class="sbxrow">${stepper("w", "W", S.w)}${stepper("h", "H", S.h)}${stepper("beat", "Ticks a beat", S.beat)}`
    + `<button class="sbxgod${S.god ? " on" : ""}" id="sbxGod">God mode</button></div>`;
  html += `<div class="sbxlayers">` + S.layers.map((l, i) =>
    `<span class="sbxchip${i === S.sel && view === "layer" ? " sel" : ""}${l.on ? "" : " off"}" data-sel="${i}"><i data-tog="${i}"></i>${kindOf(l.kind).name}<em data-del="${i}">×</em></span>`).join("")
    + `<span class="sbxchip add${view === "add" ? " sel" : ""}" id="sbxAdd">+ Add</span></div>`;
  if (view === "add" || !lay) {
    html += `<div class="sbxcat">` + KINDS.map(k => {
      const r = S.ratings[k.id];
      return `<button data-add="${k.id}"${r ? ` class="r-${r}"` : ""}><b>${k.name}</b><small>${k.about}</small></button>`;
    }).join("") + `</div>`;
  } else {
    const k = kindOf(lay.kind);
    html += `<div class="sbxhead"><b>${k.name}</b><small>${k.about}</small><span class="sbxrate">`
      + RATE.map(([r, n]) => `<button data-rate="${r}" class="${S.ratings[k.id] === r ? "on r-" + r : ""}">${n}</button>`).join("") + `</span></div>`;
    html += `<div class="sbxparams">` + k.params.map(p => stepper("p." + p.k, p.label, lay.p[p.k] ?? k.defaults[p.k] ?? 0)).join("") + `</div>`;
  }
  $("sbxPanel").innerHTML = html;
  $("sbxExport").textContent = copied && performance.now() - copied < 1500 ? "Copied" : "Export";
  wire();
}

function changed(){ keep(); rebuild(); render(); }

function bump(id: string, dir: 1 | -1){
  if (id.startsWith("p.")) {
    const lay = S.layers[S.sel], k = kindOf(lay.kind), p = k.params.find(x => x.k === id.slice(2))!;
    const v = (lay.p[p.k] ?? k.defaults[p.k] ?? 0) + dir * p.step;
    lay.p[p.k] = Math.round(clamp(v, p.min, p.max) * 100) / 100;
  } else if (id === "w") S.w = clamp(S.w + dir, 4, 11);
  else if (id === "h") S.h = clamp(S.h + dir, 3, 7);
  else if (id === "beat") S.beat = clamp(S.beat + dir, 2, 8);
  changed();
}

function wire(){
  const panel = $("sbxPanel");
  panel.querySelectorAll<HTMLElement>("[data-up]").forEach(b => b.onclick = () => { sfx("click"); bump(b.dataset.up!, 1); });
  panel.querySelectorAll<HTMLElement>("[data-dn]").forEach(b => b.onclick = () => { sfx("click"); bump(b.dataset.dn!, -1); });
  panel.querySelectorAll<HTMLElement>("[data-sel]").forEach(b => b.onclick = e => {
    const el = e.target as HTMLElement, i = +b.dataset.sel!;
    sfx("click");
    if (el.dataset.del !== undefined) { S.layers.splice(i, 1); S.sel = clamp(S.sel - (i <= S.sel ? 1 : 0), 0, Math.max(0, S.layers.length - 1)); if (!S.layers.length) view = "add"; changed(); return; }
    if (el.dataset.tog !== undefined) { S.layers[i].on = !S.layers[i].on; changed(); return; }
    S.sel = i; view = "layer"; render();
  });
  $("sbxAdd").onclick = () => { sfx("click"); view = "add"; render(); };
  panel.querySelectorAll<HTMLElement>("[data-add]").forEach(b => b.onclick = () => {
    sfx("click");
    const k = kindOf(b.dataset.add!);
    S.layers.push({ kind: k.id, on: true, p: { ...k.defaults } });
    S.sel = S.layers.length - 1; view = "layer"; changed();
  });
  panel.querySelectorAll<HTMLElement>("[data-rate]").forEach(b => b.onclick = () => {
    sfx("click");
    const id = S.layers[S.sel].kind, r = b.dataset.rate as Rating;
    if (S.ratings[id] === r) delete S.ratings[id]; else S.ratings[id] = r;
    keep(); render();
  });
  $("sbxGod").onclick = () => { sfx("click"); S.god = !S.god; changed(); };
}

/** the setup and the ratings, as JSON: the events in the same shape a level writes them */
function exportJson(): string {
  const lv = levelOf();
  const ratings: Record<string, string[]> = { keep: [], maybe: [], drop: [] };
  for (const k of KINDS) { const r = S.ratings[k.id]; if (r) ratings[r].push(k.name); }
  return JSON.stringify({ board: `${S.w}x${S.h}`, beat: S.beat, layers: S.layers.filter(l => l.on).map(l => kindOf(l.kind).name),
    sweeps: lv.sweeps, sentries: lv.sentries, ratings }, null, 1);
}

/** open the sandbox (Settings → Developer) */
export function openSandbox(){
  view = S.layers.length ? "layer" : "add";
  rebuild(); render();
  show("sSbx");
}

export function initSandbox(){
  rebuild();
  $("sbxStage").addEventListener("pointerdown", e => {
    e.preventDefault();
    const r = $("sbxStage").getBoundingClientRect();
    tap(e.clientX - r.left < r.width / 2 ? 0 : 1);
  });
  window.addEventListener("keydown", e => {
    if (!screenOn("sSbx") || e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === "arrowleft" || k === "a") tap(0);
    else if (k === "arrowright" || k === "d") tap(1);
    else if (k === "r") rebuild();
  });
  $("sbxRestart").onclick = () => { sfx("click"); rebuild(); };
  $("sbxExport").onclick = () => {
    sfx("click");
    navigator.clipboard?.writeText(exportJson()).then(() => { copied = performance.now(); render(); setTimeout(render, 1600); }, () => {});
  };
}
