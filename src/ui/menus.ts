import type { LevelDef, Mode, Run } from "../core/types";
import { sfx } from "../audio/audio";
import { MODES } from "../levels/levels";
import { isBoss, roomsOf } from "../levels/rooms";
import { postActivity, recordClear } from "../net/social";
import { myId } from "../net/party";
import { endlessOpen, endlessToday, enterLevel, isCleared, isEndless, leaveLevel, nextLevel, pause, restart, resume, S, startEndlessRun, startWing, TICK_MS, type WingNote } from "../game/session";
import { gemsIn, roomOf, type WingDef, type WingState } from "../game/wing";
import { E, msToTomorrow } from "../game/endless";
import { objectiveMet, progress } from "../game/rules";
import { save, writeSave } from "../storage/save";
import { view } from "../render/canvas";
import { drawSeat, drawSkinThumb, drawWingMap } from "../render/menu-art";
import { WINGS } from "../levels/wings";
import { mySkin } from "../render/skins";
import { ACCENT, C, GOLD, SAFE } from "../render/theme";
import { leaveMatch, M, pauseMatch, resumeMatch } from "../game/match";
import { checkNewBoots, drawBoots, enterBoots, initBoots } from "./skins";
import { drawSettings, enterSettings, onLanguage } from "./settings";
import { drawFriends, enterFriends, initFriendsTab, inviteFriend, leaveFriends, menuFriends, onAskNote, openAdd } from "./friends";
import { drawHowTo, initHowTo, openHowTo } from "./howto";
import { endIntro, inFirstSteps, introRoom } from "./intro";
import { drawSandbox, initSandbox } from "./sandbox";
import { levelHint, levelName, num, t, type Key } from "../i18n";
import { canUnlock, ownsMode } from "../storage/wallet";
import { fitHud, fitText, initFit } from "./fit";
import { onFriends } from "../net/friends";
import { onAccount } from "../net/account";

let enTimer = 0;
/** time until the next daily Endless run: "5h 12m", or "12m" in the last hour */
export function untilTomorrow(): string {
  const mins = Math.max(1, Math.ceil(msToTomorrow() / 60000)), h = Math.floor(mins / 60), m = mins % 60;
  return h ? t("dur.hm", { h, m }) : t("dur.m", { m });
}
import { againRoom, isGuestInRoom, initRoom, onGroup, roomLevels, menuSeats, syncRoomHud, teamSize } from "./room";
import { drawRooms, goRooms, initRooms, leaveRoomsPane, nextRoom, roomsBack, roomsOn } from "./rooms";
import { drawDungeon, dungeonOn, goDungeon, leaveDungeonPane } from "./dungeon";

// ---------------------------------------------------------------------------
// MENUS — one overlay, one screen at a time, plus the in-game HUD.
//   main menu: a tab rail (Play, Boots, Friends, Awards still to come, Settings) beside the
//   selected tab. Play: multiplayer on top, the five solo modes in a row below. Boots (skins.ts):
//   the pattern on your boots. Friends (friends.ts): one list, actions on each row.
//   Settings (settings.ts): sections on the left, the open one beside.
//   solo:  main menu -> a mode's levels -> play (or Game modes, from the levels screen's back)
//   co-op: main menu -> lobby (room.ts) -> game modes -> levels -> play
// The game modes and levels screens are shared: in co-op they list the rooms (src/levels/
// rooms.ts) instead of the solo levels, explain each mode's co-op rule, show the team in the
// header, and Play starts a room with the lobby's team.
// ---------------------------------------------------------------------------
export function $<T extends HTMLElement = HTMLElement>(id: string): T { return document.getElementById(id) as T; }

/** the screens that keep the main menu's tab rail on their left */
const RAILED = ["sMenu", "sHow"];
const markTab = (which: string) =>
  document.querySelectorAll<HTMLElement>("#rail .tab").forEach(b => b.classList.toggle("sel", b.dataset.tab === which));

