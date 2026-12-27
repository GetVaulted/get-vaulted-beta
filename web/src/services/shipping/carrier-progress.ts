import { createNotification } from "@/lib/notifications";
import { scheduleOrderLifecycleEmail } from "@/lib/order-lifecycle-email";
import { emitOrderLifecycleSync } from "@/lib/marketplace/ecosystem-sync";
import { prisma } from "@/lib/prisma";
import { SELLER_COMMERCE_KIND, logSellerCommerceEvent } from "@/lib/seller-commerce-event";
import { buildOrderUpdateForShippoFulfillment } from "@/services/shipping";
import { processDeliveryPayoutEvaluation } from "@/services/payout/process-delivery-payout";
import { processCarrierAcceptancePayoutEvaluation } from "@/services/payout/process-payout-tier-events";

/**
 * Shared by every carrier tracking source (the Shippo webhook and the USPS tracking sync): move an order
 * along (shipped / in transit / out for delivery / delivered), then tell the buyer and seller.
 */
export type CarrierProgressOrder = {
  id: string;
  buyerId: string;
  sellerId: string;
  listingId: string;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  shippedAt: Date | null;
  carrierAcceptedAt: Date | null;
  listing: { title: string };
};

const PAST_TRANSIT = new Set(["delivered", "out_for_delivery", "in_transit"]);

/**
 * Buyer shipping notifications (carrier-driven after label purchase):
 * 1. Label created — on Shippo purchase (elsewhere)
 * 2. Shipped — first carrier scan
 * 3. In transit — package moving in the network
 * 4. Out for delivery
 * 5. Delivered
 */
export async function notifyBuyerCarrierProgress(args: {
  order: {
    id: string;
    buyerId: string;
    sellerId: string;
    listingId: string;
    carrierAcceptedAt: Date | null;
    listing: { title: string };
  };
  mapped: string;
  prev: string;
  listingTitleShort: string;
}): Promise<void> {
  const { order: o, mapped, prev, listingTitleShort: lt } = args;
  const href = `/orders/${encodeURIComponent(o.id)}`;

  if (mapped === "delivered" && prev !== "delivered") {
    await logSellerCommerceEvent({
      sellerId: o.sellerId,
      listingId: o.listingId,
      orderId: o.id,
      kind: SELLER_COMMERCE_KIND.fulfillmentDelivered,
      title: "Delivered",
      body: `Carrier reports delivered for “${lt}”.`,
    });
    await createNotification(prisma, {
      userId: o.buyerId,
      type: "order_delivered",
      title: "Delivered",
      body: `“${lt}” was delivered.`,
      href,
    });
    await createNotification(prisma, {
      userId: o.sellerId,
      type: "seller_order_delivered",
      title: "Order delivered",
      body: `Carrier reports “${lt}” reached the buyer.`,
      href,
    });
    scheduleOrderLifecycleEmail({
      userId: o.buyerId,
      kind: "order_delivered",
      orderId: o.id,
      listingTitle: o.listing.title,
    });
    scheduleOrderLifecycleEmail({
      userId: o.sellerId,
      kind: "seller_order_delivered",
      orderId: o.id,
      listingTitle: o.listing.title,
    });
    void processDeliveryPayoutEvaluation(o.id);
    return;
  }

  if (mapped === "out_for_delivery" && prev !== "out_for_delivery" && prev !== "delivered") {
    await logSellerCommerceEvent({
      sellerId: o.sellerId,
      listingId: o.listingId,
      orderId: o.id,
      kind: SELLER_COMMERCE_KIND.fulfillmentInTransit,
      title: "Out for delivery",
      body: `Carrier reports “${lt}” is out for delivery.`,
    });
    await createNotification(prisma, {
      userId: o.buyerId,
      type: "order_out_for_delivery",
      title: "Out for delivery",
      body: `“${lt}” is out for delivery today.`,
      href,
    });
    scheduleOrderLifecycleEmail({
      userId: o.buyerId,
      kind: "order_out_for_delivery",
      orderId: o.id,
      listingTitle: o.listing.title,
    });
    return;
  }

  if (mapped === "in_transit" && !PAST_TRANSIT.has(prev)) {
    void processCarrierAcceptancePayoutEvaluation(o.id);
    const firstCarrierScan = !o.carrierAcceptedAt;

    if (firstCarrierScan) {
      await logSellerCommerceEvent({
        sellerId: o.sellerId,
        listingId: o.listingId,
        orderId: o.id,
        kind: SELLER_COMMERCE_KIND.fulfillmentInTransit,
        title: "Carrier scan",
        body: `Carrier scanned “${lt}” — package accepted.`,
      });
      await createNotification(prisma, {
        userId: o.buyerId,
        type: "order_shipped",
        title: "Shipped",
        body: `Carrier scanned “${lt}” — your package is on its way.`,
        href,
      });
      scheduleOrderLifecycleEmail({
        userId: o.buyerId,
        kind: "order_shipped",
        orderId: o.id,
        listingTitle: o.listing.title,
      });
    }

    await logSellerCommerceEvent({
      sellerId: o.sellerId,
      listingId: o.listingId,
      orderId: o.id,
      kind: SELLER_COMMERCE_KIND.fulfillmentInTransit,
      title: "In transit",
      body: `“${lt}” is in transit with the carrier.`,
    });
    await createNotification(prisma, {
      userId: o.buyerId,
      type: "order_in_transit",
      title: "In transit",
      body: `“${lt}” is in transit.`,
      href,
    });
    scheduleOrderLifecycleEmail({
      userId: o.buyerId,
      kind: "order_in_transit",
      orderId: o.id,
      listingTitle: o.listing.title,
    });
    return;
  }

  if (mapped === "exception" && prev !== "exception") {
    await logSellerCommerceEvent({
      sellerId: o.sellerId,
      listingId: o.listingId,
      orderId: o.id,
      kind: SELLER_COMMERCE_KIND.fulfillmentException,
      title: "Shipping exception",
      body: `Carrier reported an issue for “${lt}”. Check the carrier tracking for details.`,
    });
  }
}

/** Apply one carrier status to one order. Returns false when the order was left alone. */
export async function applyCarrierProgressToOrder(
  o: CarrierProgressOrder,
  mapped: string,
  carrierStatus: string | undefined,
): Promise<boolean> {
  const prev = o.fulfillmentStatus;
  if (prev === "delivered" && mapped !== "delivered") return false;

  const updateData = buildOrderUpdateForShippoFulfillment({
    mapped,
    carrierStatus: carrierStatus ?? undefined,
    order: o,
  });
  await prisma.order.update({
    where: { id: o.id },
    data: updateData,
  });

  const nextStatus = updateData.status ?? o.status;
  emitOrderLifecycleSync({
    orderId: o.id,
    parties: { sellerId: o.sellerId, buyerId: o.buyerId },
    listingId: o.listingId,
    orderStatus: nextStatus,
    paymentStatus: o.paymentStatus,
    extraPayload: { fulfillmentStatus: mapped },
  });

  const lt = o.listing.title.length > 70 ? `${o.listing.title.slice(0, 67)}…` : o.listing.title;
  await notifyBuyerCarrierProgress({
    order: o,
    mapped,
    prev,
    listingTitleShort: lt,
  });
  return true;
}
