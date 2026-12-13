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
- **Levels**: the levels for the game, grouped by mode, each a list of library events. The
  modes are the game's own, with the game's rules: **Destination** (reach the goal),
  **Collect All** (every light, any order), **Sequence** (numbered lights in order; the wrong one
  is a fall) and **Survival** (stay alive for `survive` beats). The goal, lights and start are
  placed by clicking the board with a tool (Start / Goal / Light / Erase). Outside Survival there
  is no clock, so `survive` is how far the timeline and the solver look. The solver checks each
  level at a press every 250 / 375 / 500 ms; **Export all for the game** writes one
  `LAB_<MODE>: LevelDef[]` list per mode, with a proof for every level it can clear.

## Text formats

A level (Levels → Script), also how levels are passed around in chats:

```
name Shelter
id lab1
mode survival           # destination, collect, sequence or survival
board 9x6 beat 4 survive 40
# goal 4,0              (destination)   lights 1,1 6,2 3,4   (collect / sequence, in order)
rings every=8
safe x=4 y=2 start=3 every=8
~rain start=12          # ~ = switched off, # = a note
```

The library (Events → Library as text): `name = base key=value …   # note`.
A choice is written as its word (`dir=left`, `path=loop`, `shape=lines`).

The lab keeps its data in the browser (localStorage); **Backup** copies everything as text.

## Packs and checking a curve

`packs/` holds level packs in the Backup text format; they are built into the lab and offered
under **Import levels…** (`packs/survival.txt`: the 30 Survival levels). To tune a pack:

```
npx vite-node tools/lab/check-pack.ts tools/lab/packs/survival.txt
npx vite-node tools/lab/try-variants.ts tools/lab/packs/survival.txt "Level name" "old line" "variant" …
```

`check-pack` prints, per level, whether the solver beats it at 500 / 375 / 250 ms, the presses it
needs and its **room** (`room.ts`): how many ways through there are at the narrowest moment at
375 ms. Room is the best single number for how hard a level feels; a curve is a falling room
with breathers.

## Files

- `library.ts`: the built-in kinds, their settings and how they become `SweepDef` /
  `SentryDef` / `SafeDef`. Add a mechanic here (and in `src/game/hazards.ts` if it is new to the
  rules).
- `script.ts`: the text formats and turning a lab level into a `LevelDef`.
- `lab.ts`: the page: board, timeline, panels, solver checks, export, backup.
- `index.html`: the page's markup and styles; `build.mjs` bundles `lab.ts` (and the packs) into it.
- `check-pack.ts`, `try-variants.ts`, `room.ts`: measuring and tuning packs from the command line.
