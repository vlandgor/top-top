import type { LevelDef } from "../core/types";
import { sfx } from "../audio/audio";
import type { SkillId } from "../game/bot";
import type { Boot } from "../core/types";
import { bestKey, hostOver, leaveMatch, M, payRoom, PLAYER_COLORS, remotePress, restartMatch, startMatch, startOnline, takeOver, type Final, type MatchNet, type Slot } from "../game/match";
import type { Member } from "../game/matchmaking";
import { coins } from "../storage/wallet";
import { beatsLeft, roomMet, teamLives } from "../game/room";
import { TICK_MS } from "../game/session";
import { parseLevel } from "../levels/parse";
import { forPlayers, ROOMS } from "../levels/rooms";
import { drawLobbyFloor } from "../render/draw";
import { ACCENT, C } from "../render/theme";
import { save, writeSave } from "../storage/save";
import { levelHint, levelName, listOf, num, t, tn } from "../i18n";
import { A } from "../net/account";
import { INVITE_MS, invite, leave, myId, netNow, onHosting, onParty, onPartyMsg, P, partySend, publishLobby, uninvite, type SeatWire } from "../net/party";
import { $, goLevels, goMenu, goModes, screenOn, setAccent, show, showWingResults, toast, wingName, wingNote, type Tab } from "./menus";
import { fitHud } from "./fit";
import { goDungeon } from "./dungeon";

// ---------------------------------------------------------------------------
// ROOM UI — the co-op lobby, the in-room HUD and the results screen.
//   main menu -> Co-op lobby (you + 3 seats) -> game modes -> levels (the same screens as solo,
//   in co-op: menus.ts) -> countdown -> play -> results
// The lobby is also where friends play together (net/party.ts). Whoever invites is the host:
// their lobby is the team, and invited friends take its seats. A guest sees the host's lobby
// and waits for the game. Test bots (codes TEST22 / 33 / 44) take a seat at once and play
// through the game's own bot at their skill.
// ---------------------------------------------------------------------------

/** what tapping an open / bot seat cycles through */
const CYCLE: ("open" | SkillId)[] = ["open", "easy", "normal", "hard"];
/** bots are teammates, so their skill reads as experience rather than difficulty: Rookie,
 *  Regular, Pro (i18n: skill.<id>) */
const skillName = (k: SkillId) => t(`skill.${k}`);
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** a test bot friend, a friend playing on their own phone, or a friend who hasn't answered yet */
interface BotFriend { friend: string; name: string; skill: SkillId }
interface Person { player: string; name: string }
interface Invited { invited: string; name: string; at: number }
type Seat = "open" | SkillId | BotFriend | Person | Invited;
const isObj = (s: Seat): s is BotFriend | Person | Invited => typeof s === "object";
const isBotFriend = (s: Seat): s is BotFriend => isObj(s) && "friend" in s;
const isPerson = (s: Seat): s is Person => isObj(s) && "player" in s;
const isInvited = (s: Seat): s is Invited => isObj(s) && "invited" in s;
/** a seat a newcomer may take: an open one, or a plain bot's */
const takeable = (s: Seat) => !isObj(s);
const seatOf = (s: Seat) => isBotFriend(s) ? s.friend : isPerson(s) ? s.player : isInvited(s) ? s.invited : "";

/** the three seats after yours (your own lobby, also when hosting). One Regular bot to begin with */
let others: Seat[] = loadSlots();
function loadSlots(): Seat[] {
  const s = save.roomSlots;
  return s?.length === 3 && s.every(x => CYCLE.includes(x as never)) ? s as Seat[] : ["normal", "open", "open"];
}
/** the lobby as it is kept in the save: a bot friend is kept as a bot of their skill, people not at all */
function keepSlots(){
  save.roomSlots = others.map(o => isBotFriend(o) ? o.skill : isObj(o) ? "open" : o);
  writeSave();
}

