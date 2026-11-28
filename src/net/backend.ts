import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// ---------------------------------------------------------------------------
// BACKEND — the one Supabase client: sign-in now, friends and online rooms next.
// The URL and publishable key are public by design (they ship in every web build); what a
// player may read or change is decided by row-level security in the database, not here.
// Tests and the level tools never touch it: it is only created on first use.
// ---------------------------------------------------------------------------
const URL = "https://jfiaadoefsqgepaybbug.supabase.co";
const KEY = "sb_publishable_7dXMhULAQvDwaWrWdgDl9A_Hqsv5zgv";

let client: SupabaseClient | null = null;

export function backend(): SupabaseClient {
  client ??= createClient(URL, KEY, {
    auth: {
      storageKey: "topTop.auth",       // apart from the save, so Reset progress keeps the account
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,       // no sign-in redirects yet (Google / Apple come later)
    },
  });
  return client;
}
