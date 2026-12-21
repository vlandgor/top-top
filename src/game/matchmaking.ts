import type { SkillId } from "./bot";

// ---------------------------------------------------------------------------
// MATCHMAKING — making a group of 4 for a dungeon (docs/design/dungeon.md). Pure: the clock
// comes in as `now` (seconds), and randomness as `rand`, so the tests step through it exactly.
//
//   idle    ── find ──▶ search ── the 4th player found ──▶ ready ── everyone ready ──▶ count ──▶ enter
//    ▲                   │  cancel                           │ not ready in time / leave
//    └───────────────────┘◀──────────────────────────────────┘ (back to searching; found players go)
//
// The group is your party (you and the friends in your lobby) plus the players found for the
// open seats. For now the players found are bots, each with a name, found one by one after a
// short delay, as a real search would. A party of 4 skips the search and goes to the ready check.
// ---------------------------------------------------------------------------

export const GROUP = 4;
/** seconds to wait for the first player found, and for each one after it: [min, max] */
export const FIRST_FIND: [number, number] = [1.5, 4.5];
export const NEXT_FIND: [number, number] = [2, 7];
/** seconds you have to press Ready; how soon a found player is ready; the moment between all
 * ready and going in (the room's own count-in follows) */
export const READY_S = 10;
export const BOT_READY: [number, number] = [0.4, 2.2];
export const COUNT_S = 1;

export type MemberKind = "you" | "friend" | "found";
export interface Member {
  kind: MemberKind;
  name: string;
  skill: SkillId;
  /** found players: when they joined (for the hello), and when they're ready in the ready check */
  joinedAt?: number;
  readyAt?: number;
}

export type Phase = "idle" | "search" | "ready" | "count";
export interface Matchmaking {
  phase: Phase;
  /** the dungeon (wing id) being searched for */
  wing: string;
  /** you first, then the friends in your lobby */
  party: Member[];
  /** players found for the open seats, in the order they joined */
  found: Member[];
  /** search: when it started and when the next player is found. ready: when it times out.
   * count: when the group enters */
  since: number;
  nextAt: number;
  until: number;
  youReady: boolean;
}

/** what a step of the clock did, for the screen to show (a hello, the ready check, the way in) */
export type MmEvent =
  | { kind: "found"; member: Member }
  | { kind: "group" }
  | { kind: "count" }
  | { kind: "enter" }
  | { kind: "timeout" };

export const newMatchmaking = (): Matchmaking => ({ phase: "idle", wing: "", party: [], found: [], since: 0, nextAt: 0, until: 0, youReady: false });

/** the names found players go by (bots for now), none twice in a group */
export const FOUND_NAMES = ["Mira", "Kestrel", "Orbit", "Nova", "Juno", "Wren", "Pip", "Sable", "Rook", "Echo", "Tally", "Vesper", "Quill", "Lumen", "Fable", "Ozzy"];

const between = (r: () => number, [a, b]: [number, number]) => a + (b - a) * r();
/** the whole group, in seat order: you, your friends, then the players found */
export const group = (m: Matchmaking): Member[] => [...m.party, ...m.found];
/** how many seats are still open */
export const toFind = (m: Matchmaking): number => Math.max(0, GROUP - m.party.length - m.found.length);
export const searching = (m: Matchmaking): boolean => m.phase === "search";
/** seconds since the search started */
export const elapsed = (m: Matchmaking, now: number): number => Math.max(0, now - m.since);

/**
 * Start looking for a group for `wing` with your party (you first). A full party goes straight
 * to the ready check.
 */
export function find(m: Matchmaking, wing: string, party: Member[], now: number, rand: () => number = Math.random): MmEvent[] {
  m.wing = wing; m.party = party.slice(0, GROUP); m.found = []; m.youReady = false; m.since = now;
  if (toFind(m) === 0) return toReady(m, now, rand);
  m.phase = "search";
  m.nextAt = now + between(rand, FIRST_FIND);
  return [];
}

/** stop looking, or leave the ready check: the found players go */
export function cancel(m: Matchmaking): void {
  m.phase = "idle"; m.found = []; m.youReady = false;
}

/** you pressed Ready */
export function ready(m: Matchmaking, now: number): MmEvent[] {
  if (m.phase !== "ready") return [];
  m.youReady = true;
  return allReady(m, now) ? toCount(m, now) : [];
}

/** whether a member is ready now: you when you've pressed it, a friend or a found player in a moment */
export function isReady(m: Matchmaking, who: Member, now: number): boolean {
  return who.kind === "you" ? m.youReady : (who.readyAt ?? Infinity) <= now;
}
const allReady = (m: Matchmaking, now: number) => group(m).every(x => isReady(m, x, now));

/** the clock moved on: find the next player, start the ready check, count in, or time out */
export function step(m: Matchmaking, now: number, rand: () => number = Math.random): MmEvent[] {
  const out: MmEvent[] = [];
  if (m.phase === "search" && now >= m.nextAt) {
    const taken = new Set(group(m).map(x => x.name));
    const free = FOUND_NAMES.filter(n => !taken.has(n));
    const name = free[Math.floor(rand() * free.length)] ?? `Player ${m.found.length + 2}`;
    // found players play well: most at the top skill, some a notch below
    const member: Member = { kind: "found", name, skill: rand() < 0.75 ? "hard" : "normal", joinedAt: now };
    m.found.push(member);
    out.push({ kind: "found", member });
    if (toFind(m) === 0) out.push(...toReady(m, now, rand));
    else m.nextAt = now + between(rand, NEXT_FIND);
  } else if (m.phase === "ready") {
    if (allReady(m, now)) out.push(...toCount(m, now));
    else if (now >= m.until) {
      // not ready in time: the found players go, and the search starts over
      m.found = []; m.youReady = false; m.phase = "search"; m.since = now;
      m.nextAt = now + between(rand, FIRST_FIND);
      out.push({ kind: "timeout" });
    }
  } else if (m.phase === "count" && now >= m.until) {
    m.phase = "idle";
    out.push({ kind: "enter" });
  }
  return out;
}

function toReady(m: Matchmaking, now: number, rand: () => number): MmEvent[] {
  m.phase = "ready"; m.until = now + READY_S; m.youReady = false;
  for (const x of group(m)) if (x.kind !== "you") x.readyAt = now + between(rand, BOT_READY);
  return [{ kind: "group" }];
}
function toCount(m: Matchmaking, now: number): MmEvent[] {
  m.phase = "count"; m.until = now + COUNT_S;
  return [{ kind: "count" }];
}