/** one seat as the lobby shows it, mine or the host's */
interface View { kind: "you" | "host" | "bot" | "botFriend" | "person" | "invited" | "open"; name?: string; skill?: SkillId }

/** what this phone's lobby shows: its own seats, or the host's when you are a guest */
function view(): View[] {
  if (P.role === "guest") {
    const me = myId();
    return P.seats.map((s, i): View => s.k === "player" ? { kind: s.id === me ? "you" : i === 0 ? "host" : "person", name: s.name }
      : s.k === "invited" ? { kind: "invited", name: s.name }
      : s.k === "bot" ? (s.name ? { kind: "botFriend", name: s.name, skill: s.skill } : { kind: "bot", skill: s.skill })
      : { kind: "open" });
  }
  return [{ kind: "you" }, ...others.map((o): View =>
    o === "open" ? { kind: "open" }
    : isBotFriend(o) ? { kind: "botFriend", name: o.name, skill: o.skill }
    : isPerson(o) ? { kind: "person", name: o.name }
    : isInvited(o) ? { kind: "invited", name: o.name }
    : { kind: "bot", skill: o })];
}
const playing = (v: View) => v.kind !== "open" && v.kind !== "invited";

/** the team for a room: you, bots (friends' too) and, for now, nobody from another phone */
function slots(): Slot[] {
  return [{ kind: "you", skill: "normal" }, ...others.map((o): Slot =>
    isBotFriend(o) ? { kind: "bot", skill: o.skill, name: o.name }
    : typeof o === "string" && o !== "open" ? { kind: "bot", skill: o }
    : { kind: "open", skill: "normal" })];
}
/** how many are in the team the lobby has set up */
export const teamSize = () => view().filter(playing).length;

/**
 * Your party for a dungeon (game/matchmaking.ts): you, and the friends in your lobby. The lobby's
 * plain bots don't come: the open seats are found. `online` says whether a friend plays from
 * another phone (or you joined someone's lobby), which dungeons can't do yet
 */
export function dungeonParty(): { party: Member[]; online: boolean } {
  const me: Member = { kind: "you", name: A.profile?.name || t("dg.you"), skill: "normal" };
  const friends = view().filter(v => v.kind === "person" || v.kind === "botFriend" || v.kind === "host")
    .map((v): Member => ({ kind: "friend", name: "name" in v && v.name ? v.name : "", skill: "skill" in v && v.skill ? v.skill : "hard" }));
  const online = P.role === "guest" || view().some(v => v.kind === "person" || v.kind === "host");
  return { party: [me, ...friends], online };
}
/** friends from other phones are in your team: the rooms are played online */
const together = () => P.role === "host" && others.some(isPerson);
/** the colour each seat will play in: filled seats take the colours in order */
function colorOf(i: number): string {
  const filled = view().slice(0, i + 1).filter(playing).length;
  return PLAYER_COLORS[Math.max(0, filled - 1)];
}
/** the Play tab's team card: each seat's colour and player number, null for an open or invited seat */
export function menuSeats(): ({ color: string; player: number } | null)[] {
  let n = 0;
  return view().map(v => playing(v) ? { color: PLAYER_COLORS[n], player: n++ } : null);
}
const fmt = (ticks: number) => t("secs", { n: (ticks * TICK_MS / 1000).toFixed(1) });
const secs = (beats: number, d: LevelDef) => Math.round(beats * (d.beat || 4) * TICK_MS / 1000);

