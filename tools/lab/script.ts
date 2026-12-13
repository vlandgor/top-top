import type { LevelDef, Mode, SafeDef, SentryDef, SweepDef } from "../../src/core/types";
import { OLD_NAMES, kindById, resolve, showValue, toSafe, toSentry, toSweep, type Entry, type Kind } from "./library";

// ---------------------------------------------------------------------------
// SCRIPT — a level and the library as plain text, so they can be written by hand, pasted
// into a chat and read back:
//
//   name Hot Floor
//   id s1
//   mode collect                    (destination, collect, sequence or survival)
//   board 9x6        beat 4        survive 48      start 3,5
//   goal 4,0                        (destination)
//   lights 1,1 6,2 3,4              (collect; in sequence, in order: the first is 1)
//   wave dir=left start=4 every=10
//   ~rain start=12 every=3          (a ~ switches an event off)
//
// Library lines:   slowRain = rain every=5 density=0.15   # a note
// A choice is written as its word (dir=left, path=loop). Old names from before the kinds were
// merged (waveDown, snake, stripes…) are read as the kind they became.
// ---------------------------------------------------------------------------

export interface Ev { use: string; p: Record<string, number>; on: boolean }
/** the modes a lab level can be: the game's own rules decide each one */
export type LabMode = Extract<Mode, "destination" | "collect" | "sequence" | "survival">;
export const MODES: { id: LabMode; name: string; rule: string; prefix: string }[] = [
  { id: "destination", name: "Destination", rule: "Get either boot onto the goal.", prefix: "d" },
  { id: "collect", name: "Collect All", rule: "Pick up every light, in any order.", prefix: "c" },
  { id: "sequence", name: "Sequence", rule: "Pick up the numbered lights in order; the wrong one is a fall.", prefix: "s" },
  { id: "survival", name: "Survival", rule: "Stay alive until the clock runs out.", prefix: "r" },
];
export const modeInfo = (m: LabMode) => MODES.find(x => x.id === m)!;

export interface LabLevel {
  /** the level's id in the game, e.g. "s1" */
  id: string;
  mode: LabMode;
  /** destination: the goal tile */
  goal: [number, number] | null;
  /** collect / sequence: the lights; in sequence their order is the order to pick them up */
  lights: [number, number][];
  name: string; w: number; h: number; beat: number;
  /** survival: beats to stay alive. Other modes have no clock: this is how far the timeline
   *  and the solver look (a level that can't be cleared by then counts as not clearable) */
  survive: number;
  /** the left boot; the right one starts beside it. null = bottom middle */
  start: [number, number] | null;
  events: Ev[];
}
export interface Problem { line: number; msg: string }

export const BLANK: LabLevel = { id: "", mode: "survival", goal: null, lights: [], name: "Untitled", w: 9, h: 6, beat: 4, survive: 48, start: null, events: [] };

const num = (s: string) => { const v = Number(s); return Number.isFinite(v) ? v : NaN; };
const fmt = (v: number) => Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);

/** key=value pairs as written; a value is a number, or a word for a choice */
function kv(tokens: string[], line: number, out: Problem[]): Record<string, string> {
  const p: Record<string, string> = {};
  for (const t of tokens) {
    const m = /^([a-zA-Z]+)=(-?[\d.]+|[a-zA-Z]+)$/.exec(t);
    if (!m) { out.push({ line, msg: `"${t}" should look like key=number or key=word` }); continue; }
    p[m[1]] = m[2];
  }
  return p;
}

/** an old name (waveDown, snake…) to the kind it became, with the settings that pick it */
function renamed(name: string): [string, Record<string, number>] {
  const o = OLD_NAMES[name];
  return o ? [o[0], { ...o[1] }] : [name, {}];
}

/** written values to numbers, checked against the kind's settings */
function settle(use: string, raw: Record<string, string>, pre: Record<string, number>, lib: Entry[], line: number, out: Problem[]): Record<string, number> {
  const p: Record<string, number> = { ...pre };
  const r = resolve(use, lib);
  if (!r) { out.push({ line, msg: `no event called "${use}"` }); return p; }
  for (const [k, v] of Object.entries(raw)) {
    const q = r.kind.params.find(x => x.k === k);
    if (!q) { out.push({ line, msg: `${use} has no "${k}" (it has ${r.kind.params.map(x => x.k).join(", ")})` }); continue; }
    if (q.opts) {
      const i = q.opts.indexOf(v);
      if (i >= 0) p[k] = i;
      else if (!Number.isNaN(num(v)) && q.opts[num(v)] !== undefined) p[k] = num(v);
      else out.push({ line, msg: `${k} is one of: ${q.opts.join(", ")}` });
    } else if (!Number.isNaN(num(v))) p[k] = num(v);
    else out.push({ line, msg: `${k} is a number` });
  }
  // an old name's own settings that match what the kind means anyway are left out
  for (const k of Object.keys(pre)) if (raw[k] === undefined && r.p[k] === pre[k]) delete p[k];
  return p;
}

