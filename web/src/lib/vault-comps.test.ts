import { describe, expect, it } from "vitest";
import { askingFromRecords, dropOutliers, estimateValue, median, selectRecords, valueChangePct } from "./vault-comps";

const NOW = new Date("2026-12-04T12:00:00Z");
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const sale = (price: number, ago: number, extra = {}) => ({ price, date: day(ago), listing_type: "auction" as const, ...extra });

describe("median", () => {
  it("handles odd, even and empty", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe("dropOutliers", () => {
  it("removes one wild sale when there are enough", () => {
    expect(dropOutliers([10, 11, 12, 11, 10, 500])).not.toContain(500);
  });
  it("leaves tiny sets alone", () => {
    expect(dropOutliers([10, 500])).toEqual([10, 500]);
  });
});

describe("estimateValue", () => {
  it("returns no_sales when empty", () => {
    const r = estimateValue([], NOW);
    expect(r.status).toBe("no_sales");
    expect(r.valueUsd).toBeNull();
  });

  it("uses the median of recent sales", () => {
    const r = estimateValue([sale(20, 1), sale(30, 5), sale(25, 10), sale(100, 200)], NOW);
    expect(r.status).toBe("ok");
    expect(r.valueUsd).toBe(25);
    expect(r.lowUsd).toBe(20);
    expect(r.highUsd).toBe(30);
    expect(r.sampleCount).toBe(3);
  });

  it("falls back to older sales when fewer than 3 are recent", () => {
    const r = estimateValue([sale(40, 5), sale(50, 150), sale(60, 220)], NOW);
    expect(r.sampleCount).toBe(3);
    expect(r.valueUsd).toBe(50);
  });

  it("ignores asking prices and bad rows", () => {
    const r = estimateValue(
      [{ price: 999, date: day(1), listing_type: "fixed" as const }, { price: 0, date: day(1) }, sale(10, 2)],
      NOW,
    );
    expect(r.valueUsd).toBe(10);
    expect(r.sampleCount).toBe(1);
  });

  it("reports the newest sale date", () => {
    const r = estimateValue([sale(10, 9), sale(12, 2)], NOW);
    expect(r.lastSaleAt?.toISOString()).toBe(day(2));
  });
});

describe("selectRecords", () => {
  const pricing = {
    raw: { count: 1, records: [sale(5, 1)] },
    graded: [
      { company_name: "PSA", grades: [{ grade_value: "10", count: 1, records: [sale(200, 1)] }, { grade_value: "9", count: 1, records: [sale(80, 1)] }] },
    ],
  };
  it("returns raw sales for ungraded cards", () => {
    expect(selectRecords(pricing, {})[0].price).toBe(5);
  });
  it("matches company and grade", () => {
    expect(selectRecords(pricing, { company: "psa", value: "10" })[0].price).toBe(200);
    expect(selectRecords(pricing, { company: "PSA", value: "9" })[0].price).toBe(80);
  });
  it("returns nothing for an unknown grader", () => {
    expect(selectRecords(pricing, { company: "BGS", value: "9.5" })).toEqual([]);
  });
});

describe("askingFromRecords", () => {
  it("keeps only asking prices, newest first", () => {
    const r = askingFromRecords([
      { price: 50, date: day(5), listing_type: "fixed" as const },
      { price: 999, date: day(1), listing_type: "auction" as const },
      { price: 60, date: day(2), listing_type: "fixed" as const },
      { price: 0, date: day(1), listing_type: "fixed" as const },
    ]);
    expect(r.map((c) => c.priceUsd)).toEqual([60, 50]);
  });
});

describe("valueChangePct", () => {
  it("computes percent change", () => {
    expect(valueChangePct(100, 125)).toBe(25);
    expect(valueChangePct(null, 10)).toBeNull();
    expect(valueChangePct(0, 10)).toBeNull();
  });
});
