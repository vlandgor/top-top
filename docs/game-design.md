# Top Top: game design (v0.1)

*Working title in early notes: Lockstep / Heel to Heel.*

A minimalist mobile puzzle-arcade game. You don't steer a character: you steer a pair of
boots that are always neighbours, side by side or diagonal, never further apart.

## Movement

Based on Chick Mates (`applyJump` in chick-mates-sandbox):

- **Two buttons, one per boot.** Pressing a boot swings it one place (45°) around the other
  boot, which stays put as the anchor.
- **Fixed directions.** The left boot always turns clockwise, the right one always
  counterclockwise. Alternating presses walks the pair; pressing one boot repeatedly turns
  the pair in place.
- **At the edge:** if the next place is off the board, the boot steps **back** one place along
  its circle instead. Nothing flips; the step back makes room for the other boot to swing into
  its old spot. (On any board of at least 2×2, one step back always finds a tile.)
- **Facing:** each boot always faces along its own path: the next tile ahead, even when that
  is off the board. A step back is a step backwards, never a turn around, so the boots never
  swap sides. Where a press sends the boot is outlined with the button's letter (L / R), or
  `L↩` / `R↩`, fainter, when it is a step back.

## Time

The game is deterministic, in **ticks** of 125 ms. Hazards step once per **beat** (4 ticks by
default, 120 bpm; per level). The player can press at most once per tick; a press during a
used tick is buffered to the next one. (Chick Mates is turn-based; Top Top keeps its own beat
clock so hazards move in real time.) The clock starts when the level loads, like
Geometry Dash; dying restarts the level in about 0.4 s (or at once on the next tap).

`src/game/rules.ts` holds these rules as pure functions. The game and the solver both run
them, so whatever the solver proves, a player can do.

## Hazards

- **Sentries:** glowing tiles that walk a fixed path, one tile per beat, looping or
  ping-ponging. The tile they step to next is outlined, brighter as the step comes closer.
- **Sweeps** (grid-wide events): a front crossing the board lane by lane: down, up, left,
  right, diagonal ("waterfall"), anti-diagonal, or the whole board at once ("pulse"). Each tile
  glows for `warn` beats, then is lethal for `lethal` beats (default 1). Sweeps can repeat,
  and leave **gaps** (safe columns, rows or diagonal channels) that can change every pass.

### Safe zones

The opposite of a sweep: tiles that turn **green** for a while, and no sweep can hurt anyone
standing on them (sentries still can). Timed like a sweep (`start`, `every`, `count`), shown as
a faint dashed outline for `warn` beats first, then green for `last` beats, blinking in the last
one. Shapes: a **pad** (a block, 2×1 by default), **rows** / **columns** (n of them, `spacing`
apart), a **cross** (the row and column through a point) and **random** (a block somewhere new
each pass); a pad, rows and columns can `move` each pass. They let a level use events that cover
the whole board, like rings, and still be fair (`SafeDef` in `core/types.ts`, `safeAt` in
`game/hazards.ts`).

### Top Top Lab

A level workshop outside the game (`tools/lab/`, see its README): a library of named events,
the levels built from them, the solver's check, and an export of all levels as LevelDefs. It
runs the game's own rules, so the game never needs a build to try a timing change.

### Event sandbox (dev builds)

Settings → **Developer** → **Event sandbox** (`src/ui/sandbox.ts`): a live board for trying grid
events before they go into levels. Pick an event from the catalogue, change its settings with
steppers and watch it, or walk in it, at once. Events stack as layers, each can be switched off,
and the board's size and speed can change. **God mode** counts hits instead of starting over.
Each kind can be rated **Keep / Maybe / Drop**, and **Export** copies the setup and the ratings
as JSON, in the same shape a level writes its events. The setup is kept between visits.

The catalogue: the waves (down, up, left, right), the waterfalls, the pulse, and new shapes:
**Ripple** (square rings out from a centre), **Closing walls** (rings in from the edges),
**Diamond**, **Cross** and **X** (growing along their arms), **Spiral** (one tile after another,
round and in), **Beam** (a wedge turning round a centre, whose hub is safe), **Checker**,
**Stripes** and **Bars** (every few columns / rows, moving over each pass), **Rain** (random
tiles) and **Bombs** (random 3×3 blasts); sentries on a row, a column, a loop or a diagonal, and
the **Snake**, a sentry with a deadly tail. They are all part of the real hazard rules
(`game/hazards.ts`), so levels and the solver can use them as they are.

## Colour

One rule, the same on the board and in every menu: **green is safe, red is danger**, and nothing
else in the game is green or red.

| Colour | Means | Where |
|---|---|---|
| Green | safe · go · on · done · online | safe tiles, every action button (Play together, Level, Play, Equip), the selected tab, switches that are on, lessons done, friends online |
| Red | danger · alert | danger tiles, sentries, hits, lives lost, the clock running out, friend-request badges, errors, Reset progress |
| Gold | rewards · paid | the daily run and its score, friend requests waiting, a quicker friend's time, paid-mode locks |
| Mode colours | which mode | blue, amber, violet, magenta, cyan (see Modes): a mode's lights, goal, HUD and level list |
| Player colours | who | you are blue; then yellow, magenta, lavender in co-op seat order |

