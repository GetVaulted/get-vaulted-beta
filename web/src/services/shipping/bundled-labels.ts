/**
 * One Shippo label per combined {@link LiveShippingSession} (buyer + show bundle).
 *
 * Physical weight uses each listing’s `parcelWeightOz` when set (actual packed weight for the carrier),
 * otherwise `shippingBaseWeightOz` (live-shipping profile). Never uses `LiveShippingSession.pricingWeightOz`.
 *
 * **Label cost allocation:** total Shippo rate (cents) is split **evenly** across eligible orders; any
 * remainder cents are applied to the first order so the sum matches the carrier quote exactly.
 */
import { createNotification } from "@/lib/notifications";
import { SELLER_COMMERCE_KIND, logSellerCommerceEvent } from "@/lib/seller-commerce-event";
import { prisma } from "@/lib/prisma";
import { isUspsConfigured } from "@/lib/usps/config";
import type { UspsAddress } from "@/lib/usps/labels";
import { buyUspsLabelForOrder, parcelToUspsUnits, shouldUseUspsLabels } from "@/lib/usps/order-label";
import { quoteUspsGroundCents } from "@/lib/usps/quote";
import { assertLabelPurchasesAllowed } from "@/lib/label-purchase-gate";
import {
  BUYER_SHIPPO_CONTACT_MISSING,
  resolveBuyerShippoContact,
  resolveSellerShippoContact,
  SELLER_SHIPPO_CONTACT_MISSING,
  withShippoContact,
} from "@/lib/shippo-label-contacts";
import {
  isShippoConfigured,
  shippoCreateShipment,
  shippoGetTransaction,
  shippoListRates,
  shippoPurchaseRate,
  type ShippoAddress,
  type ShippoParcel,
} from "@/lib/shippo";
import {
  shippoLabelFileTypeForPrintFormat,
  type SellerLabelPrintFormat,
} from "@/lib/shippo-label-format";
import {
  normalizeUsernameForShippoLabel,
  shippoLabelTrackingExtra,
  withShippoParcelLabelTracking,
} from "@/lib/shippo-label-references";
import { PAYMENT_PAID } from "@/services/payments";
import { LIVE_BUNDLED_SHIPPING_DESTINATION_KEY } from "@/services/shipping/live-shipping-pricing";
import { buildSessionPackageGroups } from "@/services/shipping/live-shipping-quote";
import {
  filterShippoRatesUspsUps,
  selectShippoRatesForSellerQuote,
  type PackageGroup,
} from "@/lib/unified-shipping-engine";
import { isShippoLabelPurchaseSuccessful } from "@/services/shipping/shippo-label-refund-status";
import { orderHasUsableShippingLabel } from "@/lib/seller-shipping-label-state";
import { ensureShipmentLabelFinanceRecord } from "@/services/shipping/label-finance";

export type GenerateBundledShippoLabelResult = {
  alreadyExisted: boolean;
  shippoShipmentId: string | null;
  shippoTransactionId: string | null;
  labelUrl: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  carrier: string | null;
  service: string | null;
  shippingLabelCostCents: number;
  orderIds: string[];
};