// ---- what the shared modes / levels screens need to know about the team ----------------------
/** the team's colours as dots, with its size, for the screen headers */
export function teamChip(): string {
  const n = teamSize();
  return PLAYER_COLORS.slice(0, n).map(c => `<i style="--c:${c}"></i>`).join("") + `<span>${t("coop.nPlayers", { n })}</span>`;
}
/** the team's best clear of a room at its current size, in ticks */
export const roomBest = (def: LevelDef): number | undefined => save.roomBest?.[bestKey(def.id, teamSize())];
/** a room as this team would play it: its lights and lives depend on the team's size */
export function roomFacts(def: LevelDef): { lights: number; lives: number } {
  const n = teamSize(), d = forPlayers(def, n);
  return { lights: d.map.join("").replace(/[^o]/g, "").length, lives: teamLives(parseLevel(d), n) };
}
/** what the team has to do in a room, in one line */
export function roomGoal(def: LevelDef): string {
  const { lights } = roomFacts(def);
  switch (def.mode) {
    case "collect": return t("goal.coopCollect", { n: lights, s: secs(def.limit || 0, def) });
    case "survival": return t("goal.coopSurvival", { s: secs(def.survive || 0, def) });
    default: return "";
  }
}

// ---- coins: every person pays from their own wallet, so the host needs to know who can --------
/** the host's view of each friend's balance, as their phones last reported it */
const wallets = new Map<string, number>();
/** a guest tells the host what they have; on joining, and after paying or winning */
function reportCoins(){ if (P.role === "guest") partySend("coins", { c: coins() }); }
onPartyMsg("coins", m => { if (P.role === "host" && m.from) wallets.set(m.from, Number(m.c) || 0); });
/** who in the team can't pay this fee: you, and friends whose phones said so. Bots play free */
export function teamShort(fee: number): string[] {
  if (fee <= 0) return [];
  const out = coins() < fee ? [t("coop.you")] : [];
  for (const o of others) if (isPerson(o) && (wallets.get(o.player) ?? Infinity) < fee) out.push(esc(o.name));
  return out;
}
/** friends from other phones are in the team */
export const withPeople = () => others.some(isPerson);

// ---- hosting: the seats as everyone sees them ------------------------------------------------
function wire(): SeatWire[] {
  return [{ k: "player", id: myId(), name: A.profile?.name ?? "" }, ...others.map((o): SeatWire =>
    o === "open" ? { k: "open" }
    : isBotFriend(o) ? { k: "bot", skill: o.skill, name: o.name }
    : isPerson(o) ? { k: "player", id: o.player, name: o.name }
    : isInvited(o) ? { k: "invited", id: o.invited, name: o.name }
    : { k: "bot", skill: o })];
}
/** after any change to the seats: keep them, tell the team, redraw */
function seatsChanged(){
  keepSlots();
  if (P.role === "host") publishLobby(wire());
  if (screenOn("sRoom")) renderSlots();
}
/** the first seat a newcomer can take, or -1 */
const freeSeat = () => { const i = others.indexOf("open"); return i >= 0 ? i : others.findIndex(takeable); };

/** a friend accepted an invite (a test bot answers at once): they take the first open seat, or a plain bot's */
export function joinTeam(friend: string, name: string, skill: SkillId): "joined" | "already" | "full" {
  if (P.role === "guest") leave();
  if (others.some(o => seatOf(o) === friend)) return "already";
  const i = freeSeat();
  if (i < 0) return "full";
  others[i] = { friend, name, skill };
  seatsChanged();
  return "joined";
}

/** invite a friend on another phone: their seat waits for them while the invite is open */
export function inviteToTeam(friend: string, name: string): "invited" | "already" | "full" {
  if (P.role === "guest") leave();
  if (others.some(o => seatOf(o) === friend)) return "already";
  const i = freeSeat();
  if (i < 0) return "full";
  invite(friend);
  others[i] = { invited: friend, name, at: Date.now() };
  seatsChanged();
  return "invited";
}

onHosting({
  arrived(id, name){
    const i = others.findIndex(o => seatOf(o) === id);
    if (i >= 0) { others[i] = { player: id, name }; seatsChanged(); return; }
    const j = freeSeat();
    if (j < 0) { publishLobby(wire(), id); return; }
    others[j] = { player: id, name };
    seatsChanged();
  },
  left(id){
    // gone mid-room: a bot plays their pair to the end
    if (M.active && M.net) { const p = M.slots.findIndex(s => s.id === id); if (p >= 0) takeOver(p); }
    const i = others.findIndex(o => (isPerson(o) || isInvited(o)) && seatOf(o) === id);
    if (i >= 0) { others[i] = "open"; seatsChanged(); }
  },
});

