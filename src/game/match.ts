import type { Boot, LevelDef, Level } from "../core/types";
import { sfx } from "../audio/audio";
import { parseLevel } from "../levels/parse";
import { forPlayers, roomsOf } from "../levels/rooms";
import { roomFee, roomReward } from "./economy";
import { earn, spend } from "../storage/wallet";
import { save, writeSave } from "../storage/save";
import { Bot, SKILLS, type SkillId } from "./bot";
import { advanceRoom, canPressPair, newRoom, pressPair, type Room } from "./room";
import { TICK_MS, type SwingAnim, type WingNote } from "./session";
import { arrivals, keepFinds, leaveRoom, newWing, roomOf, type WingDef, type WingState } from "./wing";

// ---------------------------------------------------------------------------
// MATCH — a live co-op room, the way session.ts is a live solo level: real time, the
// countdown, input buffering, effects and the result. Rendering and the room UI read M; only
// this file changes it.
//
// Who steers each pair is its slot. "you" is the person holding this phone; "bot" is a Bot.
// Each tick every bot gets one decision, and the local player's presses land the moment the
// finger does, all through the same pressPair().
//
// ONLINE (startOnline): every phone runs the whole room from the same seed, on a shared clock
// (tick 0 is the same moment everywhere). Each phone sends only its own presses, tagged with
// their tick; the host also runs the bots and sends theirs. A press that arrives for a tick
// already played rolls the room back to that tick and plays it again with the press in it
// (rollback): snapshots of the last ROLLBACK ticks make that cheap. Presses within one tick are
// applied in pair order, so every phone ends up with the same room. Your own pair answers your
// finger at once; other players show up about one network trip late. When the host's room
// ends, its result is the one everyone shows.
// ---------------------------------------------------------------------------

/** "remote": a person on another phone, or (on a guest's phone) a bot the host runs */
export type SlotKind = "you" | "bot" | "remote" | "open";
/** a slot can be named (a friend, a test bot): the name shows in the HUD and the results */
export interface Slot { kind: SlotKind; skill: SkillId; name?: string; id?: string }

/** how the online match reaches the other phones (net/play.ts) */
export interface MatchNet {
  /** this phone's clock, in the host's milliseconds */
  now(): number;
  /** tell the others about a press: your own, or (host) a bot's */
  press(tick: number, pair: number, boot: Boot): void;
  /** the host's room ended: tell everyone the result */
  over?(r: Room): void;
}
/** the host's word on how a room ended, as the guests get it */
export interface Final {
  tick: number; status: "won" | "lost"; why: Room["why"]; lives: number; got: number;
  pairs: { got: number; deaths: number }[];
}
/** how many past ticks a late press can still be fitted into: 8 s */
const ROLLBACK = 64;

/** each player's colour, in slot order (render/theme.ts): the local player is always the first */
export { PLAYER_COLORS } from "../render/theme";
export const COUNTDOWN_S = 3;
/** seconds the result shows on the board before the results screen */
const OVER_S = 0.9;

export type Phase = "count" | "play" | "paused" | "over";

