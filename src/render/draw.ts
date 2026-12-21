import type { Boot, Level, Run, Vec } from "../core/types";
import { COUNTDOWN_S, M, matchTickF, PLAYER_COLORS } from "../game/match";
import { RESPAWN_TICKS } from "../game/room";
import { doorOpen, nextTileOf, objectiveMet } from "../game/rules";
import { END, gemFound, type WingDef, type WingState } from "../game/wing";
import { plateDown, plateLeft, type DoorHolder } from "../game/doors";
import { roomDoorOpen, roomMet, type Room } from "../game/room";
import { safeAt, sentryAt, sweepAt } from "../game/hazards";
import { itemLive } from "../game/rules";
import { isEndless, RETRY_MS, S, tickF, type SwingAnim } from "../game/session";
import { BONUS_X, E } from "../game/endless";
import { ctx as mainCtx, view } from "./canvas";
import { drawBoot, type BootStyle } from "./boot";
import { t } from "../i18n";
import { mySkin, skinOfPlayer, type Skin } from "./skins";
import { ACCENT, accentOf, C, DANGER, GOLD, mix, rgba, YOU } from "./theme";
import { LEVELS } from "../levels/levels";
import { parseLevel } from "../levels/parse";
import { ROOMS } from "../levels/rooms";

// ---------------------------------------------------------------------------
// DRAW — one frame of the board, seen from straight above like an LED dance floor.
// The same code draws the game and the small previews on the mode screen: a Frame says
// which run, at what time, and whether it is the live game (with swing and death effects).
// ---------------------------------------------------------------------------

/** what the board needs to draw: a solo Run and a co-op Room both are one */
interface Board { lv: Level; taken: boolean[]; nextOrder: number }
interface Frame { b: Board; tf: number; now: number; live: boolean; picked: Map<number, number> }
let F: Frame;
let ctx: CanvasRenderingContext2D = mainCtx;

const SWING_S = 0.09;              // seconds a swing takes to draw
const HUD_TOP = 44, BOTTOM = 24;   // room for the HUD chips and the hint line

interface Layout { s: number; ox: number; oy: number }
let L: Layout = { s: 40, ox: 0, oy: 0 };
const heading = [-Math.PI / 2, -Math.PI / 2];   // the way each boot faces, eased toward its next tile

// In the game every level uses the same tile size: the size at which the biggest board of any
// level fits the screen. Smaller boards keep that size and sit centred, with empty floor around.
const BIGGEST = LEVELS.reduce((m, d) => ({ w: Math.max(m.w, d.map[0].length), h: Math.max(m.h, d.map.length) }), { w: 1, h: 1 });

/** square tiles in a box: `fit` is the board whose size decides the tile, `lv` is drawn centred */
function layoutIn(lv: Level, x: number, y: number, w: number, h: number, max: number, fit: { w: number; h: number } = lv): Layout {
  const s = Math.floor(Math.min(w / fit.w, h / fit.h, max));
  return { s, ox: Math.round(x + (w - s * lv.w) / 2), oy: Math.round(y + (h - s * lv.h) / 2) };
}
const cx = (x: number) => L.ox + (x + 0.5) * L.s;
const cy = (y: number) => L.oy + (y + 0.5) * L.s;

function rr(x: number, y: number, w: number, h: number, r: number){
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
}
/** the lit inner panel of a tile */
function panel(x: number, y: number, color: string, glow = 0, inset = 0.17){
  const s = L.s, i = s * inset;
  if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
  rr(L.ox + x * s + i, L.oy + y * s + i, s - 2 * i, s - 2 * i, s * 0.1);
  ctx.fillStyle = color; ctx.fill();
  ctx.shadowBlur = 0;
}
function outline(x: number, y: number, color: string, width: number, inset = 0.1, dash?: number[]){
  const s = L.s, i = s * inset;
  rr(L.ox + x * s + i, L.oy + y * s + i, s - 2 * i, s - 2 * i, s * 0.14);
  ctx.lineWidth = width; ctx.strokeStyle = color;
  if (dash) ctx.setLineDash(dash);
  ctx.stroke(); ctx.setLineDash([]);
}
const ease = (k: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);

export function draw(){
  ctx = mainCtx;
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, view.w, view.h);
  if (M.active) { drawRoom(); return; }
  const r = S.run; if (!r) return;
  F = { b: r, tf: tickF(), now: S.now, live: true, picked: S.pickedAt };
  L = layoutIn(r.lv, 0, HUD_TOP, view.w, view.h - HUD_TOP - BOTTOM, 76, BIGGEST);
  const dead = r.status === "dead", deadK = dead ? Math.min(1, (S.now - S.deadAt) / (RETRY_MS / 1000)) : 0;

  ctx.save();
  if (dead && deadK < 0.4) {                         // a short shake on death
    const a = (0.4 - deadK) * 10;
    ctx.translate(Math.sin(S.now * 90) * a, Math.cos(S.now * 70) * a);
  }
  // the Dungeon: a new room slides in from the side its door was on
  const sl = S.wing?.slide;
  if (sl) {
    const k = (S.now - sl.t0) / 0.3;
    if (k < 1) { const e = 1 - ease(k); ctx.translate(sl.dx * view.w * 0.3 * e, sl.dy * view.h * 0.3 * e); ctx.globalAlpha = 1 - 0.85 * e; }
  }
  drawBoard();
  if (isEndless()) drawBonus(r.lv);
  if (r.status === "play") drawNext(r.lv, r.boots, accentOf(r.lv.def));
  const skin = mySkin();
  drawPair(r.lv, r.boots, S.anim, heading, (_who, lifted) => dead
    ? { ...DEAD_STYLE, glowSize: L.s * 0.5, skin }
    : playerStyle(YOU, lifted, skin));
  if (isEndless()) drawPops();
  ctx.restore();
  if (dead) { ctx.fillStyle = rgba(C.danger, 0.28 * (1 - deadK)); ctx.fillRect(0, 0, view.w, view.h); }
  // a door out of a dungeon room isn't a win: only the end of the wing celebrates
  if (r.status === "won" && (!S.wing || (S.wing.st.cleared && !S.wing.def.then))) drawWin(r, accentOf(r.lv.def));
}