const write = (k: Kind | undefined, key: string, v: number) => k ? showValue(k, key, v) : fmt(v);

export function parseLevelScript(text: string, lib: Entry[]): { lv: LabLevel; problems: Problem[] } {
  const lv: LabLevel = structuredClone(BLANK);
  const problems: Problem[] = [];
  text.split("\n").forEach((raw, i) => {
    const line = i + 1, s = raw.replace(/#.*/, "").trim();
    if (!s) return;
    const head = /^(name|id)\s+(.+)$/.exec(s);
    if (head) {
      if (head[1] === "name") lv.name = head[2].trim();
      else if (/^[a-zA-Z][\w-]*$/.test(head[2].trim())) lv.id = head[2].trim();
      else problems.push({ line, msg: "an id is one word, like s1" });
      return;
    }
    // settings can share a line: board 9x6 beat 4 survive 48 start 3,5
    const t = s.split(/\s+/);
    if (t[0] === "mode") {
      if (MODES.some(m => m.id === t[1])) lv.mode = t[1] as LabMode;
      else problems.push({ line, msg: `mode is one of: ${MODES.map(m => m.id).join(", ")}` });
      return;
    }
    if (t[0] === "goal" || t[0] === "lights") {
      const pts: [number, number][] = [];
      for (const v of t.slice(1)) { const m = /^(\d+),(\d+)$/.exec(v); if (m) pts.push([+m[1], +m[2]]); else problems.push({ line, msg: `"${v}" should look like 3,5` }); }
      if (t[0] === "goal") lv.goal = pts[0] ?? null; else lv.lights.push(...pts);
      return;
    }
    if (["board", "beat", "survive", "start"].includes(t[0])) {
      for (let j = 0; j < t.length; j += 2) {
        const key = t[j], v = t[j + 1] ?? "";
        if (key === "board") { const m = /^(\d+)x(\d+)$/.exec(v); if (m) { lv.w = Math.max(4, Math.min(12, +m[1])); lv.h = Math.max(3, Math.min(8, +m[2])); } else problems.push({ line, msg: "board should look like 9x6" }); }
        else if (key === "beat") { const b = num(v); if (b >= 2 && b <= 8) lv.beat = Math.round(b); else problems.push({ line, msg: "beat is ticks per beat, 2–8 (4 = 120 bpm)" }); }
        else if (key === "survive") { const b = num(v); if (b >= 4) lv.survive = Math.round(b); else problems.push({ line, msg: "survive is beats, at least 4" }); }
        else if (key === "start") { const m = /^(\d+),(\d+)$/.exec(v); if (m) lv.start = [+m[1], +m[2]]; else problems.push({ line, msg: "start should look like 3,5" }); }
        else problems.push({ line, msg: `unknown setting "${key}"` });
      }
      return;
    }
    const on = !t[0].startsWith("~");
    const [use, pre] = renamed(t[0].replace(/^~/, ""));
    lv.events.push({ use, p: settle(use, kv(t.slice(1), line, problems), pre, lib, line, problems), on });
  });
  return { lv, problems };
}

/** only the settings that differ from what the name already means */
export function evLine(e: Ev, lib: Entry[]): string {
  const r = resolve(e.use, lib), base = r?.p || {};
  const parts = Object.entries(e.p).filter(([k, v]) => base[k] !== v).map(([k, v]) => `${k}=${write(r?.kind, k, v)}`);
  return `${e.on ? "" : "~"}${e.use}${parts.length ? " " + parts.join(" ") : ""}`;
}

export function levelScript(lv: LabLevel, lib: Entry[]): string {
  const head = `name ${lv.name}\n${lv.id ? `id ${lv.id}\n` : ""}mode ${lv.mode}\nboard ${lv.w}x${lv.h} beat ${lv.beat} survive ${lv.survive}${lv.start ? ` start ${lv.start[0]},${lv.start[1]}` : ""}`
    + (lv.mode === "destination" && lv.goal ? `\ngoal ${lv.goal[0]},${lv.goal[1]}` : "")
    + ((lv.mode === "collect" || lv.mode === "sequence") && lv.lights.length ? `\nlights ${lv.lights.map(p => p.join(",")).join(" ")}` : "");
  return head + "\n" + lv.events.map(e => evLine(e, lib)).join("\n") + "\n";
}

export function parseLibrary(text: string): { lib: Entry[]; problems: Problem[] } {
  const lib: Entry[] = [], problems: Problem[] = [];
  const raws: { raw: Record<string, string>; pre: Record<string, number>; line: number }[] = [];
  text.split("\n").forEach((rawLine, i) => {
    const line = i + 1, note = /#(.*)$/.exec(rawLine)?.[1]?.trim(), s = rawLine.replace(/#.*/, "").trim();
    if (!s) return;
    const m = /^([a-zA-Z]\w*)\s*=\s*([a-zA-Z]\w*)(.*)$/.exec(s);
    if (!m) { problems.push({ line, msg: "should look like  myName = rain every=5" }); return; }
    if (kindById.has(m[1])) { problems.push({ line, msg: `"${m[1]}" is a built-in name` }); return; }
    if (lib.some(e => e.name === m[1])) { problems.push({ line, msg: `"${m[1]}" is defined twice` }); return; }
    const [base, pre] = renamed(m[2]);
    raws.push({ raw: kv(m[3].trim().split(/\s+/).filter(Boolean), line, problems), pre, line });
    lib.push({ name: m[1], base, p: {}, ...(note ? { note } : {}) });
  });
  // settings are read once every entry is known, since an entry can be based on a later one
  lib.forEach((e, i) => { e.p = settle(e.base, raws[i].raw, raws[i].pre, lib, raws[i].line, problems); });
  return { lib, problems };
}

export function libraryScript(lib: Entry[]): string {
  return lib.map(e => {
    const k = resolve(e.base, lib)?.kind;
    return `${e.name} = ${e.base}${Object.entries(e.p).map(([key, v]) => ` ${key}=${write(k, key, v)}`).join("")}${e.note ? `   # ${e.note}` : ""}`;
  }).join("\n") + "\n";
}

/** the left boot's start: given, or the bottom middle */
export function startOf(lv: LabLevel): [number, number] {
  if (lv.start) return [Math.max(0, Math.min(lv.w - 2, lv.start[0])), Math.max(0, Math.min(lv.h - 1, lv.start[1]))];
  return [Math.floor(lv.w / 2) - 1, lv.h - 1];
}

/** what a level still needs before it can be played in its mode, or "" */
export function missing(lv: LabLevel): string {
  if (lv.mode === "destination" && !placed(lv).goal) return "Place a goal (Goal tool, then click the board).";
  if ((lv.mode === "collect" || lv.mode === "sequence") && !placed(lv).lights.length) return "Place some lights (Light tool, then click the board).";
  return "";
}

/** the goal and lights that are on the board and not under the start: what the level really has */
export function placed(lv: LabLevel){
  const [ax, ay] = startOf(lv);
  const ok = ([x, y]: [number, number]) => x >= 0 && y >= 0 && x < lv.w && y < lv.h && !(y === ay && (x === ax || x === ax + 1));
  const seen = new Set<string>();
  const lights = lv.lights.filter(p => ok(p) && !seen.has(p.join()) && seen.add(p.join()) && !(lv.goal && p[0] === lv.goal[0] && p[1] === lv.goal[1]));
  return { goal: lv.goal && ok(lv.goal) ? lv.goal : null, lights: lv.mode === "sequence" ? lights.slice(0, 9) : lights };
}

/** the level as the game writes it: a LevelDef of its mode, with the events resolved */
export function toLevelDef(lv: LabLevel, lib: Entry[], only?: (e: Ev, i: number) => boolean): LevelDef {
  const rows = Array.from({ length: lv.h }, () => ".".repeat(lv.w).split(""));
  const [ax, ay] = startOf(lv);
  rows[ay][ax] = "A"; rows[ay][ax + 1] = "B";
  const pl = placed(lv);
  if (lv.mode === "destination" && pl.goal) rows[pl.goal[1]][pl.goal[0]] = "G";
  if (lv.mode === "collect") for (const [x, y] of pl.lights) rows[y][x] = "o";
  if (lv.mode === "sequence") pl.lights.forEach(([x, y], i) => { rows[y][x] = String(i + 1); });
  const def: LevelDef = { id: lv.id || "lab", name: lv.name, mode: lv.mode, beat: lv.beat, map: rows.map(r => r.join("")) };
  if (lv.mode === "survival") def.survive = lv.survive;
  const sweeps: SweepDef[] = [], sentries: SentryDef[] = [], safes: SafeDef[] = [];
  lv.events.forEach((e, i) => {
    if (!e.on || (only && !only(e, i))) return;
    const r = resolve(e.use, lib); if (!r) return;
    const p = { ...r.p, ...e.p };
    if (r.kind.sentry) sentries.push(toSentry(p, lv.w, lv.h));
    else if (r.kind.safe) safes.push(toSafe(p));
    else sweeps.push(toSweep(r.kind, p));
  });
  if (sweeps.length) def.sweeps = sweeps;
  if (sentries.length) def.sentries = sentries;
  if (safes.length) def.safes = safes;
  return def;
}

/** a pack, in the Backup text format (## library, then ## level blocks): its library and levels */
export function readPack(text: string){
  const blocks = text.split(/^## /m).slice(1);
  const libBlock = blocks.find(b => b.startsWith("library"));
  const lib = parseLibrary((libBlock || "library\n").replace(/^library\n/, "")).lib;
  const levels = blocks.filter(b => b.startsWith("level")).map(b => parseLevelScript(b.replace(/^level\n/, ""), lib));
  return { lib, levels };
}
