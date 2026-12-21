import type { Boot, Level, Vec } from "../core/types";
import { dirBetween, DIRS } from "../core/dirs";
import { beatOf, dangerAt } from "./hazards";
import { itemLive, nextTileOf } from "./rules";
import { pressPair, roomMet, type Room } from "./room";

// ---------------------------------------------------------------------------
// BOTS — stand-in teammates, so co-op rooms can be played and tested solo. A bot steers one
// pair through the same pressPair() a person does, one decision per tick.
//
// How it thinks: a short breadth-first look ahead (HORIZON ticks) over its own pair, using the
// real rules and the real hazard schedule, finds how soon it could reach each light. It goes
// for the soonest one that another bot hasn't claimed and that a teammate isn't clearly closer
// to, follows that route, and thinks again when the light is gone or it slipped. With nothing
// reachable it just finds a way to stay alive.
//
// Skill is three knobs: how fast it presses, how long it takes to react to a new goal, and how
// often a press goes to the wrong boot (which can cost the team a life, like a person's slip).
// Everything random comes from a seed, so a match replays the same way.
//
// In a dungeon room (doors.ts), once the room's objective is met (or there is none), a bot has
// other jobs, in this order: pick up a key lying in this room (keys open doors anywhere in the wing); hold a plate
// down so the others can go through its door (the nearest bot does it), or, when the person
// is the one on the plate, go through that door; go to its `dest` door if it has one (the
// tests give the lead bot a route); and otherwise follow the person it plays with (`lead`).
// It never steps onto an open door it wasn't sent to: the first pair through takes the team.
// ---------------------------------------------------------------------------

/** one decision per tick: 0 wait, 1 press the left boot, 2 press the right boot (as in the solver) */
export type Action = 0 | 1 | 2;

export type SkillId = "easy" | "normal" | "hard";
export interface Skill {
  /** ticks between presses at the fastest. 2 is a quick human */
  pace: number;
  /** ticks it waits before acting on a new goal */
  react: number;
  /** chance that a press goes to the wrong boot */
  slip: number;
}
// paces of 625 / 500 / 375 ms a press: Hard keeps up with a quick player, Normal with a relaxed one
export const SKILLS: Record<SkillId, Skill> = {
  easy: { pace: 5, react: 5, slip: 0.03 },
  normal: { pace: 4, react: 3, slip: 0.02 },
  hard: { pace: 3, react: 1, slip: 0 },
};

/** how far ahead a bot looks: 40 ticks, 5 s */
const HORIZON = 40;
/** extra ticks a light "costs" when someone else is on it */
const CLAIMED = 40, CLOSER = 16;

/** `states[i]` is where the pair should be standing (its pairId) before `acts[i]` */
interface Plan { tick0: number; acts: Action[]; states: number[]; target: number; i: number; order?: number }