// ---- the lobby ------------------------------------------------------------------------------
export function goLobby(){
  leaveMatch();
  setAccent(PLAYER_COLORS[0]);
  renderSlots();
  show("sRoom");
}

/** what a seat says: the name on top, then what it is */
function seatText(v: View): [string, string] {
  switch (v.kind) {
    case "you": return [t("coop.you"), P.role === "guest" ? t("coop.online") : t("coop.thisPhone")];
    case "host": return [esc(v.name!), t("coop.host")];
    case "person": return [esc(v.name!), t("coop.online")];
    case "invited": return [esc(v.name!), t("coop.invited")];
    case "botFriend": return [esc(v.name!), t("coop.friend", { skill: skillName(v.skill!) })];
    case "bot": return [t("coop.bot"), skillName(v.skill!)];
    default: return [t("coop.open"), P.role === "guest" ? "" : t("coop.addBot")];
  }
}

function renderSlots(){
  const box = $("slots"); box.innerHTML = "";
  const guest = P.role === "guest";
  view().forEach((v, i) => {
    const b = document.createElement("button");
    b.className = "slot " + (v.kind === "you" || v.kind === "host" ? "you" : v.kind === "open" ? "open" : v.kind === "invited" ? "open invited" : "bot");
    b.style.setProperty("--c", v.kind === "open" || v.kind === "invited" ? C.dim : colorOf(i));
    const [name, sub] = seatText(v);
    b.innerHTML = `<i></i><b>${name}</b><small>${sub}</small>`;
    if (i > 0 && !guest) b.onclick = () => { sfx("click"); tapSeat(i - 1); };
    box.appendChild(b);
  });
  $("lobbyHint").textContent = guest ? t("coop.hostSets") : t("coop.tapSeat");
  renderTeam();
  reportCoins();
}

/** the host (or you, alone) taps a seat: a person can be removed, an invite taken back, a bot friend let go */
function tapSeat(i: number){
  const o = others[i];
  if (isPerson(o)) { if (!confirm(t("coop.removeAsk", { name: o.name }))) return; others[i] = "open"; }
  else if (isInvited(o)) { uninvite(o.invited); others[i] = "open"; }
  else if (isBotFriend(o)) others[i] = "open";
  else others[i] = CYCLE[(CYCLE.indexOf(o) + 1) % CYCLE.length];
  seatsChanged();
}

/** the right side of the lobby: who's in, what that means, and the way to the games */
function renderTeam(){
  const v = view(), n = teamSize();
  const bots = v.filter(x => x.kind === "bot" || x.kind === "botFriend").map(x => x.skill!);
  const people = v.filter(x => x.kind === "person" || x.kind === "host").length;
  $("lbTitle").textContent = n < 2 ? t("coop.justYou") : t("coop.nPlayers", { n });
  const skills = [...new Set(bots)];
  const list = { list: listOf(bots.map(skillName)) };
  const who = people
    ? tn("coop.withFriends", people) + (bots.length ? " " + tn("coop.plusBots", bots.length, list) : "")
    : !bots.length ? t("coop.needBot") : tn("coop.withBots", bots.length, list);
  const what = skills.map(b => t(`skill.${b}.about`)).join(" ");
  $("lbAbout").textContent = `${who} ${what} ${n > 1 ? t("coop.grows") : ""}`.replace(/\s+/g, " ").trim();
  $("lbLives").textContent = String(Math.ceil(5 * Math.max(2, n) / 2));
  $("lbCleared").textContent = `${ROOMS.filter(r => save.roomBest?.[bestKey(r.id, n)] !== undefined).length}/${ROOMS.length}`;
  $("lbBots").textContent = String(bots.length);
  const next = $<HTMLButtonElement>("bRoomNext");
  next.disabled = n < 2 || P.role === "guest";
  next.textContent = P.role === "guest" ? t("coop.waitHost") : n < 2 ? t("coop.addBotToPlay") : t("coop.chooseGame");
}