/**
 * A preview of a level into any canvas: the board with its hazards running on their real
 * schedule (no boots). `t` is seconds since the preview started; it loops every `loop` seconds.
 */
export function drawPreview(c: CanvasRenderingContext2D, w: number, h: number, r: Run, t: number, tickMs: number, loop = 12){
  ctx = c;
  ctx.clearRect(0, 0, w, h);
  F = { b: r, tf: ((t % loop) * 1000) / tickMs, now: t, live: false, picked: S.pickedAt };
  r.tick = Math.floor(F.tf);
  L = layoutIn(r.lv, 4, 4, w - 8, h - 8, 60);
  drawBoard();
  ctx = mainCtx;
}

/** the floor, hazards, lights and goal: everything but the boots */
function drawBoard(){
  const r = F.b, lv = r.lv, accent = accentOf(lv.def);
  const beatF = F.tf / lv.beat, beat = Math.floor(beatF), frac = beatF - beat;
  drawFloor(lv, frac, accent);
  drawSweeps(lv, beatF);
  drawItems(r, beat, accent);
  if (lv.goal) drawGoal(lv.goal, accent);
  if (lv.doors.length) {
    // a solo run or a team's room: both hold their doors the same way (doors.ts)
    const team = "pairs" in r, h = r as unknown as DoorHolder;
    const room = r as unknown as Room, run = r as unknown as Run;
    drawRoomThings(h, i => team ? roomDoorOpen(room, i) : doorOpen(run, i), team ? roomMet(room) : objectiveMet(run), team && room.pairs.length > 1);
  }
  drawSentries(lv, beat, frac);
}

/**
 * A small live demo of a level into any canvas: the board and its hazards at time `t`, where
 * each button sends its boot, and the pair. For How to play; `r` is played by the caller.
 */
export function drawDemo(c: CanvasRenderingContext2D, w: number, h: number, r: Run, t: number, tickMs: number){
  ctx = c;
  ctx.clearRect(0, 0, w, h);
  F = { b: r, tf: (t * 1000) / tickMs, now: t, live: false, picked: S.pickedAt };
  L = layoutIn(r.lv, 4, 4, w - 8, h - 8, 64);
  drawBoard();
  const accent = accentOf(r.lv.def);
  if (r.status === "play") drawNext(r.lv, r.boots, accent);
  const skin = mySkin();
  drawPair(r.lv, r.boots, null, [0, 0], () => playerStyle(YOU, false, skin));
  ctx = mainCtx;
}

// ---- floor -------------------------------------------------------------------------------
function drawFloor(lv: Level, frac: number, accent: string){
  const s = L.s, pulse = Math.exp(-frac * 5);        // every tile flashes a little on the beat
  for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) {
    rr(L.ox + x * s + 1.5, L.oy + y * s + 1.5, s - 3, s - 3, s * 0.14);
    ctx.fillStyle = C.tile; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = C.tileEdge; ctx.stroke();
    const checker = (x + y) % 2 ? 0.045 : 0.07;
    panel(x, y, rgba(accent, checker + 0.05 * pulse));
  }
}

// ---- hazards -----------------------------------------------------------------------------
function drawSweeps(lv: Level, beatF: number){
  if (!lv.sweeps.length && !lv.safes.length) return;
  for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) {
    // a safe zone: green while it holds, blinking in its last beat; nothing red shows through
    if (lv.safes.length) {
      const z = safeAt(lv, x, y, Math.floor(beatF)), soft = safeAt(lv, x, y, beatF);
      if (z.safe) {
        const blink = soft.left < 1 ? 0.45 + 0.55 * Math.abs(Math.sin(F.now * 12)) : 1;
        panel(x, y, rgba(C.safe, 0.55 * blink), L.s * 0.35, 0.1);
        outline(x, y, rgba(C.safe, 0.9 * blink), 2, 0.06);
        continue;
      }
      if (soft.soon > 0) outline(x, y, rgba(C.safe, 0.2 + 0.5 * soft.soon), 1.5, 0.06, [L.s * 0.1, L.s * 0.07]);
    }
    let warn = 0, lethal = false;
    for (const sw of lv.sweeps) {
      // logic is per whole beat; drawing uses the whole beat too, so what you see is what kills
      const st = sweepAt(sw, x, y, Math.floor(beatF), lv.w, lv.h);
      const soft = sweepAt(sw, x, y, beatF, lv.w, lv.h);
      if (st.lethal) lethal = true;
      warn = Math.max(warn, soft.warn);
    }
    if (lethal) { panel(x, y, C.danger, L.s * 0.5, 0.08); continue; }
    if (warn > 0) {
      const flick = warn > 0.66 ? 0.5 + 0.5 * Math.sin(F.now * 40) : 1;
      panel(x, y, rgba(C.danger, (0.1 + 0.4 * warn) * flick), 0, 0.17);
      outline(x, y, rgba(C.danger, 0.25 + 0.5 * warn), 1.5, 0.08);
    }
  }
}

