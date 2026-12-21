import qrcode from "qrcode-generator";
import { sfx } from "../audio/audio";
import type { Mode } from "../core/types";
import { ago, levelName, num, t, type Key } from "../i18n";
import { A, connect, onAccount } from "../net/account";
import { addFriend, addFriendById, answerFriend, F, groupFriends, incomingCount, isOnline, onFriends, removeFriend, type AddResult, type Friend, type Presence } from "../net/friends";
import { askToJoin, myId, P } from "../net/party";
import { MODES } from "../levels/levels";
import { roomsOf } from "../levels/rooms";
import { WINGS } from "../levels/wings";
import { M } from "../game/match";
import { isCleared, S } from "../game/session";
import { drawSeat } from "../render/menu-art";
import { skinById } from "../render/skins";
import { ACCENT } from "../render/theme";
import { save } from "../storage/save";
import { $, fitCanvasEl } from "./menus";
import { askName } from "./name";
import { inMyGroup, inviteToTeam, joinTeam, onGroup, teamSize } from "./room";
import { drawGroupCard, initGroupCard, renderGroupCard } from "./group";
import { fitSoon } from "./fit";
import { goDungeon } from "./dungeon";
import { feedHTML, loadFeed } from "./feed";

// ---------------------------------------------------------------------------
// FRIENDS TAB — on the left a panel with three tabs: Friends (requests to answer on top, then
// online with what they're doing, offline, and a line for requests you sent), Requests (to you
// and from you) and Activity (what friends did lately: ui/feed.ts). Tapping a friend opens their
// card in the same panel. On the right, like the Rooms screen: your friend code (tap to copy,
// Share), your group, and Play together (the Dungeon, as on the Play tab).
// Online friends tell what they're doing (net/friends.ts Presence): a friend in a group can be
// asked to let you join ("Ask to join": its leader gets the ask and invites you).
// Add a friend: their code in six boxes, yours to copy, share or scan (a QR code holding
// toptop://add/<code>, which opens the game with the code filled in), and people you played with
// lately.
// ---------------------------------------------------------------------------
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** characters a friend code can have: no 0 / O / 1 / I */
const CODE_CHARS = /[^A-HJ-NP-Z2-9]/g;
/** each friend gets a colour of their own (from their id); never green or red */
const COLORS = ["#ffb02e", "#a67bff", "#4db2ff", "#ffd23f", "#3de0ff", "#ff6ad5"];
export const colorOf = (id: string) => COLORS[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

type Tab = "friends" | "requests" | "activity";
let tab: Tab = "friends";
/** the friend whose card is open, instead of the list */
let card: string | null = null;
/** the line under the code boxes: a hint, or what happened */
let msg: { text: string; tone: "" | "ok" | "bad" } = { text: "", tone: "" };
let active = false;
/** people from Played with you recently that you've sent a request to */
const sentTo = new Set<string>();

// ---- what this phone tells friends (net/friends.ts, every couple of seconds) -----------------
/** what you're doing, where, wearing what, with whom, and your rooms cleared per mode */
export function presenceNow(): Presence {
  const def = M.active ? M.def : S.screen === "play" || S.screen === "paused" || S.screen === "won" ? S.def : null;
  const wing = M.wing?.def.id ?? (def ? S.wing?.def.id : undefined);
  const pr: Presence = { a: M.active ? "room" : def ? "solo" : "menus", s: save.skin };
  if (wing && WINGS.some(w => w.id === wing)) pr.w = wing;
  else if (def && !def.endless) {
    const n = roomsOf(def.mode).findIndex(r => r.id === def.id) + 1;
    if (n > 0) { pr.m = def.mode; pr.r = n; }
  }
  if (P.role !== "none" && P.id) { pr.p = P.id; pr.l = P.hostId; pr.g = teamSize(); }
  pr.c = MODES.map(m => roomsOf(m.id).filter(d => isCleared(d.id)).length);
  return pr;
}

/** what a friend is doing, in a line: their room in its mode's colour, the Dungeon, or the menus */
function doing(pr: Presence | undefined, id: string): string {
  if (inMyGroup(id)) return `<span class="g">${t("fr.inGroup")}</span>`;
  if (!pr) return "";
  const mode = (m: Mode) => `<span class="m" style="--mc:${ACCENT[m]}">${MODES.find(x => x.id === m)!.name} · ${t("lv.room", { n: pr.r ?? 1 })}</span>`;
  const group = pr.g && pr.g > 1 ? ` · ${t("fr.groupOf", { n: pr.g })}` : "";
  if (pr.w) { const w = WINGS.find(x => x.id === pr.w); return t("fr.inDungeon", { name: w ? levelName({ id: w.id, name: w.name } as never) : "" }) + group; }
  if (pr.m) return t("fr.inRoom", { room: mode(pr.m) }) + group;
  return t("fr.inMenus") + group;
}
/** a friend in someone's group, not yours and not full: you can ask its leader to let you in */
const canAsk = (pr: Presence | undefined) => !!pr?.p && !!pr.l && pr.l !== myId() && pr.p !== P.id && (pr.g ?? 1) < 4;

// ---- the list ---------------------------------------------------------------------------------
function row(f: Friend, sub: string, end: string, cls = "", tag = ""){
  const dot = cls.includes("off") || cls.includes("req") ? "" : "<i></i>";
  return `<div class="fr ${cls}" data-id="${f.id}" style="--c:${colorOf(f.id)}"><canvas data-skin="${esc(F.online.get(f.id)?.s ?? "")}"></canvas>`
    + `<span class="tx"><b>${dot}${esc(f.name)}${tag}</b><small>${sub}</small></span>${end}</div>`;
}
const pill = (act: string, id: string, label: string, cls = "") => `<button class="pl ${cls}" data-act="${act}" data-id="${id}">${label}</button>`;
const head = (label: string, n: number) => `<div class="fh">${label} · ${n}</div>`;

function requestRows(list: Friend[]){
  return list.map(f => row(f, t("fr.wants"), pill("accept", f.id, t("fr.accept"), "fill") + pill("decline", f.id, t("fr.decline"), "plg"), "req")).join("");
}

function renderList(){
  const box = $("frList");
  if (!A.profile) {
    box.innerHTML = A.status === "connecting"
      ? `<p class="fempty">${t("set.connecting")}</p>`
      : `<p class="fempty">${t("fr.needOnline")}</p><button class="pl" data-act="retry">${t("set.retry")}</button>`;
    return;
  }
  if (card) { box.innerHTML = cardHTML(card); drawStatic(); return; }
  const g = groupFriends(F.list, F.online);
  let h = "";
  if (tab === "activity") h = feedHTML();
  else if (tab === "requests") {
    if (g.incoming.length) h += head(t("fr.toYou"), g.incoming.length) + requestRows(g.incoming);
    if (g.outgoing.length) h += head(t("fr.sent"), g.outgoing.length)
      + g.outgoing.map(f => row(f, t("fr.waiting"), pill("cancel", f.id, t("fr.cancel"), "plg"), "off")).join("");
    if (!h) h = `<p class="fempty">${t("fr.noRequests")}</p>`;
  } else {
    h += requestRows(g.incoming);
    if (g.online.length) {
      h += head(t("fr.online"), g.online.length);
      for (const f of g.online) {
        const pr = F.online.get(f.id), mine = inMyGroup(f.id);
        const end = mine ? `<span class="pl in">✓ ${t("fr.inGroupShort")}</span>`
          : (canAsk(pr) ? pill("ask", f.id, t("fr.ask")) : "") + pill("invite", f.id, t("fr.invite"));
        const tag = f.botSkill ? ` <span class="tg">${t("fr.botTag")}</span>` : "";
        h += row(f, f.botSkill && !mine ? t("fr.bot", { skill: t(`skill.${f.botSkill}`) }) : doing(pr, f.id), end, "tap", tag);
      }
    }
    if (g.offline.length) {
      h += head(t("fr.offline"), g.offline.length);
      for (const f of g.offline) {
        const tg = save.together?.[f.id];
        const sub = t("fr.lastSeen", { when: ago(f.lastSeen) }) + (tg?.played ? ` · ${t("fr.togetherN", { n: tg.played })}` : "");
        h += row(f, sub, "", "tap off");
      }
    }
    if (g.outgoing.length) h += `<button class="fsent" data-act="tab-requests">${t("fr.sentLine", { n: g.outgoing.length, names: g.outgoing.map(f => esc(f.name)).join(", ") })} ›</button>`;
    if (!g.incoming.length && !g.online.length && !g.offline.length) h += `<p class="fempty">${t("fr.empty")}</p>`;
  }
  box.innerHTML = h;
  drawStatic();
}

// ---- a friend's card ------------------------------------------------------------------------
function cardHTML(id: string): string {
  const f = F.list.find(x => x.id === id);
  if (!f) { card = null; return ""; }
  const pr = F.online.get(id), on = isOnline(f), tg = save.together?.[id] ?? { played: 0, cleared: 0, bosses: 0 };
  const theirs = pr?.c ?? save.fprog?.[id] ?? null;
  const mine = MODES.map(m => roomsOf(m.id).filter(d => isCleared(d.id)).length);
  const since = new Date(f.since);
  const status = on ? `● ${t("fr.online")}${pr ? " · " + doing(pr, id) : ""}` : t("fr.lastSeen", { when: ago(f.lastSeen) });
  const bars = MODES.map((m, i) => `<div class="r"><b>${m.name}</b><span class="fbar"><i style="width:${mine[i] * 10}%;background:#4db2ff"></i></span>`
    + `<span class="fbar"><i style="width:${(theirs?.[i] ?? 0) * 10}%;background:${colorOf(id)}"></i></span></div>`).join("");
  const mineIn = inMyGroup(id);
  const acts = (mineIn ? `<span class="pl in">✓ ${t("fr.inGroupShort")}</span>` : on ? pill("invite", id, t("fr.inviteGroup"), "fill big") : "")
    + (!mineIn && canAsk(pr) ? pill("ask", id, t("fr.ask"), "big") : "")
    + `<button class="frm" data-act="remove" data-id="${id}">${t("fr.removeFriend")}</button>`;
  return `<div class="fcard" style="--c:${colorOf(id)}">
    <div class="fpv"><canvas id="frCardCv" data-skin="${esc(pr?.s ?? "")}"></canvas><b>${esc(f.name)}</b><small>${status}</small></div>
    <div class="fpd">
      <span class="fsince">${t("fr.since", { when: since.toLocaleDateString(undefined, { month: "short", year: "numeric" }) })}</span>
      <div class="fst"><div><b>${num(tg.played)}</b><small>${t("fr.playedTogether")}</small></div><div><b>${num(tg.cleared)}</b><small>${t("fr.clearedTogether")}</small></div><div><b>${num(tg.bosses)}</b><small>${t("fr.bosses")}</small></div></div>
      <div class="fcmp"><div class="lg"><span>${t("menu.rooms")}</span><span style="color:#4db2ff">${t("rm.you")}</span><span style="color:${colorOf(id)}">${esc(f.name)}</span></div>${bars}</div>
      ${theirs ? "" : `<small class="fempty" style="margin:0">${t("fr.noProgress")}</small>`}
      <div class="facts">${acts}</div>
    </div></div>`;
}

// ---- drawing ------------------------------------------------------------------------------------
/** the boots on each row, once: in the friend's colour and the skin they wear */
function drawStatic(){
  $("frList").querySelectorAll<HTMLCanvasElement>(".fr canvas, .fact canvas").forEach(cv => {
    const f = fitCanvasEl(cv), host = cv.closest<HTMLElement>("[style*='--c']");
    if (!f || !host) return;
    drawSeat(f.c, f.w, f.h, getComputedStyle(host).getPropertyValue("--c").trim(), 0, 0.3, skinById(cv.dataset.skin || undefined));
  });
}
/** every frame while the tab shows: your group's seats, and the open card's boots stepping */
export function drawFriends(now: number){
  if (!active) return;
  drawGroupCard($("frGroup"), now);
  const cv = document.getElementById("frCardCv") as HTMLCanvasElement | null;
  if (cv) {
    const f = fitCanvasEl(cv); if (!f) return;
    const z = Math.min(f.w, f.h) * 0.7;
    f.c.clearRect(0, 0, f.w, f.h);
    f.c.save(); f.c.translate((f.w - z) / 2, (f.h - z) / 2);
    drawSeat(f.c, z, z, getComputedStyle(cv.closest(".fcard")!).getPropertyValue("--c").trim(), 0, now, skinById(cv.dataset.skin || undefined));
    f.c.restore();
  }
}

// ---- the right side and the top line ------------------------------------------------------
function renderSide(){
  $("frCode").textContent = A.profile?.code ?? "––––––";
  $("frCodeHint").textContent = msg.text === t("set.copied") ? t("set.copied") : t("fr.copy");
  $("frCodeHint").classList.toggle("ok", msg.text === t("set.copied"));
  $("frShareBtn").hidden = !navigator.share;
  const n = teamSize();
  renderGroupCard($("frGroup"), n > 1 ? t("fr.groupLine", { n }) : t("fr.groupLineSolo"));
  $("frPlaySub").textContent = t("menu.chooseGame", { a: n, b: 4 });
}
function renderTabs(){
  const n = incomingCount();
  const label: Record<Tab, string> = {
    friends: `${t("fr.tabFriends")} · ${F.list.filter(f => f.kind === "friend").length}`,
    requests: t("fr.tabRequests") + (n ? ` <em>${n}</em>` : ""),
    activity: t("fr.tabActivity"),
  };
  $("frTabs").querySelectorAll<HTMLElement>("button[data-tab]").forEach(b => {
    const k = b.dataset.tab as Tab;
    b.innerHTML = card && k === "friends" ? `‹ ${t("fr.tabFriends")}` : label[k];
    b.classList.toggle("sel", !card && k === tab);
  });
  $("frAddBtn").innerHTML = `<span class="lg">${t("fr.addBtn")}</span><span class="sm">+</span>`;
  $("frAddBtn").setAttribute("aria-label", t("fr.addTitle"));
}
/** the top line's count, while the tab is open */
function renderSub(){
  if (!active) return;
  const friends = F.list.filter(f => f.kind === "friend");
  $("mSub").textContent = A.profile && friends.length
    ? t("fr.count", { a: friends.filter(isOnline).length, b: friends.length })
    : t("tab.friends.sub");
}

function render(){ renderTabs(); renderList(); renderSide(); renderSub(); if (!$("frAdd").hidden) renderAdd(); fitSoon(); }

/** the badge on the Friends tab: requests waiting for you */
function renderBadge(){
  const n = incomingCount(), b = $("frBadge");
  b.textContent = n ? String(n) : "";
  b.hidden = !n;
}

// ---- Add a friend ---------------------------------------------------------------------------
const RESULT: Record<AddResult, [Key, "ok" | "bad"]> = {
  sent: ["fr.res.sent", "ok"], accepted: ["fr.res.accepted", "ok"], already: ["fr.res.already", "ok"],
  pending: ["fr.res.pending", "ok"], not_found: ["fr.res.notFound", "bad"], self: ["fr.res.self", "bad"],
  limit: ["fr.res.limit", "bad"], error: ["fr.res.error", "bad"],
};

/** the add link your code makes: scanned or tapped, it opens the game with your code filled in */
export const addLink = (code: string) => `toptop://add/${code}`;
let qrFor = "";

function renderAdd(){
  const input = $<HTMLInputElement>("frInput"), v = input.value;
  input.disabled = !A.profile;
  $("frAdd").querySelectorAll<HTMLElement>(".fboxes span").forEach((b, i) => {
    b.textContent = v[i] ?? "";
    b.classList.toggle("f", i < v.length); b.classList.toggle("at", i === v.length && document.activeElement === input);
  });
  $<HTMLButtonElement>("frSend").disabled = !A.profile || v.length !== 6;
  const m = $("frMsg");
  m.textContent = msg.text || t("fr.addNote");
  m.className = msg.tone;
  const code = A.profile?.code ?? "";
  $("frCode2").textContent = code || "––––––";
  $("frShare").hidden = !navigator.share;
  if (code && qrFor !== code) { qrFor = code; drawQr(addLink(code)); }
  // people you played with lately who aren't friends (or asked) yet
  const known = new Set(F.list.map(f => f.id));
  const recent = (save.recent ?? []).filter(r => !known.has(r.id) || sentTo.has(r.id)).slice(0, 3);
  $("frRecent").innerHTML = recent.length ? `<span class="eyebrow">${t("fr.recent")}</span>` + recent.map(r =>
    `<div class="fr" style="--c:${colorOf(r.id)}"><canvas></canvas><span class="tx"><b>${esc(r.name)}</b><small>${esc(r.where)} · ${ago(new Date(r.at).toISOString())}</small></span>`
    + (sentTo.has(r.id) ? `<span class="ok">${t("fr.sentOk")}</span>` : `<button class="pl" data-act="addrecent" data-id="${r.id}">${t("fr.add")}</button>`) + `</div>`).join("") : "";
  $("frRecent").querySelectorAll<HTMLCanvasElement>("canvas").forEach(cv => {
    const f = fitCanvasEl(cv); if (f) drawSeat(f.c, f.w, f.h, getComputedStyle(cv.parentElement!).getPropertyValue("--c").trim(), 0, 0.3, skinById(undefined));
  });
}
function drawQr(text: string){
  const qr = qrcode(0, "M"); qr.addData(text); qr.make();
  const cv = $<HTMLCanvasElement>("frQr"), n = qr.getModuleCount(), px = 4, pad = 2, size = (n + pad * 2) * px;
  cv.width = size; cv.height = size;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#fff"; c.fillRect(0, 0, size, size); c.fillStyle = "#000";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) c.fillRect((x + pad) * px, (y + pad) * px, px, px);
}

/** open Add a friend; `code` fills their code in (from a scanned or tapped add link) */
export function openAdd(code = ""){
  msg = { text: "", tone: "" };
  const input = $<HTMLInputElement>("frInput");
  input.value = code.toUpperCase().replace(CODE_CHARS, "").slice(0, 6);
  $("frAdd").hidden = false;
  renderAdd();
  askName();                                   // friends will see it: ask now if it is still Player
}
function closeAdd(){ $("frAdd").hidden = true; msg = { text: "", tone: "" }; }

async function send(){
  const input = $<HTMLInputElement>("frInput");
  if (input.value.length !== 6) return;
  $<HTMLButtonElement>("frSend").disabled = true;
  const r = await addFriend(input.value);
  const [key, tone] = RESULT[r.result];
  msg = { text: t(key, { name: r.name ?? "" }), tone };
  if (tone === "ok") input.value = "";
  renderAdd();
}

// ---- actions ----------------------------------------------------------------------------------
async function act(what: string, id: string){
  if (what === "retry") { connect(); return; }
  if (what === "tab-requests") { tab = "requests"; card = null; render(); return; }
  if (what === "addrecent") {
    if (!save.recent?.some(x => x.id === id)) return;
    // their code isn't known on this phone: the request goes by their id
    const res = await addFriendById(id);
    if (res.result === "sent" || res.result === "accepted" || res.result === "pending") sentTo.add(id);
    renderAdd(); return;
  }
  const f = F.list.find(x => x.id === id);
  if (!f) return;
  if (what === "invite") { inviteFriend(id); render(); return; }
  if (what === "ask") { const pr = F.online.get(id); if (pr?.l) { askToJoin(pr.l); toastAsk(f.name); } return; }
  if (what === "accept") await answerFriend(id, true);
  else if (what === "decline") await answerFriend(id, false);
  else if (what === "cancel") await removeFriend(id);
  else if (what === "remove") { if (!confirm(t("fr.removeAsk", { name: f.name }))) return; card = null; await removeFriend(id); }
  render();
}
let askNote: (text: string) => void = () => {};
/** how an ask is confirmed on screen (menus.ts' toast) */
export function onAskNote(fn: (text: string) => void){ askNote = fn; }
function toastAsk(name: string){ askNote(t("fr.asked", { name })); }

/**
 * Invite a friend into your group (also from the Play tab). Test bots take a seat at once; a
 * person's seat waits for them to accept. Returns why it couldn't, or null
 */
export function inviteFriend(id: string): string | null {
  const f = F.list.find(x => x.id === id);
  if (!f) return null;
  const r = f.botSkill ? joinTeam(f.id, f.name, f.botSkill) : inviteToTeam(f.id, f.name);
  if (r === "joined" || r === "invited") return null;
  const why = t(r === "already" ? "fr.inTeam" : "fr.teamFull", { name: f.name });
  askNote(why);
  return why;
}

/**
 * The Play tab's friends card: friends online with what they're doing and Invite, as many as
 * `max`; with nobody online, a line and Add friends. `n` is how many are online
 */
export function menuFriends(max: number): { html: string; n: number } {
  if (!A.profile) return { html: `<p class="pfnone">${t("menu.offline")}</p>`, n: 0 };
  const on = groupFriends(F.list, F.online).online;
  if (!on.length) return { html: `<p class="pfnone">${t("menu.noneOnline")}</p><button class="pflink" data-act="friends">${t("menu.addFriends")} ›</button>`, n: 0 };
  return {
    n: on.length,
    html: on.slice(0, max).map(f => {
      const what = f.botSkill ? t("fr.bot", { skill: t(`skill.${f.botSkill}`) }) : doing(F.online.get(f.id), f.id).replace(/<[^>]+>/g, "");
      return `<div class="pfrow"><i style="--c:${colorOf(f.id)}">${esc([...f.name][0] ?? "?").toUpperCase()}</i>`
        + `<span><b>${esc(f.name)}</b><small> · ${what}</small></span>`
        + (inMyGroup(f.id) ? "" : `<button data-act="invite" data-id="${f.id}">${t("fr.invite")}</button>`) + `</div>`;
    }).join(""),
  };
}

/** opening the tab */
export function enterFriends(){
  active = true; card = null; msg = { text: "", tone: "" };
  if (tab === "activity") loadFeed().then(() => { if (active) renderList(); });
  render();
}
/** leaving the tab (menus.ts) */
export function leaveFriends(){ active = false; card = null; $("frAdd").hidden = true; }

export function initFriendsTab(){
  $("frList").addEventListener("click", e => {
    const el = e.target as HTMLElement;
    const b = el.closest<HTMLElement>("button[data-act]");
    if (b) { sfx("click"); act(b.dataset.act!, b.dataset.id ?? ""); return; }
    // tapping a friend opens their card
    const r = el.closest<HTMLElement>(".fr.tap");
    if (r) { sfx("click"); card = r.dataset.id!; render(); }
  });
  $("frTabs").addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button[data-tab]");
    if (!b) return;
    sfx("click"); card = null; tab = b.dataset.tab as Tab;
    if (tab === "activity") loadFeed().then(() => { if (active && tab === "activity") renderList(); });
    render();
  });
  $("frAddBtn").addEventListener("click", () => { sfx("click"); openAdd(); });
  $("frCodeCard").addEventListener("click", e => {
    sfx("click");
    const c = A.profile?.code; if (!c) return;
    if ((e.target as HTMLElement).id === "frShareBtn") { navigator.share?.({ text: t("fr.shareText", { code: c }) }).catch(() => {}); return; }
    navigator.clipboard?.writeText(c).then(() => { msg = { text: t("set.copied"), tone: "ok" }; renderSide(); setTimeout(() => { msg = { text: "", tone: "" }; renderSide(); }, 1800); }, () => {});
  });
  initGroupCard($("frGroup"), () => openAdd());
  $("bFrPlay").addEventListener("click", () => { sfx("click"); goDungeon(); });
  // Add a friend
  const input = $<HTMLInputElement>("frInput");
  input.addEventListener("input", () => {
    input.value = input.value.toUpperCase().replace(CODE_CHARS, "").slice(0, 6);
    if (msg.text) msg = { text: "", tone: "" };
    renderAdd();
  });
  input.addEventListener("focus", renderAdd);
  input.addEventListener("blur", renderAdd);
  input.addEventListener("keydown", e => { if (e.key === "Enter") { input.blur(); send(); } });
  $("frSend").addEventListener("click", () => { sfx("click"); send(); });
  $("frClose").addEventListener("click", () => { sfx("click"); closeAdd(); });
  $("frAdd").addEventListener("click", e => {
    if (e.target === $("frAdd")) { closeAdd(); return; }          // a tap outside the box
    const b = (e.target as HTMLElement).closest<HTMLElement>("#frRecent button[data-act]");
    if (b) { sfx("click"); act(b.dataset.act!, b.dataset.id ?? ""); }
  });
  $("frCopy").addEventListener("click", () => {
    sfx("click");
    const c = A.profile?.code; if (!c) return;
    navigator.clipboard?.writeText(c).then(() => { msg = { text: t("set.copied"), tone: "ok" }; renderAdd(); }, () => {});
  });
  $("frShare").addEventListener("click", () => {
    sfx("click");
    const c = A.profile?.code; if (!c) return;
    navigator.share?.({ text: t("fr.shareText", { code: c }) }).catch(() => {});
  });
  onFriends(() => { renderBadge(); if (active) render(); });
  onAccount(() => { if (active) render(); });
  onGroup(() => { if (active) render(); });
  // "2 hours ago" moves on while the tab is open
  setInterval(() => { if (active && !card) renderList(); }, 60000);
  renderBadge();
}