export const M = {
  active: false,
  phase: "count" as Phase,
  def: null as LevelDef | null,
  lv: null as Level | null,
  room: null as Room | null,
  /** the filled slots, in pair order */
  slots: [] as Slot[],
  bots: [] as (Bot | null)[],
  /** which pair is the local player's */
  you: 0,
  seed: 0,
  acc: 0,
  now: 0,
  /** when the current phase started (seconds) */
  phaseAt: 0,
  buffered: 0 as 0 | 1 | 2,
  anims: [] as (SwingAnim | null)[],
  pickedAt: new Map<number, number>(),
  /** seconds each pair last died / came back, for the effects */
  diedAt: [] as number[],
  spawnAt: [] as number[],
  /** called once the result has shown on the board */
  onOver: null as null | (() => void),
  /** online: the link to the other phones, null when playing on this phone only */
  net: null as MatchNet | null,
  /** online: whether this phone is the host (runs the bots) */
  host: true,
  /** online: tick 0, on the shared clock (ms) */
  startAt: 0,
  /** online: every press so far, by tick, then pair */
  inputs: new Map<number, Map<number, Boot>>(),
  /** online: the room at the start of each recent tick, before its presses */
  snaps: new Map<number, Room>(),
  /** online, a guest: the host's result, once it has come */
  final: null as Final | null,
  /** the room whose current attempt this player paid for (a win pays only if they did) */
  paidFor: null as string | null,
  /** the coins the last win paid this player */
  reward: 0,
  /**
   * The Dungeon with a team: the wing, where the team is in it, the room wipes so far, and the
   * slide of the room coming in. On this phone only for now (bots); online comes next
   */
  wing: null as null | { def: WingDef; st: WingState; hits: number; slide: { t0: number; dx: number; dy: number } | null },
  /** when the current room ended (a door, or a wipe), seconds */
  endAt: 0,
  /** seconds of countdown before play: the full one to start, a short one after a wipe */
  countS: COUNTDOWN_S,
  onWingNote: null as null | ((note: WingNote) => void),
};

// ---- coins: every person pays a room's fee from their own wallet; bots play free ------------
/** a room's number within its mode, 1-based: what its price is set by */
export const roomNo = (def: LevelDef): number => roomsOf(def.mode).indexOf(def) + 1;
/** coins this player pays for an attempt at the room: every start, Play again and Restart */
export const roomFeeNow = (def: LevelDef): number => roomFee(roomNo(def));
/** whether this player has cleared the room before, with a team of any size */
export const clearedBefore = (def: LevelDef): boolean => Object.keys(save.roomBest || {}).some(k => k.startsWith(def.id + "/"));
/** coins a win of this room pays this player now */
export const roomRewardNow = (def: LevelDef): number => roomReward(roomNo(def), !clearedBefore(def));
/** pay for an attempt at a room; false (nothing paid) when the balance is short */
export function payRoom(def: LevelDef): boolean {
  if (!spend(roomFeeNow(def))) return false;
  M.paidFor = def.id;
  return true;
}

export function startMatch(def: LevelDef, slots: Slot[]){
  M.net = null; M.host = true; M.wing = null;
  begin(def, slots, (Math.random() * 2 ** 31) | 0);
}

/** play a room together: every phone calls this with the same room, seats, seed and start */
export function startOnline(def: LevelDef, slots: Slot[], seed: number, startAt: number, host: boolean, net: MatchNet){
  M.net = net; M.host = host; M.startAt = startAt; M.wing = null;
  begin(def, slots, seed);
}

function begin(def: LevelDef, slots: Slot[], seed: number){
  M.slots = slots.filter(s => s.kind !== "open");
  M.def = def; M.lv = parseLevel(forPlayers(def, M.slots.length));
  M.you = M.slots.findIndex(s => s.kind === "you");
  M.seed = seed;
  M.active = true;
  restartMatch();
}

/** solo-phone rooms only: online, a restart is a new start from the host */
export function restartMatch(count = COUNTDOWN_S){
  const lv = M.lv!, w = M.wing, n = M.slots.length;
  M.room = w ? newRoom(lv, n, { starts: arrivals(w.def, w.st, n), keys: w.st.keys, solved: w.st.solved.includes(w.st.room) }) : newRoom(lv, n);
  // bots follow the person playing (in a dungeon, between the things to do)
  const lead = Math.max(0, M.slots.findIndex(s => s.kind === "you"));
  M.bots = M.slots.map((s, i) => s.kind === "bot" ? new Bot(i, SKILLS[s.skill], M.seed + i * 7919, lead) : null);
  M.countS = count;
  M.acc = 0; M.buffered = 0; M.pickedAt.clear();
  M.anims = M.slots.map(() => null);
  M.diedAt = M.slots.map(() => -9); M.spawnAt = M.slots.map(() => -9);
  M.inputs = new Map(); M.snaps = new Map([[0, cloneRoom(M.room)]]); M.final = null; M.reward = 0;
  setPhase("count");
}

