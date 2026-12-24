import { describe, expect, it } from "vitest";
import type { HostRecentSaleRowDTO } from "@/lib/live-room-recent-sales";
import { buildHostOrdersView, isPaidHostSale, parseHostOrdersLimit } from "@/lib/host-orders-view";

function row(id: string, at: string, over: Partial<HostRecentSaleRowDTO> = {}): HostRecentSaleRowDTO {
  return {
    id,
    kind: "variant_purchase",
    itemTitle: "Sweet 16",
    buyerUsername: "buyer",
    amountUsd: 28,
    paymentTone: "paid",
    statusLabel: "Approved",
    occurredAt: at,
    ...over,
  };
}

const rows = [
  row("c", "2026-12-17T03:30:00Z"),
  row("a", "2026-12-17T03:10:00Z"),
  row("b", "2026-12-17T03:20:00Z", { paymentTone: "retry", statusLabel: "Declined" }),
  row("g", "2026-12-17T03:25:00Z", { amountUsd: 0, statusLabel: "Giveaway" }),
  row("d", "2026-12-17T03:40:00Z", { amountUsd: 12.5 }),
];

describe("buildHostOrdersView", () => {
  it("numbers paid sales in the order they happened, whatever the display sort", () => {
    const oldest = buildHostOrdersView(rows, { filter: "paid", sort: "oldest" });
    expect(oldest.items.map((r) => [r.id, r.seq])).toEqual([
      ["a", 1],
      ["c", 2],
      ["d", 3],
    ]);
    const newest = buildHostOrdersView(rows, { filter: "paid", sort: "newest" });
    expect(newest.items.map((r) => [r.id, r.seq])).toEqual([
      ["d", 3],
      ["c", 2],
      ["a", 1],
    ]);
  });

  it("'paid' excludes declined, pending and $0 giveaway rows; 'all' keeps them", () => {
    const paid = buildHostOrdersView(rows, { filter: "paid", sort: "oldest" });
    expect(paid.items.map((r) => r.id)).toEqual(["a", "c", "d"]);
    const all = buildHostOrdersView(rows, { filter: "all", sort: "oldest" });
    expect(all.items.map((r) => r.id)).toEqual(["a", "b", "g", "c", "d"]);
    expect(all.items.map((r) => r.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it("totals only real paid sales", () => {
    const v = buildHostOrdersView(rows, { filter: "all", sort: "newest" });
    expect(v.paidCount).toBe(3);
    expect(v.paidTotalUsd).toBe(68.5);
    expect(v.totalCount).toBe(5);
  });

  it("handles an empty show", () => {
    const v = buildHostOrdersView([], { filter: "paid", sort: "newest" });
    expect(v).toEqual({ items: [], paidCount: 0, paidTotalUsd: 0, totalCount: 0 });
  });

  it("does not mutate the input", () => {
    const copy = rows.map((r) => r.id);
    buildHostOrdersView(rows, { filter: "all", sort: "newest" });
    expect(rows.map((r) => r.id)).toEqual(copy);
  });
});

describe("isPaidHostSale / parseHostOrdersLimit", () => {
  it("treats only positive paid amounts as sales", () => {
    expect(isPaidHostSale({ paymentTone: "paid", amountUsd: 1 })).toBe(true);
    expect(isPaidHostSale({ paymentTone: "paid", amountUsd: 0 })).toBe(false);
    expect(isPaidHostSale({ paymentTone: "pending", amountUsd: 10 })).toBe(false);
  });

  it("clamps the limit query param", () => {
    expect(parseHostOrdersLimit(null)).toBe(500);
    expect(parseHostOrdersLimit("abc")).toBe(500);
    expect(parseHostOrdersLimit("0")).toBe(500);
    expect(parseHostOrdersLimit("40")).toBe(40);
    expect(parseHostOrdersLimit("999999")).toBe(1000);
  });
});
