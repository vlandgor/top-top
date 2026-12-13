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
const WHOLE_OR_HIDDEN = ["mSub", "lvBlurb", "skCount", "ctLevel", "menuTeam", "coopSub", "dailyLine"];
/** the same, in the HUD: fitted again whenever its live values change length */
const HUD_WHOLE_OR_HIDDEN = ["hMode"];
/**
 * Text that must be whole, and what gives way for it, in order: the HUD's level name first
 * hides the goal's label ("lights"), then the team's dots (the lives and the clock still say
 * how the team is doing)
 */
const GIVE_WAY: [string, string[]][] = [["hName", ["hGoalLabel", "hDots"]]];
/** shrunk to fit: the tab rail's labels, and the Play tab's mode names and Play together */
const SHRINK = "#sMenu .rail .tab > span, #soloModes .smode b, #bCoop .ptext b";
const MIN_PX = 7;
/** rows that scroll sideways */
const SIDEWAYS: string[] = [];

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
  fitHud();
  document.querySelectorAll<HTMLElement>(SHRINK).forEach(el => {
    el.style.fontSize = ""; el.style.letterSpacing = "";
    if (!el.offsetParent || !cut(el)) return;
    el.style.letterSpacing = "0";
    let px = parseFloat(getComputedStyle(el).fontSize);
    while (cut(el) && px > MIN_PX) { px -= 0.5; el.style.fontSize = `${px}px`; }
  });
  for (const id of SIDEWAYS) { const el = byId(id); if (el) markMore(el); }
}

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