export function show(id: string | null){
  document.querySelectorAll(".screen").forEach(s => s.classList.toggle("on", s.id === id));
  queueMicrotask(fitText);                       // once the caller has filled the screen in
  $("ui").classList.toggle("on", !!id);
  // under a menu the board keeps its last frame, blurred once, instead of being drawn and blurred every frame
  document.documentElement.classList.toggle("menu", !!id);
  if (id && !view.covered) view.stale = true;
  view.covered = !!id;
  // the tab rail: on the main menu and the screens reached from it, where Play stays lit
  $("ui").classList.toggle("railed", !!id && RAILED.includes(id));
  const inLevel = !id || id === "sPause" || id === "sWin";
  $("bLeft").classList.toggle("off", !inLevel);
  $("bRight").classList.toggle("off", !inLevel);
  $("hud").classList.toggle("off", !inLevel);
  // a skin just earned: New boots over the result (or the menu, after unlocking a pack)
  if (id && NEW_BOOTS_ON.includes(id)) setTimeout(() => { if (screenOn(id)) checkNewBoots(); }, 900);
}
const NEW_BOOTS_ON = ["sWin", "sEndless", "sRoomOver", "sMenu"];
const on = (id: string, fn: () => void) => $(id).addEventListener("click", () => { sfx("click"); fn(); });
export function screenOn(id: string): boolean { return $(id).classList.contains("on"); }

export function setAccent(c: string){ document.documentElement.style.setProperty("--accent", c); }
const fmtTime = (ticks: number) => t("secs", { n: (ticks * TICK_MS / 1000).toFixed(1) });

// ---- the main menu ----------------------------------------------------------------------------
/** the main menu's tabs that are built so far, each a pane under the shared top line */
export type Tab = "play" | "boots" | "friends" | "settings";
const TABS: Record<Tab, { pane: string }> = { play: { pane: "pPlay" }, boots: { pane: "pBoots" }, friends: { pane: "pFriends" }, settings: { pane: "pSet" } };
let tab: Tab = "play";

/** the main menu, on one of its tabs: Play unless told otherwise */
export function goMenu(which: Tab = "play"){
  S.screen = "menu"; S.run = null; leaveLevel(); leaveMatch(); setAccent(SAFE);
  tab = which;
  leaveDungeonPane();
  leaveRoomsPane();
  leaveFriends();
  for (const k of Object.keys(TABS) as Tab[]) $(TABS[k].pane).classList.toggle("on", k === which);
  markTab(which);
  $("mTitle").textContent = t(`tab.${which}`);
  $("mSub").textContent = t(`tab.${which}.sub`);
  renderMenu();
  if (which === "boots") enterBoots();
  if (which === "settings") enterSettings();
  if (which === "friends") enterFriends();
  show("sMenu");
}

// ---- the Play tab ----------------------------------------------------------------------------
// The single rooms down the left (one panel: the modes, and a button into your next level; the
// space under it kept for what comes), the team down the right (seats, friends online, Play
// together), and the middle featuring the Dungeon, with today's run under it.

/**
 * What the middle features: the first entry whose `show` holds. New content, events and promos
 * go at the top of this list. Each has a line under its name and an action (`btn`), and draws
 * itself in the middle (`draw`)
 */
interface Feature {
  show: () => boolean; tag: () => string; name: () => string; sub: () => string; who: () => string; btn: () => string;
  color: string; open: () => void; draw: (c: CanvasRenderingContext2D, w: number, h: number, now: number) => void;
}
const FEATURED: Feature[] = [
  {
    // the Dungeon's first wing: opens the Dungeon screen, where a group of 4 is found to play it
    show: () => WINGS.length > 0,
    tag: () => t("dg.tag"),
    name: () => wingName(WINGS[0]),
    sub: () => dungeonLine(WINGS[0]),
    who: () => t("dg.groupOf4"),
    btn: () => t(save.wings?.[WINGS[0].id] ? "dg.continue" : save.wingsDone?.[WINGS[0].id] ? "dg.again" : "dg.enter"),
    color: "#ffffff",
    open: () => { sfx("click"); goDungeon(); },
    draw: (c, w, h, now) => drawWingMap(c, w, h, now, mySkin(), WINGS[0], save.wings?.[WINGS[0].id] ?? null, save.wingsDone?.[WINGS[0].id] ?? null),
  },
];
const featured = () => FEATURED.find(f => f.show());

