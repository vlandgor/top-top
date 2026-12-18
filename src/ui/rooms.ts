import type { LevelDef, Mode, Run } from "../core/types";
import { sfx } from "../audio/audio";
import { MODES } from "../levels/levels";
import { isBoss, roomsOf } from "../levels/rooms";
import { parseLevel } from "../levels/parse";
import { newRun } from "../game/rules";
import { endlessOpen, isCleared, isOpen, rewardNow, TICK_MS } from "../game/session";
import { roomFeeNow, roomRewardNow, clearedBefore } from "../game/match";
import { drawPreview } from "../render/draw";
import { ACCENT, PLAYER_COLORS } from "../render/theme";
import { save, writeSave } from "../storage/save";
import { canUnlock, coins, ownsMode, unlockMode } from "../storage/wallet";
import { levelName, listOf, num, t, tn } from "../i18n";
import { myId, onPartyMsg, P, partySend } from "../net/party";
import { bestNow, friendsBest, postActivity } from "../net/social";
import { F } from "../net/friends";
import { colorOf } from "./friends";
import { $, fitCanvasEl, goMenu, play, playEndless, screenOn } from "./menus";
import { fitSoon } from "./fit";
import { isGuest, leaderName, onGroup, roomFacts, roomGoal, startRoom, teamShort, teamSize, withPeople } from "./room";
import { drawGroupCard, initGroupCard, renderGroupCard } from "./group";

// ---------------------------------------------------------------------------
// ROOMS — the single rooms: 10 per mode, played alone or with your group (levels/rooms.ts).
// A pane of the main menu, built like the Dungeon screen: on the left the game modes, then one
// mode's rooms; on the right your group and the main button, where the Play tab has them.
//   Play tab (Rooms panel) -> Rooms: game modes -> a mode's rooms -> Play
// Alone, Play starts the room with the solo rules (menus.ts: play); with a group of 2-4, as a
// co-op room (ui/room.ts: startRoom), online when friends are on other phones. Online, the
// leader's screen is sent to everyone in the group ("pick"): a guest sees the room the leader is
// looking at, and the leader's Play starts it for all.
// ---------------------------------------------------------------------------

type View = "modes" | "rooms";
let view: View = "modes";
let mode: Mode = save.lastMode && MODES.some(m => m.id === save.lastMode) ? save.lastMode : "destination";
/** the room chosen in each mode, so coming back shows the same one */
const chosen: Partial<Record<Mode, string>> = {};
/** the live preview: the chosen mode's next room, or the chosen room */
let preview: { id: string; run: Run; t0: number } | null = null;
/** on a guest's phone: what the leader last showed */
let leaderPick: { v: View; m: Mode; r: string } | null = null;

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const LOCK = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
const COIN = `<i class="coin"></i>`;

/** the Rooms pane is showing */
export const roomsOn = () => screenOn("sMenu") && $("pRoomsPane").classList.contains("on");
/** a mode's next room: the first open one not cleared yet, or null when all are */
export const nextRoom = (m: Mode): LevelDef | null => ownsMode(m) ? roomsOf(m).find(d => !isCleared(d.id) && isOpen(d)) ?? null : null;
const clearedIn = (m: Mode) => roomsOf(m).filter(d => isCleared(d.id)).length;
const chosenRoom = (): LevelDef => {
  const list = roomsOf(mode);
  return list.find(d => d.id === chosen[mode]) || nextRoom(mode) || list[ownsMode(mode) ? list.length - 1 : 0];
};

/**
 * Open the Rooms pane. With a mode, straight to its rooms (`room` chosen); without, the modes.
 * A guest sees whatever the leader shows.
 */
export function goRooms(m?: Mode, room?: string){
  goMenu("play");
  $("pPlay").classList.remove("on");
  $("pRoomsPane").classList.add("on");
  $("bMBack").hidden = false;
  if (m) { mode = m; view = "rooms"; if (room) chosen[m] = room; }
  else view = "modes";
  if (isGuest() && leaderPick) follow(leaderPick);
  render();
  sendPick();
}
/** goMenu calls this: the pane, its colours and its Back go */
export function leaveRoomsPane(){
  $("pRoomsPane").classList.remove("on");
  ($("sMenu").querySelector(".mdot") as HTMLElement).style.cssText = "";
  $("mTitle").style.color = "";
}
/** Back on the Rooms pane: from a mode's rooms to the modes, from the modes to the Play tab */
export function roomsBack(){
  if (view === "rooms" && !isGuest()) { view = "modes"; render(); sendPick(); return; }
  goMenu("play");
}

