import { describe, expect, it } from "vitest";
import { buildEntrantViews, entryMethodLabel, parseGiveawayEntriesPayload } from "@/lib/host-giveaway-entries";

describe("host giveaway entries", () => {
  it("labels entry methods", () => {
    expect(entryMethodLabel("purchase")).toBe("Purchase");
    expect(entryMethodLabel("amoe_form")).toBe("AMOE");
    expect(entryMethodLabel("watch_enter")).toBe("In show");
    expect(entryMethodLabel(undefined)).toBeNull();
  });

  it("numbers entrants in server order and shows methods only on buyers giveaways", () => {
    const rows = [
      { userId: "a", username: "ann", method: "purchase" as const },
      { userId: "b", username: "bob", method: "amoe_form" as const },
    ];
    expect(buildEntrantViews(rows, "buyers").map((r) => [r.position, r.username, r.methodLabel])).toEqual([
      [1, "ann", "Purchase"],
      [2, "bob", "AMOE"],
    ]);
    expect(buildEntrantViews(rows, "open").every((r) => r.methodLabel === null)).toBe(true);
  });

  it("flags open-giveaway entrants who left the show", () => {
    const v = buildEntrantViews(
      [
        { userId: "a", username: "ann", method: "watch_enter", activeInRoom: false },
        { userId: "b", username: "bob", method: "watch_enter", activeInRoom: true },
      ],
      "open",
    );
    expect(v.map((r) => r.leftShow)).toEqual([true, false]);
  });

  it("tolerates a bad payload", () => {
    expect(parseGiveawayEntriesPayload(null)).toEqual([]);
    expect(parseGiveawayEntriesPayload({ entries: "x" })).toEqual([]);
    expect(parseGiveawayEntriesPayload({ entries: [{ userId: "a", username: "ann" }, { nope: 1 }] })).toEqual([
      { userId: "a", username: "ann" },
    ]);
  });
});