/** where you are in a wing, for the Play tab: not started, in a room, or cleared */
function dungeonLine(w: WingDef): string {
  const st = save.wings?.[w.id], done = save.wingsDone?.[w.id];
  if (st) return t("dg.at", { room: levelName(roomOf(w, st.room)), n: st.seen.length, m: w.rooms.length });
  if (done) return t("dg.done", { a: done.gems.length, b: gemsIn(w) });
  return t("dg.fresh", { m: w.rooms.length });
}

/** the mode you were last in (the Play tab's Rooms panel picks it out) */
const lastMode = (): Mode => save.lastMode && MODES.some(m => m.id === save.lastMode) ? save.lastMode : "destination";
/** the room to carry on with: the next one in the mode you were in, else in the first mode with one */
function continueAt(): { mode: Mode; def: LevelDef | null } {
  if (nextRoom(lastMode())) return { mode: lastMode(), def: nextRoom(lastMode()) };
  const m = MODES.find(x => nextRoom(x.id));
  return m ? { mode: m.id, def: nextRoom(m.id) } : { mode: lastMode(), def: null };
}

/** today's run, on the pill under the middle */
function renderDaily(){
  const open = endlessOpen();
  $("bDaily").classList.toggle("done", !open);
  $("dailyLine").textContent = open ? t("menu.dailyLeft", { t: untilTomorrow() }) : t("endless.backIn", { t: untilTomorrow() });
}

/** friends online, as many as the card has room for */
function renderMenuFriends(){
  const box = $("menuFriends");
  const { html, n } = menuFriends(8);
  box.innerHTML = html;
  $("frOnline").textContent = n ? `● ${t("menu.online", { n })}` : "";
  // once laid out, only the rows that fit whole stay (the first always does)
  requestAnimationFrame(() => {
    const bottom = box.getBoundingClientRect().bottom;
    box.querySelectorAll<HTMLElement>(".pfrow").forEach((r, i) => { r.hidden = i > 0 && r.getBoundingClientRect().bottom > bottom + 0.5; });
    fitText();
  });
}

function renderMenu(){
  // the rooms: the modes, the one you're up to in its colour with its next room
  let all = 0, cleared = 0;
  const box = $("soloModes"); box.innerHTML = "";
  for (const m of MODES) {
    const list = roomsOf(m.id), c = list.filter(d => isCleared(d.id)).length;
    all += list.length; cleared += c;
    const cur = m.id === lastMode(), next = nextRoom(m.id), owned = ownsMode(m.id);
    const b = document.createElement("button");
    b.className = "smode" + (cur && owned ? " next" : "") + (owned ? "" : " locked");
    b.style.setProperty("--c", ACCENT[m.id]);
    b.innerHTML = `<i></i><b>${m.name}</b><small>${!owned ? LOCK : cur && next ? `${t("lv.room", { n: list.indexOf(next) + 1 })} ›` : `${c} / ${list.length}`}</small>`;
    b.onclick = () => { sfx("click"); save.lastMode = m.id; writeSave(); goRooms(m.id); };
    box.appendChild(b);
  }
  $("meCleared").textContent = `${cleared}/${all}`;
  $("roomsCount").textContent = `${cleared} / ${all}`;
  // the button: your next room, in the mode you're up to
  const at = continueAt(), info = MODES.find(x => x.id === at.mode)!;
  $("ctBtn").textContent = at.def ? t("lv.room", { n: roomsOf(at.mode).indexOf(at.def) + 1 }) : t("menu.replay");
  $("bContinue").style.setProperty("--c", ACCENT[at.mode]);
  $("bContinue").setAttribute("aria-label", `${info.name} · ${$("ctBtn").textContent}`);
  // the middle and today's run
  const f = featured();
  $("bFeat").hidden = !f;
  if (f) {
    $("ftTag").textContent = f.tag(); $("ftName").textContent = f.name(); $("ftSub").textContent = f.sub(); $("ftWho").textContent = f.who(); $("ftBtn").textContent = f.btn();
    $("bFeat").style.setProperty("--c", f.color);
  }
  renderDaily();
  // co-op: the team's seats, friends online, Play together
  const seats = menuSeats(), n = teamSize();
  $("menuSeats").querySelectorAll("canvas").forEach((cv, i) => {
    const st = seats[i];
    cv.className = st ? "on" : "open";
    cv.style.setProperty("--c", st ? st.color : "");
  });
  $("teamCount").textContent = `${n} / 4`;
  $("menuTeam").textContent = n === 1 ? t("menu.justYou") : t("menu.withFriends", { n: n - 1 });
  $("coopSub").textContent = t("menu.chooseGame", { a: n, b: 4 });
  renderMenuFriends();
}

