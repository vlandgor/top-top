import type { WingDef } from "../../game/wing";

// ---------------------------------------------------------------------------
// WING 1 — the first prototype wing of the Dungeon (docs/design/dungeon.md, build steps 1 and 3).
// Nine rooms, from today's events. The shape:
//
//                     [lights] — [switch] =plate= [vault]  key, gem
//                        |        puzzle
//                        |  trial: collect
//   [entry] — [hall] — [fork] ==gold== [ante] — [boss] — end
//     path     trial     hub    locked    rest    boss
//                        |
//                     [secret]  optional, gem
//
// The fork is the hub: the way on (east) is locked until the key from the vault, up past the
// lights and through the switch room, whose door to the vault is held by a plate: alone, step on
// it and run for the door before it shuts; in a team, one holds while another goes through. The
// secret room below the fork is optional. A room whose objective you've met stays solved
// if you come back through it. Every door is a checkpoint.
//
// Doors sit on the board's edge; `start` is where your boots stand arriving through that door,
// facing into the room (a pair walks the way it faces: facing north the left boot is on the west,
// facing south on the east, facing east on the north, facing west on the south).
// tests/wing.test.ts proves every door can be reached from every way into its room, at a human
// pace, and that the key and the gems can be picked up.
// ---------------------------------------------------------------------------

