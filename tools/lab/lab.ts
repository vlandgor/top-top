import type { Boot, Level, Run, Vec } from "../../src/core/types";
import { advance, newRun, nextTileOf, press, resolve as settle } from "../../src/game/rules";
import { laneOf, lethalAt, safeAt, sentryAt, sweepAt, sweepHit } from "../../src/game/hazards";
import { encodeProof, solve, type Action } from "../../src/game/solver";
import { parseLevel } from "../../src/levels/parse";
import { drawBoot } from "../../src/render/boot";
import { KINDS, SENTRY_PATHS, STARTER, kindById, resolve, showValue, shows, type Entry, type Kind } from "./library";
import SURVIVAL_PACK from "./packs/survival.txt";
import { readPack, BLANK, MODES, evLine, levelScript, libraryScript, missing, modeInfo, parseLevelScript, parseLibrary, placed, startOf, toLevelDef, type Ev, type LabLevel, type LabMode } from "./script";

// ---------------------------------------------------------------------------
// TOP TOP LAB — a level workshop outside the game, so timing can be tuned without a build.
// Two rooms:
//   Events  the library of named events: pick one, tune it alone on the board, save it
//   Levels  the levels for the game: a list, each made of library events, checked by the
//           solver and exported together as LevelDefs to paste into src/levels/
// The board runs the game's own rules (rules.ts, hazards.ts, parse.ts, solver.ts are bundled
// in as they are), so what happens here happens in the game.
// ---------------------------------------------------------------------------