/** every frame on the main menu: your boots in the top line, and the open tab's drawings */
function drawMenu(){
  if (!screenOn("sMenu")) return;
  const me = fitCanvas("meCv");
  if (me) drawSkinThumb(me.c, me.w, me.h, mySkin(), false);
  if (tab === "boots") { drawBoots(); return; }
  if (tab === "settings") { drawSettings(); return; }
  const now = performance.now() / 1000;
  if (tab === "friends") { drawFriends(now); return; }
  if (dungeonOn()) { drawDungeon(now); return; }
  if (roomsOn()) { drawRooms(now); return; }
  // the featured item draws above its name and button
  const st = fitCanvas("menuStage"), f = featured();
  if (st && f) {
    const feat = $("bFeat").getBoundingClientRect(), cv = $("menuStage").getBoundingClientRect();
    f.draw(st.c, st.w, Math.max(40, Math.min(st.h, feat.top - cv.top - 6)), now);
  }
  const seats = menuSeats();
  $("menuSeats").querySelectorAll("canvas").forEach((cv, i) => {
    const f = fitCanvasEl(cv), s = seats[i];
    if (!f) return;
    if (s) drawSeat(f.c, f.w, f.h, s.color, s.player, now);
    else { f.c.clearRect(0, 0, f.w, f.h); f.c.fillStyle = C.dim; f.c.font = `600 ${Math.round(f.h * 0.42)}px ui-sans-serif,system-ui`; f.c.textAlign = "center"; f.c.textBaseline = "middle"; f.c.fillText("+", f.w / 2, f.h / 2 + 1); }
  });
}

/** a canvas sized to its CSS box, sharp on high-density screens; null while it has no size */
function fitCanvas(id: string): { c: CanvasRenderingContext2D; w: number; h: number } | null {
  return fitCanvasEl($<HTMLCanvasElement>(id));
}
export function fitCanvasEl(cv: HTMLCanvasElement): { c: CanvasRenderingContext2D; w: number; h: number } | null {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return null;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const c = cv.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { c, w, h };
}

/** every frame: the main menu (with the Rooms pane's previews), How to play and the sandbox */
export function drawPreviews(){
  drawMenu();
  drawHowTo();
  drawSandbox();
}

