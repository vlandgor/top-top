# Rules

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
default, 120 bpm; per level). **A press moves the boot at once**, never at the
next tick: a tick takes up to 3 presses (24 a second, more than hands can do), so two quick
thumbs in the same tick both count. The swing is drawn in 60 ms, most of it in the first frame. (Chick Mates is turn-based; Top Top keeps its own beat
clock so hazards move in real time.) The clock starts when the level loads, like
Geometry Dash; dying restarts the level in about 0.4 s (or at once on the next tap).

`src/game/rules.ts` holds these rules as pure functions. The game and the solver both run
them, so whatever the solver proves, a player can do.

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
