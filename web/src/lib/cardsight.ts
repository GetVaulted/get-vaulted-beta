/**
 * CardSight AI client — SERVER ONLY. The API key must never ship in the mobile app.
 *
 * Verified against the official `cardsightai` SDK v4.4.1:
 *   base URL  https://api.cardsight.ai
 *   auth      X-API-Key header
 *   identify  POST multipart field "image" to /v1/identify/card or /v1/identify/card/{segment}
 *   pricing   GET /v1/pricing/{card_id}  and  POST /v1/pricing/ (bulk, up to 100 cards)
 *   segments  GET /v1/catalog/segments?is_identifiable=true
 *
 * CardSight terms: use the API to power your own end-user app, do not copy their data into a standalone
 * database. So we store only a card's identity and one refreshed value per vault card, never sale history.
 */

const BASE_URL = (process.env.CARDSIGHT_BASE_URL?.trim() || "https://api.cardsight.ai").replace(/\/+$/, "");

export function cardSightApiKey(): string | null {
  return process.env.CARDSIGHT_API_KEY?.trim() || process.env.CARDSIGHTAI_API_KEY?.trim() || null;
}

export function isCardSightConfigured(): boolean {
  return cardSightApiKey() != null;
}

export class CardSightError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "CardSightError";
    this.status = status;
    this.code = code;
  }
}

export type CardSightConfidence = "High" | "Medium" | "Low";

export type CardSightCardDetails = {
  id?: string;
  segmentId?: string;
  releaseId?: string;
  setId?: string;
  year?: string;
  manufacturer?: string;
  releaseName?: string;
  setName?: string;
  name?: string;
  number?: string;
  numberedTo?: number;
  attributes?: string[];
  parallelSuggestions?: Array<{ id: string; name: string; numberedTo?: number; confidence?: CardSightConfidence }>;
  suggestions?: CardSightCardDetails[];
};

export type CardSightSlabGrading = {
  confidence?: CardSightConfidence;
  company?: { name?: string; shortname?: string; abbreviation?: string } | string;
  grade?: { value?: string | number; name?: string; label?: string } | string | number;
  certNumber?: string;
};

export type CardSightDetection = {
  confidence: CardSightConfidence;
  card: CardSightCardDetails;
  grading?: CardSightSlabGrading;
  /** 0 = closest card to the camera, -1 the next one back, and so on. */
  zIndex?: number;
};

export type CardSightIdentifyResponse = {
  success: boolean;
  requestId?: string;
  detections?: CardSightDetection[];
  detectedCount?: number;
  identifiedCount?: number;
  processingTime?: number;
  messages?: Array<{ message?: string }>;
};

export type CardSightPricingRecord = {
  title?: string | null;
  price: number;
  date?: string | null;
  source?: string;
  listing_type?: "auction" | "fixed" | null;
  url?: string | null;
  image_url?: string | null;
  parallel_id?: string | null;
  parallel_name?: string | null;
};

export type CardSightPricingResponse = {
  card?: { card_id: string; name?: string; number?: string | null };
  raw?: { count: number; records: CardSightPricingRecord[] };
  graded?: Array<{
    company_name: string;
    grades: Array<{ grade_value: string; count: number; records: CardSightPricingRecord[] }>;
  }>;
  meta?: { last_sale_date?: string | null; total_records?: number };
};

export type CardSightBulkPricingResponse = {
  results: Array<{
    card_id: string;
    success: boolean;
    data?: CardSightPricingResponse;
    error?: { code: string; message: string };
  }>;
};

export type CardSightSegment = {
  id: string;
  name: string;
  shortname: string | null;
  is_identifiable: boolean;
};

async function csFetch<T>(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const key = cardSightApiKey();
  if (!key) throw new CardSightError("Card scanning is not configured yet.", 503, "not_configured");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 25_000);
  try {
    const { timeoutMs: _ignored, ...rest } = init;
    const res = await fetch(`${BASE_URL}${path}`, {
      ...rest,
      headers: { "X-API-Key": key, Accept: "application/json", ...(rest.headers as Record<string, string> | undefined) },
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!res.ok) {
      const b = body as { error?: { message?: string } | string; message?: string } | null;
      const msg =
        (typeof b?.error === "object" ? b?.error?.message : b?.error) ||
        b?.message ||
        `CardSight request failed (${res.status})`;
      throw new CardSightError(String(msg), res.status);
    }
    return body as T;
  } catch (e) {
    if (e instanceof CardSightError) throw e;
    if (e instanceof Error && e.name === "AbortError") {
      throw new CardSightError("Card lookup timed out. Try again.", 504, "timeout");
    }
    throw new CardSightError("Card lookup is unavailable right now.", 502, "unreachable");
  } finally {
    clearTimeout(timer);
  }
}

/** Identify the card(s) in a photo. `segment` is a name or shortname (e.g. "football", "magic"). */
export async function identifyCardImage(args: {
  image: Uint8Array;
  mimeType: string;
  segment?: string | null;
}): Promise<CardSightIdentifyResponse> {
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(args.image)], { type: args.mimeType || "image/jpeg" }), "card.jpg");
  const segment = args.segment?.trim();
  const path = segment ? `/v1/identify/card/${encodeURIComponent(segment)}` : "/v1/identify/card";
  return csFetch<CardSightIdentifyResponse>(path, { method: "POST", body: form, timeoutMs: 30_000 });
}

export async function getCardPricing(
  cardId: string,
  opts: { parallelId?: string | null; period?: string; listingType?: "auction" | "fixed" | "both"; limit?: number } = {},
): Promise<CardSightPricingResponse> {
  const q = new URLSearchParams();
  // "null" asks for the base card only; omit to include every parallel.
  q.set("parallel_id", opts.parallelId ?? "null");
  q.set("period", opts.period ?? "all");
  q.set("listing_type", opts.listingType ?? "auction");
  q.set("limit", String(opts.limit ?? 25));
  return csFetch<CardSightPricingResponse>(`/v1/pricing/${encodeURIComponent(cardId)}?${q.toString()}`);
}

/** Bulk pricing for up to 100 cards sharing one parallel filter. */
export async function getBulkPricing(
  cardIds: string[],
  opts: { parallelId?: string | null; period?: string; listingType?: "auction" | "fixed" | "both"; limit?: number } = {},
): Promise<CardSightBulkPricingResponse> {
  return csFetch<CardSightBulkPricingResponse>("/v1/pricing/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      card_ids: cardIds.slice(0, 100),
      parallel_id: opts.parallelId ?? null,
      period: opts.period ?? "all",
      listing_type: opts.listingType ?? "auction",
      limit: opts.limit ?? 25,
    }),
    timeoutMs: 40_000,
  });
}

let segmentCache: { at: number; segments: CardSightSegment[] } | null = null;
const SEGMENT_TTL_MS = 6 * 60 * 60 * 1000;

/** Categories CardSight can identify (sports, Pokémon, Magic, …). Cached; free of per-card cost. */
export async function listIdentifiableSegments(): Promise<CardSightSegment[]> {
  if (segmentCache && Date.now() - segmentCache.at < SEGMENT_TTL_MS) return segmentCache.segments;
  const data = await csFetch<{ segments?: CardSightSegment[] }>("/v1/catalog/segments?is_identifiable=true&take=100");
  const segments = (data.segments ?? []).filter((s) => s.is_identifiable);
  segmentCache = { at: Date.now(), segments };
  return segments;
}