The chrome is neutral cool grey (no tint), so every colour on screen means something. The values
live in `src/render/theme.ts` for the board and as CSS custom properties (`--safe`, `--danger`,
`--gold`) in `src/ui/styles/global.css` for the menus. The Play tab's open middle shows the rule
at a glance: your boots on a green safe pad while a red sweep rolls over the floor.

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

## Modes

| Mode | Accent | Goal |
|---|---|---|
| Destination | blue | Get either boot onto the goal. |
| Collect All | amber | Pick up every light. |
| Sequence | violet | Pick up the numbered lights in order. Touching the wrong one restarts. |
| Survival | magenta | Stay alive until the clock runs out. |
| Waves *(in progress)* | cyan | A repeating sweep leaves lights behind it; the next pass washes away what's left. Collect enough of them. |

Destination, Collect All and Sequence are free; Survival and Waves are paid (see Economy).
**Endless** (gold) sits beside them on the Play tab: not a mode with levels but a free daily
run on a never-ending board, for a score.

## Levels

The solo levels: 30 per mode, 150 in all, generated by `tools/gen-levels.ts` on a smooth
difficulty curve. Since the Rooms (below) they are the pool the rooms of Destination, Sequence and
Waves are picked from, and the material for the Dungeon; they are no longer a menu of their own.

- **Destination, Collect All, Sequence:** levels 1–3 have no hazards (walking, the edge turn);
  sentries arrive at level 4 (slow beat, one at a time), more sentries and loops follow, and
  sweeps arrive around level 14–15 on their own before being mixed in. Boards grow from 6×4
  to 11×7; Collect and Sequence go from 2 to 6 lights.
- **Survival:** sentries crossing where you stand (1–4), whole-board pulses with wide gaps
  (5–8), pulses with a sentry (9–12), waterfalls (13–16), then everything mixed. The clock
  goes from 14 to 40 beats.
- **Waves:** slow waves with wide gaps first; the gap narrows, waves come faster and closer
  together, and a sentry joins from level 15. Lights needed: 3 to 7.
- **Levels 21–30, every mode:** a harder tail. A second front crosses the first sweep from
  level 23, repeats come faster and gaps narrow from 27; Survival and Waves get a second sentry.
  Lights stay at 7 at most: the difficulty is in the hazards.
- **Destination 30, *Summit*: a boss level** (a test of how hard a level can get), found by
  `tools/hard-level.ts` (`npm run hard-level`) rather than the curve: 11×7, three sentries, a
  waterfall and a front from the first seconds. At a human pace (a press every 250 ms) it
  takes 111 presses and 44 s, 75 of them on one exact tick; it can't be won at a press every
  375 ms, and even pressing every tick takes 16 s. To try it without clearing 1–29, use
  Settings → Your save → Unlock everything in the dev build.

Levels 1–20 came first, and the rules changed after they were made, so their recipes no
longer give the same levels. To keep everyone's progress, the generator keeps a mode's first
20 levels exactly as they are and only builds the tail (`FRESH=1` rebuilds all 30). The tail
is sorted by measured difficulty, so every level is harder than the one before.

Fairness rules for every level: nothing reaches a standing player for 3 s (2 s after level
10), and hazards always block the easy route. Every level ships with a proof that it can be
beaten at a human pace. The first level of each mode, and the first level with each new
hazard, shows a tip.

The game is landscape only (either way up), with a boot button on each side of the board.

## Rooms

The single rooms: **10 per mode**, 50 in all (`src/levels/rooms.ts`). There is no solo and co-op
split: every room is played **alone or by your group of 2–4**, and it adapts to the group.

- **Alone**, a room plays with the solo rules (`session.ts`): a fall starts it over at once, no
  lives and no clock. Every room carries a **proof** that it can be won alone, replayed by
  `tests/levels.test.ts` (no two presses closer than 250 ms).
- **With a group**, it plays with the co-op rules below: shared lives, and more lights for more
  players. Every room is proved for groups by bot teams clearing it at every size (below).
- **Room 10 of each mode is a boss**, marked on its tile. The first room of each mode is open;
  a clear, alone or in any group, opens the next (`isCleared` in `session.ts`).
- **Where the rooms come from:** Collect All and Survival keep their 10 co-op rooms (below);
  their solo proofs come from `tools/prove-rooms.ts` (`npm run prove-rooms`), where a bot plays
  each one alone with no falls allowed and, when it falls, goes back a little, hesitates and plans
  again (`src/levels/rooms-proofs.ts`). Destination, Sequence and Waves take 10 of their 30
  levels, picked by `tools/pick-rooms.ts` (`npm run pick-rooms`, `src/levels/rooms-picked.ts`): a
  level keeps its own A / B as the first start and gets three more on empty floor that nothing
  reaches for 4 s (in Destination as far from the goal as the first), and is kept only if bot
  teams of 2–4 clear it. Rooms 1–9 are spread along the mode's curve from its first level; room
  10 is the hardest level after them that Pro teams still clear every run. A level's id, name and
  proof stay the room's, so earlier progress carries over.

