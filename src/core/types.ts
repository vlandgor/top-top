// Shared data types. Everything in core/, levels/ and game/rules.ts is pure (no DOM), so the
// game, the solver and the tests all run the exact same rules.

export interface Vec { x: number; y: number }

/** which boot: 0 = the left boot (starts clockwise), 1 = the right boot (starts counterclockwise) */
export type Boot = 0 | 1;

export type Mode = "destination" | "collect" | "sequence" | "survival" | "waves";

/**
 * The shape of a grid-wide event, and which way it travels. "all" hits every tile at once.
 * The rest (from the event sandbox) work the same way, a lane at a time:
 *   ringOut / ringIn  square rings out from the centre, or in from the edges to it
 *   diamond           diamond-shaped rings out from the centre
 *   cross / xcross    a plus / an X growing out from the centre along its arms only
 *   spiral            one tile at a time, in from the edge round to the centre
 *   beam              a line from the centre turning like a clock hand (`size` steps a turn)
 *   checker           every other tile at once, the other half on the next pass
 *   stripes / bars    every `size`th column / row at once, moving one over each pass
 *   rain              random tiles each pass (`density` of the board, from `seed`)
 *   bombs             `size` random 3x3 blasts each pass (from `seed`)
 */
export type SweepDir = "down" | "up" | "left" | "right" | "diag" | "antidiag" | "all"
  | "ringOut" | "ringIn" | "diamond" | "cross" | "xcross" | "spiral" | "beam"
  | "checker" | "stripes" | "bars" | "rain" | "bombs";

// ---- level definitions, as authored in src/levels/ --------------------------------------

export interface SentryDef {
  /** waypoints "x,y x,y ..."; straight or 45° segments, one tile per beat */
  path: string;
  /** walk back along the path instead of looping from the last point to the first */
  pingpong?: boolean;
  /** start this many beats into the path */
  phase?: number;
  /** tiles long, like a snake: the head and the tiles it was on the last len-1 beats. default 1 */
  len?: number;
}

export interface SweepDef {
  dir: SweepDir;
  /** beat the front reaches the first lane */
  start: number;
  /** beats between repeats; 0 or absent = once */
  every?: number;
  /** how many times it repeats (default: forever when `every` is set) */
  count?: number;
  /** beats per lane: 1 = the front moves one row per beat, 0 = every lane at once */
  speed?: number;
  /** beats of warning glow before a tile turns lethal */
  warn?: number;
  /** beats a tile stays lethal */
  lethal?: number;
  /**
   * safe lanes across the sweep: columns for down/up/all, rows for left/right, and for
   * diag/antidiag the diagonal channel (diag: x - y + height - 1, antidiag: x + y).
   * One list for every pass, or a list of lists to cycle through, one per pass.
   */
  gaps?: number[] | number[][];
  /** the gaps move this many lanes each repeat */
  gapShift?: number;
  /** the centre of rings, crosses and the beam; left out (-1), the middle of the board */
  cx?: number;
  cy?: number;
  /** stripes / bars: every how many lanes; beam: steps in a turn; bombs: blasts a pass */
  size?: number;
  /** rain: the share of tiles hit each pass, 0..1 */
  density?: number;
  /** rain and bombs: which random pattern */
  seed?: number;
}

/**
 * A safe zone: tiles that turn green for a while, and no sweep can hurt anyone standing on
 * them (sentries still can). Timed like a sweep: it lights up at start + pass * every, after
 * `warn` beats of a faint outline, and stays safe for `last` beats.
 *   pad      a w x h block with its top-left corner at x,y
 *   rows     n rows from y, `spacing` rows apart        columns  n columns from x, the same
 *   cross    the row and the column through x,y (-1 = the middle)
 *   random   a w x h block somewhere new each pass (from `seed`)
 * `move` shifts a pad, rows or columns this many tiles each pass, wrapping round the board.
 */
export interface SafeDef {
  shape: "pad" | "rows" | "columns" | "cross" | "random";
  start: number;
  /** beats between passes; 0 or absent = once */
  every?: number;
  /** passes (default: forever when `every` is set) */
  count?: number;
  /** beats it stays safe. default 4 */
  last?: number;
  /** beats of faint outline before it turns safe. default 2 */
  warn?: number;
  x?: number; y?: number;
  /** pad / random: size. default 2 x 1 */
  w?: number; h?: number;
  /** rows / columns: how many, and how far apart */
  n?: number; spacing?: number;
  move?: number;
  seed?: number;
}

/**
 * A door in a dungeon room: a tile on the board that leads to another room of the wing, or out
 * of it ("end"). It opens once the room's objective is met (a path room has none), and a door
 * with a `lock` also needs that key. Arriving through the door from the far side, your boots
 * stand at `start` ("ax,ay bx,by", left boot first); a door that is never arrived through needs none.
 * A door with a `plate` also needs that plate held down: alone, it stays open for the room's
 * `hold` beats after you step off; in a team, only while someone stands on it.
 */
export interface DoorDef { at: string; to: string; start?: string; lock?: string; plate?: string }

/** what a dungeon room is for in its wing (docs/design/dungeon.md): it sets the pacing */
export type RoomKind = "path" | "trial" | "puzzle" | "secret" | "boss";

