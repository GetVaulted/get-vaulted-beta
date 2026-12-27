import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyShippoWebhookRequest } from "@/lib/shippo";
import { mapShippoTrackingToFulfillment } from "@/services/shipping";
import { applyCarrierProgressToOrder } from "@/services/shipping/carrier-progress";
import {
  createWebhookLogEntry,
  markWebhookLogFailure,
  markWebhookLogSuccess,
  updateWebhookLogEntry,
} from "@/services/webhook-log";

export const runtime = "nodejs";

type TrackPayload = {
  event?: string;
  test?: boolean;
  data?: {
    tracking_number?: string;
    tracking_status?: { status?: string };
    transaction?: string;
  };
};

/**
 * Shippo tracking / transaction webhooks.
 * Logged to `WebhookEventLog`; handler errors return 500 where appropriate.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const { id: logId } = await createWebhookLogEntry({
    source: "shippo",
    eventType: "received",
    payload: raw,
  });

  const sig =
    req.headers.get("Shippo-Signature") ??
    req.headers.get("X-Shippo-Signature") ??
    req.headers.get("x-shippo-signature");

  const shippoSecret = process.env.SHIPPO_WEBHOOK_SECRET;
  if (!shippoSecret) {
    // Fail closed in production: an unset secret must never mean "accept unverified payloads".
    if (process.env.NODE_ENV === "production") {
      await markWebhookLogFailure(logId, "verify: secret_not_configured");
      return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
    }
  } else if (!verifyShippoWebhookRequest({ rawBody: raw, signatureHeader: sig, requestUrl: req.url })) {
    await markWebhookLogFailure(logId, "verify: invalid_signature");
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let body: TrackPayload;
  try {
    body = JSON.parse(raw) as TrackPayload;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await markWebhookLogFailure(logId, `parse: ${msg}`);
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const eventName = typeof body.event === "string" ? body.event : "unknown";
  await updateWebhookLogEntry(logId, { eventType: eventName });

  try {
    if (eventName !== "track_updated" && eventName !== "transaction_updated") {
      await markWebhookLogSuccess(logId);
      return NextResponse.json({ ok: true, ignored: eventName });
    }

    const data = body.data;
    const trackingNumber = typeof data?.tracking_number === "string" ? data.tracking_number : null;
    const txnId = typeof data?.transaction === "string" ? data.transaction : null;
    const carrierStatus = data?.tracking_status?.status;

    const mapped = mapShippoTrackingToFulfillment(carrierStatus);
    if (!mapped) {
      await markWebhookLogSuccess(logId);
      return NextResponse.json({ ok: true });
    }

    const orFilters: { shippoTransactionId?: string; trackingNumber?: string }[] = [];
    if (txnId) orFilters.push({ shippoTransactionId: txnId });
    if (trackingNumber) orFilters.push({ trackingNumber });
    if (orFilters.length === 0) {
      await markWebhookLogSuccess(logId);
      return NextResponse.json({ ok: true, note: "no_tracking_or_transaction" });
    }

    const orders = await prisma.order.findMany({
      where: {
        OR: orFilters,
        paymentStatus: "paid",
      },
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
    const seen = new Set<string>();
    for (const o of orders) {
      if (seen.has(o.id)) continue;
      seen.add(o.id);
      await applyCarrierProgressToOrder(o, mapped, carrierStatus ?? undefined);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[shippo webhook] process", e);
    await markWebhookLogFailure(logId, `process: ${msg}`);
    return NextResponse.json({ error: "Webhook handler failed" }, { status: 500 });
  }

  await markWebhookLogSuccess(logId);
  return NextResponse.json({ ok: true });
}
