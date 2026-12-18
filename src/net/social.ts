import { backend } from "./backend";
import { A } from "./account";

// ---------------------------------------------------------------------------
// SOCIAL — best clears and friends' activity (supabase/migrations/..._friends_social.sql).
//   - every clear of a room is sent with the group's players (alone: just you); the database
//     keeps each group's best, and friends_best() gives the best three among groups with you or
//     a friend in them, for the room card
//   - a first clear of a room, a boss, a mode unlocked and a wing cleared are posted as activity;
//     friends_activity() gives your friends' last two weeks, for the Friends tab
// Nothing waits on these: offline they are skipped, and the game plays on.
// ---------------------------------------------------------------------------
export type ActKind = "clear" | "boss" | "unlock" | "wing";
export interface Act { player: string; name: string; kind: ActKind; data: Record<string, unknown>; at: string }
export interface Best { names: string[]; players: string[]; ticks: number; mine: boolean }

const on = () => A.status === "online" && !!A.profile;
const warn = (e: unknown) => { if (e) console.warn("[social]", e); };

/** a clear by a group (its players' ids, you among them) */
export function recordClear(room: string, players: string[], ticks: number){
  if (!on() || !players.length || players.some(p => !p)) return;
  backend().rpc("record_clear", { p_room: room, p_size: players.length, p_ticks: ticks, p_players: players }).then(({ error }) => warn(error));
  bests.delete(`${room}/${players.length}`);
}

/** something your friends see in their Activity */
export function postActivity(kind: ActKind, data: Record<string, unknown>){
  if (!on()) return;
  backend().rpc("post_activity", { p_kind: kind, p_data: data }).then(({ error }) => warn(error));
}

/** the best three groups on a room at a size, with you or a friend in them; cached for a minute */
const bests = new Map<string, { at: number; list: Best[] }>();
export async function friendsBest(room: string, size: number): Promise<Best[]> {
  const k = `${room}/${size}`, c = bests.get(k);
  if (c && Date.now() - c.at < 60_000) return c.list;
  if (!on()) return [];
  const { data, error } = await backend().rpc("friends_best", { p_room: room, p_size: size });
  if (error) { warn(error); return c?.list ?? []; }
  const list = (data as Best[]) ?? [];
  bests.set(k, { at: Date.now(), list });
  return list;
}
/** what's known already, without asking (null: not asked yet) */
export const bestNow = (room: string, size: number): Best[] | null => bests.get(`${room}/${size}`)?.list ?? null;

/** your friends' activity, newest first */
export async function friendsActivity(): Promise<Act[] | null> {
  if (!on()) return null;
  const { data, error } = await backend().rpc("friends_activity");
  if (error) { warn(error); return null; }
  return data as Act[];
}
