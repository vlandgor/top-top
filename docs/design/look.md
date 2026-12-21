# Look and languages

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
