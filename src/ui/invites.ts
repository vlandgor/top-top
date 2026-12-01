import { sfx } from "../audio/audio";
import { t, type Key } from "../i18n";
import { accept, decline, onParty, onPartyEnd, P, type PartyEnd } from "../net/party";
import { $, goMenu, screenOn } from "./menus";
import { goLobby } from "./room";
import { leaveMatch, M } from "../game/match";

// ---------------------------------------------------------------------------
// INVITE BAR — a line at the bottom of every menu: "Mira invites you to play · Join · Not
// now", the newest invite first. The same line says why a team ended for you ("The host left
// the team"), with OK. Invites wait while you're in a level: the bar shows with the menus.
// ---------------------------------------------------------------------------
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const END: Record<PartyEnd, Key> = { hostLeft: "inv.hostLeft", removed: "inv.removed", full: "inv.full", gone: "inv.gone" };

let notice = "";

function render(){
  const bar = $("inviteBar"), inv = P.invites[P.invites.length - 1];
  bar.hidden = !inv && !notice;
  if (inv) {
    $("ibText").innerHTML = t("inv.title", { name: `<b>${esc(inv.name)}</b>` });
    $("ibJoin").textContent = t("inv.join"); $("ibJoin").hidden = false;
    $("ibLater").textContent = t("inv.later");
  } else if (notice) {
    $("ibText").textContent = notice;
    $("ibJoin").hidden = true;
    $("ibLater").textContent = "OK";
  }
}

export function initInvites(){
  $("ibJoin").addEventListener("click", () => {
    sfx("click");
    const inv = P.invites[P.invites.length - 1]; if (!inv) return;
    notice = "";
    accept(inv);
    goLobby();
  });
  $("ibLater").addEventListener("click", () => {
    sfx("click");
    const inv = P.invites[P.invites.length - 1];
    if (inv) decline(inv); else { notice = ""; render(); }
  });
  onPartyEnd(why => {
    notice = t(END[why]);
    // mid-room too: without the host there is no room
    if (M.active && M.net) { leaveMatch(); goMenu(); }
    else if (screenOn("sRoom") || screenOn("sRoomOver")) goMenu();
    render();
  });
  onParty(render);
  render();
}
