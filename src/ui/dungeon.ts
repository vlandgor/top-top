import { sfx } from "../audio/audio";
import { M, PLAYER_COLORS, startWingMatch, type Slot } from "../game/match";
import { cancel, elapsed, find, group, isReady, newMatchmaking, ready, READY_S, step, toFind, type Member, type MmEvent } from "../game/matchmaking";
import { S } from "../game/session";
import { gemsIn, roomOf, type WingDef } from "../game/wing";
import { levelName, t } from "../i18n";
import { WINGS } from "../levels/wings";
import { drawSeat, drawWingMap } from "../render/menu-art";
import { C, rgba } from "../render/theme";
import { mySkin } from "../render/skins";
import { save } from "../storage/save";
import { $, fitCanvasEl, goMenu, screenOn, toast, wingName } from "./menus";
import { dungeonParty, enterRoom } from "./room";
import { roomsBack, roomsOn } from "./rooms";

// ---------------------------------------------------------------------------
// THE DUNGEON SCREEN — choose a dungeon, then find a group of 4 to play it with
// (game/matchmaking.ts). A pane of the main menu, reached from Play together and from the Play
// tab's Dungeon, with the rail and the top line as on the Play tab:
//
//   - left: the dungeons (a wing's card with its map and your progress; the next, locked; more soon)
//   - right, where the Play tab has the team: your group, and the main button, the same size and
//     place as Play together. It reads Find group (Enter when your party is already 4), then
//     Finding group while the search runs (tap to cancel), then Group found
//   - while a search runs, a pill in the top line on every tab, so you can look around meanwhile
//   - the ready check: a panel over whichever menu is showing; Ready, or Leave
//
// For now the players found are bots with names, found after a short delay each, as a real
// search would. Friends from another phone can't play a dungeon yet, so Find group waits for that.
// ---------------------------------------------------------------------------

const mm = newMatchmaking();
/** the dungeon chosen on the screen */
let chosen: WingDef = WINGS[0];
/** seconds: the clock the search runs on */
const now = () => performance.now() / 1000;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export const dungeonOn = () => screenOn("sMenu") && $("pDungeon").classList.contains("on");
/** a search or a ready check is going on */
export const looking = () => mm.phase !== "idle";

/** the Dungeon screen; `andFind` starts looking for a group at once (Find a new group, after a wing) */
export function goDungeon(andFind = false){
  goMenu("play");
  $("pPlay").classList.remove("on");
  $("pDungeon").classList.add("on");
  $("bMBack").hidden = false;
  $("mTitle").textContent = t("dg.title");
  $("mSub").textContent = t("dg.titleSub");
  renderDungeon();
  if (andFind && mm.phase === "idle") startFind();
}
/** back to the Play tab (a search goes on: the pill shows it) */
function back(){ goMenu("play"); }
/** what the main menu needs to do when it shows a tab: the Dungeon pane and its Back go */
export function leaveDungeonPane(){ $("pDungeon").classList.remove("on"); $("bMBack").hidden = true; }

// ---- the screen ------------------------------------------------------------------------------
export function renderDungeon(){
  if (!dungeonOn()) return;
  const open = WINGS.length;
  $("dgListCount").textContent = t("dg.listCount", { n: open });
  $("dgWings").innerHTML = WINGS.map((w, i) => wingCard(w, i)).join("") + moreRow();
  $("dgWings").querySelectorAll<HTMLElement>(".dwing").forEach(el => el.onclick = () => {
    const w = WINGS.find(x => x.id === el.dataset.id);
    if (!w || w === chosen || looking()) return;
    sfx("click"); chosen = w; renderDungeon();
  });
  renderGroup();
}

function wingCard(w: WingDef, i: number): string {
  const st = save.wings?.[w.id], done = save.wingsDone?.[w.id];
  const bosses = w.rooms.filter(r => r.kind === "boss").length, gems = gemsIn(w);
  const seen = st?.seen.length ?? 0, pct = Math.round(100 * seen / w.rooms.length);
  const prog = st ? `${t("dg.progress", { n: seen, m: w.rooms.length })}<span class="dbar"><i style="width:${pct}%"></i></span>`
    : done ? t("dg.done", { a: done.gems.length, b: gems }) : t("dg.notStarted");
  return `<button class="dwing${w === chosen ? " sel" : ""}" data-id="${w.id}">
    <span class="dwtext">
      <span class="eyebrow">${t("dg.wingN", { n: i + 1 })}${!st && !done ? " · " + t("new") : ""}</span>
      <b>${wingName(w)}</b>
      <small>${t("dg.facts", { rooms: w.rooms.length, bosses })}<br>${t("dg.gems", { n: gems })}</small>
      <small class="dprog">${prog}</small>
      <small>${t("dg.size")}</small>
    </span>
    <canvas data-map="${w.id}"></canvas></button>`;
}
function moreRow(): string {
  const last = WINGS[WINGS.length - 1];
  const lock = `<svg viewBox="0 0 20 20" width="10" height="10"><path d="M6 9V7a4 4 0 0 1 8 0v2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="4" y="9" width="12" height="9" rx="2" fill="currentColor"/></svg>`;
  return `<div class="dmore"><div><span class="eyebrow">${lock}${t("dg.wingN", { n: WINGS.length + 1 })}</span>
    <b>${t("dg.locked")}</b><small>${t("dg.opensAfter", { name: wingName(last) })}</small></div>
    <div class="dsoon"><span>${t("menu.soon")}</span></div></div>`;
}