export const WING1: WingDef = {
  id: "dg1",
  name: "The Threshold",
  start: "dg1-entry",
  // the map, as in the sketch above
  layout: {
    "dg1-lights": [2, 0], "dg1-switch": [3, 0], "dg1-vault": [4, 0],
    "dg1-entry": [0, 1], "dg1-hall": [1, 1], "dg1-fork": [2, 1], "dg1-ante": [3, 1], "dg1-boss": [4, 1],
    "dg1-secret": [2, 2],
  },
  rooms: [
    {
      // a quiet first room: one slow sentry to step round, then the door
      id: "dg1-entry", name: "Entrance", mode: "destination", kind: "path", beat: 6,
      map: [
        ".........",
        ".........",
        ".AB......",
        ".........",
        ".........",
      ],
      sentries: [{ path: "5,0 5,4", pingpong: true }],
      doors: [{ at: "8,2", to: "dg1-hall", start: "7,3 7,2" }],
    },
    {
      // the first trial: the walls sweep across, and the gaps move; the doors open after 16 beats
      id: "dg1-hall", name: "The Long Hall", mode: "survival", kind: "trial", beat: 4, survive: 16,
      hint: "Red walls sweep across. Stand in the gap until the doors open",
      map: [
        ".........",
        ".........",
        ".........",
        ".........",
        ".........",
      ],
      sweeps: [{ dir: "right", start: 4, every: 10, warn: 3, gaps: [[1], [3], [2]] }],
      doors: [
        { at: "0,2", to: "dg1-entry", start: "1,2 1,3" },
        { at: "8,2", to: "dg1-fork", start: "7,3 7,2" },
      ],
    },
    {
      // the hub: four ways out. East is locked (the gold key); north leads to the key; south is a secret
      id: "dg1-fork", name: "Crossroads", mode: "destination", kind: "path", beat: 5,
      map: [
        ".........",
        ".........",
        ".........",
        ".........",
        ".........",
        ".........",
        ".........",
      ],
      sentries: [{ path: "2,2 6,2 6,4 2,4" }, { path: "6,4 2,4 2,2 6,2" }],
      doors: [
        { at: "0,3", to: "dg1-hall", start: "1,3 1,4" },
        { at: "4,0", to: "dg1-lights", start: "5,1 4,1" },
        { at: "8,3", to: "dg1-ante", start: "7,4 7,3", lock: "gold" },
        { at: "4,6", to: "dg1-secret", start: "4,5 5,5" },
      ],
    },
    {
      // a collect trial: four lights between two patrols, then the doors open
      id: "dg1-lights", name: "Lamp Room", mode: "collect", kind: "trial", beat: 4,
      map: [
        ".........",
        ".o.....o.",
        ".........",
        "..o...o..",
        ".........",
      ],
      sentries: [{ path: "0,0 8,0", pingpong: true }, { path: "8,2 0,2", pingpong: true, phase: 3 }],
      doors: [
        { at: "4,4", to: "dg1-fork", start: "4,3 5,3" },
        { at: "8,1", to: "dg1-switch", start: "7,2 7,1" },
      ],
    },
    {
      // a puzzle: the way on is held by a plate. Alone, the door stays open 6 beats after you
      // step off it; with a team, only while someone stands on it
      id: "dg1-switch", name: "Switch Room", mode: "destination", kind: "puzzle", beat: 5, hold: 6,
      map: [
        ".........",
        ".........",
        ".........",
        ".........",
        ".........",
      ],
      sentries: [{ path: "5,0 5,4", pingpong: true }],
      plates: ["3,4 p"],
      doors: [
        { at: "0,2", to: "dg1-lights", start: "1,2 1,3" },
        { at: "8,2", to: "dg1-vault", start: "7,3 7,2", plate: "p" },
      ],
    },
    {
      // a puzzle: the key sits in the far corner, behind a snake; a gem hides at the top
      id: "dg1-vault", name: "Vault", mode: "destination", kind: "puzzle", beat: 5,
      map: [
        ".......",
        ".......",
        ".......",
        ".......",
        ".......",
      ],
      sentries: [{ path: "2,1 4,1 4,3 2,3", len: 3 }],
      keys: ["5,4 gold"],
      gems: ["6,0"],
      doors: [{ at: "0,1", to: "dg1-switch", start: "1,1 1,2" }],
    },
    {
      // optional: a little rain over a gem, for whoever looks
      id: "dg1-secret", name: "Hidden Cellar", mode: "destination", kind: "secret", beat: 5,
      map: [
        ".......",
        ".......",
        ".......",
        ".......",
      ],
      sweeps: [{ dir: "rain", start: 3, every: 3, warn: 2, density: 0.18, seed: 7 }],
      gems: ["6,3"],
      doors: [{ at: "3,0", to: "dg1-fork", start: "4,1 3,1" }],
    },
    {
      // a breath before the boss: nothing moves
      id: "dg1-ante", name: "Antechamber", mode: "destination", kind: "path", beat: 6,
      map: [
        ".......",
        ".......",
        ".......",
        ".......",
        ".......",
      ],
      doors: [
        { at: "0,2", to: "dg1-fork", start: "1,2 1,3" },
        { at: "6,2", to: "dg1-boss", start: "5,3 5,2" },
      ],
    },
    {
      // the boss: two phases over 40 beats (waves with gaps, then rings around a safe island),
      // with a sentry walking the edge the whole time. Live through it, then the way out opens
      id: "dg1-boss", name: "The Warden", mode: "survival", kind: "boss", beat: 4, survive: 40,
      map: [
        "...........",
        "...........",
        "...........",
        "...........",
        "...........",
        "...........",
        "...........",
      ],
      sentries: [{ path: "0,0 10,0 10,6 0,6" }],
      sweeps: [
        { dir: "down", start: 4, every: 8, count: 2, warn: 3, gaps: [[3, 4], [5, 6]] },
        { dir: "ringOut", start: 22, every: 8, count: 3, warn: 3 },
      ],
      // the island: a 3 x 2 pad right where the rings start, big enough for a whole team. The
      // waves' gaps lead toward it; stand on it while each ring goes out
      safes: [{ shape: "pad", start: 20, every: 8, count: 3, x: 4, y: 2, w: 3, h: 2, last: 6, warn: 3 }],
      doors: [
        { at: "0,3", to: "dg1-ante", start: "1,3 1,4" },
        { at: "10,3", to: "end" },
      ],
    },
  ],
};