function drawSentries(lv: Level, beat: number, frac: number){
  for (const sn of lv.sentries) {
    const now = sentryAt(sn, beat), next = sentryAt(sn, beat + 1), prev = sentryAt(sn, beat - 1);
    // telegraph: the next tile lights up as the step comes closer
    if (next.x !== now.x || next.y !== now.y) {
      outline(next.x, next.y, rgba(C.danger, 0.2 + 0.6 * frac), 2, 0.12, [L.s * 0.12, L.s * 0.08]);
    }
    // a long sentry's tail: the tiles it was on, as deadly as its head, dimmer toward the end
    for (let j = sn.len - 1; j >= 1; j--) {
      const p = sentryAt(sn, beat - j);
      panel(p.x, p.y, rgba(C.danger, 0.95 - 0.35 * j / sn.len), L.s * 0.3, 0.1);
    }
    const k = ease(frac / 0.18);                     // a quick slide in at the start of each beat
    const x = prev.x + (now.x - prev.x) * k, y = prev.y + (now.y - prev.y) * k;
    panel(x, y, C.danger, L.s * 0.6, 0.08);
    panel(x, y, "#ffd3d8", 0, 0.36);
  }
}

// ---- goal and pickups --------------------------------------------------------------------
function drawGoal(g: Vec, accent: string){
  const t = F.now;
  for (let i = 0; i < 3; i++) {
    const k = ((t * 0.8 + i / 3) % 1);
    outline(g.x, g.y, rgba(accent, 0.9 * (1 - k)), 2, 0.42 - 0.34 * k);
  }
  panel(g.x, g.y, rgba(accent, 0.85), L.s * 0.5, 0.34);
}

