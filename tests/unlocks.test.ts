import { describe, expect, it } from "vitest";
import { dayBefore, hasSkin, initUnlocks, markSeen, NEEDS, newSkins, ownedSkins, playedDaily, progress, roomsWithFriends } from "../src/game/unlocks";
import { FREE_MODES } from "../src/game/economy";
import { isBoss, roomsOf } from "../src/levels/rooms";
import { WINGS } from "../src/levels/wings";
import { mySkin, SKINS } from "../src/render/skins";
import { resetSave, save } from "../src/storage/save";
import { setUnlockAll, unlockMode } from "../src/storage/wallet";

// Boots are earned, never sold (game/unlocks.ts)
const clear = (id: string) => { (save.done ||= {})[id] = { presses: 1, ticks: 1 }; };
const fresh = () => { resetSave(false); setUnlockAll(false); initUnlocks(); };

describe("boots", () => {
  it("has a tier and a requirement for each of the 16 skins", () => {
    expect(SKINS).toHaveLength(16);
    for (const s of SKINS) expect(NEEDS[s.id]).toBeTruthy();
  });

  it("starts you with the three starter pairs", () => {
    fresh();
    expect(ownedSkins().map(s => s.id)).toEqual(["classic", "twotone", "dots"]);
  });

  it("gives a mode's feat for beating its boss, alone or in a group", () => {
    fresh();
    expect(hasSkin("racer")).toBe(false);
    clear(roomsOf("destination").find(isBoss)!.id);
    expect(hasSkin("racer")).toBe(true);
    const seqBoss = roomsOf("sequence").find(isBoss)!.id;
    save.roomBest = { [`${seqBoss}/3`]: 400 };
    expect(hasSkin("zigzag")).toBe(true);
    expect(hasSkin("checker")).toBe(false);
  });

  it("counts the free rooms toward Tiger", () => {
    fresh();
    const all = FREE_MODES.flatMap(m => roomsOf(m));
    all.slice(0, 29).forEach(d => clear(d.id));
    expect(progress("tiger")).toEqual({ have: 29, of: 30 });
    clear(all[29].id);
    expect(hasSkin("tiger")).toBe(true);
  });

  it("needs a wing cleared without a fall for Flames", () => {
    fresh();
    save.wingsDone = { [WINGS[0].id]: { hits: 2, gems: [] } };
    expect(hasSkin("flames")).toBe(false);
    save.wingsDone[WINGS[0].id].hits = 0;
    expect(hasSkin("flames")).toBe(true);
  });

  it("keeps the daily run's streak: days in a row, the longest kept", () => {
    fresh();
    expect(dayBefore("2026-03-01")).toBe("2026-02-28");
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) playedDaily(d);
    playedDaily("2026-12-03");                       // the same day twice counts once
    expect(save.streak).toEqual({ day: "2026-12-03", n: 3, best: 3 });
    playedDaily("2026-12-05");                       // a day missed starts again
    expect(save.streak).toEqual({ day: "2026-12-05", n: 1, best: 3 });
    for (const d of ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]) playedDaily(d);
    expect(hasSkin("camo")).toBe(false);
    playedDaily("2026-12-11");
    expect(hasSkin("camo")).toBe(true);
  });

  it("counts distinct rooms cleared with friends toward Stars", () => {
    fresh();
    const r = roomsOf("collect");
    save.roomBest = { [`${r[0].id}/2`]: 1, [`${r[0].id}/4`]: 1, [`${r[1].id}/3`]: 1 };
    save.done = { [r[2].id]: { presses: 1, ticks: 1 } };       // alone doesn't count
    expect(roomsWithFriends()).toBe(2);
  });

  it("gives the pack skins with the mode, and keeps the medals' skins for later", () => {
    fresh();
    expect(hasSkin("tide")).toBe(false);
    save.owned = ["waves"];
    expect(hasSkin("tide")).toBe(true);
    expect(hasSkin("heatwave")).toBe(false);
    expect(hasSkin("galaxy")).toBe(false);
    expect(progress("galaxy")).toBeNull();
  });

  it("opens every skin with the dev build's Unlock everything", () => {
    fresh();
    save.devAll = 1;
    if (unlockMode("survival")) expect(ownedSkins()).toHaveLength(16);
    setUnlockAll(false);
  });

  it("announces a skin once, and nothing that was owned before skins were earned", () => {
    fresh();
    clear(roomsOf("destination").find(isBoss)!.id);
    expect(newSkins()).toEqual([]);                  // a save from before: Racer counts as shown
    clear(roomsOf("collect").find(isBoss)!.id);
    expect(newSkins()).toEqual(["checker"]);
    markSeen("checker");
    expect(newSkins()).toEqual([]);
  });

  it("puts Classic on you when the pair you wear isn't yours", () => {
    fresh();
    save.skin = "galaxy";
    expect(mySkin().id).toBe("classic");
    save.skin = "dots";
    expect(mySkin().id).toBe("dots");
  });
});
