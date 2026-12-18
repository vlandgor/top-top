import type { LevelDef, Mode, Run } from "../core/types";
import { sfx } from "../audio/audio";
import { MODES, levelById, levelsOf } from "../levels/levels";
import { parseLevel } from "../levels/parse";
import { roomsOf } from "../levels/rooms";
import { endlessOpen, endlessToday, enterLevel, isDone, isEndless, isOpen, leaveLevel, nextLevel, pause, restart, resume, rewardNow, S, startEndlessRun, startWing, TICK_MS, type WingNote } from "../game/session";
import { gemsIn, roomOf, type WingDef, type WingState } from "../game/wing";
import { E, msToTomorrow } from "../game/endless";
import { newRun, objectiveMet, progress } from "../game/rules";
import { save, writeSave } from "../storage/save";
import { drawPreview, drawSeat, drawSkinThumb, drawWingMap } from "../render/draw";
import { WINGS } from "../levels/wings";
import { mySkin } from "../render/skins";
import { ACCENT, C, GOLD, SAFE } from "../render/theme";
import { leaveMatch, M, pauseMatch, resumeMatch, roomFeeNow, roomRewardNow, clearedBefore } from "../game/match";
import { drawBoots, enterBoots, initBoots } from "./skins";
import { drawSettings, enterSettings, onLanguage } from "./settings";
import { enterFriends, initFriendsTab, inviteFriend, leaveFriends, menuFriends } from "./friends";
import { drawHowTo, initHowTo, openHowTo } from "./howto";
import { drawSandbox, initSandbox } from "./sandbox";
import { levelHint, levelName, listOf, num, t, tn, type Key } from "../i18n";
import { canUnlock, coins, ownsMode, unlockMode } from "../storage/wallet";
import { fitHud, fitText, initFit } from "./fit";
import { onFriends } from "../net/friends";
import { onAccount } from "../net/account";

const COIN = `<i class="coin"></i>`;
/** a price after a button's label; nothing when it's free */
const feeTag = (fee: number) => fee > 0 ? `<span class="fee">${COIN}${num(fee)}</span>` : "";
let enTimer = 0;
/** time until the next daily Endless run: "5h 12m", or "12m" in the last hour */
function untilTomorrow(): string {
  const mins = Math.max(1, Math.ceil(msToTomorrow() / 60000)), h = Math.floor(mins / 60), m = mins % 60;
  return h ? t("dur.hm", { h, m }) : t("dur.m", { m });
}
import { againRoom, drawLobby, goLobby, isGuestInRoom, lobbyBack, initRoom, roomBest, roomFacts, roomGoal, roomLevels, menuSeats, startRoom, syncRoomHud, teamChip, teamShort, teamSize, withPeople } from "./room";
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
const RAILED = ["sMenu", "sModes", "sLevels", "sRoom", "sHow"];
/** ... of them, those reached from the Play tab */
const PLAY_SCREENS = ["sModes", "sLevels", "sRoom"];
const markTab = (which: string) =>
  document.querySelectorAll<HTMLElement>("#rail .tab").forEach(b => b.classList.toggle("sel", b.dataset.tab === which));

export function show(id: string | null){
  document.querySelectorAll(".screen").forEach(s => s.classList.toggle("on", s.id === id));
  queueMicrotask(fitText);                       // once the caller has filled the screen in
  $("ui").classList.toggle("on", !!id);
  // the tab rail: on the main menu and the screens reached from it, where Play stays lit
  $("ui").classList.toggle("railed", !!id && RAILED.includes(id));
  if (id && PLAY_SCREENS.includes(id)) markTab("play");
  const inLevel = !id || id === "sPause" || id === "sWin";
  $("bLeft").classList.toggle("off", !inLevel);
  $("bRight").classList.toggle("off", !inLevel);
  $("hud").classList.toggle("off", !inLevel);
}
const on = (id: string, fn: () => void) => $(id).addEventListener("click", () => { sfx("click"); fn(); });
export function screenOn(id: string): boolean { return $(id).classList.contains("on"); }

export function setAccent(c: string){ document.documentElement.style.setProperty("--accent", c); }
const fmtTime = (ticks: number) => t("secs", { n: (ticks * TICK_MS / 1000).toFixed(1) });

