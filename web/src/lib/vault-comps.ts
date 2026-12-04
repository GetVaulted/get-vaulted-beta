import type { CardSightPricingRecord, CardSightPricingResponse } from "@/lib/cardsight";

/**
 * Turns CardSight sale records into one "what is this card worth right now" number.
 * Pure functions only (no network, no database) so they are easy to test.
 */

export type VaultValueStatus = "pending" | "ok" | "no_sales" | "error";

export type VaultComp = {
  title: string;
  priceUsd: number;
  soldAt: string | null;
  source: string | null;
  url: string | null;
  imageUrl: string | null;
};

function toComp(r: CardSightPricingRecord): VaultComp {
  return {
    title: (r.title ?? "Sold listing").toString().slice(0, 160),
    priceUsd: round2(r.price),
    soldAt: r.date ?? null,
    source: r.source ?? null,
    url: r.url ?? null,
    imageUrl: r.image_url ?? null,
  };
}

export type VaultValueEstimate = {
  status: Exclude<VaultValueStatus, "pending" | "error">;
  valueUsd: number | null;
  lowUsd: number | null;
  highUsd: number | null;
  sampleCount: number;
  lastSaleAt: Date | null;
  comps: VaultComp[];
};

/** How many of the newest sales feed the estimate. */
export const COMP_WINDOW = 10;
/** Prefer sales this recent; fall back to older ones when there are too few. */
export const RECENT_DAYS = 90;
export const MIN_RECENT_SALES = 3;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Drop wild one-offs (mislabelled lots, shill bids) using 1.5×IQR fences. Needs 5+ sales to act. */
export function dropOutliers(prices: number[]): number[] {
  if (prices.length < 5) return prices;
  const s = [...prices].sort((a, b) => a - b);
  const q1 = quantile(s, 0.25);
  const q3 = quantile(s, 0.75);
  const iqr = q3 - q1;
  const lo = q1 - 1.5 * iqr;
  const hi = q3 + 1.5 * iqr;
  const kept = prices.filter((p) => p >= lo && p <= hi);
  return kept.length >= 3 ? kept : prices;
}

function recordTime(r: CardSightPricingRecord): number {
  if (!r.date) return 0;
  const t = Date.parse(r.date);
  return Number.isFinite(t) ? t : 0;
}

function norm(s: string | null | undefined): string {
  return (s ?? "").toString().trim().toLowerCase().replace(/[^a-z0-9.]/g, "");
}

/** Pick the right pile of sales: raw copies, or the graded bucket that matches company + grade. */
export function selectRecords(
  pricing: CardSightPricingResponse | null | undefined,
  grade: { company?: string | null; value?: string | null },
): CardSightPricingRecord[] {
  if (!pricing) return [];
  const company = norm(grade.company);
  const value = norm(grade.value);
  if (!company) return pricing.raw?.records ?? [];

  const companyBlock = (pricing.graded ?? []).find((g) => {
    const n = norm(g.company_name);
    return n === company || n.includes(company) || company.includes(n);
  });
  if (!companyBlock) return [];
  if (!value) return companyBlock.grades.flatMap((g) => g.records ?? []);
  const bucket = companyBlock.grades.find((g) => norm(g.grade_value) === value);
  return bucket?.records ?? [];
}

export function estimateValue(
  records: CardSightPricingRecord[],
  now: Date = new Date(),
): VaultValueEstimate {
  const priced = records
    .filter((r) => typeof r.price === "number" && Number.isFinite(r.price) && r.price > 0)
    // Completed sales only: asking prices are not comps.
    .filter((r) => r.listing_type !== "fixed")
    .sort((a, b) => recordTime(b) - recordTime(a));

  if (priced.length === 0) {
    return { status: "no_sales", valueUsd: null, lowUsd: null, highUsd: null, sampleCount: 0, lastSaleAt: null, comps: [] };
  }

  const cutoff = now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000;
  const recent = priced.filter((r) => recordTime(r) >= cutoff);
  const pool = recent.length >= MIN_RECENT_SALES ? recent : priced;
  const window = pool.slice(0, COMP_WINDOW);

  const prices = dropOutliers(window.map((r) => r.price));
  const sorted = [...prices].sort((a, b) => a - b);
  const newest = recordTime(priced[0]);

  return {
    status: "ok",
    valueUsd: round2(median(prices)),
    lowUsd: round2(sorted[0]),
    highUsd: round2(sorted[sorted.length - 1]),
    sampleCount: prices.length,
    lastSaleAt: newest > 0 ? new Date(newest) : null,
    comps: window.map(toComp),
  };
}

/** Buy-It-Now asking prices, shown only when a card has no completed sales. These are NOT sales. */
export function askingFromRecords(records: CardSightPricingRecord[], max = 10): VaultComp[] {
  return records
    .filter((r) => r.listing_type === "fixed" && typeof r.price === "number" && Number.isFinite(r.price) && r.price > 0)
    .sort((a, b) => recordTime(b) - recordTime(a))
    .slice(0, max)
    .map((r) => ({ ...toComp(r), title: (r.title ?? "Listing").toString().slice(0, 160) }));
}

/** Percent change of the new value vs the previous one; null when either is missing. */
export function valueChangePct(previous: number | null | undefined, next: number | null | undefined): number | null {
  if (previous == null || next == null || previous <= 0) return null;
  return round2(((next - previous) / previous) * 100);
}
