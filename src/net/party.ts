import type { RealtimeChannel } from "@supabase/supabase-js";
import type { SkillId } from "../game/bot";
import { backend } from "./backend";
import { A } from "./account";
import { onDirect, sendTo } from "./friends";

// ---------------------------------------------------------------------------
// PARTY — playing with friends, without a game server. The host's phone runs the team: it
// owns the lobby (who sits where, bots, the game) and, later, decides what all players share
// in a room (lights, lives). Supabase Realtime only carries messages between the phones, on
// one channel per party ("party:<id>").
//
//   invite:  the host sends a direct message ("invite") over the online channel (friends.ts).
//   join:    the guest joins the party channel; presence tells the host who is there, and the
//            host seats them and broadcasts the lobby ("lobby": every seat).
//   leave:   leaving the channel; the host frees the seat. If the host leaves, the party ends.
// ---------------------------------------------------------------------------

/** a seat as the host sends it; the host is always the first */
export type SeatWire =
  | { k: "player"; id: string; name: string }
  | { k: "invited"; id: string; name: string }
  | { k: "bot"; skill: SkillId; name?: string }
  | { k: "open" };

export interface Invite { party: string; host: string; name: string; at: number }
/** why a guest is back on their own */
export type PartyEnd = "hostLeft" | "removed" | "full" | "gone";

/** how long an invite stays open, on both phones */
export const INVITE_MS = 60_000;

/** how many pings to measure the clock with, and how often again while in a party */
const PINGS = 6, RESYNC_MS = 15_000;

export const P = {
  role: "none" as "none" | "host" | "guest",
  /** the party's id: the host's player id plus a random part */
  id: "",
  hostId: "",
  /** the lobby as the host last sent it (guests); the host's own lobby lives in room.ts */
  seats: [] as SeatWire[],
  /** who is on the party channel now, by player id */
  here: new Map<string, string>(),
  /** invites waiting for an answer (to you) */
  invites: [] as Invite[],
  /** friends asking to join your group, waiting for your answer (you lead it, or will) */
  asks: [] as { from: string; name: string; at: number }[],
  /** add to Date.now() for the host's clock (0 on the host); measured with pings */
  offset: 0,
};

/** the party's shared clock: the host's milliseconds */
export const netNow = () => Date.now() + P.offset;

const listeners = new Set<() => void>();
/** called whenever the party, the lobby or the invites change */
export function onParty(fn: () => void){ listeners.add(fn); return () => listeners.delete(fn); }
function changed(){ for (const fn of listeners) fn(); }

/** what the host does when players come and go (set by room.ts) */
let hostHooks = { arrived: (_id: string, _name: string) => {}, left: (_id: string) => {} };
export function onHosting(h: typeof hostHooks){ hostHooks = h; }
/** what a guest sees when the party ends for them (set by the invite bar) */
let ended: (why: PartyEnd) => void = () => {};
export function onPartyEnd(fn: typeof ended){ ended = fn; }

// ---- messages on the party channel: the game in a room (start, presses, the result) --------
type Msg = { ev: string; from: string; [k: string]: unknown };
const msgs = new Map<string, Set<(m: Msg) => void>>();
export function onPartyMsg(ev: string, fn: (m: Msg) => void){
  if (!msgs.has(ev)) msgs.set(ev, new Set());
  msgs.get(ev)!.add(fn);
}
/** send to everyone else in the party */
export function partySend(ev: string, data: Record<string, unknown> = {}){
  channel?.send({ type: "broadcast", event: "m", payload: { ...data, ev, from: A.profile?.id ?? "" } });
}

let channel: RealtimeChannel | null = null;
let best = Infinity, pingTimer = 0;
let goneTimer = 0;
/** a guest has had a seat in this party (until then a lobby without them is not a removal) */
let seated = false;

function open(id: string){
  const me = A.profile!;
  channel = backend().channel(`party:${id}`, { config: { presence: { key: me.id }, broadcast: { self: false } } });
  channel
    .on("presence", { event: "sync" }, () => {
      const state = channel!.presenceState<{ name: string }>();
      const before = P.here;
      P.here = new Map(Object.entries(state).map(([pid, metas]) => [pid, metas[0]?.name ?? "?"]));
      if (P.role === "host") {
        for (const [pid, name] of P.here) if (pid !== me.id && !before.has(pid)) hostHooks.arrived(pid, name);
        for (const pid of before.keys()) if (!P.here.has(pid)) hostHooks.left(pid);
      } else if (P.role === "guest") {
        if (P.here.has(P.hostId)) clearTimeout(goneTimer);
        else if (before.has(P.hostId)) end("hostLeft");
      }
      changed();
    })
    .on("broadcast", { event: "lobby" }, ({ payload }) => {
      if (P.role !== "guest") return;
      const { seats, full } = payload as { seats: SeatWire[]; full?: string };
      if (full === me.id) { end("full"); return; }
      const mine = seats.some(s => s.k === "player" && s.id === me.id);
      // a lobby without you: before you're seated it's just early; after, you were removed
      if (!mine) { if (seated) end("removed"); return; }
      seated = true;
      P.seats = seats;
      changed();
    })
    .on("broadcast", { event: "m" }, ({ payload }) => {
      const m = payload as Msg;
      for (const fn of msgs.get(m?.ev) ?? []) fn(m);
    })
    .subscribe(status => {
      if (status !== "SUBSCRIBED") return;
      channel?.track({ name: me.name });
      if (P.role === "guest") syncClock();
    });
}