// ---- solo or co-op: what the shared screens show -------------------------------------------
/** whether the modes / levels screens are showing co-op rooms */
let coop = false;
const levelsFor = (m: Mode): LevelDef[] => coop ? roomsOf(m) : levelsOf(m);
/** cleared: solo, ever; co-op, by a team of the lobby's current size */
const done = (d: LevelDef): boolean => coop ? roomBest(d) !== undefined : isDone(d.id);
/** a paid mode stays shut until it is unlocked; then solo levels open one by one, every room at once */
const open = (d: LevelDef): boolean => ownsMode(d.mode) && (coop || isOpen(d));
/** co-op has its own mode only among the modes that have rooms */
const playable = (m: Mode): boolean => levelsFor(m).length > 0;

/** the mode chosen on the modes screen, solo and co-op; remembered between visits */
let soloMode: Mode = save.lastMode && MODES.some(m => m.id === save.lastMode) ? save.lastMode : "destination";
let coopMode: Mode = roomsOf(soloMode).length ? soloMode : (MODES.find(m => roomsOf(m.id).length)?.id ?? "collect");
const curMode = () => coop ? coopMode : soloMode;

function setTeamChips(){
  for (const id of ["modesTeam", "lvTeam"]) {
    $(id).classList.toggle("on", coop);
    $(id).innerHTML = coop ? teamChip() : "";
  }
}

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

/** the solo level to carry on with: the next one in the mode you were in, else in the first mode with one */
function continueAt(): { mode: Mode; def: LevelDef | null } {
  const next = (m: Mode) => ownsMode(m) ? levelsOf(m).find(d => !isDone(d.id) && isOpen(d)) ?? null : null;
  if (next(soloMode)) return { mode: soloMode, def: next(soloMode) };
  const m = MODES.find(x => next(x.id));
  return m ? { mode: m.id, def: next(m.id) } : { mode: soloMode, def: null };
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
  });
}

function renderMenu(){
  // solo: the modes, the one you're up to in its colour with its next level
  let all = 0, cleared = 0;
  const box = $("soloModes"); box.innerHTML = "";
  for (const m of MODES) {
    const lvls = levelsOf(m.id), c = lvls.filter(d => isDone(d.id)).length;
    all += lvls.length; cleared += c;
    const cur = m.id === soloMode, next = lvls.findIndex(d => !isDone(d.id) && isOpen(d)), owned = ownsMode(m.id);
    const b = document.createElement("button");
    b.className = "smode" + (cur && owned ? " next" : "") + (owned ? "" : " locked");
    b.style.setProperty("--c", ACCENT[m.id]);
    b.innerHTML = `<i></i><b>${m.name}</b><small>${!owned ? LOCK : cur && next >= 0 ? `${t("menu.lv", { n: next + 1 })} ›` : `${c} / ${lvls.length}`}</small>`;
    b.onclick = () => { sfx("click"); soloMode = m.id; save.lastMode = m.id; writeSave(); goLevels(m.id, false); };
    box.appendChild(b);
  }
  $("meCleared").textContent = `${cleared}/${all}`;
  $("roomsCount").textContent = `${cleared} / ${all}`;
  // the button: your next level, in the mode you're up to
  const at = continueAt(), info = MODES.find(x => x.id === at.mode)!;
  $("ctBtn").textContent = at.def ? t("lv.level", { n: levelsOf(at.mode).indexOf(at.def) + 1 }) : t("menu.replay");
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
  $("menuTeam").textContent = n === 1 ? t("menu.justYou") : tn("menu.withBots", n - 1);
  $("coopSub").textContent = t("menu.chooseGame", { a: n, b: 4 });
  renderMenuFriends();
}

