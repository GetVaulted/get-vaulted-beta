/** Client helpers for the seller's Surprise Set tools (take an item out, spin again, edit the set). */

import type { SurpriseSetForHost } from "@/lib/surprise-set-host-tools";

export type SurpriseToolResult<T = Record<string, unknown>> = ({ ok: true } & T) | { ok: false; error: string };

async function call<T>(url: string, init: RequestInit, fallback: string): Promise<SurpriseToolResult<T>> {
  try {
    const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init.headers ?? {}) } });
    const json = (await res.json().catch(() => ({}))) as { error?: unknown } & Record<string, unknown>;
    if (!res.ok) {
      return { ok: false, error: typeof json.error === "string" && json.error.trim() ? json.error : fallback };
    }
    return { ok: true, ...(json as T) };
  } catch {
    return { ok: false, error: "Could not reach the server. Check your connection and try again." };
  }
}

const base = (roomId: string) => `/api/live-rooms/${encodeURIComponent(roomId)}`;

export function takeOutSurpriseUnit(roomId: string, purchaseId: string) {
  return call<{ previousLabel?: string }>(
    `${base(roomId)}/reveals/${encodeURIComponent(purchaseId)}/take-out`,
    { method: "POST", body: "{}" },
    "Could not take that item out.",
  );
}

export function respinSurpriseUnit(roomId: string, purchaseId: string) {
  return call<{ label?: string; previousLabel?: string | null }>(
    `${base(roomId)}/reveals/${encodeURIComponent(purchaseId)}/respin`,
    { method: "POST", body: "{}" },
    "Could not spin again.",
  );
}

export function passSurpriseSpinClient(roomId: string, purchaseId: string) {
  return call<{ label?: string; passedLabel?: string }>(
    `${base(roomId)}/reveals/${encodeURIComponent(purchaseId)}/pass`,
    { method: "POST", body: "{}" },
    "Could not spin again.",
  );
}

/** Keep the latest result, or pass `label` to keep an earlier result this spin landed on. */
export function stashSurpriseSpinClient(roomId: string, purchaseId: string, label?: string | null) {
  return call<{ label?: string }>(
    `${base(roomId)}/reveals/${encodeURIComponent(purchaseId)}/stash`,
    { method: "POST", body: JSON.stringify(label ? { label } : {}) },
    "Could not stash that item.",
  );
}

export function tradeSurpriseSpinClient(roomId: string, purchaseId: string, otherPurchaseId: string) {
  return call<{ label?: string }>(
    `${base(roomId)}/reveals/${encodeURIComponent(purchaseId)}/trade`,
    { method: "POST", body: JSON.stringify({ otherPurchaseId }) },
    "Could not trade.",
  );
}

export function loadSurpriseSetForHost(roomId: string, itemId: string) {
  return call<{ set: SurpriseSetForHost }>(
    `${base(roomId)}/items/${encodeURIComponent(itemId)}/surprise-set`,
    { method: "GET", cache: "no-store" },
    "Could not load the set.",
  );
}

export function saveSurpriseSetItems(roomId: string, itemId: string, items: unknown) {
  return call<{ totalUnits?: number; unclaimedUnits?: number }>(
    `${base(roomId)}/items/${encodeURIComponent(itemId)}/surprise-set`,
    { method: "PATCH", body: JSON.stringify({ items }) },
    "Could not update the set.",
  );
}