function drawItems(r: Board, beat: number, accent: string){
  const lv = r.lv;
  lv.items.forEach((it, i) => {
    const x = cx(it.x), y = cy(it.y), s = L.s;
    if (r.taken[i]) {                                // pop when picked up
      const k = F.live ? (F.now - (F.picked.get(i) ?? -9)) / 0.3 : 1;
      if (k < 1) {
        ctx.beginPath(); ctx.arc(x, y, s * (0.18 + 0.35 * k), 0, Math.PI * 2);
        ctx.lineWidth = 3 * (1 - k); ctx.strokeStyle = rgba(accent, 1 - k); ctx.stroke();
      }
      return;
    }
    if (!itemLive(it, beat)) return;
    if (it.order) {                                  // sequence: numbered, the next one is lit
      const next = it.order === r.nextOrder;
      ctx.shadowColor = accent; ctx.shadowBlur = next ? s * 0.5 : 0;
      ctx.beginPath(); ctx.arc(x, y, s * 0.25, 0, Math.PI * 2);
      ctx.fillStyle = next ? accent : rgba(accent, 0.22); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2; ctx.strokeStyle = accent; ctx.stroke();
      ctx.fillStyle = next ? mix(accent, "#000000", 0.85) : mix(accent, "#ffffff", 0.85);
      ctx.font = `800 ${Math.round(s * 0.3)}px ui-sans-serif,system-ui,sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(it.order), x, y + 1);
      return;
    }
    // a glowing orb; in Waves it blinks when the next wave is about to wash it away
    const leaving = it.until !== Infinity && it.until - beat <= 2;
    const a = leaving ? 0.45 + 0.55 * Math.abs(Math.sin(F.now * 9)) : 1;
    const bob = 1 + 0.08 * Math.sin(F.now * 5 + i);
    ctx.shadowColor = accent; ctx.shadowBlur = s * 0.45;
    ctx.beginPath(); ctx.arc(x, y, s * 0.15 * bob, 0, Math.PI * 2);
    ctx.fillStyle = rgba(accent, a); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(x, y, s * 0.06, 0, Math.PI * 2);
    ctx.fillStyle = rgba("#ffffff", 0.85 * a); ctx.fill();
  });
}

// ---- Endless: the gold ×10 tile, and the coins rising from each paying step --------------
function drawBonus(lv: Level){
  const b = E.bonus; if (!b) return;
  const left = (b.until - F.tf / lv.beat), blink = left < 2 ? 0.45 + 0.55 * Math.abs(Math.sin(F.now * 10)) : 1;
  const pulse = 0.5 + 0.5 * Math.sin(F.now * 6);
  panel(b.x, b.y, rgba(GOLD, 0.55 * blink), L.s * (0.4 + 0.3 * pulse), 0.12);
  outline(b.x, b.y, rgba(GOLD, blink), 2.5, 0.08);
  ctx.fillStyle = rgba("#2a1d00", blink);
  ctx.font = `900 ${Math.round(L.s * 0.3)}px ui-sans-serif,system-ui,sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(`×${BONUS_X}`, cx(b.x), cy(b.y) + 1);
}
function drawPops(){
  for (const p of E.pops) {
    const k = (F.now - p.at) / (p.n > 1 ? 1.1 : 0.6);
    if (k < 0 || k >= 1) continue;
    const big = p.n > 1;
    ctx.globalAlpha = 1 - k * k;
    ctx.fillStyle = GOLD; ctx.shadowColor = GOLD; ctx.shadowBlur = big ? 14 : 6;
    ctx.font = `800 ${Math.round(L.s * (big ? 0.42 : 0.26))}px ui-sans-serif,system-ui,sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(`+${p.n}`, cx(p.x), cy(p.y) - L.s * (0.35 + 0.6 * ease(k)));
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
}

// ---- where each button sends its boot ----------------------------------------------------
const LABEL = ["L", "R"];
function drawNext(lv: Level, boots: [Vec, Vec], accent: string){
  for (const who of [0, 1] as Boot[]) {
    const t = nextTileOf(lv, boots, who);
    // a step back off an edge is drawn fainter, with a back arrow instead of the letter
    outline(t.x, t.y, rgba(accent, t.back ? 0.32 : 0.5), 1.5, 0.14, [L.s * 0.1, L.s * 0.07]);
    ctx.fillStyle = rgba(accent, t.back ? 0.5 : 0.7);
    ctx.font = `800 ${Math.round(L.s * 0.24)}px ui-sans-serif,system-ui,sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(t.back ? `${LABEL[who]}↩` : LABEL[who], cx(t.x), cy(t.y));
  }
}

// ---- the boots ---------------------------------------------------------------------------
/** one pair of boots, mid-swing if it has an animation. `head` keeps each boot's eased facing */
function drawPair(lv: Level, boots: [Vec, Vec], anim: SwingAnim | null, head: number[], style: (who: Boot, lifted: boolean) => BootStyle){
  const s = L.s;
  const pos: Vec[] = [{ x: cx(boots[0].x), y: cy(boots[0].y) }, { x: cx(boots[1].x), y: cy(boots[1].y) }];
  let lift = -1, liftK = 0;
  const an = F.live ? anim : null;
  if (an) {
    const k = (F.now - an.t0) / SWING_S;
    if (k < 1) {
      {                                                // an arc around the other boot (a step back too)
        const e = ease(k);
        const a0 = Math.atan2(an.from.y - an.pivot.y, an.from.x - an.pivot.x);
        let a1 = Math.atan2(an.to.y - an.pivot.y, an.to.x - an.pivot.x);
        if (a1 - a0 > Math.PI) a1 -= Math.PI * 2; if (a0 - a1 > Math.PI) a1 += Math.PI * 2;
        const r0 = Math.hypot(an.from.x - an.pivot.x, an.from.y - an.pivot.y), r1 = Math.hypot(an.to.x - an.pivot.x, an.to.y - an.pivot.y);
        const ang = a0 + (a1 - a0) * e, rad = r0 + (r1 - r0) * e;
        pos[an.idx] = { x: cx(an.pivot.x + Math.cos(ang) * rad), y: cy(an.pivot.y + Math.sin(ang) * rad) };
        lift = an.idx; liftK = Math.sin(Math.PI * k);
      }
    }
  }
  for (const who of [0, 1] as Boot[]) {
    // each boot faces along its own path: the next tile ahead, even when the edge is in the
    // way and the press will step it back. It never turns around
    const p = boots[who], t = nextTileOf(lv, boots, who).ahead;
    const want = Math.atan2(t.y - p.y, t.x - p.x);
    let dh = want - head[who];
    while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
    head[who] += dh * 0.35;
    const face = F.live ? head[who] : want;
    const st = style(who, who === lift);
    const scale = 1 + (who === lift ? 0.18 * liftK : 0);
    drawBoot(ctx, pos[who].x, pos[who].y, face + Math.PI / 2, who === 0, s * 0.7 * scale, st);
  }
}

function drawWin(r: Run, accent: string){
  const k = Math.min(1, (S.now - S.wonAt) / 0.7);
  const p = r.boots[r.last?.boot ?? 0];
  for (let i = 0; i < 3; i++) {
    const kk = Math.max(0, k - i * 0.15);
    ctx.beginPath(); ctx.arc(cx(p.x), cy(p.y), L.s * (0.5 + kk * 5), 0, Math.PI * 2);
    ctx.lineWidth = 4 * (1 - kk); ctx.strokeStyle = rgba(accent, 1 - kk); ctx.stroke();
  }
}

// ---- dungeon rooms: doors, keys, gems and plates --------------------------------------------
// A door is green when it's open (green = go), with an arrow pointing out of the room (two for
// the way out of the wing); grey and barred while the room's objective isn't met; gold and
// locked while its key is missing; a hollow ring while its plate is up. Keys are gold; gems
// are white, the optional finds. A plate is a round pad: green while it holds its door, with a
// ring running down when you hold it alone.
const GEM = "#ffffff";
/** the wing being played, solo or with the team, for what was found on earlier visits */
const wingNow = (): WingState | null => (M.active ? M.wing?.st : S.wing?.st) ?? null;
function drawRoomThings(r: DoorHolder, isOpen: (i: number) => boolean, met: boolean, team: boolean){
  const lv = r.lv, s = L.s, t = F.now;
  lv.plates.forEach((pl, i) => {
    const x = cx(pl.x), y = cy(pl.y), down = plateDown(r, i, team), stood = r.plateOn[i];
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, s * 0.3, 0, Math.PI * 2);
    if (down) { ctx.shadowColor = C.safe; ctx.shadowBlur = s * 0.4; ctx.fillStyle = rgba(C.safe, stood ? 0.5 : 0.25); ctx.fill(); ctx.shadowBlur = 0; }
    ctx.lineWidth = 2; ctx.strokeStyle = down ? C.safe : rgba("#ffffff", 0.55); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, s * 0.14, 0, Math.PI * 2); ctx.fillStyle = down ? C.safe : rgba("#ffffff", 0.35); ctx.fill();
    // alone, stepped off: the hold running down
    if (down && !stood && !team) {
      ctx.beginPath(); ctx.arc(x, y, s * 0.4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * plateLeft(r, i));
      ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.strokeStyle = C.safe; ctx.stroke();
    }
    ctx.restore();
  });
  const pulse = 0.5 + 0.5 * Math.sin(t * 4);
  lv.doors.forEach((d, i) => {
    const x = cx(d.x), y = cy(d.y);
    // which way is out: the board edge the door sits on (in a corner, sideways)
    const ox = d.x === 0 ? -1 : d.x === lv.w - 1 ? 1 : 0, oy = ox ? 0 : d.y === 0 ? -1 : d.y === lv.h - 1 ? 1 : 0;
    const ang = Math.atan2(oy, ox);
    const locked = !!d.lock && !r.keys.includes(d.lock);
    const plateUp = !!d.plate && !plateDown(r, lv.plates.findIndex(p => p.id === d.plate), team);
    if (isOpen(i)) {
      panel(d.x, d.y, rgba(C.safe, 0.22 + 0.14 * pulse), s * 0.45, 0.08);
      outline(d.x, d.y, rgba(C.safe, 0.95), 2, 0.05);
      const end = d.to === END;
      for (let k = 0; k < (end ? 2 : 1); k++) chevron(x, y, ang, s * 0.2, (k - (end ? 0.5 : 0)) * s * 0.18 + ((t * 2) % 1) * s * 0.06, "#ffffff");
    } else if (locked) {
      panel(d.x, d.y, rgba(GOLD, 0.08), 0, 0.1);
      outline(d.x, d.y, rgba(GOLD, 0.75), 2, 0.05, [s * 0.1, s * 0.07]);
      lockGlyph(x, y, s * 0.3, GOLD);
    } else if (plateUp && met) {
      // waiting on its plate: the plate's ring, hollow
      outline(d.x, d.y, rgba("#ffffff", 0.5), 2, 0.05, [s * 0.1, s * 0.07]);
      ctx.beginPath(); ctx.arc(x, y, s * 0.18, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = rgba("#ffffff", 0.6); ctx.stroke();
    } else {
      // shut until the room is cleared: a barred grey door
      outline(d.x, d.y, rgba(C.dim, 0.9), 2, 0.05);
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang + Math.PI / 2);
      ctx.strokeStyle = rgba(C.dim, 0.9); ctx.lineWidth = Math.max(2, s * 0.06); ctx.lineCap = "round";
      for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(k * s * 0.16, -s * 0.22); ctx.lineTo(k * s * 0.16, s * 0.22); ctx.stroke(); }
      ctx.restore();
    }
  });
  for (const k of lv.keys) {
    if (r.keys.includes(k.id)) continue;
    const bob = Math.sin(t * 3 + k.x) * s * 0.04;
    ctx.save(); ctx.shadowColor = GOLD; ctx.shadowBlur = s * 0.4;
    keyGlyph(cx(k.x), cy(k.y) + bob, s * 0.5, GOLD);
    ctx.restore();
  }
  lv.gems.forEach((g, i) => {
    if (r.gems[i]) return;
    const w = wingNow(), before = !!w && gemFound(w, lv.def.id, i);
    const x = cx(g.x), y = cy(g.y), z = s * (0.2 + 0.02 * Math.sin(t * 5));
    ctx.save();
    ctx.globalAlpha *= before ? 0.3 : 1;            // found on an earlier visit: a faint outline
    ctx.shadowColor = GEM; ctx.shadowBlur = before ? 0 : s * 0.5;
    ctx.beginPath(); ctx.moveTo(x, y - z * 1.25); ctx.lineTo(x + z, y); ctx.lineTo(x, y + z * 1.25); ctx.lineTo(x - z, y); ctx.closePath();
    if (before) { ctx.lineWidth = 1.5; ctx.strokeStyle = GEM; ctx.stroke(); }
    else { ctx.fillStyle = GEM; ctx.fill(); ctx.shadowBlur = 0; ctx.fillStyle = rgba("#000000", 0.18); ctx.beginPath(); ctx.moveTo(x, y - z * 1.25); ctx.lineTo(x + z, y); ctx.lineTo(x, y); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  });
}
/** an arrow head pointing along `ang`, pushed `off` along it */
function chevron(x: number, y: number, ang: number, size: number, off: number, color: string){
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.translate(off, 0);
  ctx.beginPath(); ctx.moveTo(-size * 0.5, -size); ctx.lineTo(size * 0.5, 0); ctx.lineTo(-size * 0.5, size);
  ctx.lineWidth = Math.max(2, size * 0.32); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = color; ctx.stroke();
  ctx.restore();
}
function lockGlyph(x: number, y: number, size: number, color: string){
  ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = Math.max(1.5, size * 0.14);
  ctx.beginPath(); ctx.arc(x, y - size * 0.1, size * 0.28, Math.PI, 0); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(x - size * 0.42, y - size * 0.1, size * 0.84, size * 0.62, size * 0.1); ctx.fill();
  ctx.restore();
}
function keyGlyph(x: number, y: number, size: number, color: string){
  ctx.save(); ctx.translate(x, y); ctx.rotate(-Math.PI / 4);
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = Math.max(2, size * 0.12); ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(-size * 0.28, 0, size * 0.18, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-size * 0.1, 0); ctx.lineTo(size * 0.42, 0); ctx.moveTo(size * 0.3, 0); ctx.lineTo(size * 0.3, size * 0.15); ctx.moveTo(size * 0.42, 0); ctx.lineTo(size * 0.42, size * 0.18); ctx.stroke();
  ctx.restore();
}

// ---- co-op rooms --------------------------------------------------------------------------
// Every pair is drawn in its player's colour; the local player's goes on top and is the only
// one with the L / R next-tile marks. A pair that's out flashes red where it died, and its
// start tiles fill in its colour until it's back.
const roomHeads: number[][] = [];
const DEAD_STYLE: BootStyle = { body: "#ff8a95", edge: C.danger, detail: "#7a1520", glow: C.danger, glowSize: 20 };
/** a pair of boots in a player's colour: a pale body, the colour on the edge and the glow */
function tint(color: string): BootStyle {
  return { body: mix(color, "#ffffff", 0.8), edge: color, detail: mix(color, "#000000", 0.5), glow: color, glowSize: 0 };
}
function playerStyle(color: string, lifted: boolean, skin: Skin): BootStyle {
  return { ...tint(color), glowSize: L.s * (lifted ? 0.6 : 0.3), skin };
}
function bigText(text: string, k: number, color: string){
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - k);
  ctx.font = `900 ${Math.round(Math.min(view.h * 0.32, 140, (view.w * 1.1) / text.length) * (1 + 0.25 * k))}px ui-sans-serif,system-ui,sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.shadowColor = color; ctx.shadowBlur = 30; ctx.fillStyle = "#ffffff";
  ctx.fillText(text, view.w / 2, view.h / 2);
  ctx.restore();
}

function drawRoom(){
  const r = M.room; if (!r) return;
  const lv = r.lv;
  F = { b: r, tf: matchTickF(), now: M.now, live: true, picked: M.pickedAt };
  L = layoutIn(lv, 0, HUD_TOP, view.w, view.h - HUD_TOP - BOTTOM, 76, BIGGEST);
  const youOut = M.you >= 0 ? M.now - M.diedAt[M.you] : 9;
  ctx.save();
  if (youOut < 0.16) { const a = (0.16 - youOut) * 25; ctx.translate(Math.sin(M.now * 90) * a, Math.cos(M.now * 70) * a); }
  // the Dungeon: a new room slides in from the side its door was on
  const sl = M.wing?.slide;
  if (sl) {
    const k = (M.now - sl.t0) / 0.3;
    if (k < 1) { const e = 1 - ease(k); ctx.translate(sl.dx * view.w * 0.3 * e, sl.dy * view.h * 0.3 * e); ctx.globalAlpha = 1 - 0.85 * e; }
  }
  drawBoard();
  const order = r.pairs.map((_, i) => i).filter(i => i !== M.you);
  if (M.you >= 0) order.push(M.you);
  for (const i of order) {
    const p = r.pairs[i], color = PLAYER_COLORS[i], skin = skinOfPlayer(i === M.you ? 0 : i === 0 ? Math.max(0, M.you) : i);
    const head = roomHeads[i] = roomHeads[i] || [-Math.PI / 2, -Math.PI / 2];
    if (p.alive && p.home) {          // Destination: home, off the floor: a faint pair on the goal
      ctx.globalAlpha = 0.35;
      drawPair(lv, p.boots, null, head, (_who, lifted) => playerStyle(color, lifted, skin));
      ctx.globalAlpha = 1;
      continue;
    }
    if (p.alive) {
      if (i === M.you && r.status === "play" && M.phase !== "count") drawNext(lv, p.boots, color);
      const k = (M.now - M.spawnAt[i]) / 0.45;      // a ring as it lands back on its start
      if (k < 1) for (const b of p.boots) {
        ctx.beginPath(); ctx.arc(cx(b.x), cy(b.y), L.s * (0.3 + 0.5 * k), 0, Math.PI * 2);
        ctx.lineWidth = 3 * (1 - k); ctx.strokeStyle = rgba(color, 1 - k); ctx.stroke();
      }
      drawPair(lv, p.boots, M.anims[i], head, (_who, lifted) => playerStyle(color, lifted, skin));
      if (i === M.you && M.phase === "count") {        // which pair is yours
        const mx = (cx(p.boots[0].x) + cx(p.boots[1].x)) / 2, my = Math.min(cy(p.boots[0].y), cy(p.boots[1].y)) - L.s * 0.62;
        ctx.font = `800 ${Math.round(L.s * 0.24)}px ui-sans-serif,system-ui,sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = color;
        ctx.fillText(t("board.you"), mx, my);
      }
      continue;
    }
    const since = M.now - M.diedAt[i];
    if (since < 0.45 && p.diedAt) {
      ctx.globalAlpha = 1 - since / 0.45;
      drawPair(lv, p.diedAt, null, head, () => ({ ...DEAD_STYLE, skin }));
      ctx.globalAlpha = 1;
    }
    const k = 1 - Math.min(1, Math.max(0, (p.backAt - F.tf) / RESPAWN_TICKS));   // 0 -> 1 as it comes back
    for (const st of p.start) {
      panel(st.x, st.y, rgba(color, 0.05 + 0.2 * k));
      outline(st.x, st.y, rgba(color, 0.3 + 0.5 * k), 2, 0.1, [L.s * 0.1, L.s * 0.07]);
    }
  }
  ctx.restore();
  if (youOut < RETRY_MS / 1000) { ctx.fillStyle = rgba(C.danger, 0.22 * (1 - youOut / (RETRY_MS / 1000))); ctx.fillRect(0, 0, view.w, view.h); }
  const inPhase = M.now - M.phaseAt;
  if (M.phase === "count") {
    const left = COUNTDOWN_S - inPhase;
    bigText(String(Math.max(1, Math.ceil(left))), 1 - (left - Math.floor(left)), PLAYER_COLORS[Math.max(0, M.you)]);
  } else if (M.phase === "play" && inPhase < 0.6 && r.tick < 6) bigText(t("board.go"), inPhase / 0.6, accentOf(lv.def));
  if (M.phase === "over") bigText(t(r.status === "won" ? "board.cleared" : r.why === "time" ? "board.time" : "board.out"), Math.max(0, inPhase - 0.5) * 2, r.status === "won" ? accentOf(lv.def) : C.danger);
}

