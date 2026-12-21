import { sfx } from "../audio/audio";
import { levelName, t, type Key } from "../i18n";
import { accept, decline, dropAsk, INVITE_MS, onAskJoined, onParty, onPartyEnd, P, type PartyEnd } from "../net/party";
import { F, type Presence } from "../net/friends";
import { MODES } from "../levels/levels";
import { WINGS } from "../levels/wings";
import { drawSeat } from "../render/menu-art";
import { skinById } from "../render/skins";
import { ACCENT } from "../render/theme";
import { $, fitCanvasEl, goMenu, screenOn } from "./menus";
import { goRooms } from "./rooms";
import { inviteToTeam } from "./room";
import { colorOf } from "./friends";
import { leaveMatch, M } from "../game/match";

// ---------------------------------------------------------------------------
// INVITE BAR — a card at the bottom of every menu, the newest first:
//   - an invite: "Dad invites you to his group", what the group is playing and how many are in
//     it, Join / Not now, and a line counting the minute down
//   - a friend asking to join your group: "Mira asks to join your group", Let in / Not now
//   - why a group ended for you ("The leader left the group"), with OK
// Invites wait while you're in a level: the bar shows with the menus.
// ---------------------------------------------------------------------------
const END: Record<PartyEnd, Key> = { hostLeft: "inv.hostLeft", removed: "inv.removed", full: "inv.full", gone: "inv.gone" };

let notice = "";

/** what the inviter's group is doing: a room in its mode's colour, a Dungeon wing, or nothing yet */
function what(pr: Presence | undefined): string {
  if (!pr) return t("inv.sub");
  const n = pr.g && pr.g > 1 ? ` · ${t("inv.inGroup", { n: pr.g })}` : "";
  if (pr.w) { const w = WINGS.find(x => x.id === pr.w); return (w ? levelName({ id: w.id, name: w.name } as never) : t("dungeon")) + n; }
  if (pr.m) return `<span class="m" style="--mc:${ACCENT[pr.m]}">${MODES.find(x => x.id === pr.m)!.name} · ${t("lv.room", { n: pr.r ?? 1 })}</span>${n}`;
  return t("inv.sub") + n;
}

function render(){
  const bar = $("inviteBar"), inv = P.invites[P.invites.length - 1], ask = P.asks[P.asks.length - 1];
  bar.hidden = !inv && !ask && !notice;
  const cv = $<HTMLCanvasElement>("ibCv");
  const who = inv?.host ?? ask?.from ?? "";
  cv.hidden = !who;
  $("ibTime").parentElement!.hidden = !inv && !ask;
  if (inv) {
    $("ibText").textContent = t("inv.title", { name: inv.name });
    $("ibSub").innerHTML = what(F.online.get(inv.host)); $("ibSub").hidden = false;
    $("ibJoin").textContent = t("inv.join"); $("ibJoin").hidden = false;
    $("ibLater").textContent = t("inv.later");
  } else if (ask) {
    $("ibText").textContent = t("inv.asks", { name: ask.name });
    $("ibSub").textContent = t("inv.asksSub"); $("ibSub").hidden = false;
    $("ibJoin").textContent = t("inv.letIn"); $("ibJoin").hidden = false;
    $("ibLater").textContent = t("inv.later");
  } else if (notice) {
    $("ibText").textContent = notice;
    $("ibSub").hidden = true;
    $("ibJoin").hidden = true;
    $("ibLater").textContent = "OK";
  }
  if (who) {
    const color = colorOf(who);
    cv.style.setProperty("--c", color);
    const f = fitCanvasEl(cv);
    if (f) drawSeat(f.c, f.w, f.h, color, 0, 0.3, skinById(F.online.get(who)?.s));
  }
  tick();
}
/** the line under the card: how long the invite (or ask) stays open */
function tick(){
  const at = P.invites[P.invites.length - 1]?.at ?? P.asks[P.asks.length - 1]?.at;
  if (at) $("ibTime").style.width = `${Math.max(0, 100 * (1 - (Date.now() - at) / INVITE_MS))}%`;
}

export function initInvites(){
  $("ibJoin").addEventListener("click", () => {
    sfx("click");
    const inv = P.invites[P.invites.length - 1];
    if (inv) { notice = ""; accept(inv); goRooms(); return; }
    // let a friend in: they asked, so the invite they get is taken at once
    const ask = P.asks[P.asks.length - 1]; if (!ask) return;
    const r = inviteToTeam(ask.from, ask.name);
    dropAsk(ask.from);
    if (r === "full") { notice = t("fr.teamFull", { name: ask.name }); render(); }
  });
  $("ibLater").addEventListener("click", () => {
    sfx("click");
    const inv = P.invites[P.invites.length - 1], ask = P.asks[P.asks.length - 1];
    if (inv) decline(inv); else if (ask) dropAsk(ask.from); else { notice = ""; render(); }
  });
  onPartyEnd(why => {
    notice = t(END[why]);
    // mid-room too: without the host there is no room
    if (M.active && M.net) { leaveMatch(); goMenu(); }
    else if (screenOn("sRoomOver")) goMenu();
    render();
  });
  // you asked to join and the leader let you in: you're in their group, on the Rooms screen
  onAskJoined(() => { notice = ""; goRooms(); });
  onParty(render);
  setInterval(tick, 1000);
  render();
}
