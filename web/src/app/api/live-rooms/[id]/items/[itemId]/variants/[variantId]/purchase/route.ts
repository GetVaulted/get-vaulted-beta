import { assertSweet16CapacityInTx } from "@/lib/live-sweet16-draft";
import { scopedLivePurchaseIdempotencyKey } from "@/lib/live-purchase-idempotency";
import { NextResponse } from "next/server";
import { liveWalletIncompleteOrNull } from "@/lib/buyer-live-wallet-readiness";
import { resolveBuyerDefaultShippingForOrder } from "@/lib/live-buy-now-purchase";
import { finalizeLiveItemVariantPurchasePaid, releaseVariantPurchaseOnCheckoutExpired, reopenVariantPurchaseForRecovery } from "@/lib/live-item-variant-purchase";
import { isVariantSalesFormat } from "@/lib/live-item-variant-presets";
import { isRandomVariantAssignment, remainingRandomPoolCount } from "@/lib/live-item-variant-random-reveal";
import { SURPRISE_SPIN_IN_PROGRESS_MESSAGE, surpriseSpinInProgress } from "@/lib/surprise-spin-gate";
import {
  getLiveBuyerPaymentSessionState,
  settleLiveItemVariantPurchase,
  syncLiveItemVariantPurchasePaymentIntent,
} from "@/lib/live-payment-pipeline";
import { prisma } from "@/lib/prisma";
import {
  getLiveBuyerCommerceBlock,
  getLiveRoomBroadcastCommerceBlock,
  isLiveRoomOpenForSpotPurchase,
} from "@/lib/live-room-commerce-guards";
import { getLiveRoomUserRestrictions } from "@/lib/trust/live-room-moderation";
import { getUnresolvedPaymentFailureForBuyer, liveRoomPaymentBlockResponse } from "@/lib/live-room-payment-failure";
import { resolveLiveRoomsUserId } from "@/lib/resolve-live-rooms-auth";
import { isStripeConfigured } from "@/lib/stripe";
import { emitLiveRoomQueueItemsChanged } from "@/lib/realtime-emit-server";
import { isBetaDeployment } from "@/lib/is-beta-deployment";
import { assertRandomPurchaseAllowedInTx, randomPurchaseGuardResponse } from "@/lib/random-purchase-guard";

function signInUrl(returnPath: string) {
  return `/signin?returnTo=${encodeURIComponent(returnPath)}`;
}

function stripePublishableKey(): string | undefined {
  return process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || undefined;
}

function checkoutFailureDebug(code: string | undefined, fulfillmentDetail?: string | null) {
  if (!isBetaDeployment() || !code) return {};
  return {
    checkoutDebug: {
      code,
      fulfillmentDetail: fulfillmentDetail?.trim() || null,
    },
  };
}

