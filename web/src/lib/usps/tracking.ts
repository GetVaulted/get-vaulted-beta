import { UspsApiError, uspsFetch, readUspsJsonSafe } from "@/lib/usps/client";

export type UspsTrackingStatus = "pre_transit" | "in_transit" | "out_for_delivery" | "delivered" | "returned" | "failure" | "unknown";

export type UspsTrackingEvent = { description: string; at: string | null; city: string | null; state: string | null };

export type UspsTracking = {
  trackingNumber: string;
  status: UspsTrackingStatus;
  statusText: string;
  deliveredAt: string | null;
  events: UspsTrackingEvent[];
};

/** Map USPS's free-text status category onto the small set of states the app understands. */
export function normalizeUspsTrackingStatus(category: string | null | undefined, summary?: string | null): UspsTrackingStatus {
  const text = `${category ?? ""} ${summary ?? ""}`.toLowerCase();
  if (!text.trim()) return "unknown";
  if (text.includes("out for delivery")) return "out_for_delivery";
  if (text.includes("delivered") && !text.includes("undelivered") && !text.includes("not delivered")) return "delivered";
  if (text.includes("return to sender") || text.includes("returned")) return "returned";
  if (text.includes("undeliverable") || text.includes("alert") || text.includes("exception")) return "failure";
  if (text.includes("pre-shipment") || text.includes("label created") || text.includes("shipping label created")) return "pre_transit";
  if (text.includes("transit") || text.includes("accepted") || text.includes("arrived") || text.includes("departed") || text.includes("processed")) return "in_transit";
  return "unknown";
}

export async function getUspsTracking(trackingNumber: string): Promise<UspsTracking | null> {
  const res = await uspsFetch(`/tracking/v3r2/tracking/${encodeURIComponent(trackingNumber)}?expand=DETAIL`);
  const body = await readUspsJsonSafe(res);
  if (res.status === 404) return null;
  if (!res.ok) throw new UspsApiError(`USPS tracking failed (${res.status}).`, res.status, body);
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const category = typeof o.statusCategory === "string" ? o.statusCategory : null;
  const summary = typeof o.statusSummary === "string" ? o.statusSummary : typeof o.status === "string" ? o.status : null;
  const rawEvents = Array.isArray(o.trackingEvents) ? (o.trackingEvents as Array<Record<string, unknown>>) : [];
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const events = rawEvents.map((e) => ({
    description: str(e.eventType) ?? str(e.name) ?? "",
    at: str(e.eventTimestamp),
    city: str(e.eventCity),
    state: str(e.eventState),
  }));
  const status = normalizeUspsTrackingStatus(category, summary);
  const deliveredAt = status === "delivered" ? (events.find((e) => /deliver/i.test(e.description))?.at ?? events[0]?.at ?? null) : null;
  return { trackingNumber, status, statusText: summary ?? category ?? "", deliveredAt, events };
}
