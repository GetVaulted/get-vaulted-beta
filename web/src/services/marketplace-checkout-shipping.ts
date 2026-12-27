import { hasCompleteParcel } from "@/lib/listing-publish";
import { resolveMarketplaceQuoteParcel } from "@/lib/marketplace-parcel-defaults";
import {
  marketplaceListingRateKey,
  marketplaceOfferableRates,
  pickMarketplaceCheckoutRate,
  type MarketplaceCheckoutRateQuote,
} from "@/lib/marketplace-shipping-offer";
import { prisma } from "@/lib/prisma";
import {
  formatShipFromLabel,
  normalizeQuoteCountry,
  toShippoQuoteAddress,
  type StructuredShipAddress,
} from "@/lib/shippo-quote-address";
import { isShippoConfigured, shippoCreateShipment, shippoListRates } from "@/lib/shippo";
import { isUspsConfigured } from "@/lib/usps/config";
import { parcelToUspsUnits, shouldUseUspsLabels } from "@/lib/usps/order-label";
import { quoteUspsGroundCents, uspsGroundCheckoutQuote } from "@/lib/usps/quote";

export type CheckoutShipTo = {
  shipRecipientName: string;
  shipAddress: string;
  shipAddressLine2?: string;
  shipCity: string;
  shipState: string;
  shipZip: string;
  shipCountry: string;
};

export type ResolvedCheckoutShipping = {
  shippingPriceUsd: number;
  carrier: string | null;
  service: string | null;
  shippoRateId: string | null;
};

type ShippoRateRow = {
  object_id?: string;
  amount?: string;
  currency?: string;
  provider?: string;
  servicelevel?: { name?: string };
  duration_terms?: string;
  estimated_days?: number | null;
  attributes?: string[];
};

function rateHasAttribute(rate: ShippoRateRow, token: string): boolean {
  return (rate.attributes ?? []).some((a) => a.toUpperCase() === token.toUpperCase());
}

function deliveryLabelAndDays(rate: ShippoRateRow): { label: string; estimatedDays: number | null } {
  if (rate.duration_terms?.trim()) {
    const d = rate.estimated_days != null && rate.estimated_days > 0 ? rate.estimated_days : null;
    return { label: rate.duration_terms.trim(), estimatedDays: d };
  }
  const days = rate.estimated_days;
  if (days != null && days > 0) {
    if (days === 1) return { label: "Estimated 1 business day", estimatedDays: days };
    return { label: `Estimated ${days} business days`, estimatedDays: days };
  }
  return { label: "Delivery time varies by carrier", estimatedDays: null };
}

function mapShippoRateToQuote(rate: ShippoRateRow): MarketplaceCheckoutRateQuote | null {
  if (!rate.object_id) return null;
  const trackingIncluded =
    rateHasAttribute(rate, "TRACKING") ||
    rateHasAttribute(rate, "TRACKING_INCLUDED") ||
    !rateHasAttribute(rate, "NO_TRACKING");
  const insuranceAvailable = rateHasAttribute(rate, "INSURANCE") || rateHasAttribute(rate, "INSURANCE_INCLUDED");
  const { label, estimatedDays } = deliveryLabelAndDays(rate);
  const carrier = rate.provider?.trim() || "Carrier";
  const serviceLevel = rate.servicelevel?.name?.trim() || "Standard";
  return {
    id: marketplaceListingRateKey({ carrier, serviceLevel }),
    carrier,
    serviceLevel,
    estimatedDelivery: label,
    estimatedDays,
    amount: rate.amount ?? "0",
    currency: (rate.currency ?? "USD").toUpperCase(),
    trackingIncluded,
    insuranceAvailable,
  };
}

function compareQuotes(a: MarketplaceCheckoutRateQuote, b: MarketplaceCheckoutRateQuote): number {
  const pa = Number(a.amount);
  const pb = Number(b.amount);
  if (pa !== pb) return pa - pb;
  const da = a.estimatedDays ?? 999;
  const db = b.estimatedDays ?? 999;
  if (da !== db) return da - db;
  return `${a.carrier} ${a.serviceLevel}`.localeCompare(`${b.carrier} ${b.serviceLevel}`);
}

