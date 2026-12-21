import type { RealtimeChannel } from "@supabase/supabase-js";
import { backend } from "./backend";
import { A, onAccount } from "./account";
import type { Mode } from "../core/types";
import { save, writeSave } from "../storage/save";

// ---------------------------------------------------------------------------
// FRIENDS — your friends and friend requests, and who of them is online.
//
// The list lives in the database (friend_links) and every change goes through its functions
// (add_friend, answer_friend, remove_friend), which check who is asking. Who is online comes
// from one Realtime presence channel: every player in the game tracks what they are doing
// (menus, solo, a co-op room) and sees everyone else's. The same channel carries direct
// messages to one player: after a change a player "pokes" the other so their list reloads at
// once, and invites to play go the same way (party.ts).
// ---------------------------------------------------------------------------
export type FriendKind = "friend" | "incoming" | "outgoing";
export interface Friend {
  id: string; name: string; kind: FriendKind; since: string; lastSeen: string;
  /** a test bot (codes TEST22 / 33 / 44): always online, joins your lobby when invited */
  botSkill?: "easy" | "normal" | "hard" | null;
}
/** what a player is doing, as their game tells everyone online */
export type Activity = "menus" | "solo" | "room";
/**
 * What a player's game tells everyone online, every couple of seconds while it changes:
 * `a` what they're doing; the room they're in (`m` its mode, `r` its number) or the Dungeon wing
 * (`w`); `s` the skin they wear; their group: `p` its party, `l` its leader, `g` how many are in it;
 * `c` rooms cleared per mode, in MODES order (for a friend's card)
 */
export interface Presence { a: Activity; m?: Mode; r?: number; w?: string; s?: string; p?: string; l?: string; g?: number; c?: number[] }
export type AddResult = "sent" | "accepted" | "already" | "pending" | "not_found" | "self" | "limit" | "error";

export const F = {
  list: [] as Friend[],
  loaded: false,
  /** who is online now, and what they are doing, by player id */
  online: new Map<string, Presence>(),
};

const listeners = new Set<() => void>();
/** called whenever the list or who is online changes; returns an unsubscribe */
export function onFriends(fn: () => void){ listeners.add(fn); return () => listeners.delete(fn); }
function changed(){ for (const fn of listeners) fn(); }

/** the list in the order the Friends tab shows it */
export function groupFriends(list: Friend[], online: Map<string, unknown>){
  const byName = (a: Friend, b: Friend) => a.name.localeCompare(b.name);
  const friends = list.filter(f => f.kind === "friend");
  const isOn = (f: Friend) => online.has(f.id) || !!f.botSkill;
  return {
    incoming: list.filter(f => f.kind === "incoming").sort((a, b) => b.since.localeCompare(a.since)),
    online: friends.filter(isOn).sort(byName),
    // offline: the most recently seen first
    offline: friends.filter(f => !isOn(f)).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)),
    outgoing: list.filter(f => f.kind === "outgoing").sort(byName),
  };
}

/** friends online now, test bots included */
export const isOnline = (f: Friend) => F.online.has(f.id) || !!f.botSkill;

/** requests waiting for you: the badge on the Friends tab */
export const incomingCount = () => F.list.filter(f => f.kind === "incoming").length;

// ---- the list ------------------------------------------------------------------------------
export async function loadFriends(){
  if (!A.profile) return;
  const { data, error } = await backend().rpc("my_friends");
  if (error) { console.warn("[friends]", error); return; }
  F.list = (data as { id: string; name: string; kind: FriendKind; since: string; last_seen: string; bot_skill?: Friend["botSkill"] }[])
    .map(r => ({ id: r.id, name: r.name, kind: r.kind, since: r.since, lastSeen: r.last_seen, botSkill: r.bot_skill ?? null }));
  F.loaded = true;
  changed();
}

/** add a friend by their code; asks them, or accepts if they already asked you */
export async function addFriend(code: string): Promise<{ result: AddResult; name?: string }> {
  if (!A.profile) return { result: "error" };
  const { data, error } = await backend().rpc("add_friend", { p_code: code });
  if (error) { console.warn("[friends]", error); return { result: "error" }; }
  const r = data as { result: AddResult; id?: string; name?: string };
  if (r.id && (r.result === "sent" || r.result === "accepted")) { poke(r.id); await loadFriends(); }
  return r;
}