/** your group and the main button, as the search stands */
function renderGroup(){
  const { party, online } = dungeonParty();
  const g = looking() ? group(mm) : party;
  $("dgCount").textContent = `${g.length} / 4`;
  const seats = $("dgSeats").querySelectorAll<HTMLElement>(".dseat");
  seats.forEach((el, i) => {
    const who = g[i];
    el.querySelector("b")!.textContent = who ? (who.kind === "you" ? t("dg.you") : who.name) : "";
    el.querySelector("small")!.textContent = who ? t(`dg.role.${who.kind}`) : mm.phase === "search" && i === g.length ? t("dg.seatFinding") : "";
  });
  const toGo = Math.max(0, 4 - g.length);
  $("dgLine").innerHTML = online ? t("dg.onlineNext")
    : mm.phase === "search" ? t("dg.foundLine", { a: mm.found.length, b: toFind(mm) })
    : toGo ? t("dg.toFind", { n: toGo }) : t("dg.full");
  // the main button
  const b = $("bFind") as HTMLButtonElement;
  b.classList.toggle("wait", mm.phase === "search");
  b.disabled = online && !looking();
  $("fdTitle").textContent = mm.phase === "search" ? t("dg.finding") : mm.phase !== "idle" ? t("dg.groupFound") : toGo ? t("dg.find") : t("dg.enter");
  $("fdSub").textContent = mm.phase === "search" ? t("dg.findingSub", { t: mmss(elapsed(mm, now())) })
    : mm.phase !== "idle" ? t("dg.readyCheck")
    : toGo ? t("dg.findSub", { n: toGo }) : t("dg.enterSub");
}

