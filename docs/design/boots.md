# Boots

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