// ---- the look-ahead's working memory -------------------------------------------------------
// A plan looks at tens of thousands of positions, and it runs on the phone in the middle of a
// frame. So positions are plain numbers in reused arrays: no objects, no string keys.
//
// A pair's place is one number, its pairId: the left boot's tile * 8 + the direction from it to
// the right boot. Nodes are rows of the N arrays; each tick's layer is a run of rows. Within a
// layer, `mark` finds the node already standing in the same place with the same wait left.
interface Tables { moves: Int32Array; items: Uint8Array }
const tables = new WeakMap<Level, Tables>();
/** per level: where each press takes each pair (filled in as asked, stored + 1), and which tiles have items */
function tablesOf(lv: Level): Tables {
  let t = tables.get(lv);
  if (!t) {
    t = { moves: new Int32Array(lv.w * lv.h * 16), items: new Uint8Array(lv.w * lv.h) };
    for (const k of lv.itemsAt.keys()) t.items[k] = 1;
    tables.set(lv, t);
  }
  return t;
}
const pairId = (lv: Level, boots: readonly [Vec, Vec]) => (boots[0].y * lv.w + boots[0].x) * 8 + dirBetween(boots[0], boots[1]);
/** the right boot's tile */
const tileB = (lv: Level, id: number) => (id >> 3) + DIRS[id & 7].y * lv.w + DIRS[id & 7].x;
function moved(lv: Level, tb: Tables, id: number, who: Boot): number {
  const at = id * 2 + who, known = tb.moves[at];
  if (known) return known - 1;
  const a = id >> 3, b = tileB(lv, id);
  const boots: [Vec, Vec] = [{ x: a % lv.w, y: Math.floor(a / lv.w) }, { x: b % lv.w, y: Math.floor(b / lv.w) }];
  const to = nextTileOf(lv, boots, who);
  boots[who] = { x: to.x, y: to.y };
  const next = pairId(lv, boots);
  tb.moves[at] = next + 1;
  return next;
}
let cap = 1 << 14;
let nId = new Int32Array(cap), nParent = new Int32Array(cap), nPresses = new Uint16Array(cap), nSince = new Uint8Array(cap), nAct = new Uint8Array(cap);
let mark = new Int32Array(0);
function grow(){
  cap *= 2;
  const more = <T extends Int32Array | Uint16Array | Uint8Array>(old: T): T => { const n = new (old.constructor as new (n: number) => T)(cap); n.set(old); return n; };
  nId = more(nId); nParent = more(nParent); nPresses = more(nPresses); nSince = more(nSince); nAct = more(nAct);
}
/** start a search from where the pair stands: node 0. Returns the layer count so far, 1 */
function begin(lv: Level, id: number, since: number, pace: number): number {
  const size = lv.w * lv.h * 8 * (pace + 1);
  if (mark.length < size) mark = new Int32Array(size);
  mark.fill(-1, 0, size);
  nId[0] = id; nSince[0] = since; nParent[0] = -1; nAct[0] = 0; nPresses[0] = 0;
  return 1;
}
/** add a node to the layer that starts at `lo`; the same place keeps the one with fewer presses */
function add(n: number, lo: number, pace: number, id: number, since: number, parent: number, act: Action, presses: number): number {
  const k = id * (pace + 1) + since, old = mark[k];
  const at = old >= lo ? old : n;
  if (at === old && presses >= nPresses[old]) return n;
  if (at === n && n >= cap) grow();
  mark[k] = at; nId[at] = id; nSince[at] = since; nParent[at] = parent; nAct[at] = act; nPresses[at] = presses;
  return at === n ? n + 1 : n;
}
/** the route to a node: what to press each tick, and where the pair stands before each */
function route(node: number, last?: Action): { acts: Action[]; states: number[] } {
  const acts: Action[] = [], states: number[] = [];
  if (last !== undefined) { acts.push(last); states.push(nId[node]); }
  for (let c = node; nParent[c] >= 0; c = nParent[c]) { acts.push(nAct[c] as Action); states.push(nId[nParent[c]]); }
  return { acts: acts.reverse(), states: states.reverse() };
}

/** a small seeded random generator (mulberry32) */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** moving is tried before waiting */
const ORDER: readonly Action[] = [1, 2, 0];

/** of a layer's nodes, the first with the fewest presses */
function fewest(lo: number, hi: number): number {
  let m = lo;
  for (let c = lo + 1; c < hi; c++) if (nPresses[c] < nPresses[m]) m = c;
  return m;
}
/** of a layer's nodes, the first that stands nearest any of the tiles (then with fewer presses) */
function nearest(lv: Level, lo: number, hi: number, tiles: readonly Vec[], thenFewest = false): number {
  let m = lo, md = Infinity;
  for (let c = lo; c < hi; c++) {
    const a = nId[c] >> 3, b = tileB(lv, nId[c]);
    const ax = a % lv.w, ay = (a - ax) / lv.w, bx = b % lv.w, by = (b - bx) / lv.w;
    let d = Infinity;
    for (const q of tiles) d = Math.min(d, Math.max(Math.abs(ax - q.x), Math.abs(ay - q.y)), Math.max(Math.abs(bx - q.x), Math.abs(by - q.y)));
    if (d < md || (thenFewest && d === md && d < Infinity && nPresses[c] < nPresses[m])) { m = c; md = d; }
  }
  return m;
}

const cheb = (p: Vec, q: Vec) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y));
const same = (p: Vec, q: Vec) => p.x === q.x && p.y === q.y;

// ---- dungeon rooms: jobs between the things to do -----------------------------------------
/** a job in a dungeon room: tiles to reach (any of them), and whether to stay once on one */
interface Job { id: number; tiles: Vec[]; hold: boolean }
/** job ids, kept as the plan's target: a changed job means a new plan */
const KEY = -10, PLATE = -20, THROUGH = -30, DEST = -40, FOLLOW = -50, GOAL = -60;
const on = (p: { boots: Vec[] }, q: Vec) => p.boots.some(b => same(b, q));

