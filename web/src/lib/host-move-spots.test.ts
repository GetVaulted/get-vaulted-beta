import { describe, expect, it } from "vitest";
import {
  buildMoveConfirmBody,
  buildMovePreviewBody,
  endedShowsOnly,
  movableLots,
  type MoveSoldSpotsPreview,
} from "@/lib/host-move-spots";

const totals: MoveSoldSpotsPreview["totals"] = { items: 2, paidSpots: 14, pendingSpots: 1, bids: 0, buyers: 9 };

describe("host move sold spots helpers", () => {
  it("preview body has no confirm flag, so nothing is written", () => {
    expect(buildMovePreviewBody("old", ["a"])).toEqual({ sourceRoomId: "old", itemIds: ["a"] });
    expect(buildMovePreviewBody("old", [])).not.toHaveProperty("confirm");
  });

  it("confirm body echoes exactly the reviewed totals the server checks", () => {
    expect(buildMoveConfirmBody("old", ["a", "b"], totals)).toEqual({
      sourceRoomId: "old",
      itemIds: ["a", "b"],
      confirm: true,
      expect: { items: 2, paidSpots: 14, pendingSpots: 1, buyers: 9 },
    });
  });

  it("lists only lots with sold spots", () => {
    const items = [
      { id: "1", title: "A", paidSpots: 3, pendingSpots: 0, bids: 0, moving: false },
      { id: "2", title: "B", paidSpots: 0, pendingSpots: 2, bids: 0, moving: false },
    ];
    expect(movableLots(items).map((i) => i.id)).toEqual(["1"]);
  });

  it("offers only other, ended shows", () => {
    const rooms = [
      { id: "now", status: "live" },
      { id: "e1", status: "ended" },
      { id: "e2", status: "ended" },
      { id: "s1", status: "scheduled" },
    ];
    expect(endedShowsOnly(rooms, "now").map((r) => r.id)).toEqual(["e1", "e2"]);
    expect(endedShowsOnly([{ id: "e1", status: "ended" }], "e1")).toEqual([]);
  });
});
