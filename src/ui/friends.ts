import { sfx } from "../audio/audio";
import { ago, t, type Key } from "../i18n";
import { A, connect, onAccount } from "../net/account";
import { addFriend, answerFriend, F, groupFriends, incomingCount, isOnline, onFriends, removeFriend, type Activity, type AddResult, type Friend } from "../net/friends";
import { $ } from "./menus";
import { inviteToTeam, joinTeam } from "./room";
import { goRooms, roomsOn } from "./rooms";

// ---------------------------------------------------------------------------
// FRIENDS TAB — one list with the action on each row: requests to accept or decline, friends
// online (with what they're doing) and offline (last seen), and requests you sent. Beside it,
// your friend code to copy or share, and a box to add a friend by their code.
// Tapping a friend shows Remove in place of Invite. Inviting into your team comes with online
// play; until then Invite says so.
// ---------------------------------------------------------------------------
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** characters a friend code can have: no 0 / O / 1 / I */
const CODE_CHARS = /[^A-HJ-NP-Z2-9]/g;
/** each friend gets a colour of their own (from their id) until their skin is shared; never green or red */
const COLORS = ["#ffb02e", "#a67bff", "#4db2ff", "#ffd23f", "#3de0ff", "#ff6ad5"];
const colorOf = (id: string) => COLORS[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

const boots = (c: string) =>
  `<svg class="fboots" viewBox="0 0 28 28" aria-hidden="true"><rect x="5" y="5" width="7" height="17" rx="3.5" fill="${c}"/><rect x="16" y="5" width="7" height="17" rx="3.5" fill="${c}"/></svg>`;

const ACTIVITY: Record<Activity, Key> = { menus: "fr.inMenus", solo: "fr.solo", room: "fr.room" };

/** the friend whose row is open (shows Remove) */
let picked: string | null = null;
/** the line under Send request: a hint, or what happened */
let msg: { text: string; tone: "" | "ok" | "bad" } = { text: "", tone: "" };
let active = false;

function row(f: Friend, sub: string, subCls: string, end: string, cls = ""){
  return `<div class="frow ${cls}" data-id="${f.id}">${boots(cls.includes("off") ? "#7d9692" : colorOf(f.id))}`
    + `<div class="ftx"><b>${esc(f.name)}</b><small class="${subCls}">${sub}</small></div>${end}</div>`;
}
const pill = (act: string, id: string, label: string, cls = "") => `<button class="fpill ${cls}" data-act="${act}" data-id="${id}">${label}</button>`;
const head = (label: string, n: number, cls = "") => `<div class="fhead ${cls}">${label} · ${n}</div>`;

function renderList(){
  const box = $("frList");
  if (!A.profile) {
    box.innerHTML = A.status === "connecting"
      ? `<p class="fempty">${t("set.connecting")}</p>`
      : `<p class="fempty">${t("fr.needOnline")}</p><button class="fpill" data-act="retry">${t("set.retry")}</button>`;
    return;
  }
  const g = groupFriends(F.list, F.online);
  let h = "";
  if (g.incoming.length) {
    h += head(t("fr.requests"), g.incoming.length, "hot");
    for (const f of g.incoming) h += row(f, t("fr.wants"), "", pill("accept", f.id, t("fr.accept"), "fill") + pill("decline", f.id, t("fr.decline"), "text"));
  }
  const friendEnd = (f: Friend, invite: boolean) => picked === f.id
    ? pill("remove", f.id, t("fr.remove"), "danger")
    : invite ? pill("invite", f.id, t("fr.invite")) : "";
  if (g.online.length) {
    h += head(t("fr.online"), g.online.length);
    for (const f of g.online) {
      if (f.botSkill) { h += row(f, t("fr.bot", { skill: t(`skill.${f.botSkill}`) }), "on", friendEnd(f, true), "tap"); continue; }
      const a = F.online.get(f.id) ?? "menus";
      h += row(f, t(ACTIVITY[a]), a === "menus" ? "on" : "busy", friendEnd(f, true), "tap");
    }
  }
  if (g.offline.length) {
    h += head(t("fr.offline"), g.offline.length);
    for (const f of g.offline) h += row(f, t("fr.lastSeen", { when: ago(f.lastSeen) }), "", friendEnd(f, false), "tap off");
  }
  if (g.outgoing.length) {
    h += head(t("fr.sent"), g.outgoing.length);
    for (const f of g.outgoing) h += row(f, t("fr.waiting"), "", pill("cancel", f.id, t("fr.cancel"), "text"), "off");
  }
  box.innerHTML = h || `<p class="fempty">${t("fr.empty")}</p>`;
}

function renderSide(){
  $("frCode").textContent = A.profile?.code ?? "––––––";
  const input = $<HTMLInputElement>("frInput");
  input.disabled = !A.profile;
  $<HTMLButtonElement>("frSend").disabled = !A.profile || input.value.length !== 6;
  ($("frShare") as HTMLButtonElement).hidden = !navigator.share;
  const m = $("frMsg");
  m.textContent = msg.text || t("fr.addNote");
  m.className = msg.tone;
}

/** the top line's count, while the tab is open */
function renderSub(){
  if (!active) return;
  const friends = F.list.filter(f => f.kind === "friend");
  $("mSub").textContent = A.profile && friends.length
    ? t("fr.count", { a: friends.filter(isOnline).length, b: friends.length })
    : t("tab.friends.sub");
}

function render(){ renderList(); renderSide(); renderSub(); }

/** the badge on the Friends tab: requests waiting for you */
function renderBadge(){
  const n = incomingCount(), b = $("frBadge");
  b.textContent = n ? String(n) : "";
  b.hidden = !n;
}

const RESULT: Record<AddResult, [Key, "ok" | "bad"]> = {
  sent: ["fr.res.sent", "ok"], accepted: ["fr.res.accepted", "ok"], already: ["fr.res.already", "ok"],
  pending: ["fr.res.pending", "ok"], not_found: ["fr.res.notFound", "bad"], self: ["fr.res.self", "bad"],
  limit: ["fr.res.limit", "bad"], error: ["fr.res.error", "bad"],
};

async function send(){
  const input = $<HTMLInputElement>("frInput");
  if (input.value.length !== 6) return;
  $<HTMLButtonElement>("frSend").disabled = true;
  const r = await addFriend(input.value);
  const [key, tone] = RESULT[r.result];
  msg = { text: t(key, { name: r.name ?? "" }), tone };
  if (tone === "ok") input.value = "";
  render();
}

async function act(what: string, id: string){
  const f = F.list.find(x => x.id === id);
  if (what === "retry") { connect(); return; }
  if (!f) return;
  if (what === "invite") {
    const bad = inviteFriend(id);
    if (bad) { msg = { text: bad, tone: "bad" }; renderSide(); }
    return;
  }
  if (what === "accept") await answerFriend(id, true);
  else if (what === "decline") await answerFriend(id, false);
  else if (what === "cancel") await removeFriend(id);
  else if (what === "remove") { if (!confirm(t("fr.removeAsk", { name: f.name }))) return; picked = null; await removeFriend(id); }
  render();
}

/**
 * Invite a friend into your team and open the lobby (also from the Play tab). Test bots take a
 * seat at once; a person's seat waits for them to accept. Returns why it couldn't, or null
 */
export function inviteFriend(id: string): string | null {
  const f = F.list.find(x => x.id === id);
  if (!f) return null;
  const r = f.botSkill ? joinTeam(f.id, f.name, f.botSkill) : inviteToTeam(f.id, f.name);
  if (r === "joined" || r === "invited") { if (!roomsOn()) goRooms(); return null; }
  return t(r === "already" ? "fr.inTeam" : "fr.teamFull", { name: f.name });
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
      const what = f.botSkill ? t("fr.bot", { skill: t(`skill.${f.botSkill}`) }) : t(ACTIVITY[F.online.get(f.id) ?? "menus"]);
      return `<div class="pfrow"><i style="--c:${colorOf(f.id)}">${esc([...f.name][0] ?? "?").toUpperCase()}</i>`
        + `<span><b>${esc(f.name)}</b><small> · ${what}</small></span>`
        + `<button data-act="invite" data-id="${f.id}">${t("fr.invite")}</button></div>`;
    }).join(""),
  };
}