type Body = {
  quantity?: unknown;
  paymentMethodId?: unknown;
  action?: unknown;
  purchaseId?: unknown;
};

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string; itemId: string; variantId: string }> },
) {
  const { id: rawRoom, itemId, variantId } = await ctx.params;
  const liveRoomId = decodeURIComponent(rawRoom);
  const returnPath = `/live/${encodeURIComponent(liveRoomId)}`;

  const authHeader = req.headers.get("authorization");
  const auth = await resolveLiveRoomsUserId(req);
  if (auth instanceof NextResponse) {
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Sign in to checkout.", signInUrl: signInUrl(returnPath) }, { status: 401 });
    }
    return auth;
  }
  const userId = auth.userId;

  const paymentBlock = await liveRoomPaymentBlockResponse(liveRoomId, userId);
  if (paymentBlock) return paymentBlock;

  let body: Body = {};
  try {
    body = (await req.json()) as Body;
  } catch {
    /* empty body ok */
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (action === "sync") {
    const purchaseId = typeof body.purchaseId === "string" ? body.purchaseId.trim() : "";
    if (!purchaseId) {
      return NextResponse.json({ error: "purchaseId is required." }, { status: 400 });
    }
    const sync = await syncLiveItemVariantPurchasePaymentIntent({ buyerId: userId, purchaseId });
    if (sync.outcome === "paid") {
      return NextResponse.json({ purchaseId, paid: true });
    }
    if (sync.outcome === "requires_action") {
      return NextResponse.json({
        purchaseId,
        requiresAction: true,
        clientSecret: sync.clientSecret,
        paymentIntentId: sync.paymentIntentId,
        publishableKey: stripePublishableKey(),
      });
    }
    if (sync.outcome === "processing") {
      return NextResponse.json({ purchaseId, processing: true, paymentIntentId: sync.paymentIntentId });
    }
    return NextResponse.json(
      { error: sync.message ?? "Payment not completed.", code: sync.code, paymentFailed: true },
      { status: 402 },
    );
  }

  const room = await prisma.liveRoom.findUnique({
    where: { id: liveRoomId },
    select: { id: true, sellerId: true, status: true, lockPurchases: true, streamHealth: true, streamPaused: true, streamMode: true, streamStartedAt: true, streamEndedAt: true },
  });
  if (!room) return NextResponse.json({ error: "Room not found." }, { status: 404 });
  // Scheduled = pre-sale before Go Live; live = during the show. Broadcast gate is live-only.
  if (!isLiveRoomOpenForSpotPurchase(room.status)) {
    return NextResponse.json(
      { error: "Team sales are only open before and during the live show.", code: "ROOM_NOT_OPEN_FOR_PURCHASE" },
      { status: 409 },
    );
  }
  const broadcastBlock = getLiveRoomBroadcastCommerceBlock(room, "purchase");
  if (broadcastBlock) {
    return NextResponse.json({ error: broadcastBlock.error, code: broadcastBlock.code }, { status: broadcastBlock.status });
  }
  if (room.lockPurchases) {
    return NextResponse.json({ error: "Purchases are locked for this room." }, { status: 409 });
  }

  const commerceBlock = await getLiveBuyerCommerceBlock({ liveRoomId, userId });
  if (commerceBlock) {
    return NextResponse.json({ error: commerceBlock.error, code: commerceBlock.code }, { status: commerceBlock.status });
  }

  // `getLiveBuyerCommerceBlock` only blocks the host/moderators — it never checked whether the
  // buyer themselves was room-banned or kicked, so a banned/kicked buyer could still claim a
  // PYT/PYD spot (mirrors the check already in bid/route.ts and pre-bid/route.ts).
  const modRestrictions = await getLiveRoomUserRestrictions({ liveRoomId, userId });
  if (modRestrictions.roomBanned || modRestrictions.kickedUntil) {
    return NextResponse.json({ error: "You cannot participate in this room." }, { status: 403 });
  }

  if (isStripeConfigured()) {
    const wallet = await liveWalletIncompleteOrNull(userId);
    if (wallet) {
      return NextResponse.json(wallet, { status: 402 });
    }
    const shipping = await resolveBuyerDefaultShippingForOrder(userId);
    if (!shipping) {
      return NextResponse.json(
        {
          error: "Add a complete shipping address (street, city, state, ZIP) to your Wallet before buying.",
          code: "NO_SHIPPING_ADDRESS",
          paymentFailed: true,
        },
        { status: 402 },
      );
    }
  }

  const qtyRaw = body.quantity;
  const quantity =
    typeof qtyRaw === "number" && Number.isFinite(qtyRaw) && qtyRaw >= 1 ? Math.min(99, Math.floor(qtyRaw)) : 1;
  const paymentMethodId = typeof body.paymentMethodId === "string" ? body.paymentMethodId.trim() : undefined;

  const idempotencyKey = scopedLivePurchaseIdempotencyKey(userId, req.headers.get("Idempotency-Key"));
  if (idempotencyKey) {
    const existing = await prisma.liveItemVariantPurchase.findFirst({
      where: { idempotencyKey, buyerId: userId },
      select: { id: true, paymentStatus: true, totalUsd: true },
    });
    if (existing) {
      if (existing.paymentStatus === "paid") {
        return NextResponse.json({ purchaseId: existing.id, paid: true });
      }
      let canSettle = existing.paymentStatus === "pending_payment";
      if (existing.paymentStatus === "failed" && existing.totalUsd > 0 && isStripeConfigured()) {
        const reopened = await reopenVariantPurchaseForRecovery({
          purchaseId: existing.id,
          buyerId: userId,
        });
        if (!reopened.reopened) {
          const code = reopened.reason ?? "PURCHASE_NOT_PAYABLE";
          const error =
            code === "SOLD_OUT"
              ? "That option is sold out."
              : code === "PURCHASES_LOCKED"
                ? "Purchases are locked for this room."
                : "Could not retry this purchase.";
          return NextResponse.json({ error, code, paymentFailed: true, purchaseId: existing.id }, { status: 409 });
        }
        canSettle = true;
      }
      if (canSettle && existing.totalUsd > 0 && isStripeConfigured()) {
        const settled = await settleLiveItemVariantPurchase({
          buyerId: userId,
          purchaseId: existing.id,
          paymentMethodId,
        });
        if (settled.ok && "paid" in settled && settled.paid) {
          return NextResponse.json({ purchaseId: settled.purchaseId, paid: true });
        }
        if (settled.ok && "requiresAction" in settled && settled.requiresAction) {
          return NextResponse.json({
            purchaseId: settled.purchaseId,
            requiresAction: true,
            clientSecret: settled.clientSecret,
            paymentIntentId: settled.paymentIntentId,
            publishableKey: stripePublishableKey(),
          });
        }
        if (settled.ok && "processing" in settled && settled.processing) {
          return NextResponse.json({
            purchaseId: settled.purchaseId,
            processing: true,
            paymentIntentId: settled.paymentIntentId,
          });
        }
        if (!settled.ok) {
          const paymentFailure = await getUnresolvedPaymentFailureForBuyer(liveRoomId, userId);
          return NextResponse.json(
            {
              error: settled.message,
              code: settled.code,
              paymentFailed: true,
              purchaseId: settled.purchaseId,
              paymentFailure,
              ...checkoutFailureDebug(settled.code, settled.fulfillmentDetail),
            },
            { status: 402 },
          );
        }
      }
    }
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const variant = await tx.liveItemVariant.findFirst({
        where: { id: variantId, liveRoomItem: { id: itemId, liveRoomId } },
        include: {
          liveRoomItem: {
            select: {
              id: true,
              status: true,
              salesFormat: true,
              title: true,
              biddingOpen: true,
              auctionVariantId: true,
              activeSpotCommerceMode: true,
              variantAssignmentMode: true,
              surpriseSetItems: true,
            },
          },
        },
      });
      if (!variant) throw Object.assign(new Error("NOT_FOUND"), { code: "NOT_FOUND" });
      const item = variant.liveRoomItem;
      if (!isVariantSalesFormat(item.salesFormat)) {
        throw Object.assign(new Error("NOT_VARIANT_ITEM"), { code: "NOT_VARIANT_ITEM" });
      }
      if (item.status !== "active" && item.status !== "queued") {
        throw Object.assign(new Error("ITEM_UNAVAILABLE"), { code: "ITEM_UNAVAILABLE" });
      }
      if (item.biddingOpen && item.auctionVariantId === variantId) {
        throw Object.assign(new Error("SPOT_AUCTION_LIVE"), { code: "SPOT_AUCTION_LIVE" });
      }
      // Host pinned this team for auction but has not started bidding — do not sell at tile price.
      if (
        item.activeSpotCommerceMode === "auction" &&
        !item.biddingOpen &&
        (variant.isHot || item.auctionVariantId === variantId)
      ) {
        throw Object.assign(new Error("SPOT_AUCTION_ARMED"), { code: "SPOT_AUCTION_ARMED" });
      }

      const isRandomReveal = isRandomVariantAssignment(item.variantAssignmentMode);
      if (isRandomReveal) {
        // FIX 2: a purchase row only ever gets ONE `revealedLabel` regardless of `quantity` — a
        // buyer charged for N spots would only ever get 1 reveal. Reject multi-quantity for this
        // sale mode rather than silently under-delivering.
        if (quantity > 1) {
          throw Object.assign(new Error("RANDOM_REVEAL_QUANTITY_LIMIT"), { code: "RANDOM_REVEAL_QUANTITY_LIMIT" });
        }
        // Surprise Sets: one spin at a time, from the moment a buyer starts paying until the seller answers
        // Stash / Pass / Trade. Lock the item row first so two buyers tapping in the same instant take turns:
        // the second one waits here, then sees the first one's purchase and is told to wait.
        if (Array.isArray(item.surpriseSetItems) && item.surpriseSetItems.length > 0) {
          await tx.$queryRaw`SELECT id FROM "LiveRoomItem" WHERE id = ${item.id} FOR UPDATE`;
          if (await surpriseSpinInProgress(tx, item.id)) {
            throw Object.assign(new Error("SURPRISE_SPIN_IN_PROGRESS"), { code: "SURPRISE_SPIN_IN_PROGRESS" });
          }
        }
        // FIX 3: raw `quantityRemaining` (inventory count) can diverge from the number of unclaimed
        // pool labels (e.g. misconfigured inventory). Never allow/charge a purchase once every label
        // in the pool is already claimed, regardless of what `quantityRemaining` says.
        const remainingLabels = await remainingRandomPoolCount({
          liveRoomItemId: item.id,
          salesFormat: item.salesFormat,
          db: tx,
        });
        if (remainingLabels <= 0) {
          throw Object.assign(new Error("RANDOM_REVEAL_POOL_EXHAUSTED"), { code: "RANDOM_REVEAL_POOL_EXHAUSTED" });
        }
        // 18+ confirmation and per-buyer daily / cooling-off limits for chance-based purchases.
        await assertRandomPurchaseAllowedInTx(tx, userId);
      }

      // Sweet 16: 32 teams on the board but only 16 may be sold — serialized per item.
      await assertSweet16CapacityInTx(tx, {
        itemId: item.id,
        variantAssignmentMode: item.variantAssignmentMode,
        additional: quantity,
      });

      const updated = await tx.liveItemVariant.updateMany({
        where: { id: variantId, quantityRemaining: { gte: quantity } },
        data: {
          quantityRemaining: { decrement: quantity },
          soldCount: { increment: quantity },
        },
      });
      if (updated.count === 0) {
        throw Object.assign(new Error("SOLD_OUT"), { code: "SOLD_OUT" });
      }

      const unitPriceUsd = variant.priceUsd;
      const totalUsd = Math.round(unitPriceUsd * quantity * 100) / 100;

      const purchase = await tx.liveItemVariantPurchase.create({
        data: {
          liveRoomId,
          liveRoomItemId: item.id,
          variantId: variant.id,
          buyerId: userId,
          quantity,
          unitPriceUsd,
          totalUsd,
          paymentStatus: totalUsd <= 0 ? "paid" : "pending_payment",
          idempotencyKey: idempotencyKey ?? undefined,
          paidAt: totalUsd <= 0 ? new Date() : undefined,
        },
        select: { id: true, totalUsd: true },
      });

      const remaining = await tx.liveItemVariant.findUnique({
        where: { id: variantId },
        select: { quantityRemaining: true },
      });
      if (remaining && remaining.quantityRemaining <= 0) {
        await tx.liveItemVariant.update({
          where: { id: variantId },
          data: { status: "sold_out", isHot: false },
        });
      }

      await tx.liveRoomItem.update({
        where: { id: item.id },
        data: { itemVersion: { increment: 1 } },
      });

      return purchase;
    });

    if (result.totalUsd <= 0 || !isStripeConfigured()) {
      await finalizeLiveItemVariantPurchasePaid(result.id);
      emitLiveRoomQueueItemsChanged(liveRoomId);
      return NextResponse.json({ purchaseId: result.id, paid: true });
    }

    let settled;
    try {
      settled = await settleLiveItemVariantPurchase({
        buyerId: userId,
        purchaseId: result.id,
        paymentMethodId,
      });
    } catch (settleErr) {
      console.error("[variant purchase POST] settle failed", settleErr);
      await releaseVariantPurchaseOnCheckoutExpired(result.id);
      const code =
        settleErr && typeof settleErr === "object" && "code" in settleErr
          ? String((settleErr as { code: string }).code)
          : undefined;
      const rawMessage = settleErr instanceof Error ? settleErr.message.trim() : "";
      const safeMessage =
        rawMessage &&
        rawMessage.length <= 160 &&
        !/stripe|payment_intent|prisma|sql|undefined|null/i.test(rawMessage) &&
        !rawMessage.includes(" at ")
          ? rawMessage
          : "Could not complete purchase.";
      return NextResponse.json(
        {
          error: safeMessage,
          ...(code ? { code } : {}),
          paymentFailed: true,
          purchaseId: result.id,
        },
        { status: 500 },
      );
    }

    if (settled.ok && "paid" in settled && settled.paid) {
      return NextResponse.json({ purchaseId: settled.purchaseId, paid: true });
    }
    if (settled.ok && "requiresAction" in settled && settled.requiresAction) {
      emitLiveRoomQueueItemsChanged(liveRoomId);
      return NextResponse.json({
        purchaseId: settled.purchaseId,
        requiresAction: true,
        clientSecret: settled.clientSecret,
        paymentIntentId: settled.paymentIntentId,
        publishableKey: stripePublishableKey(),
      });
    }
    if (settled.ok && "processing" in settled && settled.processing) {
      emitLiveRoomQueueItemsChanged(liveRoomId);
      return NextResponse.json({
        purchaseId: settled.purchaseId,
        processing: true,
        paymentIntentId: settled.paymentIntentId,
      });
    }
    if (!settled.ok) {
      const paymentFailure = await getUnresolvedPaymentFailureForBuyer(liveRoomId, userId);
      return NextResponse.json(
        {
          error: settled.message,
          code: settled.code,
          paymentFailed: true,
          purchaseId: settled.purchaseId,
          paymentFailure,
          ...checkoutFailureDebug(settled.code, settled.fulfillmentDetail),
        },
        { status: 402 },
      );
    }

    return NextResponse.json({ error: "Could not complete payment." }, { status: 500 });
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? String((e as { code: string }).code) : "";
    if (code === "NOT_FOUND") return NextResponse.json({ error: "Option not found." }, { status: 404 });
    if (code === "NOT_VARIANT_ITEM") {
      return NextResponse.json({ error: "This item does not support spot selection." }, { status: 400 });
    }
    if (code === "ITEM_UNAVAILABLE") return NextResponse.json({ error: "This item is not available." }, { status: 409 });
    if (code === "SPOT_AUCTION_LIVE") {
      return NextResponse.json({ error: "This spot is in a live auction — place a bid instead." }, { status: 409 });
    }
    if (code === "SPOT_AUCTION_ARMED") {
      return NextResponse.json(
        { error: "This team is pinned for auction. Wait for the host to start bidding — it is not for sale at the tile price." },
        { status: 409 },
      );
    }
    const guard = randomPurchaseGuardResponse(e);
    if (guard) return NextResponse.json(guard.body, { status: guard.status });
    if (code === "SOLD_OUT") return NextResponse.json({ error: "That option is sold out." }, { status: 409 });
    if (code === "SWEET16_SOLD_OUT") {
      return NextResponse.json(
        { error: "All 16 teams are sold — sales are closed.", code: "SOLD_OUT" },
        { status: 409 },
      );
    }
    if (code === "RANDOM_REVEAL_QUANTITY_LIMIT") {
      return NextResponse.json(
        { error: "Random reveal spots can only be purchased one at a time.", code },
        { status: 400 },
      );
    }
    if (code === "SURPRISE_SPIN_IN_PROGRESS") {
      return NextResponse.json({ error: SURPRISE_SPIN_IN_PROGRESS_MESSAGE, code }, { status: 409 });
    }
    if (code === "RANDOM_REVEAL_POOL_EXHAUSTED") {
      return NextResponse.json(
        { error: "Every team/division has already been claimed for this item.", code },
        { status: 409 },
      );
    }
    console.error("[variant purchase POST]", e);
    return NextResponse.json({ error: "Could not complete purchase." }, { status: 500 });
  }
}