const TICK_MS = 125;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ACCENT: Record<LabMode, string> = { destination: "#19e3c8", collect: "#ff7a5c", sequence: "#a77bff", survival: "#ff3b4e" };
const C = { safe: "#3dff8f", tile: "#0a1113", tileEdge: "#132024", teal: "#19e3c8", boot: "#e9fffb", hazard: "#ff3b4e", text: "#cfe9e5" };
const EVC = ["#ff3b4e", "#ff7a5c", "#a77bff", "#4db8ff", "#ffc94d", "#7dff8a", "#ff5fc8", "#5ff0ff"];
function rgba(hex: string, a: number){ const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`; }
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const fmt = (v: number) => Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
const NAME_RE = /^[a-zA-Z]\w*$/;

// ---- saved state (this browser only; Backup copies it all as text) ---------------------------
const KEY_LIB = "topTopLab.library", KEY_LVS = "topTopLab.levels", KEY_OLD = "topTopLab.level", KEY_UI = "topTopLab.ui";
const store = {
  get(k: string){ try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string){ try { localStorage.setItem(k, v); } catch { /* blocked */ } },
};
const DEMO = `name Lab 1
id lab1
board 9x6 beat 4 survive 48
slowRain count=4
lanePulse start=26 count=3
rowSentry at=2
`;
let lib: Entry[] = parseLibrary(store.get(KEY_LIB) ?? libraryScript(STARTER)).lib;
let levels: LabLevel[] = loadLevels();
function loadLevels(): LabLevel[] {
  try {
    const list = JSON.parse(store.get(KEY_LVS) || "null");
    if (Array.isArray(list) && list.length) return list.map((t: string) => parseLevelScript(t, lib).lv);
  } catch { /* start over */ }
  const old = store.get(KEY_OLD);                    // the first version kept one level
  const lv = parseLevelScript(old ?? DEMO, lib).lv;
  if (!lv.id) lv.id = "lab1";
  return [lv];
}
function save(){
  store.set(KEY_LIB, libraryScript(lib));
  store.set(KEY_LVS, JSON.stringify(levels.map(l => levelScript(l, lib))));
  store.set(KEY_UI, JSON.stringify({ room, evSel, lvSel, evBoard, folded, lvFilter }));
}

// ---- where we are ------------------------------------------------------------------------
type Room = "events" | "levels";
let room: Room = "levels";
let evSel = "slowRain";            // the library event open in Events
let lvSel = 0;                     // the level open in Levels
/** the board events are tried on */
let evBoard = { w: 9, h: 6, beat: 4, loop: 40 };
try { const u = JSON.parse(store.get(KEY_UI) || "null"); if (u) { room = u.room === "events" ? "events" : "levels"; evSel = u.evSel || evSel; lvSel = u.lvSel || 0; evBoard = { ...evBoard, ...u.evBoard }; } } catch { /* */ }
lvSel = clamp(lvSel, 0, levels.length - 1);
if (!resolve(evSel, lib)) evSel = lib[0]?.name || "wave";

/** the event being tuned in Events: what it is based on and its numbers, not saved yet */
let draft = draftOf(evSel);
function draftOf(name: string){
  const e = lib.find(x => x.name === name);
  return e ? { base: e.base, p: { ...e.p }, note: e.note || "" } : { base: name, p: {} as Record<string, number>, note: "" };
}
function draftDirty(){
  const e = lib.find(x => x.name === evSel);
  if (!e) return Object.keys(draft.p).length > 0;
  return e.base !== draft.base || JSON.stringify(e.p) !== JSON.stringify(draft.p) || (e.note || "") !== draft.note;
}

/** what the board plays: the open level, or the open event alone on the try-out board */
function active(): LabLevel {
  if (room === "levels") return levels[lvSel];
  return { ...structuredClone(BLANK), id: "event", name: evSel, w: evBoard.w, h: evBoard.h, beat: evBoard.beat, survive: evBoard.loop, events: [{ use: draft.base, p: draft.p, on: true }] };
}
const cur = () => levels[lvSel];

// ---- the live board ----------------------------------------------------------------------
let LV: Level;
let evMap: { sweep: number; sentry: number; safe: number }[] = [];
let run: Run;
let solo = -1, from = 0, speed = 1, paused = false, god = true;
let acc = 0, hits = 0, hitAt = -9, deadAt = 0, wonAt = 0, now = 0, best = 0;
let queued: Boot | -1 = -1;
let proof: Action[] | null = null;
let anim: { t0: number; who: Boot; pivot: Vec; from: Vec; to: Vec } | null = null;
let danger: number[] = [];
let buildError = "";

function build(){
  const lab = active();
  buildError = "";
  try { LV = parseLevel(toLevelDef(lab, lib, solo >= 0 ? (_e, i) => i === solo : undefined)); }
  catch (e) { buildError = String((e as Error).message || e); LV = parseLevel(toLevelDef({ ...lab, events: [] }, lib)); }
  evMap = []; let sw = 0, se = 0, sf = 0;
  lab.events.forEach((e, i) => {
    const r = resolve(e.use, lib);
    const live = e.on && !!r && (solo < 0 || solo === i);
    const k = r?.kind;
    evMap.push({ sweep: live && !k!.sentry && !k!.safe ? sw++ : -1, sentry: live && k!.sentry ? se++ : -1, safe: live && k!.safe ? sf++ : -1 });
  });
  danger = [];
  const n = LV.w * LV.h;
  for (let b = 0; b <= lab.survive + 8; b++) {
    let k = 0;
    for (let y = 0; y < LV.h; y++) for (let x = 0; x < LV.w; x++) if (lethalAt(LV, x, y, b * LV.beat)) k++;
    danger.push(k / n);
  }
  if (from >= lab.survive) from = 0;
  restart();
}

function restart(keepProof = false){
  run = newRun(LV);
  if (from > 0) { run.tick = from * LV.beat; run.status = "play"; settle(run); }
  if (run.status === "dead" && god) run.status = "play";
  acc = 0; hits = 0; hitAt = -9; deadAt = 0; wonAt = 0; queued = -1; anim = null;
  if (!keepProof) proof = null;
}

function survive(){
  if (run.status !== "dead" || !god) return;
  run.status = "play";
  if (now - hitAt > 0.3) hits++;
  hitAt = now;
}

function doPress(who: Boot){
  const pivot = { ...run.boots[1 - who] }, f = { ...run.boots[who] };
  if (!press(run, who)) return false;
  anim = { t0: now, who, pivot, from: f, to: { ...run.boots[who] } };
  survive();
  return true;
}

function tap(who: Boot){
  if (proof) return;
  if (run.status === "won" || (run.status === "dead" && !god)) { restart(); return; }
  if (paused) { paused = false; syncBar(); }
  if (!doPress(who)) queued = who;
}

/** a level that still needs its goal or lights can't be played yet */
const blocked = () => room === "levels" && !!missing(cur());

function step(dt: number){
  now += dt;
  if (blocked()) { if (run.status === "won") run.status = "play"; return; }
  if (run.status === "dead") {
    if (!deadAt) { deadAt = now; best = Math.max(best, run.tick); }
    else if (now - deadAt > 0.6) restart();
    return;
  }
  if (run.status === "won") {
    if (!wonAt) wonAt = now;
    if ((proof || room === "events") && now - wonAt > (room === "events" ? 0.4 : 1.2)) restart();   // events loop
    return;
  }
  if (paused) return;
  acc += dt * 1000 * speed;
  let n = 0;
  while (acc >= TICK_MS && n++ < 16 && run.status === "play") {
    acc -= TICK_MS;
    if (proof) {
      const a = proof[run.tick];
      if (a) doPress(a === 1 ? 0 : 1);
      if (run.status === "play") advance(run);
      continue;
    }
    advance(run); survive();
    if (queued !== -1 && run.status === "play") { const q = queued; queued = -1; doPress(q); }
  }
}

// ---- drawing the board ---------------------------------------------------------------------
let ctx: CanvasRenderingContext2D;
let L = { s: 40, ox: 0, oy: 0 };
const cx = (x: number) => L.ox + (x + 0.5) * L.s, cy = (y: number) => L.oy + (y + 0.5) * L.s;
const ease = (k: number) => 1 - Math.pow(1 - clamp(k, 0, 1), 3);
const head = [-Math.PI / 2, -Math.PI / 2];

function rr(x: number, y: number, w: number, h: number, r: number){ ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function panel(x: number, y: number, color: string, glow = 0, inset = 0.17){
  const s = L.s, i = s * inset;
  if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
  rr(L.ox + x * s + i, L.oy + y * s + i, s - 2 * i, s - 2 * i, s * 0.1);
  ctx.fillStyle = color; ctx.fill(); ctx.shadowBlur = 0;
}
function outline(x: number, y: number, color: string, width: number, inset = 0.1, dash?: number[]){
  const s = L.s, i = s * inset;
  rr(L.ox + x * s + i, L.oy + y * s + i, s - 2 * i, s - 2 * i, s * 0.14);
  ctx.lineWidth = width; ctx.strokeStyle = color;
  if (dash) ctx.setLineDash(dash);
  ctx.stroke(); ctx.setLineDash([]);
}

function fitCanvas(cv: HTMLCanvasElement, w: number, h: number){
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const c = cv.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  return c;
}

function drawBoard(cv: HTMLCanvasElement){
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  ctx = fitCanvas(cv, w, h);
  const lv = run.lv;
  const s = Math.floor(Math.min((w - 8) / lv.w, (h - 8) / lv.h, 72));
  L = { s, ox: Math.round((w - s * lv.w) / 2), oy: Math.round((h - s * lv.h) / 2) };
  const tf = run.tick + (run.status === "play" && !paused ? acc / TICK_MS : 0);
  const beatF = tf / lv.beat, beat = Math.floor(beatF), frac = beatF - beat;

  const pulse = Math.exp(-frac * 5), accent = room === "levels" && cur().mode !== "survival" ? ACCENT[cur().mode] : C.teal;
  for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) {
    rr(L.ox + x * s + 1.5, L.oy + y * s + 1.5, s - 3, s - 3, s * 0.14);
    ctx.fillStyle = C.tile; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = C.tileEdge; ctx.stroke();
    panel(x, y, rgba(accent, ((x + y) % 2 ? 0.045 : 0.07) + 0.05 * pulse));
  }
  if (lv.sweeps.length || lv.safes.length) for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) {
    // a safe zone: green while it holds, blinking in its last beat; nothing red shows through
    if (lv.safes.length) {
      const z = safeAt(lv, x, y, beat), soft = safeAt(lv, x, y, beatF);
      if (z.safe) {
        const blink = soft.left < 1 ? 0.45 + 0.55 * Math.abs(Math.sin(now * 12)) : 1;
        panel(x, y, rgba(C.safe, 0.55 * blink), s * 0.35, 0.1);
        outline(x, y, rgba(C.safe, 0.9 * blink), 2, 0.06);
        continue;
      }
      if (soft.soon > 0) outline(x, y, rgba(C.safe, 0.2 + 0.5 * soft.soon), 1.5, 0.06, [s * 0.1, s * 0.07]);
    }
    let warn = 0, lethal = false;
    for (const sw of lv.sweeps) {
      if (sweepAt(sw, x, y, beat, lv.w, lv.h).lethal) lethal = true;
      warn = Math.max(warn, sweepAt(sw, x, y, beatF, lv.w, lv.h).warn);
    }
    if (lethal) { panel(x, y, C.hazard, s * 0.5, 0.08); continue; }
    if (warn > 0) {
      const flick = warn > 0.66 ? 0.5 + 0.5 * Math.sin(now * 40) : 1;
      panel(x, y, rgba(C.hazard, (0.1 + 0.4 * warn) * flick));
      outline(x, y, rgba(C.hazard, 0.25 + 0.5 * warn), 1.5, 0.08);
    }
  }
  drawGoalAndLights(lv, beat, accent);
  for (const sn of lv.sentries) {
    const c0 = sentryAt(sn, beat), next = sentryAt(sn, beat + 1), prev = sentryAt(sn, beat - 1);
    if (next.x !== c0.x || next.y !== c0.y) outline(next.x, next.y, rgba(C.hazard, 0.2 + 0.6 * frac), 2, 0.12, [s * 0.12, s * 0.08]);
    for (let j = sn.len - 1; j >= 1; j--) { const p = sentryAt(sn, beat - j); panel(p.x, p.y, rgba(C.hazard, 0.95 - 0.35 * j / sn.len), s * 0.3, 0.1); }
    const k = ease(frac / 0.18);
    const x = prev.x + (c0.x - prev.x) * k, y = prev.y + (c0.y - prev.y) * k;
    panel(x, y, C.hazard, s * 0.6, 0.08); panel(x, y, "#ffd3d8", 0, 0.36);
  }
  if (run.status === "play") for (const who of [0, 1] as Boot[]) {
    const t = nextTileOf(lv, run.boots, who);
    outline(t.x, t.y, rgba(C.teal, t.back ? 0.32 : 0.5), 1.5, 0.14, [s * 0.1, s * 0.07]);
    ctx.fillStyle = rgba(C.teal, t.back ? 0.5 : 0.7);
    ctx.font = `800 ${Math.round(s * 0.24)}px ui-sans-serif,system-ui,sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(t.back ? `${"AD"[who]}↩` : "AD"[who], cx(t.x), cy(t.y));
  }
  const pos: Vec[] = run.boots.map(b => ({ x: cx(b.x), y: cy(b.y) }));
  let lift = -1, liftK = 0;
  if (anim) {
    const k = (now - anim.t0) / 0.09;
    if (k < 1) {
      const e = ease(k), an = anim;
      const a0 = Math.atan2(an.from.y - an.pivot.y, an.from.x - an.pivot.x);
      let a1 = Math.atan2(an.to.y - an.pivot.y, an.to.x - an.pivot.x);
      if (a1 - a0 > Math.PI) a1 -= Math.PI * 2; if (a0 - a1 > Math.PI) a1 += Math.PI * 2;
      const r0 = Math.hypot(an.from.x - an.pivot.x, an.from.y - an.pivot.y), r1 = Math.hypot(an.to.x - an.pivot.x, an.to.y - an.pivot.y);
      const ang = a0 + (a1 - a0) * e, rad = r0 + (r1 - r0) * e;
      pos[an.who] = { x: cx(an.pivot.x + Math.cos(ang) * rad), y: cy(an.pivot.y + Math.sin(ang) * rad) };
      lift = an.who; liftK = Math.sin(Math.PI * k);
    }
  }
  const hurt = run.status === "dead" || now - hitAt < 0.35;
  for (const who of [0, 1] as Boot[]) {
    const p = run.boots[who], t = nextTileOf(lv, run.boots, who).ahead;
    const want = Math.atan2(t.y - p.y, t.x - p.x);
    let dh = want - head[who];
    while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
    head[who] += dh * 0.35;
    const col = hurt ? C.hazard : C.teal;
    drawBoot(ctx, pos[who].x, pos[who].y, head[who] + Math.PI / 2, who === 0, s * 0.7 * (1 + (who === lift ? 0.18 * liftK : 0)),
      { body: hurt ? "#ff8a95" : C.boot, edge: col, detail: hurt ? "#7a1520" : "#2a8f82", glow: col, glowSize: s * (who === lift ? 0.6 : 0.3) });
  }
  const banner = (text: string, color: string) => {
    ctx.fillStyle = "rgba(5,8,10,.55)"; ctx.fillRect(0, h / 2 - 34, w, 68);
    ctx.font = `900 ${Math.round(Math.min(40, w / 12))}px ui-sans-serif,system-ui,sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 18;
    ctx.fillText(text, w / 2, h / 2); ctx.shadowBlur = 0;
  };
  if (run.status === "won" && room === "levels") {
    const word = lv.def.mode === "survival" ? "Survived" : "Cleared";
    banner(proof ? `Proof: ${word.toLowerCase()}` : god && hits ? `${word} · ${hits} hit${hits > 1 ? "s" : ""}` : word, accent);
  }
  else if (run.status === "dead") banner(run.cause === "sentry" ? "Hit by a sentry" : run.cause === "order" ? "Wrong light" : "Caught by a sweep", C.hazard);
  if (room === "levels" && tool !== "play") {
    ctx.fillStyle = rgba(accent, 0.9); ctx.font = "600 12px ui-sans-serif,system-ui,sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "top";
    ctx.fillText(TOOL_HINT[tool], 6, 6);
  }
  else if (blocked()) banner(cur().mode === "destination" ? "Place a goal to play" : "Place lights to play", accent);
  else if (paused) banner("Paused · Space to go", C.text);
}

/** the goal (pulsing rings) and the lights: orbs in Collect, numbers in Sequence, the next one lit */
function drawGoalAndLights(lv: Level, beat: number, accent: string){
  if (lv.goal) {
    const g = lv.goal;
    for (let i = 0; i < 3; i++) { const k = (now * 0.8 + i / 3) % 1; outline(g.x, g.y, rgba(accent, 0.9 * (1 - k)), 2, 0.42 - 0.34 * k); }
    panel(g.x, g.y, rgba(accent, 0.85), L.s * 0.5, 0.34);
  }
  lv.items.forEach((it, i) => {
    if (run.taken[i] || beat < it.from || beat >= it.until) return;
    const x = cx(it.x), y = cy(it.y), s = L.s;
    if (it.order) {
      const next = it.order === run.nextOrder;
      ctx.shadowColor = accent; ctx.shadowBlur = next ? s * 0.5 : 0;
      ctx.beginPath(); ctx.arc(x, y, s * 0.25, 0, Math.PI * 2);
      ctx.fillStyle = next ? accent : rgba(accent, 0.22); ctx.fill(); ctx.shadowBlur = 0;
      ctx.lineWidth = 2; ctx.strokeStyle = accent; ctx.stroke();
      ctx.fillStyle = next ? "#12062a" : "#e8dcff";
      ctx.font = `800 ${Math.round(s * 0.3)}px ui-sans-serif,system-ui,sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(it.order), x, y + 1);
      return;
    }
    const bob = 1 + 0.08 * Math.sin(now * 5 + i);
    ctx.shadowColor = accent; ctx.shadowBlur = s * 0.45;
    ctx.beginPath(); ctx.arc(x, y, s * 0.15 * bob, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill(); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(x, y, s * 0.06, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fill();
  });
}

// ---- placing the start, goal and lights on the board --------------------------------------
type Tool = "play" | "start" | "goal" | "light" | "erase";
let tool: Tool = "play";
const TOOL_HINT: Record<Tool, string> = {
  play: "", start: "Click where the left boot starts", goal: "Click to put the goal there",
  light: "Click to add a light, click a light to take it away", erase: "Click a light or the goal to remove it",
};
/** which tile a click on the board hit, or null */
function tileAt(px: number, py: number): [number, number] | null {
  const x = Math.floor((px - L.ox) / L.s), y = Math.floor((py - L.oy) / L.s);
  return x >= 0 && y >= 0 && x < LV.w && y < LV.h ? [x, y] : null;
}
function place(t: [number, number]){
  const lv = cur(), [x, y] = t, same = (p: [number, number] | null) => !!p && p[0] === x && p[1] === y;
  const [ax, ay] = startOf(lv), onStart = y === ay && (x === ax || x === ax + 1);
  if (tool === "start") { lv.start = [Math.min(x, lv.w - 2), y]; }
  else if (tool === "goal") { if (onStart) return; lv.goal = [x, y]; lv.lights = lv.lights.filter(p => !same(p)); }
  else if (tool === "light") {
    if (onStart || same(lv.goal)) return;
    const i = lv.lights.findIndex(same);
    if (i >= 0) lv.lights.splice(i, 1);
    else if (lv.mode === "sequence" && lv.lights.length >= 9) { toast("Sequence has 9 lights at most", { bad: true }); return; }
    else lv.lights.push([x, y]);
  } else if (tool === "erase") { lv.lights = lv.lights.filter(p => !same(p)); if (same(lv.goal)) lv.goal = null; }
  changed();
}

