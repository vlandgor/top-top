---
name: backend
description: The Top Top Supabase project: tables, functions, sign-in and online rooms. Use for friends, accounts, activity or multiplayer work.
---

# Backend

Supabase project `jfiaadoefsqgepaybbug`.

- Change the schema with `apply_migration`, then add the same SQL to `supabase/migrations/`,
  named with the version `list_migrations` shows. Every table has row-level security; run
  `get_advisors` after a change.
- Client code is `src/net/`: `backend.ts` (the client, loaded on sign-in), `account.ts`,
  `friends.ts`, `social.ts`, `party.ts`. Design: `docs/design/online.md`.
- No game server: the host's phone runs the room and Realtime only passes messages. The same
  presses must give the same room on every phone, so keep the rules pure.
- Sign-in switches are only in the Supabase dashboard. For sign-in errors, read the auth logs.