/** leaving the lobby: a guest leaves the team; a host with friends ends it for them, if sure */
/** leave the lobby (and the team, as host asking first if friends are in it) for the main menu, on tab `to` */
export function lobbyBack(to: Tab = "play"){
  const friends = others.some(o => isPerson(o) || isInvited(o));
  if (P.role === "host" && friends && !confirm(t("coop.endAsk"))) return;
  if (P.role === "host") for (const o of others) if (isInvited(o)) uninvite(o.invited);
  leave();
  others = others.map(o => isPerson(o) || isInvited(o) ? "open" : o);
  keepSlots();
  goMenu(to);
}

// invites that nobody answered free their seat; the team as the host changes it
setInterval(() => {
  let changed = false;
  others = others.map(o => { if (isInvited(o) && Date.now() - o.at > INVITE_MS) { changed = true; return "open"; } return o; });
  if (changed) seatsChanged();
}, 2000);
onParty(() => { if (screenOn("sRoom")) renderSlots(); });

/** every frame: the lobby's floor, with the team standing on it */
export function drawLobby(){
  if (!screenOn("sRoom")) return;
  const cv = $<HTMLCanvasElement>("lobbyFloor");
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const c = cv.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = teamSize();
  drawLobbyFloor(c, w, h, [0, 1, 2, 3].map(i => i < n ? PLAYER_COLORS[i] : null), performance.now() / 1000);
}

/** play a room with the team from the lobby: on this phone, or online with friends */
export function startRoom(def: LevelDef){
  if (teamSize() < 2 || P.role === "guest") return;
  if (together()) { startTogether(def); return; }
  if (!payRoom(def)) return;
  startMatch(def, slots());
  enterRoom();
}

// ---- playing online: the host starts, every phone plays the same room (game/match.ts) -------
const net: MatchNet = {
  now: netNow,
  press: (tick, pair, boot) => partySend("press", { t: tick, p: pair, b: boot }),
  over: r => partySend("over", { f: {
    tick: r.tick, status: r.status === "won" ? "won" : "lost", why: r.why, lives: r.lives, got: r.got,
    pairs: r.pairs.map(p => ({ got: p.got, deaths: p.deaths })),
  } satisfies Final }),
};
/** a little more than the countdown, so the start reaches everyone in time */
const START_LEAD_MS = 3500;

/** the team as every phone plays it: the seats that play, in order. You are "you" on your phone */
function onlineSlots(seats: SeatWire[], host: boolean): Slot[] {
  const me = myId();
  return seats.flatMap((s): Slot[] =>
    s.k === "player" ? [s.id === me ? { kind: "you", skill: "normal", id: s.id } : { kind: "remote", skill: "normal", name: s.name, id: s.id }]
    : s.k === "bot" ? [{ kind: host ? "bot" : "remote", skill: s.skill, name: s.name }]
    : []);
}

/** the host starts a room for everyone */
function startTogether(def: LevelDef){
  if (!payRoom(def)) { roomLevels(); return; }
  const seats = wire(), seed = (Math.random() * 2 ** 31) | 0, startAt = netNow() + START_LEAD_MS;
  partySend("start", { room: def.id, seed, startAt, seats });
  startOnline(def, onlineSlots(seats, true), seed, startAt, true, net);
  enterRoom();
}
/** the host leaves the room (for the levels or the lobby): everyone goes back to the lobby */
function stopTogether(){ if (M.net && M.host) partySend("stop"); }