// ---- the timeline ----------------------------------------------------------------------------
const TL = { pad: 6, head: 22, row: 12 };
function drawTimeline(cv: HTMLCanvasElement){
  const lab = active();
  const hh = TL.head + Math.max(1, lab.events.length) * TL.row + TL.pad * 2 + 12;
  if (cv.style.height !== hh + "px") cv.style.height = hh + "px";
  const w = cv.clientWidth, h = hh;
  if (!w) return;
  const c = fitCanvas(cv, w, h);
  const B = Math.max(lab.survive, 8), x0 = TL.pad, x1 = w - TL.pad, bx = (b: number) => x0 + (b / B) * (x1 - x0);
  c.fillStyle = "rgba(255,59,78,.08)"; c.fillRect(x0, TL.pad, x1 - x0, TL.head - 4);
  for (let b = 0; b < B; b++) {
    const d = danger[b] || 0; if (!d) continue;
    const bh = (TL.head - 4) * Math.min(1, d);
    c.fillStyle = d > 0.75 ? "#ff3b4e" : d > 0.4 ? "rgba(255,59,78,.75)" : "rgba(255,59,78,.5)";
    c.fillRect(bx(b), TL.pad + TL.head - 4 - bh, Math.max(1, bx(b + 1) - bx(b) - 0.5), bh);
  }
  c.font = "10px ui-sans-serif,system-ui";
  for (let b = 0; b <= B; b += 4) {
    c.fillStyle = b % 16 ? "rgba(207,233,229,.07)" : "rgba(207,233,229,.18)";
    c.fillRect(bx(b), TL.pad, 1, h - TL.pad * 2 - 10);
    if (b % 16 === 0) { c.fillStyle = "rgba(207,233,229,.45)"; const tw = c.measureText(String(b)).width; c.textAlign = "left"; c.fillText(String(b), Math.min(bx(b) + 2, x1 - tw), h - 3); }
  }
  const y0 = TL.pad + TL.head;
  lab.events.forEach((_e, i) => {
    const y = y0 + i * TL.row, m = evMap[i], col = EVC[i % EVC.length];
    if (!m) return;
    if (m.sentry >= 0) { c.fillStyle = rgba(col, 0.6); c.fillRect(x0, y + 2, x1 - x0, TL.row - 4); return; }
    if (m.safe >= 0) {
      const z = LV.safes[m.safe];
      for (let k = 0; k < Math.min(z.count, 400); k++) {
        const on = z.start + k * z.every; if (on - z.warn > B) break;
        c.fillStyle = rgba(C.safe, 0.25); c.fillRect(bx(on - z.warn), y + 2, bx(on) - bx(on - z.warn), TL.row - 4);
        c.fillStyle = rgba(C.safe, 0.85); c.fillRect(bx(on), y + 2, Math.max(2, bx(on + z.last) - bx(on)), TL.row - 4);
        if (!z.every) break;
      }
      return;
    }
    if (m.sweep < 0) { c.fillStyle = "rgba(207,233,229,.08)"; c.fillRect(x0, y + TL.row / 2 - 0.5, x1 - x0, 1); return; }
    const sw = LV.sweeps[m.sweep];
    let maxLane = 0;
    for (let yy = 0; yy < LV.h; yy++) for (let xx = 0; xx < LV.w; xx++) maxLane = Math.max(maxLane, laneOf(sw, xx, yy, LV.w, LV.h));
    for (let k = 0; k < Math.min(sw.count, 400); k++) {
      const a = sweepHit(sw, k, 0); if (a - sw.warn > B) break;
      const z = sweepHit(sw, k, maxLane) + sw.lethal;
      c.fillStyle = rgba(col, 0.25); c.fillRect(bx(a - sw.warn), y + 2, bx(a) - bx(a - sw.warn), TL.row - 4);
      c.fillStyle = rgba(col, 0.9); c.fillRect(bx(a), y + 2, Math.max(2, bx(z) - bx(a)), TL.row - 4);
      if (!sw.every) break;
    }
  });
  if (from > 0) { c.fillStyle = "rgba(25,227,200,.12)"; c.fillRect(x0, TL.pad, bx(from) - x0, h - TL.pad * 2 - 10); }
  const ph = (run.tick + (run.status === "play" && !paused ? acc / TICK_MS : 0)) / LV.beat;
  c.fillStyle = C.teal; c.fillRect(bx(Math.min(ph, B)) - 1, TL.pad - 2, 2, h - TL.pad * 2 - 6);
}

// ---- proofs: the game's solver, remembered per level text ------------------------------------
interface Check { cool: number; presses: number; actions: Action[] | null; ms: number }
const checks = new Map<string, Check>();
const checkKey = (lv: LabLevel, cool: number) => cool + "|" + levelScript(lv, lib) + "|" + libraryScript(lib);
function check(lv: LabLevel, cool = 2): Check {
  const k = checkKey(lv, cool);
  let c = checks.get(k);
  if (!c) {
    const t0 = performance.now();
    let sol = null;
    try { sol = solve(parseLevel(toLevelDef(lv, lib)), { cooldown: cool, maxTicks: lv.survive * lv.beat + 2 }); } catch { /* broken level */ }
    c = { cool, presses: sol?.presses ?? 0, actions: sol?.actions ?? null, ms: Math.round(performance.now() - t0) };
    checks.set(k, c);
  }
  return c;
}
const known = (lv: LabLevel, cool = 2) => checks.get(checkKey(lv, cool));

// ---- the side lists and the panel ------------------------------------------------------------
type LvTab = "level" | "events" | "script" | "check";
let tab: LvTab = "level";
let open = -1, saveName = "";
/** problems from the last Apply of a script or the library text, shown under it */
let applyNote = "";
/** levels list: which mode it shows ("all" = every mode, grouped) and the search text */
let lvFilter: LabMode | "all" = "all", lvSearch = "", evSearch = "";
/** collapsed sections, by id; remembered between visits */
let folded: Record<string, boolean> = { "ev.board": true, "ev.text": true };
try { const u = JSON.parse(store.get(KEY_UI) || "null"); if (u?.folded) folded = { ...folded, ...u.folded }; if (u?.lvFilter) lvFilter = u.lvFilter; } catch { /* */ }

/** a section with a header that folds it away */
function section(id: string, title: string, body: string, extra = ""){
  const f = !!folded[id];
  return `<section class="sec${f ? " folded" : ""}"><header data-fold="${id}"><i>${f ? "▸" : "▾"}</i><b>${title}</b>${extra ? `<span class="x">${extra}</span>` : ""}</header>${f ? "" : `<div class="body">${body}</div>`}</section>`;
}

/** a setting's control: a row of words for a choice, a stepper for a number */
function control(id: string, k: Kind, key: string, label: string, v: number){
  const q = k.params.find(x => x.k === key)!;
  if (!q.opts) return stepper(id, label, v, q.about);
  return `<div class="ch" title="${esc(q.about)}"><span>${esc(label)}</span><div class="seg">${q.opts.map((o, i) => `<button data-set="${id}" data-v="${i}" class="${Math.round(v) === i ? "on" : ""}">${esc(o)}</button>`).join("")}</div></div>`;
}
const stepper = (id: string, label: string, v: number, title = "") =>
  `<div class="st" title="${esc(title)}"><span>${esc(label)}</span><button data-dn="${id}">−</button><b>${fmt(v)}</b><button data-up="${id}">+</button></div>`;

function summary(e: Ev){
  const r = resolve(e.use, lib);
  if (!r) return "unknown event";
  const p = { ...r.p, ...e.p };
  if (r.kind.sentry) return `${SENTRY_PATHS[p.path] ?? "row"} ${p.at}${p.len > 1 ? ` · len ${p.len}` : ""}${p.phase ? ` · phase ${p.phase}` : ""}`;
  const pick = r.kind.params.find(q => q.opts);
  if (r.kind.safe) return `${showValue(r.kind, "shape", p.shape)} · from ${fmt(p.start)}${p.every ? ` · every ${fmt(p.every)}${p.count ? ` ×${p.count}` : ""}` : " · once"} · for ${fmt(p.last)}`;
  return `${pick ? showValue(r.kind, pick.k, p[pick.k] ?? 0) + " · " : ""}from ${fmt(p.start)}${p.every ? ` · every ${fmt(p.every)}${p.count ? ` ×${p.count}` : ""}` : " · once"} · warn ${fmt(p.warn)}`;
}
/** which levels use a library name (directly) */
const usedBy = (name: string) => levels.filter(l => l.events.some(e => e.use === name)).map(l => l.name);
const matches = (q: string, ...texts: string[]) => !q || texts.some(t => t.toLowerCase().includes(q.toLowerCase()));

function render(){
  document.body.dataset.in = room;
  document.querySelectorAll<HTMLElement>(".rooms [data-room]").forEach(b => b.classList.toggle("on", b.dataset.room === room));
  const listScroll = $("listBody")?.scrollTop ?? 0, panelScroll = $("panel").scrollTop;
  $("list").innerHTML = room === "events" ? eventList() : levelList();
  $("panel").innerHTML = (buildError ? `<p class="err">${esc(buildError)}</p>` : "") + (room === "events" ? eventPanel() : levelPanel());
  if ($("listBody")) $("listBody").scrollTop = listScroll;
  $("panel").scrollTop = panelScroll;
  wire();
  syncBar();
}

