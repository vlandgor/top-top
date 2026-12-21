# Access

## Economy and access

**No in-game currency** (decided Dec 2026: an entry fee scares players off, and in a hard game a
fee lands at the moment of failure). Playing is free, as often as you like; progress is rooms
cleared and boots earned (medals to come); the only purchases are **one-time unlocks** of paid content,
with real money. `src/game/economy.ts` holds which modes are free; `src/storage/wallet.ts` the
modes a player owns.

### Access

- **Free:** Destination, Collect All, Sequence. **Paid** (a one-time unlock each): Survival and
  Waves; later, Dungeon wings too, some free and some paid. A room in a paid mode plays for a
  group when its leader owns the mode; friends don't need to.
- A locked mode shows a gold lock in the modes lists; its rooms screen has the Unlock button.
- **Until in-app purchases** Unlock is a placeholder: free in the dev build (Top Top Dev and
  `npm run dev`), *coming soon* everywhere else. What was bought survives Reset progress (in the
  dev build it doesn't).
- Rooms open in order (a clear, alone or in a group, opens the next).
- **Dev build: Settings → Your save → Unlock everything.** A switch that opens every mode and
  room. It only changes what is open, never the save: switched off, the real progress shows
  again (anything cleared meanwhile still counts). Not shown outside the dev build and `npm run dev`.
- **Reset progress** takes two taps (the first arms it for 4 s) and clears rooms, best times,
  attempts, group bests, today's Endless run, the streak and the boots earned. Settings, the boots you wear and the Unlock
  everything switch stay; bought modes stay too, except in the dev build.
- The room card shows **your best time** on the room (alone, or for your group's size).

### Endless: the daily run

A relaxed way to play, and a score to beat (`src/game/endless.ts`, `src/levels/endless.ts`).

- **One free run a day**, on **the same board for everyone** that day: the board is made from
  the date (the phone's own calendar day, so a new run opens at local midnight). Starting the
  run uses the day up: a hit ends it, leaving ends it, and it can't be restarted.
- The gold pill under the Play tab's middle: *Free · 8h left* while today's run is open; once
  played it says when the next opens (*Back in 13h 41m*), and tapping it shows today's score.
- **The board**, 9×6 at 100 bpm: one sentry walks a ring around the middle from the start; then
  sweeps join one by one. For the first minute or so one thing happens at a time (a front at
  10 s, then a front or a pulse every 11 s, never both); a waterfall joins at 1:12, a second,
  faster front at 2:00 and a faster pulse at 2:45, and they start to overlap. Gaps are wide and
  move only a little each pass. Nothing reaches the start for 8 s.
- **1 point per step** that lands a boot on a tile it hasn't stood on in its last 8 steps, so
  turning in place scores nothing. Each scoring step floats a gold *+1*.
- **Gold ×10 tile:** 8–16 beats after the last one, a safe tile 2–4 steps from the pair lights
  up for 8 beats (blinking at the end); a step onto it scores 10.
- The score is kept as it goes. A hit ends the run: *Run over* with the points, *New best* or
  the best run, the time, the presses and when the next run opens, then Menu. The dev build
  also offers *Play again (dev build)*, which replays the day's board, for testing.
- Plays Waves' floating track. The first run shows a tip.
- Measured: walking scores about 70 points a minute at a press every 0.75 s and 150 at a press
  every 0.375 s, before ×10 tiles. Bots last a median of about 2 minutes (Pro), 1:45
  (Regular), 1:20 (Rookie).
- Days in a row earn Camo (see Customize: boots). To come: today's scores among friends.

### Still to decide

- Prices of the paid modes and wings, and a full-game bundle; in-app purchases (Play Billing)
  with ownership on the server, which needs proper sign-in (Google / Apple) first.
- Leaderboards per room and wing (fastest time, fewest presses, per group size; friends first,
  then global, with clears verified by replaying their presses on the server).