function mockCheckoutRateQuotes(): MarketplaceCheckoutRateQuote[] {
  const rows: Omit<MarketplaceCheckoutRateQuote, "id">[] = [
    {
      carrier: "USPS",
      serviceLevel: "Ground Advantage",
      estimatedDelivery: "Estimated 3–5 business days",
      estimatedDays: 5,
      amount: "4.35",
      currency: "USD",
      trackingIncluded: true,
      insuranceAvailable: true,
    },
    {
      carrier: "UPS",
      serviceLevel: "Ground",
      estimatedDelivery: "Estimated 2–4 business days",
      estimatedDays: 3,
      amount: "7.25",
      currency: "USD",
      trackingIncluded: true,
      insuranceAvailable: true,
    },
    {
      carrier: "FedEx",
      serviceLevel: "Home Delivery",
      estimatedDelivery: "Estimated 2–5 business days",
      estimatedDays: 4,
      amount: "8.10",
      currency: "USD",
      trackingIncluded: true,
      insuranceAvailable: true,
    },
  ];
  return rows
    .map((row) => ({
      ...row,
      id: marketplaceListingRateKey(row),
    }))
    .sort(compareQuotes);
}

async function loadListingShippingContext(listingId: string) {
  return prisma.listing.findUnique({
    where: { id: listingId },
    select: {
      id: true,
      shippingPriceUsd: true,
      parcelWeightOz: true,
      parcelLengthIn: true,
      parcelWidthIn: true,
      parcelHeightIn: true,
      shippingCategory: true,
      marketplaceShippingOfferScope: true,
      marketplaceAllowedRateKeys: true,
      marketplaceAllowedCarriers: true,
      platformShippingProfile: {
        select: {
          defaultWeightOz: true,
          defaultLengthIn: true,
          defaultWidthIn: true,
          defaultHeightIn: true,
        },
      },
      shipFromAddress: {
        select: {
          fullName: true,
          line1: true,
          line2: true,
          city: true,
          state: true,
          postalCode: true,
          country: true,
        },
      },
      seller: {
        select: {
          shipFromName: true,
          shipFromStreet: true,
          shipFromCity: true,
          shipFromState: true,
          shipFromZip: true,
          shipFromCountry: true,
        },
      },
    },
  });
}

function resolveShipFromStructured(
  listing: NonNullable<Awaited<ReturnType<typeof loadListingShippingContext>>>,
): StructuredShipAddress | null {
  const addr = listing.shipFromAddress;
  if (addr?.line1 && addr.city && addr.state && addr.postalCode && addr.country) {
    return {
      name: addr.fullName || "Seller",
      line1: addr.line1,
      line2: addr.line2,
      city: addr.city,
      state: addr.state,
      postalCode: addr.postalCode,
      country: addr.country,
    };
  }
  const from = listing.seller;
  if (!from.shipFromStreet || !from.shipFromCity || !from.shipFromState || !from.shipFromZip || !from.shipFromCountry) {
    return null;
  }
  return {
    name: from.shipFromName || "Seller",
    line1: from.shipFromStreet,
    line2: null,
    city: from.shipFromCity,
    state: from.shipFromState,
    postalCode: from.shipFromZip,
    country: from.shipFromCountry,
  };
}

function shipToStructured(shipTo: CheckoutShipTo): StructuredShipAddress {
  return {
    name: shipTo.shipRecipientName || "Buyer",
    line1: shipTo.shipAddress,
    line2: shipTo.shipAddressLine2,
    city: shipTo.shipCity,
    state: shipTo.shipState,
    postalCode: shipTo.shipZip,
    country: shipTo.shipCountry || "US",
  };
}

