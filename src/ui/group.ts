import { sfx } from "../audio/audio";
import { drawSeat } from "../render/menu-art";
import { C } from "../render/theme";
import { t } from "../i18n";
import { fitCanvasEl, goMenu } from "./menus";
import { groupSeats, isGuest, leaveGroup, removeSeat, teamSize } from "./room";

// ---------------------------------------------------------------------------
// YOUR GROUP — the card on the Rooms screen and the Friends tab: four seats (you, friends,
// invited friends, open seats), a line on what the group means there, and one action (invite;
// a guest leaves). The leader taps a friend's seat to remove them; an open seat invites.
// Markup: a .dgroup with .gcount, .gseats (four .dseat: canvas, b, small), .gline and .gact.
// ---------------------------------------------------------------------------
const q = (root: HTMLElement, sel: string) => root.querySelector<HTMLElement>(sel)!;

/** fill the card in; `line` is its middle line (html) */
export function renderGroupCard(root: HTMLElement, line: string){
  const seats = groupSeats(), guest = isGuest();
  q(root, ".gcount").textContent = `${teamSize()} / 4`;
  root.querySelectorAll<HTMLElement>(".dseat").forEach((el, i) => {
    const s = seats[i];
    el.dataset.seat = s ? String(s.seat) : "";
    el.querySelector("b")!.textContent = !s ? "" : s.kind === "you" ? t("rm.you") : s.name;
    el.querySelector("small")!.textContent = !s ? "" : s.kind === "invited" ? t("rm.invited")
      : (s.kind === "you" && !guest) || s.kind === "host" ? t("rm.leader") : t("rm.friend");
  });
  q(root, ".gline").innerHTML = line;
  q(root, ".gact").textContent = guest ? t("rm.leave") : t("rm.invite");
}

/** every frame: the seats stepping in their colours, invited seats waiting, open seats a "+" */
export function drawGroupCard(root: HTMLElement, now: number){
  const seats = groupSeats();
  root.querySelectorAll("canvas").forEach((cv, i) => {
    const f = fitCanvasEl(cv), s = seats[i];
    if (!f) return;
    const color = s?.color ?? null;
    cv.classList.toggle("on", !!color); cv.classList.toggle("open", !color);
    cv.style.setProperty("--c", color ?? "");
    if (color) drawSeat(f.c, f.w, f.h, color, i, now);
    else {
      f.c.clearRect(0, 0, f.w, f.h); f.c.fillStyle = C.dim; f.c.font = `600 ${Math.round(f.h * 0.42)}px ui-sans-serif,system-ui`;
      f.c.textAlign = "center"; f.c.textBaseline = "middle"; f.c.fillText(s ? "…" : "+", f.w / 2, f.h / 2 + 1);
    }
  });
}

/** taps on the card: `invite` is what inviting means where the card is */
export function initGroupCard(root: HTMLElement, invite: () => void){
  q(root, ".gact").addEventListener("click", () => {
    sfx("click");
    if (isGuest()) { if (leaveGroup()) goMenu("play"); }
    else invite();
  });
  q(root, ".gseats").addEventListener("click", e => {
    const el = (e.target as HTMLElement).closest<HTMLElement>(".dseat");
    if (!el || isGuest()) return;
    if (!el.dataset.seat) { sfx("click"); invite(); return; }      // an open seat: invite someone
    const seat = Number(el.dataset.seat);
    if (seat > 0) { sfx("click"); removeSeat(seat); }
  });
}
