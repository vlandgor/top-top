// ---------------------------------------------------------------------------
// FIT — nothing on screen is cut off. Text gets help after a screen shows (and when the window
// changes size):
//   - secondary lines (a screen's subtitle, the levels screen's blurb, the HUD's mode) are shown
//     whole or not at all: a line that doesn't fit is hidden rather than cut with "…". Each
//     says again something shown elsewhere on its screen.
//   - a few must-read lines (the HUD's level name) have less important neighbours that give
//     way. The HUD is fitted again whenever its live values change length (fitHud).
//   - labels that must stay (the tab rail's names) shrink their type, down to a floor, until
//     they fit their box.
//   - a row that scrolls sideways (the Play tab's solo modes) fades at its right edge while
//     there is more of it to see.
// Panels whose content can outgrow a short screen scroll instead (styles: "small screens").
// ---------------------------------------------------------------------------

/** shown whole or hidden: each is a single line that repeats something shown nearby */
const WHOLE_OR_HIDDEN = ["mSub", "lvBlurb", "ctLevel", "menuTeam", "coopSub", "dailyLine"];
/** the same, in the HUD: fitted again whenever its live values change length */
const HUD_WHOLE_OR_HIDDEN = ["hMode"];
/**
 * Text that must be whole, and what gives way for it, in order: the HUD's level name first
 * hides the goal's label ("lights"), then the team's dots (the lives and the clock still say
 * how the team is doing)
 */
const GIVE_WAY: [string, string[]][] = [["hName", ["hGoalLabel", "hDots"]]];
/** the same, found by selector: the Rooms pane's mode blurbs and room names on the tiles */
const WHOLE_OR_HIDDEN_SEL = "#rmList .rt small, #rGrid .rtile small, #frGroup .gline";
/** shrunk to fit: the tab rail's labels, the Play tab's mode names and Play together, and on the
 *  Rooms pane the mode names, the chosen room's name and the main button */
const SHRINK = "#rail .tab > span, #soloModes .smode b, #bCoop .ptext b, #rmList .rt b, #rrName, #bRoomGo .ptext b, #bFrPlay .ptext b, #bSkinEquip .ptext b, #skinGrid .bk b, #skName";
/** shrunk to fit, and hidden whole if even the smallest type is too wide: players' names (up to 16
 *  letters), and the main button's second line (its title says what it does) */
const SHRINK_OR_HIDE = ".gseats .dseat b, #rGrid .pick, #bRoomGo .ptext small, #bSkinEquip .ptext small";
const MIN_PX = 7;
/** rows that scroll sideways */
const SIDEWAYS: string[] = ["bkChips", "bkinds"];

const cut = (el: HTMLElement) => el.scrollWidth > el.clientWidth + 1;
const byId = (id: string) => document.getElementById(id);

function wholeOrHidden(ids: string[]){
  for (const id of ids) {
    const el = byId(id);
    if (!el) continue;
    el.style.display = "";
    if (el.offsetParent && cut(el)) el.style.display = "none";
  }
}

export function fitText(){
  if (typeof document === "undefined") return;
  wholeOrHidden(WHOLE_OR_HIDDEN);
  document.querySelectorAll<HTMLElement>(WHOLE_OR_HIDDEN_SEL).forEach(el => { el.style.display = ""; if (el.offsetParent && cut(el)) el.style.display = "none"; });
  // the Play tab's friends: what a friend is doing gives way when the row can't hold it
  document.querySelectorAll<HTMLElement>("#menuFriends .pfrow > span").forEach(sp => {
    const sm = sp.querySelector<HTMLElement>("small"); if (!sm) return;
    sm.style.display = ""; if (sp.offsetParent && cut(sp)) sm.style.display = "none";
  });
  fitHud();
  const shrink = (el: HTMLElement) => {
    el.style.fontSize = ""; el.style.letterSpacing = ""; el.style.visibility = "";
    if (!el.offsetParent || !cut(el)) return;
    el.style.letterSpacing = "0";
    let px = parseFloat(getComputedStyle(el).fontSize);
    while (cut(el) && px > MIN_PX) { px -= 0.5; el.style.fontSize = `${px}px`; }
  };
  document.querySelectorAll<HTMLElement>(SHRINK).forEach(shrink);
  document.querySelectorAll<HTMLElement>(SHRINK_OR_HIDE).forEach(el => { shrink(el); if (el.offsetParent && cut(el)) el.style.visibility = "hidden"; });
  for (const id of SIDEWAYS) { const el = byId(id); if (el) markMore(el); }
  // a card's lesser lines give way when the card can't hold everything: the Boots tab's blurb
  for (const [card, lines] of CARD_GIVE_WAY) {
    const c = byId(card); if (!c) continue;
    lines.forEach(id => { const el = byId(id); if (el) el.style.display = ""; });
    for (const id of lines) { const el = byId(id); if (el && c.offsetParent && c.scrollHeight > c.clientHeight + 1) el.style.display = "none"; }
  }
}
/** a card, and the lines that give way, in order, when it overflows */
const CARD_GIVE_WAY: [string, string[]][] = [["skinInfo", ["skAbout"]]];

/** the must-read lines and what gives way for them; cheap enough to run when the HUD changes */
export function fitHud(){
  if (typeof document === "undefined") return;
  wholeOrHidden(HUD_WHOLE_OR_HIDDEN);
  for (const [id, others] of GIVE_WAY) {
    for (const o of others) { const e = byId(o); if (e) e.style.display = ""; }
    const el = byId(id);
    if (!el?.offsetParent) continue;
    for (const o of others) {
      if (!cut(el)) break;
      const e = byId(o); if (e) e.style.display = "none";
    }
  }
}

function markMore(el: HTMLElement){ el.classList.toggle("more", el.scrollLeft + el.clientWidth < el.scrollWidth - 2); }

let pending = 0;
/** after layout settles: on the next frame */
export function fitSoon(){
  if (typeof requestAnimationFrame === "undefined" || pending) return;
  pending = requestAnimationFrame(() => { pending = 0; fitText(); });
}

export function initFit(){
  if (typeof window === "undefined") return;
  window.addEventListener("resize", fitSoon);
  window.addEventListener("orientationchange", fitSoon);
  for (const id of SIDEWAYS) { const el = byId(id); el?.addEventListener("scroll", () => markMore(el), { passive: true }); }
}
