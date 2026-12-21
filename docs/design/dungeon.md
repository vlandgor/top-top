# The Dungeon

## The Dungeon (prototype)

The plan for the game's main feature is in the project doc **dungeon-design.md**: a dungeon of
**wings**, each a few minutes of rooms joined by doors, the same for solo and teams. Build steps 1
and 3 (first half) are in: one wing, played alone or with a team of you and bots on this phone,
from **Settings → Developer → Dungeon** (and *Dungeon with your team*, using the lobby's team).

- **A room is an ordinary board** (`LevelDef`) with `doors`, and optionally `keys`, `gems` and a
  `kind` (path, trial, puzzle, secret, boss). Its mode sets the objective that opens the doors:
  survive, collect, …; a room with nothing to do (a `destination` room without a G) is open at once.
- **Doors** sit on the board's edge. Open: green with an arrow out (two for the way out of the
  wing). Shut until the objective is met: grey and barred. Locked: gold with a lock until its key
  is found. Stepping onto an open door leaves the room, and the next one slides in from that side.
- **Arriving** through a door, the boots stand at that door's `start`, facing into the room.
- **Every door is a checkpoint:** a hit starts the room over from where you came in. Keys and gems
  you picked up before the hit stay found. A room you've solved stays open if you pass back through it.
- **Keys** (gold) open locked doors anywhere in the wing. **Gems** (white) are the optional finds.
- **Plates** (round pads) hold a door open. Alone, the door stays open for the room's `hold` beats
  after you step off (a ring runs down around the plate); in a team, only while someone stands on
  it: one holds, another goes through. `src/game/doors.ts` has the door, key, gem and plate rules
  for a solo run and a team's room alike.
- **Saving:** the wing is kept at every door, so leaving and coming back goes on from the last door.
- **The end:** a door to `end` in the boss room. The results show the rooms seen, the gems found and the hits.
- **With a team** (2–4 pairs): the first pair through an open door takes everyone to the next room,
  where the pairs arrive side by side along the door's edge. The team shares the room's lives
  (as in co-op rooms, more for bigger teams); a pair that's hit comes back at the room's door,
  and when the lives run out the room starts over from its door after a short count-in.
  Progress is the same save as solo. On this phone only for now (bots); online is next.
- **Bots in the dungeon** do the room's objective first (lights, staying alive), then pick up any
  key in the room, hold a plate for you (the nearest bot), go through a plated door when you hold
  it, and otherwise follow you. They never step onto a door you didn't pick.

`src/game/wing.ts` holds the map logic (pure), `src/levels/wings/` the wings. `tests/wing.test.ts`
proves every door of every room can be reached from every way in at a human pace, the keys and gems
can be picked up, the locks hold, and the session plays the whole wing door to door; and a team of
2 and of 4 bots plays the whole wing through the live match, plate, key and boss included.

**Wing 1, The Threshold:** Entrance → The Long Hall (survive) → Crossroads (the hub). From there,
north to the Lamp Room (collect), the Switch Room (a plate holds the door) and the Vault (the gold
key, a gem); south to the optional Hidden Cellar (a gem); east, once you have the key, to the
Antechamber (a rest) and The Warden (the boss: 40 beats, waves with gaps leading to a 3 × 2 safe
island in the middle, then rings going out from it, with a sentry walking the edge).


### Finding a group

A dungeon is played by a group of 4. **Play together** (and the Play tab's Dungeon) opens the
**Dungeon** screen, a pane of the main menu with a Back in its top line:

- **Left:** the dungeons. A wing's card shows its map (as on the Play tab), its rooms, boss and
  gems, and your progress; under it the next wing, locked until this one is cleared, and *More
  coming soon*.
- **Right**, where the Play tab has the team: **Your group** (you, then the friends in your lobby,
  then the players found; the lobby's plain bots don't come) and the **main button**, the same
  size and place as Play together on every screen. It says **Find group** (*3 to find*), or
  **Enter** when your party is already 4.
- **Searching:** the button turns into **Finding group** (outlined, a spinner, the clock; tap to
  cancel), the seats fill one by one with a short delay each (1.5–4.5 s for the first, 2–7 s
  after; *Mira joined the group*), and a pill in the top line shows the search on every tab, so you
  can look around meanwhile. Going into a level stops the search.
- **Group found:** a ready check over whichever menu is showing: the group's seats, ticked as each
  is ready (found players in a moment), **Leave**, and **Ready** with 10 seconds on it. Everyone
  ready: the group goes in, at your place in the wing (the leader's progress). Not ready in time:
  the found players go and the search starts over.
- **After:** leaving the wing, or its results, brings you back to the Dungeon screen; the found
  players leave the group. The results' button is *Find a new group*.

For now the players found are **bots with names** (*bot* under their name), at the top skill
mostly. Friends from another phone can't play a dungeon yet: with one in your lobby, Find group
waits for that. `src/game/matchmaking.ts` is the search (pure, tested in tests/matchmaking.test.ts),
`src/ui/dungeon.ts` the screen, the pill and the ready check.