// ---- drawing it ------------------------------------------------------------------------------
function render(){
  if (!roomsOn()) return;
  const dot = $("sMenu").querySelector(".mdot") as HTMLElement, c = ACCENT[mode];
  if (view === "rooms") {
    $("mTitle").textContent = MODES.find(x => x.id === mode)!.name;
    $("mTitle").style.color = c; dot.style.cssText = `background:${c};box-shadow:0 0 8px ${c}`;
    $("mSub").textContent = t("rm.roomsSub");
  } else {
    $("mTitle").textContent = t("rm.title"); $("mTitle").style.color = ""; dot.style.cssText = "";
    $("mSub").textContent = t("rm.sub");
  }
  $("rModes").hidden = view !== "modes";
  $("rRooms").hidden = view !== "rooms";
  if (view === "modes") renderModes(); else renderRooms();
  renderGroup();
  renderButton();
  fitSoon();
}

function renderModes(){
  let all = 0, done = 0;
  const box = $("rmList"); box.innerHTML = "";
  for (const m of MODES) {
    const list = roomsOf(m.id), c = clearedIn(m.id), owned = ownsMode(m.id);
    all += list.length; done += c;
    const b = document.createElement("button");
    b.className = "rmode" + (m.id === mode ? " sel" : "");
    b.style.setProperty("--c", ACCENT[m.id]);
    b.innerHTML = `<i></i><span class="rt"><b>${m.name}</b><small>${m.blurb}</small></span><span class="rp">${owned
      ? `<span>${c} / ${list.length}</span><span class="rbar"><i style="width:${(100 * c) / list.length}%"></i></span>`
      : `<span class="rlock">${LOCK}</span>`}</span>`;
    // tap picks a mode; tapping the picked one again opens its rooms
    b.onclick = () => {
      if (isGuest()) return;
      sfx("click");
      if (mode === m.id && owned) { view = "rooms"; render(); sendPick(); return; }
      mode = m.id; save.lastMode = m.id; writeSave(); render(); sendPick();
    };
    box.appendChild(b);
  }
  $("rHead").textContent = t("modes.title");
  $("rCount").textContent = t("ofTotal", { a: done, b: all });
  const info = MODES.find(x => x.id === mode)!, owned = ownsMode(mode);
  $("rmInfo").style.setProperty("--c", ACCENT[mode]);
  $("rmTag").textContent = t(owned ? "rm.tagFree" : "rm.tagPaid", { n: roomsOf(mode).length });
  $("rmName").textContent = info.name;
  $("rmAbout").textContent = info.about;
  $("rmTags").innerHTML = features(mode).map(f => `<span>${f}</span>`).join("");
  showPreview(nextRoom(mode) || roomsOf(mode)[0]);
}

function renderRooms(){
  const list = roomsOf(mode), owned = ownsMode(mode), def = chosenRoom(), next = nextRoom(mode);
  $("rHead").textContent = t("menu.rooms");
  $("rCount").textContent = t("ofTotal", { a: clearedIn(mode), b: list.length });
  const grid = $("rGrid"); grid.innerHTML = "";
  grid.style.setProperty("--c", ACCENT[mode]);
  list.forEach((d, i) => {
    const done = isCleared(d.id), open = owned && (isOpen(d) || done), boss = isBoss(d), sel = d.id === def.id;
    const b = document.createElement("button");
    b.className = "rtile" + (done ? " done" : "") + (!open ? " lk" : "") + (boss ? " boss" : "") + (sel ? " sel" : "");
    const mark = done ? `<span class="ck">✓</span>` : !open ? `<span class="lki">${LOCK}</span>` : boss ? `<span class="crown">${t("rm.boss").toUpperCase()}</span>` : "";
    const pick = isGuest() && sel ? `<span class="pick" style="--p:${PLAYER_COLORS[0]}">${esc(leaderName())}</span>` : "";
    // friends playing this room right now: a dot each, in their colour
    const here = [...F.online].filter(([, pr]) => pr.m === mode && pr.r === i + 1).slice(0, 3)
      .map(([id], k) => `<i class="fdot" style="--c:${colorOf(id)};right:${6 + k * 9}px"></i>`).join("");
    b.innerHTML = `<span class="n">${i + 1}</span><small>${open || done ? levelName(d) : boss ? t("rm.boss") : ""}</small>${pick || mark}${here}`;
    b.setAttribute("aria-label", t("lv.aria", { n: i + 1, name: levelName(d) }));
    // tap picks a room; tapping the picked one again plays it
    b.onclick = () => {
      if (isGuest()) return;
      sfx("click");
      if (sel && open) { go(); return; }
      chosen[mode] = d.id; render(); sendPick();
    };
    grid.appendChild(b);
  });
  const i = list.indexOf(def), open = owned && isOpen(def), done = isCleared(def.id), n = teamSize();
  const state = done ? t("lv.isCleared") : !open ? t("lv.isLocked") : def === next ? t("lv.upNext") : "";
  $("rrInfo").style.setProperty("--c", ACCENT[mode]);
  $("rrTag").textContent = t("lv.room", { n: i + 1 }) + (isBoss(def) ? ` · ${t("rm.boss")}` : "") + (state ? ` · ${state}` : "");
  $("rrName").textContent = levelName(def);
  $("rrGoal").textContent = n > 1 ? roomGoal(def) : goalText(def);
  $("rrTags").innerHTML = chips(def).map(c => `<span>${c}</span>`).join("");
  // what a clear pays: alone, the first clear; in a group, each person's prize
  const prize = n > 1 ? roomRewardNow(def) : rewardNow(def);
  $("rrPay").innerHTML = !owned || !open ? "" : prize > 0
    ? COIN + t(n > 1 ? (clearedBefore(def) ? "lv.prizeAgainEach" : "lv.prizeFirstEach") : "lv.prizeFirst", { n: num(prize) })
    : t("lv.prizeNone");
  renderBest(def, n);
  showPreview(def);
}

