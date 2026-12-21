import { sfx } from "../audio/audio";
import { PLAYER_COLORS } from "../game/match";
import { endlessOpen } from "../game/session";
import { bestStreak, hasSkin, markSeen, NEEDS, newSkins, ownedSkins, progress, STARTERS, TIER_COLOR, tierOf, TIERS, type Tier } from "../game/unlocks";
import { t, type Key } from "../i18n";
import type { Mode } from "../core/types";
import { isBoss, roomsOf } from "../levels/rooms";
import { WINGS } from "../levels/wings";
import { drawLobbyFloor } from "../render/draw";
import { drawSkinStage, drawSkinThumb } from "../render/menu-art";
import { mySkin, skinById, SKINS, type Skin } from "../render/skins";
import { save, writeSave } from "../storage/save";
import { goDungeon } from "./dungeon";
import { fitText } from "./fit";
import { $, goMenu, playEndless, untilTomorrow, wingName } from "./menus";
import { goRooms, nextRoom } from "./rooms";
import { FREE_MODES } from "../game/economy";

// ---------------------------------------------------------------------------
// BOOTS — the main menu's Boots tab: what you wear, and how each pair is earned (game/unlocks.ts).
//
//   left: the kinds of item (Patterns; Colours and Trails soon), the tiers to filter by (each in
//         its colour), and the 16 patterns: a tile with the tier's colour along its top, dimmed
//         with a lock and a progress bar while it isn't yours, a green dot on the pair you wear
//   right: the one looked at, alone or in a group, its tier, what earns it and how far you are;
//          under it the main button: Equip, or the way to earn it (Play Sequence · Room 10, Enter
//          the Threshold, Unlock Waves...)
//
// Your colour doesn't change (your colour alone, your seat's colour in a group); the skin is
// printed in it. A skin earned shows the New boots card over the result screen once.
// ---------------------------------------------------------------------------

const PLAY = '<svg viewBox="0 0 20 20"><path d="M6 4.2v11.6c0 .7.8 1.1 1.4.7l8.6-5.8c.5-.4.5-1.1 0-1.4L7.4 3.5c-.6-.4-1.4 0-1.4.7z" fill="currentColor"/></svg>';
const CHECK = '<svg viewBox="0 0 20 20"><path d="M5 10.5l3.2 3.2L15 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const LOCK = '<svg viewBox="0 0 16 16" width="10" height="10"><rect x="3.5" y="7" width="9" height="7" rx="1.6" fill="currentColor"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

/** the skin being looked at; Equip makes it the one you wear */
let picked: Skin = mySkin();
/** the preview: your pair alone, or in a group on the co-op floor */
let inTeam = false;
/** the tier the grid shows (null: all) */
let filter: Tier | null = null;
let t0 = 0;

const modeName = (m: Mode) => t(`mode.${m}` as Key);
const tierName = (id: string) => t(`bk.t.${tierOf(id)}` as Key);
const wingTitle = (id: string) => { const w = WINGS.find(x => x.id === id); return w ? wingName(w) : ""; };

/** what earns a skin, in words */
export function reqText(id: string): string {
  const n = NEEDS[id].need;
  switch (n.kind) {
    case "start": return t("bk.r.start");
    case "boss": return t("bk.r.boss", { mode: modeName(n.mode) });
    case "noFall": return t("bk.r.noFall", { wing: wingTitle(n.wing) });
    case "streak": return t("bk.r.streak", { n: n.days });
    case "freeRooms": return t("bk.r.freeRooms", { n: FREE_MODES.reduce((a, m) => a + roomsOf(m).length, 0) });
    case "withFriends": return t("bk.r.withFriends", { n: n.rooms });
    case "wingFour": return t("bk.r.wingFour");
    case "medals": return t(n.what === "bossTime" ? "bk.r.bossTime" : "bk.r.allMedals");
    case "pack": return t("bk.r.pack", { mode: modeName(n.mode) });
  }
}

