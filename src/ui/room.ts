import type { LevelDef } from "../core/types";
import { sfx } from "../audio/audio";
import type { SkillId } from "../game/bot";
import type { Boot } from "../core/types";
import { bestKey, hostOver, leaveMatch, M, payRoom, PLAYER_COLORS, remotePress, restartMatch, startMatch, startOnline, takeOver, type Final, type MatchNet, type Slot } from "../game/match";
import type { Member } from "../game/matchmaking";
import { coins } from "../storage/wallet";
import { beatsLeft, roomMet, teamLives } from "../game/room";
import { isCleared, TICK_MS } from "../game/session";
import { postActivity, recordClear } from "../net/social";
import { parseLevel } from "../levels/parse";
import { forPlayers, isBoss, ROOMS } from "../levels/rooms";
import { ACCENT } from "../render/theme";
import { save, writeSave } from "../storage/save";
import { levelHint, levelName, num, t, tn } from "../i18n";
import { A } from "../net/account";
import { INVITE_MS, invite, leave, myId, netNow, onHosting, onParty, onPartyMsg, P, partySend, publishLobby, uninvite, type SeatWire } from "../net/party";
import { $, goMenu, screenOn, setAccent, show, showWingResults, toast, wingName, wingNote } from "./menus";
import { goRooms } from "./rooms";
import { fitHud } from "./fit";
import { goDungeon } from "./dungeon";

// ---------------------------------------------------------------------------
// ROOM UI — your group, and a room played by a group: the in-room HUD and the results.
//   Rooms (ui/rooms.ts: the modes, a mode's rooms, your group) -> countdown -> play -> results
// The group is you plus friends (net/party.ts). Whoever invites is the host, the group's leader:
// invited friends take its seats. A guest sees the leader's group and the room they pick. Test
// bots (codes TEST22 / 33 / 44) take a seat at once and play through the game's own bot at their
// skill. A group of one plays a room alone, with the solo rules (menus.ts: play).
// ---------------------------------------------------------------------------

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

/** the three seats after yours (your own group, also when leading). Friends only: a group starts
 *  as just you each time the game starts (plain bots no longer fill seats) */
let others: Seat[] = ["open", "open", "open"];

/** one seat as the lobby shows it, mine or the host's */
interface View { kind: "you" | "host" | "bot" | "botFriend" | "person" | "invited" | "open"; name?: string; skill?: SkillId; id?: string }

/** what this phone's lobby shows: its own seats, or the host's when you are a guest */
function view(): View[] {
  if (P.role === "guest") {
    const me = myId();
    return P.seats.map((s, i): View => s.k === "player" ? { kind: s.id === me ? "you" : i === 0 ? "host" : "person", name: s.name, id: s.id }
      : s.k === "invited" ? { kind: "invited", name: s.name, id: s.id }
      : s.k === "bot" ? (s.name ? { kind: "botFriend", name: s.name, skill: s.skill } : { kind: "bot", skill: s.skill })
      : { kind: "open" });
  }
  return [{ kind: "you" }, ...others.map((o): View =>
    o === "open" ? { kind: "open" }
    : isBotFriend(o) ? { kind: "botFriend", name: o.name, skill: o.skill, id: o.friend }
    : isPerson(o) ? { kind: "person", name: o.name, id: o.player }
    : isInvited(o) ? { kind: "invited", name: o.name, id: o.invited }
    : { kind: "bot", skill: o })];
}
const playing = (v: View) => v.kind !== "open" && v.kind !== "invited";

/** your group as the Rooms screen shows it: who plays (in seat order, with their colour), then invited friends */
export interface GroupSeat { kind: View["kind"]; name: string; color: string | null; seat: number; id: string }
export function groupSeats(): GroupSeat[] {
  const v = view(), out: GroupSeat[] = [];
  let n = 0;
  v.forEach((x, i) => { if (playing(x)) out.push({ kind: x.kind, name: x.name ?? "", color: PLAYER_COLORS[n++], seat: i, id: x.id ?? (x.kind === "you" ? myId() : "") }); });
  v.forEach((x, i) => { if (x.kind === "invited") out.push({ kind: x.kind, name: x.name ?? "", color: null, seat: i, id: x.id ?? "" }); });
  return out;
}
/** a friend is in your group (playing, or invited and not answered yet) */
export const inMyGroup = (id: string) => groupSeats().some(s => s.id === id && s.kind !== "you");
/** this phone is a guest in someone's group */
export const isGuest = () => P.role === "guest";
/** the leader's name, on a guest's phone */
export const leaderName = () => (P.role === "guest" ? P.seats[0]?.k === "player" ? P.seats[0].name : "" : A.profile?.name) || "";
/** after any change to the group: the Rooms screen (or whoever listens) redraws */
const groupFns = new Set<() => void>();
export function onGroup(fn: () => void){ groupFns.add(fn); }
const groupChanged = () => groupFns.forEach(f => f());

