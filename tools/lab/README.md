# Top Top Lab

A level workshop that lives beside the game, not in it. Nothing in `src/` imports it and the
game's build doesn't include it: it is built on its own into one HTML page and opened as a
Claude artifact, so levels can be tuned without a phone build.

It bundles the game's own rules (`src/game/rules.ts`, `hazards.ts`, `solver.ts`,
`src/levels/parse.ts`), so whatever happens on its board happens in the game.

```
npm run lab        # -> dist-lab/top-top-lab.html (git-ignored)
```

The published artifact is **Top Top Lab**, slug `10af1a40-0ecf-4d9a-bfde-6b5d17fcf503`:
republish the built file to that slug so the link stays the same.

## Two rooms

- **Events**: the library. One built-in per mechanic, with its direction or shape as a setting:
  danger (`wave`, `pulse`, `rings`, `cross`, `spiral`, `beam`, `checker`, `lines`, `rain`,
  `bombs`, `sentry`) and safe (`safe`: green tiles no sweep can hurt). Your own events are a
  built-in with settings, saved by name: `slowRain = rain every=5 density=0.15`.
- **Levels**: the levels for the game, each a list of library events. The solver checks each
  one at a press every 250 / 375 / 500 ms; **Export all for the game** writes
  `export const LAB_LEVELS: LevelDef[]` with a proof for every level it can survive.

## Text formats

A level (Levels → Script), also how levels are passed around in chats:

```
name Shelter
id lab1
board 9x6 beat 4 survive 40
rings every=8
safe x=4 y=2 start=3 every=8
~rain start=12          # ~ = switched off, # = a note
```

The library (Events → Library as text): `name = base key=value …   # note`.
A choice is written as its word (`dir=left`, `path=loop`, `shape=lines`).

The lab keeps its data in the browser (localStorage); **Backup** copies everything as text.

## Files

- `library.ts`: the built-in kinds, their settings and how they become `SweepDef` /
  `SentryDef` / `SafeDef`. Add a mechanic here (and in `src/game/hazards.ts` if it is new to the
  rules).
- `script.ts`: the text formats and turning a lab level into a `LevelDef`.
- `lab.ts`: the page: board, timeline, panels, solver checks, export, backup.
- `index.html`: the page's markup and styles; `build.mjs` bundles `lab.ts` into it.