/**
 * The lobby's little floor: the first room's board with each player's pair at its start, in
 * their colour, stepping in place on the beat. `seats` is a colour per start, null for an open
 * seat (its start tiles are drawn dashed). `t` is seconds.
 */
let lobbyLv: Level | null = null;
export function drawLobbyFloor(c: CanvasRenderingContext2D, w: number, h: number, seats: (string | null)[], t: number, you: Skin = mySkin()){
  ctx = c;
  ctx.clearRect(0, 0, w, h);
  const lv = lobbyLv = lobbyLv || parseLevel({ ...ROOMS[0], map: ROOMS[0].map.map(r => r.replace(/[^.]/g, ".")) });
  L = layoutIn(lv, 6, 6, w - 12, h - 12, 60);
  drawFloor(lv, (t * 2) % 1, PLAYER_COLORS[0]);
  lv.starts.forEach((pair, i) => {
    const col = seats[i];
    if (!col) {
      for (const p of pair) outline(p.x, p.y, rgba(C.dim, 0.6), 1.5, 0.12, [L.s * 0.1, L.s * 0.07]);
      return;
    }
    pair.forEach((p, k) => {
      panel(p.x, p.y, rgba(col, 0.14));
      // each boot lifts in turn, two steps a second, the pairs a little out of step
      const lift = Math.max(0, Math.sin((t * 2 + k * 0.5 + i * 0.25) * Math.PI));
      drawBoot(ctx, cx(p.x), cy(p.y), 0, k === 0, L.s * 0.7 * (1 + 0.1 * lift), playerStyle(col, lift > 0.6, skinOfPlayer(i, you)));
    });
  });
  ctx = mainCtx;
}