function parseEnvFloat(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function bundleWeightBufferOz(): number {
  return parseEnvFloat("BUNDLE_WEIGHT_BUFFER_OZ", 1.5);
}

function defaultBundleLengthIn(): number {
  return parseEnvFloat("DEFAULT_BUNDLE_LENGTH_IN", 10);
}

function defaultBundleWidthIn(): number {
  return parseEnvFloat("DEFAULT_BUNDLE_WIDTH_IN", 8);
}

function defaultBundleHeightIn(): number {
  return parseEnvFloat("DEFAULT_BUNDLE_HEIGHT_IN", 4);
}

/** Combined live bundle (not per-order ship-alone bucket). */
export function isCombinedLiveBundleSession(destinationAddressId: string | null): boolean {
  if (destinationAddressId == null) return true;
  if (destinationAddressId === LIVE_BUNDLED_SHIPPING_DESTINATION_KEY) return true;
  return !destinationAddressId.startsWith("ship-alone:");
}

function orderHasLabel(o: {
  shippoTransactionId: string | null;
  labelUrl: string | null;
  fulfillmentStatus?: string | null;
}): boolean {
  return orderHasUsableShippingLabel(o);
}

type ListingShipProfile = {
  id: string;
  title: string;
  shipAlone: boolean;
  parcelWeightOz: number | null;
  shippingBaseWeightOz: number;
  parcelLengthIn: number | null;
  parcelWidthIn: number | null;
  parcelHeightIn: number | null;
};

/** Per-listing physical weight for carrier (oz), not session pricing weight. */
export function physicalListingWeightOz(listing: ListingShipProfile): number {
  if (listing.parcelWeightOz != null && Number.isFinite(listing.parcelWeightOz) && listing.parcelWeightOz > 0) {
    return Math.max(1, listing.parcelWeightOz);
  }
  const base = listing.shippingBaseWeightOz;
  if (Number.isFinite(base) && base > 0) return Math.max(1, base);
  return 1;
}

function maxBundleDimensionsInches(listings: ListingShipProfile[]): { length: number; width: number; height: number } {
  let maxL = 0;
  let maxW = 0;
  let maxH = 0;
  for (const li of listings) {
    const l = li.parcelLengthIn;
    const w = li.parcelWidthIn;
    const h = li.parcelHeightIn;
    if (l != null && w != null && h != null && [l, w, h].every((n) => Number.isFinite(n) && n > 0)) {
      maxL = Math.max(maxL, l);
      maxW = Math.max(maxW, w);
      maxH = Math.max(maxH, h);
    }
  }
  if (maxL > 0 && maxW > 0 && maxH > 0) {
    return { length: maxL, width: maxW, height: maxH };
  }
  return {
    length: defaultBundleLengthIn(),
    width: defaultBundleWidthIn(),
    height: defaultBundleHeightIn(),
  };
}

function buildParcelFromPackageGroup(group: PackageGroup, totalWeightOz?: number): ShippoParcel {
  const w = Math.max(1, Math.ceil((totalWeightOz ?? group.weightOz + bundleWeightBufferOz()) * 10) / 10);
  return {
    length: String(group.lengthIn),
    width: String(group.widthIn),
    height: String(group.heightIn),
    distance_unit: "in",
    weight: String(w),
    mass_unit: "oz",
  };
}

type SessionOrder = {
  id: string;
  buyerId: string;
  sellerId: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  shippoTransactionId: string | null;
  labelUrl: string | null;
  shipRecipientName: string;
  shipAddress: string;
  shipCity: string;
  shipState: string;
  shipZip: string;
  shipCountry: string;
  stripePaymentIntentId?: string | null;
  shippingChargedCents?: number | null;
  shippingPriceUsd?: number;
  itemPriceUsd?: number;
  listing: ListingShipProfile;
};

function filterEligibleBundledOrders(orders: SessionOrder[]): SessionOrder[] {
  return orders.filter(
    (o) =>
      o.paymentStatus === PAYMENT_PAID &&
      !orderHasLabel(o) &&
      !o.listing.shipAlone,
  );
}

/** Prefer the order with a Stripe payment and the largest shipping charge to claw back the full label cost. */
export function pickBundledLabelDebitOrder<
  T extends {
    id: string;
    stripePaymentIntentId?: string | null;
    shippingChargedCents?: number | null;
    shippingPriceUsd?: number;
  },
>(orders: T[]): T | null {
  if (orders.length === 0) return null;
  const shipCents = (o: T) => {
    if (o.shippingChargedCents != null && Number.isFinite(o.shippingChargedCents)) {
      return Math.max(0, Math.floor(o.shippingChargedCents));
    }
    return Math.max(0, Math.round(Math.max(0, o.shippingPriceUsd ?? 0) * 100));
  };
  const withStripe = orders.filter((o) => Boolean(o.stripePaymentIntentId?.trim()));
  const pool = withStripe.length > 0 ? withStripe : orders;
  return [...pool].sort((a, b) => shipCents(b) - shipCents(a))[0] ?? null;
}

function addressesMatch(a: SessionOrder, b: SessionOrder): boolean {
  return (
    a.shipZip.trim() === b.shipZip.trim() &&
    a.shipCountry.trim().toUpperCase() === b.shipCountry.trim().toUpperCase() &&
    a.shipAddress.trim() === b.shipAddress.trim() &&
    a.shipCity.trim().toLowerCase() === b.shipCity.trim().toLowerCase() &&
    a.shipState.trim().toLowerCase() === b.shipState.trim().toLowerCase()
  );
}

/**
 * Purchase one Shippo label for all eligible paid, non-ship-alone orders in a combined live session.
 * If any order in the session already has a label, returns that label metadata without calling Shippo again.
 *
 * `manualParcel` bypasses the calculated package-group dimensions and uses the seller-supplied values
 * directly. Useful when the system estimate (e.g. from a mis-configured shipping profile) does not match
 * the actual box the seller is packing — the seller confirms real weight + dims in the UI before creating.
 */
export async function generateBundledShippoLabelForSession(
  sessionId: string,
  sellerId: string,
  options?: {
    labelFormat?: SellerLabelPrintFormat;
    manualParcel?: { weightOz: number; lengthIn: number; widthIn: number; heightIn: number };
    /** Shippo rate object_id from preview — only applied for single-parcel (manual) purchases. */
    selectedRateObjectId?: string;
  },
): Promise<GenerateBundledShippoLabelResult> {
  // "Buy shipping labels from USPS" switch (Admin → Settings). Off = Shippo, exactly as before.
  const useUsps = await shouldUseUspsLabels();
  if (useUsps) {
    if (!isUspsConfigured()) throw new Error("USPS_NOT_CONFIGURED");
  } else if (!isShippoConfigured()) {
    throw new Error("SHIPPO_NOT_CONFIGURED");
  }

  const session = await prisma.liveShippingSession.findFirst({
    where: { id: sessionId, sellerId },
    include: {
      seller: {
        select: {
          email: true,
          shipFromStreet: true,
          shipFromCity: true,
          shipFromState: true,
          shipFromZip: true,
          shipFromCountry: true,
          shipFromName: true,
          defaultShipFromAddress: {
            select: { email: true, phone: true },
          },
        },
      },
      orders: {
        orderBy: { createdAt: "asc" },
        include: {
          buyer: {
            select: { email: true, username: true },
          },
          buyerAddress: {
            select: { email: true, phone: true },
          },
          listing: {
            select: {
              id: true,
              title: true,
              shipAlone: true,
              parcelWeightOz: true,
              shippingBaseWeightOz: true,
              parcelLengthIn: true,
              parcelWidthIn: true,
              parcelHeightIn: true,
            },
          },
        },
      },
    },
  });

  if (!session) {
    throw new Error("SESSION_NOT_FOUND");
  }

  if (!isCombinedLiveBundleSession(session.destinationAddressId)) {
    throw new Error("NOT_A_COMBINED_BUNDLE_SESSION");
  }

  const labeled = session.orders.find((o) => orderHasLabel(o));
  if (labeled) {
    // Paid non-ship-alone siblings that missed the stamp (e.g. paid after first label) share the same package label.
    const orphans = filterEligibleBundledOrders(session.orders as SessionOrder[]);
    if (orphans.length > 0) {
      await prisma.$transaction(
        orphans.map((o) =>
          prisma.order.update({
            where: { id: o.id },
            data: {
              shippoShipmentId: labeled.shippoShipmentId ?? null,
              shippoTransactionId: labeled.shippoTransactionId ?? null,
              carrier: labeled.carrier ?? null,
              service: labeled.service ?? null,
              trackingNumber: labeled.trackingNumber ?? null,
              trackingUrl: labeled.trackingUrl ?? null,
              labelUrl: labeled.labelUrl ?? null,
              shippingStatus: labeled.shippingStatus ?? (labeled.labelUrl ? "SUCCESS" : "label_pending"),
              fulfillmentStatus: labeled.labelUrl ? "label_created" : labeled.fulfillmentStatus,
              shippingLabelCostCents: 0,
            },
          }),
        ),
      );
    }
    const labeledIds = new Set([
      ...session.orders.filter((o) => orderHasLabel(o)).map((o) => o.id),
      ...orphans.map((o) => o.id),
    ]);
    return {
      alreadyExisted: true,
      shippoShipmentId: labeled.shippoShipmentId ?? null,
      shippoTransactionId: labeled.shippoTransactionId ?? null,
      labelUrl: labeled.labelUrl ?? null,
      trackingNumber: labeled.trackingNumber ?? null,
      trackingUrl: labeled.trackingUrl ?? null,
      carrier: labeled.carrier ?? null,
      service: labeled.service ?? null,
      shippingLabelCostCents: session.orders.reduce((s, o) => {
        const c = o.shippingLabelCostCents;
        return s + (c != null && Number.isFinite(c) ? Math.max(0, Math.floor(c)) : 0);
      }, 0),
      orderIds: [...labeledIds],
    };
  }

  // Returning an already-bought label (above) is always fine; buying a new one is what a pause stops.
  await assertLabelPurchasesAllowed();

  const eligible = filterEligibleBundledOrders(session.orders as SessionOrder[]);
  if (eligible.length === 0) {
    throw new Error("NO_ELIGIBLE_ORDERS");
  }

  // Failed/exception attempts still leave shippo ids behind — clear them so a fresh bundle can purchase.
  const exceptionIds = eligible
    .filter((o) => o.fulfillmentStatus === "exception" || o.shippoTransactionId || o.labelUrl)
    .map((o) => o.id);
  if (exceptionIds.length > 0) {
    await prisma.order.updateMany({
      where: { id: { in: exceptionIds }, fulfillmentStatus: "exception" },
      data: {
        shippoTransactionId: null,
        shippoShipmentId: null,
        carrier: null,
        service: null,
        trackingNumber: null,
        trackingUrl: null,
        labelUrl: null,
        shippingStatus: null,
        fulfillmentStatus: "pending",
        labelCreatedAt: null,
        shippingLabelCostCents: null,
      },
    });
  }

  const first = eligible[0]!;
  const firstOrder = session.orders.find((o) => o.id === first.id);
  if (!firstOrder) {
    throw new Error("NO_ELIGIBLE_ORDERS");
  }
  for (const o of eligible.slice(1)) {
    if (!addressesMatch(first, o)) {
      throw new Error("MISMATCHED_SHIP_TO_ADDRESSES");
    }
  }

  const from = session.seller;
  if (!from.shipFromStreet || !from.shipFromCity || !from.shipFromState || !from.shipFromZip || !from.shipFromCountry) {
    throw new Error("SELLER_SHIP_FROM_INCOMPLETE");
  }

  const sellerContact = resolveSellerShippoContact({
    userEmail: from.email,
    addressEmail: from.defaultShipFromAddress?.email,
    addressPhone: from.defaultShipFromAddress?.phone,
  });
  // USPS does not need a phone or email on the label; Shippo does.
  if (!useUsps && !sellerContact) {
    throw new Error(SELLER_SHIPPO_CONTACT_MISSING);
  }

  const buyerContact = resolveBuyerShippoContact({
    userEmail: firstOrder.buyer.email,
    addressEmail: firstOrder.buyerAddress?.email,
    addressPhone: firstOrder.buyerAddress?.phone,
  });
  if (!useUsps && !buyerContact) {
    throw new Error(BUYER_SHIPPO_CONTACT_MISSING);
  }

  const buyerUsernameRef = normalizeUsernameForShippoLabel(firstOrder.buyer.username);
  const labelTracking = shippoLabelTrackingExtra({
    username: firstOrder.buyer.username,
    secondary: eligible.length > 1 ? `Live · ${eligible.length} items` : "Live show",
  });
  const addressFrom: ShippoAddress = withShippoContact(
    {
      name: from.shipFromName || "Seller",
      street1: from.shipFromStreet,
      city: from.shipFromCity,
      state: from.shipFromState,
      zip: from.shipFromZip,
      country: from.shipFromCountry,
    },
    sellerContact ?? {},
  );
  const addressTo: ShippoAddress = withShippoContact(
    {
      name: first.shipRecipientName,
      ...(buyerUsernameRef ? { company: buyerUsernameRef } : {}),
      street1: first.shipAddress,
      city: first.shipCity,
      state: first.shipState,
      zip: first.shipZip,
      country: first.shipCountry,
    },
    buyerContact ?? {},
  );

  const uspsFrom: UspsAddress = {
    name: from.shipFromName || "Seller",
    street: from.shipFromStreet,
    city: from.shipFromCity,
    state: from.shipFromState,
    zip: from.shipFromZip,
    phone: sellerContact?.phone ?? null,
    email: sellerContact?.email ?? null,
  };
  const uspsTo: UspsAddress = {
    name: first.shipRecipientName,
    company: buyerUsernameRef || null,
    street: first.shipAddress,
    city: first.shipCity,
    state: first.shipState,
    zip: first.shipZip,
    phone: buyerContact?.phone ?? null,
    email: buyerContact?.email ?? null,
  };

  const listings = eligible.map((o) => o.listing);

  // If the seller confirmed actual weight + dims in the UI, use a single manual package instead of
  // the calculated package groups (which can be wrong if the show's shipping profile is misconfigured).
  let packageGroups: PackageGroup[];
  if (options?.manualParcel) {
    const mp = options.manualParcel;
    packageGroups = [
      {
        packageIndex: 0,
        items: eligible.map((o) => ({
          itemId: o.id,
          profile: {
            id: "manual",
            slug: "manual",
            name: "Seller override",
            weightOz: mp.weightOz,
            lengthIn: mp.lengthIn,
            widthIn: mp.widthIn,
            heightIn: mp.heightIn,
            bundleAllowed: true,
            requiresSeparatePackage: false,
            bundleGroup: "manual",
            maxUnitsPerParcel: null,
          },
        })),
        weightOz: mp.weightOz,
        lengthIn: mp.lengthIn,
        widthIn: mp.widthIn,
        heightIn: mp.heightIn,
      },
    ];
  } else {
    const built = await buildSessionPackageGroups(sessionId);
    packageGroups =
      built && built.groups.length > 0
        ? built.groups
        : [
            {
              packageIndex: 0,
              items: eligible.map((o) => ({
                itemId: o.id,
                profile: {
                  id: "legacy",
                  slug: "legacy",
                  name: "Legacy",
                  weightOz: physicalListingWeightOz(o.listing),
                  lengthIn: 10,
                  widthIn: 8,
                  heightIn: 4,
                  bundleAllowed: true,
                  requiresSeparatePackage: false,
                  bundleGroup: "legacy",
                  maxUnitsPerParcel: null,
                },
              })),
              weightOz:
                listings.reduce((sum, li) => sum + physicalListingWeightOz(li), 0) + bundleWeightBufferOz(),
              lengthIn: maxBundleDimensionsInches(listings).length,
              widthIn: maxBundleDimensionsInches(listings).width,
              heightIn: maxBundleDimensionsInches(listings).height,
            },
          ];
  }

  let shippingLabelCostCentsTotal = 0;
  const primaryTxIds: string[] = [];
  const primaryLabelUrls: string[] = [];
  let primaryTracking: string | null = null;
  let primaryTrackingUrl: string | null = null;
  let primaryCarrier: string | null = null;
  let primaryService: string | null = null;
  let primaryShipmentId: string | null = null;
  const purchasedPackages: Array<{
    packageId: string;
    packageIndex: number;
    shippoTransactionId: string | null;
    shippoShipmentId: string;
    labelCostCents: number;
    replacesShippoTransactionId: string | null;
    purpose: "initial" | "replacement" | "additional_package";
  }> = [];

  // Prior purchased packages for this session (same packageIndex → replacement, not additional).
  const priorPackages = await prisma.shipmentPackage.findMany({
    where: {
      liveShippingSessionId: sessionId,
      shippoTransactionId: { not: null },
      labelCostCents: { gt: 0 },
    },
    orderBy: { createdAt: "desc" },
    select: { packageIndex: true, shippoTransactionId: true },
  });
  const priorTxByPackageIndex = new Map<number, string>();
  for (const prior of priorPackages) {
    const tx = prior.shippoTransactionId?.trim();
    if (tx && !priorTxByPackageIndex.has(prior.packageIndex)) {
      priorTxByPackageIndex.set(prior.packageIndex, tx);
    }
  }

  // Computed up-front (depends only on already-loaded order fields, not purchase outcomes) so the
  // per-package purchase loop below can durably ledger each successful Shippo purchase against its
  // eventual debit order immediately — never deferred to a later loop that might not run to
  // completion. See ensureShipmentLabelFinanceRecord call below.
  const debitOrder = pickBundledLabelDebitOrder(eligible);
  const debitOrderId = debitOrder?.id ?? eligible[0]?.id ?? null;

  try {
    for (const group of packageGroups) {
      const parcel = buildParcelFromPackageGroup(group);

      if (useUsps) {
        // Get Vaulted buys the label and pays the postage. No seller claw-back and no label-finance
        // ledger row, because nothing is owed by the seller.
        const bought = await buyUspsLabelForOrder({
          orderId: first.id,
          purpose: group.packageIndex > 0 ? "additional_package" : "initial",
          from: uspsFrom,
          to: uspsTo,
          parcel: parcelToUspsUnits(parcel),
        });
        await prisma.shipmentPackage.create({
          data: {
            liveShippingSessionId: sessionId,
            packageIndex: group.packageIndex,
            weightOz: group.weightOz,
            lengthIn: group.lengthIn,
            widthIn: group.widthIn,
            heightIn: group.heightIn,
            shippoShipmentId: null,
            shippoRateId: null,
            shippoTransactionId: bought.transactionId,
            carrier: bought.carrier,
            serviceLevel: bought.service,
            trackingNumber: bought.trackingNumber,
            labelUrl: bought.labelUrl,
            // What Get Vaulted paid lives on the stored USPS label; it is never a seller cost.
            labelCostCents: 0,
            status: "label_created",
          },
        });
        if (group.packageIndex === 0) {
          primaryShipmentId = null;
          primaryTxIds.push(bought.transactionId);
          primaryLabelUrls.push(bought.labelUrl);
          primaryTracking = bought.trackingNumber;
          primaryTrackingUrl = bought.trackingUrl;
          primaryCarrier = bought.carrier;
          primaryService = bought.service;
        }
        continue;
      }

      const shipment = (await shippoCreateShipment({
        address_from: addressFrom,
        address_to: addressTo,
        parcels: [withShippoParcelLabelTracking(parcel, labelTracking)],
        extra: labelTracking,
        async: false,
      })) as { object_id?: string };

      const sid = shipment.object_id;
      if (!sid) throw new Error("Shippo shipment missing object_id");

      const ratesRes = (await shippoListRates(sid)) as {
        results?: { object_id?: string; amount?: string; provider?: string; servicelevel?: { name?: string } }[];
      };
      const rates = filterShippoRatesUspsUps(ratesRes.results ?? []);
      const preferredId =
        packageGroups.length === 1 && options?.selectedRateObjectId?.trim()
          ? options.selectedRateObjectId.trim()
          : null;
      const picked =
        (preferredId ? rates.find((r) => r.object_id === preferredId) : undefined) ?? rates[0];
      if (!picked?.object_id) throw new Error("No Shippo rates");

      const rateCostCents = Math.round(Number(picked.amount ?? 0) * 100);

      const tx = (await shippoPurchaseRate(
        picked.object_id,
        shippoLabelFileTypeForPrintFormat(options?.labelFormat ?? "thermal_4x6"),
      )) as {
        object_id?: string;
        tracking_number?: string;
        tracking_url_provider?: string;
        label_url?: string;
        status?: string;
        messages?: { text?: string }[];
      };

      const transactionId = tx.object_id?.trim() || null;
      let labelUrlForPackage = tx.label_url?.trim() || null;
      let txStatus = (tx.status ?? "").toUpperCase();
      let objectState: string | null =
        typeof (tx as { object_state?: unknown }).object_state === "string"
          ? String((tx as { object_state?: string }).object_state)
          : null;
      // Refresh when not yet SUCCESS, missing label URL, or object_state unknown (INVALID must block clawback).
      if (transactionId && (txStatus !== "SUCCESS" || !labelUrlForPackage || !objectState)) {
        try {
          const fetched = await shippoGetTransaction(transactionId);
          labelUrlForPackage = fetched.label_url?.trim() || labelUrlForPackage;
          if (typeof fetched.status === "string") txStatus = fetched.status.toUpperCase();
          if (typeof (fetched as { object_state?: unknown }).object_state === "string") {
            objectState = String((fetched as { object_state?: string }).object_state);
          }
        } catch (fetchErr) {
          console.warn("[shippo] bundled post-purchase label fetch failed", {
            sessionId,
            transactionId,
            error: fetchErr instanceof Error ? fetchErr.message : String(fetchErr),
          });
        }
      }

      // Clawback only after affirmative SUCCESS (not INVALID). Rate quote is not proof Shippo billed.
      const purchaseSucceeded = isShippoLabelPurchaseSuccessful({
        status: txStatus,
        transactionId,
        objectState,
        labelUrl: labelUrlForPackage,
      });
      const packageCostCents = purchaseSucceeded ? rateCostCents : 0;
      if (purchaseSucceeded) {
        shippingLabelCostCentsTotal += packageCostCents;
      } else {
        console.error("[shippo] bundled label purchase not SUCCESS — skipping seller clawback for package", {
          sessionId,
          packageIndex: group.packageIndex,
          transactionId,
          status: txStatus || null,
          messages: (tx.messages ?? []).map((m) => m.text).filter(Boolean),
          rateCostCents,
        });
      }

      if (group.packageIndex === 0) {
        primaryShipmentId = sid;
        primaryTxIds.push(transactionId ?? "");
        primaryLabelUrls.push(labelUrlForPackage ?? "");
        primaryTracking = purchaseSucceeded ? (tx.tracking_number ?? null) : null;
        primaryTrackingUrl = purchaseSucceeded ? (tx.tracking_url_provider ?? null) : null;
        primaryCarrier = picked.provider ?? null;
        primaryService = picked.servicelevel?.name ?? null;
      }

      const createdPackage = await prisma.shipmentPackage.create({
        data: {
          liveShippingSessionId: sessionId,
          packageIndex: group.packageIndex,
          weightOz: group.weightOz,
          lengthIn: group.lengthIn,
          widthIn: group.widthIn,
          heightIn: group.heightIn,
          shippoShipmentId: sid,
          shippoRateId: picked.object_id,
          shippoTransactionId: transactionId,
          carrier: picked.provider ?? null,
          serviceLevel: picked.servicelevel?.name ?? null,
          trackingNumber: purchaseSucceeded ? (tx.tracking_number ?? null) : null,
          labelUrl: purchaseSucceeded ? labelUrlForPackage : null,
          // Persist rate quote for audit; clawback path only uses purchasedPackages with SUCCESS.
          labelCostCents: rateCostCents,
          status: purchaseSucceeded ? "label_created" : "estimated",
        },
      });
      const replacesShippoTransactionId = priorTxByPackageIndex.get(group.packageIndex) ?? null;
      const purpose: "initial" | "replacement" | "additional_package" = replacesShippoTransactionId
        ? "replacement"
        : group.packageIndex > 0
          ? "additional_package"
          : "initial";
      if (purchaseSucceeded && transactionId && packageCostCents > 0) {
        purchasedPackages.push({
          packageId: createdPackage.id,
          packageIndex: group.packageIndex,
          shippoTransactionId: transactionId,
          shippoShipmentId: sid,
          labelCostCents: packageCostCents,
          replacesShippoTransactionId,
          purpose,
        });

        // Fix (2026-08-10): establish the durable ledger row THE MOMENT Shippo confirms purchase,
        // not deferred to the debit loop further below. Previously, if the process crashed or threw
        // between here and that later loop (e.g. mid-bundle on package 2 of 3), packages already
        // purchased from Shippo — real GV spend — had a ShipmentPackage row but NO
        // ShipmentLabelFinance row at all: an orphaned transaction with zero ledger trace. Every
        // successful Shippo purchase now always gets exactly one durable ShipmentLabelFinance
        // record before moving on, regardless of whether the clawback attempt below ever runs.
        if (debitOrderId) {
          try {
            await ensureShipmentLabelFinanceRecord({
              orderId: debitOrderId,
              shippoTransactionId: transactionId,
              shippoShipmentId: sid,
              shipmentPackageId: createdPackage.id,
              liveShippingSessionId: sessionId,
              labelCostCents: packageCostCents,
              purpose,
              replacesShippoTransactionId,
            });
          } catch (ledgerErr) {
            // Never let a ledger-row hiccup abort a purchase loop that already spent real money —
            // log loudly; the debit loop / admin retry route below can still recover via the
            // existingForPackage matching in chargeSellerForLabelCost.
            console.error("[shippo] ensureShipmentLabelFinanceRecord failed for purchased package", {
              sessionId,
              debitOrderId,
              packageId: createdPackage.id,
              shippoTransactionId: transactionId,
              error: ledgerErr instanceof Error ? ledgerErr.message : String(ledgerErr),
            });
          }
        }
      }
    }

    const transactionId = primaryTxIds[0] ?? null;
    const labelUrl = primaryLabelUrls[0]?.trim() || null;
    const trackingNumber = primaryTracking;
    const trackingUrl = primaryTrackingUrl;
    const carrier = primaryCarrier;
    const service = primaryService;
    const shippingStatus = labelUrl ? "SUCCESS" : "label_pending";

    // Attribute label metadata to session orders; per-package clawbacks land on the debit order.
    await prisma.$transaction(
      eligible.map((o) =>
        prisma.order.update({
          where: { id: o.id },
          data: {
            shippoShipmentId: primaryShipmentId,
            shippoTransactionId: transactionId,
            carrier,
            service,
            trackingNumber,
            trackingUrl,
            labelUrl,
            shippingStatus,
            fulfillmentStatus: labelUrl ? "label_created" : "exception",
            shippingLabelCostCents: o.id === debitOrderId ? shippingLabelCostCentsTotal : 0,
            ...(o.id === debitOrderId && labelUrl ? { labelCreatedAt: new Date() } : {}),
          },
        }),
      ),
    );

    const { chargeSellerForLabelCost, markOrderLabelCostReversalFailed } = await import(
      "@/services/shipping/charge-seller-label-cost"
    );

    if (shippingLabelCostCentsTotal > 0 && debitOrderId) {
      const debitCandidates = [
        debitOrderId,
        ...eligible.map((o) => o.id).filter((id) => id !== debitOrderId),
      ];
      let recovered = false;
      let lastFailOrderId = debitOrderId;

      for (const orderId of debitCandidates) {
        // Do not move mid-flight charges across orders — only failover when nothing was clawed yet.
        if (orderId !== debitOrderId) {
          const alreadyCharged = await prisma.shipmentLabelFinance.count({
            where: {
              orderId: debitOrderId,
              sellerClawbackReversalId: { not: null },
            },
          });
          if (alreadyCharged > 0) break;
        }

        let allOk = true;
        for (const pkg of purchasedPackages) {
          if (!pkg.shippoTransactionId || pkg.labelCostCents <= 0) continue;
          const debit = await chargeSellerForLabelCost({
            orderId,
            labelCostCents: pkg.labelCostCents,
            shippoTransactionId: pkg.shippoTransactionId,
            shippoShipmentId: pkg.shippoShipmentId,
            shipmentPackageId: pkg.packageId,
            liveShippingSessionId: sessionId,
            purpose: pkg.purpose,
            replacesShippoTransactionId: pkg.replacesShippoTransactionId,
            packageIndex: pkg.packageIndex,
          });
          if (!debit.ok) {
            allOk = false;
            lastFailOrderId = orderId;
            console.error("[shippo] bundled label cost debit failed", {
              orderId,
              sessionId,
              packageId: pkg.packageId,
              shippoTransactionId: pkg.shippoTransactionId,
              code: debit.code,
              error: debit.error,
            });
            break;
          }
        }
        if (allOk) {
          if (orderId !== debitOrderId) {
            await prisma.order.update({
              where: { id: debitOrderId },
              data: {
                shippingLabelCostCents: 0,
                shippingLabelCostReversedCents: 0,
                shippingLabelCostReversalId: null,
                shippingLabelCostChargedShippoTransactionId: null,
              },
            });
          }
          recovered = true;
          break;
        }
      }
      if (!recovered) {
        await markOrderLabelCostReversalFailed(lastFailOrderId);
      }
    }

    try {
      const { processLabelCreatedPayoutEvaluation } = await import(
        "@/services/payout/process-payout-tier-events"
      );
      for (const o of eligible) {
        void processLabelCreatedPayoutEvaluation(o.id);
      }
    } catch (payoutErr) {
      console.warn("[shippo] bundled label payout evaluation failed", payoutErr);
    }

    const tn = trackingNumber ? ` Tracking: ${trackingNumber}.` : "";
    for (const o of eligible) {
      const lt = o.listing.title.length > 80 ? `${o.listing.title.slice(0, 77)}…` : o.listing.title;
      await logSellerCommerceEvent({
        sellerId: session.sellerId,
        listingId: o.listing.id,
        orderId: o.id,
        kind: SELLER_COMMERCE_KIND.fulfillmentLabelCreated,
        title: "Bundled shipping label created",
        body: `Live bundle label (same package) for “${lt}”.${tn}`,
      });
      await createNotification(prisma, {
        userId: o.buyerId,
        type: "order_label_created",
        title: "Shipping label created",
        body: `Your order for “${lt}” is included on a bundled carrier label.${tn}`,
        href: `/orders/${encodeURIComponent(o.id)}`,
      });
    }
    await createNotification(prisma, {
      userId: session.sellerId,
      type: "seller_label_created",
      title: "Bundled label ready",
      body: `A bundled live-shipping label was purchased for ${eligible.length} order(s).${tn}`,
      href: `/account/sales`,
    });

    return {
      alreadyExisted: false,
      shippoShipmentId: primaryShipmentId,
      shippoTransactionId: transactionId ?? null,
      labelUrl: labelUrl ?? null,
      trackingNumber,
      trackingUrl,
      carrier,
      service,
      shippingLabelCostCents: shippingLabelCostCentsTotal,
      orderIds: eligible.map((o) => o.id),
    };
  } catch (e) {
    console.error(`[${useUsps ? "usps" : "shippo"}] bundled label failed session ${sessionId}`, e);
    await prisma.$transaction(
      eligible.map((o) =>
        prisma.order.update({
          where: { id: o.id },
          data: {
            fulfillmentStatus: "exception",
            shippingStatus: "label_error",
          },
        }),
      ),
    );
    const errMsg = e instanceof Error ? e.message : String(e);
    for (const o of eligible) {
      const lt = o.listing.title.length > 80 ? `${o.listing.title.slice(0, 77)}…` : o.listing.title;
      await logSellerCommerceEvent({
        sellerId: session.sellerId,
        listingId: o.listing.id,
        orderId: o.id,
        kind: SELLER_COMMERCE_KIND.fulfillmentException,
        title: "Bundled shipping exception",
        body: `${useUsps ? "USPS" : "Shippo"} could not create the live bundle label for “${lt}”. ${errMsg.slice(0, 200)}`,
      });
    }
    throw e;
  }
}

export type BundledRatePreview = {
  objectId: string;
  amountCents: number;
  amount: string;
  currency: string;
  carrier: string;
  service: string;
  estimatedDays: number | null;
};

/**
 * Quote Shippo rates for a session parcel without purchasing a label.
 * Used by the confirm-package modal so sellers see cost before Create label.
 */
export async function previewBundledShippoRatesForSession(
  sessionId: string,
  sellerId: string,
  parcel: { weightOz: number; lengthIn: number; widthIn: number; heightIn: number },
): Promise<{
  rates: BundledRatePreview[];
  cheapestCents: number | null;
  shippingChargedCents: number;
  orderCount: number;
}> {
  const useUsps = await shouldUseUspsLabels();
  if (useUsps) {
    if (!isUspsConfigured()) throw new Error("USPS_NOT_CONFIGURED");
  } else if (!isShippoConfigured()) {
    throw new Error("SHIPPO_NOT_CONFIGURED");
  }

  const session = await prisma.liveShippingSession.findFirst({
    where: { id: sessionId, sellerId },
    include: {
      seller: {
        select: {
          email: true,
          shipFromStreet: true,
          shipFromCity: true,
          shipFromState: true,
          shipFromZip: true,
          shipFromCountry: true,
          shipFromName: true,
          defaultShipFromAddress: { select: { email: true, phone: true } },
        },
      },
      orders: {
        orderBy: { createdAt: "asc" },
        include: {
          buyer: { select: { email: true } },
          buyerAddress: { select: { email: true, phone: true } },
          listing: { select: { shipAlone: true, title: true, id: true, parcelWeightOz: true, shippingBaseWeightOz: true, parcelLengthIn: true, parcelWidthIn: true, parcelHeightIn: true } },
        },
      },
    },
  });

  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (!isCombinedLiveBundleSession(session.destinationAddressId)) {
    throw new Error("NOT_A_COMBINED_BUNDLE_SESSION");
  }

  let eligible = filterEligibleBundledOrders(session.orders as SessionOrder[]);
  if (eligible.length === 0) {
    // Everything already has its first label: the seller may still be quoting an ADDITIONAL package
    // (Surprise Set wins shipped in separate boxes). Quote against the paid, non-ship-alone orders.
    eligible = (session.orders as SessionOrder[]).filter(
      (o) => o.paymentStatus === PAYMENT_PAID && !o.listing.shipAlone,
    );
  }
  if (eligible.length === 0) throw new Error("NO_ELIGIBLE_ORDERS");

  const first = eligible[0]!;
  const firstOrder = session.orders.find((o) => o.id === first.id);
  if (!firstOrder) throw new Error("NO_ELIGIBLE_ORDERS");
  for (const o of eligible.slice(1)) {
    if (!addressesMatch(first, o)) throw new Error("MISMATCHED_SHIP_TO_ADDRESSES");
  }

  const from = session.seller;
  if (!from.shipFromStreet || !from.shipFromCity || !from.shipFromState || !from.shipFromZip || !from.shipFromCountry) {
    throw new Error("SELLER_SHIP_FROM_INCOMPLETE");
  }

  const shippingChargedCentsForPreview = session.orders.reduce((sum, o) => {
    if (o.paymentStatus !== PAYMENT_PAID) return sum;
    if (o.shippingChargedCents != null && Number.isFinite(o.shippingChargedCents)) {
      return sum + Math.max(0, Math.floor(o.shippingChargedCents));
    }
    return sum;
  }, 0);

  if (useUsps) {
    // The seller sees the postage USPS will charge Get Vaulted for this box.
    const cents = await quoteUspsGroundCents({
      fromZip: from.shipFromZip,
      toZip: first.shipZip,
      weightOz: parcel.weightOz,
      lengthIn: parcel.lengthIn,
      widthIn: parcel.widthIn,
      heightIn: parcel.heightIn,
    });
    return {
      rates: [
        {
          objectId: "usps-ground-advantage",
          amountCents: cents,
          amount: (cents / 100).toFixed(2),
          currency: "USD",
          carrier: "USPS",
          service: "Ground Advantage",
          estimatedDays: 5,
        },
      ],
      cheapestCents: cents,
      shippingChargedCents: shippingChargedCentsForPreview,
      orderCount: eligible.length,
    };
  }

  const sellerContact = resolveSellerShippoContact({
    userEmail: from.email,
    addressEmail: from.defaultShipFromAddress?.email,
    addressPhone: from.defaultShipFromAddress?.phone,
  });
  if (!sellerContact) throw new Error(SELLER_SHIPPO_CONTACT_MISSING);

  const buyerContact = resolveBuyerShippoContact({
    userEmail: firstOrder.buyer.email,
    addressEmail: firstOrder.buyerAddress?.email,
    addressPhone: firstOrder.buyerAddress?.phone,
  });
  if (!buyerContact) throw new Error(BUYER_SHIPPO_CONTACT_MISSING);

  const addressFrom: ShippoAddress = withShippoContact(
    {
      name: from.shipFromName || "Seller",
      street1: from.shipFromStreet,
      city: from.shipFromCity,
      state: from.shipFromState,
      zip: from.shipFromZip,
      country: from.shipFromCountry,
    },
    sellerContact ?? {},
  );
  const addressTo: ShippoAddress = withShippoContact(
    {
      name: first.shipRecipientName,
      street1: first.shipAddress,
      city: first.shipCity,
      state: first.shipState,
      zip: first.shipZip,
      country: first.shipCountry,
    },
    buyerContact ?? {},
  );

  const shippoParcel: ShippoParcel = {
    length: String(parcel.lengthIn),
    width: String(parcel.widthIn),
    height: String(parcel.heightIn),
    distance_unit: "in",
    weight: String(Math.max(0.1, parcel.weightOz)),
    mass_unit: "oz",
  };

  const shipment = (await shippoCreateShipment({
    address_from: addressFrom,
    address_to: addressTo,
    parcels: [shippoParcel],
    async: false,
  })) as { object_id?: string };

  const sid = shipment.object_id;
  if (!sid) throw new Error("Shippo shipment missing object_id");

  const ratesRes = (await shippoListRates(sid)) as {
    results?: {
      object_id?: string;
      amount?: string;
      currency?: string;
      provider?: string;
      servicelevel?: { name?: string };
      estimated_days?: number;
    }[];
  };
  const filtered = selectShippoRatesForSellerQuote(ratesRes.results ?? [], 8);
  const rates: BundledRatePreview[] = filtered
    .filter((r) => Boolean(r.object_id))
    .map((r) => ({
      objectId: r.object_id!,
      amountCents: Math.round(Number(r.amount ?? 0) * 100),
      amount: String(r.amount ?? "0"),
      currency: (r.currency ?? "USD").toUpperCase(),
      carrier: r.provider ?? "Carrier",
      service: r.servicelevel?.name ?? "Service",
      estimatedDays: typeof r.estimated_days === "number" ? r.estimated_days : null,
    }));

  const shippingChargedCents = session.orders.reduce((sum, o) => {
    if (o.paymentStatus !== PAYMENT_PAID) return sum;
    if (o.shippingChargedCents != null && Number.isFinite(o.shippingChargedCents)) {
      return sum + Math.max(0, Math.floor(o.shippingChargedCents));
    }
    return sum;
  }, 0);

  const cheapestCents =
    rates.length > 0 ? Math.min(...rates.map((r) => r.amountCents)) : null;

  return {
    rates,
    cheapestCents,
    shippingChargedCents,
    orderCount: eligible.length,
  };
}

export type AdditionalBundledLabelResult = {
  shippoShipmentId: string;
  shippoTransactionId: string | null;
  labelUrl: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  carrier: string | null;
  service: string | null;
  shippingLabelCostCents: number;
  packageIndex: number;
  /** Labels bought for this session after this purchase (including the first one). */
  packagesBought: number;
  /** Most labels this session can have: one per paid order. */
  maxPackages: number;
  /** Set when the label was bought but the cost could not be deducted from the seller automatically. */
  warning?: string;
};

/** Most extra labels a bundle may have is one per paid order, and only Surprise Set wins qualify. */
export const ADDITIONAL_LABEL_MIN_SPINS = 2;

function surpriseSetItemsPresent(raw: unknown): boolean {
  return Array.isArray(raw) && raw.length > 0;
}

/**
 * Buy ONE more label for a combined live bundle that already has its first label — for a buyer who won
 * several Surprise Set spins that ship in separate boxes (e.g. several helmets).
 *
 * Each call buys exactly one package with the seller-confirmed weight and box size, so a failure can never
 * leave a half-bought set of labels. The total number of labels is capped at one per paid order, and the
 * session must contain at least {@link ADDITIONAL_LABEL_MIN_SPINS} Surprise Set wins.
 *
 * Ledger / seller deduction mirrors the multi-package path of {@link generateBundledShippoLabelForSession}
 * (purpose `additional_package`, one ShipmentLabelFinance row per Shippo transaction).
 */
export async function generateAdditionalBundledLabelForSession(
  sessionId: string,
  sellerId: string,
  options: {
    parcel: { weightOz: number; lengthIn: number; widthIn: number; heightIn: number };
    labelFormat?: SellerLabelPrintFormat;
    /** Pick this rate when the new shipment offers it, else the same carrier + service, else the cheapest. */
    preferredRate?: { objectId?: string | null; carrier?: string | null; service?: string | null };
  },
): Promise<AdditionalBundledLabelResult> {
  await assertLabelPurchasesAllowed();
  const useUsps = await shouldUseUspsLabels();
  if (useUsps) {
    if (!isUspsConfigured()) throw new Error("USPS_NOT_CONFIGURED");
  } else if (!isShippoConfigured()) {
    throw new Error("SHIPPO_NOT_CONFIGURED");
  }

  const p = options.parcel;
  if (![p.weightOz, p.lengthIn, p.widthIn, p.heightIn].every((n) => Number.isFinite(n) && n > 0) || p.weightOz > 1120) {
    throw new Error("INVALID_PARCEL");
  }

  const session = await prisma.liveShippingSession.findFirst({
    where: { id: sessionId, sellerId },
    include: {
      seller: {
        select: {
          email: true,
          shipFromStreet: true,
          shipFromCity: true,
          shipFromState: true,
          shipFromZip: true,
          shipFromCountry: true,
          shipFromName: true,
          defaultShipFromAddress: { select: { email: true, phone: true } },
        },
      },
      packages: {
        where: { status: "label_created" },
        select: { id: true, packageIndex: true, shippoTransactionId: true },
      },
      orders: {
        orderBy: { createdAt: "asc" },
        include: {
          buyer: { select: { email: true, username: true } },
          buyerAddress: { select: { email: true, phone: true } },
          listing: {
            select: {
              id: true,
              title: true,
              shipAlone: true,
              parcelWeightOz: true,
              shippingBaseWeightOz: true,
              parcelLengthIn: true,
              parcelWidthIn: true,
              parcelHeightIn: true,
            },
          },
        },
      },
    },
  });
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (!isCombinedLiveBundleSession(session.destinationAddressId)) {
    throw new Error("NOT_A_COMBINED_BUNDLE_SESSION");
  }

  const orders = session.orders as SessionOrder[];
  if (!orders.some((o) => orderHasLabel(o))) throw new Error("NO_PRIMARY_LABEL_YET");

  const paid = orders.filter((o) => o.paymentStatus === PAYMENT_PAID && !o.listing.shipAlone);
  if (paid.length === 0) throw new Error("NO_ELIGIBLE_ORDERS");

  const spins = await prisma.liveItemVariantPurchase.findMany({
    where: { fulfillmentOrderId: { in: paid.map((o) => o.id) } },
    select: { fulfillmentOrderId: true, liveRoomItemId: true },
  });
  // LiveItemVariantPurchase has no Prisma relation to its lot, so look the lots up by id.
  const lotIds = [...new Set(spins.map((sp) => sp.liveRoomItemId))];
  const lots = lotIds.length
    ? await prisma.liveRoomItem.findMany({
        where: { id: { in: lotIds } },
        select: { id: true, surpriseSetItems: true },
      })
    : [];
  const surpriseLotIds = new Set(lots.filter((l) => surpriseSetItemsPresent(l.surpriseSetItems)).map((l) => l.id));
  const spinCount = spins.filter((sp) => surpriseLotIds.has(sp.liveRoomItemId)).length;
  if (spinCount < ADDITIONAL_LABEL_MIN_SPINS) throw new Error("ADDITIONAL_LABELS_UNAVAILABLE");

  // The first label always counts, even for older bundles bought before package rows were recorded.
  const boughtCount = Math.max(1, session.packages.filter((pkg) => Boolean(pkg.shippoTransactionId?.trim())).length);
  const maxPackages = paid.length;
  if (boughtCount >= maxPackages) throw new Error("ALL_LABELS_BOUGHT");

  const first = paid[0]!;
  const firstOrder = session.orders.find((o) => o.id === first.id);
  if (!firstOrder) throw new Error("NO_ELIGIBLE_ORDERS");
  for (const o of paid.slice(1)) {
    if (!addressesMatch(first, o)) throw new Error("MISMATCHED_SHIP_TO_ADDRESSES");
  }

  const from = session.seller;
  if (!from.shipFromStreet || !from.shipFromCity || !from.shipFromState || !from.shipFromZip || !from.shipFromCountry) {
    throw new Error("SELLER_SHIP_FROM_INCOMPLETE");
  }
  const sellerContact = resolveSellerShippoContact({
    userEmail: from.email,
    addressEmail: from.defaultShipFromAddress?.email,
    addressPhone: from.defaultShipFromAddress?.phone,
  });
  if (!useUsps && !sellerContact) throw new Error(SELLER_SHIPPO_CONTACT_MISSING);
  const buyerContact = resolveBuyerShippoContact({
    userEmail: firstOrder.buyer.email,
    addressEmail: firstOrder.buyerAddress?.email,
    addressPhone: firstOrder.buyerAddress?.phone,
  });
  if (!useUsps && !buyerContact) throw new Error(BUYER_SHIPPO_CONTACT_MISSING);

  const buyerUsernameRef = normalizeUsernameForShippoLabel(firstOrder.buyer.username);
  const nextIndex = session.packages.reduce((m, pkg) => Math.max(m, pkg.packageIndex), -1) + 1;
  const labelTracking = shippoLabelTrackingExtra({
    username: firstOrder.buyer.username,
    secondary: `Live · package ${boughtCount + 1} of ${maxPackages}`,
  });
  const addressFrom: ShippoAddress = withShippoContact(
    {
      name: from.shipFromName || "Seller",
      street1: from.shipFromStreet,
      city: from.shipFromCity,
      state: from.shipFromState,
      zip: from.shipFromZip,
      country: from.shipFromCountry,
    },
    sellerContact ?? {},
  );
  const addressTo: ShippoAddress = withShippoContact(
    {
      name: first.shipRecipientName,
      ...(buyerUsernameRef ? { company: buyerUsernameRef } : {}),
      street1: first.shipAddress,
      city: first.shipCity,
      state: first.shipState,
      zip: first.shipZip,
      country: first.shipCountry,
    },
    buyerContact ?? {},
  );

  const parcel = buildParcelFromPackageGroup({
    packageIndex: nextIndex,
    items: [],
    weightOz: p.weightOz,
    lengthIn: p.lengthIn,
    widthIn: p.widthIn,
    heightIn: p.heightIn,
  });

  const notifyAdditionalLabel = async (trackingNumber: string | null): Promise<void> => {
    const tn = trackingNumber ? ` Tracking: ${trackingNumber}.` : "";
    try {
      await createNotification(prisma, {
        userId: firstOrder.buyerId,
        type: "order_label_created",
        title: "Another package is on the way",
        body: `Your wins from this live show ship in more than one box. Package ${boughtCount + 1} of ${maxPackages} has a label.${tn}`,
        href: `/orders/${encodeURIComponent(firstOrder.id)}`,
      });
      await createNotification(prisma, {
        userId: session.sellerId,
        type: "seller_label_created",
        title: "Extra label ready",
        body: `Label ${boughtCount + 1} of up to ${maxPackages} was purchased for @${firstOrder.buyer.username}.${tn}`,
        href: `/account/sales`,
      });
    } catch (notifyErr) {
      console.warn("[shipping] additional label notifications failed", notifyErr);
    }
  };

  if (useUsps) {
    // Get Vaulted buys the label and pays the postage. Nothing is charged back to the seller, and no
    // label-finance row is written because the seller owes nothing.
    const bought = await buyUspsLabelForOrder({
      orderId: first.id,
      purpose: "additional_package",
      from: {
        name: from.shipFromName || "Seller",
        street: from.shipFromStreet,
        city: from.shipFromCity,
        state: from.shipFromState,
        zip: from.shipFromZip,
        phone: sellerContact?.phone ?? null,
        email: sellerContact?.email ?? null,
      },
      to: {
        name: first.shipRecipientName,
        company: buyerUsernameRef || null,
        street: first.shipAddress,
        city: first.shipCity,
        state: first.shipState,
        zip: first.shipZip,
        phone: buyerContact?.phone ?? null,
        email: buyerContact?.email ?? null,
      },
      parcel: parcelToUspsUnits(parcel),
    });
    await prisma.shipmentPackage.create({
      data: {
        liveShippingSessionId: sessionId,
        packageIndex: nextIndex,
        weightOz: p.weightOz,
        lengthIn: p.lengthIn,
        widthIn: p.widthIn,
        heightIn: p.heightIn,
        shippoShipmentId: null,
        shippoRateId: null,
        shippoTransactionId: bought.transactionId,
        carrier: bought.carrier,
        serviceLevel: bought.service,
        trackingNumber: bought.trackingNumber,
        labelUrl: bought.labelUrl,
        labelCostCents: 0,
        status: "label_created",
      },
    });
    await notifyAdditionalLabel(bought.trackingNumber);
    return {
      shippoShipmentId: "",
      shippoTransactionId: bought.transactionId,
      labelUrl: bought.labelUrl,
      trackingNumber: bought.trackingNumber,
      trackingUrl: bought.trackingUrl,
      carrier: bought.carrier,
      service: bought.service,
      shippingLabelCostCents: 0,
      packageIndex: nextIndex,
      packagesBought: boughtCount + 1,
      maxPackages,
    };
  }

  const shipment = (await shippoCreateShipment({
    address_from: addressFrom,
    address_to: addressTo,
    parcels: [withShippoParcelLabelTracking(parcel, labelTracking)],
    extra: labelTracking,
    async: false,
  })) as { object_id?: string };
  const sid = shipment.object_id;
  if (!sid) throw new Error("Shippo shipment missing object_id");

  const ratesRes = (await shippoListRates(sid)) as {
    results?: { object_id?: string; amount?: string; provider?: string; servicelevel?: { name?: string } }[];
  };
  const rates = filterShippoRatesUspsUps(ratesRes.results ?? []);
  const cheapestFirst = [...rates].sort((a, b) => Number(a.amount ?? 0) - Number(b.amount ?? 0));
  const pref = options.preferredRate;
  const wantCarrier = pref?.carrier?.trim().toLowerCase();
  const wantService = pref?.service?.trim().toLowerCase();
  const picked =
    (pref?.objectId?.trim() ? rates.find((r) => r.object_id === pref.objectId!.trim()) : undefined) ??
    (wantCarrier && wantService
      ? rates.find(
          (r) =>
            (r.provider ?? "").trim().toLowerCase() === wantCarrier &&
            (r.servicelevel?.name ?? "").trim().toLowerCase() === wantService,
        )
      : undefined) ??
    cheapestFirst[0];
  if (!picked?.object_id) throw new Error("No Shippo rates");
  const rateCostCents = Math.round(Number(picked.amount ?? 0) * 100);

  const tx = (await shippoPurchaseRate(
    picked.object_id,
    shippoLabelFileTypeForPrintFormat(options.labelFormat ?? "thermal_4x6"),
  )) as {
    object_id?: string;
    tracking_number?: string;
    tracking_url_provider?: string;
    label_url?: string;
    status?: string;
    messages?: { text?: string }[];
  };

  const transactionId = tx.object_id?.trim() || null;
  let labelUrl = tx.label_url?.trim() || null;
  let txStatus = (tx.status ?? "").toUpperCase();
  let objectState: string | null =
    typeof (tx as { object_state?: unknown }).object_state === "string"
      ? String((tx as { object_state?: string }).object_state)
      : null;
  if (transactionId && (txStatus !== "SUCCESS" || !labelUrl || !objectState)) {
    try {
      const fetched = await shippoGetTransaction(transactionId);
      labelUrl = fetched.label_url?.trim() || labelUrl;
      if (typeof fetched.status === "string") txStatus = fetched.status.toUpperCase();
      if (typeof (fetched as { object_state?: unknown }).object_state === "string") {
        objectState = String((fetched as { object_state?: string }).object_state);
      }
    } catch (fetchErr) {
      console.warn("[shippo] additional label post-purchase fetch failed", {
        sessionId,
        transactionId,
        error: fetchErr instanceof Error ? fetchErr.message : String(fetchErr),
      });
    }
  }

  const purchaseSucceeded = isShippoLabelPurchaseSuccessful({
    status: txStatus,
    transactionId,
    objectState,
    labelUrl,
  });
  const costCents = purchaseSucceeded ? rateCostCents : 0;

  const createdPackage = await prisma.shipmentPackage.create({
    data: {
      liveShippingSessionId: sessionId,
      packageIndex: nextIndex,
      weightOz: p.weightOz,
      lengthIn: p.lengthIn,
      widthIn: p.widthIn,
      heightIn: p.heightIn,
      shippoShipmentId: sid,
      shippoRateId: picked.object_id,
      shippoTransactionId: transactionId,
      carrier: picked.provider ?? null,
      serviceLevel: picked.servicelevel?.name ?? null,
      trackingNumber: purchaseSucceeded ? (tx.tracking_number ?? null) : null,
      labelUrl: purchaseSucceeded ? labelUrl : null,
      labelCostCents: rateCostCents,
      status: purchaseSucceeded ? "label_created" : "estimated",
    },
  });

  if (!purchaseSucceeded) {
    console.error("[shippo] additional label purchase not SUCCESS — no seller clawback", {
      sessionId,
      transactionId,
      status: txStatus || null,
      messages: (tx.messages ?? []).map((m) => m.text).filter(Boolean),
    });
    throw new Error("LABEL_PURCHASE_NOT_CONFIRMED");
  }

  // Deduct from the same order that carried the first label's cost, so the bundle's ledger stays together.
  const priorFinance = await prisma.shipmentLabelFinance.findFirst({
    where: { liveShippingSessionId: sessionId },
    orderBy: { createdAt: "asc" },
    select: { orderId: true },
  });
  const debitOrderId =
    priorFinance?.orderId && paid.some((o) => o.id === priorFinance.orderId)
      ? priorFinance.orderId
      : (pickBundledLabelDebitOrder(paid)?.id ?? paid[0]!.id);

  let warning: string | undefined;
  if (transactionId && costCents > 0) {
    try {
      await ensureShipmentLabelFinanceRecord({
        orderId: debitOrderId,
        shippoTransactionId: transactionId,
        shippoShipmentId: sid,
        shipmentPackageId: createdPackage.id,
        liveShippingSessionId: sessionId,
        labelCostCents: costCents,
        purpose: "additional_package",
        replacesShippoTransactionId: null,
      });
    } catch (ledgerErr) {
      console.error("[shippo] ensureShipmentLabelFinanceRecord failed for additional label", {
        sessionId,
        packageId: createdPackage.id,
        error: ledgerErr instanceof Error ? ledgerErr.message : String(ledgerErr),
      });
    }

    const debitRow = await prisma.order.findUnique({
      where: { id: debitOrderId },
      select: { shippingLabelCostCents: true },
    });
    await prisma.order.update({
      where: { id: debitOrderId },
      data: { shippingLabelCostCents: Math.max(0, debitRow?.shippingLabelCostCents ?? 0) + costCents },
    });

    const { chargeSellerForLabelCost, markOrderLabelCostReversalFailed } = await import(
      "@/services/shipping/charge-seller-label-cost"
    );
    const debit = await chargeSellerForLabelCost({
      orderId: debitOrderId,
      labelCostCents: costCents,
      shippoTransactionId: transactionId,
      shippoShipmentId: sid,
      shipmentPackageId: createdPackage.id,
      liveShippingSessionId: sessionId,
      purpose: "additional_package",
      replacesShippoTransactionId: null,
      packageIndex: nextIndex,
    });
    if (!debit.ok) {
      console.error("[shippo] additional label cost debit failed", {
        orderId: debitOrderId,
        sessionId,
        packageId: createdPackage.id,
        code: debit.code,
        error: debit.error,
      });
      await markOrderLabelCostReversalFailed(debitOrderId);
      warning =
        "The label was bought, but its cost could not be deducted from your balance automatically. Get Vaulted will follow up.";
    }
  }

  const trackingNumber = tx.tracking_number ?? null;
  await notifyAdditionalLabel(trackingNumber);

  return {
    shippoShipmentId: sid,
    shippoTransactionId: transactionId,
    labelUrl,
    trackingNumber,
    trackingUrl: tx.tracking_url_provider ?? null,
    carrier: picked.provider ?? null,
    service: picked.servicelevel?.name ?? null,
    shippingLabelCostCents: costCents,
    packageIndex: nextIndex,
    packagesBought: boughtCount + 1,
    maxPackages,
    ...(warning ? { warning } : {}),
  };
}
