import type { Mode } from "../core/types";

// ---------------------------------------------------------------------------
// THE COLOUR SYSTEM — a dark LED dance floor with neutral, cool-grey chrome.
//
// Two colours are LOCKED to a meaning, the same on the board and in every menu:
//   green (SAFE)   safe tiles · go · on · done · online · every action button
//   red   (DANGER) danger tiles · hits · alerts · errors · destructive actions
// Nothing else may be green or red: no mode, no player, no decoration.
//
// Everything else is free colour that says WHAT or WHO, never "safe" or "danger":
//   modes    each mode's accent (its lights, goal, HUD, level list)
//   players  each player's boots; you are always the first
//   gold     coins and the daily run
// The CSS custom properties in ui/styles/global.css mirror these values.
// ---------------------------------------------------------------------------

/** locked: safe tiles, and everything that means go / on / done */
export const SAFE = "#3ee07a";
/** locked: danger tiles, and everything that means hit / alert / destroy */
export const DANGER = "#ff3b4f";
/** coins and the daily run */
export const GOLD = "#ffc83d";

export const C = {
  bg: "#05070a",
  tile: "#0b0e13",
  tileEdge: "#171c24",
  /** quiet lines and empty seats */
  dim: "#5d6573",
  safe: SAFE,
  danger: DANGER,
};

/** each mode's colour: blues, amber, violet, magenta, cyan; never green or red */
export const ACCENT: Record<Mode, string> = {
  destination: "#4db2ff",
  collect: "#ffb02e",
  sequence: "#a67bff",
  survival: "#ff6ad5",
  waves: "#3de0ff",
};

/** each player's colour, in slot order: you are always the first. Never green or red */
export const PLAYER_COLORS = ["#4db2ff", "#ffd23f", "#ff6ad5", "#b18cff"];
/** your colour, solo and in the first seat */
export const YOU = PLAYER_COLORS[0];

/** a level's colour: its mode's, or gold for Endless */
export const accentOf = (def: { mode: Mode; endless?: boolean }): string => def.endless ? GOLD : ACCENT[def.mode];

/** "#rrggbb" + alpha 0..1 -> rgba() */
export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

/** a blend of two "#rrggbb" colours: k = 0 gives a, 1 gives b */
export function mix(a: string, b: string, k: number): string {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16);
  const ch = (sh: number) => Math.round(((p >> sh) & 255) * (1 - k) + ((q >> sh) & 255) * k);
  return "#" + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
