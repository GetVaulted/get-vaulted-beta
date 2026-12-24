/** Client helpers for the host's "Pay fee" button on off-platform (mark-sold) sales. */

import type { HostRecentSaleRowDTO } from "@/lib/live-room-recent-sales";

export type FeeCheckoutResult =
  | { ok: true; alreadyPaid: boolean; url: string | null; feeUsd: number }
  | { ok: false; error: string };

/** A sale row the host still owes a platform fee on (and can pay from here). */
export function saleFeeDue(row: Pick<HostRecentSaleRowDTO, "platformFeeDueUsd" | "purchaseId">): { purchaseId: string; feeUsd: number } | null {
  const fee = row.platformFeeDueUsd ?? 0;
  const id = row.purchaseId?.trim();
  if (!id || !(fee > 0)) return null;
  return { purchaseId: id, feeUsd: fee };
}

/** Normalise the checkout route's JSON (success or error) into one shape. */
export function parseFeeCheckoutResponse(status: number, json: unknown): FeeCheckoutResult {
  const j = (json && typeof json === "object" ? json : {}) as {
    error?: unknown;
    url?: unknown;
    alreadyPaid?: unknown;
    feeUsd?: unknown;
  };
  if (status < 200 || status >= 300) {
    return { ok: false, error: typeof j.error === "string" && j.error.trim() ? j.error : "Could not start the fee payment." };
  }
  const url = typeof j.url === "string" && j.url.trim() ? j.url.trim() : null;
  const alreadyPaid = Boolean(j.alreadyPaid);
  if (!url && !alreadyPaid) return { ok: false, error: "Could not start the fee payment." };
  return { ok: true, alreadyPaid, url, feeUsd: typeof j.feeUsd === "number" ? j.feeUsd : 0 };
}

export async function createOffPlatformFeeCheckout(liveRoomId: string, purchaseId: string): Promise<FeeCheckoutResult> {
  try {
    const res = await fetch(
      `/api/live-rooms/${encodeURIComponent(liveRoomId)}/off-platform-fees/${encodeURIComponent(purchaseId)}/checkout`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) },
    );
    const json = await res.json().catch(() => ({}));
    return parseFeeCheckoutResponse(res.status, json);
  } catch {
    return { ok: false, error: "Could not reach the server. Check your connection and try again." };
  }
}
