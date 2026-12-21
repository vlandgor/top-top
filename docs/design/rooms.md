# Rooms and co-op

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
remote players all go through `pressPair()`, at most 3 times per tick per pair. The game is
deterministic, so online play can be lockstep: send presses tagged with their tick, not
positions.
