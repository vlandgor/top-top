// ---------------------------------------------------------------------------
// SAVE — cleared levels, attempts, coins and settings, kept in localStorage. How progression and
// saves should finally work is still open; this is the simplest thing that works offline.
// ---------------------------------------------------------------------------
export interface Save {
  /** best clear per level: fewest presses, then fewest ticks */
  done?: Record<string, { presses: number; ticks: number }>;
  attempts?: Record<string, number>;
  /** the game mode last chosen on the modes screen */
  lastMode?: "destination" | "collect" | "sequence" | "survival" | "waves";
  /** co-op: the team's fastest clear in ticks, by "room id/players" */
  roomBest?: Record<string, number>;
  /** co-op: the room last chosen in the lobby */
  roomId?: string;
  /** co-op: the lobby's other three slots as last set up: "open" or a bot skill */
  roomSlots?: string[];
  /** the boot skin you wear (render/skins.ts) */
  skin?: string;
  /** the language picked in Settings; left out, the phone's language (i18n) */
  lang?: string;
  /** 0 = sound effects off */
  sfx?: number;
  /** 0 = music off */
  music?: number;
  /** the coin balance (storage/wallet.ts); left out, a new player's START_COINS */
  coins?: number;
  /** the paid modes this player has unlocked (storage/wallet.ts) */
  owned?: string[];
  /** Endless: the most coins one run earned */
  endlessBest?: number;
  /** Endless: the day of the last run (YYYY-MM-DD, the phone's own date), and what it earned */
  endlessDay?: string;
  endlessToday?: number;
  /** dev builds: 1 = every level, mode and room open (storage/wallet.ts unlockAll); progress is untouched */
  devAll?: number;
  /** the Dungeon: each wing in progress, where it was left (game/wing.ts WingState) */
  wings?: Record<string, import("../game/wing").WingState>;
  /** the Dungeon: each wing cleared, its fewest hits, and every gem ever found in it ("room/index") */
  wingsDone?: Record<string, { hits: number; gems: string[] }>;
  /** friends: rooms cleared per mode, as a friend last showed it while online (by friend id) */
  fprog?: Record<string, number[]>;
  /** friends: what you've played with each (by player id): rooms and wings played, cleared, bosses beaten */
  together?: Record<string, { played: number; cleared: number; bosses: number }>;
  /** people you played with lately (newest first, at most 12), for Add a friend */
  recent?: { id: string; name: string; at: number; where: string }[];
}

const SAVE_KEY = "topTop.v1";
export const save: Save = loadSave();

function loadSave(): Save {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || "{}"); return s && typeof s === "object" ? s : {}; }
  catch { return {}; }                    // storage can be blocked or empty: play on without it
}
export function writeSave(){ try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* full or blocked */ } }
/**
 * Back to a new player: levels, best times, attempts, coins, co-op bests and the lobby, today's
 * Endless run. Settings (sound, language, the dev switch) and the boots you wear stay. Paid
 * modes stay too, as they will be bought with real money, except where unlocking is free for
 * now (the dev build: keepOwned false).
 */
export function resetSave(keepOwned = true){
  const { sfx, music, skin, lang, owned, devAll } = save;
  for (const k of Object.keys(save) as (keyof Save)[]) delete save[k];
  if (sfx !== undefined) save.sfx = sfx;
  if (music !== undefined) save.music = music;
  if (skin !== undefined) save.skin = skin;
  if (lang !== undefined) save.lang = lang;
  if (devAll !== undefined) save.devAll = devAll;
  if (keepOwned && owned !== undefined) save.owned = owned;
  writeSave();
}
