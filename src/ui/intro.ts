import type { Boot, Run } from "../core/types";
import { pressToward, turnToward } from "../game/hint";
import { objectiveMet, progress } from "../game/rules";
import { pause, S } from "../game/session";
import { levelHint, t } from "../i18n";
import { FIRST } from "../levels/wings/first";
import { WING1 } from "../levels/wings/wing1";
import { save, writeSave } from "../storage/save";
import { $, coach, playWing, show, showHallCard, unpause } from "./menus";
import { openPick } from "./skins";

// ---------------------------------------------------------------------------
// THE FIRST LAUNCH — a new player opens the game straight onto the board, with no menu and no
// questions: First Steps (levels/wings/first.ts), where each room's objective opens its door,
// then a choice of boots, then The Threshold, alone. Past The Long Hall a card offers to go on or to see the menu; leaving from pause shows the menu at once.
//
// save.intro says how far it got ("steps", "hall", "done"), so closing the app midway comes
// back to the same room. Anyone who already has progress never sees it.
// ---------------------------------------------------------------------------

/** the game should open into the first launch, not the menu */
export function introDue(): boolean {
  if (save.intro) return save.intro !== "done";
  const played = save.done || save.roomBest || save.attempts || save.wings || save.wingsDone || save.endlessDay || save.lastMode;
  return !played;
}

/** play it, from where it was left; `fresh` (dev) from the very start, The Threshold too */
export function startIntro(fresh = false){
  if (fresh) { delete save.intro; if (save.wings) { delete save.wings[FIRST.id]; delete save.wings[WING1.id]; } }
  if (!save.intro) { save.intro = "steps"; writeSave(); }
  playWing(save.intro === "hall" ? WING1 : FIRST);
}

/** the player chose to leave: the menu from now on */
export function endIntro(){
  coach("");
  if (!save.intro || save.intro === "done") return;
  save.intro = "done";
  if (save.wings) delete save.wings[FIRST.id];
  writeSave();
}
export const introOn = (): boolean => !!save.intro && save.intro !== "done";
/** in the teaching rooms themselves */
export const inFirstSteps = (): boolean => S.wing?.def === FIRST;

/** a dungeon room was entered: its line of advice, and the card once The Long Hall is behind you */
export function introRoom(){
  if (!introOn()) return;
  if (S.wing!.def === FIRST) { stuck = null; tipFor = ""; syncGoal(); return; }
  if (save.intro === "steps") {
    // First Steps is behind you: your first boots, then on into The Threshold
    save.intro = "hall"; writeSave();
    coach(levelHint(S.def!));
    pause();
    openPick(() => unpause());
    show("sPick");
    return;
  }
  if (S.wing!.st.solved.includes("dg1-hall")) {
    endIntro();
    pause();
    showHallCard();
    return;
  }
  coach(levelHint(S.def!));
}

// ---- the objective, and help for whoever is stuck ------------------------------------------------
// Under the board: what to do, and a pip for each light. No instructions. Someone who gets
// nowhere for 5 s or 10 presses sees the next button pulse (in the first room it always does), and
// after 12 s or 20 presses the room's tip takes the place of the objective. With a sentry about
// there is no button to point at, only the tip, and a hit brings it at once. The test has no help.
// Time is counted in ticks, so a pause doesn't count.
const PULSE = { ticks: 40, moves: 10 }, TIP = { ticks: 96, moves: 20 };
/** since when nothing has been achieved: this run, with this many lights */
let stuck: { run: Run; got: number; tick: number; moves: number } | null = null;
/** the room whose tip is showing */
let tipFor = "";
/** the button to press, worked out once per press */
let next: { run: Run; moves: number; who: Boot | -1 } | null = null;

function nextPress(r: Run): Boot | -1 {
  if (next?.run !== r || next.moves !== r.moves) {
    // waking: the left boot, then the right one
    const asleep = S.def!.wake && !objectiveMet(r) ? S.woke.indexOf(false) as Boot | -1 : -1;
    const turn = asleep >= 0 ? asleep : S.def!.id === "first-turn" ? turnToward(r) : -1;
    next = { run: r, moves: r.moves, who: turn >= 0 ? turn : pressToward(r) };
  }
  return next.who;
}

/** the objective line, rebuilt only when it changes */
let line = "";
function syncGoal(){
  const r = S.run!, def = S.def!, open = objectiveMet(r), [got, of] = progress(r);
  const text = open ? t("intro.open") : tipFor === def.id ? levelHint(def) : t(def.wake ? "intro.wake" : "intro.lights");
  const key = `${text}|${got}|${of}|${open}`;
  const el = $("toast");
  if (key === line && el.classList.contains("goal")) return;
  line = key;
  coach(text);
  el.classList.add("goal"); el.classList.toggle("open", open);
  const pips = document.createElement("span");
  for (let i = 0; i < of; i++) pips.append(Object.assign(document.createElement("i"), { className: i < got ? "on" : "" }));
  el.append(pips);
}

/** every frame */
export function tickIntro(){
  let who: Boot | -1 = -1;
  const r = S.run;
  if (r && inFirstSteps() && S.screen === "play") {
    const id = S.def!.id, danger = r.lv.sentries.length > 0;
    if (stuck?.run !== r || stuck.got !== r.got) stuck = { run: r, got: r.got, tick: r.tick, moves: r.moves };
    const past = (n: { ticks: number; moves: number }) => r.tick - stuck!.tick >= n.ticks || r.moves - stuck!.moves >= n.moves;
    if (S.def!.hint && !objectiveMet(r) && (danger ? r.status === "dead" || r.tick - stuck.tick >= TIP.ticks : past(TIP))) tipFor = id;
    if (r.status === "play" && !danger && (S.def!.wake || past(PULSE))) who = nextPress(r);
    syncGoal();
  }
  $("bLeft").classList.toggle("nudge", who === 0);
  $("bRight").classList.toggle("nudge", who === 1);
}
