import type { WingDef } from "../../game/wing";
import { WING1 } from "./wing1";

// ---------------------------------------------------------------------------
// FIRST STEPS — what a new player opens the game into, before any menu (ui/intro.ts): six small
// rooms, each a locked door and one skill that opens it. The last door leads straight into The
// Threshold. It isn't one of the Dungeon's wings (WINGS): it is played once and never listed.
//
// The lights are placed so that only the room's skill gets them all. The doors are one-way:
// each room's map has its own A / B, where you stand on arrival. In the first four rooms
// nothing can hurt you. `hint` is a tip, shown only to a player who is stuck; the test has none.
// ---------------------------------------------------------------------------

export const FIRST: WingDef = {
  id: "first",
  name: "First Steps",
  start: "first-wake",
  then: WING1,
  layout: { "first-wake": [0, 0], "first-walk": [1, 0], "first-turn": [2, 0], "first-edge": [3, 0], "first-danger": [4, 0], "first-test": [5, 0] },
  rooms: [
    {
      // a dark floor and two sleeping boots. One press of each, in either order, lights both tiles
      id: "first-wake", name: "Wake up", mode: "collect", kind: "path", beat: 6, wake: true,
      map: [
        "......",
        ".Ao...",
        ".Bo...",
        "......",
      ],
      doors: [{ at: "4,1", to: "first-walk" }],
      hint: "Press the button that glows",
    },
    {
      // three lights in a line: alternating walks over them all, whichever boot goes first
      id: "first-walk", name: "Walk", mode: "collect", kind: "path", beat: 6,
      map: [
        ".........",
        ".A.o.o...",
        ".B..o....",
        ".........",
      ],
      doors: [{ at: "8,1", to: "first-turn" }],
      hint: "Press L, R, L, R… to walk",
    },
    {
      // four lights around the pair: either button, pressed again and again, goes round them all
      id: "first-turn", name: "Turn", mode: "collect", kind: "path", beat: 6,
      map: [
        "......",
        "......",
        ".oAo..",
        ".oBo..",
        "......",
        "......",
      ],
      doors: [{ at: "5,2", to: "first-edge" }],
      hint: "Press the same button again and again to turn",
    },
    {
      // a corridor two tiles wide with a light at each end: no way back without a step back
      id: "first-edge", name: "The edge", mode: "collect", kind: "path", beat: 6,
      map: [
        "o.A..",
        "..B.o",
      ],
      doors: [{ at: "4,0", to: "first-danger" }],
      hint: "At the edge a boot steps back. Use it to turn around",
    },
    {
      // one slow sentry down the middle, a light behind it and the door on your side: cross twice
      id: "first-danger", name: "Danger", mode: "collect", kind: "path", beat: 6,
      map: [
        "...o.....",
        ".A.......",
        ".B.....o.",
        ".........",
      ],
      sentries: [{ path: "5,0 5,3", pingpong: true }],
      doors: [{ at: "0,3", to: "first-test" }],
      hint: "Red is deadly. Watch where it goes, wait, then walk past",
    },
    {
      // everything at once, with no help
      id: "first-test", name: "The test", mode: "collect", kind: "trial", beat: 5,
      map: [
        "o........",
        ".A....o..",
        ".B.......",
        "...o....o",
        "......o..",
      ],
      sentries: [{ path: "3,0 3,4", pingpong: true }, { path: "7,4 7,0", pingpong: true }],
      doors: [{ at: "8,1", to: "end" }],
    },
  ],
};