// ---- dialogs: confirm, pick, toast -------------------------------------------------------------
let dlgDone: ((v: string | null) => void) | null = null;
function showDialog(html: string, wide = false){
  $("dlgBody").innerHTML = html; $("dlgBody").classList.toggle("wide", wide); $("dlg").hidden = false;
  $("dlgBody").querySelectorAll<HTMLElement>("[data-close]").forEach(b => b.onclick = () => closeDialog(null));
}
function closeDialog(v: string | null){
  $("dlg").hidden = true;
  const d = dlgDone; dlgDone = null; d?.(v);
}
/** ask before doing something that can't be taken back easily. Enter = yes, Esc = no */
function ask(title: string, text: string, yes: string, danger = true): Promise<boolean> {
  return new Promise(res => {
    showDialog(`<h2>${esc(title)}</h2><p>${text}</p><div class="acts end"><button data-close>Cancel</button><button id="dlgYes" class="${danger ? "danger" : "pri"}">${esc(yes)}</button></div>`);
    dlgDone = v => res(v === "yes");
    $("dlgYes").onclick = () => closeDialog("yes");
    $("dlgYes").focus();
  });
}
/** a short message at the bottom; `undo` adds an Undo button */
let toastTimer = 0;
function toast(msg: string, opts: { bad?: boolean; undo?: boolean } = {}){
  const t = $("toast");
  t.innerHTML = `<span>${msg}</span>${opts.undo ? `<button id="toastUndo">Undo</button>` : ""}`;
  t.className = "show" + (opts.bad ? " bad" : "");
  const u = document.getElementById("toastUndo"); if (u) u.onclick = () => { undo(); t.className = ""; };
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { t.className = ""; }, opts.undo ? 5000 : 2200);
}
/** pick an event from the library to add to the level: a searchable list */
function pickEvent(){
  const row = (name: string, sub: string, safe = false) => `<button class="pick${safe ? " safe" : ""}" data-pick="${esc(name)}"><b>${esc(name)}</b><small>${esc(sub)}</small></button>`;
  const html = () => {
    const q = ($<HTMLInputElement>("pickQ")?.value || "").trim();
    const yours = lib.filter(e => matches(q, e.name, e.base, e.note || ""));
    const danger = KINDS.filter(k => !k.safe && matches(q, k.id, k.about)), safe = KINDS.filter(k => k.safe && matches(q, k.id, k.about));
    return (yours.length ? `<h4>Your events</h4>` + yours.map(e => row(e.name, `${e.base}${e.note ? " · " + e.note : ""}`, resolve(e.name, lib)?.kind.safe)).join("") : "")
      + (danger.length ? `<h4>Danger</h4>` + danger.map(k => row(k.id, k.about)).join("") : "")
      + (safe.length ? `<h4>Safe</h4>` + safe.map(k => row(k.id, k.about, true)).join("") : "")
      || `<p class="hint">Nothing matches.</p>`;
  };
  showDialog(`<h2>Add an event to “${esc(cur().name)}”</h2><input id="pickQ" placeholder="Search events…" autocomplete="off"><div id="pickList" class="picklist">${html()}</div><div class="acts end"><button data-close>Close</button></div>`);
  const bindRows = () => $("pickList").querySelectorAll<HTMLElement>("[data-pick]").forEach(b => b.onclick = () => {
    const lv = cur();
    lv.events.push({ use: b.dataset.pick!, p: {}, on: true });
    open = lv.events.length - 1; tab = "events";
    closeDialog(null); changed(); toast(`Added ${esc(b.dataset.pick!)}`, { undo: true });
  });
  const q = $<HTMLInputElement>("pickQ");
  q.oninput = () => { $("pickList").innerHTML = html(); bindRows(); };
  bindRows(); setTimeout(() => q.focus(), 0);
}

// ---- undo: every change to the library or the levels can be taken back ------------------------
const snapNow = () => JSON.stringify({ lib: libraryScript(lib), levels: levels.map(l => levelScript(l, lib)), lvSel });
let snapCur = snapNow(), undoStack: string[] = [], redoStack: string[] = [], lastSnapAt = 0, lastKey = "";
/** called after every change. Many quick changes to the same setting (a stepper held down or
 *  clicked fast) are kept as one step */
function remember(key = ""){
  const s = snapNow();
  if (s === snapCur) return;
  const t = performance.now();
  if (!key || key !== lastKey || t - lastSnapAt > 1500) { undoStack.push(snapCur); if (undoStack.length > 100) undoStack.shift(); }
  lastSnapAt = t; lastKey = key; snapCur = s; redoStack = [];
}
function restoreSnap(s: string){
  const d = JSON.parse(s);
  lib = parseLibrary(d.lib).lib;
  levels = d.levels.map((t: string) => parseLevelScript(t, lib).lv);
  lvSel = clamp(d.lvSel ?? lvSel, 0, levels.length - 1);
  if (!resolve(evSel, lib)) evSel = lib[0]?.name || "wave";
  draft = draftOf(evSel); snapCur = s; lastKey = "";
  open = -1; solo = -1; save(); build(); render();
}
function undo(){ if (!undoStack.length) { toast("Nothing to undo"); return; } redoStack.push(snapCur); restoreSnap(undoStack.pop()!); toast("Undone"); }
function redo(){ if (!redoStack.length) { toast("Nothing to redo"); return; } undoStack.push(snapCur); restoreSnap(redoStack.pop()!); toast("Redone"); }

// ---- Events room -------------------------------------------------------------------------
function eventList(){
  const item = (name: string, sub: string, uses = 0) => `<button class="it${name === evSel ? " sel" : ""}" data-ev="${esc(name)}"><b>${esc(name)}</b>${uses ? `<i class="bd" title="used in ${uses} level${uses > 1 ? "s" : ""}">${uses}</i>` : ""}<small>${esc(sub)}</small></button>`;
  const yours = lib.filter(e => matches(evSearch, e.name, e.base, e.note || ""));
  const danger = KINDS.filter(k => !k.safe && matches(evSearch, k.id, k.about)), safe = KINDS.filter(k => k.safe && matches(evSearch, k.id, k.about));
  let h = `<div class="lhead"><input id="evQ" placeholder="Search events…" value="${esc(evSearch)}" autocomplete="off"></div><div id="listBody" class="lbody">`;
  h += section("l.yours", "Your events", yours.length ? yours.map(e => item(e.name, `${e.base}${e.note ? " · " + e.note : ""}`, usedBy(e.name).length)).join("") : `<p class="hint">${lib.length ? "Nothing matches." : "None yet: open a built-in, tune it, Save as."}</p>`, String(yours.length));
  h += section("l.danger", "Danger", danger.map(k => item(k.id, k.about, usedBy(k.id).length)).join("") || `<p class="hint">Nothing matches.</p>`, String(danger.length));
  h += section("l.safe", "Safe", safe.map(k => item(k.id, k.about, usedBy(k.id).length)).join("") || `<p class="hint">Nothing matches.</p>`, String(safe.length));
  return h + `</div>`;
}

function eventPanel(){
  const own = lib.find(x => x.name === evSel);
  const r = resolve(draft.base, lib);
  if (!r) return `<p class="err">"${esc(draft.base)}" is missing from the library.</p>`;
  const p = { ...r.p, ...draft.p }, dirty = draftDirty();
  let h = `<div class="phead"><h2>${esc(evSel)}${dirty ? ` <span class="dirty">unsaved</span>` : ""}</h2><p class="about">${own ? `Your event, based on <b>${esc(own.base)}</b>. ` : `Built in${r.kind.safe ? ", safe" : ""}. `}${esc(r.kind.about)}</p></div>`;
  // settings
  let s = `<div class="grid">` + r.kind.params.filter(q => shows(q, p)).map(q => control(`d.${q.k}`, r.kind, q.k, q.k + (draft.p[q.k] !== undefined && draft.p[q.k] !== r.p[q.k] ? "*" : ""), p[q.k] ?? 0)).join("") + `</div>`;
  s += `<p class="code">${esc(evSel)} = ${esc(draft.base)}${Object.entries(draft.p).map(([k, v]) => ` ${k}=${showValue(r.kind, k, v)}`).join("")}</p>`;
  s += `<div class="acts">${own ? `<button id="evSave" class="${dirty ? "pri" : ""}"${dirty ? "" : " disabled"}>Save</button>` : ""}<button id="evRevert"${dirty ? "" : " disabled"}>Revert</button></div>`;
  h += section("ev.set", "Settings", s, "* = changed");
  // save, rename, delete
  let sv = own ? `<div class="name"><span>Note</span><input id="evNote" value="${esc(draft.note)}" placeholder="what it is for"></div>` : "";
  sv += `<div class="saveas"><input id="saveName" placeholder="${own ? "new name" : "name it, e.g. fastRipple"}" value="${esc(saveName)}"><button id="evSaveAs" class="${own ? "" : "pri"}">Save as new</button>${own ? `<button id="evRename">Rename</button>` : ""}</div>`;
  if (own) {
    const used = usedBy(evSel);
    sv += `<div class="acts"><button id="evDel" class="warn">Delete…</button><small class="muted">${used.length ? "Used in " + used.map(esc).join(", ") : "Not used in any level"}</small></div>`;
  }
  h += section("ev.save", own ? "Name & library" : "Save to your library", sv);
  // use in a level
  const opts = levels.map((l, i) => `<option value="${i}"${i === lvSel ? " selected" : ""}>${esc(modeInfo(l.mode).name)} · ${esc(l.name)}</option>`).join("");
  h += section("ev.use", "Use in a level", `<div class="saveas"><select id="evTo">${opts}</select><button id="evUse" class="pri">Add</button></div><p class="hint">${dirty && own ? "Adds it as saved: save first to include your changes." : dirty ? "Your changes go with it, for that level only." : ""}</p>`);
  h += section("ev.board", "Try-out board", `<div class="grid">${stepper("b.w", "Width", evBoard.w)}${stepper("b.h", "Height", evBoard.h)}${stepper("b.beat", "Ticks a beat", evBoard.beat, "4 = 120 bpm")}${stepper("b.loop", "Loop (beats)", evBoard.loop)}</div>`);
  h += section("ev.text", "Library as text", `<p class="hint"><code>name = base key=value …   # note</code></p><textarea id="libText" spellcheck="false" rows="8">${esc(libraryScript(lib))}</textarea>${applyNote ? `<p class="note">${applyNote}</p>` : ""}<div class="acts"><button id="libApply">Apply…</button><button id="libCopy">Copy</button></div>`);
  return h;
}

async function openEvent(name: string){
  if (name === evSel) return;
  if (draftDirty() && !(await ask("Leave unsaved changes?", `Your changes to <b>${esc(evSel)}</b> aren't saved.`, "Discard changes"))) return;
  evSel = name; draft = draftOf(name); saveName = ""; applyNote = ""; from = 0; solo = -1;
  save(); build(); render();
}