/** out of the room for the lobby, the levels or the menu: the next start pays again */
export function leaveMatch(){ M.active = false; M.room = null; M.net = null; M.paidFor = null; M.wing = null; }

/** online, the host: a player left mid-room, so a bot plays their pair from now on */
export function takeOver(pair: number, skill: SkillId = "normal"){
  if (!M.active || !M.net || !M.host || M.bots[pair] || pair === M.you) return;
  M.bots[pair] = new Bot(pair, SKILLS[skill], M.seed + pair * 7919 + 1);
  M.slots[pair] = { ...M.slots[pair], kind: "bot", skill };
}

function setPhase(p: Phase){ M.phase = p; M.phaseAt = M.now; }

/** the local player pressed a boot's button */
export function matchInput(who: Boot){
  const r = M.room;
  if (!M.active || (M.phase !== "play" && !(M.net && M.phase === "paused")) || !r || r.status !== "play" || M.you < 0) return;
  if (canPressPair(r, M.you)) press(M.you, who);
  else if (r.pairs[M.you].alive) M.buffered = who === 0 ? 1 : 2;
}

/** a press on this phone (yours, or a bot's): played now, and online sent to the others */
function press(i: number, who: Boot){
  if (!M.net) { doPress(i, who); return; }
  const tick = M.room!.tick;
  if (addInput(tick, i, who)) M.net.press(tick, i, who);
}

/** online: a press from another phone */
export function remotePress(tick: number, pair: number, who: Boot){
  if (!M.active || !M.net || !M.room || pair === M.you || pair < 0 || pair >= M.slots.length) return;
  addInput(tick, pair, who);
}

/** record a press for a tick and play it: now if it's this tick's newest, else by rolling back.
 *  false if that pair already pressed in that tick */
function addInput(tick: number, pair: number, who: Boot): boolean {
  const r = M.room!;
  let at = M.inputs.get(tick);
  if (at?.has(pair)) return false;
  if (!at) M.inputs.set(tick, at = new Map());
  at.set(pair, who);
  if (tick > r.tick) return true;                          // early: played when that tick comes
  const later = [...at.keys()].some(p => p > pair);
  if (tick === r.tick && !later) { doPress(pair, who); return true; }
  rollback(tick);
  return true;
}

/** play the room again from a past tick with every press known now; effects for what changed */
function rollback(from: number){
  const old = M.room!, to = old.tick;
  let t = Math.max(from, to - ROLLBACK + 1);
  while (!M.snaps.has(t) && t < to) t++;
  const snap = M.snaps.get(t); if (!snap) return;
  const r = cloneRoom(snap);
  for (;;) {
    for (const [p, b] of [...(M.inputs.get(t) ?? [])].sort((a, b) => a[0] - b[0])) pressPair(r, p, b);
    if (t >= to || r.status !== "play") break;
    advanceRoom(r); t++;
    M.snaps.set(t, cloneRoom(r));
  }
  // what the replay changed, as effects: moved pairs swing, new falls break, new pickups spark
  r.pairs.forEach((p, i) => {
    const o = old.pairs[i];
    if (o.alive && !p.alive) { M.diedAt[i] = M.now; M.anims[i] = null; if (i === M.you) M.buffered = 0; sfx("die"); }
    else if (p.alive && p.last && (p.boots[0].x !== o.boots[0].x || p.boots[0].y !== o.boots[0].y || p.boots[1].x !== o.boots[1].x || p.boots[1].y !== o.boots[1].y)) {
      const who = p.last.boot, moved = p.boots[who];
      M.anims[i] = { t0: M.now, idx: who, pivot: { ...p.boots[1 - who] }, from: { ...o.boots[who] }, to: { ...moved }, back: p.last.result === "back" };
    }
    if (!o.alive && p.alive) M.spawnAt[i] = M.now;
  });
  if (r.got > old.got) { r.taken.forEach((tk, i) => { if (tk && !M.pickedAt.has(i)) M.pickedAt.set(i, M.now); }); sfx("pick", r.got); }
  M.room = r;
  ended();
}