/** every frame on the main menu: your boots in the top line, and the open tab's drawings */
function drawMenu(){
  if (!screenOn("sMenu")) return;
  // every frame, so Reset progress, a win or a fee shows at once; only touched when it changes
  const bal = num(coins()), mc = $("meCoins");
  if (mc.textContent !== bal) mc.textContent = bal;
  const me = fitCanvas("meCv");
  if (me) drawSkinThumb(me.c, me.w, me.h, mySkin(), false);
  if (tab === "boots") { drawBoots(); return; }
  if (tab === "settings") { drawSettings(); return; }
  if (tab === "friends") return;
  const now = performance.now() / 1000;
  if (dungeonOn()) { drawDungeon(now); return; }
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

// ---- game modes ---------------------------------------------------------------------------
/** the game modes screen; `c` switches it to solo or co-op, left out it stays as it was */
export function goModes(c: boolean = coop){
  coop = c;
  S.screen = "menu"; S.run = null; leaveLevel();
  setTeamChips();
  buildModeList(); selectMode(curMode());
  show("sModes");
}

function modeStats(m: Mode){
  const lvls = levelsFor(m);
  const cleared = lvls.filter(done);
  const ticks = (d: LevelDef) => coop ? roomBest(d)! : save.done![d.id].ticks;
  return {
    cleared: cleared.length, total: lvls.length,
    attempts: lvls.reduce((n, l) => n + (save.attempts?.[l.id] || 0), 0),
    // the sum of best times, once every level of the mode is cleared
    best: lvls.length && cleared.length === lvls.length ? cleared.reduce((n, l) => n + ticks(l), 0) : null,
  };
}

function buildModeList(){
  const list = $("modeList"); list.innerHTML = "";
  for (const m of MODES) {
    const st = modeStats(m.id);
    const b = document.createElement("button");
    b.className = "mbtn"; b.dataset.mode = m.id;
    b.style.setProperty("--c", ACCENT[m.id]);
    const tag = coop && !playable(m.id) ? `<em>${t("soon")}</em>` : !ownsMode(m.id) ? `<em class="lock" title="${t("lock.paid")}">${LOCK}</em>` : !coop && m.wip ? `<em>${t("new")}</em>` : "";
    b.innerHTML = `<i></i><b>${m.name}</b>${tag}<small>${st.total ? `${st.cleared}/${st.total}` : ""}</small>`;
    b.onclick = () => { sfx("click"); selectMode(m.id); };
    list.appendChild(b);
  }
}

// the preview: the mode's sample level with its hazards running
let preview: { run: Run; t0: number } | null = null;

function selectMode(m: Mode){
  if (coop) coopMode = m; else { soloMode = m; save.lastMode = m; writeSave(); }
  const info = MODES.find(x => x.id === m)!, st = modeStats(m);
  setAccent(ACCENT[m]);
  $("modeInfo").style.setProperty("--c", ACCENT[m]);
  document.querySelectorAll<HTMLElement>(".mbtn").forEach(b => b.classList.toggle("sel", b.dataset.mode === m));
  $("miTag").textContent = coop
    ? (st.total ? tn("modes.coopRooms", st.total) : t("modes.coopSoon"))
    : info.wip ? t("modes.inProgress") : t("modes.levels", { n: st.total });
  $("miName").textContent = info.name;
  $("miAbout").textContent = coop ? info.coop.about : info.about;
  $("miChips").innerHTML = features(m).map(f => `<span>${f}</span>`).join("");
  $("miCleared").textContent = st.total ? `${st.cleared}/${st.total}` : "–";
  // co-op keeps no attempts; the second stat is the team instead
  $("miAttempts").textContent = coop ? String(teamSize()) : String(st.attempts);
  $("miAttemptsL").textContent = coop ? t("players") : t("attempts");
  $("miBest").textContent = st.best === null ? "–" : fmtTime(st.best);
  const btn = $<HTMLButtonElement>("bModeSelect");
  btn.disabled = coop && !playable(m);
  btn.textContent = btn.disabled ? t("modes.comingSoon") : t("modes.select");
  // the mode's first room in co-op; the solo sample level otherwise, and for modes without rooms
  const def = (coop && levelsFor(m)[0]) || levelById(info.preview);
  preview = def ? { run: newRun(parseLevel(def)), t0: performance.now() / 1000 } : null;
}

/** what you'll meet in a mode's levels, read from the levels themselves */
function features(m: Mode): string[] {
  const lv = levelsFor(m).length ? levelsFor(m) : levelsOf(m), out: string[] = [];
  if (lv.some(l => l.sentries?.length)) out.push(t("feat.sentries"));
  const dirs = new Set(lv.flatMap(l => (l.sweeps || []).map(s => s.dir)));
  if (dirs.has("diag") || dirs.has("antidiag")) out.push(t("feat.waterfalls"));
  if (dirs.has("all")) out.push(t("feat.pulses"));
  if (dirs.has("down") || dirs.has("up") || dirs.has("left") || dirs.has("right")) out.push(t("feat.waves"));
  if (m === "survival" || m === "waves" || coop) out.push(t("feat.timer"));
  if (coop) out.push(t("feat.sharedLives"));
  return out;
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

/** a level's live preview, drawn into a canvas */
export function previewInto(id: string, p: { run: Run; t0: number }){
  const f = fitCanvas(id);
  if (f) drawPreview(f.c, f.w, f.h, p.run, performance.now() / 1000 - p.t0, TICK_MS);
}

/** every frame: the main menu, the live preview on the modes screen, and the lobby's floor */
export function drawPreviews(){
  drawMenu();
  drawHowTo();
  drawSandbox();
  if (preview && screenOn("sModes")) previewInto("modePreview", preview);
  drawLobby();
}

// ---- levels of one mode: tiles on the left, the selected level and Play on the right --------
/** a thin padlock drawn in the text colour, to match the neon UI (an emoji lock is yellow) */
const LOCK = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`;

/** the level selected in each mode, solo and co-op, so coming back shows the same one */
const chosenSolo: Partial<Record<Mode, string>> = {}, chosenCoop: Partial<Record<Mode, string>> = {};
const chosen = () => coop ? chosenCoop : chosenSolo;

/** the levels of a mode; `c` switches to solo or co-op, left out it stays as it was */
export function goLevels(m: Mode = curMode(), c: boolean = coop){
  coop = c;
  if (coop) coopMode = m; else soloMode = m;
  S.screen = "menu"; S.run = null; leaveLevel(); setAccent(ACCENT[m]);
  setTeamChips();
  const info = MODES.find(x => x.id === m)!, st = modeStats(m), lvls = levelsFor(m);
  $("lvTitle").textContent = info.name;
  $("lvBlurb").textContent = coop ? info.coop.blurb : info.blurb;
  $("lvCoins").textContent = num(coins());
  $("lvCleared").textContent = t("ofTotal", { a: st.cleared, b: st.total });
  $("lvBar").style.width = `${st.total ? (100 * st.cleared) / st.total : 0}%`;
  // the first open level not cleared yet: where the player is up to
  const next = lvls.find(d => !done(d) && open(d));
  const grid = $("levelGrid"); grid.innerHTML = "";
  lvls.forEach((def, i) => {
    const isOpenNow = open(def);
    const b = document.createElement("button");
    b.className = "lvl" + (!isOpenNow ? " locked" : "") + (def === next ? " next" : "");
    b.disabled = !isOpenNow;                     // locked levels can't be selected
    b.dataset.id = def.id;
    b.innerHTML = (isOpenNow ? String(i + 1) : LOCK) + (done(def) ? `<span class="mark">✓</span>` : "");
    b.setAttribute("aria-label", t("lv.aria", { n: i + 1, name: levelName(def) }));
    // tap selects; tapping the selected level again plays it
    b.onclick = () => {
      sfx("click");
      if (chosen()[m] === def.id && isOpenNow) playAny(def); else selectLevel(def);
    };
    grid.appendChild(b);
  });
  const keep = lvls.find(d => d.id === chosen()[m]);
  selectLevel(keep || next || (ownsMode(m) ? lvls[lvls.length - 1] : lvls[0]));
  show("sLevels");
  grid.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
}

/** what you have to do, in one line */
function goalText(def: LevelDef): string {
  if (coop) return roomGoal(def);
  const lights = def.map.join("").replace(/[^o1-9]/g, "").length;
  switch (def.mode) {
    case "destination": return t("goal.destination");
    case "collect": return lights === 2 ? t("goal.collect2") : t("goal.collect", { n: lights });
    case "sequence": return t("goal.sequence", { n: lights });
    case "survival": return t("goal.survival", { n: Math.round((def.survive || 0) * (def.beat || 4) * TICK_MS / 1000) });
    case "waves": return t("goal.waves", { n: def.need ?? 0 });
  }
}

/** what is in a level: its hazards, board size and tempo */
function levelChips(def: LevelDef): string[] {
  const out: string[] = [];
  if (coop && def.mode === "collect") out.push(t("chip.lights", { n: roomFacts(def).lights }));
  const n = def.sentries?.length || 0;
  if (n) out.push(tn("chip.sentries", n));
  for (const sw of def.sweeps || []) {
    const name = t(sw.dir === "all" ? "chip.pulse" : sw.dir === "diag" || sw.dir === "antidiag" ? "chip.waterfall" : "chip.wave");
    if (!out.includes(name)) out.push(name);
  }
  if (!out.length) out.push(t("chip.noHazards"));
  out.push(`${def.map[0].length}×${def.map.length}`);
  out.push(t("chip.bpm", { n: Math.round(60000 / ((def.beat || 4) * TICK_MS)) }));
  return out;
}

function selectLevel(def: LevelDef){
  chosen()[def.mode] = def.id;
  const lvls = levelsFor(def.mode), i = lvls.indexOf(def), isOpenNow = open(def), cleared = done(def);
  const next = lvls.find(d => !done(d) && open(d));
  document.querySelectorAll<HTMLElement>(".lvl").forEach(b => b.classList.toggle("sel", b.dataset.id === def.id));
  const state = cleared ? t("lv.isCleared") : !isOpenNow ? t("lv.isLocked") : def === next ? t("lv.upNext") : "";
  $("liTag").textContent = t(coop ? "lv.room" : "lv.level", { n: i + 1 }) + (state ? ` · ${state}` : "");
  $("liName").textContent = levelName(def);
  $("liGoal").textContent = goalText(def);
  $("liChips").innerHTML = levelChips(def).map(c => `<span>${c}</span>`).join("");
  const btn = $<HTMLButtonElement>("bLevelPlay");
  if (coop) {
    // a room's stats are the team's: its shared lives, its best clear, its size
    const best = roomBest(def);
    $("liPresses").textContent = String(roomFacts(def).lives); $("liPressesL").textContent = t("lv.teamLives");
    $("liTime").textContent = best === undefined ? "–" : def.mode === "survival" ? "✓" : fmtTime(best);
    $("liTimeL").textContent = def.mode === "survival" ? t("lv.survived") : t("lv.teamBest");
    $("liAttempts").textContent = String(teamSize()); $("liAttemptsL").textContent = t("players");
    // every person pays the fee for every try; short of coins, nobody starts (alone with
    // bots, short, and today's Endless run not played yet: off to earn coins there)
    const fee = roomFeeNow(def), short = teamShort(fee), mine = fee - coins(), prize = roomRewardNow(def);
    const toEndless = short.length === 1 && mine > 0 && !withPeople() && endlessOpen();
    btn.disabled = short.length > 0 && !toEndless;
    btn.innerHTML = toEndless ? t("lv.shortEndless", { n: num(mine) })
      : short.length ? t("coop.short", { list: listOf(short) })
      : t("lv.playTeam", { n: teamSize() }) + feeTag(fee);
    $("liPrize").innerHTML = COIN + t(clearedBefore(def) ? "lv.prizeAgainEach" : "lv.prizeFirstEach", { n: num(prize) })
      + `<small>${t("coop.feeNote")}</small>`;
  } else {
    const best = save.done?.[def.id];
    $("liPresses").textContent = best?.presses != null ? String(best.presses) : "–"; $("liPressesL").textContent = t("presses");
    $("liTime").textContent = best ? fmtTime(best.ticks) : "–"; $("liTimeL").textContent = t("bestTime");
    $("liAttempts").textContent = String(save.attempts?.[def.id] || 0); $("liAttemptsL").textContent = t("attempts");
    // solo levels are free; the first clear pays, once
    const prize = rewardNow(def);
    btn.disabled = !isOpenNow;
    btn.textContent = !isOpenNow ? t("lv.clearFirst", { n: i }) : best ? t("playAgain") : t("play");
    $("liPrize").innerHTML = !isOpenNow ? "" : prize > 0 ? COIN + t("lv.prizeFirst", { n: num(prize) }) : t("lv.prizeNone");
  }
  if (!ownsMode(def.mode)) {
    // a paid mode not unlocked yet: what it is, and Unlock (free in the dev build for now)
    const name = MODES.find(x => x.id === def.mode)!.name, free = canUnlock();
    $("liPrize").innerHTML = `<small>${t("lock.about", { mode: name })}${coop ? " " + t("lock.hostOwns") : ""}${free ? ` (${t("lock.dev")})` : ""}</small>`;
    btn.disabled = !free;
    btn.textContent = free ? t("lock.unlock", { mode: name }) : t("lock.soon");
    btn.onclick = () => { sfx("click"); if (unlockMode(def.mode)) goLevels(def.mode); };
    return;
  }
  btn.onclick = () => {
    sfx("click");
    if (!isOpenNow) return;
    // a team alone with bots and short of coins goes to today's Endless run to earn them
    if (coop && roomFeeNow(def) > coins() && !withPeople() && endlessOpen()) playEndless(); else playAny(def);
  };
}

/** Play on the levels screen: a solo level, or a room with the lobby's team */
function playAny(def: LevelDef){ if (coop) startRoom(def); else play(def); }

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
  $("bPauseLevels").textContent = t(guest ? "coop.leaveTeam" : !M.active && isEndless() ? "endless.menu" : !M.active && S.wing ? "wing.leave" : "levels");
  if (!M.active && isEndless()) $("pauseName").textContent = t("endless");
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

/** play a solo level (free); a locked mode shows its levels screen with Unlock instead */
export function play(def: LevelDef){
  if (!enterLevel(def)) { goLevels(def.mode, false); selectLevel(def); return; }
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
  $("hGoalLabel").textContent = t("hud.goal.coins");
  $("hTeam").classList.remove("on");
  show(null);
  toast(save.endlessBest ? "" : t("endless.tip"));
}

/** the run ended on a hit: what it earned */
function onEndlessOver(){
  const best = save.endlessBest || 0;
  $("enPrize").innerHTML = `${COIN}+${num(E.coins)}`;
  const isBest = E.coins > 0 && E.coins >= best;
  $("enBest").textContent = isBest ? t("endless.newBest") : t("endless.best", { n: num(best) });
  $("enBest").classList.toggle("best", isBest);
  $("enTime").textContent = fmtTime(S.run?.tick || 0);
  $("enSteps").textContent = String(E.steps);
  $("enBalance").textContent = num(coins());
  // one run a day: when the next opens; the dev build can play the day's board again to test
  $("enNext").textContent = t("endless.next", { t: untilTomorrow() });
  $("bEnAgain").hidden = !canUnlock();
  toast("");
  show("sEndless");
}

let toastTimer = 0;
export function toast(text: string){
  const t = $("toast");
  t.textContent = text; t.classList.toggle("on", !!text);
  clearTimeout(toastTimer);
  if (text) toastTimer = window.setTimeout(() => t.classList.remove("on"), 6000);
}

function onWin(){
  if (S.wing) { onWingCleared(); return; }
  winLabels("presses", "time", "attempts");
  const r = S.run!, def = S.def!;
  $("winMode").textContent = MODES.find(m => m.id === def.mode)!.name;
  $("winName").textContent = levelName(def);
  $("winSwings").textContent = String(r.moves);
  $("winTime").textContent = fmtTime(r.tick);
  $("winAttempts").textContent = String(S.attempt);
  $("winPrize").innerHTML = S.reward > 0 ? `${COIN}+${num(S.reward)}` : "";
  // the win used up the entry: the next level and another go both pay their fee
  const next = nextLevel(def);
  $("bNext").style.display = next ? "" : "none";
  $("bNext").textContent = t("win.next");
  $("bRetry").textContent = t("win.retry");
  show("sWin");
}

/** HUD text, every frame while playing */
export function syncHud(){
  if (M.active) { syncRoomHud(); return; }
  const r = S.run; if (!r) return;
  if (isEndless()) {
    const v = num(E.coins), el = $("hGoalVal");
    if (el.textContent !== v) el.textContent = v;
    $("attempt").classList.remove("on");
    return;
  }
  if (S.wing) { syncWingHud(r); return; }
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

// ---- the Dungeon (game/wing.ts, docs/dungeon-design.md) ---------------------------------------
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
  const at = $("attempt"), hits = t("wing.hits", { n: w.hits });
  if (at.textContent !== hits) at.textContent = hits;
  at.classList.toggle("on", S.screen === "play" && r.tick < 12 && w.hits > 0 && r.status === "play");
}

/** a word on what just happened in a room */
export function wingNote(n: WingNote){
  switch (n.kind) {
    // each room wears its mode's colour, like a level of that mode
    case "room": toast(""); setAccent(ACCENT[S.def!.mode]); break;
    case "key": toast(t("wing.gotKey")); break;
    case "gem": toast(t("wing.gotGem", { a: n.found, b: n.of })); break;
    case "locked": toast(t("wing.locked")); break;
    case "shut": toast(t("wing.shut")); break;
  }
}

/** the end of a wing, solo */
function onWingCleared(){ const w = S.wing!; showWingResults(w.def, w.st, w.hits); }
/** the end of a wing, solo or with the team: the rooms you saw, the gems you found and the hits */
export function showWingResults(def: WingDef, st: WingState, hits: number){
  $("hTeam").classList.remove("on");
  $("winMode").textContent = t("dungeon");
  $("winName").textContent = wingName(def);
  $("winPrize").innerHTML = "";
  winLabels("wing.rooms", "wing.gems", "wing.hitsLabel");
  $("winSwings").textContent = `${st.seen.length}/${def.rooms.length}`;
  $("winTime").textContent = `${st.gems.length}/${gemsIn(def)}`;
  $("winAttempts").textContent = String(hits);
  $("bNext").style.display = "none";
  $("bRetry").textContent = t(M.wing ? "dg.findNew" : "wing.again");
  $("bWinLevels").textContent = t("back");
  show("sWin");
}
/** the three numbers on the results screen: their labels */
function winLabels(a: Key, b: Key, c: Key){
  const spans = document.querySelectorAll<HTMLElement>("#sWin .stats span");
  [a, b, c].forEach((k, i) => { if (spans[i]) spans[i].textContent = t(k); });
  $("bWinLevels").textContent = t("levels");
}

/** back from the game modes screen: to the lobby in co-op, the main menu solo */
function modesBack(){ if (coop) goLobby(); else goMenu(); }

/** the Android back button on a menu: one screen back. false on the main menu */
export function back(): boolean {
  if (screenOn("sLevels")) { goModes(); return true; }
  if (screenOn("sModes")) { modesBack(); return true; }
  if (screenOn("sMenu") && tab !== "play") { goMenu(); return true; }
  if (screenOn("sHow")) { goMenu(tab); return true; }
  if (screenOn("sSbx")) { goMenu("settings"); return true; }
  if (screenOn("sRoom")) { lobbyBack(); return true; }
  if (screenOn("sRoomOver")) { roomLevels(); return true; }
  if (screenOn("sEndless")) { goMenu(); return true; }
  return false;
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
  // Play together: choose a dungeon and find a group (ui/dungeon.ts); the team card opens the lobby
  on("bCoop", () => goDungeon());
  on("bTeam", goLobby);
  // the rooms' button plays where you're up to (all cleared: that mode's levels)
  on("bContinue", () => { const at = continueAt(); if (at.def) play(at.def); else goLevels(at.mode, false); });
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
  // a tab from any screen with the rail; leaving a co-op screen leaves the team as Back does
  const toTab = (which: Tab) => {
    if (screenOn("sRoom") || (coop && (screenOn("sModes") || screenOn("sLevels")))) lobbyBack(which);
    else goMenu(which);
  };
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
  on("bModesBack", modesBack);
  on("bModeSelect", () => { if (!coop || playable(curMode())) goLevels(curMode()); });
  on("bLevelsBack", () => goModes());
  on("pauseBtn", pauseAny);
  on("bResume", unpause);
  on("bRestart", () => {
    if (M.active) { againRoom(); return; }
    S.attempt++; restart(); show(null);
  });
  on("bPauseLevels", () => { if (M.active) roomLevels(); else if (isEndless() || S.wing) goMenu(); else goLevels(S.def?.mode, false); });
  on("bEnAgain", () => playEndless(true));
  on("bEnMenu", () => goMenu());
  on("bNext", () => { const n = S.def && nextLevel(S.def); if (n) play(n); });
  on("bRetry", () => {
    if (M.wing) { goDungeon(true); return; }
    if (S.wing) { playWing(S.wing.def, true); return; }
    S.attempt++; play(S.def!);
  });
  on("bWinLevels", () => { if (M.wing) goDungeon(); else if (S.wing) goMenu(); else goLevels(S.def?.mode, false); });
  S.onWingNote = wingNote;
}