// ---- Levels room -------------------------------------------------------------------------
function levelRow(l: LabLevel, i: number, n: number){
  const c = known(l), need = missing(l);
  const badge = need ? `<i class="bd no" title="${esc(need)}">!</i>` : !c ? `<i class="bd" title="not checked yet">?</i>` : c.actions ? `<i class="bd ok" title="clearable at 250 ms, ${c.presses} presses">✓</i>` : `<i class="bd no" title="not clearable at 250 ms">✗</i>`;
  const what = l.mode === "survival" ? `${l.survive} beats` : l.mode === "destination" ? "goal" : `${placed(l).lights.length} lights`;
  return `<button class="it${i === lvSel ? " sel" : ""}" data-lv="${i}" style="--m:${ACCENT[l.mode]}"><b>${n}. ${esc(l.name)}</b>${badge}<small>${esc(l.id || "no id")} · ${l.w}×${l.h} · ${what} · ${l.events.length} ev</small></button>`;
}
function levelList(){
  const count = (m: LabMode) => levels.filter(l => l.mode === m).length;
  let h = `<div class="lhead"><div class="chips"><button data-filter="all" class="${lvFilter === "all" ? "on" : ""}">All <small>${levels.length}</small></button>`
    + MODES.map(m => `<button data-filter="${m.id}" class="${lvFilter === m.id ? "on" : ""}" style="--m:${ACCENT[m.id]}">${m.name.split(" ")[0]} <small>${count(m.id)}</small></button>`).join("") + `</div>`
    + `<input id="lvQ" placeholder="Search levels…" value="${esc(lvSearch)}" autocomplete="off"></div><div id="listBody" class="lbody">`;
  for (const m of MODES) {
    if (lvFilter !== "all" && lvFilter !== m.id) continue;
    const inMode = levels.map((l, i) => [l, i] as const).filter(([l]) => l.mode === m.id);
    const shown = inMode.map(([l, i], n) => [l, i, n + 1] as const).filter(([l]) => matches(lvSearch, l.name, l.id));
    const body = shown.length ? shown.map(([l, i, n]) => levelRow(l, i, n)).join("") : `<p class="hint">${inMode.length ? "Nothing matches." : "No levels yet."}</p>`;
    h += lvFilter === "all" ? section(`l.${m.id}`, `<span style="color:${ACCENT[m.id]}">${m.name}</span>`, body, String(inMode.length)) : body;
  }
  h += `</div><div class="lfoot"><div class="acts">`
    + `<button id="lvNew" class="pri" title="a new level${lvFilter === "all" ? "" : " in " + modeInfo(lvFilter).name}">+ New</button>`
    + `<button id="lvDup" title="duplicate this level">Duplicate</button><button id="lvUp" title="move up in its mode">↑</button><button id="lvDn" title="move down in its mode">↓</button>`
    + `<button id="lvDel" class="warn" title="delete this level">Delete…</button></div>`
    + `<div class="acts"><button id="lvImport" class="wide" title="add levels from a pack or pasted text">Import levels…</button><button id="lvExport" class="pri wide">Export all for the game</button></div></div>`;
  return h;
}

function levelPanel(){
  const lab = cur();
  let h = `<div class="phead"><h2 style="color:${ACCENT[lab.mode]}">${esc(lab.name)}</h2><p class="about">${esc(modeInfo(lab.mode).name)}: ${esc(modeInfo(lab.mode).rule)}</p></div>`;
  h += `<nav>` + ([["level", "Level"], ["events", `Events <small>${lab.events.length}</small>`], ["script", "Script"], ["check", "Check"]] as const)
    .map(([t, label]) => `<button data-tab="${t}" class="${tab === t ? "on" : ""}">${label}</button>`).join("") + `</nav>`;
  if (tab === "level") h += levelTab(); else if (tab === "events") h += eventsTab(); else if (tab === "script") h += scriptTab(); else h += checkTab();
  return h;
}

function levelTab(){
  const lab = cur();
  let basics = `<div class="name"><span>Name</span><input id="lvName" value="${esc(lab.name)}"><span>Id</span><input id="lvId" class="short" value="${esc(lab.id)}" placeholder="d1"></div>`;
  basics += `<div class="ch"><span>Mode</span><div class="seg">${MODES.map(m => `<button data-mode="${m.id}" class="${lab.mode === m.id ? "on" : ""}" style="${lab.mode === m.id ? `color:${ACCENT[m.id]};border-color:${ACCENT[m.id]}` : ""}">${m.name}</button>`).join("")}</div></div>`;
  let h = section("lv.basics", "Basics", basics);
  h += section("lv.board", "Board & time", `<div class="grid">${stepper("w", "Width", lab.w)}${stepper("h", "Height", lab.h)}${stepper("beat", "Ticks a beat", lab.beat, "4 = 120 bpm, 5 = 96, 6 = 80")}${stepper("survive", lab.mode === "survival" ? "Survive (beats)" : "Look ahead", lab.survive, lab.mode === "survival" ? "beats to stay alive" : "no clock in this mode: how far the timeline and the solver look, in beats")}</div>`);
  const tools: Tool[] = ["play", "start", ...(lab.mode === "destination" ? ["goal" as Tool] : []), ...(lab.mode === "collect" || lab.mode === "sequence" ? ["light" as Tool] : []), ...(lab.mode !== "survival" ? ["erase" as Tool] : [])];
  let pl = `<div class="seg tools">${tools.map(t => `<button data-tool="${t}" class="${tool === t ? "on" : ""}">${{ play: "▶ Play", start: "Start", goal: "Goal", light: "Light", erase: "Erase" }[t]}</button>`).join("")}</div>`;
  pl += `<p class="hint">${tool === "play" ? "Pick a tool, then click the board. A / D still move the boots." : esc(TOOL_HINT[tool])}</p>`;
  const need = missing(lab);
  if (need) pl += `<p class="bad note">${esc(need)}</p>`;
  if (lab.mode !== "survival" && placed(lab).lights.length + (placed(lab).goal ? 1 : 0)) pl += `<div class="acts"><button id="clearPts" class="warn">Clear ${lab.mode === "destination" ? "the goal" : "all lights"}…</button></div>`;
  if (lab.mode === "sequence") pl += `<p class="hint">The order you place the lights is their order, up to 9.</p>`;
  h += section("lv.place", "Start, goal & lights", pl);
  return h;
}

function eventsTab(){
  const lab = cur();
  let h = `<p class="hint">Click an event to tune it. Its numbers here are for this level only; the dot switches it on and off.</p><ul class="evs">`;
  lab.events.forEach((e, i) => {
    const r = resolve(e.use, lib), col = r?.kind.safe ? C.safe : EVC[i % EVC.length];
    h += `<li class="${open === i ? "open" : ""}${e.on ? "" : " off"}${solo === i ? " solo" : ""}">`
      + `<div class="row" data-open="${i}"><i class="sw" data-tog="${i}" style="--c:${col}" title="on / off"></i><b>${esc(e.use)}</b><small>${esc(summary(e))}</small><span class="caret">${open === i ? "▾" : "▸"}</span></div>`;
    if (open === i && r) {
      const p = { ...r.p, ...e.p };
      h += `<div class="det"><p class="about">${esc(r.chain.join(" → "))}: ${esc(r.kind.about)}</p><div class="grid">`
        + r.kind.params.filter(q => shows(q, p)).map(q => control(`p.${i}.${q.k}`, r.kind, q.k, q.k + (e.p[q.k] !== undefined && e.p[q.k] !== r.p[q.k] ? "*" : ""), p[q.k] ?? 0)).join("") + `</div>`
        + `<p class="code">${esc(evLine(e, lib))}</p>`
        + `<div class="acts"><button data-solo="${i}" class="${solo === i ? "on" : ""}" title="play only this event">${solo === i ? "Solo on" : "Solo"}</button><button data-upev="${i}" title="move up">↑</button><button data-dnev="${i}" title="move down">↓</button><button data-dup="${i}">Duplicate</button><button data-goev="${esc(e.use)}">Open in Events</button></div>`
        + `<div class="acts"><button data-reset="${i}"${Object.keys(e.p).length ? "" : " disabled"}>Reset numbers…</button><button data-del="${i}" class="warn">Remove…</button></div></div>`;
    }
    h += `</li>`;
  });
  if (!lab.events.length) h += `<p class="hint">No events yet.</p>`;
  return h + `</ul><button class="add" id="addBtn">+ Add event from the library</button>`;
}

function scriptTab(){
  let h = `<p class="hint">This level as text, to paste into a chat or back here. <code>~</code> switches an event off, <code>#</code> starts a note.</p>`;
  h += `<textarea id="lvText" spellcheck="false" rows="14">${esc(levelScript(cur(), lib))}</textarea>`;
  if (applyNote) h += `<p class="note">${applyNote}</p>`;
  h += `<div class="acts"><button id="lvApply" class="pri">Apply…</button><button id="lvCopy">Copy</button></div>`;
  return h;
}

function checkTab(){
  const need = missing(cur());
  if (need) return `<p class="bad note">${esc(need)}</p>`;
  let h = `<p class="hint">The game's own solver from beat 0 with every event on${cur().mode === "survival" ? "" : `, looking ${cur().survive} beats ahead`}. The pace is the fastest one press can follow another.</p><div class="acts">`;
  for (const cool of [2, 3, 4]) {
    const c = known(cur(), cool);
    h += `<button data-prove="${cool}" class="${c ? (c.actions ? "ok" : "no") : ""}">${cool * TICK_MS} ms${c ? (c.actions ? ` ✓ ${c.presses}` : " ✗") : ""}</button>`;
  }
  h += `</div><p class="hint">✓ shows the fewest presses it needs. Clearable at 500 ms is gentle; only at 250 ms is hard.</p>`;
  const c = [2, 3, 4].map(k => known(cur(), k)).find(x => x?.actions);
  if (c) h += `<div class="acts"><button id="watch">▶ Watch the ${c.cool * TICK_MS} ms run</button></div>`;
  h += section("lv.def", "This level for the game", `<textarea readonly rows="12" spellcheck="false">${esc(defText(cur()))}</textarea><div class="acts"><button id="defCopy">Copy LevelDef</button></div>`);
  return h;
}

/** one level as a LevelDef, with the solver's proof when it has one */
function defText(lv: LabLevel, withProof = true){
  const def = toLevelDef(lv, lib);
  const c = withProof ? known(lv) : undefined;
  if (c?.actions) def.proof = encodeProof(c.actions);
  return JSON.stringify(def, null, 2);
}

