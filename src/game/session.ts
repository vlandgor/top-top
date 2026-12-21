import type { Boot, Level, LevelDef, Run, Vec } from "../core/types";
import { parseLevel } from "../levels/parse";
import { playedDaily } from "./unlocks";
import { roomsOf } from "../levels/rooms";
import { sfx } from "../audio/audio";
import { save, writeSave } from "../storage/save";
import { advance, canPress, newRun, objectiveMet, press } from "./rules";
import { ownsMode, unlockAll } from "../storage/wallet";
import { E, endlessStep, endlessTick, seedOf, startEndless, today } from "./endless";
import { endlessLevel } from "../levels/endless";
import { arrival, END, keepFinds, leaveRoom, newWing, roomOf, type WingDef, type WingState } from "./wing";

// ---------------------------------------------------------------------------
// SESSION — the live game around the pure rules: real time, input buffering, instant retry,
// attempts and results. Rendering and menus read S; only this file changes it.
// Rooms are free to play, as often as you like. Endless is one free run a day
// (startEndlessRun) on the day's board: its steps score points, and a hit ends the run.
// ---------------------------------------------------------------------------

/** one tick of game time. hazards step every lv.beat ticks (4 by default: 120 bpm) */
export const TICK_MS = 125;
/** how long the death flash shows before the level restarts by itself */
export const RETRY_MS = 380;

export type Screen = "menu" | "play" | "paused" | "won";

export interface SwingAnim {
  t0: number;                 // seconds
  idx: Boot;                  // which boot was pressed
  pivot: Vec;                 // the other boot, which stayed put
  from: Vec; to: Vec;         // the pressed boot
  back: boolean;              // it stepped back because the edge was in the way
}

export const S = {
  screen: "menu" as Screen,
  def: null as LevelDef | null,
  lv: null as Level | null,
  run: null as Run | null,
  /** ms into the current tick */
  acc: 0,
  /** a press that arrived when this tick had taken all it can: 0 none, 1 left, 2 right */
  buffered: 0 as 0 | 1 | 2,
  attempt: 1,
  /** seconds, from the frame loop */
  now: 0,
  deadAt: 0,
  wonAt: 0,
  /** seconds at which each item index was picked up, for the pop animation */
  pickedAt: new Map<number, number>(),
  anim: null as SwingAnim | null,
  lastBeat: -1,
  /** seconds at which this room's doors opened, for First Steps' wave of light; null before, or if they always were */
  openedAt: null as number | null,
  /** which boots have been pressed in this run (First Steps wakes them one by one) */
  woke: [false, false] as [boolean, boolean],
  /** the last win was this room's first clear (for friends' Activity) */
  first: false,
  onWin: null as null | (() => void),
  /** Endless: the run ended on a hit */
  onEndlessOver: null as null | (() => void),
  /**
   * The Dungeon: the wing being played, where you are in it, and the hits so far this visit.
   * A door's way out slides the next room in from that side (`slide`: seconds it started,
   * and which way); it is null while you play a level or Endless
   */
  wing: null as null | { def: WingDef; st: WingState; hits: number; slide: { t0: number; dx: number; dy: number } | null },
  /** something happened in a dungeon room worth a word: a key, a gem, a shut or locked door */
  onWingNote: null as null | ((note: WingNote) => void),
};

export type WingNote = { kind: "key"; id: string } | { kind: "gem"; found: number; of: number } | { kind: "locked"; id: string } | { kind: "shut" } | { kind: "room" };

/** play a solo level: free, once its mode is owned */
export function enterLevel(def: LevelDef): boolean {
  if (!ownsMode(def.mode)) return false;
  startLevel(def);
  return true;
}

/** the player left the level for a menu */
export function leaveLevel(){ keepEndlessScore(); }

// ---- Endless: one run a day, on a board that is the same for everyone that day ------------
/** today's run hasn't been started yet */
export const endlessOpen = (): boolean => save.endlessDay !== today();
/** what today's run scored (0 if it hasn't been played) */
export const endlessToday = (): number => save.endlessDay === today() ? save.endlessToday || 0 : 0;