async function fetchRawShippoQuotes(
  listing: NonNullable<Awaited<ReturnType<typeof loadListingShippingContext>>>,
  shipTo: CheckoutShipTo,
): Promise<{ rates: MarketplaceCheckoutRateQuote[]; mock: boolean; shipFromLabel: string | null }> {
  const parcel = resolveMarketplaceQuoteParcel(listing);
  const shipFrom = resolveShipFromStructured(listing);
  if (!shipFrom) {
    throw new Error("SELLER_SHIP_FROM_INCOMPLETE");
  }
  const shipFromLabel = formatShipFromLabel(shipFrom);

  if (await shouldUseUspsLabels()) {
    // Labels come from USPS, so buyers see the USPS Ground Advantage price (the only service we ship with).
    if (!isUspsConfigured()) return { rates: mockCheckoutRateQuotes(), mock: true, shipFromLabel };
    if (normalizeQuoteCountry(shipTo.shipCountry || "US") !== "US") return { rates: [], mock: false, shipFromLabel };
    const units = parcelToUspsUnits(parcel);
    const cents = await quoteUspsGroundCents({
      fromZip: shipFrom.postalCode,
      toZip: shipTo.shipZip,
      ...units,
    });
    return { rates: [uspsGroundCheckoutQuote(cents)], mock: false, shipFromLabel };
  }

  if (!isShippoConfigured()) {
    return { rates: mockCheckoutRateQuotes(), mock: true, shipFromLabel };
  }

  const shipment = (await shippoCreateShipment({
    address_from: toShippoQuoteAddress(shipFrom),
    address_to: toShippoQuoteAddress(shipToStructured(shipTo), { residential: true }),
    parcels: [parcel],
    async: false,
  })) as { object_id?: string; rates?: ShippoRateRow[] };

  const sid = shipment.object_id;
  if (!sid) throw new Error("SHIPPO_SHIPMENT_FAILED");

  const inlineRates = Array.isArray(shipment.rates) ? shipment.rates : [];
  const ratesRes =
    inlineRates.length > 0
      ? { results: inlineRates }
      : ((await shippoListRates(sid)) as { results?: ShippoRateRow[] });
  const quotes = (ratesRes.results ?? [])
    .map(mapShippoRateToQuote)
    .filter((q): q is MarketplaceCheckoutRateQuote => q != null)
    .sort(compareQuotes);

  return { rates: quotes, mock: false, shipFromLabel };
}

export async function fetchMarketplaceCheckoutShippingRates(args: {
  listingId: string;
  shipTo: CheckoutShipTo;
}): Promise<{ rates: MarketplaceCheckoutRateQuote[]; mock: boolean; shipFromLabel: string | null }> {
  const listing = await loadListingShippingContext(args.listingId);
  if (!listing) throw new Error("LISTING_NOT_FOUND");

  if (listing.shippingPriceUsd > 0) {
    return { rates: [], mock: false, shipFromLabel: null };
  }

  const { rates: raw, mock, shipFromLabel } = await fetchRawShippoQuotes(listing, args.shipTo);
  let offerable = marketplaceOfferableRates(
    raw,
    listing.marketplaceShippingOfferScope,
    listing.marketplaceAllowedRateKeys,
    listing.marketplaceAllowedCarriers,
  );
  if (offerable.length === 0 && raw.length > 0) {
    console.warn("[checkout-shipping] seller offer filter returned no rates; using live Shippo quotes", {
      listingId: args.listingId,
      scope: listing.marketplaceShippingOfferScope,
      rawCount: raw.length,
      parcelComplete: hasCompleteParcel(listing),
    });
    offerable = raw;
  }
  return { rates: offerable, mock, shipFromLabel };
}

export async function resolveMarketplaceCheckoutShipping(args: {
  listingId: string;
  shipTo: CheckoutShipTo;
  selectedShippingRateId?: string | null;
}): Promise<ResolvedCheckoutShipping> {
  const listing = await loadListingShippingContext(args.listingId);
  if (!listing) throw new Error("LISTING_NOT_FOUND");

  if (listing.shippingPriceUsd > 0) {
    return {
      shippingPriceUsd: listing.shippingPriceUsd,
      carrier: null,
      service: null,
      shippoRateId: null,
    };
  }

  const rateId = args.selectedShippingRateId?.trim();
  if (!rateId) throw new Error("SHIPPING_RATE_REQUIRED");

  const { rates } = await fetchMarketplaceCheckoutShippingRates({
    listingId: args.listingId,
    shipTo: args.shipTo,
  });
  const picked = pickMarketplaceCheckoutRate(rates, rateId);
  if (!picked) throw new Error("SHIPPING_RATE_INVALID");

  const amount = Number(picked.amount);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("SHIPPING_RATE_INVALID");

  return {
    shippingPriceUsd: Math.round(amount * 100) / 100,
    carrier: picked.carrier,
    service: picked.serviceLevel,
    shippoRateId: picked.id,
  };
}