async function exportAll(){
  showDialog(`<h2>Export for the game</h2><p id="exProg" class="hint">Checking every level at 250 ms…</p><textarea id="exText" readonly rows="20" spellcheck="false"></textarea><div class="acts end"><button data-close>Close</button><button id="exCopy" class="pri">Copy</button></div>`, true);
  const ids = new Map<string, number>();
  const blocks: string[] = [];
  let bad = 0, skipped = 0, done = 0;
  for (const m of MODES) {
    const inMode = levels.filter(l => l.mode === m.id);
    if (!inMode.length) continue;
    const parts: string[] = [];
    for (let n = 0; n < inMode.length; n++) {
      const lv = inMode[n];
      $("exProg").textContent = `Checking ${++done} of ${levels.length}: ${lv.name}…`;
      await new Promise(r => setTimeout(r, 15));
      if (missing(lv)) { skipped++; parts.push(`  // ${String(n + 1).padStart(2)}. ${lv.name}: LEFT OUT, ${missing(lv)}`); continue; }
      const c = check(lv, 2);
      if (!c.actions) bad++;
      const id = lv.id || `lab-${m.prefix}${n + 1}`;
      ids.set(id, (ids.get(id) || 0) + 1);
      const def = toLevelDef({ ...lv, id }, lib);
      if (c.actions) def.proof = encodeProof(c.actions);
      const body = JSON.stringify(def, null, 2).replace(/"(\w+)":/g, "$1:").split("\n").map(l => "  " + l).join("\n");
      const word = m.id === "survival" ? "survivable" : "clearable";
      parts.push(`  // ${String(n + 1).padStart(2)}. ${lv.name}: ${c.actions ? `${c.presses} presses at 250 ms` : `NOT ${word.toUpperCase()} at 250 ms`}\n${body},`);
    }
    blocks.push(`// ${m.name}: ${m.rule}\nexport const LAB_${m.id.toUpperCase()}: LevelDef[] = [\n${parts.join("\n")}\n];`);
  }
  const dupes = [...ids].filter(([, n]) => n > 1).map(([id]) => id);
  const text = `import type { LevelDef } from "../core/types";\n\n// Levels from Top Top Lab, one list per mode. Keep the lab as the source: change them there.\n\n${blocks.join("\n\n")}\n`;
  $<HTMLTextAreaElement>("exText").value = text;
  $("exProg").innerHTML = `${levels.length} level${levels.length > 1 ? "s" : ""} in ${blocks.length} mode${blocks.length > 1 ? "s" : ""}.`
    + (bad ? ` <b class="bad">${bad} can't be cleared at 250 ms</b> (marked in the file, no proof).` : "")
    + (skipped ? ` <b class="bad">${skipped} left out: no goal or lights yet.</b>` : "")
    + (!bad && !skipped ? " All proven at 250 ms." : "")
    + (dupes.length ? ` <b class="bad">Repeated ids: ${dupes.map(esc).join(", ")}</b>.` : "");
  $("exCopy").onclick = () => copy(text, $("exCopy"));
  renderListOnly();
}
function renderListOnly(){ if (room === "levels") { const sc = $("listBody")?.scrollTop ?? 0; $("list").innerHTML = levelList(); if ($("listBody")) $("listBody").scrollTop = sc; wire(); } }

