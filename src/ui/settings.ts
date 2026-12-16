import { musicOn, setMusic, setSound, sfx, soundOn } from "../audio/audio";
import { isDone } from "../game/session";
import { LEVELS } from "../levels/levels";
import { IS_DEV } from "../platform/dev";
import { drawSkinStage } from "../render/draw";
import { mySkin } from "../render/skins";
import { resetSave, writeSave } from "../storage/save";
import { canUnlock, setUnlockAll, unlockAll } from "../storage/wallet";
import { $, playWing, wingLine, wingName } from "./menus";
import { WINGS } from "../levels/wings";
import { startWingTeam, teamSize } from "./room";
import { save } from "../storage/save";
import { openHowTo } from "./howto";
import { openSandbox } from "./sandbox";
import { A, connect, onAccount } from "../net/account";
import { openNamePanel } from "./name";
import { deviceLang, lang, langName, LANGS, langSetting, setLang, t, type LangId } from "../i18n";

// ---------------------------------------------------------------------------
// SETTINGS — the main menu's Settings tab: its sections on the left, the open one on the right,
// like the Game modes screen. Each section is a list of rows: a switch, a link, or a fact. More
// settings go into the section they belong to, or a new section in SECTIONS.
// ---------------------------------------------------------------------------

type SectionId = "account" | "sound" | "language" | "controls" | "help" | "save" | "dev" | "about";
interface Section { id: SectionId; name: () => string; /** a short value shown in the list */ peek: () => string; body: () => string; /** shown only when this says so */ when?: () => boolean }

const CHEVRON = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M8 5l5 5-5 5"/></svg>`;
const CHECK = `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 10.5l3.5 3.5 7.5-8"/></svg>`;
const sw = (id: string, on: boolean) => `<button class="sw${on ? " on" : ""}" id="${id}" role="switch" aria-checked="${on}"><i></i></button>`;
const row = (title: string, sub: string, end = "", cls = "", id = "") =>
  `<div class="srow ${cls}"${id ? ` id="${id}"` : ""}><div class="stx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ""}</div>${end}</div>`;

const cleared = () => LEVELS.filter(d => isDone(d.id)).length;
const pct = () => `${Math.round((100 * cleared()) / LEVELS.length)}%`;
const version = () => IS_DEV ? t("set.devBuild") : "v" + __VERSION__;

/** one choice in the language list: Automatic, then each language in its own name */
function langRow(id: LangId | "auto"){
  const sel = langSetting() === id;
  const title = id === "auto" ? t("lang.auto") : langName(id);
  const sub = id === "auto" ? t("lang.autoSub", { lang: langName(deviceLang()) }) : "";
  return row(title, sub, `<span class="send">${sel ? CHECK : ""}</span>`, "link pick" + (sel ? " sel" : ""), `lang-${id}`);
}

