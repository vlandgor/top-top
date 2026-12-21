import type { Mode } from "../core/types";
import { isBoss, ROOMS, roomsOf } from "../levels/rooms";
import { WINGS } from "../levels/wings";
import { setWearCheck, SKINS } from "../render/skins";
import { save, writeSave } from "../storage/save";
import { ownsMode, unlockAll } from "../storage/wallet";
import { FREE_MODES } from "./economy";
import { today } from "./endless";
import { isCleared } from "./session";

// ---------------------------------------------------------------------------
// UNLOCKS — how each pair of boots is earned. Skins are never sold: each one says something
// about how you play. Five tiers, each with its colour:
//
//   starter   yours from the start (Classic, Two-Tone, Polka)
//   feat      something hard done once: a mode's boss, a wing with no fall, a 7-day streak of
//             the daily run, every free room
//   friends   played with friends: 25 rooms in a group, a wing with 3 friends
//   prestige  the medals (not built yet: shown, never earned until they are)
//   pack      comes with a paid mode (Survival: Heatwave and Ember; Waves: Tide)
//
// The dev build's Unlock everything opens every skin too. A skin earned and not yet shown gets the
// New boots card after the result screen (ui/skins.ts); `save.skinsSeen` keeps the ones shown.
// ---------------------------------------------------------------------------

export type Tier = "starter" | "feat" | "friends" | "prestige" | "pack";
export const TIERS: Tier[] = ["starter", "feat", "friends", "prestige", "pack"];
export const TIER_COLOR: Record<Tier, string> = {
  starter: "#8a93a3", feat: "#4db2ff", friends: "#ff6ad5", prestige: "#ffc83d", pack: "#a67bff",
};

/** what earns a skin: what the requirement says, and how far you are (null: nothing to count) */
export type Need =
  | { kind: "start" }
  | { kind: "boss"; mode: Mode }
  | { kind: "noFall"; wing: string }
  | { kind: "streak"; days: number }
  | { kind: "freeRooms" }
  | { kind: "withFriends"; rooms: number }
  | { kind: "wingFour" }
  | { kind: "medals"; what: "bossTime" | "allMedals" }
  | { kind: "pack"; mode: Mode };

export const NEEDS: Record<string, { tier: Tier; need: Need }> = {
  classic: { tier: "starter", need: { kind: "start" } },
  twotone: { tier: "starter", need: { kind: "start" } },
  dots: { tier: "starter", need: { kind: "start" } },
  racer: { tier: "feat", need: { kind: "boss", mode: "destination" } },
  checker: { tier: "feat", need: { kind: "boss", mode: "collect" } },
  zigzag: { tier: "feat", need: { kind: "boss", mode: "sequence" } },
  flames: { tier: "feat", need: { kind: "noFall", wing: WINGS[0].id } },
  camo: { tier: "feat", need: { kind: "streak", days: 7 } },
  tiger: { tier: "feat", need: { kind: "freeRooms" } },
  stars: { tier: "friends", need: { kind: "withFriends", rooms: 25 } },
  circuit: { tier: "friends", need: { kind: "wingFour" } },
  galaxy: { tier: "prestige", need: { kind: "medals", what: "bossTime" } },
  summit: { tier: "prestige", need: { kind: "medals", what: "allMedals" } },
  heatwave: { tier: "pack", need: { kind: "pack", mode: "survival" } },
  ember: { tier: "pack", need: { kind: "pack", mode: "survival" } },
  tide: { tier: "pack", need: { kind: "pack", mode: "waves" } },
};
/** the pairs everyone has from the start */
export const STARTERS = Object.keys(NEEDS).filter(id => NEEDS[id].tier === "starter");
export const tierOf = (id: string): Tier => NEEDS[id]?.tier ?? "starter";

const freeRooms = () => FREE_MODES.flatMap(m => roomsOf(m));
/** the rooms cleared in a group (2–4 players: a group is you and friends) */
export function roomsWithFriends(): number {
  const ids = new Set(ROOMS.map(r => r.id)), got = new Set<string>();
  for (const k of Object.keys(save.roomBest || {})) {
    const [id, n] = k.split("/");
    if (ids.has(id) && Number(n) >= 2) got.add(id);
  }
  return got.size;
}
/** the daily run: the longest run of days in a row, and the one going now */
export const bestStreak = () => Math.max(save.streak?.best ?? 0, save.streak?.n ?? 0);

/** how far you are toward a skin; null where there's nothing to count (start, packs, medals) */
export function progress(id: string): { have: number; of: number } | null {
  const n = NEEDS[id]?.need;
  if (!n) return null;
  switch (n.kind) {
    case "boss": { const b = roomsOf(n.mode).find(isBoss); return { have: b && isCleared(b.id) ? 1 : 0, of: 1 }; }
    case "noFall": return { have: save.wingsDone?.[n.wing]?.hits === 0 ? 1 : 0, of: 1 };
    case "streak": return { have: Math.min(n.days, bestStreak()), of: n.days };
    case "freeRooms": { const all = freeRooms(); return { have: all.filter(d => isCleared(d.id)).length, of: all.length }; }
    case "withFriends": return { have: Math.min(n.rooms, roomsWithFriends()), of: n.rooms };
    case "wingFour": return { have: save.wingFour ? 1 : 0, of: 1 };
    default: return null;
  }
}

/** whether you own a skin: earned, come with a mode you own, or the dev build's Unlock everything */
export function hasSkin(id: string): boolean {
  const n = NEEDS[id]?.need;
  if (!n) return false;
  if (n.kind === "start") return true;
  if (unlockAll()) return true;
  if (n.kind === "pack") return ownsMode(n.mode);
  if (n.kind === "medals") return false;            // medals aren't built yet
  const p = progress(id);
  return !!p && p.have >= p.of;
}
export const ownedSkins = () => SKINS.filter(s => hasSkin(s.id));

/**
 * Skins earned and not yet shown (none while Unlock everything is on). The first time this runs
 * on a save (before skins were earned), every skin already owned counts as shown: nothing floods in.
 */
export function newSkins(): string[] {
  if (unlockAll()) return [];
  if (!save.skinsSeen) { save.skinsSeen = ownedSkins().map(s => s.id); writeSave(); return []; }
  return ownedSkins().map(s => s.id).filter(id => !save.skinsSeen!.includes(id));
}
export function markSeen(id: string){
  save.skinsSeen = [...new Set([...(save.skinsSeen || []), id])];
  writeSave();
}

// ---- what the game tells this module ---------------------------------------------------------
/** the day before `day` (YYYY-MM-DD) */
export function dayBefore(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return today(new Date(y, m - 1, d - 1));
}
/** a daily run was started on `day`: the streak goes on from yesterday, or starts again */
export function playedDaily(day: string){
  const s = save.streak;
  if (s?.day === day) return;
  const n = s && s.day === dayBefore(day) ? s.n + 1 : 1;
  save.streak = { day, n, best: Math.max(s?.best ?? 0, n) };
}
/** a wing was cleared: with 3 friends in the group, that's Circuit */
export function clearedWing(friends: number){
  if (friends >= 3) save.wingFour = 1;
}

/** skins you haven't earned can't be worn (render/skins.ts mySkin falls back to Classic) */
export function initUnlocks(){ setWearCheck(hasSkin); }
