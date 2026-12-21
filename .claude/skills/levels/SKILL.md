---
name: levels
description: Make, change, solve or prove Top Top levels, co-op rooms and dungeon rooms. Use for any level design or hazard timing work.
---

# Levels

The format is `LevelDef` in `src/core/types.ts`; the thinking is in `docs/design/levels.md`,
`rooms.md` and `dungeon.md`. The level files are long: search for the id.

- `npm run solve d3 r2`: fewest presses and time. `npm run gen-levels waves`: build levels 21-30.
- `npm run gen-rooms survival`: co-op rooms, proven by bot teams. `npm run pick-rooms`,
  `npm run prove-rooms`: the single rooms and their proofs.
- After a **rules or hazard change**: `npm run reprove`, then `npm run check`.
- **Tuning timing** needs no phone build: use Top Top Lab (`tools/lab/README.md`), an artifact.
- Tests replay every proof and have bot teams clear every room for 2-4 players. Bots look 5 s
  ahead; raising `HORIZON` in `bot.ts` changes their play and costs phone time.