// ---- the customize screen -----------------------------------------------------------------
/** your boots, in your colour, before a skin is put on */
const YOU_STYLE: BootStyle = { body: mix(YOU, "#ffffff", 0.8), edge: YOU, detail: mix(YOU, "#000000", 0.5), glow: YOU, glowSize: 0 };

/** a skin's tile: the pair standing side by side, toes up */
export function drawSkinThumb(c: CanvasRenderingContext2D, w: number, h: number, skin: Skin, sel: boolean){
  c.clearRect(0, 0, w, h);
  const len = Math.min(h * 0.92, w * 0.44);
  for (const k of [0, 1]) {
    drawBoot(c, w / 2 + (k ? 1 : -1) * len * 0.36, h / 2, 0, k === 0, len, { ...YOU_STYLE, glowSize: sel ? len * 0.3 : len * 0.12, skin });
  }
}

/**
 * The big preview of a skin: the pair walking on a strip of lit tiles, the way the logo does,
 * sized to the canvas. `t` is seconds.
 */
export function drawSkinStage(c: CanvasRenderingContext2D, w: number, h: number, t: number, skin: Skin){
  c.clearRect(0, 0, w, h);
  // the swinging boot reaches 45° above and below the row of tiles: leave room for it
  const s = Math.min(w / 3.4, h / 2.6), ox = w / 2 - s * 1.5, oy = h / 2 - s * 0.5;
  const pulse = Math.exp(-((t * 2) % 1) * 5);
  for (let i = 0; i < 3; i++) {
    c.beginPath(); c.roundRect(ox + i * s + 2, oy + 2, s - 4, s - 4, s * 0.15);
    c.fillStyle = C.tile; c.fill(); c.strokeStyle = C.tileEdge; c.lineWidth = 1; c.stroke();
    c.beginPath(); c.roundRect(ox + i * s + s * 0.18, oy + s * 0.18, s * 0.64, s * 0.64, s * 0.1);
    c.fillStyle = rgba(YOU, i === 1 ? 0.12 + 0.2 * pulse : 0.07 + 0.05 * pulse); c.fill();
  }
  const px = ox + s * 1.5, py = oy + s * 0.5, len = s * 0.75;
  const sw = Math.sin(t * 2.4) * Math.PI / 4;
  drawBoot(c, px, py, 0, true, len, { ...YOU_STYLE, glowSize: s * 0.15, skin });
  drawBoot(c, px + Math.cos(sw) * s, py + Math.sin(sw) * s, sw, false, len, { ...YOU_STYLE, glowSize: s * 0.3, skin });
}