/** your account: name and friend code once online; while not, why and a retry */
function accountBody(){
  const p = A.profile;
  if (!p) return A.status === "connecting"
    ? row(t("set.connecting"), "")
    : row(t("set.offline"), t(A.refused ? "set.refusedSub" : "set.offlineSub"), `<span class="send">${t("set.retry")}</span>`, "link", "accRetry");
  return row(t("set.name"), t("set.nameSub"), `<span class="send">${esc(p.name)} ${CHEVRON}</span>`, "link", "accName")
    + row(t("set.code"), copied ? t("set.copied") : t("set.codeSub"), `<span class="send code">${p.code}</span>`, "link", "accCode")
    + row(t("set.guest"), t("set.guestSub"))
    + (A.status === "offline" ? row(t("set.offline"), t(A.refused ? "set.refusedSub" : "set.offlineSub"), `<span class="send">${t("set.retry")}</span>`, "link", "accRetry") : "");
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let copied = false;
/** Reset progress takes two taps, so it can't happen by accident: the first arms it */
let resetState: "" | "armed" | "done" = "";
let resetTimer = 0;

const SECTIONS: Section[] = [
  {
    id: "account", name: () => t("set.account"),
    peek: () => A.profile ? esc(A.profile.name) : A.status === "connecting" ? t("set.connecting") : t("set.offline"),
    body: accountBody,
  },
  {
    id: "sound", name: () => t("set.sound"), peek: () => soundOn() || musicOn() ? t("set.on") : t("set.off"),
    body: () => row(t("set.music"), t("set.musicSub"), sw("optMusic", musicOn()))
      + row(t("set.sfx"), t("set.sfxSub"), sw("optSfx", soundOn())),
  },
  {
    id: "language", name: () => t("set.language"), peek: () => langName(lang()),
    body: () => `<p class="snote">${t("set.languageSub")}</p><div class="slist">` + langRow("auto") + LANGS.map(l => langRow(l.id)).join("") + `</div>`,
  },
  {
    id: "controls", name: () => t("set.controls"), peek: () => "",
    body: () => `<div class="sdemo"><span class="sk">L</span><canvas id="setStage"></canvas><span class="sk">R</span></div>`
      + row(t("set.buttons"), t("set.buttonsSub"))
      + row(t("set.tapBoard"), t("set.tapBoardSub"))
      + row(t("set.keyboard"), t("set.keyboardSub")),
  },
  {
    id: "help", name: () => t("set.help"), peek: () => "",
    body: () => row(t("how.title"), t("set.howSub"), `<span class="send">${CHEVRON}</span>`, "link", "setHow"),
  },
  {
    id: "save", name: () => t("set.save"), peek: pct,
    body: () => row(t("set.progress"), t("set.progressSub", { a: cleared(), b: LEVELS.length }), `<span class="send">${pct()}</span>`)
      + row(t("set.reset"), resetState === "armed" ? t("set.resetArm") : resetState === "done" ? t("set.resetDone") : t(canUnlock() ? "set.resetSubDev" : "set.resetSub"),
        `<span class="send">${CHEVRON}</span>`, "link danger" + (resetState === "armed" ? " arm" : ""), "setReset"),
  },
  {
    // dev builds only: tools for making the game
    id: "dev", name: () => t("set.dev"), peek: () => unlockAll() ? t("set.on") : "", when: canUnlock,
    body: () => row(t("set.wing", { name: wingName(WINGS[0]) }), wingLine(WINGS[0]), `<span class="send">${CHEVRON}</span>`, "link", "setWing")
      + (teamSize() >= 2 ? row(t("set.wingTeam"), t("set.wingTeamSub", { n: teamSize() }), `<span class="send">${CHEVRON}</span>`, "link", "setWingTeam") : "")
      + (save.wings?.[WINGS[0].id] ? row(t("set.wingRestart"), t("set.wingRestartSub"), `<span class="send">${CHEVRON}</span>`, "link", "setWingNew") : "")
      + row(t("set.sandbox"), t("set.sandboxSub"), `<span class="send">${CHEVRON}</span>`, "link", "setSandbox")
      + row(t("set.unlockAll"), t("set.unlockAllSub"), sw("optAll", unlockAll())),
  },
  {
    id: "about", name: () => t("set.about"), peek: version,
    body: () => row(t("set.version"), t("set.versionSub", { v: version(), n: LEVELS.length }))
      + row(t("set.madeBy"), "Playcebo Games"),
  },
];

/** the open section; kept while the app runs */
let open: SectionId = "account";
let t0 = 0;

/** what to redraw when the language changes: the main menu on this tab (set by menus.ts) */
let onLang = () => render();
export function onLanguage(fn: () => void){ onLang = fn; }

/** opening the tab */
export function enterSettings(){
  t0 = performance.now() / 1000;
  copied = false; resetState = "";
  render();
}

// the account section fills in when sign-in finishes, whenever that is
onAccount(() => { if (document.getElementById("setNav")?.offsetParent) render(); });

function render(){
  const nav = $("setNav"); nav.innerHTML = "";
  for (const s of SECTIONS.filter(s => !s.when || s.when())) {
    const b = document.createElement("button");
    b.className = "ssec" + (s.id === open ? " sel" : "");
    b.innerHTML = `${s.name()}<small>${s.peek()}</small>`;
    b.onclick = () => { sfx("click"); open = s.id; resetState = ""; render(); };
    nav.appendChild(b);
  }
  const sec = SECTIONS.find(s => s.id === open)!;
  $("setBody").innerHTML = `<h3>${sec.name()}</h3>` + sec.body();
  wire();
}

/** the rows that do something */
function wire(){
  const sfxSw = document.getElementById("optSfx");
  if (sfxSw) sfxSw.onclick = () => { setSound(!soundOn()); writeSave(); sfx("click"); render(); };
  const musicSw = document.getElementById("optMusic");
  if (musicSw) musicSw.onclick = () => { setMusic(!musicOn()); writeSave(); sfx("click"); render(); };
  const wing = document.getElementById("setWing");
  if (wing) wing.onclick = () => { sfx("click"); playWing(WINGS[0]); };
  const wingTeam = document.getElementById("setWingTeam");
  if (wingTeam) wingTeam.onclick = () => { sfx("click"); startWingTeam(WINGS[0]); };
  const wingNew = document.getElementById("setWingNew");
  if (wingNew) wingNew.onclick = () => { sfx("click"); playWing(WINGS[0], true); };
  const sbx = document.getElementById("setSandbox");
  if (sbx) sbx.onclick = () => { sfx("click"); openSandbox(); };
  const how = document.getElementById("setHow");
  if (how) how.onclick = () => { sfx("click"); openHowTo(); };
  const reset = document.getElementById("setReset");
  // a language applies at once: the fixed text, the menu's top line and this tab
  for (const id of ["auto", ...LANGS.map(l => l.id)] as (LangId | "auto")[]) {
    const el = document.getElementById(`lang-${id}`);
    if (el) el.onclick = () => { sfx("click"); setLang(id); onLang(); };
  }
  const retry = document.getElementById("accRetry");
  if (retry) retry.onclick = () => { sfx("click"); connect(); };
  const name = document.getElementById("accName");
  if (name) name.onclick = () => { sfx("click"); openNamePanel(false); };
  const code = document.getElementById("accCode");
  if (code) code.onclick = () => {
    sfx("click");
    const c = A.profile?.code; if (!c) return;
    navigator.clipboard?.writeText(c).then(() => { copied = true; render(); setTimeout(() => { copied = false; render(); }, 1500); }, () => {});
  };
  if (reset) reset.onclick = () => {
    sfx("click"); clearTimeout(resetTimer);
    if (resetState !== "armed") {
      // armed for a few seconds; a second tap in that time resets
      resetState = "armed"; render();
      resetTimer = window.setTimeout(() => { resetState = ""; render(); }, 4000);
      return;
    }
    resetSave(!canUnlock());
    onLang();                                  // the menu's top line (coins, levels) changes too
    resetState = "done"; render();
    resetTimer = window.setTimeout(() => { resetState = ""; render(); }, 2500);
  };
  const all = document.getElementById("optAll");
  if (all) all.onclick = () => { sfx("click"); setUnlockAll(!unlockAll()); onLang(); };
}

/** every frame while the tab is open: your boots walking in the Controls section */
export function drawSettings(){
  const cv = document.getElementById("setStage") as HTMLCanvasElement | null;
  if (!cv) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const c = cv.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawSkinStage(c, w, h, performance.now() / 1000 - t0, mySkin());
}

declare const __VERSION__: string;
