# Top Top

A landscape mobile puzzle game: a pair of boots that pivot around each other, on a neon grid
with timed hazards. TypeScript + Vite, 2D canvas, no engine; Android through Capacitor; Supabase
for friends and co-op. Made by Vlad (Playcebo Games).

## Working here

- Start from the branch with the newest commit; `main` can be behind. Work on a branch;
  merging to `main` is Vlad's call.
- `npm run check` (types and tests; `npm run check quick` while working). When Vlad wants it on
  the phone, `npm run ship "message"` checks, commits, pushes and waits until Top Top Dev has the
  build. Every push to any branch replaces the one dev page.
- Every design change updates its file in `docs/design/`.

## Reading cheaply

Search first, then read the part you need. These are big: `src/i18n/*.ts` (use
`npm run -s strings`), `src/levels/*.ts` (generated data), `tools/lab/lab.ts`,
`package-lock.json`. The Project's `claude/game-design.md` is a copy of `docs/design/` that may
lag behind: with the repo at hand, read one file here instead.

| Working on | Code | In `docs/design/` |
|---|---|---|
| Movement, ticks, winning | `src/game/rules.ts` | `rules.md` |
| Danger and safe tiles | `src/game/hazards.ts` | `hazards.md` |
| The live solo game | `src/game/session.ts` | `rules.md` |
| Co-op rules, live rooms, bots | `src/game/room.ts`, `match.ts`, `bot.ts` | `rooms.md` |
| Dungeon | `src/game/wing.ts`, `doors.ts`, `src/levels/wings/`, `src/ui/dungeon.ts` | `dungeon.md` |
| First launch | `src/ui/intro.ts`, `src/levels/wings/first.ts` | `menu.md` |
| Drawing the board / the menus' pictures | `src/render/draw.ts` / `menu-art.ts` | `look.md` |
| A screen | `src/ui/<screen>.ts`, `src/ui/styles/<screen>.css`, `index.html` | `menu.md` |
| Sound | `src/audio/` | `sound.md` |
| Accounts, friends, online rooms | `src/net/` | `online.md` |

## Rules that are easy to break

- The rules in `game/`, `core/` and `levels/` are pure: no DOM, no clock, no `Math.random`.
  The solver, the bots and every phone in an online room must get the same answer.
- Green means safe or go, red means danger, everywhere; nothing else may use them (`render/theme.ts`).
- Every text a player reads goes through `t()` and exists in five languages. Dev tools are English only.
- Nothing may reach the player for the first 2 seconds of a level.
- A steady glow is stamped, never drawn with `shadowBlur` each frame (`render/sprites.ts`).
- `backend()` only works once signed in; `openBackend()` loads the library.
- The test bots (codes TEST22 / 33 / 44) must go before release.

## Skills

In `.claude/skills/<name>/SKILL.md`; read one when its job comes up: `ship` (check, push,
deploy failures), `screens` (screenshots, mockups, audit), `strings` (translations), `levels`
(making and proving levels and rooms), `backend` (Supabase), `speed` (frame cost).