export class Bot {
  /** the light this bot is going for, or -1. Other bots read it to split the work */
  target = -1;
  private plan: Plan | null = null;
  private rand: () => number;

  /** a dungeon room's door to head for, by where it leads (set by the tests for a lead bot) */
  dest: string | null = null;

  constructor(readonly me: number, readonly skill: Skill, seed: number, readonly lead = 0) { this.rand = rng(seed); }

  /** this tick's action. `team` is every bot in the room, for their claims */
  act(room: Room, team: readonly (Bot | null)[]): Action {
    const p = room.pairs[this.me];
    if (room.status !== "play" || !p.alive || p.home) { this.plan = null; this.target = -1; return 0; }
    // Destination outside the dungeon: the goal is the job (every pair has to get home)
    const goal = !room.lv.doors.length && room.lv.goal ? { id: GOAL, tiles: [room.lv.goal], hold: false } : null;
    const job = goal ?? (room.lv.doors.length && roomMet(room) ? this.job(room, team) : null);
    if (job) { if (!this.valid(room) || this.plan?.target !== job.id) this.seek(room, job); }
    else if (!this.valid(room)) this.think(room, team);
    const pl = this.plan;
    if (!pl || pl.i >= pl.acts.length) { this.plan = null; return 0; }
    let a = pl.acts[pl.i++];
    if (a && this.rand() < this.skill.slip) { a = a === 1 ? 2 : 1; this.plan = null; }   // a slip: rethink after it
    return a;
  }

  /** is the plan still the one to follow: on schedule, where it expected, the light still there */
  private valid(room: Room): boolean {
    const pl = this.plan, p = room.pairs[this.me];
    if (!pl || pl.i >= pl.acts.length || pl.tick0 + pl.i !== room.tick) return false;
    if (pl.target >= 0 && room.taken[pl.target]) return false;
    if (pl.order !== undefined && pl.order !== room.nextOrder) return false;
    return pl.states[pl.i] === pairId(room.lv, p.boots);
  }

