import { sfx } from "../audio/audio";
import { M } from "../game/match";
import { t } from "../i18n";
import { A, cleanName, DEFAULT_NAME, NAME_MAX, NAME_MIN, onAccount, rename } from "../net/account";
import { $, screenOn } from "./menus";

// ---------------------------------------------------------------------------
// YOUR NAME — a small panel over the menus. It opens by itself once per app start while your
// name is still the default ("Player"), so friends see who you are, and from Settings ->
// Account -> Name to change it. "Later" closes it until the next start.
// ---------------------------------------------------------------------------
let asked = false;
let first = false;

export function openNamePanel(isFirst: boolean){
  if (!A.profile) return;
  first = isFirst;
  $("npTag").textContent = t(first ? "name.tag" : "set.account");
  $("npTitle").textContent = t(first ? "name.title" : "name.change");
  $("npSub").textContent = t(first ? "name.sub" : "name.subChange", { a: NAME_MIN, b: NAME_MAX });
  $("npLater").textContent = t(first ? "name.later" : "name.cancel");
  $("npSave").textContent = t("name.save");
  const input = $<HTMLInputElement>("npInput");
  input.value = A.profile.name === DEFAULT_NAME ? "" : A.profile.name;
  input.placeholder = t("name.placeholder");
  msg("");
  renderSave();
  $("namePanel").hidden = false;
  input.focus();
}

function close(){ $("namePanel").hidden = true; $<HTMLInputElement>("npInput").blur(); }
function msg(text: string){ $("npMsg").textContent = text; }
function renderSave(){ $<HTMLButtonElement>("npSave").disabled = !cleanName($<HTMLInputElement>("npInput").value); }

async function save(){
  const v = $<HTMLInputElement>("npInput").value;
  if (!cleanName(v)) { msg(t("set.nameBad", { a: NAME_MIN, b: NAME_MAX })); return; }
  if (cleanName(v) === A.profile?.name) { close(); return; }
  $<HTMLButtonElement>("npSave").disabled = true;
  if (await rename(v)) { sfx("click"); close(); }
  else { msg(t("set.nameBad", { a: NAME_MIN, b: NAME_MAX })); renderSave(); }
}

/** the first time this start that we're signed in with the default name, on the main menu */
function maybeAsk(){
  if (asked || !A.profile || A.profile.name !== DEFAULT_NAME) return;
  if (M.active || !screenOn("sMenu")) return;
  asked = true;
  openNamePanel(true);
}

export function initNamePanel(){
  $("npBox").addEventListener("submit", e => { e.preventDefault(); save(); });
  $("npInput").addEventListener("input", () => { msg(""); renderSave(); });
  $("npLater").addEventListener("click", () => { sfx("click"); close(); });
  onAccount(maybeAsk);
  // signed in while in a level or the lobby: ask once back on the main menu
  setInterval(maybeAsk, 1500);
}