// ---- importing levels: a pack that comes with the lab, or pasted text ------------------------
const PACKS = [{ id: "survival", name: "Survival: 30 levels", about: "A full Survival curve: learn, combine, master, with a boss every 10 and breathers between.", text: SURVIVAL_PACK }];
function openImport(){
  showDialog(`<h2>Import levels</h2><p class="hint">Levels are added to yours. A level with the same id as one you have replaces it; library events you don't have yet are added.</p>`
    + PACKS.map(p => `<button class="pick" data-pack="${p.id}"><b>${esc(p.name)}</b><small>${esc(p.about)}</small></button>`).join("")
    + `<h4>Or paste levels</h4><p class="hint">The Backup or Script format: <code>## level</code> blocks, with an optional <code>## library</code>. One level's script works too.</p><textarea id="imText" spellcheck="false" rows="10"></textarea><p id="imNote" class="note bad"></p>`
    + `<div class="acts end"><button data-close>Cancel</button><button id="imGo" class="pri">Import the text</button></div>`, true);
  $("dlgBody").querySelectorAll<HTMLElement>("[data-pack]").forEach(b => b.onclick = () => importText(PACKS.find(p => p.id === b.dataset.pack)!.text, PACKS.find(p => p.id === b.dataset.pack)!.name));
  $("imGo").onclick = () => {
    const t = $<HTMLTextAreaElement>("imText").value.trim();
    if (!t) { $("imNote").textContent = "Paste some levels first."; return; }
    importText(/^## /m.test(t) ? t : `## level\n${t}`, "the text");
  };
}
async function importText(text: string, what: string){
  const pack = readPack(text);
  if (!pack.levels.length) { toast("No levels found in that text", { bad: true }); return; }
  const newLib = pack.lib.filter(e => !lib.some(x => x.name === e.name));
  const clash = pack.lib.filter(e => lib.some(x => x.name === e.name && libraryScript([x]) !== libraryScript([e]))).map(e => e.name);
  const replace = pack.levels.filter(({ lv }) => lv.id && levels.some(l => l.id === lv.id)).length;
  const problems = pack.levels.reduce((n, l) => n + l.problems.length, 0);
  const ok = await ask(`Import ${pack.levels.length} level${pack.levels.length > 1 ? "s" : ""}?`,
    `From ${esc(what)}: ${pack.levels.length - replace} new${replace ? `, ${replace} replacing levels with the same id` : ""}${newLib.length ? `, ${newLib.length} new library event${newLib.length > 1 ? "s" : ""}` : ""}.`
    + (clash.length ? ` Your library already has ${clash.map(esc).join(", ")} with other settings: yours are kept.` : "")
    + (problems ? ` <span class="bad">${problems} line${problems > 1 ? "s" : ""} had problems and are skipped.</span>` : ""),
    "Import", false);
  if (!ok) return;
  lib.push(...newLib);
  let last = lvSel;
  for (const { lv } of pack.levels) {
    const at = lv.id ? levels.findIndex(l => l.id === lv.id) : -1;
    if (at >= 0) { levels[at] = lv; last = at; } else { levels.push(lv); last = levels.length - 1; }
  }
  lvSel = last; open = -1; solo = -1; from = 0;
  const modes = new Set(pack.levels.map(l => l.lv.mode));
  if (modes.size === 1 && lvFilter !== "all") lvFilter = [...modes][0];
  changed(); toast(`Imported ${pack.levels.length} level${pack.levels.length > 1 ? "s" : ""}`, { undo: true });
}

/** a pack that comes with the lab is added to the levels once, the first time this lab sees it */
function addNewPacks(){
  let seen: string[] = [];
  try { seen = JSON.parse(store.get("topTopLab.packsSeen") || "[]"); } catch { /* */ }
  for (const p of PACKS) {
    if (seen.includes(p.id)) continue;
    const pack = readPack(p.text);
    lib.push(...pack.lib.filter(e => !lib.some(x => x.name === e.name)));
    for (const { lv } of pack.levels) {
      const at = lv.id ? levels.findIndex(l => l.id === lv.id) : -1;
      if (at >= 0) levels[at] = lv; else levels.push(lv);
    }
    seen.push(p.id);
    setTimeout(() => toast(`New: ${esc(p.name)}, added to your levels`, { undo: true }), 300);
  }
  store.set("topTopLab.packsSeen", JSON.stringify(seen));
}

// ---- backup ----------------------------------------------------------------------------------
function backupText(){
  return `# Top Top Lab backup\n\n## library\n${libraryScript(lib)}\n` + levels.map(l => `## level\n${levelScript(l, lib)}`).join("\n");
}
function openBackup(){
  showDialog(`<h2>Backup</h2><p class="hint">Everything lives in this browser only. Copy it to keep it safe or to move it to another browser. To load a backup, paste it here and Restore: it replaces everything here (Undo can bring it back).</p>`
    + `<textarea id="bkText" spellcheck="false" rows="18">${esc(backupText())}</textarea><p id="bkNote" class="note bad"></p>`
    + `<div class="acts end"><button data-close>Close</button><button id="bkLoad" class="warn">Restore from the text…</button><button id="bkCopy" class="pri">Copy</button></div>`, true);
  $("bkCopy").onclick = () => copy(backupText(), $("bkCopy"));
  $("bkLoad").onclick = async () => {
    const t = $<HTMLTextAreaElement>("bkText").value;
    const blocks = t.split(/^## /m).slice(1);
    const libBlock = blocks.find(b => b.startsWith("library"));
    const lvBlocks = blocks.filter(b => b.startsWith("level"));
    if (!libBlock || !lvBlocks.length) { $("bkNote").textContent = "That doesn't look like a backup: it needs a ## library and at least one ## level."; return; }
    const pl = parseLibrary(libBlock.replace(/^library\n/, ""));
    if (pl.problems.length) { $("bkNote").textContent = "Library: " + pl.problems.map(p => p.msg).join("; "); return; }
    if (!(await ask("Restore this backup?", `It replaces your library and all ${levels.length} levels with ${lvBlocks.length} level${lvBlocks.length > 1 ? "s" : ""} from the text.`, "Restore"))) return;
    lib = pl.lib;
    levels = lvBlocks.map(b => parseLevelScript(b.replace(/^level\n/, ""), lib).lv);
    lvSel = 0; open = -1; solo = -1; from = 0;
    if (!resolve(evSel, lib)) evSel = "wave";
    draft = draftOf(evSel);
    changed(); toast("Backup restored", { undo: true });
  };
}

async function copy(text: string, btn: HTMLElement){
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch {
    const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select();
    try { document.execCommand("copy"); toast("Copied"); } catch { btn.textContent = "Select and copy"; }
    t.remove();
  }
}

// ---- changes -----------------------------------------------------------------------------
function changed(key = ""){ save(); remember(key); build(); render(); }

function bump(id: string, dir: number){
  const lab = cur();
  if (id.startsWith("p.")) {
    const [, si, key] = id.split("."), e = lab.events[+si], r = resolve(e.use, lib)!, q = r.kind.params.find(x => x.k === key)!;
    e.p[key] = Math.round(clamp((e.p[key] ?? r.p[key] ?? 0) + dir * q.step, q.min, q.max) * 100) / 100;
    if (e.p[key] === r.p[key]) delete e.p[key];
  } else if (id.startsWith("d.")) {
    const key = id.slice(2), r = resolve(draft.base, lib)!, q = r.kind.params.find(x => x.k === key)!;
    draft.p[key] = Math.round(clamp((draft.p[key] ?? r.p[key] ?? 0) + dir * q.step, q.min, q.max) * 100) / 100;
    if (draft.p[key] === r.p[key]) delete draft.p[key];
  } else if (id === "b.w") evBoard.w = clamp(evBoard.w + dir, 4, 12);
  else if (id === "b.h") evBoard.h = clamp(evBoard.h + dir, 3, 8);
  else if (id === "b.beat") evBoard.beat = clamp(evBoard.beat + dir, 2, 8);
  else if (id === "b.loop") evBoard.loop = clamp(evBoard.loop + dir * 4, 8, 200);
  else if (id === "w") lab.w = clamp(lab.w + dir, 4, 12);
  else if (id === "h") lab.h = clamp(lab.h + dir, 3, 8);
  else if (id === "beat") lab.beat = clamp(lab.beat + dir, 2, 8);
  else if (id === "survive") lab.survive = clamp(lab.survive + dir * 4, 8, 400);
  changed(id);
}

/** renaming a library event also renames it in every level and entry that uses it */
function renameEvent(oldName: string, name: string){
  for (const e of lib) { if (e.name === oldName) e.name = name; if (e.base === oldName) e.base = name; }
  for (const l of levels) for (const e of l.events) if (e.use === oldName) e.use = name;
}

let repeat = 0;
function stopRepeat(){ clearTimeout(repeat); repeat = 0; }
for (const ev of ["pointerup", "pointercancel", "blur"]) window.addEventListener(ev, stopRepeat);

function newLevel(m: LabMode){
  const n = levels.filter(l => l.mode === m).length + 1;
  const l = structuredClone(BLANK); l.mode = m; l.name = `${modeInfo(m).name} ${n}`; l.id = `lab-${modeInfo(m).prefix}${n}`;
  if (m === "destination") l.goal = [Math.floor(l.w / 2), 0];
  levels.push(l); lvSel = levels.length - 1; open = -1; tab = "level"; from = 0;
  tool = m === "collect" || m === "sequence" ? "light" : "play";
  folded["lv.place"] = false;
  if (lvFilter !== "all" && lvFilter !== m) lvFilter = m;
  changed(); toast(`New ${esc(modeInfo(m).name)} level`);
}

function wire(){
  const root = document;
  const all = (sel: string, fn: (el: HTMLElement, e: Event) => void) => root.querySelectorAll<HTMLElement>(`#list ${sel}, #panel ${sel}`).forEach(el => el.onclick = e => fn(el, e));
  const one = (id: string, fn: () => void) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  // folding sections
  all("[data-fold]", el => { const id = el.dataset.fold!; folded[id] = !folded[id]; save(); render(); });
  // steppers: hold to keep counting. Each count redraws the panel, so the button under the
  // finger is replaced: the repeat is stopped by any release anywhere, not by the button
  root.querySelectorAll<HTMLElement>("#panel [data-up], #panel [data-dn]").forEach(el => {
    const id = el.dataset.up ?? el.dataset.dn!, dir = el.dataset.up ? 1 : -1;
    el.onpointerdown = e => {
      e.preventDefault(); stopRepeat(); bump(id, dir);
      const again = (d: number) => { repeat = window.setTimeout(() => { bump(id, dir); again(70); }, d); };
      again(380);
    };
  });
  all("[data-set]", el => {
    const id = el.dataset.set!, v = +el.dataset.v!;
    let curV: number;
    if (id.startsWith("p.")) { const [, si, key] = id.split("."), e = cur().events[+si]; curV = e.p[key] ?? resolve(e.use, lib)!.p[key] ?? 0; }
    else { const key = id.slice(2); curV = draft.p[key] ?? resolve(draft.base, lib)!.p[key] ?? 0; }
    if (v !== curV) bump(id, v - curV);
  });
  // search boxes keep their focus while the list redraws
  const search = (id: string, set: (v: string) => void) => {
    const q = document.getElementById(id) as HTMLInputElement | null;
    if (q) q.oninput = () => { const pos = q.selectionStart; set(q.value); render(); const n = document.getElementById(id) as HTMLInputElement; n.focus(); n.setSelectionRange(pos, pos); };
  };
  search("evQ", v => { evSearch = v; });
  search("lvQ", v => { lvSearch = v; });
  // ---- events
  all("[data-ev]", el => { void openEvent(el.dataset.ev!); });
  one("evSave", () => {
    const e = lib.find(x => x.name === evSel); if (!e) return;
    e.base = draft.base; e.p = { ...draft.p };
    if (draft.note) e.note = draft.note; else delete e.note;
    const used = usedBy(evSel).length;
    changed(); toast(`Saved ${esc(evSel)}${used ? `: ${used} level${used > 1 ? "s" : ""} changed too` : ""}`, { undo: true });
  });
  one("evRevert", async () => {
    if (!(await ask("Revert your changes?", `Your unsaved changes to <b>${esc(evSel)}</b> go back to what is saved.`, "Revert"))) return;
    draft = draftOf(evSel); changed();
  });
  const nameNow = () => ($<HTMLInputElement>("saveName")?.value || "").trim();
  const nameOk = (n: string) => {
    saveName = n;
    if (!NAME_RE.test(n)) { toast("A name is one word of letters and digits", { bad: true }); return false; }
    if (kindById.has(n) || lib.some(x => x.name === n)) { toast(`“${esc(n)}” is taken`, { bad: true }); return false; }
    return true;
  };
  one("evSaveAs", () => {
    const n = nameNow(); if (!nameOk(n)) return;
    lib.push({ name: n, base: draft.base, p: { ...draft.p }, ...(draft.note ? { note: draft.note } : {}) });
    evSel = n; draft = draftOf(n); saveName = ""; changed(); toast(`Saved as ${esc(n)}`, { undo: true });
  });
  one("evRename", async () => {
    const n = nameNow(); if (!nameOk(n)) return;
    const used = usedBy(evSel);
    if (used.length && !(await ask(`Rename ${evSel} to ${n}?`, `It is renamed everywhere it is used: ${used.map(esc).join(", ")}.`, "Rename", false))) return;
    renameEvent(evSel, n); evSel = n; saveName = ""; changed(); toast(`Renamed to ${esc(n)}`, { undo: true });
  });
  one("evDel", async () => {
    const used = usedBy(evSel);
    if (used.length) { toast(`Still used in ${used.map(esc).join(", ")}: remove it there first`, { bad: true }); return; }
    if (lib.some(e => e.base === evSel)) { toast("Other events are based on it", { bad: true }); return; }
    if (!(await ask(`Delete ${evSel}?`, "It is taken out of your library.", "Delete"))) return;
    const gone = evSel;
    lib = lib.filter(e => e.name !== evSel);
    evSel = lib[0]?.name || "wave"; draft = draftOf(evSel); changed(); toast(`Deleted ${esc(gone)}`, { undo: true });
  });
  one("evUse", () => {
    const i = +($<HTMLSelectElement>("evTo").value), lv = levels[i];
    const own = lib.some(x => x.name === evSel);
    lv.events.push({ use: evSel, p: own ? {} : { ...draft.p }, on: true });
    lvSel = i; changed(); toast(`Added ${esc(evSel)} to “${esc(lv.name)}”`, { undo: true });
  });
  const noteIn = document.getElementById("evNote") as HTMLInputElement | null;
  if (noteIn) noteIn.oninput = () => { draft.note = noteIn.value.trim(); const s = document.getElementById("evSave") as HTMLButtonElement; if (s) { s.disabled = !draftDirty(); s.classList.toggle("pri", draftDirty()); } };
  one("libApply", async () => {
    const { lib: l, problems } = parseLibrary($<HTMLTextAreaElement>("libText").value);
    if (problems.length) { applyNote = `<span class="bad">${problems.map(p => `${p.line ? "Line " + p.line + ": " : ""}${esc(p.msg)}`).join("<br>")}</span>`; render(); return; }
    const gone = levels.flatMap(lv => lv.events.filter(e => !resolve(e.use, l)).map(e => `${e.use} (${lv.name})`));
    if (gone.length) { applyNote = `<span class="bad">Levels still use ${gone.map(esc).join(", ")}.</span>`; render(); return; }
    if (!(await ask("Replace the library?", "Your library becomes the text. Levels that use changed events change too.", "Apply", false))) return;
    lib = l; if (!resolve(evSel, lib)) evSel = "wave";
    draft = draftOf(evSel); applyNote = ""; changed(); toast("Library saved", { undo: true });
  });
  one("libCopy", () => copy(libraryScript(lib), $("libCopy")));
  // ---- levels list
  all("[data-filter]", el => { lvFilter = el.dataset.filter as typeof lvFilter; save(); render(); });
  all("[data-lv]", el => { lvSel = +el.dataset.lv!; open = -1; solo = -1; from = 0; applyNote = ""; save(); build(); render(); });
  one("lvNew", () => {
    if (lvFilter !== "all") { newLevel(lvFilter); return; }
    showDialog(`<h2>New level</h2><p class="hint">Which mode?</p><div class="modes">${MODES.map(m => `<button data-nm="${m.id}" style="--m:${ACCENT[m.id]}"><b>${m.name}</b><small>${esc(m.rule)}</small></button>`).join("")}</div><div class="acts end"><button data-close>Cancel</button></div>`);
    $("dlgBody").querySelectorAll<HTMLElement>("[data-nm]").forEach(b => b.onclick = () => { closeDialog(null); newLevel(b.dataset.nm as LabMode); });
  });
  all("[data-mode]", el => {
    const lv = cur(), m = el.dataset.mode as LabMode;
    if (lv.mode === m) return;
    lv.mode = m;
    if (m === "destination" && !lv.goal) lv.goal = [Math.floor(lv.w / 2), 0];
    if ((m === "collect" || m === "sequence") && !lv.lights.length) { tool = "light"; folded["lv.place"] = false; }
    else if (tool === "goal" || tool === "light") tool = "play";
    from = 0; changed(); toast(`Now a ${esc(modeInfo(m).name)} level`, { undo: true });
  });
  all("[data-tool]", el => { tool = el.dataset.tool as Tool; render(); });
  one("clearPts", async () => {
    const lv = cur(), what = lv.mode === "destination" ? "the goal" : `all ${placed(lv).lights.length} lights`;
    if (!(await ask(`Clear ${what}?`, `From “${esc(lv.name)}”.`, "Clear"))) return;
    if (lv.mode === "destination") lv.goal = null; else lv.lights = [];
    changed(); toast(`Cleared ${what}`, { undo: true });
  });
  one("lvDup", () => { const l = structuredClone(cur()); l.name += " copy"; l.id = l.id ? l.id + "b" : ""; levels.splice(lvSel + 1, 0, l); lvSel++; changed(); toast("Duplicated", { undo: true }); });
  // up and down move a level among the levels of its own mode
  const moveIn = (dir: -1 | 1) => {
    const m = cur().mode;
    let j = lvSel + dir;
    while (j >= 0 && j < levels.length && levels[j].mode !== m) j += dir;
    if (j < 0 || j >= levels.length) return;
    [levels[j], levels[lvSel]] = [levels[lvSel], levels[j]]; lvSel = j; changed();
  };
  one("lvUp", () => moveIn(-1));
  one("lvDn", () => moveIn(1));
  one("lvDel", async () => {
    const lv = cur();
    if (!(await ask(`Delete “${lv.name}”?`, `The ${esc(modeInfo(lv.mode).name)} level and its ${lv.events.length} event${lv.events.length === 1 ? "" : "s"} are removed. Undo can bring it back.`, "Delete level"))) return;
    levels.splice(lvSel, 1);
    if (!levels.length) { const l = structuredClone(BLANK); l.id = "lab1"; levels.push(l); }
    lvSel = clamp(lvSel, 0, levels.length - 1); open = -1; solo = -1; changed(); toast(`Deleted “${esc(lv.name)}”`, { undo: true });
  });
  one("lvExport", () => { void exportAll(); });
  one("lvImport", openImport);
  // ---- level panel
  all("[data-tab]", el => { tab = el.dataset.tab as LvTab; applyNote = ""; render(); });
  all("[data-open]", (el, e) => {
    const t = e.target as HTMLElement, i = +el.dataset.open!, lab = cur();
    if (t.dataset.tog !== undefined) { lab.events[i].on = !lab.events[i].on; changed(); return; }
    open = open === i ? -1 : i; render();
  });
  all("[data-del]", async el => {
    const i = +el.dataset.del!, lab = cur(), e = lab.events[i];
    if (!(await ask(`Remove ${e.use}?`, `From “${esc(lab.name)}”.`, "Remove"))) return;
    lab.events.splice(i, 1); if (solo === i) solo = -1; else if (solo > i) solo--; open = -1;
    changed(); toast(`Removed ${esc(e.use)}`, { undo: true });
  });
  all("[data-solo]", el => { const i = +el.dataset.solo!; solo = solo === i ? -1 : i; build(); render(); });
  all("[data-reset]", async el => {
    const i = +el.dataset.reset!, e = cur().events[i];
    if (!(await ask(`Reset ${e.use}'s numbers?`, `It goes back to what <b>${esc(e.use)}</b> means in the library.`, "Reset"))) return;
    e.p = {}; changed(); toast("Numbers reset", { undo: true });
  });
  all("[data-dup]", el => { const i = +el.dataset.dup!; cur().events.splice(i + 1, 0, structuredClone(cur().events[i])); open = i + 1; changed(); });
  all("[data-upev]", el => { const i = +el.dataset.upev!, ev = cur().events; if (i > 0) { [ev[i - 1], ev[i]] = [ev[i], ev[i - 1]]; open = i - 1; changed(); } });
  all("[data-dnev]", el => { const i = +el.dataset.dnev!, ev = cur().events; if (i < ev.length - 1) { [ev[i + 1], ev[i]] = [ev[i], ev[i + 1]]; open = i + 1; changed(); } });
  all("[data-goev]", async el => {
    if (draftDirty() && !(await ask("Leave unsaved changes?", `Your changes to <b>${esc(evSel)}</b> in Events aren't saved.`, "Discard changes"))) return;
    room = "events"; evSel = el.dataset.goev!; draft = draftOf(evSel); from = 0; solo = -1; save(); build(); render();
  });
  one("addBtn", pickEvent);
  const nm = document.getElementById("lvName") as HTMLInputElement | null;
  if (nm) nm.onchange = () => { cur().name = nm.value.trim() || "Untitled"; changed(); };
  const idIn = document.getElementById("lvId") as HTMLInputElement | null;
  if (idIn) idIn.onchange = () => {
    const v = idIn.value.trim();
    if (v && !/^[a-zA-Z][\w-]*$/.test(v)) { idIn.value = cur().id; toast("An id is one word, like d1", { bad: true }); return; }
    if (v && levels.some((l, i) => i !== lvSel && l.id === v)) toast(`Another level already has the id ${esc(v)}`, { bad: true });
    cur().id = v; changed();
  };
  one("lvApply", async () => {
    const { lv, problems } = parseLevelScript($<HTMLTextAreaElement>("lvText").value, lib);
    if (!(await ask("Replace this level with the text?", `“${esc(cur().name)}” becomes what the text says${problems.length ? `, but ${problems.length} line${problems.length > 1 ? "s have" : " has"} problems and will be skipped` : ""}.`, "Apply", !!problems.length))) return;
    levels[lvSel] = lv; solo = -1; open = -1; from = 0;
    applyNote = problems.length ? `<span class="bad">${problems.map(p => `Line ${p.line}: ${esc(p.msg)}`).join("<br>")}</span>` : "";
    changed(); toast("Applied", { undo: true });
  });
  one("lvCopy", () => copy(levelScript(cur(), lib), $("lvCopy")));
  all("[data-prove]", el => {
    el.textContent = "Checking…";
    setTimeout(() => { check(cur(), +el.dataset.prove!); render(); renderListOnly(); }, 20);
  });
  one("watch", () => {
    const c = [2, 3, 4].map(k => known(cur(), k)).find(x => x?.actions); if (!c) return;
    from = 0; solo = -1; build(); proof = c.actions; restart(true); paused = false; syncBar();
  });
  one("defCopy", () => copy(defText(cur()), $("defCopy")));
}

// ---- top bar -------------------------------------------------------------------------------
function syncBar(){
  $("bPlay").textContent = paused ? "▶" : "❚❚";
  $("bSpeed").textContent = `${speed}×`;
  $("bGod").classList.toggle("on", god);
  $("bFrom").textContent = from ? `start: beat ${from} ×` : "start: beat 0";
  ($("bUndo") as HTMLButtonElement).disabled = !undoStack.length;
  ($("bRedo") as HTMLButtonElement).disabled = !redoStack.length;
}
function clockText(){
  const b = Math.floor(run.tick / LV.beat), lab = active();
  const what = room === "events" ? `Event ${evSel}` : lab.name;
  const goal = room !== "levels" || lab.mode === "survival" ? "" : lab.mode === "destination" ? " · reach the goal" : ` · lights ${run.got}/${LV.items.length}`;
  return `${what} · beat ${b}${lab.mode === "survival" || room === "events" ? `/${lab.survive}` : ""}${goal} · ${(run.tick * TICK_MS / 1000).toFixed(1)} s` + (proof ? " · proof" : god ? ` · hits ${hits}` : best ? ` · best ${Math.floor(best / LV.beat)}` : "") + (solo >= 0 ? ` · solo ${lab.events[solo]?.use}` : "");
}

// ---- start -------------------------------------------------------------------------------
function init(){
  const before = snapCur;
  addNewPacks();
  if (snapNow() !== before) { save(); undoStack.push(before); snapCur = snapNow(); }
  build(); render();
  const stage = $("stage");
  stage.addEventListener("pointerdown", e => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    if (room === "levels" && tool !== "play") { const t = tileAt(e.clientX - r.left, e.clientY - r.top); if (t) place(t); return; }
    if (paused && run.status === "play") { paused = false; syncBar(); return; }
    tap(e.clientX - r.left < r.width / 2 ? 0 : 1);
  });
  document.querySelectorAll<HTMLElement>(".rooms [data-room]").forEach(b => b.onclick = () => {
    room = b.dataset.room as Room; from = 0; solo = -1; open = -1; applyNote = ""; save(); build(); render();
  });
  // keys by position (e.code), so A / D work on any layout, Ukrainian included
  const KEYS: Record<string, () => void> = {
    KeyA: () => tap(0), ArrowLeft: () => tap(0), KeyF: () => tap(0),
    KeyD: () => tap(1), ArrowRight: () => tap(1), KeyJ: () => tap(1),
    KeyR: () => restart(),
    Space: () => { paused = !paused; syncBar(); },
  };
  document.addEventListener("keydown", e => {
    const t = e.target as HTMLElement;
    if (t.closest?.("textarea,input,select")) { if ((e.key === "Enter" && t.tagName === "INPUT") || e.key === "Escape") t.blur(); return; }
    if (!$("dlg").hidden) {
      if (e.key === "Escape") { e.preventDefault(); closeDialog(null); }
      else if (e.key === "Enter" && document.getElementById("dlgYes")) { e.preventDefault(); closeDialog("yes"); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyY") { e.preventDefault(); redo(); return; }
    const fn = KEYS[e.code];
    if (!fn || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (!e.repeat) fn();
  }, true);
  const grab = () => { const a = document.activeElement as HTMLElement | null; if (!a?.closest("textarea,input,select,#dlg")) { a?.blur?.(); window.focus(); } };
  window.focus();
  document.addEventListener("pointerup", () => setTimeout(grab, 0));
  $("bPlay").onclick = () => { paused = !paused; syncBar(); };
  $("bRestart").onclick = () => restart();
  $("bSpeed").onclick = () => { speed = speed === 1 ? 0.5 : speed === 0.5 ? 0.25 : 1; syncBar(); };
  $("bGod").onclick = () => { god = !god; syncBar(); restart(); };
  $("bFrom").onclick = () => { from = 0; restart(); syncBar(); };
  $("bBackup").onclick = openBackup;
  $("dlg").addEventListener("pointerdown", e => { if (e.target === $("dlg")) closeDialog(null); });
  $("bUndo").onclick = undo;
  $("bRedo").onclick = redo;
  const tl = $<HTMLCanvasElement>("tl");
  tl.addEventListener("pointerdown", e => {
    const r = tl.getBoundingClientRect(), B = Math.max(active().survive, 8);
    from = clamp(Math.round(((e.clientX - r.left - TL.pad) / (r.width - TL.pad * 2)) * B), 0, active().survive - 1);
    proof = null; restart(); syncBar();
  });
  let last = performance.now();
  const frame = (t: number) => {
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    step(dt);
    drawBoard($<HTMLCanvasElement>("board"));
    drawTimeline(tl);
    $("clock").textContent = clockText();
    $("clock").classList.toggle("hit", now - hitAt < 0.4 || run.status === "dead");
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
init();