// ---- the main menu's Play tab: the Dungeon ---------------------------------------------------
/**
 * The open middle of the Play tab features the Dungeon: a map of the wing. Rooms you've been in
 * are lit, in their mode's colour (a path room in white); the rooms next to them wait as dashed
 * "?"; the rest stay dark, to be found. Paths behind a missing key are gold and dashed, the boss
 * room has a red crown (red = danger), gems you found glow white, and your boots step in the
 * room you're in. The map is fitted to what it shows, so it grows as you explore; a wing cleared
 * shows whole. `t` is seconds.
 */
export function drawWingMap(c: CanvasRenderingContext2D, w: number, h: number, t: number, skin: Skin,
  wing: WingDef, st: WingState | null, cleared: { gems: string[] } | null){
  c.clearRect(0, 0, w, h);
  const here = st?.room ?? wing.start;
  const seen = new Set(st?.seen ?? [wing.start]);
  const found = new Set([...(st?.gems ?? []), ...(cleared?.gems ?? [])]);
  const keys = st?.keys ?? [];
  const links = (id: string) => (wing.rooms.find(r => r.id === id)?.doors ?? []).filter(d => d.to !== END);
  // what the map shows: every room once cleared; otherwise those seen, and the next ones as "?"
  const known = new Set(cleared ? wing.rooms.map(r => r.id) : seen);
  if (!cleared) for (const id of seen) for (const d of links(id)) known.add(d.to);
  // fit the rooms the map shows into the space, cells square: the map grows as you explore
  const pos = wing.layout, shown = [...known].filter(id => pos[id]);
  const xs = shown.map(id => pos[id][0]), ys = shown.map(id => pos[id][1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), cols = Math.max(...xs) - x0 + 1, rows = Math.max(...ys) - y0 + 1;
  const cell = Math.min((w - 16) / cols, (h - 12) / rows, 74), box = cell * 0.64;
  const ox = (w - cols * cell) / 2, oy = (h - rows * cell) / 2;
  const at = (id: string) => ({ x: ox + (pos[id][0] - x0 + 0.5) * cell, y: oy + (pos[id][1] - y0 + 0.5) * cell });
  // a soft pool of light in your colour under the room you're in, fading out well inside the canvas
  const me = at(here), r0 = Math.min(cell * 1.1, me.x, me.y, w - me.x, h - me.y);
  const pool = c.createRadialGradient(me.x, me.y, 0, me.x, me.y, r0);
  pool.addColorStop(0, rgba(YOU, 0.16)); pool.addColorStop(1, rgba(YOU, 0));
  c.fillStyle = pool; c.beginPath(); c.arc(me.x, me.y, r0, 0, Math.PI * 2); c.fill();

  // the paths between rooms, each once
  const drawn = new Set<string>();
  for (const r of wing.rooms) for (const d of links(r.id)) {
    const pair = [r.id, d.to].sort().join("|");
    if (drawn.has(pair) || !known.has(r.id) || !known.has(d.to) || !pos[r.id] || !pos[d.to]) continue;
    drawn.add(pair);
    const back = links(d.to).find(b => b.to === r.id);
    const lock = d.lock || back?.lock || "";
    const a = at(r.id), b = at(d.to), walked = seen.has(r.id) && seen.has(d.to);
    c.save();
    c.lineWidth = Math.max(2, cell * 0.05); c.lineCap = "round";
    if (lock && !keys.includes(lock) && !cleared) { c.strokeStyle = rgba(GOLD, 0.8); c.setLineDash([cell * 0.07, cell * 0.07]); }
    else c.strokeStyle = walked ? rgba("#ffffff", 0.32) : rgba("#ffffff", 0.12);
    c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    c.restore();
    if (lock && !keys.includes(lock) && !cleared) lockGlyphOn(c, (a.x + b.x) / 2, (a.y + b.y) / 2, cell * 0.2, GOLD);
  }

  // the rooms
  for (const r of wing.rooms) {
    if (!known.has(r.id) || !pos[r.id]) continue;
    const { x, y } = at(r.id), lit = seen.has(r.id) || !!cleared;
    const tint = r.kind === "path" || r.kind === "secret" ? "#ffffff" : ACCENT[r.mode];
    c.save();
    c.beginPath(); c.roundRect(x - box / 2, y - box / 2, box, box, box * 0.2);
    if (lit) {
      if (r.id === here && !cleared) { c.shadowColor = YOU; c.shadowBlur = cell * (0.25 + 0.1 * Math.sin(t * 3)); }
      c.fillStyle = rgba(tint, r.id === here ? 0.2 : 0.12); c.fill(); c.shadowBlur = 0;
      c.lineWidth = 1.5; c.strokeStyle = rgba(r.kind === "boss" ? DANGER : tint, r.kind === "path" ? 0.45 : 0.85); c.stroke();
    } else {
      c.fillStyle = rgba("#ffffff", 0.02); c.fill();
      c.setLineDash([box * 0.1, box * 0.08]); c.lineWidth = 1.2; c.strokeStyle = rgba("#ffffff", 0.25); c.stroke(); c.setLineDash([]);
      c.fillStyle = rgba("#ffffff", 0.35); c.font = `700 ${Math.round(box * 0.36)}px ui-sans-serif,system-ui`;
      c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("?", x, y + 1);
    }
    c.restore();
    // the boss: a red crown on top of its room
    if (r.kind === "boss") crown(c, x, y - box / 2, box * 0.36, lit ? DANGER : rgba(DANGER, 0.5));
    // gems: white once found, an outline in a room you've seen
    (r.gems ?? []).forEach((_, i) => {
      const got = found.has(`${r.id}/${i}`);
      if (!got && !lit) return;
      const gx = x + box / 2 - box * 0.16 - i * box * 0.22, gy = y - box / 2 + box * 0.17, z = box * 0.09;
      c.save(); c.beginPath(); c.moveTo(gx, gy - z * 1.3); c.lineTo(gx + z, gy); c.lineTo(gx, gy + z * 1.3); c.lineTo(gx - z, gy); c.closePath();
      if (got) { c.shadowColor = "#ffffff"; c.shadowBlur = box * 0.2; c.fillStyle = "#ffffff"; c.fill(); }
      else { c.lineWidth = 1; c.strokeStyle = rgba("#ffffff", 0.45); c.stroke(); }
      c.restore();
    });
  }

  // your boots, stepping in the room you're in
  if (!cleared || st) {
    const len = box * 0.42;
    for (const k of [0, 1]) {
      const lift = Math.max(0, Math.sin((t * 2 + k * 0.5) * Math.PI));
      drawBoot(c, me.x + (k - 0.5) * len * 0.62, me.y + len * 0.05 - lift * len * 0.06, 0, k === 0, len * (1 + 0.05 * lift),
        { ...YOU_STYLE, glowSize: len * (0.2 + 0.2 * lift), skin });
    }
  }
}
function crown(c: CanvasRenderingContext2D, x: number, y: number, size: number, color: string){
  c.save(); c.fillStyle = color; c.shadowColor = color; c.shadowBlur = size * 0.5;
  c.beginPath(); c.moveTo(x - size / 2, y + size * 0.22); c.lineTo(x - size / 2, y - size * 0.2); c.lineTo(x - size / 4, y + size * 0.02);
  c.lineTo(x, y - size * 0.32); c.lineTo(x + size / 4, y + size * 0.02); c.lineTo(x + size / 2, y - size * 0.2); c.lineTo(x + size / 2, y + size * 0.22); c.closePath(); c.fill();
  c.restore();
}
function lockGlyphOn(c: CanvasRenderingContext2D, x: number, y: number, size: number, color: string){
  c.save(); c.fillStyle = "#05070a"; c.beginPath(); c.arc(x, y, size * 0.75, 0, Math.PI * 2); c.fill();
  c.strokeStyle = color; c.fillStyle = color; c.lineWidth = Math.max(1.5, size * 0.14);
  c.beginPath(); c.arc(x, y - size * 0.1, size * 0.28, Math.PI, 0); c.stroke();
  c.beginPath(); c.roundRect(x - size * 0.4, y - size * 0.1, size * 0.8, size * 0.56, size * 0.1); c.fill();
  c.restore();
}

/** a seat on the Play tab's team card: the pair in the seat's colour, stepping a little */
export function drawSeat(c: CanvasRenderingContext2D, w: number, h: number, color: string, player: number, t: number, you: Skin = mySkin()){
  c.clearRect(0, 0, w, h);
  const len = Math.min(h * 0.62, w * 0.4), skin = skinOfPlayer(player, you);
  for (const k of [0, 1]) {
    const lift = Math.max(0, Math.sin((t * 2 + k * 0.5 + player * 0.25) * Math.PI));
    drawBoot(c, w / 2 + (k ? 1 : -1) * len * 0.3, h / 2, 0, k === 0, len,
      { ...tint(color), glowSize: len * (0.2 + 0.25 * lift), skin });
  }
}