/**
 * Start today's Endless run; false if it was already played today. Starting it uses the day
 * up, so leaving mid-run doesn't give another go. `again` (the dev build only) plays the
 * day's board once more, for testing.
 */
export function startEndlessRun(again = false): boolean {
  keepEndlessScore();
  if (!endlessOpen() && !again) return false;
  const day = today();
  if (!again || endlessOpen()) playedDaily(day);
  save.endlessDay = day; save.endlessToday = 0; writeSave();
  startLevel(endlessLevel(seedOf(day)));
  startEndless(S.run!, seedOf(day));
  endlessKept = false;
  return true;
}
export const isEndless = (): boolean => !!S.def?.endless;
/** the current Endless run's score is kept already: a run is scored once, when it ends */
let endlessKept = true;
/** an Endless run that ends any way (a hit, leaving) keeps today's score and may set the best */
function keepEndlessScore(){
  if (!isEndless() || endlessKept) return;
  endlessKept = true;
  save.endlessToday = Math.max(save.endlessToday || 0, E.score);
  if (E.score > (save.endlessBest || 0)) save.endlessBest = E.score;
  writeSave();
}

export function startLevel(def: LevelDef){
  S.wing = null;
  const fresh = S.def?.id !== def.id;
  S.def = def; S.lv = parseLevel(def);
  if (fresh) S.attempt = (save.attempts?.[def.id] || 0) + 1;
  restart();
}

export function restart(){
  if (!S.lv) return;
  const w = S.wing;
  // in the Dungeon a room starts over from the door you came in by: every door is a checkpoint
  S.run = w ? newRun(S.lv, { start: arrival(w.def, w.st), keys: w.st.keys, solved: w.st.solved.includes(w.st.room) }) : newRun(S.lv);
  S.acc = 0;
  if (w) { noted.clear(); onDoor = -1; } S.buffered = 0; S.anim = null; S.deadAt = 0; S.wonAt = 0;
  S.pickedAt.clear(); S.lastBeat = -1;
  S.openedAt = null; S.woke = [false, false];
  S.screen = "play";
}

/** the player pressed a boot's button */
export function input(who: Boot){
  const r = S.run;
  if (S.screen !== "play" || !r) return;
  if (r.status === "dead") { if (!isEndless()) retry(); return; }   // tapping through the flash retries at once
  if (r.status !== "play") return;
  if (canPress(r)) doPress(who); else S.buffered = who === 0 ? 1 : 2;
}

function doPress(who: Boot){
  const r = S.run!;
  const pivot = { ...r.boots[1 - who] }, from = { ...r.boots[who] };
  const before = r.got;
  if (!press(r, who)) return;
  const back = r.last?.result === "back";
  S.woke[who] = true;
  S.anim = { t0: S.now, idx: who, pivot, from, to: { ...r.boots[who] }, back };
  sfx(back ? "bump" : who ? "stepR" : "stepL");
  afterChange(before);
  if (isEndless() && r.status === "play") {
    const n = endlessStep(r, who, S.now);
    if (n) sfx(n > 1 ? "bonus" : "coin");
  }
}

/** pickups, death and win after the rules moved anything */
function afterChange(gotBefore: number){
  const r = S.run!;
  if (r.got > gotBefore) {
    r.taken.forEach((t, i) => { if (t && !S.pickedAt.has(i)) S.pickedAt.set(i, S.now); });
    sfx("pick", r.got);
  }
  if (S.wing) wingFinds();
  // First Steps: the skill opened the door, and it should feel like it
  if (S.wing?.def.then && S.openedAt === null && S.lv!.items.length && r.status !== "dead" && objectiveMet(r)) {
    S.openedAt = S.now;
    sfx(isLastRoom(S.lv!) ? "win" : "bonus");
  }
  if (r.status === "dead") onDeath();
  else if (r.status === "won") onWon();
}