/** Friends' best on the chosen room, at your group's size: the best three groups with you or a friend in them */
function renderBest(def: LevelDef, n: number){
  const box = $("rrBest"), list = bestNow(def.id, n);
  if (list === null) {
    box.hidden = true;
    friendsBest(def.id, n).then(l => { if (l.length && roomsOn() && view === "rooms" && chosenRoom().id === def.id && teamSize() === n) render(); });
    return;
  }
  box.hidden = !list.length;
  if (!list.length) return;
  const me = myId(), mine = list.find(b => b.mine)?.ticks ?? Infinity;
  const who = (b: { names: string[]; players: string[] }) => b.players.map((p, k) => p === me ? t("rm.you") : esc(b.names[k] ?? "?"))
    .sort((a, b) => (a === t("rm.you") ? -1 : b === t("rm.you") ? 1 : 0)).join(" & ");
  const secs = (ticks: number) => { const s = ticks * TICK_MS / 1000; return s >= 60 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}` : t("secs", { n: s.toFixed(1) }); };
  box.innerHTML = `<span class="h">${n > 1 ? t("rm.bestGroup", { n }) : t("rm.bestSolo")}</span>` + list.map(b => {
    const c = b.mine ? "#4db2ff" : colorOf(b.players.find(p => p !== me) ?? "");
    return `<span class="r${b.mine ? " me" : b.ticks < mine ? " beat" : ""}" style="--c:${c}"><i></i><b>${who(b)}</b><span>${secs(b.ticks)}</span></span>`;
  }).join("");
}

/** your group: the seats, a line on what it means here, and one action */
function renderGroup(){
  const n = teamSize(), def = chosenRoom();
  const { lights, lives } = roomFacts(def);
  renderGroupCard($("rGroup"), isGuest() ? t("rm.guestLine", { name: esc(leaderName()) })
    : view === "modes" ? (n > 1 ? t("rm.adaptN", { n }) : t("rm.adaptSolo"))
    : n === 1 ? t("rm.soloLine")
    : def.mode === "collect" || def.mode === "sequence" ? t("rm.groupLights", { n, lights, lives }) : t("rm.groupLine", { n, lives }));
}

/** the main button: Choose a room / Play / Unlock, or, for a guest, the leader picks */
function renderButton(){
  const b = $<HTMLButtonElement>("bRoomGo"), n = teamSize();
  let title = "", sub = "", off = false;
  b.classList.toggle("wait", isGuest());
  if (isGuest()) { title = t("rm.leaderPicks"); sub = t("rm.choosing", { name: leaderName() }); }
  else if (!ownsMode(mode)) {
    const name = MODES.find(x => x.id === mode)!.name;
    off = !canUnlock(); title = off ? t("lock.soon") : t("rm.unlock"); sub = off ? name : t("lock.dev");
  } else if (view === "modes") {
    const nx = nextRoom(mode), name = MODES.find(x => x.id === mode)!.name;
    title = t("rm.choose");
    sub = nx ? t("rm.chooseSub", { mode: name, n: roomsOf(mode).indexOf(nx) + 1 }) : t("rm.allClear", { mode: name });
  } else {
    const def = chosenRoom(), i = roomsOf(mode).indexOf(def);
    if (!isOpen(def)) { off = true; title = t("rm.clearFirst", { n: i }); }
    else if (n === 1) { title = isCleared(def.id) ? t("playAgain") : t("play"); sub = t("rm.playSolo", { n: i + 1 }); }
    else {
      // every person pays the fee for every try; short of coins, nobody starts (alone with test
      // bots and short: off to today's Endless run to earn some)
      const fee = roomFeeNow(def), short = teamShort(fee), mine = fee - coins();
      const toEndless = short.length === 1 && mine > 0 && !withPeople() && endlessOpen();
      title = t("play");
      // the group's size is in the panel above; the line says what each person pays
      sub = fee > 0 ? `${t("lv.room", { n: i + 1 })} · ${COIN}${t("rm.each", { n: num(fee) })}` : t("rm.playGroup", { n: i + 1, m: n });
      if (toEndless) sub = t("lv.shortEndless", { n: num(mine) });
      else if (short.length) { off = true; sub = t("coop.short", { list: listOf(short) }); }
    }
  }
  b.disabled = off;
  $("rgoTitle").textContent = title;
  $("rgoSub").innerHTML = sub;
}

/** the main button, or a second tap on the chosen room */
function go(){
  if (isGuest()) return;
  if (!ownsMode(mode)) { if (unlockMode(mode)) { postActivity("unlock", { mode }); render(); } return; }
  if (view === "modes") { view = "rooms"; render(); sendPick(); return; }
  const def = chosenRoom();
  if (!isOpen(def)) return;
  chosen[mode] = def.id;
  if (teamSize() === 1) { play(def); return; }
  if (roomFeeNow(def) > coins() && !withPeople() && endlessOpen()) { playEndless(); return; }
  startRoom(def);
}

// ---- the leader's screen, followed by the group ---------------------------------------------
function sendPick(){
  if (P.role !== "host" || !withPeople() || !roomsOn()) return;
  partySend("pick", { v: view, m: mode, r: chosenRoom().id });
}
function follow(p: { v: View; m: Mode; r: string }){ view = p.v; mode = p.m; chosen[p.m] = p.r; }

// ---- what a room asks, in words and chips -----------------------------------------------------
/** what you have to do alone, in one line */
function goalText(def: LevelDef): string {
  const lights = def.map.join("").replace(/[^o1-9]/g, "").length;
  switch (def.mode) {
    case "destination": return t("goal.destination");
    case "collect": return lights === 2 ? t("goal.collect2") : t("goal.collect", { n: lights });
    case "sequence": return t("goal.sequence", { n: lights });
    case "survival": return t("goal.survival", { n: Math.round((def.survive || 0) * (def.beat || 4) * TICK_MS / 1000) });
    case "waves": return t("goal.waves", { n: def.need ?? 0 });
  }
}
/** what is in a room: its hazards, board size and tempo */
function chips(def: LevelDef): string[] {
  const out: string[] = [];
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
/** what you'll meet in a mode's rooms, read from the rooms themselves */
function features(m: Mode): string[] {
  const list = roomsOf(m), out: string[] = [];
  if (list.some(l => l.sentries?.length)) out.push(t("feat.sentries"));
  const dirs = new Set(list.flatMap(l => (l.sweeps || []).map(s => s.dir)));
  if (dirs.has("diag") || dirs.has("antidiag")) out.push(t("feat.waterfalls"));
  if (dirs.has("all")) out.push(t("feat.pulses"));
  if (dirs.has("down") || dirs.has("up") || dirs.has("left") || dirs.has("right")) out.push(t("feat.waves"));
  if (m === "survival" || m === "waves") out.push(t("feat.timer"));
  return out;
}

function showPreview(def: LevelDef){
  if (preview?.id === def.id) return;
  preview = { id: def.id, run: newRun(parseLevel(def)), t0: performance.now() / 1000 };
}

/** every frame while the pane shows: the seats stepping, the preview's hazards running */
export function drawRooms(now: number){
  drawGroupCard($("rGroup"), now);
  const cv = $<HTMLCanvasElement>(view === "modes" ? "rmPreview" : "rrPreview");
  const f = fitCanvasEl(cv);
  if (f && preview) drawPreview(f.c, f.w, f.h, preview.run, now - preview.t0, TICK_MS);
}

export function initRooms(){
  onPartyMsg("pick", m => {
    if (P.role !== "guest" || m.from !== P.hostId || !MODES.some(x => x.id === m.m)) return;
    leaderPick = { v: m.v === "rooms" ? "rooms" : "modes", m: m.m as Mode, r: String(m.r) };
    if (roomsOn()) { follow(leaderPick); render(); }
  });
  // the group changed: draw it again, and a newcomer gets the leader's screen
  onGroup(() => { if (!isGuest()) leaderPick = null; render(); sendPick(); });
  $("bRoomGo").addEventListener("click", () => { sfx("click"); go(); });
  initGroupCard($("rGroup"), () => goMenu("friends"));
}