/** a thin padlock drawn in the text colour, to match the neon UI (an emoji lock is yellow) */
const LOCK = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`;

// ---- playing --------------------------------------------------------------------------------
export function unpause(){
  if (M.active) { resumeMatch(); show(null); return; }      // online the room kept going anyway
  resume(); if (S.screen === "play") show(null);
}
export function showPause(){
  const d = M.active ? M.def : S.def;
  $("pauseName").textContent = d ? levelName(d) : "";
  // online the room doesn't stop; a guest can't restart it, and leaves the team instead of picking levels
  const guest = isGuestInRoom();
  // today's Endless run can't be restarted: a hit or leaving ends it
  $("bRestart").hidden = guest || (!M.active && isEndless());
  $("bPauseLevels").textContent = t(guest ? "coop.leaveTeam" : !M.active && isEndless() ? "endless.menu" : !M.active && S.wing ? "wing.leave" : "rm.title");
  if (!M.active && isEndless()) $("pauseName").textContent = t("endless");
  if (!M.active && inFirstSteps()) $("bPauseLevels").textContent = t("intro.skip");
  if (!M.active && S.wing) $("pauseName").textContent = `${wingName(S.wing.def)} · ${levelName(S.def!)}`;
  if (M.active && M.wing) { $("pauseName").textContent = `${wingName(M.wing.def)} · ${levelName(M.def!)}`; $("bPauseLevels").textContent = t("wing.leave"); }
  $("pauseTitle").textContent = t(M.active && M.net ? "pause.online" : "pause.title");
  show("sPause");
}
/** the room's pause menu is showing (online the room itself goes on behind it) */
export const roomPaused = () => M.active && (M.phase === "paused" || (!!M.net && screenOn("sPause")));
/** pause whichever game is running: the solo level or the co-op room */
export function pauseAny(){
  if (M.active) { pauseMatch(); if (M.phase === "paused" || M.net) showPause(); return; }
  pause(); if (S.screen === "paused") showPause();
}

/** play a room alone, with the solo rules (free); a locked mode shows its rooms with Unlock instead */
export function play(def: LevelDef){
  if (!enterLevel(def)) { goRooms(def.mode, def.id); return; }
  setAccent(ACCENT[def.mode]);
  $("hMode").textContent = MODES.find(m => m.id === def.mode)!.name;
  $("hName").textContent = levelName(def);
  $("hGoalLabel").textContent = t(def.mode === "survival" ? "hud.goal.survive" : def.mode === "destination" ? "hud.goal.time" : "hud.goal.lights");
  $("hTeam").classList.remove("on");
  show(null);
  const first = (save.attempts?.[def.id] || 0) === 0;
  toast(first ? levelHint(def) : "");
}

/** today's Endless run: free, gold, once a day, and a hit ends it. `again`: the dev build's replay */
export function playEndless(again = false){
  if (!startEndlessRun(again)) { toast(t("endless.doneToday", { n: num(endlessToday()), t: untilTomorrow() })); return; }
  setAccent(GOLD);
  $("hName").textContent = t("endless");
  $("hMode").textContent = t("endless.daily");
  $("hGoalLabel").textContent = t("hud.goal.score");
  $("hTeam").classList.remove("on");
  show(null);
  toast(save.endlessBest ? "" : t("endless.tip"));
}

/** the run ended on a hit: its score */
function onEndlessOver(){
  const best = save.endlessBest || 0;
  $("enPrize").textContent = t("endless.points", { n: num(E.score) });
  const isBest = E.score > 0 && E.score >= best;
  $("enBest").textContent = isBest ? t("endless.newBest") : t("endless.best", { n: num(best) });
  $("enBest").classList.toggle("best", isBest);
  $("enTime").textContent = fmtTime(S.run?.tick || 0);
  $("enSteps").textContent = String(E.steps);
  // one run a day: when the next opens; the dev build can play the day's board again to test
  $("enNext").textContent = t("endless.next", { t: untilTomorrow() });
  $("bEnAgain").hidden = !canUnlock();
  toast("");
  show("sEndless");
}

let toastTimer = 0;
export function toast(text: string){
  $("toast").classList.remove("coach", "goal", "open");
  const t = $("toast");
  t.textContent = text; t.classList.toggle("on", !!text);
  clearTimeout(toastTimer);
  if (text) toastTimer = window.setTimeout(() => t.classList.remove("on"), 6000);
}

/** a line of advice in the first launch: bigger, and it stays until the next one */
export function coach(text: string){
  toast(text);
  clearTimeout(toastTimer);
  $("toast").classList.toggle("coach", !!text);
}

function onWin(){
  if (S.wing) { onWingCleared(); return; }
  winLabels("presses", "time", "attempts");
  const r = S.run!, def = S.def!;
  // a room won alone: its time for friends' best; a first clear (it paid) for their Activity
  if (roomsOf(def.mode).some(x => x.id === def.id)) {
    recordClear(def.id, [myId()], r.tick);
    if (S.first) postActivity(isBoss(def) ? "boss" : "clear", { room: def.id, ticks: r.tick, size: 1 });
  }
  $("winMode").textContent = MODES.find(m => m.id === def.mode)!.name;
  $("winName").textContent = levelName(def);
  $("winSwings").textContent = String(r.moves);
  $("winTime").textContent = fmtTime(r.tick);
  $("winAttempts").textContent = String(S.attempt);
  // the win used up the entry: the next level and another go both pay their fee
  const next = nextLevel(def);
  $("bNext").style.display = next ? "" : "none";
  $("bNext").textContent = t("rm.next");
  $("bRetry").textContent = t("win.retry"); $("bRetry").style.display = "";
  show("sWin");
}

/** HUD text, every frame while playing */
export function syncHud(){
  if (M.active) { syncRoomHud(); return; }
  const r = S.run; if (!r) return;
  if (isEndless()) {
    const v = num(E.score), el = $("hGoalVal");
    if (el.textContent !== v) el.textContent = v;
    $("attempt").classList.remove("on");
    return;
  }
  if (S.wing) { syncWingHud(r); return; }
  $("hGoal").classList.remove("off");
  const [a, b] = progress(r);
  const v = r.lv.def.mode === "survival"
    ? t("secs", { n: Math.max(0, (b - a) * r.lv.beat * TICK_MS / 1000).toFixed(0) })
    : r.lv.def.mode === "destination" ? fmtTime(r.tick) : `${a}/${b}`;
  const el = $("hGoalVal");
  if (el.textContent!.length !== v.length) { el.textContent = v; fitHud(); }
  else if (el.textContent !== v) el.textContent = v;
  const at = $("attempt"), label = t("hud.attempt", { n: S.attempt });
  if (at.textContent !== label) at.textContent = label;
  at.classList.toggle("on", S.screen === "play" && r.tick < 12 && S.attempt > 1);
}

// ---- the Dungeon (game/wing.ts, docs/design/dungeon.md) ---------------------------------------
// A wing of rooms joined by doors. For now it is opened from Settings → Developer: the prototype.
export const wingName = (w: WingDef): string => levelName({ id: w.id, name: w.name } as LevelDef);

/** play a wing: where it was left, or from its start (`fresh`, or once it's cleared) */
export function playWing(w: WingDef, fresh = false){
  startWing(w, fresh);
  $("hTeam").classList.remove("on");
  show(null);
}

/** the HUD in a dungeon room: the room, the wing, and what opens the doors */
function syncWingHud(r: Run){
  const w = S.wing!, def = r.lv.def;
  const name = levelName(def), mode = `${wingName(w.def)}${w.st.keys.length || r.keys.length ? " · " + t("wing.hasKey") : ""}`;
  if ($("hName").textContent !== name) { $("hName").textContent = name; fitHud(); }
  if ($("hMode").textContent !== mode) $("hMode").textContent = mode;
  // until the objective is met, the HUD counts it down; then the way is open
  const open = objectiveMet(r);
  const [a, b] = progress(r);
  const label = open ? t("hud.goal.exit") : t(def.mode === "survival" ? "hud.goal.survive" : "hud.goal.lights");
  const v = open ? t("wing.open")
    : def.mode === "survival" ? t("secs", { n: Math.max(0, (b - a) * r.lv.beat * TICK_MS / 1000).toFixed(0) }) : `${a}/${b}`;
  if ($("hGoalLabel").textContent !== label) $("hGoalLabel").textContent = label;
  const el = $("hGoalVal");
  if (el.textContent !== v) { el.textContent = v; fitHud(); }
  el.classList.toggle("open", open);
  // First Steps counts its lights under the board instead (ui/intro.ts)
  $("hGoal").classList.toggle("off", inFirstSteps());
  const at = $("attempt"), hits = t("wing.hits", { n: w.hits });
  if (at.textContent !== hits) at.textContent = hits;
  at.classList.toggle("on", S.screen === "play" && r.tick < 12 && w.hits > 0 && r.status === "play");
}

/** a word on what just happened in a room */
export function wingNote(n: WingNote){
  switch (n.kind) {
    // each room wears its mode's colour, like a level of that mode
    case "room": toast(""); setAccent(ACCENT[S.def!.mode]); introRoom(); break;
    case "key": toast(t("wing.gotKey")); break;
    case "gem": toast(t("wing.gotGem", { a: n.found, b: n.of })); break;
    case "locked": toast(t("wing.locked")); break;
    // First Steps always shows what opens its door
    case "shut": if (!inFirstSteps()) toast(t("wing.shut")); break;
  }
}

/** the end of a wing, solo */
function onWingCleared(){ const w = S.wing!; postActivity("wing", { wing: w.def.id, gems: w.st.gems.length }); showWingResults(w.def, w.st, w.hits); }
/** the end of a wing, solo or with the team: the rooms you saw, the gems you found and the hits */
export function showWingResults(def: WingDef, st: WingState, hits: number){
  $("hTeam").classList.remove("on");
  $("winMode").textContent = t("dungeon");
  $("winName").textContent = wingName(def);
  winLabels("wing.rooms", "wing.gems", "wing.hitsLabel");
  $("winSwings").textContent = `${st.seen.length}/${def.rooms.length}`;
  $("winTime").textContent = `${st.gems.length}/${gemsIn(def)}`;
  $("winAttempts").textContent = String(hits);
  $("bNext").style.display = "none";
  $("bRetry").textContent = t(M.wing ? "dg.findNew" : "wing.again"); $("bRetry").style.display = "";
  $("bWinLevels").textContent = t("back");
  show("sWin");
}
/** the first launch: The Long Hall is behind you. Go on, or see the menu for the first time */
export function showHallCard(){
  const w = S.wing!;
  showWingResults(w.def, w.st, w.hits);
  $("winMode").textContent = wingName(w.def);
  $("winName").textContent = levelName(roomOf(w.def, "dg1-hall"));
  $("bNext").style.display = ""; $("bNext").textContent = t("intro.goOn");
  $("bRetry").style.display = "none";
  $("bWinLevels").textContent = t("intro.menu");
}
/** the three numbers on the results screen: their labels */
function winLabels(a: Key, b: Key, c: Key){
  const spans = document.querySelectorAll<HTMLElement>("#sWin .stats span");
  [a, b, c].forEach((k, i) => { if (spans[i]) spans[i].textContent = t(k); });
  $("bWinLevels").textContent = t("rm.title");
}

/** the Android back button on a menu: one screen back. false on the main menu */
export function back(): boolean {
  if (roomsOn()) { roomsBack(); return true; }
  if (screenOn("sMenu") && tab !== "play") { goMenu(); return true; }
  if (screenOn("sHow")) { goMenu(tab); return true; }
  if (screenOn("sSbx")) { goMenu("settings"); return true; }
  if (screenOn("sRoomOver")) { roomLevels(); return true; }
  if (screenOn("sEndless")) { goMenu(); return true; }
  return false;
}

/** an add link (toptop://add/<code>, or ?add=<code> on the web): the Friends tab, Add a friend with the code filled in */
export function openAddLink(url: string): boolean {
  const m = /(?:add[/=])([A-Za-z0-9]{6})/.exec(url);
  if (!m) return false;
  goMenu("friends"); openAdd(m[1]);
  return true;
}

export function initMenus(){
  initFit();
  S.onWin = onWin;
  S.onEndlessOver = onEndlessOver;
  initRoom();
  initBoots();
  initFriendsTab();
  // a new language: the whole main menu again, still on Settings
  onLanguage(() => goMenu("settings"));
  initRooms();
  onAskNote(toast);
  // your group changed (a friend joined, an invite was answered): the Play tab's team card too
  onGroup(() => { if (screenOn("sMenu") && tab === "play" && !roomsOn() && !dungeonOn()) renderMenu(); });
  // Play together: choose a dungeon and find a group (ui/dungeon.ts); the team card shows your
  // group on the Rooms screen
  on("bCoop", () => goDungeon());
  on("bTeam", () => goRooms());
  // the Rooms panel's heading opens the modes
  $("pRooms").querySelector(".phead")!.addEventListener("click", () => { sfx("click"); goRooms(); });
  // the rooms' button: your next room (alone it starts at once; with a group, the room is shown
  // so everyone sees it first); all cleared: that mode's rooms
  on("bContinue", () => {
    const at = continueAt();
    if (at.def && teamSize() === 1) play(at.def); else goRooms(at.mode, at.def?.id);
  });
  on("bFeat", () => featured()?.open());
  // the map itself opens the featured item too
  $("menuStage").addEventListener("click", () => featured()?.open());
  on("bDaily", () => {
    if (endlessOpen()) { playEndless(); return; }
    // played today: the pill shows what today's run earned for a moment
    $("dailyLine").textContent = t("endless.todayWas", { n: num(endlessToday()) });
    clearTimeout(enTimer);
    enTimer = window.setTimeout(renderDaily, 2500);
  });
  $("menuFriends").addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button[data-act]");
    if (!b) return;
    sfx("click");
    if (b.dataset.act === "friends") goMenu("friends");
    else if (b.dataset.act === "invite") inviteFriend(b.dataset.id!);
  });
  // friends coming and going while the Play tab is open
  onFriends(() => { if (screenOn("sMenu") && tab === "play") renderMenuFriends(); });
  onAccount(() => { if (screenOn("sMenu") && tab === "play") renderMenuFriends(); });
  // the daily pill's countdown moves on
  setInterval(() => { if (screenOn("sMenu") && tab === "play") renderDaily(); }, 30000);
  // a tab from any screen with the rail (your group stays together)
  const toTab = (which: Tab) => goMenu(which);
  on("tPlay", () => toTab("play"));
  on("tBoots", () => toTab("boots"));
  on("tFriends", () => toTab("friends"));
  on("bMe", () => goMenu("boots"));
  initHowTo();
  initSandbox();
  on("sbxClose", () => goMenu("settings"));
  on("bHow", openHowTo);
  // How to play closes back to the tab it was opened from
  on("bHowOk", () => goMenu(tab));
  on("tSet", () => toTab("settings"));
  on("pauseBtn", pauseAny);
  on("bResume", unpause);
  on("bRestart", () => {
    if (M.active) { againRoom(); return; }
    S.attempt++; restart(); show(null);
  });
  on("bPauseLevels", () => { if (M.active) roomLevels(); else if (isEndless() || S.wing) { endIntro(); goMenu(); } else goRooms(S.def?.mode, S.def?.id); });
  on("bEnAgain", () => playEndless(true));
  on("bEnMenu", () => goMenu());
  on("bNext", () => {
    if (S.wing) { resume(); show(null); return; }        // the first launch's card: on through the wing
    const n = S.def && nextLevel(S.def); if (n) play(n);
  });
  on("bRetry", () => {
    if (M.wing) { goDungeon(true); return; }
    if (S.wing) { playWing(S.wing.def, true); return; }
    S.attempt++; play(S.def!);
  });
  on("bWinLevels", () => { if (M.wing) goDungeon(); else if (S.wing) goMenu(); else goRooms(S.def?.mode, S.def?.id); });
  S.onWingNote = wingNote;
}