/** opening the tab */
export function enterFriends(){
  active = true; picked = null; msg = { text: "", tone: "" };
  render();
}
/** leaving the tab (menus.ts) */
export function leaveFriends(){ active = false; }

export function initFriendsTab(){
  $("frList").addEventListener("click", e => {
    const el = e.target as HTMLElement;
    const b = el.closest<HTMLElement>("button[data-act]");
    if (b) { sfx("click"); act(b.dataset.act!, b.dataset.id ?? ""); return; }
    // tapping a friend shows Remove; tapping again hides it
    const r = el.closest<HTMLElement>(".frow.tap");
    if (r) { sfx("click"); picked = picked === r.dataset.id ? null : r.dataset.id!; renderList(); }
  });
  const input = $<HTMLInputElement>("frInput");
  input.addEventListener("input", () => {
    input.value = input.value.toUpperCase().replace(CODE_CHARS, "").slice(0, 6);
    if (msg.text) msg = { text: "", tone: "" };
    renderSide();
  });
  input.addEventListener("keydown", e => { if (e.key === "Enter") { input.blur(); send(); } });
  $("frSend").addEventListener("click", () => { sfx("click"); send(); });
  $("frCopy").addEventListener("click", () => {
    sfx("click");
    const c = A.profile?.code; if (!c) return;
    navigator.clipboard?.writeText(c).then(() => { msg = { text: t("set.copied"), tone: "ok" }; renderSide(); }, () => {});
  });
  $("frShare").addEventListener("click", () => {
    sfx("click");
    const c = A.profile?.code; if (!c) return;
    navigator.share?.({ text: t("fr.shareText", { code: c }) }).catch(() => {});
  });
  onFriends(() => { renderBadge(); if (active) render(); });
  onAccount(() => { if (active) render(); });
  // "2 hours ago" moves on while the tab is open
  setInterval(() => { if (active) renderList(); }, 60000);
  renderBadge();
}