/** a copy of the room to roll back to (the level itself is shared, it never changes) */
function cloneRoom(r: Room): Room {
  return {
    ...r, taken: r.taken.slice(), keys: r.keys.slice(), gems: r.gems.slice(), plateOn: r.plateOn.slice(), plateAt: r.plateAt.slice(),
    pairs: r.pairs.map(p => ({
      ...p, boots: [{ ...p.boots[0] }, { ...p.boots[1] }], last: p.last && { ...p.last },
      diedAt: p.diedAt && [{ ...p.diedAt[0] }, { ...p.diedAt[1] }],
    })),
  };
}

function doPress(i: number, who: Boot){
  const r = M.room!, p = r.pairs[i];
  const pivot = { ...p.boots[1 - who] }, from = { ...p.boots[who] };
  track(() => pressPair(r, i, who));
  if (p.lastMoveTick !== r.tick) return;
  const back = p.last?.result === "back";
  M.anims[i] = { t0: M.now, idx: who, pivot, from, to: { ...p.boots[who] }, back };
  if (i === M.you) sfx(back ? "bump" : who ? "stepR" : "stepL");     // only your own steps click
}

/** run a change to the room and turn what it did into effects and sounds */
function track(change: () => void){
  const r = M.room!, got = r.got, alive = r.pairs.map(p => p.alive), keys = r.keys.length, gems = r.gems.filter(Boolean).length;
  change();
  if (M.wing) {
    // the Dungeon: a key or a gem the team just found
    if (r.keys.length > keys) { sfx("bonus"); M.onWingNote?.({ kind: "key", id: r.keys[r.keys.length - 1] }); }
    const g = r.gems.filter(Boolean).length;
    if (g > gems) { sfx("coin"); M.onWingNote?.({ kind: "gem", found: M.wing.st.gems.length + g, of: M.wing.def.rooms.reduce((n, x) => n + (x.gems?.length || 0), 0) }); }
  }
  if (r.got > got) {
    r.taken.forEach((t, i) => { if (t && !M.pickedAt.has(i)) M.pickedAt.set(i, M.now); });
    sfx("pick", r.got);
  }
  r.pairs.forEach((p, i) => {
    if (alive[i] && !p.alive) { M.diedAt[i] = M.now; M.anims[i] = null; if (i === M.you) M.buffered = 0; sfx("die"); }
    if (!alive[i] && p.alive) M.spawnAt[i] = M.now;
  });
  ended();
}

/** the room just ended: show it, keep a win, and (host, online) tell everyone */
function ended(){
  const r = M.room!;
  if (r.status === "play" || (M.phase !== "play" && M.phase !== "paused")) return;
  if (M.wing) { wingRoomEnded(); return; }
  setPhase("over");
  if (r.status === "won") { sfx("win"); recordWin(); }
  if (M.net && M.host) M.net.over?.(r);
}

/** online, a guest: the host's room ended; this is the result everyone shows */
export function hostOver(f: Final){
  if (!M.active || !M.net || M.host) return;
  M.final = f;
  if (M.phase !== "over") { setPhase("over"); if (f.status === "won") { sfx("win"); recordWin(); } }
}

/** every bot's decision for the current tick (online, only the host runs bots) */
function botsTurn(){
  const r = M.room!;
  M.bots.forEach((b, i) => {
    if (!b || r.status !== "play") return;
    const a = b.act(M.room!, M.bots);
    if (a) press(i, a === 1 ? 0 : 1);
  });
}

