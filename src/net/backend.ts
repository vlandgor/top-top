import type { SupabaseClient } from "@supabase/supabase-js";

// ---------------------------------------------------------------------------
// BACKEND — the one Supabase client: sign-in now, friends and online rooms next.
// The URL and publishable key are public by design (they ship in every web build); what a
// player may read or change is decided by row-level security in the database, not here.
// Tests and the level tools never touch it: it is only created on first use.
//
// The library is a third of the game's code, so it is loaded apart, after the first screen is up:
// signing in (account.ts) opens it, and everything else here runs once you are signed in.
// ---------------------------------------------------------------------------
const URL = "https://jfiaadoefsqgepaybbug.supabase.co";
const KEY = "sb_publishable_7dXMhULAQvDwaWrWdgDl9A_Hqsv5zgv";

let client: SupabaseClient | null = null;

/** load the library and make the client; rejects when it can't be loaded (offline in a browser) */
export async function openBackend(): Promise<SupabaseClient> {
  if (client) return client;
  const { createClient } = await import("@supabase/supabase-js");
  return client ??= createClient(URL, KEY, {
    auth: {
      storageKey: "topTop.auth",       // apart from the save, so Reset progress keeps the account
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,       // no sign-in redirects yet (Google / Apple come later)
    },
  });
}

/** the client, once signed in */
export function backend(): SupabaseClient {
  if (!client) throw new Error("backend() before openBackend()");
  return client;
}
