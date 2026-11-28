import { musicOn, setMusic, setSound, sfx, soundOn } from "../audio/audio";
import { isDone } from "../game/session";
import { LEVELS } from "../levels/levels";
import { IS_DEV } from "../platform/dev";
import { drawSkinStage } from "../render/draw";
import { mySkin } from "../render/skins";
import { resetSave, writeSave } from "../storage/save";
import { $ } from "./menus";
import { openHowTo } from "./howto";
import { A, connect, NAME_MAX, NAME_MIN, onAccount, rename } from "../net/account";
import { deviceLang, lang, langName, LANGS, langSetting, setLang, t, type LangId } from "../i18n";

// ---------------------------------------------------------------------------
// SETTINGS — the main menu's Settings tab: its sections on the left, the open one on the right,
// like the Game modes screen. Each section is a list of rows: a switch, a link, or a fact. More
// settings go into the section they belong to, or a new section in SECTIONS.
// ---------------------------------------------------------------------------

type SectionId = "account" | "sound" | "language" | "controls" | "help" | "save" | "about";
interface Section { id: SectionId; name: () => string; /** a short value shown in the list */ peek: () => string; body: () => string }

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
      + row(t("set.reset"), t("set.resetSub"), `<span class="send">${CHEVRON}</span>`, "link danger", "setReset"),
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
  copied = false;
  render();
}

// the account section fills in when sign-in finishes, whenever that is
onAccount(() => { if (document.getElementById("setNav")?.offsetParent) render(); });

function render(){
  const nav = $("setNav"); nav.innerHTML = "";
  for (const s of SECTIONS) {
    const b = document.createElement("button");
    b.className = "ssec" + (s.id === open ? " sel" : "");
    b.innerHTML = `${s.name()}<small>${s.peek()}</small>`;
    b.onclick = () => { sfx("click"); open = s.id; render(); };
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
  if (name) name.onclick = async () => {
    sfx("click");
    const v = prompt(t("set.nameAsk", { a: NAME_MIN, b: NAME_MAX }), A.profile?.name ?? "");
    if (v === null || v.trim() === A.profile?.name) return;
    if (!(await rename(v))) alert(t("set.nameBad", { a: NAME_MIN, b: NAME_MAX }));
    render();
  };
  const code = document.getElementById("accCode");
  if (code) code.onclick = () => {
    sfx("click");
    const c = A.profile?.code; if (!c) return;
    navigator.clipboard?.writeText(c).then(() => { copied = true; render(); setTimeout(() => { copied = false; render(); }, 1500); }, () => {});
  };
  if (reset) reset.onclick = () => { sfx("click"); if (confirm(t("set.resetAsk"))) { resetSave(); render(); } };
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