/** the group for a room on this phone: you and test bot friends */
function slots(): Slot[] {
  return [{ kind: "you", skill: "normal" }, ...others.map((o): Slot =>
    isBotFriend(o) ? { kind: "bot", skill: o.skill, name: o.name, id: o.friend }
    : typeof o === "string" && o !== "open" ? { kind: "bot", skill: o }
    : { kind: "open", skill: "normal" })];
}
/** how many are in your group (invited friends count once they're in) */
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
  return { lights: d.map.join("").replace(/[^o1-9]/g, "").length, lives: teamLives(parseLevel(d), n) };
}
/** what the team has to do in a room, in one line */
export function roomGoal(def: LevelDef): string {
  const { lights } = roomFacts(def);
  switch (def.mode) {
    case "collect": return t("goal.coopCollect", { n: lights, s: secs(def.limit || 0, def) });
    case "survival": return t("goal.coopSurvival", { s: secs(def.survive || 0, def) });
    case "destination": return t("goal.coopDestination");
    case "sequence": return t("goal.coopSequence", { n: lights });
    case "waves": return t("goal.coopWaves", { n: def.need ?? 0 });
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
  if (P.role === "host") publishLobby(wire());
  groupChanged();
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

// ---- your group ----------------------------------------------------------------------------
/** the leader taps a friend's seat: a person can be removed (if sure), an invite taken back, a test bot let go */
export function removeSeat(seat: number){
  if (P.role === "guest" || seat < 1) return;
  const o = others[seat - 1];
  if (isPerson(o)) { if (!confirm(t("coop.removeAsk", { name: o.name }))) return; others[seat - 1] = "open"; }
  else if (isInvited(o)) { uninvite(o.invited); others[seat - 1] = "open"; }
  else if (isBotFriend(o)) others[seat - 1] = "open";
  else return;
  seatsChanged();
}

/** leave your group: a guest leaves it; a leader with friends ends it for them, if sure. false if not */
export function leaveGroup(): boolean {
  const friends = others.some(o => isPerson(o) || isInvited(o));
  if (P.role === "host" && friends && !confirm(t("coop.endAsk"))) return false;
  if (P.role === "host") for (const o of others) if (isInvited(o)) uninvite(o.invited);
  leave();
  others = others.map(o => isPerson(o) || isInvited(o) ? "open" : o);
  groupChanged();
  return true;
}

// invites that nobody answered free their seat
setInterval(() => {
  let changed = false;
  others = others.map(o => { if (isInvited(o) && Date.now() - o.at > INVITE_MS) { changed = true; return "open"; } return o; });
  if (changed) seatsChanged();
}, 2000);
onParty(groupChanged);

/** play a room with your group (2-4): on this phone, or online with friends */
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
  if (M.active || screenOn("sRoomOver") || screenOn("sPause")) { const m = M.def?.mode; leaveMatch(); goRooms(m); }
});

/** a guest leaves the team from a room: back to the main menu, on their own */
export function leaveTogether(){ leaveMatch(); leave(); goMenu(); }
/** online and not the host: the host restarts, picks levels and ends the room */
export const isGuestInRoom = () => !!M.net && !M.host;

// ---- in the room ----------------------------------------------------------------------------
/** show the board for a (re)started match */
/** the room wasn't cleared before this try: a win is a first clear (for friends' Activity) */
let fresh = false;
export function enterRoom(){
  const d = M.def!;
  fresh = !M.wing && !isCleared(d.id);
  setAccent(ACCENT[d.mode]);
  $("hMode").textContent = M.wing ? wingName(M.wing.def) : t("coop.hudMode", { n: M.slots.length });
  $("hName").textContent = levelName(d);
  $("hGoalLabel").textContent = t(goalLabel(d.mode));
  $("hDots").innerHTML = M.slots.map((_, i) => `<i style="--c:${PLAYER_COLORS[i]}"></i>`).join("");
  $("hTeam").classList.add("on");
  show(null);
  toast(M.wing ? "" : levelHint(d));
}

/** what the HUD's goal slot counts, per mode */
const goalLabel = (m: LevelDef["mode"]) => m === "survival" ? "hud.goal.survive" : m === "destination" ? "hud.goal.home" : "hud.goal.lights";
/** the goal's value: Destination, pairs home; Waves, lights toward the need; else lights picked up */
const goalValue = (r: NonNullable<typeof M.room>) => r.lv.def.mode === "destination" ? `${r.pairs.filter(p => p.home).length}/${r.pairs.length}`
  : r.lv.def.mode === "waves" ? `${r.got}/${r.lv.need}` : `${r.got}/${r.lv.items.length}`;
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
  const label = open ? t("hud.goal.exit") : t(goalLabel(r.lv.def.mode));
  if ($("hGoalLabel").textContent !== label) $("hGoalLabel").textContent = label;
  const v = open ? t("wing.open") : survival ? clockText(s || 0) : goalValue(r), el = $("hGoalVal");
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
  $("hDots").querySelectorAll("i").forEach((d, i) => d.classList.toggle("out", !r.pairs[i]?.alive || !!r.pairs[i]?.home));
}

