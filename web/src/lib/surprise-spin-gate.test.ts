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

  it("counts spins that are waiting on the seller, being drawn, or being paid for right now", async () => {
    const db = dbWith(0);
    const now = new Date("2026-12-31T04:00:00Z");
    await surpriseSpinInProgress(db, "item-7", now);
    const recent = new Date("2026-12-31T03:58:00Z"); // 2 minutes earlier
    expect(db.liveItemVariantPurchase.count).toHaveBeenCalledWith({
      where: {
        liveRoomItemId: "item-7",
        OR: [
          { paymentStatus: "paid", revealDecidedAt: null, revealedLabel: { not: null } },
          { paymentStatus: "paid", revealDecidedAt: null, revealHeldLabels: { isEmpty: false } },
          { paymentStatus: "paid", revealDecidedAt: null, createdAt: { gte: recent } },
          { paymentStatus: "pending_payment", createdAt: { gte: recent } },
        ],
      },
    });
  });
});