function onDeath(){
  S.deadAt = S.now; S.buffered = 0;
  if (S.wing) {
    // what you found before the hit stays found; the room starts over from its door
    S.wing.st = keepFinds(S.wing.st, S.run!); S.wing.hits++;
    keepWing();
  }
  if (isEndless()) {
    keepEndlessScore();
    sfx("die");
    return;
  }
  bumpAttempts();
  sfx("die");
}

function retry(){ S.attempt++; restart(); }

function onWon(){
  const r = S.run!, id = S.def!.id;
  S.wonAt = S.now;
  if (S.wing) { leftRoom(); return; }
  bumpAttempts();
  save.done = save.done || {};
  const prev = save.done[id];
  // the first clear pays; replays are free and pay nothing
  S.first = !prev;
  const ticks = r.tick;
  if (!prev || r.moves < prev.presses || (r.moves === prev.presses && ticks < prev.ticks)) save.done[id] = { presses: r.moves, ticks };
  writeSave();
  sfx("win");
}

function bumpAttempts(){
  const id = S.def!.id;
  save.attempts = save.attempts || {};
  save.attempts[id] = (save.attempts[id] || 0) + 1;
  writeSave();
}

/** a room whose door is the end of its wing */
export const isLastRoom = (lv: Level): boolean => lv.doors.some(d => d.to === END);

/** advance real time; called every frame with seconds elapsed */
export function update(dt: number){
  S.now += dt;
  const r = S.run;
  if (!r || S.screen !== "play") return;
  if (r.status === "dead") {
    // Endless: the run is over, and its results show after the hit has sunk in
    if (isEndless()) { if (S.now - S.deadAt > 0.9) { S.screen = "won"; S.onEndlessOver?.(); } return; }
    if (S.now - S.deadAt > RETRY_MS / 1000) retry();
    return;
  }
  if (r.status === "won") {
    // a dungeon room left by a door: the next room comes in at once; the end of the wing shows its results
    if (S.wing && (!S.wing.st.cleared || S.wing.def.then)) { if (S.now - S.wonAt > 0.12) { if (S.wing.st.cleared) nextWing(); enterRoom(); } return; }
    if (S.onWin && S.now - S.wonAt > 0.7) { S.screen = "won"; S.onWin(); }
    return;
  }
  S.acc += dt * 1000;
  let n = 0;
  while (S.acc >= TICK_MS && n++ < 8 && r.status === "play") {
    S.acc -= TICK_MS;
    const before = r.got;
    advance(r);
    afterChange(before);
    if (r.status === "play" && isEndless()) endlessTick(r);
    if (r.status === "play" && S.buffered) { const b = S.buffered; S.buffered = 0; doPress(b === 1 ? 0 : 1); }
  }
  const beat = Math.floor(r.tick / r.lv.beat);
  if (beat !== S.lastBeat) { S.lastBeat = beat; if (beat > 0) sfx("beat", beat); }
}

/** game time in fractional ticks, for smooth drawing */
export function tickF(): number { return S.run ? S.run.tick + (S.run.status === "play" ? S.acc / TICK_MS : 0) : 0; }

export function pause(){ if (S.screen === "play" && S.run?.status === "play") S.screen = "paused"; }
export function resume(){ if (S.screen === "paused") S.screen = "play"; }

// ---- progression: the first room of each mode is open; each clear opens the next ----------
/** won alone (save.done) */
export function isDone(id: string): boolean { return !!save.done?.[id]; }
/** a room is cleared once it is won, alone or in a group of any size */
export function isCleared(id: string): boolean {
  return isDone(id) || [2, 3, 4].some(n => save.roomBest?.[`${id}/${n}`] !== undefined);
}
export function isOpen(def: LevelDef): boolean {
  if (unlockAll()) return true;
  const same = roomsOf(def.mode), i = same.findIndex(r => r.id === def.id);
  return i <= 0 || isCleared(same[i - 1].id);
}
export function nextLevel(def: LevelDef): LevelDef | null {
  const same = roomsOf(def.mode);
  return same[same.findIndex(r => r.id === def.id) + 1] || null;
}

