# Hazards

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