/** a guest measures the host's clock: a few pings, keeping the one with the quickest answer */
function syncClock(){
  best = Infinity;
  let n = 0;
  const ping = () => { if (P.role !== "guest" || n++ >= PINGS) return; partySend("ping", { to: P.hostId, t0: Date.now() }); window.setTimeout(ping, 150); };
  ping();
  clearInterval(pingTimer);
  pingTimer = window.setInterval(() => { n = 0; ping(); }, RESYNC_MS);
}
onPartyMsg("ping", m => { if (P.role === "host" && m.to === A.profile?.id) partySend("pong", { to: m.from, t0: m.t0, th: Date.now() }); });
onPartyMsg("pong", m => {
  if (P.role !== "guest" || m.to !== A.profile?.id) return;
  const now = Date.now(), rtt = now - Number(m.t0);
  // the quickest round trip gives the truest offset; a bit of slack lets it follow drift
  if (rtt <= best + 20) { best = Math.min(best, rtt); P.offset = Number(m.th) + rtt / 2 - now; }
});

function close(){
  clearTimeout(goneTimer); clearInterval(pingTimer); P.offset = 0;
  channel?.unsubscribe();
  channel = null;
  P.role = "none"; P.id = ""; P.hostId = ""; P.seats = []; P.here = new Map(); seated = false;
}

function end(why: PartyEnd){ close(); changed(); ended(why); }

// ---- the host ------------------------------------------------------------------------------
/** start hosting (once): needed before the first invite */
export function host(){
  if (P.role === "host" || !A.profile) return;
  if (P.role === "guest") close();
  P.role = "host"; P.hostId = A.profile.id;
  P.id = `${A.profile.id.slice(0, 8)}-${Math.random().toString(36).slice(2, 10)}`;
  open(P.id);
  changed();
}

/** invite a friend into the party (hosting it if not yet) */
export function invite(friend: string){
  host();
  if (P.role !== "host") return;
  sendTo(friend, "invite", { party: P.id, name: A.profile!.name });
}
/** groups you asked to join, by leader: their invite is taken at once when it comes */
const asked = new Map<string, number>();
/** ask a group's leader to let you in: they get "Mira asks to join" and invite you if they agree */
export function askToJoin(leader: string){
  if (!A.profile) return;
  asked.set(leader, Date.now());
  sendTo(leader, "ask", { name: A.profile.name });
}
/** the leader answered an ask (Accept invites them; either way the ask goes) */
export function dropAsk(from: string){ P.asks = P.asks.filter(a => a.from !== from); changed(); }
/** called when an invite you asked for was taken at once: you're in their group */
let joinedFn: () => void = () => {};
export function onAskJoined(fn: () => void){ joinedFn = fn; }

/** take an invite back (their seat is freed by the caller) */
export function uninvite(friend: string){ if (P.role === "host") sendTo(friend, "uninvite", { party: P.id }); }

/** send the lobby to everyone; `full` names a player who asked to join but has no seat */
export function publishLobby(seats: SeatWire[], full?: string){
  if (P.role !== "host" || !channel) return;
  channel.send({ type: "broadcast", event: "lobby", payload: { seats, full } });
}

// ---- a guest -------------------------------------------------------------------------------
export function accept(inv: Invite){
  P.invites = P.invites.filter(i => i !== inv);
  if (!A.profile) return;
  close();
  P.role = "guest"; P.id = inv.party; P.hostId = inv.host;
  open(inv.party);
  // no host on the channel after a few seconds: the party is gone
  goneTimer = window.setTimeout(() => { if (P.role === "guest" && !P.here.has(P.hostId)) end("gone"); }, 6000);
  changed();
}

export function decline(inv: Invite){
  P.invites = P.invites.filter(i => i !== inv);
  sendTo(inv.host, "decline", { party: inv.party });
  changed();
}

/** leave the party: a guest goes back to playing alone; a host ends it for everyone */
export function leave(){
  if (P.role === "none") return;
  close();
  changed();
}

/** this player's own id, once signed in */
export const myId = () => A.profile?.id ?? "";

export function initParty(){
  onDirect("invite", m => {
    const party = String(m.party), name = String(m.name ?? "");
    if (P.role === "guest" && P.id === party) return;
    const inv = { party, host: m.from, name, at: Date.now() };
    // you asked this leader to let you in: no need to ask again, you join
    const at = asked.get(m.from);
    if (at && Date.now() - at < INVITE_MS) { asked.delete(m.from); accept(inv); joinedFn(); return; }
    P.invites = [...P.invites.filter(i => i.host !== m.from), inv];
    changed();
  });
  onDirect("ask", m => {
    P.asks = [...P.asks.filter(a => a.from !== m.from), { from: m.from, name: String(m.name ?? ""), at: Date.now() }];
    changed();
  });
  onDirect("uninvite", m => {
    const n = P.invites.length;
    P.invites = P.invites.filter(i => i.party !== m.party);
    if (P.invites.length !== n) changed();
  });
  onDirect("decline", m => { if (P.role === "host" && m.party === P.id) hostHooks.left(m.from); });
  // invites run out
  setInterval(() => {
    const n = P.invites.length + P.asks.length, now = Date.now();
    P.invites = P.invites.filter(i => now - i.at < INVITE_MS);
    P.asks = P.asks.filter(a => now - a.at < INVITE_MS);
    if (P.invites.length + P.asks.length !== n) changed();
  }, 2000);
}
