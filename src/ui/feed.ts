import { ago, levelName, t } from "../i18n";
import { friendsActivity, type Act } from "../net/social";
import { MODES } from "../levels/levels";
import { ROOMS } from "../levels/rooms";
import { WINGS } from "../levels/wings";
import { TICK_MS } from "../game/session";
import { ACCENT } from "../render/theme";
import { save } from "../storage/save";
import { colorOf } from "./friends";

// ---------------------------------------------------------------------------
// ACTIVITY — the Friends tab's third tab: what friends did in the last two weeks (net/social.ts),
// newest first: first clears of rooms (with "beat your time" when their group was quicker than
// your best at the same size), bosses beaten, modes unlocked, Dungeon wings cleared.
// ---------------------------------------------------------------------------
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let feed: Act[] | null = null;
let loading = false;

/** fetch the feed again (when the tab opens) */
export async function loadFeed(){
  if (loading) return;
  loading = true;
  const got = await friendsActivity();
  loading = false;
  if (got) feed = got;
}

const secs = (ticks: number) => `${(ticks * TICK_MS / 1000).toFixed(1)} s`;
const modeSpan = (m: string) => { const x = MODES.find(y => y.id === m); return x ? `<span class="m" style="--mc:${ACCENT[x.id]}">${x.name}</span>` : ""; };
/** your best time on a room at a group size, in ticks */
const myBest = (room: string, size: number) => size === 1 ? save.done?.[room]?.ticks : save.roomBest?.[`${room}/${size}`];

function line(a: Act): { what: string; sub: string } {
  const d = a.data;
  if (a.kind === "clear" || a.kind === "boss") {
    const def = ROOMS.find(r => r.id === d.room);
    if (!def) return { what: "", sub: "" };
    const n = ROOMS.filter(r => r.mode === def.mode).indexOf(def) + 1;
    const room = `<span class="m" style="--mc:${ACCENT[def.mode]}">${MODES.find(x => x.id === def.mode)!.name} · ${t("lv.room", { n })}</span>`;
    const ticks = Number(d.ticks) || 0, size = Number(d.size) || 1, mine = myBest(def.id, size);
    const parts = [ticks ? t("fr.actIn", { t: secs(ticks) }) : "", size > 1 ? t("fr.groupOf", { n: size }) : t("fr.actAlone")];
    if (ticks && mine && ticks < mine) parts.push(`<span class="gd">${t("fr.actBeat", { t: secs(mine - ticks) })}</span>`);
    return a.kind === "boss"
      ? { what: t("fr.actBoss", { mode: modeSpan(def.mode) }), sub: [levelName(def), ...parts].filter(Boolean).join(" · ") }
      : { what: t("fr.actClear", { room }), sub: [levelName(def), ...parts].filter(Boolean).join(" · ") };
  }
  if (a.kind === "unlock") return { what: t("fr.actUnlock", { mode: modeSpan(String(d.mode)) }), sub: "" };
  const w = WINGS.find(x => x.id === d.wing);
  return { what: t("fr.actWing", { wing: `<span class="m" style="--mc:#ffffff">${w ? levelName({ id: w.id, name: w.name } as never) : t("dungeon")}</span>` }), sub: t("fr.actGems", { n: Number(d.gems) || 0 }) };
}

/** the Activity tab's rows */
export function feedHTML(): string {
  if (!feed) return `<p class="fempty">${t(loading ? "fr.loading" : "fr.noActivity")}</p>`;
  const rows = feed.map(a => ({ a, l: line(a) })).filter(x => x.l.what);
  if (!rows.length) return `<p class="fempty">${t("fr.noActivity")}</p>`;
  return rows.map(({ a, l }) => `<div class="fact" style="--c:${colorOf(a.player)}"><canvas></canvas>`
    + `<span class="tx"><b>${esc(a.name)}</b> ${l.what}${l.sub ? `<small>${l.sub}</small>` : ""}</span><span class="t">${ago(a.at)}</span></div>`).join("");
}
