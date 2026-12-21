import type { WingDef } from "../../game/wing";
import { WING1 } from "./wing1";

// ---------------------------------------------------------------------------
// FIRST STEPS — what a new player opens the game into, before any menu (ui/intro.ts): four
// tiny rooms, one idea each, joined by doors. The last door leads straight into The Threshold.
// It isn't one of the Dungeon's wings (WINGS): it is played once and never listed.
//
// The doors are one-way: each room's map has its own A / B, where you stand on arrival. In the
// first three rooms nothing can hurt you, and even alternating blindly gets out in the end.
// ---------------------------------------------------------------------------

export const FIRST: WingDef = {
  id: "first",
  name: "First Steps",
  start: "first-walk",
  then: WING1,
  layout: { "first-walk": [0, 0], "first-turn": [1, 0], "first-edge": [2, 0], "first-danger": [3, 0] },
  rooms: [
    {
      // alternate the buttons and the pair walks right to the door, whichever boot goes first
      id: "first-walk", name: "Walk", mode: "destination", kind: "path", beat: 6,
      map: [
        ".......",
        ".A.....",
        ".B.....",
        ".......",
      ],
      doors: [{ at: "6,1", to: "first-turn" }],
      hint: "Press L, R, L, R… and walk to the green door",
    },
    {
      // the door is up, to the pair's left: R twice turns the pair to face it
      id: "first-turn", name: "Turn", mode: "destination", kind: "path", beat: 6,
      map: [
        ".....",
        ".....",
        ".....",
        ".A...",
        ".B...",
      ],
      doors: [{ at: "2,0", to: "first-edge" }],
      hint: "Press the same button again to turn. Try R twice",
    },
    {
      // the door is behind you and the corridor is two tiles wide: no way there without a step back
      id: "first-edge", name: "The edge", mode: "destination", kind: "path", beat: 6,
      map: [
        "..A..",
        "..B..",
      ],
      doors: [{ at: "0,1", to: "first-danger" }],
      hint: "No room to turn? At the edge a boot steps back instead",
    },
    {
      // one slow sentry between you and the door
      id: "first-danger", name: "Danger", mode: "destination", kind: "path", beat: 6,
      map: [
        ".......",
        ".A.....",
        ".B.....",
        ".......",
      ],
      sentries: [{ path: "4,0 4,3", pingpong: true }],
      doors: [{ at: "6,1", to: "end" }],
      hint: "Red is deadly. Watch where it goes, wait, then walk past",
    },
  ],
};