export interface LevelDef {
  id: string;
  name: string;
  mode: Mode;
  /**
   * The board, one string per row, top first.
   *   .  floor        A  left boot (turns clockwise)   B  right boot (turns counterclockwise)
   *   G  goal         o  collectible             1-9  sequence collectibles
   */
  map: string[];
  /** ticks per beat (a tick is TICK_MS). hazards step once per beat. default 4 */
  beat?: number;
  sentries?: SentryDef[];
  sweeps?: SweepDef[];
  /** safe zones: tiles no sweep can hurt while they are green */
  safes?: SafeDef[];
  /** survival: beats to stay alive. waves: optional time limit (not used yet) */
  survive?: number;
  /** waves: collectibles needed to clear the level */
  need?: number;
  /** waves: what each pass of sweep 0 leaves behind, one "x,y x,y" string per pass (cycled) */
  drops?: string[];
  /**
   * co-op rooms: where each pair of boots starts, one "ax,ay bx,by" per player (left boot
   * first). Up to 4. A room map has no A / B; solo levels leave this out
   */
  starts?: string[];
  /** co-op rooms: lives the team shares, for two players (more players get more). default 5 */
  lives?: number;
  /** co-op rooms: beats before time runs out and the team loses. 0 / absent = no limit */
  limit?: number;
  /**
   * co-op rooms: more lights for more players. more[0] is added with a 3rd player, more[1] with
   * a 4th, each "x,y x,y"
   */
  more?: string[];
  /**
   * a dungeon room (levels/wings/): its doors, its kind, keys ("x,y id") that open locked doors
   * anywhere in the wing, and gems ("x,y"), the optional rewards. A room's map needs no A / B
   * unless the wing starts in it: you arrive through a door. Its mode sets the objective that
   * opens the doors; a "destination" room without a G has none (the doors are open at once)
   */
  doors?: DoorDef[];
  kind?: RoomKind;
  keys?: string[];
  gems?: string[];
  /** plates ("x,y id") that hold doors open, and how many beats one holds alone. default 4 */
  plates?: string[];
  hold?: number;
  /** First Steps: the floor is dark and the boots asleep until its lights are found */
  wake?: boolean;
  /** an Endless board (levels/endless.ts): a hit ends the run instead of retrying */
  endless?: boolean;
  /** a one-line tip shown on the level's first attempt */
  hint?: string;
  /**
   * a winning input, as the solver found it: L / R press a boot, a number waits that many
   * ticks ("2L1R" = wait 2, left, wait 1, right). The tests replay it to prove the level can be
   * beaten at a human pace; written by tools/gen-levels.ts
   */
  proof?: string;
}

// ---- parsed level ------------------------------------------------------------------------

export interface Item {
  x: number; y: number;
  /** 0 = any order, 1.. = sequence position */
  order: number;
  /** beats during which it can be picked up: [from, until) */
  from: number; until: number;
}

export interface Sentry { tiles: Vec[]; phase: number; len: number }

export interface Sweep extends Required<Omit<SweepDef, "gaps">> { gaps: number[][] }

export type Safe = Required<SafeDef>;

export interface Door { x: number; y: number; to: string; lock: string; plate: string; start: [Vec, Vec] | null }
export interface Key { x: number; y: number; id: string }

export interface Level {
  def: LevelDef;
  w: number; h: number;
  /** [left boot, right boot] at the start */
  start: [Vec, Vec];
  /** every pair's start: just `start` in a solo level, one per player in a co-op room */
  starts: [Vec, Vec][];
  /** co-op rooms: shared lives, and the time limit in beats (0 = none) */
  lives: number;
  limit: number;
  goal: Vec | null;
  items: Item[];
  sentries: Sentry[];
  sweeps: Sweep[];
  safes: Safe[];
  beat: number;
  survive: number;
  need: number;
  /** how many items have an order (sequence mode) */
  ordered: number;
  /** item indices by tile (y * w + x), so a pickup check only looks where the boots are */
  itemsAt: Map<number, number[]>;
  /** a dungeon room's doors, keys and gems; empty everywhere else */
  doors: Door[];
  keys: Key[];
  gems: Vec[];
  plates: Key[];
}

// ---- a run of one level ------------------------------------------------------------------

export type RunStatus = "play" | "dead" | "won";

export interface Run {
  lv: Level;
  tick: number;
  /** the two boots: 0 left (turns clockwise), 1 right (counterclockwise). The pressed one swings around the other */
  boots: [Vec, Vec];
  taken: boolean[];
  got: number;
  nextOrder: number;
  status: RunStatus;
  cause: "" | "sentry" | "sweep" | "order";
  lastMoveTick: number;
  /** presses in that tick so far (at most PRESSES_PER_TICK, rules.ts) */
  burst: number;
  moves: number;
  /** what the last press did */
  last: { boot: Boot; result: "move" | "back" } | null;
  /** a dungeon room: the keys held (from the wing, and picked up here), the gems taken here,
   * and the door the room was left by (-1 while still in it) */
  keys: string[];
  gems: boolean[];
  exit: number;
  /** a dungeon room solved on an earlier visit: its doors are open from the start */
  solved: boolean;
  /** each plate: whether a boot stands on it now, and the last tick one did */
  plateOn: boolean[];
  plateAt: number[];
}