/** the main button for a skin: Equip, or the way to earn it */
interface Action { label: string; sub: string; icon: string; go?: () => void; off?: boolean }
function action(s: Skin): Action {
  const worn = mySkin(), sub = t("bk.sub", { name: s.name, tier: tierName(s.id) });
  if (hasSkin(s.id)) return s === worn ? { label: t("bk.equipped"), sub, icon: CHECK, off: true } : { label: t("bk.equip"), sub, icon: CHECK, go: equip };
  const n = NEEDS[s.id].need;
  switch (n.kind) {
    case "boss": {
      const b = roomsOf(n.mode).find(isBoss)!;
      return { label: t("bk.playMode", { mode: modeName(n.mode) }), sub: t("bk.subBoss"), icon: PLAY, go: () => goRooms(n.mode, b.id) };
    }
    case "freeRooms": {
      for (const m of FREE_MODES) {
        const d = nextRoom(m);
        if (d) return { label: t("bk.playMode", { mode: modeName(m) }), sub: t("bk.subNext", { n: roomsOf(m).indexOf(d) + 1 }), icon: PLAY, go: () => goRooms(m, d.id) };
      }
      return { label: t("bk.playMode", { mode: modeName(FREE_MODES[0]) }), sub: "", icon: PLAY, go: () => goRooms(FREE_MODES[0]) };
    }
    case "noFall": return { label: t("bk.enterWing", { wing: wingTitle(n.wing) }), sub: t("bk.subNoFall"), icon: PLAY, go: () => goDungeon() };
    case "streak": {
      const day = t("bk.subDay", { a: Math.min(n.days, bestStreak()), b: n.days });
      return endlessOpen() ? { label: t("bk.daily"), sub: day, icon: PLAY, go: () => playEndless() }
        : { label: t("bk.dailyBack", { t: untilTomorrow() }), sub: day, icon: PLAY, off: true };
    }
    case "withFriends": {
      const p = progress(s.id)!;
      return { label: t("bk.invite"), sub: t("bk.subTogether", { a: p.have, b: p.of }), icon: PLAY, go: () => goMenu("friends") };
    }
    case "wingFour": return { label: t("bk.openDungeon"), sub: t("bk.subFour"), icon: PLAY, go: () => goDungeon() };
    case "medals": return { label: t("bk.medalsSoon"), sub: t("bk.subSoon"), icon: LOCK, off: true };
    case "pack": {
      const skins = SKINS.filter(x => { const k = NEEDS[x.id].need; return k.kind === "pack" && k.mode === n.mode; }).map(x => x.name).join(", ");
      return { label: t("bk.unlockMode", { mode: modeName(n.mode) }), sub: t("bk.subPack", { skins }), icon: PLAY, go: () => goRooms(n.mode) };
    }
    default: return { label: "", sub: "", icon: PLAY, off: true };
  }
}

/** opening the tab: the grid, with the skin you wear picked */
export function enterBoots(){
  picked = mySkin();
  t0 = performance.now() / 1000;
  buildChips();
  buildGrid();
  select(picked);
  setPreview(inTeam);
}

function buildChips(){
  const row = $("bkChips"); row.innerHTML = "";
  const all: (Tier | null)[] = [null, ...TIERS];
  for (const tr of all) {
    const b = document.createElement("button");
    b.style.setProperty("--t", tr ? TIER_COLOR[tr] : "#c9d1dc");
    b.innerHTML = `<i></i>${t(tr === null ? "bk.c.all" : tr === "feat" ? "bk.c.feat" : `bk.t.${tr}` as Key)}`;
    b.classList.toggle("sel", tr === filter);
    b.onclick = () => { sfx("click"); filter = tr; buildChips(); buildGrid(); };
    row.appendChild(b);
  }
}

function buildGrid(){
  const own = ownedSkins().length;
  $("bkPatterns").textContent = t("bk.patternsN", { a: own, b: SKINS.length });
  const grid = $("skinGrid"); grid.innerHTML = "";
  for (const s of SKINS) {
    const tr = tierOf(s.id), mine = hasSkin(s.id), p = progress(s.id);
    if (filter && tr !== filter) continue;
    const b = document.createElement("button");
    b.className = `bk ${tr}` + (mine ? "" : " lock");
    b.dataset.id = s.id;
    b.style.setProperty("--t", TIER_COLOR[tr]);
    b.innerHTML = `<canvas></canvas><b>${s.name}</b>`
      + (!mine && p ? `<span class="pb"><i style="width:${Math.round(100 * p.have / p.of)}%"></i></span>` : "")
      + (mine ? "" : `<span class="lk">${LOCK}</span>`) + `<span class="eq"></span>`;
    b.setAttribute("aria-label", mine ? s.name : t("bk.lockedAria", { name: s.name }));
    // tap looks at it; tapping the one looked at again puts it on, if it's yours
    b.onclick = () => { sfx("click"); if (picked === s && hasSkin(s.id)) equip(); else select(s); };
    grid.appendChild(b);
  }
  grid.classList.toggle("few", grid.children.length <= 8);
  markWorn();
}

function markWorn(){
  const worn = mySkin();
  document.querySelectorAll<HTMLElement>("#skinGrid .bk").forEach(b => {
    b.classList.toggle("sel", b.dataset.id === picked.id);
    b.classList.toggle("worn", b.dataset.id === worn.id);
  });
}

function select(s: Skin){
  picked = s;
  markWorn();
  const tr = tierOf(s.id), mine = hasSkin(s.id), wearing = s === mySkin();
  $("skinInfo").style.setProperty("--t", TIER_COLOR[tr]);
  $("skTag").textContent = tierName(s.id) + (wearing ? ` · ${t("bk.wearingTag")}` : "");
  $("skName").textContent = s.name;
  $("skAbout").textContent = s.about;
  // what earns it: ✓ once it's yours, how far you are, or nothing to count (a pack, the medals)
  const p = progress(s.id), n = NEEDS[s.id].need;
  $("skReqText").textContent = reqText(s.id);
  $("skReqN").textContent = mine ? "✓" : p ? `${p.have} / ${p.of}` : n.kind === "pack" ? t("bk.oneTime") : t("soon");
  $("skReq").classList.toggle("withbar", !mine && !!p);
  $("skReqBar").style.width = p ? `${Math.round(100 * p.have / p.of)}%` : "0";
  const a = action(s), btn = $<HTMLButtonElement>("bSkinEquip");
  $("skIcon").innerHTML = a.icon;
  $("skBtn").textContent = a.label;
  $("skBtnSub").textContent = a.sub;
  btn.classList.toggle("done", !!a.off);
  btn.classList.toggle("earn", !mine);
  btn.onclick = () => { if (!a.go) return; sfx("click"); a.go(); };
  queueMicrotask(fitText);
}

