# Menus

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
`src/levels/wings/first.ts`). **First Steps** is six small rooms. Each is a locked door and one
skill that opens it: catching the room's lights takes the skill, so nobody gets through by mashing.

| Room | Objective | Teaches | How the room makes sure |
|---|---|---|---|
| Wake up | Wake the boots, 2 | each button moves its boot | a dark floor and two grey boots; L pulses, then R, each lighting its tile and the floor |
| Walk | Catch the lights, 3 | alternate the buttons | the lights are in a line; one button alone never reaches them |
| Turn | 4 | the same button again turns the pair | the lights are around the pair, and either button goes round them all |
| The edge | 2 | a boot steps back at the edge | a corridor two tiles wide with a light at each end: both need a step back |
| Danger | 2 | red is deadly; wait, then go | one slow sentry, a light behind it and the door on your side: cross twice |
| The test | 5 | all of it | two sentries, a light in the corner, no help |

- **The objective** is a few words under the board with a pip per light (the HUD's own count is
  hidden here). When the door opens it turns green, and a wave of green runs over the floor from the
  door: three bigger ones and the win sound after the test.
- **Help only when stuck:** after 5 s without a light, or 10 presses, the button to press next pulses
  (`src/game/hint.ts`); after 12 s or 20 presses the room's tip replaces the objective. Near a sentry
  no button pulses; the tip comes after 12 s or at the first hit.
- Nothing can hurt you in the first four rooms, and even alternating blindly gets out of them.
- **Pause → Skip tutorial** goes to the menu.

After the test you **pick your boots** from the three starter pairs, and go straight on into **The
Threshold, alone**, with no group search and no results between. Past The Long Hall a card says it is
cleared: **Keep going**, or **Main menu**, seen for the first time.

To come, after testing these on people: a room where a bot friend holds a plate for you, so a new
player meets co-op.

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