  /** plan a route. `react`: ticks of standing still first, the time it takes to decide */
  private think(room: Room, team: readonly (Bot | null)[], react = this.skill.react): void {
    const lv = room.lv, p = room.pairs[this.me], { pace } = this.skill;
    const T = room.tick, tb = tablesOf(lv);
    // Sequence: a light out of turn is a fall, so it counts as deadly; only the next one is a goal
    const ordered = new Map<number, Uint8Array>();
    const badAt = (tick: number): Uint8Array => {
      const danger = dangerAt(lv, tick);
      if (!lv.ordered) return danger;
      const beat = beatOf(lv, tick);
      let m = ordered.get(beat);
      if (!m) {
        ordered.set(beat, m = danger.slice());
        lv.items.forEach((it, i) => { if (it.order && it.order !== room.nextOrder && !room.taken[i] && itemLive(it, beat)) m![it.y * lv.w + it.x] = 1; });
      }
      return m;
    };
    /** light -> how to be standing on it soonest: the node before, and the press that gets there */
    const first = new Map<number, { from: number; act: Action; t: number }>();
    let n = begin(lv, pairId(lv, p.boots), p.lastMoveTick < 0 ? pace : Math.min(pace, T - p.lastMoveTick), pace);
    let lo = 0;                                            // this tick's layer is [lo, hi)
    /** the deepest layer anything was still alive in, for when nothing lives to the horizon */
    let aliveLo = 0, aliveHi = 1;
    for (let t = 0; t < HORIZON && lo < n; t++) {
      const hi = n, beat = beatOf(lv, T + t), now = badAt(T + t), soon = badAt(T + t + 1);
      for (let c = lo; c < hi; c++) {
        const since = nSince[c], from = nId[c];
        // moving is tried before waiting, so of equally quick routes the kept one moves early
        for (let k = 0; k < 3; k++) {
          const act = ORDER[k];
          if (act && (since < pace || t < react)) continue;
          const id = act ? moved(lv, tb, from, act === 1 ? 0 : 1) : from;
          const a = id >> 3, b = tileB(lv, id);
          if (act && (now[a] || now[b])) continue;
          if (soon[a] || soon[b]) continue;
          if (tb.items[a] || tb.items[b]) for (const q of [a, b]) for (const i of lv.itemsAt.get(q) || [])
            if (!room.taken[i] && !first.has(i) && itemLive(lv.items[i], beat) && (!lv.items[i].order || lv.items[i].order === room.nextOrder)) first.set(i, { from: c, act, t });
          n = add(n, hi, pace, id, act ? 1 : Math.min(pace, since + 1), c, act, nPresses[c] + (act ? 1 : 0));
        }
      }
      lo = hi;
      if (n > hi) { aliveLo = hi; aliveHi = n; }
    }

    // pick a light: soonest, unless another bot has it or a teammate is clearly closer
    let best: { from: number; act: Action; score: number; item: number } | null = null;
    for (const [i, { from, act, t }] of first) {
      const it = lv.items[i];
      let score = t;
      if (team.some(o => o && o !== this && o.target === i)) score += CLAIMED;
      const myD = Math.min(cheb(p.boots[0], it), cheb(p.boots[1], it));
      room.pairs.forEach((o, j) => {
        if (j === this.me || !o.alive || team[j]) return;            // bots are handled by claims
        if (Math.min(cheb(o.boots[0], it), cheb(o.boots[1], it)) < myD) score += CLOSER;
      });
      if (!best || score < best.score) best = { from, act, score, item: i };
    }
    // nothing in reach: of the routes still alive at the horizon, the one that ends nearest an
    // open light (an unclaimed one if there is any), followed for a few steps
    let end = -1;
    if (!best && lo < n) {
      const open = lv.items.map((_, i) => i).filter(i => !room.taken[i] && itemLive(lv.items[i], beatOf(lv, T)) && (!lv.items[i].order || lv.items[i].order === room.nextOrder));
      const free = open.filter(i => !team.some(o => o && o !== this && o.target === i));
      const goals = (free.length ? free : open).map(i => lv.items[i]);
      // nothing to collect at all (Survival): the safe route with the fewest presses, so it holds still when it can
      end = goals.length ? nearest(lv, lo, n, goals) : fewest(lo, n);
    }
    if (!best && end < 0) {
      // no way to live through the next few seconds while standing still to decide: decide at once
      if (react) return this.think(room, team, 0);
      // still none: the route that lives longest, and think again on the way
      end = fewest(aliveLo, aliveHi);
      if (end === 0) { this.plan = null; this.target = -1; return; }
    }
    const { acts, states } = best ? route(best.from, best.act) : route(end);
    if (!best) acts.length = Math.min(acts.length, pace * 3);
    this.plan = { tick0: T, acts, states, target: best ? best.item : -1, i: 0, order: lv.ordered ? room.nextOrder : undefined };
    this.target = best ? best.item : -1;
  }