function setPreview(team: boolean){
  inTeam = team;
  $("pvSolo").classList.toggle("sel", !team);
  $("pvTeam").classList.toggle("sel", team);
}

function equip(){
  if (!hasSkin(picked.id)) return;
  save.skin = picked.id; writeSave();
  select(picked);
}

/** a canvas at its CSS size, sharp on high-density screens; null while it has no size */
function fit(cv: HTMLCanvasElement): { c: CanvasRenderingContext2D; w: number; h: number } | null {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return null;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const c = cv.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { c, w, h };
}

/** every frame while the tab is open: the tiles and the preview */
export function drawBoots(){
  document.querySelectorAll<HTMLElement>("#skinGrid .bk").forEach(b => {
    const f = fit(b.querySelector("canvas")!);
    const s = skinById(b.dataset.id);
    if (!f) return;
    drawSkinThumb(f.c, f.w, f.h, s, s === picked);
  });
  const f = fit($<HTMLCanvasElement>("skinStage"));
  if (!f) return;
  const t = performance.now() / 1000 - t0;
  // in a group: a full group on the co-op floor, you in the skin you're looking at
  if (inTeam) drawLobbyFloor(f.c, f.w, f.h, PLAYER_COLORS, t, picked);
  else drawSkinStage(f.c, f.w, f.h, t, picked);
}

// ---- New boots: a skin just earned -----------------------------------------------------------
let shown: Skin | null = null, umT0 = 0;
/** if a skin was earned and not yet shown, the New boots card (one at a time) */
export function checkNewBoots(){
  if (shown) return;
  const id = newSkins()[0];
  if (!id) return;
  const s = skinById(id), tr = tierOf(id);
  shown = s; umT0 = performance.now() / 1000;
  const card = $("bootsNew");
  card.style.setProperty("--t", TIER_COLOR[tr]);
  $("umTag").textContent = t("bk.newTag", { tier: tierName(id) });
  $("umName").textContent = s.name;
  $("umWhy").innerHTML = "";
  $("umWhy").append(Object.assign(document.createElement("b"), { textContent: `${reqText(id)} ✓` }), document.createElement("br"), s.about);
  card.hidden = false;
  sfx("win");
  requestAnimationFrame(drawNew);
}
function drawNew(){
  if (!shown) return;
  const f = fit($<HTMLCanvasElement>("umCv"));
  if (f) drawSkinStage(f.c, f.w, f.h, performance.now() / 1000 - umT0, shown);
  requestAnimationFrame(drawNew);
}
function closeNew(wear: boolean){
  if (!shown) return;
  const s = shown;
  markSeen(s.id);
  if (wear) { save.skin = s.id; writeSave(); }
  shown = null;
  $("bootsNew").hidden = true;
  if ($("pBoots").classList.contains("on")) enterBoots();
  setTimeout(checkNewBoots, 250);             // the next one, if more came at once
}

// ---- Your first boots (ui/intro.ts): one of the three starter pairs ----------------------------
/** fill the choice in and start it walking; `done` when a pair is taken */
export function openPick(done: () => void){
  let sel = skinById(save.skin);
  const starters = STARTERS.map(skinById), t1 = performance.now() / 1000;
  if (!starters.includes(sel)) sel = starters[0];
  const row = $("pickRow");
  row.replaceChildren(...starters.map(s => {
    const b = document.createElement("button");
    b.append(document.createElement("canvas"), Object.assign(document.createElement("b"), { textContent: s.name }));
    b.onclick = () => { sfx("click"); sel = s; mark(); };
    return b;
  }));
  const mark = () => [...row.children].forEach((b, i) => { b.classList.toggle("on", starters[i] === sel); b.setAttribute("aria-pressed", String(starters[i] === sel)); });
  mark();
  $("pickGo").onclick = () => { sfx("bonus"); save.skin = sel.id; writeSave(); done(); };
  const draw = () => {
    if (!row.isConnected || !$("sPick").classList.contains("on")) return;
    [...row.children].forEach((b, i) => {
      const f = fit(b.querySelector("canvas")!);
      if (f) drawSkinStage(f.c, f.w, f.h, starters[i] === sel ? performance.now() / 1000 - t1 : 0, starters[i]);
    });
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

export function initBoots(){
  $("pvSolo").addEventListener("click", () => { sfx("click"); setPreview(false); });
  $("pvTeam").addEventListener("click", () => { sfx("click"); setPreview(true); });
  $("umWear").addEventListener("click", () => { sfx("click"); closeNew(true); });
  $("umLater").addEventListener("click", () => { sfx("click"); closeNew(false); });
}
