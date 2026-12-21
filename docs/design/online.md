# Online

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

- **Only presses travel**, each with its tick and its place in it (a pair can press up to 3 times a tick). Your own pair answers your finger at once; the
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