// ---- the Dungeon: a wing of rooms joined by doors (game/wing.ts, docs/design/dungeon.md) ----
/**
 * Play a wing: where it was left, or from its start. `fresh` starts it over. Nothing costs
 */
export function startWing(def: WingDef, fresh = false){
  const kept = save.wings?.[def.id];
  const st = !fresh && kept && !kept.cleared ? kept : newWing(def);
  S.wing = { def, st, hits: 0, slide: null };
  S.attempt = 1;
  keepWing();
  enterRoom(true);
}

/** the wing's room you are in, on the board: from its door, sliding in from the way you came */
function enterRoom(first = false){
  const w = S.wing!, prev = S.run;
  const def = roomOf(w.def, w.st.room);
  if (!first && prev && prev.exit >= 0) {
    const d = prev.lv.doors[prev.exit];
    const dx = d.x === 0 ? -1 : d.x === prev.lv.w - 1 ? 1 : 0;
    w.slide = { t0: S.now, dx, dy: dx ? 0 : d.y === 0 ? -1 : d.y === prev.lv.h - 1 ? 1 : 0 };
  } else w.slide = null;
  S.def = def; S.lv = parseLevel(def);
  restart();
  S.onWingNote?.({ kind: "room" });
}

/** a wing that leads straight into another: that one, where it was left or from its start */
function nextWing(){
  const def = S.wing!.def.then!;
  S.wing = { def, st: save.wings?.[def.id] ?? newWing(def), hits: 0, slide: null };
  keepWing();
}

/** you went through a door: keep what the room gave you, then on to the next room or the wing's end */
function leftRoom(){
  const w = S.wing!;
  w.st = leaveRoom(w.st, S.run!);
  if (w.st.cleared && w.def.then) {
    if (save.wings) delete save.wings[w.def.id];
    writeSave();
    sfx("bonus");
    return;
  }
  if (w.st.cleared) {
    save.wingsDone = save.wingsDone || {};
    const was = save.wingsDone[w.def.id];
    const gems = [...new Set([...(was?.gems || []), ...w.st.gems])];
    save.wingsDone[w.def.id] = { hits: Math.min(was?.hits ?? Infinity, w.hits), gems };
    if (save.wings) delete save.wings[w.def.id];
    S.first = false;
    writeSave();
    sfx("win");
    return;
  }
  keepWing();
  sfx("bonus");
}

/** the wing as it is now, so leaving and coming back goes on at the last door */
function keepWing(){
  const w = S.wing; if (!w || w.st.cleared) return;
  save.wings = save.wings || {};
  save.wings[w.def.id] = w.st;
  writeSave();
}

/** keys and gems picked up this move, and a word when you stand on a door that won't open */
let onDoor = -1;
function wingFinds(){
  const w = S.wing!, r = S.run!;
  for (const id of r.keys) if (!w.st.keys.includes(id) && !noted.has(id)) { noted.add(id); sfx("bonus"); S.onWingNote?.({ kind: "key", id }); }
  r.gems.forEach((got, i) => {
    const k = `${w.st.room}/${i}`;
    if (got && !w.st.gems.includes(k) && !noted.has(k)) {
      noted.add(k); sfx("coin");
      S.onWingNote?.({ kind: "gem", found: w.st.gems.length + [...noted].filter(n => n.includes("/")).length, of: gemTotal(w.def) });
    }
  });
  const at = r.lv.doors.findIndex(d => r.boots.some(p => p.x === d.x && p.y === d.y));
  if (at !== onDoor && at >= 0 && r.status === "play") {
    const d = r.lv.doors[at];
    S.onWingNote?.(d.lock && !r.keys.includes(d.lock) ? { kind: "locked", id: d.lock } : { kind: "shut" });
  }
  onDoor = at;
}
/** finds already announced this visit to the room (they join the wing when you leave it or are hit) */
const noted = new Set<string>();
const gemTotal = (d: WingDef) => d.rooms.reduce((n, r) => n + (r.gems?.length || 0), 0);