onPartyMsg("start", m => {
  if (P.role !== "guest" || m.from !== P.hostId) return;
  const def = ROOMS.find(r => r.id === m.room); if (!def) return;
  // a guest pays their own fee; the host checked they could. If not, they play for no reward
  payRoom(def); reportCoins();
  startOnline(def, onlineSlots(m.seats as SeatWire[], false), Number(m.seed), Number(m.startAt), false, net);
  enterRoom();
});
onPartyMsg("press", m => remotePress(Number(m.t), Number(m.p), Number(m.b) as Boot));
onPartyMsg("over", m => { if (m.from === P.hostId) hostOver(m.f as Final); });
onPartyMsg("stop", m => {
  if (P.role !== "guest" || m.from !== P.hostId) return;
  if (M.active || screenOn("sRoomOver") || screenOn("sPause")) goLobby();
});

/** a guest leaves the team from a room: back to the main menu, on their own */
export function leaveTogether(){ leaveMatch(); leave(); goMenu(); }
/** online and not the host: the host restarts, picks levels and ends the room */
export const isGuestInRoom = () => !!M.net && !M.host;

// ---- in the room ----------------------------------------------------------------------------
/** show the board for a (re)started match */
export function enterRoom(){
  const d = M.def!;
  setAccent(ACCENT[d.mode]);
  $("hMode").textContent = M.wing ? wingName(M.wing.def) : t("coop.hudMode", { n: M.slots.length });
  $("hName").textContent = levelName(d);
  $("hGoalLabel").textContent = t(d.mode === "survival" ? "hud.goal.survive" : "hud.goal.lights");
  $("hDots").innerHTML = M.slots.map((_, i) => `<i style="--c:${PLAYER_COLORS[i]}"></i>`).join("");
  $("hTeam").classList.add("on");
  show(null);
  toast(M.wing ? "" : levelHint(d));
}

const clockText = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** HUD text, every frame while in a room */
export function syncRoomHud(){
  const r = M.room; if (!r) return;
  const left = beatsLeft(r);
  const s = left === null ? null : Math.ceil(left * r.lv.beat * TICK_MS / 1000);
  // Survival's clock is its goal, so it goes in the goal slot; elsewhere it's the time limit
  const survival = r.lv.def.mode === "survival";
  // a dungeon room: once its objective is met, the way out is open
  const open = !!M.wing && roomMet(r);
  const label = open ? t("hud.goal.exit") : t(survival ? "hud.goal.survive" : "hud.goal.lights");
  if ($("hGoalLabel").textContent !== label) $("hGoalLabel").textContent = label;
  const v = open ? t("wing.open") : survival ? clockText(s || 0) : `${r.got}/${r.lv.items.length}`, el = $("hGoalVal");
  el.classList.toggle("open", open);
  // a value growing a character can crowd the level's name: fit the HUD again when it does
  let grew = el.textContent!.length !== v.length;
  if (el.textContent !== v) el.textContent = v;
  const lives = `♥ ${Math.max(0, r.lives)}`, hl = $("hLives");
  if (hl.textContent!.length !== lives.length) grew = true;
  if (hl.textContent !== lives) hl.textContent = lives;
  const clock = survival || s === null || open ? "" : clockText(s), hc = $("hClock");
  if (hc.textContent!.length !== clock.length) grew = true;
  if (hc.textContent !== clock) hc.textContent = clock;
  if (grew) fitHud();
  hc.classList.toggle("low", !survival && s !== null && s <= 10);
  $("hDots").querySelectorAll("i").forEach((d, i) => d.classList.toggle("out", !r.pairs[i]?.alive));
}

