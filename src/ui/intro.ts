import type { Boot, Run } from "../core/types";
import { pause, S } from "../game/session";
import { solve } from "../game/solver";
import { levelHint } from "../i18n";
import { FIRST } from "../levels/wings/first";
import { WING1 } from "../levels/wings/wing1";
import { save, writeSave } from "../storage/save";
import { $, coach, playWing, showHallCard } from "./menus";

// ---------------------------------------------------------------------------
// THE FIRST LAUNCH — a new player opens the game straight onto the board, with no menu and no
// questions: First Steps (levels/wings/first.ts), then The Threshold, alone. Past The Long Hall
// a card offers to go on or to see the menu; leaving from pause shows the menu at once.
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
  if (S.wing!.def === WING1 && save.intro === "steps") { save.intro = "hall"; writeSave(); }
  if (S.wing!.def === WING1 && S.wing!.st.solved.includes("dg1-hall")) {
    endIntro();
    pause();
    showHallCard();
    return;
  }
  coach(levelHint(S.def!));
}

// ---- which button to press: it pulses ----------------------------------------------------------
// At once in the first room; in the next two only when the player seems stuck. The solver knows
// the way out from wherever the boots are (these boards are tiny and nothing on them moves).
const STUCK_S = 5, STUCK_PRESSES = 10;
let seen: { run: Run; moves: number; at: number; next: Boot | -1 } | null = null;

function nextPress(r: Run): Boot | -1 {
  const way = solve(r.lv, { start: [r.boots[0], r.boots[1]], maxTicks: 60 });
  const act = way?.actions.find(a => a !== 0);
  return act ? ((act - 1) as Boot) : -1;
}

/** every frame */
export function tickIntro(){
  let who: Boot | -1 = -1;
  const r = S.run;
  if (r && inFirstSteps() && S.screen === "play" && r.status === "play" && !r.lv.sentries.length) {
    if (seen?.run !== r || seen.moves !== r.moves) seen = { run: r, moves: r.moves, at: S.now, next: nextPress(r) };
    const stuck = r.moves >= STUCK_PRESSES || S.now - seen.at > STUCK_S;
    if (S.def!.id === FIRST.start || stuck) who = seen.next;
  }
  $("bLeft").classList.toggle("nudge", who === 0);
  $("bRight").classList.toggle("nudge", who === 1);
}