// ---- results --------------------------------------------------------------------------------
/**
 * What you played with whom, for a friend's card: each other player's rooms and wings played,
 * cleared and bosses beaten with you; people from other phones also go on the list that Add a
 * friend shows (played with you recently)
 */
function keepTogether(won: boolean, boss: boolean, where: string){
  const me = myId();
  for (const s of M.slots) {
    if (!s.id || s.id === me || s.kind === "you") continue;
    const tg = (save.together ||= {})[s.id] ||= { played: 0, cleared: 0, bosses: 0 };
    tg.played++; if (won) tg.cleared++; if (won && boss) tg.bosses++;
    if (s.kind === "remote" && s.name) save.recent = [{ id: s.id, name: s.name, at: Date.now(), where }, ...(save.recent || []).filter(x => x.id !== s.id)].slice(0, 12);
  }
  writeSave();
}

function onOver(){
  if (M.wing) { keepTogether(true, true, wingName(M.wing.def)); postActivity("wing", { wing: M.wing.def.id, gems: M.wing.st.gems.length }); showWingResults(M.wing.def, M.wing.st, M.wing.hits); return; }
  const f = M.final, r0 = M.room!;
  // a guest shows the host's result; anyone else their own room
  const r = f ? { ...r0, tick: f.tick, status: f.status, why: f.why, lives: f.lives, got: f.got,
    pairs: r0.pairs.map((p, i) => ({ ...p, got: f.pairs[i]?.got ?? p.got, deaths: f.pairs[i]?.deaths ?? p.deaths })) } : r0;
  const d = M.def!, won = r.status === "won", survival = d.mode === "survival";
  keepTogether(won, won && isBoss(d), levelName(d));
  if (won) {
    // the group's time for friends' best (sent once, by the leader or this phone alone)
    if (!isGuestInRoom()) recordClear(d.id, M.slots.map(s => s.kind === "you" ? myId() : s.id ?? ""), r.tick);
    if (fresh) postActivity(isBoss(d) ? "boss" : "clear", { room: d.id, ticks: r.tick, size: M.slots.length });
    fresh = false;
  }
  $("hTeam").classList.remove("on");
  $("roTag").textContent = t("coop.overTag", { name: levelName(d), n: M.slots.length });
  $("roTitle").textContent = t(won ? (survival ? "coop.survived" : "coop.cleared") : r.why === "time" ? "coop.timesUp" : "coop.outOfLives");
  const lives = tn("coop.livesLeft", r.lives);
  const best = save.roomBest?.[bestKey(d.id, M.slots.length)];
  $("roSub").textContent = !won
    ? (survival ? t("coop.heldOn", { t: fmt(r.tick), s: t("secs", { n: secs(d.survive || 0, d) }) })
      : d.mode === "destination" ? t("coop.gotHome", { a: r.pairs.filter(p => p.home).length, b: r.pairs.length })
      : t("coop.gotLights", { a: r.got, b: d.mode === "waves" ? r.lv.need : r.lv.items.length }))
    : survival ? lives
    : `${fmt(r.tick)} · ${lives}` + (best === r.tick ? ` · ${t("coop.teamBest")}` : best ? ` · ${t("coop.best", { t: fmt(best) })}` : "");
  $("roPlayers").innerHTML = M.slots.map((s, i) => {
    const p = r.pairs[i];
    const name = s.kind === "you" ? t("coop.you") : s.name ? esc(s.name) : t("coop.botSkill", { skill: skillName(s.skill) });
    const falls = tn("coop.falls", p.deaths);
    const line = survival || d.mode === "destination" ? falls : `${tn("coop.lights", p.got)} · ${falls}`;
    return `<div style="--c:${PLAYER_COLORS[i]}"><b>${name}</b><span>${line}</span></div>`;
  }).join("");
  // online, only the host picks what's next; a guest goes back to the lobby or waits there
  const guest = isGuestInRoom();
  $("bRoomAgain").hidden = guest; $("bRoomLevels").hidden = guest;
  $("bRoomLevels").textContent = t("rm.title");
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
/** from a room (results or pause) back to that mode's rooms: online the leader takes everyone */
export function roomLevels(){
  if (M.wing) { leaveMatch(); goDungeon(); return; }
  if (isGuestInRoom()) { leaveTogether(); return; }
  stopTogether();
  const m = M.def?.mode; leaveMatch(); goRooms(m);
}

export function initRoom(){
  M.onOver = onOver;
  // the Dungeon: each room's name and colour as the team comes in; a word on keys and gems
  M.onWingNote = n => { if (n.kind === "room") { if (M.def) { setAccent(ACCENT[M.def.mode]); $("hName").textContent = levelName(M.def); fitHud(); } toast(""); } else wingNote(n); };
  const on = (id: string, fn: () => void) => $(id).addEventListener("click", () => { sfx("click"); fn(); });
  on("bRoomAgain", againRoom);
  on("bRoomLevels", roomLevels);
}
