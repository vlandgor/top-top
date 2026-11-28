import { describe, expect, it } from "vitest";
import { groupFriends, type Activity, type Friend } from "../src/net/friends";
import { ago, setLang } from "../src/i18n";

const f = (id: string, name: string, kind: Friend["kind"], since = "2026-11-01T00:00:00Z", lastSeen = "2026-11-01T00:00:00Z"): Friend =>
  ({ id, name, kind, since, lastSeen });

describe("friends list", () => {
  const list = [
    f("1", "Sam", "friend", undefined, "2026-11-20T00:00:00Z"),
    f("2", "mira", "friend"),
    f("3", "Ivan", "friend", undefined, "2026-11-27T00:00:00Z"),
    f("4", "Oksana", "incoming", "2026-11-28T10:00:00Z"),
    f("5", "Theo", "incoming", "2026-11-27T10:00:00Z"),
    f("6", "Lena", "outgoing"),
  ];
  const online = new Map<string, Activity>([["1", "solo"], ["2", "menus"], ["6", "menus"]]);
  const g = groupFriends(list, online);

  it("puts requests first, newest on top", () => expect(g.incoming.map(x => x.name)).toEqual(["Oksana", "Theo"]));
  it("lists friends online by name", () => expect(g.online.map(x => x.name)).toEqual(["mira", "Sam"]));
  it("lists friends offline, the most recently seen first", () => expect(g.offline.map(x => x.name)).toEqual(["Ivan"]));
  it("counts test bots as online", () => {
    const b = groupFriends([...list, { ...f("9", "Juno", "friend"), botSkill: "normal" }], online);
    expect(b.online.map(x => x.name)).toEqual(["Juno", "mira", "Sam"]);
  });
  it("keeps requests you sent apart, even if that player is online", () => expect(g.outgoing.map(x => x.name)).toEqual(["Lena"]));
});

describe("last seen", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  it("says how long ago, in the language in use", () => {
    setLang("en");
    expect(ago("2026-11-28T10:00:00Z", now)).toBe("2 hours ago");
    expect(ago("2026-11-27T11:00:00Z", now)).toBe("yesterday");
    expect(ago("2026-11-28T11:59:40Z", now)).toBe("now");
    setLang("uk");
    expect(ago("2026-11-28T10:00:00Z", now)).toBe("2 години тому");
    setLang("en");
  });
});
