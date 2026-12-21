import { stampBoot, type BootStyle } from "./boot";
import { mySkin, skinOfPlayer, type Skin } from "./skins";
import { steps } from "./sprites";
import { ACCENT, C, DANGER, GOLD, mix, rgba, YOU } from "./theme";
import { END, type WingDef, type WingState } from "../game/wing";

// ---------------------------------------------------------------------------
// MENU ART — the pictures drawn on the menus: boots, the wing's map, a team's seats. Each one
// draws into the canvas it is given and knows nothing of the game board (draw.ts).
// ---------------------------------------------------------------------------

/** a pair of boots in a player's colour: a pale body, the colour on the edge and the glow */
export function tint(color: string): BootStyle {
  return { body: mix(color, "#ffffff", 0.8), edge: color, detail: mix(color, "#000000", 0.5), glow: color, glowSize: 0 };
}

// ---- the customize screen -----------------------------------------------------------------
/** your boots, in your colour, before a skin is put on */
const YOU_STYLE: BootStyle = { body: mix(YOU, "#ffffff", 0.8), edge: YOU, detail: mix(YOU, "#000000", 0.5), glow: YOU, glowSize: 0 };

/** a skin's tile: the pair standing side by side, toes up */
export function drawSkinThumb(c: CanvasRenderingContext2D, w: number, h: number, skin: Skin, sel: boolean){
  c.clearRect(0, 0, w, h);
  const len = Math.min(h * 0.92, w * 0.44);
  for (const k of [0, 1]) {
    stampBoot(c, w / 2 + (k ? 1 : -1) * len * 0.36, h / 2, 0, k === 0, len, { ...YOU_STYLE, glowSize: sel ? len * 0.3 : len * 0.12, skin });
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
  stampBoot(c, px, py, 0, true, len, { ...YOU_STYLE, glowSize: s * 0.15, skin });
  stampBoot(c, px + Math.cos(sw) * s, py + Math.sin(sw) * s, sw, false, len, { ...YOU_STYLE, glowSize: s * 0.3, skin });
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
      stampBoot(c, me.x + (k - 0.5) * len * 0.62, me.y + len * 0.05 - lift * len * 0.06, 0, k === 0, len,
        { ...YOU_STYLE, glowSize: len * (0.2 + 0.2 * steps(lift)), skin }, 1 + 0.05 * lift);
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
    stampBoot(c, w / 2 + (k ? 1 : -1) * len * 0.3, h / 2, 0, k === 0, len,
      { ...tint(color), glowSize: len * (0.2 + 0.25 * steps(lift)), skin });
  }
}