// ---- results --------------------------------------------------------------------------------
function onOver(){
  if (M.wing) { showWingResults(M.wing.def, M.wing.st, M.wing.hits); return; }
  const f = M.final, r0 = M.room!;
  // a guest shows the host's result; anyone else their own room
  const r = f ? { ...r0, tick: f.tick, status: f.status, why: f.why, lives: f.lives, got: f.got,
    pairs: r0.pairs.map((p, i) => ({ ...p, got: f.pairs[i]?.got ?? p.got, deaths: f.pairs[i]?.deaths ?? p.deaths })) } : r0;
  const d = M.def!, won = r.status === "won", survival = d.mode === "survival";
  $("hTeam").classList.remove("on");
  $("roTag").textContent = t("coop.overTag", { name: levelName(d), n: M.slots.length });
  $("roTitle").textContent = t(won ? (survival ? "coop.survived" : "coop.cleared") : r.why === "time" ? "coop.timesUp" : "coop.outOfLives");
  const lives = tn("coop.livesLeft", r.lives);
  const best = save.roomBest?.[bestKey(d.id, M.slots.length)];
  $("roSub").textContent = !won
    ? (survival ? t("coop.heldOn", { t: fmt(r.tick), s: t("secs", { n: secs(d.survive || 0, d) }) }) : t("coop.gotLights", { a: r.got, b: r.lv.items.length }))
    : survival ? lives
    : `${fmt(r.tick)} · ${lives}` + (best === r.tick ? ` · ${t("coop.teamBest")}` : best ? ` · ${t("coop.best", { t: fmt(best) })}` : "");
  $("roPlayers").innerHTML = M.slots.map((s, i) => {
    const p = r.pairs[i];
    const name = s.kind === "you" ? t("coop.you") : s.name ? esc(s.name) : t("coop.botSkill", { skill: skillName(s.skill) });
    const falls = tn("coop.falls", p.deaths);
    const line = survival ? falls : `${tn("coop.lights", p.got)} · ${falls}`;
    return `<div style="--c:${PLAYER_COLORS[i]}"><b>${name}</b><span>${line}</span></div>`;
  }).join("");
  // online, only the host picks what's next; a guest goes back to the lobby or waits there
  const guest = isGuestInRoom();
  $("bRoomAgain").hidden = guest; $("bRoomLevels").hidden = guest;
  $("roWait").hidden = !guest;
  $("roPrize").innerHTML = M.reward > 0 ? `<i class="coin"></i>+${num(M.reward)}` : "";
  reportCoins();
  show("sRoomOver");
}

/** play the room again: online the host starts it again for everyone */
export function againRoom(){
  // the Dungeon: Restart starts the room over from its door (free, like a wipe)
  if (M.wing) { M.active = true; restartMatch(1.5); enterRoom(); return; }
  if (M.net) { if (M.host && M.def) startTogether(M.def); return; }
  // every attempt pays the fee (short of coins: back to the rooms)
  if (!M.def || !payRoom(M.def)) { roomLevels(); return; }
  M.active = true; restartMatch(); enterRoom();
}
/** from a room (results or pause) back to that mode's co-op levels */
export function roomLevels(){
  if (M.wing) { leaveMatch(); goDungeon(); return; }
  if (isGuestInRoom()) { leaveTogether(); return; }
  stopTogether();
  const m = M.def?.mode; leaveMatch(); goLevels(m, true);
}
/** from the results to the lobby: online the host takes everyone with them */
function roomLobby(){ if (M.net && M.host) stopTogether(); goLobby(); }

export function initRoom(){
  M.onOver = onOver;
  // the Dungeon: each room's name and colour as the team comes in; a word on keys and gems
  M.onWingNote = n => { if (n.kind === "room") { if (M.def) { setAccent(ACCENT[M.def.mode]); $("hName").textContent = levelName(M.def); fitHud(); } toast(""); } else wingNote(n); };
  const on = (id: string, fn: () => void) => $(id).addEventListener("click", () => { sfx("click"); fn(); });
  on("bRoomNext", () => { if (teamSize() >= 2 && P.role !== "guest") goModes(true); });
  on("bRoomBack", lobbyBack);
  on("bRoomAgain", againRoom);
  on("bRoomLevels", roomLevels);
  on("bRoomLobby", roomLobby);
}
