import { backend, openBackend } from "./backend";

// ---------------------------------------------------------------------------
// ACCOUNT — who you are online. On first start the game signs in anonymously: a guest account
// tied to this phone, with a profile (a name and a friend code) made by the database. Later a
// Google / Apple / Play Games sign-in is linked to the same account, so nothing is lost.
//
// The game never waits for this: offline, it just plays on and tries again when the phone is
// back online or the app comes back to the front.
// ---------------------------------------------------------------------------
export interface Profile { id: string; name: string; code: string }
export type AccountStatus = "connecting" | "online" | "offline";

export const NAME_MIN = 2, NAME_MAX = 16;
/** the name the database gives every new player, until they pick one */
export const DEFAULT_NAME = "Player";

export const A = {
  status: "connecting" as AccountStatus,
  profile: null as Profile | null,
  /** a guest account (no Google / Apple linked yet) */
  guest: true,
  /** offline because the server refused the sign-in (it answered), not because it can't be reached */
  refused: false,
};

const listeners = new Set<() => void>();
/** called whenever the status or the profile changes; returns an unsubscribe */
export function onAccount(fn: () => void){ listeners.add(fn); return () => listeners.delete(fn); }
function changed(){ for (const fn of listeners) fn(); }

/** a name as the database will take it: trimmed, spaces squeezed, 2-16 characters; null if not */
export function cleanName(raw: string): string | null {
  const n = raw.replace(/\s+/g, " ").trim();
  return [...n].length >= NAME_MIN && [...n].length <= NAME_MAX ? n : null;
}

let busy: Promise<void> | null = null;

/** sign in (once per install) and load the profile; safe to call again at any time */
export function connect(): Promise<void> {
  busy ??= run().finally(() => { busy = null; });
  return busy;
}

async function run(){
  if (A.status !== "online") { A.status = "connecting"; changed(); }
  try {
    const auth = (await openBackend()).auth;
    let { data: { session } } = await auth.getSession();
    if (!session) {
      const { data, error } = await auth.signInAnonymously({ options: { data: { name: DEFAULT_NAME } } });
      if (error) throw error;
      session = data.session;
    }
    if (!session) throw new Error("no session");
    A.guest = session.user.is_anonymous ?? true;
    const { data, error } = await backend().from("profiles").select("id,name,code").eq("id", session.user.id).single();
    if (error) throw error;
    A.profile = data as Profile;
    A.status = "online"; A.refused = false;
  } catch (e) {
    console.warn("[account]", e);
    A.status = "offline";
    // an answer with a 4xx status: the server is there but turned the sign-in away
    const st = (e as { status?: number })?.status;
    A.refused = typeof st === "number" && st >= 400 && st < 500;
  }
  changed();
}

/** change your name; resolves false if it isn't a valid name or the change didn't go through */
export async function rename(raw: string): Promise<boolean> {
  const name = cleanName(raw);
  if (!name || !A.profile) return false;
  const { error } = await backend().from("profiles").update({ name }).eq("id", A.profile.id);
  if (error) { console.warn("[account]", error); return false; }
  A.profile = { ...A.profile, name };
  changed();
  return true;
}

/** start at boot: sign in now, and again whenever the phone comes back online */
export function initAccount(){
  connect();
  window.addEventListener("online", () => { if (A.status !== "online") connect(); });
}