/** add someone you played with by their id (their code isn't known on this phone): as addFriend */
export async function addFriendById(id: string): Promise<{ result: AddResult; name?: string }> {
  if (!A.profile) return { result: "error" };
  const { data, error } = await backend().rpc("add_friend_id", { p_id: id });
  if (error) { console.warn("[friends]", error); return { result: "error" }; }
  const r = data as { result: AddResult; id?: string; name?: string };
  if (r.id && (r.result === "sent" || r.result === "accepted")) { poke(r.id); await loadFriends(); }
  return r;
}

export async function answerFriend(id: string, accept: boolean): Promise<boolean> {
  if (!A.profile) return false;
  const { error } = await backend().rpc("answer_friend", { p_from: id, p_accept: accept });
  if (error) { console.warn("[friends]", error); return false; }
  poke(id); await loadFriends();
  return true;
}

/** remove a friend, or cancel a request you sent */
export async function removeFriend(id: string): Promise<boolean> {
  if (!A.profile) return false;
  const { error } = await backend().rpc("remove_friend", { p_other: id });
  if (error) { console.warn("[friends]", error); return false; }
  poke(id); await loadFriends();
  return true;
}

// ---- who is online -------------------------------------------------------------------------
let channel: RealtimeChannel | null = null;
let presenceOf: () => Presence = () => ({ a: "menus" });
let tracked: string | null = null;
let visible = true;

// ---- direct messages: to one player, over the same channel (invites ride on this) ----------
type Direct = { to: string; from: string; ev: string; [k: string]: unknown };
const direct = new Map<string, Set<(m: Direct) => void>>();
/** listen for one kind of message sent to you */
export function onDirect(ev: string, fn: (m: Direct) => void){
  if (!direct.has(ev)) direct.set(ev, new Set());
  direct.get(ev)!.add(fn);
}
/** send a message to one player (if they're online, they get it) */
export function sendTo(to: string, ev: string, data: Record<string, unknown> = {}){
  if (!A.profile) return;
  channel?.send({ type: "broadcast", event: "direct", payload: { ...data, to, from: A.profile.id, ev } });
}

function poke(to: string){ sendTo(to, "poke"); }
onDirect("poke", () => loadFriends());

function join(){
  if (channel || !A.profile) return;
  const me = A.profile.id;
  channel = backend().channel("online", { config: { presence: { key: me } } });
  channel
    .on("presence", { event: "sync" }, () => {
      const state = channel!.presenceState<Presence>();
      F.online = new Map(Object.entries(state).filter(([id]) => id !== me)
        .map(([id, metas]) => [id, { ...(metas[0] ?? {}), a: metas[0]?.a ?? "menus" } as Presence]));
      // a friend's rooms cleared, kept for their card while they're offline
      let kept = false;
      for (const [id, pr] of F.online) if (pr.c && F.list.some(f => f.id === id)) { (save.fprog ||= {})[id] = pr.c; kept = true; }
      if (kept) writeSave();
      changed();
    })
    .on("broadcast", { event: "direct" }, ({ payload }) => {
      const m = payload as Direct;
      if (m?.to === me) for (const fn of direct.get(m.ev) ?? []) fn(m);
    })
    .subscribe(status => {
      if (status === "SUBSCRIBED") { tracked = null; syncPresence(); }
    });
}

/** tell everyone what you're doing; hidden apps go offline */
function syncPresence(){
  if (!channel) return;
  if (!visible) {
    if (tracked) { channel.untrack(); tracked = null; }
    return;
  }
  const pr = presenceOf(), key = JSON.stringify(pr);
  if (key !== tracked) { tracked = key; channel.track(pr); }
}

function seen(){ if (A.profile) backend().rpc("seen").then(({ error }) => { if (error) console.warn("[friends]", error); }); }

/** start at boot; `presence` tells what the game is showing (checked every couple of seconds) */
export function initFriends(presence: () => Presence){
  presenceOf = presence;
  onAccount(() => {
    if (A.status !== "online") return;
    join(); seen(); if (!F.loaded) loadFriends();
  });
  setInterval(syncPresence, 2000);
  document.addEventListener("visibilitychange", () => {
    visible = document.visibilityState === "visible";
    syncPresence();
    if (visible) loadFriends(); else seen();
  });
}