/** online: one tick forward, with any presses that already came for it */
function stepOnline(){
  const r = M.room!;
  const beat = Math.floor(r.tick / r.lv.beat);
  track(() => advanceRoom(r));
  M.snaps.set(r.tick, cloneRoom(r));
  M.snaps.delete(r.tick - ROLLBACK);
  M.inputs.delete(r.tick - ROLLBACK - 8);
  if (r.status !== "play") return;
  if (Math.floor(r.tick / r.lv.beat) !== beat) sfx("beat", beat + 1);
  const early = M.inputs.get(r.tick);
  if (early) for (const [p, b] of [...early].sort((a, b) => a[0] - b[0])) doPress(p, b);
  if (M.host) botsTurn();
  if (M.buffered && canPressPair(M.room!, M.you)) { const b = M.buffered; M.buffered = 0; press(M.you, b === 1 ? 0 : 1); }
}

/** online: follow the shared clock. The countdown ends at tick 0; nobody can pause time */
function updateOnline(){
  const r = M.room!, ms = M.net!.now() - M.startAt;
  if (M.phase === "count" || (M.phase === "paused" && r.tick === 0 && ms < 0)) {
    // the countdown shows how long until the shared start
    M.phaseAt = M.now - (COUNTDOWN_S + Math.min(0, ms / 1000));
    if (ms < 0) return;
    setPhase("play"); sfx("beat", 0);
    if (M.host) botsTurn();
  }
  if (M.phase === "over") {
    // a guest waits a little for the host's word before the results
    const wait = M.host || M.final ? OVER_S : OVER_S + 1.5;
    if (M.onOver && M.now - M.phaseAt > wait) { const f = M.onOver; M.active = false; f(); }
    return;
  }
  const target = Math.floor(ms / TICK_MS);
  let n = 0;
  while (M.room!.tick < target && n++ < 400 && M.room!.status === "play") stepOnline();
  M.acc = Math.max(0, Math.min(TICK_MS, ms - M.room!.tick * TICK_MS));
}

/** advance real time; called every frame with seconds elapsed */
export function updateMatch(dt: number){
  M.now += dt;
  const r = M.room;
  if (!M.active || !r) return;
  if (M.net) { updateOnline(); return; }
  if (M.phase === "count") {
    if (M.now - M.phaseAt >= M.countS) { setPhase("play"); sfx("beat", 0); botsTurn(); }
    return;
  }
  // the Dungeon: through a door, the next room comes in; after a wipe, the room starts over
  if (M.wing && M.phase === "play" && r.status !== "play") {
    if (r.status === "won" && M.now - M.endAt > 0.12) enterWingRoom();
    else if (r.status === "lost" && M.now - M.endAt > 0.9) restartMatch(1.5);
    return;
  }
  if (M.phase === "over") {
    if (M.onOver && M.now - M.phaseAt > OVER_S) { const f = M.onOver; M.active = false; f(); }
    return;
  }
  if (M.phase !== "play") return;
  M.acc += dt * 1000;
  let n = 0;
  while (M.acc >= TICK_MS && n++ < 8 && r.status === "play") {
    M.acc -= TICK_MS;
    const beat = Math.floor(r.tick / r.lv.beat);
    track(() => advanceRoom(r));
    if (r.status !== "play") break;
    if (Math.floor(r.tick / r.lv.beat) !== beat) sfx("beat", beat + 1);
    botsTurn();
    if (M.buffered && canPressPair(r, M.you)) { const b = M.buffered; M.buffered = 0; doPress(M.you, b === 1 ? 0 : 1); }
  }
}

/** game time in fractional ticks, for smooth drawing */
export function matchTickF(): number {
  const r = M.room; if (!r) return 0;
  return r.tick + ((M.phase === "play" || (M.net && M.phase === "paused")) && r.status === "play" ? M.acc / TICK_MS : 0);
}