  /** what to do in a dungeon room once its objective is met, or null to fall back on `think` */
  private job(room: Room, team: readonly (Bot | null)[]): Job | null {
    const lv = room.lv, me = room.pairs[this.me];
    // a key lying in this room: every key opens a door somewhere in the wing, so take it
    const key = lv.keys.find(k => !room.keys.includes(k.id));
    if (key) return { id: KEY, tiles: [key], hold: false };
    // plates: someone holds, someone goes through. The lead (the person; in the tests, a bot
    // standing in for them) picks the way and never holds a plate
    const leads = (j: number) => j === this.lead || !team[j];
    if (!leads(this.me)) for (const pl of lv.plates) {
      const door = lv.doors.find(d => d.plate === pl.id);
      if (!door) continue;
      // the person is holding it: go through, and take the team with you
      if (room.pairs.some((p, j) => p.alive && leads(j) && on(p, pl))) return { id: THROUGH, tiles: [door], hold: false };
      // the nearest bot holds it, unless another bot already does
      if (room.pairs.some((p, j) => j !== this.me && p.alive && on(p, pl)) && !on(me, pl)) continue;
      const d = (j: number) => !leads(j) && team[j] && room.pairs[j].alive ? Math.min(cheb(room.pairs[j].boots[0], pl), cheb(room.pairs[j].boots[1], pl)) : Infinity;
      const nearest = room.pairs.map((_, j) => j).reduce((m, j) => (d(j) < d(m) ? j : m));
      if (nearest === this.me) return { id: PLATE, tiles: [pl], hold: true };
    }
    if (this.dest) {
      const d = lv.doors.find(x => x.to === this.dest);
      if (d) return { id: DEST, tiles: [d], hold: false };
    }
    // follow the person: any tile next to their boots
    const lead = room.pairs[this.lead];
    if (!lead || this.lead === this.me || !lead.alive) return null;
    const near: Vec[] = [];
    for (const b of lead.boots) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const q = { x: b.x + dx, y: b.y + dy };
      if (q.x < 0 || q.y < 0 || q.x >= lv.w || q.y >= lv.h || lv.doors.some(d => same(d, q)) || lead.boots.some(o => same(o, q))) continue;
      near.push(q);
    }
    if (near.some(q => on(me, q))) return { id: FOLLOW, tiles: near, hold: true };
    return { id: FOLLOW, tiles: near, hold: false };
  }

  /**
   * Plan a route to a job's tiles with the same look-ahead as `think`, never stepping onto an
   * open door that isn't one of them. Already there and holding: the safe way to stay, pressing
   * as little as it can (a plate must keep a boot on it).
   */
  private seek(room: Room, job: Job): void {
    const lv = room.lv, p = room.pairs[this.me], { pace } = this.skill, T = room.tick;
    const tb = tablesOf(lv);
    const goal = new Uint8Array(lv.w * lv.h), shut = new Uint8Array(lv.w * lv.h);
    for (const q of job.tiles) goal[q.y * lv.w + q.x] = 1;
    // never onto a door that isn't the job, open or not: it may open on the way, and the first
    // pair through takes the whole team
    for (const d of lv.doors) if (!goal[d.y * lv.w + d.x]) shut[d.y * lv.w + d.x] = 1;
    const at = pairId(lv, p.boots);
    const holding = job.hold && !!(goal[at >> 3] || goal[tileB(lv, at)]);
    let n = begin(lv, at, p.lastMoveTick < 0 ? pace : Math.min(pace, T - p.lastMoveTick), pace);
    let lo = 0, aliveLo = 0, aliveHi = 1;
    let found: { from: number; act: Action } | null = null;
    for (let t = 0; t < HORIZON && lo < n && !found; t++) {
      const hi = n, now = dangerAt(lv, T + t), soon = dangerAt(lv, T + t + 1);
      search: for (let c = lo; c < hi; c++) {
        const since = nSince[c];
        for (let k = 0; k < 3; k++) {
          const act = ORDER[k];
          if (act && since < pace) continue;
          const id = act ? moved(lv, tb, nId[c], act === 1 ? 0 : 1) : nId[c];
          const a = id >> 3, b = tileB(lv, id);
          if (act && (shut[a] || shut[b] || now[a] || now[b])) continue;
          if (soon[a] || soon[b]) continue;
          const there = goal[a] || goal[b];
          if (holding && !there) continue;                     // holding: never step off
          if (!holding && there) { found = { from: c, act }; break search; }
          n = add(n, hi, pace, id, act ? 1 : Math.min(pace, since + 1), c, act, nPresses[c] + (act ? 1 : 0));
        }
      }
      lo = hi;
      if (n > hi) { aliveLo = hi; aliveHi = n; }
    }
    // not there within the look-ahead: of the safe routes, the one that ends nearest the job
    // (holding: they all end on it, so the one pressing least), and think again on the way
    let end = 0;
    if (!found) end = holding ? fewest(aliveLo, aliveHi) : nearest(lv, aliveLo, aliveHi, job.tiles, true);
    if (!found && end === 0) { this.plan = { tick0: T, acts: [0], states: [at], target: job.id, i: 0 }; this.target = -1; return; }
    const { acts, states } = found ? route(found.from, found.act) : route(end);
    // following a moving person, or holding: look again soon
    if (!found || job.id === FOLLOW) acts.length = Math.min(acts.length, pace * 3);
    this.plan = { tick0: T, acts, states, target: job.id, i: 0 };
    this.target = -1;
  }
}

/** every bot in the room takes its turn for this tick, through the same press a person uses */
export function botsAct(room: Room, bots: readonly (Bot | null)[]): void {
  bots.forEach((b, i) => {
    if (!b) return;
    const a = b.act(room, bots);
    if (a) pressPair(room, i, a === 1 ? 0 : 1);
  });
}