| Room | Destination | Sequence | Waves |
|---|---|---|---|
| 1–9 | levels 1, 3, 5, 7, 10, 12, 14, 16, 19 | levels 1, 2, 4, 5, 7, 8, 11, 12, 13 | levels 1, 3, 5, 7, 9, 11, 12, 13, 18 |
| 10, boss | 28 *Long Way Home* | 20 *Curtain Call* | 25 *King Tide* |

The hardest solo levels (Destination 21–30, Sequence 21–30) need a press every 250 ms, faster
than any bot, so bot teams can't prove them for groups; they stay out of the rooms for now.

### The Rooms screen

A pane of the main menu, built like the Dungeon screen (`src/ui/rooms.ts`): the rail and top line
stay, with Back in the top line.

- **Left:** first the **game modes**: each with its blurb and rooms cleared (a paid mode, a gold
  lock), and the chosen one's card: its rooms, what the mode is, its hazards and a live preview of
  its next room. Choosing a mode (or tapping it twice) shows its **rooms**: 10 tiles in two rows
  (cleared ones ticked in green, locked ones dashed, the boss in red), and the chosen room's card
  under them: its goal (alone or for the group), hazards, board, tempo, what the first clear pays,
  and a live preview.
- **Right, your group:** the four seats (you, friends, invited friends, open seats), a line on
  what the group means here (*Alone: a fall starts the room over* / *For 3: 18 lights · 7
  shared lives*), and *+ Invite a friend* (the Friends tab; an open seat does the same). The
  leader taps a friend's seat to remove them. Under it the **main button**, the standard size:
  *Choose a room*, then *Play* (*Room 4 · alone*, or with a group, the fee each person pays),
  *Unlock* for a paid mode, *Clear room 3 first* for a locked room.
- **Reached from** the Play tab: a mode in its Rooms panel opens that mode's rooms, the panel's
  heading opens the modes, its button plays your next room (with a group it opens that room
  first, so everyone sees it), and the Team card opens the modes with your group.
- **Friends' best:** under the chosen room's details, the best three times at your group's size
  among groups with you or a friend (see Online: friends); dots on tiles where friends play now.
- **Online:** the group's leader (whoever invited) sends what their Rooms screen shows to the
  group (`pick`). A guest sees the same mode and room, the leader's name on the chosen tile, and
  an outlined *Leader picks* in place of Play; *Leave group* under the seats. The leader's Play
  starts the room on every phone.
- **After a room:** alone, *Next room* / *Retry* / *Rooms*; with a group, *Play again* / *Rooms*.
  Pause → *Rooms* too.

## Co-op rules

Inspired by the Grid rooms at Activate: 2–4 players on one floor, playing short challenges
together (`src/game/room.ts`).

- **Every player steers their own pair** with the solo movement and buttons. Pairs never
  block each other; they just overlap. Each pair has its own colour (you are always blue).
- **One team:** the team shares a pool of **lives**: a room's `lives` (5 by default) are for
  two players and grow in proportion (8 for three, 10 for four). A pair that dies loses one,
  sits out 1 s, then comes back at its start once nothing will hit it there for 1.5 s. The
  run is lost when the lives run out (or, in Collect, the **clock**: `limit`, in beats).
- **Each mode's goal for a group:** Collect All, every light (shared: anyone's pickup counts);
  Survival, the clock; **Destination**, every pair home: a pair with a boot on the goal is home,
  fades out on the goal and is safe, and the room is cleared when every pair is home (the HUD
  counts *home 1/3*); **Sequence**, the numbered lights in one shared order, where touching one
  out of turn is a fall (it costs a shared life instead of restarting); **Waves**, `need` lights
  between everyone.
