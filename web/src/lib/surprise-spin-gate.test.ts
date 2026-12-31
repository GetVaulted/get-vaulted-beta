import { describe, expect, it, vi } from "vitest";
import { surpriseSpinInProgress } from "@/lib/surprise-spin-gate";

const dbWith = (n: number) => ({ liveItemVariantPurchase: { count: vi.fn().mockResolvedValue(n) } });

describe("surpriseSpinInProgress", () => {
  it("is true while any paid spin on the item still waits on Stash / Pass / Trade", async () => {
    expect(await surpriseSpinInProgress(dbWith(1), "item")).toBe(true);
  });

  it("is false once every spin is answered", async () => {
    expect(await surpriseSpinInProgress(dbWith(0), "item")).toBe(false);
  });

  it("only looks at paid, unanswered spins that hold a result, on this item", async () => {
    const db = dbWith(0);
    await surpriseSpinInProgress(db, "item-7");
    expect(db.liveItemVariantPurchase.count).toHaveBeenCalledWith({
      where: {
        liveRoomItemId: "item-7",
        paymentStatus: "paid",
        revealDecidedAt: null,
        OR: [{ revealedLabel: { not: null } }, { revealHeldLabels: { isEmpty: false } }],
      },
    });
  });
});
