import type { Boot, Level, LevelDef, Run, Vec } from "../core/types";
import { parseLevel } from "../levels/parse";
import { LEVELS, levelsOf } from "../levels/levels";
import { sfx } from "../audio/audio";
import { save, writeSave } from "../storage/save";
import { advance, canPress, newRun, press } from "./rules";
import { levelReward } from "./economy";
import { earn, ownsMode, unlockAll } from "../storage/wallet";
import { E, endlessStep, endlessTick, seedOf, startEndless, today } from "./endless";
import { endlessLevel } from "../levels/endless";

// ---------------------------------------------------------------------------
// SESSION — the live game around the pure rules: real time, input buffering, instant retry,
// attempts and results. Rendering and menus read S; only this file changes it.
// Solo levels are free to play; the first clear of each pays its reward, once. Endless is one
// free run a day (startEndlessRun) on the day's board: its steps pay coins as they happen,
// and a hit ends the run.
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
  /** a press that arrived while this tick's press was used: 0 none, 1 left, 2 right */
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
  /** the coins the last win paid, for the win screen */
  reward: 0,
  onWin: null as null | (() => void),
  /** Endless: the run ended on a hit */
  onEndlessOver: null as null | (() => void),
};

/** a solo level's number within its mode, 1-based: what its reward is set by */
export const levelNo = (def: LevelDef): number => levelsOf(def.mode).indexOf(def) + 1;
/** coins a win of this level pays now: its reward the first time, nothing after */
export const rewardNow = (def: LevelDef): number => isDone(def.id) ? 0 : levelReward(levelNo(def));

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
/** what today's run earned (0 if it hasn't been played) */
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
  save.endlessToday = Math.max(save.endlessToday || 0, E.coins);
  if (E.coins > (save.endlessBest || 0)) save.endlessBest = E.coins;
  writeSave();
}

export function startLevel(def: LevelDef){
  const fresh = S.def?.id !== def.id;
  S.def = def; S.lv = parseLevel(def);
  if (fresh) S.attempt = (save.attempts?.[def.id] || 0) + 1;
  restart();
}

export function restart(){
  if (!S.lv) return;
  S.run = newRun(S.lv); S.acc = 0; S.buffered = 0; S.anim = null; S.deadAt = 0; S.wonAt = 0;
  S.pickedAt.clear(); S.lastBeat = -1;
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
  S.anim = { t0: S.now, idx: who, pivot, from, to: { ...r.boots[who] }, back };
  sfx(back ? "bump" : who ? "stepR" : "stepL");
  afterChange(before);
  if (isEndless() && r.status === "play") {
    const n = endlessStep(r, who, S.now);
    if (n) { earn(n); sfx(n > 1 ? "bonus" : "coin"); }
  }
}

/** pickups, death and win after the rules moved anything */
function afterChange(gotBefore: number){
  const r = S.run!;
  if (r.got > gotBefore) {
    r.taken.forEach((t, i) => { if (t && !S.pickedAt.has(i)) S.pickedAt.set(i, S.now); });
    sfx("pick", r.got);
  }
  if (r.status === "dead") onDeath();
  else if (r.status === "won") onWon();
}

function onDeath(){
  S.deadAt = S.now; S.buffered = 0;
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
  bumpAttempts();
  save.done = save.done || {};
  const prev = save.done[id];
  // the first clear pays; replays are free and pay nothing
  S.reward = prev ? 0 : levelReward(levelNo(S.def!));
  earn(S.reward);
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

// ---- progression: the first level of each mode is open; each clear opens the next ---------
export function isDone(id: string): boolean { return !!save.done?.[id]; }
export function isOpen(def: LevelDef): boolean {
  if (unlockAll()) return true;
  const same = LEVELS.filter(l => l.mode === def.mode);
  const i = same.indexOf(def);
  return i <= 0 || isDone(same[i - 1].id);
}
export function nextLevel(def: LevelDef): LevelDef | null {
  const same = LEVELS.filter(l => l.mode === def.mode);
  return same[same.indexOf(def) + 1] || null;
}
