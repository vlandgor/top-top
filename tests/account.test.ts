import { describe, expect, it } from "vitest";
import { cleanName } from "../src/net/account";

describe("account names", () => {
  it("trims and squeezes spaces", () => {
    expect(cleanName("  Vlad  ")).toBe("Vlad");
    expect(cleanName("Teal   Boot")).toBe("Teal Boot");
  });
  it("keeps names of 2 to 16 characters, counted as the player sees them", () => {
    expect(cleanName("V")).toBeNull();
    expect(cleanName("   ")).toBeNull();
    expect(cleanName("Ab")).toBe("Ab");
    expect(cleanName("a".repeat(16))).toBe("a".repeat(16));
    expect(cleanName("a".repeat(17))).toBeNull();
    expect(cleanName("Влад")).toBe("Влад");
  });
});
