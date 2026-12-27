import { searchUspsBaseRate } from "@/lib/usps/rates";
import { marketplaceListingRateKey, type MarketplaceCheckoutRateQuote } from "@/lib/marketplace-shipping-offer";

/**
 * Buyer-facing price quotes for USPS Ground Advantage (the only service Get Vaulted ships with).
 *
 * USPS only allows a limited number of price lookups per hour on a new account, and the same package going to
 * the same ZIP gets the same price all day, so every quote is remembered for hours and identical requests that
 * arrive together share one lookup.
 */
const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 2000;

const cache = new Map<string, { expiresAt: number; cents: number }>();
const inflight = new Map<string, Promise<number>>();

export function clearUspsQuoteCache(): void {
  cache.clear();
  inflight.clear();
}

function zip5(z: string): string {
  return z.replace(/\D/g, "").slice(0, 5);
}

export type UspsQuoteInput = {
  fromZip: string;
  toZip: string;
  weightOz: number;
  lengthIn: number;
  widthIn: number;
  heightIn: number;
};

/** Price in cents for one Ground Advantage package. Weight and size round UP so a quote never undercharges. */
export async function quoteUspsGroundCents(input: UspsQuoteInput): Promise<number> {
  const fromZip = zip5(input.fromZip);
  const toZip = zip5(input.toZip);
  if (fromZip.length !== 5 || toZip.length !== 5) throw new Error("USPS_QUOTE_NEEDS_ZIP");
  const weightOz = Math.max(1, Math.ceil(input.weightOz));
  const [l, w, h] = [input.lengthIn, input.widthIn, input.heightIn].map((n) => Math.max(1, Math.ceil(n)));
  const key = `${fromZip}|${toZip}|${weightOz}|${l}x${w}x${h}`;

  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.cents;
  const pending = inflight.get(key);
  if (pending) return pending;

  const p = searchUspsBaseRate({ originZip: fromZip, destinationZip: toZip, weightOz, lengthIn: l, widthIn: w, heightIn: h })
    .then((r) => {
      if (cache.size >= MAX_ENTRIES) cache.clear();
      cache.set(key, { expiresAt: Date.now() + TTL_MS, cents: r.priceCents });
      return r.priceCents;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, p);
  return p;
}

export const USPS_QUOTE_CARRIER = "USPS";
export const USPS_QUOTE_SERVICE = "Ground Advantage";

/** The single option offered at marketplace checkout once labels come from USPS. */
export function uspsGroundCheckoutQuote(cents: number): MarketplaceCheckoutRateQuote {
  return {
    id: marketplaceListingRateKey({ carrier: USPS_QUOTE_CARRIER, serviceLevel: USPS_QUOTE_SERVICE }),
    carrier: USPS_QUOTE_CARRIER,
    serviceLevel: USPS_QUOTE_SERVICE,
    estimatedDelivery: "Estimated 2–5 business days",
    estimatedDays: 5,
    amount: (Math.max(0, cents) / 100).toFixed(2),
    currency: "USD",
    trackingIncluded: true,
    insuranceAvailable: false,
  };
}