/** online the room never stops for one player: the pause menu just covers the board */
export function pauseMatch(){ if (M.active && !M.net && (M.phase === "play" || M.phase === "count")) setPhase("paused"); }
/** resuming always counts in again, so nobody is caught mid-step */
export function resumeMatch(){ if (M.active && !M.net && M.phase === "paused") setPhase("count"); }

/** the team's best clear of a room, per player count */
export const bestKey = (id: string, players: number) => `${id}/${players}`;
function recordWin(){
  // the win pays (if this player paid to play it) and uses the entry up
  const def = M.def!;
  M.reward = M.paidFor === def.id ? roomRewardNow(def) : 0;
  earn(M.reward);
  M.paidFor = null;
  const k = bestKey(def.id, M.slots.length), t = M.room!.tick;
  save.roomBest = save.roomBest || {};
  if (!save.roomBest[k] || t < save.roomBest[k]) { save.roomBest[k] = t; writeSave(); }
}

// ---- the Dungeon with a team (game/wing.ts, docs/dungeon-design.md) ---------------------------
// The same wing as solo, with 2-4 pairs. The first pair through an open door takes the team to
// the next room; a wipe (the room's lives gone) starts the room over from its door, after a
// short count in. The wing is saved at every door, shared with solo play. On this phone only for
// now: you and bots.

/** play a wing with the team: where it was left, or from its start (`fresh`) */
export function startWingMatch(def: WingDef, slots: Slot[], fresh = false){
  M.net = null; M.host = true;
  const kept = save.wings?.[def.id];
  const st = !fresh && kept && !kept.cleared ? kept : newWing(def);
  M.wing = { def, st, hits: 0, slide: null };
  M.slots = slots.filter(s => s.kind !== "open");
  M.you = M.slots.findIndex(s => s.kind === "you");
  M.seed = (Math.random() * 2 ** 31) | 0;
  M.active = true; M.paidFor = null;
  keepWing();
  enterWingRoom(true);
}

/** the room the team is in: from its door, sliding in from the way the team came */
function enterWingRoom(first = false){
  const w = M.wing!, prev = M.room, n = M.slots.length;
  if (!first && prev && prev.exit >= 0) {
    const d = prev.lv.doors[prev.exit];
    w.slide = { t0: M.now, dx: d.x === 0 ? -1 : d.x === prev.lv.w - 1 ? 1 : 0, dy: d.y === 0 ? -1 : d.y === prev.lv.h - 1 ? 1 : 0 };
  } else w.slide = null;
  const def = roomOf(w.def, w.st.room);
  M.def = def; M.lv = parseLevel(forPlayers(def, n));
  restartMatch();
  // through a door the team plays on at once; only the wing's first room counts in
  if (!first) setPhase("play");
  M.onWingNote?.({ kind: "room" });
}

/** the room ended: through a door (on to the next, or the wing's end), or a wipe */
function wingRoomEnded(){
  const w = M.wing!, r = M.room!;
  M.endAt = M.now;
  if (r.status === "lost") {
    w.st = keepFinds(w.st, r); w.hits++;
    keepWing();
    sfx("die");
    return;
  }
  w.st = leaveRoom(w.st, r);
  if (w.st.cleared) {
    save.wingsDone = save.wingsDone || {};
    const was = save.wingsDone[w.def.id];
    save.wingsDone[w.def.id] = { hits: Math.min(was?.hits ?? Infinity, w.hits), gems: [...new Set([...(was?.gems || []), ...w.st.gems])] };
    if (save.wings) delete save.wings[w.def.id];
    writeSave();
    setPhase("over");
    sfx("win");
    return;
  }
  keepWing();
  sfx("bonus");
}

function keepWing(){
  const w = M.wing; if (!w || w.st.cleared) return;
  save.wings = save.wings || {};
  save.wings[w.def.id] = w.st;
  writeSave();
}