/** every frame: the maps, the seats stepping, and the search's clock */
export function drawDungeon(t0: number){
  const g = looking() ? group(mm) : dungeonParty().party;
  $("dgSeats").querySelectorAll("canvas").forEach((cv, i) => {
    const f = fitCanvasEl(cv); if (!f) return;
    const color = PLAYER_COLORS[i];
    cv.classList.toggle("on", !!g[i]); cv.classList.toggle("open", !g[i]);
    cv.style.setProperty("--c", color);
    if (g[i]) drawSeat(f.c, f.w, f.h, color, i, t0);
    else if (mm.phase === "search" && i === g.length) spinner(f.c, f.w, f.h, t0);
    else plus(f.c, f.w, f.h);
  });
  document.querySelectorAll<HTMLCanvasElement>("#dgWings canvas[data-map]").forEach(cv => {
    const w = WINGS.find(x => x.id === cv.dataset.map), f = fitCanvasEl(cv);
    if (w && f) drawWingMap(f.c, f.w, f.h, t0, mySkin(), w, save.wings?.[w.id] ?? null, save.wingsDone?.[w.id] ?? null);
  });
  if (mm.phase === "search") $("fdSub").textContent = t("dg.findingSub", { t: mmss(elapsed(mm, now())) });
}
function plus(c: CanvasRenderingContext2D, w: number, h: number){
  c.clearRect(0, 0, w, h); c.fillStyle = C.dim; c.font = `600 ${Math.round(h * 0.42)}px ui-sans-serif,system-ui`;
  c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("+", w / 2, h / 2 + 1);
}
function spinner(c: CanvasRenderingContext2D, w: number, h: number, t0: number){
  c.clearRect(0, 0, w, h);
  const r = Math.min(w, h) * 0.22, a = t0 * 6;
  c.lineWidth = Math.max(2, r * 0.28); c.lineCap = "round";
  c.strokeStyle = rgba("#ffffff", 0.12); c.beginPath(); c.arc(w / 2, h / 2, r, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = "#c9d1dc"; c.beginPath(); c.arc(w / 2, h / 2, r, a, a + Math.PI * 0.6); c.stroke();
}

// ---- the search ------------------------------------------------------------------------------
function startFind(){
  const { party, online } = dungeonParty();
  if (online) { toast(t("dg.onlineNext")); return; }
  handle(find(mm, chosen.id, party, now()));
  renderGroup();
}
function stopFind(){
  cancel(mm);
  hideReady();
  renderGroup();
  toast(t("dg.cancelled"));
}

/**
 * Every frame (main.ts): the search goes on wherever you are in the menus. It stops if you go
 * into a level, Endless or a co-op room on your own: a group can't wait for that.
 */
export function tickDungeon(){
  if (!looking()) { $("mmPill").hidden = true; return; }
  if (S.screen !== "menu" || M.active) { cancel(mm); hideReady(); $("mmPill").hidden = true; return; }
  handle(step(mm, now()));
  // the pill in the top line
  $("mmPill").hidden = mm.phase !== "search";
  if (mm.phase === "search") {
    const txt = `${group(mm).length}/4 · ${mmss(elapsed(mm, now()))}`;
    if ($("mmPillT").textContent !== txt) $("mmPillT").textContent = txt;
  }
  if (mm.phase === "ready" || mm.phase === "count") syncReady();
}

function handle(events: MmEvent[]){
  for (const e of events) {
    switch (e.kind) {
      case "found": sfx("pick", group(mm).length); toast(t("dg.hello", { name: e.member.name })); break;
      case "group": sfx("bonus"); showReady(); break;
      case "count": sfx("beat", 0); break;
      case "timeout": hideReady(); toast(t("dg.timeout")); break;
      case "enter": enter(); break;
    }
  }
  if (events.length) renderGroup();
}

// ---- the ready check -------------------------------------------------------------------------
function showReady(){
  const w = WINGS.find(x => x.id === mm.wing) ?? chosen, st = save.wings?.[w.id];
  $("rcName").textContent = wingName(w);
  $("rcWhere").textContent = st ? t("dg.where", { room: levelName(roomOf(w, st.room)), n: st.seen.length, m: w.rooms.length })
    : t("dg.whereNew", { m: w.rooms.length });
  $("rcNote").textContent = t("dg.rcNote", { s: READY_S });
  $("readyCheck").hidden = false;
  syncReady();
}
function hideReady(){ $("readyCheck").hidden = true; }

function syncReady(){
  const g = group(mm), at = now();
  $("rcSeats").querySelectorAll<HTMLElement>(".rcseat").forEach((el, i) => {
    const who = g[i]; el.hidden = !who; if (!who) return;
    el.style.setProperty("--c", PLAYER_COLORS[i]);
    el.querySelector("b")!.textContent = who.kind === "you" ? t("dg.you") : who.name;
    el.querySelector("small")!.textContent = t(`dg.role.${who.kind}`);
    el.querySelector("i")!.classList.toggle("ok", isReady(mm, who, at));
    const f = fitCanvasEl(el.querySelector("canvas")!);
    if (f) drawSeat(f.c, f.w, f.h, PLAYER_COLORS[i], i, at);
  });
  const btn = $("rcReady") as HTMLButtonElement;
  const label = mm.phase === "count" ? t("dg.entering")
    : mm.youReady ? t("dg.waiting") : t("dg.ready", { n: Math.max(0, Math.ceil(mm.until - at)) });
  if (btn.textContent !== label) btn.textContent = label;
  btn.disabled = mm.youReady || mm.phase === "count";
  ($("rcLeave") as HTMLButtonElement).disabled = mm.phase === "count";
}

// ---- in, and back ----------------------------------------------------------------------------
/** the group goes in: you, your friends, and the players found, at your place in the wing */
function enter(){
  hideReady();
  const w = WINGS.find(x => x.id === mm.wing) ?? chosen;
  const slots: Slot[] = group(mm).map((x: Member): Slot => x.kind === "you" ? { kind: "you", skill: "normal", name: x.name } : { kind: "bot", skill: x.skill, name: x.name, friend: x.kind === "friend" });
  mm.found = [];
  startWingMatch(w, slots);
  enterRoom();
}

/** tools and tests: find the whole group at once and open the ready check (tools/audit-screens.py) */
export function formGroupNow(){
  if (mm.phase === "idle") startFind();
  for (let k = 1; mm.phase === "search" && k < 60; k++) handle(step(mm, now() + k));
  // the clock jumped ahead: the ready check runs from now
  if (mm.phase === "ready") mm.until = now() + READY_S;
}

export function initDungeon(){
  // the top line's Back is shared with the Rooms pane (ui/rooms.ts)
  $("bMBack").addEventListener("click", () => { sfx("click"); if (roomsOn()) roomsBack(); else back(); });
  $("bFind").addEventListener("click", () => {
    sfx("click");
    if (mm.phase === "idle") startFind();
    else if (mm.phase === "search") stopFind();
    else showReady();
  });
  $("mmPill").addEventListener("click", () => { sfx("click"); goDungeon(); });
  $("rcReady").addEventListener("click", () => { sfx("click"); handle(ready(mm, now())); syncReady(); });
  $("rcLeave").addEventListener("click", () => { sfx("click"); stopFind(); });
}
