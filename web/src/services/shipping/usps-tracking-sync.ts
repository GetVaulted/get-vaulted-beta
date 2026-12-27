import { prisma } from "@/lib/prisma";
import { UspsApiError } from "@/lib/usps/client";
import { isUspsConfigured } from "@/lib/usps/config";
import { getUspsTracking, type UspsTrackingStatus } from "@/lib/usps/tracking";
import { applyCarrierProgressToOrder } from "@/services/shipping/carrier-progress";

/** Stop polling a label this long after it was bought, delivered or not. */
const GIVE_UP_AFTER_MS = 75 * 24 * 60 * 60 * 1000;

/** How long a label may sit with no matching order before we stop polling it. */
const NO_ORDER_GRACE_MS = 15 * 60 * 1000;

/**
 * USPS only allows a limited number of tracking lookups per hour on a new account, so each run checks a
 * small batch, oldest-checked first. Raise USPS_TRACKING_MAX_PER_RUN after USPS raises your quota.
 */
export function uspsTrackingBatchSize(): number {
  const n = Number(process.env.USPS_TRACKING_MAX_PER_RUN);
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 200) : 12;
}

/** USPS status → the fulfillment status the order uses (same words the Shippo webhook produces). */
export function fulfillmentForUspsStatus(status: UspsTrackingStatus): string | null {
  switch (status) {
    case "in_transit":
      return "in_transit";
    case "out_for_delivery":
      return "out_for_delivery";
    case "delivered":
      return "delivered";
    case "returned":
    case "failure":
      return "exception";
    default:
      return null;
  }
}

/** The text shown as the order's shipping status; matches Shippo's words so the screens read the same. */
export function shippingStatusForUsps(status: UspsTrackingStatus): string | undefined {
  switch (status) {
    case "pre_transit":
      return "PRE_TRANSIT";
    case "in_transit":
      return "TRANSIT";
    case "out_for_delivery":
      return "OUT_FOR_DELIVERY";
    case "delivered":
      return "DELIVERED";
    case "returned":
      return "RETURNED";
    case "failure":
      return "FAILURE";
    default:
      return undefined;
  }
}

export type UspsTrackingSyncReport = {
  skipped?: "usps_not_configured";
  checked: number;
  updated: number;
  delivered: number;
  notFound: number;
  errors: number;
  stoppedEarly?: "rate_limited";
};

export async function syncUspsTracking(opts?: { limit?: number; now?: Date }): Promise<UspsTrackingSyncReport> {
  const report: UspsTrackingSyncReport = { checked: 0, updated: 0, delivered: 0, notFound: 0, errors: 0 };
  if (!isUspsConfigured()) return { ...report, skipped: "usps_not_configured" };

  const now = opts?.now ?? new Date();
  const labels = await prisma.uspsLabelFile.findMany({
    where: { trackingDone: false, canceledAt: null },
    orderBy: [{ trackingCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: opts?.limit ?? uspsTrackingBatchSize(),
    select: { id: true, trackingNumber: true, createdAt: true },
  });

  for (const label of labels) {
    const ageMs = now.getTime() - label.createdAt.getTime();
    const tooOld = ageMs > GIVE_UP_AFTER_MS;
    try {
      // One live-show bundle label is shared by several orders, so look orders up by tracking number.
      const orders = await prisma.order.findMany({
        where: { trackingNumber: label.trackingNumber, paymentStatus: "paid" },
        select: {
          id: true,
          buyerId: true,
          sellerId: true,
          listingId: true,
          status: true,
          paymentStatus: true,
          fulfillmentStatus: true,
          shippedAt: true,
          carrierAcceptedAt: true,
          listing: { select: { title: true } },
        },
      });
      if (orders.length === 0) {
        // An extra package in a bundle has no order of its own. Wait a few minutes in case the order row is
        // still being saved, then stop polling it so it does not use up the hourly lookup quota.
        if (ageMs > NO_ORDER_GRACE_MS) {
          await prisma.uspsLabelFile.update({ where: { id: label.id }, data: { trackingCheckedAt: now, trackingDone: true } });
        }
        continue;
      }

      const tracking = await getUspsTracking(label.trackingNumber);
      report.checked += 1;

      // Not scanned yet (USPS returns "not found" until the first scan). Keep waiting.
      if (!tracking) {
        report.notFound += 1;
        await prisma.uspsLabelFile.update({
          where: { id: label.id },
          data: { trackingCheckedAt: now, ...(tooOld ? { trackingDone: true } : {}) },
        });
        continue;
      }

      const mapped = fulfillmentForUspsStatus(tracking.status);
      let changed = false;
      if (mapped) {
        for (const order of orders) {
          if (order.fulfillmentStatus === mapped) continue;
          if (await applyCarrierProgressToOrder(order, mapped, shippingStatusForUsps(tracking.status))) changed = true;
        }
      }
      if (changed) report.updated += 1;
      if (tracking.status === "delivered") report.delivered += 1;

      await prisma.uspsLabelFile.update({
        where: { id: label.id },
        data: {
          trackingCheckedAt: now,
          lastTrackingStatus: tracking.status,
          trackingDone: tracking.status === "delivered" || tracking.status === "returned" || tooOld,
        },
      });
    } catch (e) {
      report.errors += 1;
      console.error("[usps-tracking-sync] failed", { trackingNumber: label.trackingNumber, error: e instanceof Error ? e.message : String(e) });
      if (e instanceof UspsApiError && e.status === 429) {
        // Out of lookups for this hour. Stop; the next run picks up where this one left off.
        report.stoppedEarly = "rate_limited";
        break;
      }
      // Mark it checked so one bad label does not block the rest of the queue.
      await prisma.uspsLabelFile
        .update({ where: { id: label.id }, data: { trackingCheckedAt: now } })
        .catch(() => undefined);
    }
  }
  return report;
}