- **Flow:** the Rooms screen (above) → a 3-2-1 countdown → play → results (team time, lives
  left, each player's lights and falls), with Play again and Rooms. Pausing counts back in
  from 3. The group's best time is kept per room and group size.
- **Rooms** list one start per player (`starts: ["ax,ay bx,by", …]`) instead of A / B on
  the map, plus `lives`, `limit` and `more` (extra lights for a 3rd and a 4th player). Bot
  teams prove a room for groups by clearing it at every size and skill
  (`tests/room.test.ts`): Regular and Pro teams must win every run, a Rookie team at least half;
  a boss room only needs Pro teams.

| Room | Mode | Co-op rule |
|---|---|---|
| *Light Hunt* | Collect All | Lights are shared: any player's pickup counts. 13 lights (16 for three players, 19 for four), 2 sentries, 60 s. |
| *Hot Floor* | Survival | Stay alive together for 44 s: the room is cleared with any lives left. Pulses whose safe columns swap sides, two sentries, and from halfway a wave down the board. |

Those are room 1 of Collect All and Survival, made by hand. **Rooms 2–10** of each are made by
`tools/gen-rooms.ts` (`src/levels/rooms-collect.ts`, `rooms-survival.ts`): a candidate is kept
only once bot teams of 2–4 clear it, and a Collect room's clock is the slowest Regular or Pro
team's time plus a third. As the rooms go on, hazards are added; to keep them clearable the
shared lives go up a little (5 → 8) while the clock and the hazards get tighter.

| Room | Collect All | Survival |
|---|---|---|
| 2 | *Glow Party*: 12 lights, 2 sentries, 40 s | *Heat Wave*: pulses, 2 sentries, 48 s |
| 3 | *Lantern Row*: 12 lights, 45 s | *Lava Lamp*: faster pulses, 52 s, 6 lives |
| 4 | *Night Lights*: a front joins, 45 s, 7 lives | *Fire Drill*: pulses and a front, 56 s |
| 5 | *Star Map*: a waterfall, 50 s | *Hold the Line*: pulses and a front, 60 s |
| 6 | *Beacon*: 3 sentries, 55 s | *Back to Back*: a waterfall and a front, 64 s, 7 lives |
| 7 | *Firefly Field*: two fronts, 45 s | *Crossfire Club*: a waterfall and a front, 68 s |
| 8 | *Neon Maze*: two faster fronts, 55 s | *Pressure*: faster pulses and a front, 72 s |
| 9 | *Light Storm*: 15 lights, 60 s, 8 lives | *Inferno*: 3 sentries, 76 s, 8 lives |
| 10 | *Last Light*: 15 lights, two fronts, 60 s | *Final Stand*: everything, fastest, 80 s |

Survival rooms never run pulses and waterfalls together: where they overlap there can be no
safe tile at all.

### Bots

Bots play the test bot friends' pairs (Pip, Juno, Bolt) and the players found for a dungeon
group, and they prove every room for groups. Their skill is Rookie, Regular or Pro (easy /
normal / hard in the code). Plain bots no longer fill a group's seats: a group is you and
friends.

A bot steers its pair through the same rules a person does, one decision per tick. It looks
5 s ahead with a breadth-first search over its own pair against the real hazard schedule,
heads for the soonest light that another bot hasn't claimed and that a teammate isn't clearly
closer to, and rethinks when that light is gone. In Sequence only the next light in the order
counts, and the others are as deadly as a hazard; in Destination it heads for the goal. With nothing to collect (Survival) it takes
the safe route with the fewest presses, so it holds still when it can; when no route is safe,
the one that lasts longest. Skill is three knobs: press pace (5 / 4 / 3 ticks: 625 / 500 /
375 ms), reaction time before acting on a new goal, and how often a press goes to the wrong
boot (3% / 2% / 0%), which can cost the team a life like a person's slip. Everything random
is seeded, so a match replays the same way.

### Toward online play

The rules (`src/game/room.ts`) don't know who presses: the local player, bots and later
remote players all go through `pressPair()`, at most once per tick per pair. The game is
deterministic, so online play can be lockstep: send presses tagged with their tick, not
positions.

## Customize: boots

**Skins are never sold.** Each pair says something about how you play: it is earned, or comes
with a paid mode you unlocked. 16 patterns in five tiers, each with its colour
(`src/game/unlocks.ts`, drawn in `src/render/skins.ts`):

| Tier | Colour | Skins and what earns them |
|---|---|---|
| Starter | grey | Classic, Two-Tone, Polka: yours from the start |
| Feat | blue | Racer: beat the Destination boss · Checker: the Collect All boss · Zigzag: the Sequence boss · Flames: clear The Threshold without a fall · Camo: play the daily run 7 days in a row · Tiger: clear all 30 free rooms |
| Friends | magenta | Stars: clear 25 different rooms with friends (a group of 2–4) · Circuit: clear a wing with 3 friends |
| Prestige | gold | Galaxy: beat every boss under its Time medal · Summit: every medal in every free room. Shown now, earned once medals exist |
| Pack | violet | Heatwave and Ember come with Survival · Tide with Waves |

A boss beaten in a group counts as much as alone. The streak counts days in a row on the phone's
own calendar (the longest kept); missing a day starts it again. The dev build's *Unlock
everything* opens every skin.

**The Boots tab** (also opened by your boots in the top line). Left, in a panel: the kinds of
item (**Patterns · 4 / 16**, with Colours and Trails marked *soon*), the tiers to filter by
(All, Starter, Feats, Friends, Prestige, Pack, each with its colour dot), and the 16 tiles in an
8×2 grid (6 across on narrow screens). A tile has its tier's colour along its top; one not yet
yours is grey and dim, with a lock and a bar of how far you are; a green dot marks the pair you
wear. Right: a card with the one looked at, walking alone or on the co-op floor with a group
(**Solo** / **In a group**), its tier, name and blurb, and what earns it with your progress
(*3 / 7*), ✓ once yours. Under it the main button: **Equip** (*Equipped* when worn), or the way
to earn it: *Play Sequence · Room 10 · the boss*, *Play Collect All · Room 4 · next to clear*,
*Enter The Threshold*, *Play today's run · Day 3 of 7* (*Back in 13h* once played), *Invite a
friend*, *Open the Dungeon*, *Unlock Waves · 10 rooms + Tide · one-time*; the medal skins say
*Medals soon*. Tapping the tile looked at again equips it, if it's yours.

**New boots.** A skin earned shows a card over the result screen once (the wing's end, a
room's win, the run over, or the menu after unlocking a pack): the pair walking, *New boots ·
Feat*, its name, what you did ✓ and its blurb, with **Wear them** and **Later**. Several at once
come one after another. Skins already owned when this arrived count as shown.

A skin is the pattern printed on the boots; colour stays who you are (blue solo, your seat's
colour in co-op) and the pattern is drawn in it, so every skin works for every player. In a
group each bot wears a different skin from yours (any of them, earned or not: a showcase), so
pairs read apart by pattern as well as colour. Your skin shows in the top line and to friends.
A saved skin that isn't yours (after Reset progress, or worn before skins were earned) shows as
Classic.

## Main menu

Multiplayer is the main way to play, so the main menu gives it the strongest place. The style is
the in-game HUD's: dark, colour marks what matters, and the only filled button is Play together.

- **Tab rail** on the left: Play, Boots, Friends, Awards (shown, marked *soon*), and Settings
  at the bottom. The selected tab glows, with a short rail at the screen edge like the boot
  buttons in a level. The rail stays on every screen reached from the menu, too: the Rooms and
  Dungeon screens (Play stays lit) and How to play. A tab from there goes straight to that tab;
  your group stays together. Levels, results and pause have no rail: they are the game, not the
  menu.
- **Top line**, like the HUD: the tab's name, your boots and how many rooms
  you've cleared (tap them for Boots), and *How to play*.
- **Tabs** switch in place: the rail and the top line stay, only the content beside them
  changes. Play, Boots, Friends and Settings are built.
- **Play tab** (Dota-style lobby): the panels sit around the edges and the **middle stays open
  for featured content**: new modes, events, promos.
  - *Left, the single rooms:* one panel, **Rooms**: the five modes as a list with how many of
    their 10 rooms are cleared, the one you were last in picked out in its colour with its next
    room (*Room 4 ›*), a paid mode with a gold lock; tapping a mode opens its rooms, the heading
    opens the modes (the Rooms screen). At its foot a green button into your next room, with the
    mode's dot. Under the panel, a dashed *More coming soon*: room
    kept for what comes.
  - *Middle, featured:* the **Dungeon**. A map of the wing: rooms you've been in lit in their mode's
    colour (path rooms white), the rooms next to them as dashed "?", the rest dark; gold dashed
    paths behind a missing key; a red crown on the boss room; gems you found in white; your boots
    stepping in the room you're in. The map is fitted to what it shows, so it grows as you explore.
    Under it: *Dungeon · new*, the wing's name, where you are (*In Switch Room · 6 of 9 rooms*),
    who goes (*alone*, or *team of 2* from the lobby's team), and a green **Enter / Continue /
    Again**. The map opens it too. What it features is the first entry of `FEATURED` in
    `src/ui/menus.ts` that shows; each entry draws its own middle. Under the middle, **Daily run**.
  - *Right, co-op* (a little more weight than solo): **Team · co-op** with the four seats (your
    group's pairs stepping in their colours, open seats dashed) and how many are in it; tapping it
    opens the Rooms screen with your group. **Friends** online with what they're doing and *Invite* (as many rows as fit
    whole; nobody online: *Add friends*). Then **Play together**, the one big filled button: a
    glossy green gradient with a dark round play icon and *Choose a game · 2 / 4*, and a shine
    that sweeps across every few seconds (still when the phone asks for reduced motion). It opens the lobby.
- **Small screens and long languages:** nothing is cut off (`src/ui/fit.ts`, checked by
  `tools/audit-screens.py` at seven sizes from 568×320 to 1280×800, in every language). On the
  Rooms screen the chosen room's card scrolls on a short screen, the chosen mode's card gives way
  to the modes list on a narrow one, mode and room names and the main button shrink, and players'
  names shrink or are hidden whole; the Play tab's mode names and *Play together* shrink
  their type to stay whole, and its lines that repeat something nearby (the continue level's
  name, the team line, *Choose a game*, the daily time) are hidden whole when they don't fit; a subtitle or a repeated blurb that doesn't fit is
  hidden whole; the rail's labels shrink to fit; in the HUD the level's name stays whole and
  the goal's label, then the team's dots, give way.
- **Settings tab:** its sections on the left (Sound, Language, Controls, Help, Your save, About), each
  with a short value (On, 0%, the version), and the open section on the right as rows: a
  switch, a link or a fact. Controls shows your boots between the two edge rails. New settings
  go into the section they belong to, or a new section (`src/ui/settings.ts`).

## The first launch

A new player opens the game straight onto the board: no menu, no questions (`src/ui/intro.ts`,
`src/levels/wings/first.ts`). **First Steps** is four tiny rooms joined by one-way doors, one idea
each, with a line of advice under the board that stays until the next room:

| Room | Teaches | How the room makes sure |
|---|---|---|
| Walk | alternate the buttons | alternating reaches the door whichever boot goes first; the button to press next pulses |
| Turn | the same button again turns the pair | the quickest way starts with R twice |
| The edge | a boot steps back at the edge | a corridor two tiles wide with the door behind you: no way out without a step back |
| Danger | red is deadly; wait, then go | one slow sentry between you and the door |

In Turn and The edge the next button starts to pulse after 5 s without a press or 10 presses, and
even alternating blindly gets out in the end. The last door leads straight into **The Threshold,
alone**, with no group search and no results between. Past The Long Hall a card says it is cleared:
**Keep going**, or **Main menu**, seen for the first time. Leaving from pause goes to the menu at once.

Closing the app midway comes back to the same room (`save.intro`). Anyone with progress never sees
it. Reset progress brings it back at the next start; in the dev build, Settings → Developer →
**First launch** plays it at once (it starts The Threshold over too).

## How to play

Opened from the **?** in the main menu's top line or from Settings → Help; closing it goes back
to the tab it was opened from. Four short lessons, each tried on a small board with the real
rules and controls (the button on each side of the board, its left / right half, or the keys):

| Lesson | Board | Done when |
|---|---|---|
| Walk | the pair and a goal | a boot reaches the goal (alternating walks; the first press sets the way) |
| Turn in place | the pair in open floor | the same button pressed 4 times in a row |
| The edge | the pair near the edge | a boot steps back at the edge |
| Danger | a sentry between the pair and the goal | the goal is reached; a hit restarts the board |

A lesson ticks off when it is done; **Next** moves on, **Skip** jumps ahead, and any lesson can
be opened from the list. Nothing is saved: opening How to play again starts at the first
lesson not done since the app started (`src/ui/howto.ts`).

## Languages

English, Українська, Français, Español and Deutsch. **Settings → Language** lists
**Automatic** (follows the phone's language, English if it isn't one of these) and each language
in its own name; a choice applies at once and is kept in the save (Reset progress keeps it).
Everything is translated: menus, modes, level and room names, tips, How to play, the skins
and the words drawn on the board.

`src/i18n/`: one file per language, English (`en.ts`) the source. The type check fails if a
language misses a key, and the tests check each language has a name for every level and room,
every tip, the same `{placeholders}` as English, and the plural forms it needs (Ukrainian has
four). To add a language: copy `uk.ts`, translate it, list it in `LANGS`.

## Music and sound

Everything is synthesised with Web Audio in code: no audio files. **Settings → Sound** has two
switches, **Music** and **Sound effects**, kept in the save (Reset progress keeps them).

- **Locked to the beat.** The music runs on the game's tick clock, not its own: one step of
  music is one tick, one beat is the level's beat (4, 5 or 6 ticks: 120, 100 or 80 bpm), so
  the kick lands exactly when the hazards step. Every frame the game tells the music where its
  clock is and the music schedules the next ~120 ms on the audio clock, so frame hiccups don't
  make it wobble (`src/audio/music.ts`).
- **A track per mode:** its own key, four-chord progression and groove. Destination: A minor,
  four on the floor. Collect All: G major, bright. Sequence: E minor, half-time. Survival:
  F♯ harmonic minor, a driving pulse. Waves: F lydian, half-time and floating. The menus have
  a slow, soft track of their own (`src/audio/score.ts`).
- **A melody per level**, composed from the level's id: the same level always plays the same
  tune. Melodies follow an A A′ A B shape over 8 bars and are written relative to the chord
  under them, so they stay in tune over the whole progression.
- **Layers:** a first try starts with drums, bass and chords; the melody joins on bar 3 and an
  arpeggio on bar 5, with a short fill every 4th bar. A retry of the same level starts with
  everything at once.
- **The song follows the game:** it fades on pause and on a fall and starts again from its top
  with the level; a win fades it under the win chord. In co-op the 3-2-1 countdown clicks the
  beat in, so the room starts on the first kick.
- **Effects in tune:** the left boot's step plays the current chord's root, the right one its
  fifth; pickups climb the current chord; the win plays the key's own chord. With the music
  off, effects fall back to fixed pitches and a quiet tick marks the beat.

## Online: account

The first piece of online play. The backend is **Supabase** (project `top-top`, ca-central-1):
sign-in now, friends and online rooms next. Schema changes live in `supabase/migrations/`.

- **Guest sign-in.** On first start the game signs in anonymously: an account tied to this phone,
  no email or password. Google, Apple and Play Games sign-in come later and are *linked* to the
  same account, so nothing is lost. The session is kept apart from the save, so Reset progress
  keeps the account.
- **Profile.** The database makes one for every new account: a **name** (Player until changed,
  2–16 characters) and a 6-character **friend code** (no 0 / O / 1 / I, so it reads aloud
  cleanly). A player can read and rename only their own profile; the code is fixed.
- **Never in the way.** The game doesn't wait for the network: offline it plays on and tries
  again when the phone is back online or the app comes back to the front.
- **Your name:** while it is still *Player*, a small panel asks *What should friends call you?*
  once per app start, and only when someone would see it: opening Add a friend, or on the menus
  once you have a friend or are in a group (*Later* puts it off). Settings → Account → Name opens the
  same panel to change it (`src/ui/name.ts`).
- **Settings → Account** (the first section): your name (tap to change), your friend code (tap
  to copy), Guest, and Offline with Try again when the server can't be reached
  (`src/net/account.ts`, `src/net/backend.ts`).

## Online: friends

The main menu's **Friends** tab (`src/ui/friends.ts`, `src/net/friends.ts`), laid out like the
Rooms screen: the list in a panel on the left, your code, your group and Play together on the
right.

- **Three tabs** across the panel, and **+ Add friend** (just "+" on a narrow phone):
  - *Friends:* requests to you pinned on top (gold outline, Accept / Decline); then *Online*:
    each friend's boots in their colour and the skin they wear, and what they're doing, in the
    mode's colour (*In Collect All · Room 7 · group of 2*, *In the Dungeon · The Threshold*, *In
    the menus*, or in green *In your group*), with **Invite**, and **Ask to join** when they're
    in a group that isn't yours and isn't full; then *Offline* (last seen, and how many rooms
    you played together); then one line for requests you sent (it opens Requests).
  - *Requests:* to you, and sent by you (Cancel). A gold badge counts the ones to you; the rail's
    Friends tab has the same count.
  - *Activity:* what friends did in the last two weeks, newest first (`src/ui/feed.ts`): a first
    clear of a room (its time, alone or the group's size, and **beat your time by …** in gold
    when their group was quicker than your best at that size), a boss beaten, a mode unlocked,
    a Dungeon wing cleared.
- **A friend's card:** tapping a friend opens it in the panel: their boots stepping, name and
  what they're doing; *friends since*; **played together / cleared together / bosses** (counted
  on your phone, `save.together`, from every room and wing you finish with them); their rooms
  cleared per mode next to yours (sent with their online status, and kept on your phone for
  when they're offline); **Invite to group**, **Ask to join**, and a quiet *Remove friend*.
- **Right side:** your friend code (tap to copy; Share where the phone offers it), **your group**
  (the same card as on the Rooms screen, `src/ui/group.ts`: tap a friend's seat to remove them,
  an open seat or *+ Invite a friend* opens Add a friend), and **Play together** (the Dungeon,
  as on the Play tab).
- **Add a friend** (a panel over the menu): their code in six boxes (letters and digits without
  0 / O / 1 / I; adding someone who already asked you makes you friends at once), Send request;
  *Played with you recently*: people from other phones you finished a room or wing with, not
  friends yet, with Add (by their id, `add_friend_id`). Beside it your code with Copy, Share,
  and a **QR code** of `toptop://add/<code>`: scanned with a phone's camera it opens Top Top
  (Android: an intent filter on the `toptop://add` link) with Add a friend and the code filled
  in. The web build takes `?add=<code>` the same way.
- **Invite** puts the friend into your group's first open seat; nothing else changes on screen,
  the group card shows them. A test bot sits down at once under its own name; a person's seat
  says *invited…* until they join, decline, or a minute passes.
- **Ask to join:** you send the group's leader an ask; they see *Mira asks to join your group*
  in the invite bar with **Let in**, which invites you, and the invite you asked for is taken
  at once: you land in their group on the Rooms screen.
- **The invite bar**, at the bottom of any menu: the inviter's boots in their colour and skin,
  *Oksana invites you to play*, what their group is playing (*Collect All · Room 7 · 2 of 4 in
  the group*), Join / Not now, and a line counting the minute down. Asks to join your group
  show the same way, and so does why a group ended for you (with OK).
- **Test bots** (until there is a second phone to test with): **Pip** (Rookie, code `TEST22`),
  **Juno** (Regular, `TEST33`) and **Bolt** (Pro, `TEST44`). Anyone can add them; they accept at
  once, always show online, and in a room the game's own bot plays them at their skill. Remove
  them before release.
- **In the database:** `friend_links`, one row per pair (pending or accepted). Every change goes
  through functions that check who is asking (`add_friend`, `add_friend_id`, `answer_friend`,
  `remove_friend`, `my_friends`); a player can have at most 50 requests waiting.
- **Who is online:** one Realtime presence channel. Every player's game tracks, every 2 s while
  it changes: what they're doing, the room (mode and number) or wing they're in, the skin they
  wear, their group (party, leader, size) and their rooms cleared per mode
  (`Presence` in `net/friends.ts`). A hidden app leaves and stamps *last seen*. After a change,
  a player pokes the other on the same channel so their list reloads at once.

### Best times and activity

`supabase/migrations/..._friends_social.sql`, `src/net/social.ts`. Nothing waits on these:
offline they're skipped.

- **Every clear of a room** is sent with its group's players (alone: just you; a group: by the
  leader, or the phone playing alone with test bots). `room_clears` keeps each group's best per
  room and size (`record_clear`). The chosen room's card on the Rooms screen shows **Friends'
  best** at your group's size: the best three groups with you or a friend in them
  (`friends_best`), yours in blue, a quicker one's time in gold. Cached for a minute.
- **Friends on the board:** a dot in a friend's colour on the tile of the room they're playing.
- **Activity** (`activity`, `post_activity`, `friends_activity`): a first clear of a room (or the
  boss, room 10), a mode unlocked, a wing cleared; at most 200 a day per player. Only friends
  read it.

## Online: playing together

No game server: **the host's phone runs the team**, and Supabase Realtime only carries messages
between the phones (`src/net/party.ts`). Whoever invites is the host.

- **Invite:** a direct message over the online channel. The friend sees a line at the bottom of
  any menu, *Vlad invites you to play · Join · Not now* (`src/ui/invites.ts`); it waits while
  they're in a level and runs out after a minute.
- **The party:** one channel per party (`party:<id>`). Presence says who is there; when a
  guest arrives, the host seats them (their invited seat, else the first open seat or a plain
  bot's) and broadcasts the lobby, every seat. If there is no seat, the guest is told the team
  is full.
- **The lobby:** the host's lobby is the team, edited as before (bots, skills); tapping a friend
  offers to remove them, tapping an invited seat takes the invite back. A guest sees the host's
  lobby (*Vlad · Host*, *You · Online*) read-only, with *Waiting for the host…*.
- **Leaving:** a guest leaving frees their seat. The host leaving (after *Leave? Your friends go
  back to playing on their own.*) ends the party; guests are told *The host left the team*.
- **Playing a room together:** the host's *Choose a game* opens the co-op modes and levels as
  usual; *Play* starts the room on every phone at once.

### Playing a room together

Every phone runs the **whole room** itself, from the same seed, on a **shared clock**: a guest
measures the host's clock with a few pings (the quickest round trip wins) and again every 15 s.
The host sends the room, the seats, the seed and a start moment 3.5 s ahead; the countdown on
every phone ends on that moment, so tick 0, and every sentry, is the same everywhere.

- **Only presses travel**, each with its tick. Your own pair answers your finger at once; the
  host also sends the bots' presses (only the host runs bots).
- **Rollback:** a press that arrives for a tick already played rolls the room back to that tick
  (snapshots of the last 64 ticks, 8 s) and plays it again with the press in it. Presses within
  one tick go in pair order, so every phone ends with the same room whatever the order and delay
  they came in (`tests/online.test.ts` checks this with presses up to 12 ticks late). Other
  players show up about one network trip behind; a correction shows as a swing.
- **The host's word is final:** when the host's room ends it sends the result, and guests show
  that (a guest waits up to 1.5 s for it).
- **Nobody pauses the room:** the pause button opens *Menu · the room goes on* over the board.
  The host can Restart (a new start for everyone) or go to Levels (everyone back to the lobby);
  a guest can only resume or *Leave the team*.
- **Results:** the host gets Play again / Levels / Lobby; guests see *The host picks what's next*
  and Lobby, and are pulled into the next start wherever they are in the party.
- **Drop-outs:** a guest who leaves mid-room is taken over by a bot on the host. If the host
  leaves, the room ends for everyone (*The host left the team*).
- **Colours** follow the seats, so every phone shows the same player in the same colour (only
  the host is blue). Your own skin is drawn on your pair.
- **Not handled yet:** a phone that loses its connection mid-room misses the presses sent
  meanwhile and can drift from the others until the next room.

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

## Still open

- Obstacles from Chick Mates (trees, boxes, gates) are not in yet; the board edge is the only
  thing that blocks.

- Waves: tuning, more levels, whether it needs a time limit.
- Achievements screen (its tab is on the main menu, marked soon).
- Boots: the medals (for Galaxy and Summit), Colours and Trails, more skins with dungeon wings (a paid wing brings its own).
- Co-op: rules for the other modes (shared sequence, team survival, everyone to the goal),
  more rooms, lights and lives scaled by player count, versus rules, then online play.
- In-app level editor with sharing. The level format is plain data and the solver can
  validate player-made levels before they're shared.
- Practice mode or checkpoints; how progression and saves should work.
- Whether swings should snap to the beat for a stronger rhythm feel.
