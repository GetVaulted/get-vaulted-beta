import type { HostRecentSaleRowDTO } from "@/lib/live-room-recent-sales";

export type HostOrdersFilter = "paid" | "all";
export type HostOrdersSort = "newest" | "oldest";

export type HostOrderViewRow = HostRecentSaleRowDTO & {
  /** Position in the show's sequence of sales: #1 is the first sale of the show. */
  seq: number;
};

/** A real paid sale — giveaway prizes ($0) are listed under "All" only. */
export function isPaidHostSale(row: Pick<HostRecentSaleRowDTO, "paymentTone" | "amountUsd">): boolean {
  return row.paymentTone === "paid" && row.amountUsd > 0;
}

/**
 * Orders popup model. Rows are numbered oldest → newest (so "#12" is the same sale whichever way the
 * list is sorted), then filtered and sorted for display.
 */
export function buildHostOrdersView(
  rows: HostRecentSaleRowDTO[],
  opts: { filter: HostOrdersFilter; sort: HostOrdersSort },
) {
  const chronological = rows
    .filter((r) => (opts.filter === "paid" ? isPaidHostSale(r) : true))
    .slice()
    .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id.localeCompare(b.id))
    .map((r, i): HostOrderViewRow => ({ ...r, seq: i + 1 }));

  const items = opts.sort === "newest" ? chronological.slice().reverse() : chronological;

  const paid = rows.filter(isPaidHostSale);
  const paidTotalUsd = Math.round(paid.reduce((sum, r) => sum + r.amountUsd, 0) * 100) / 100;

  return {
    items,
    paidCount: paid.length,
    paidTotalUsd,
    totalCount: rows.length,
  };
}

/** Clamp the `limit` query param for the host orders route. */
export function parseHostOrdersLimit(raw: string | null, fallback = 500, max = 1000): number {
  const n = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, max);
}
