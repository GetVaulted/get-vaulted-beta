import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { orderHasUsableShippingLabel } from "@/lib/seller-shipping-label-state";
import {
  emitBreakSpotsChanged,
  emitLiveRoomMessageById,
  emitLiveRoomQueueItemsChanged,
} from "@/lib/realtime-emit-server";
import {
  executeRandomVariantRevealOnPurchase,
  remainingRandomPoolCount,
  surpriseSetItemNames,
} from "@/lib/live-item-variant-random-reveal";
import { applySurpriseSetRevealWeightToShipping } from "@/services/shipping/surprise-set-shipping-weight";
import {
  drawnUnitsByItemName,
  rebuildSurpriseSetPool,
  surpriseSetItemNameFromLabel,
  validateSurpriseSetItems,
  SURPRISE_SET_MAX_UNITS,
} from "../../../shared/surprise-set";
import { normalizeCustomRandomPoolLabels, playerSpotReelAbbr } from "../../../shared/live-player-spot-list";

/**
 * Seller tools for a live Surprise Set. The purchase (and the buyer's payment) is never touched: only
 * which unit it points at changes.
 *
 * - takeOut: trade-in shows ("spin 3, keep 1"). The drawn unit goes back in the pool and off the
 *   buyer's order. No refund — the spin was paid for.
 * - respin: draw again for the same paid spin, same price. Works on a revealed spin or one that was taken out.
 * - pass / stash / trade: the prompt the seller answers after every spin (see below).
 * - updateRemainingItems: change what is still in the set; units already drawn can never change.
 *
 * Each one is refused once a shipping label exists for the buyer's order, so the wrong item or
 * weight is never packed.
 */

export class SurpriseSetToolError extends Error {
  constructor(
    public readonly code:
      | "NOT_FOUND"
      | "NOT_SURPRISE_SET"
      | "NOT_PAID"
      | "NOT_REVEALED"
      | "ALREADY_RETURNED"
      | "LABEL_EXISTS"
      | "POOL_EMPTY"
      | "INVALID_ITEMS"
      | "DRAW_FAILED"
      | "PENDING_DECISION"
      | "NOT_PENDING"
      | "NOT_HELD"
      | "BAD_TRADE"
      | "TOO_MANY_SPINS"
      | "DECISIONS_OPEN",
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

const LABEL_EXISTS_MESSAGE =
  "A shipping label has already been bought for this buyer's order. Void the label first, then make this change.";

type PurchaseRow = {
  id: string;
  liveRoomId: string;
  liveRoomItemId: string;
  variantId: string;
  buyerId: string;
  paymentStatus: string;
  revealedLabel: string | null;
  revealReturnedAt: Date | null;
  revealRespinCount: number;
  /** null while the Stash / Pass / Trade prompt for this spin is still open. */
  revealDecidedAt?: Date | null;
  revealHeldLabels?: string[];
  fulfillmentOrderId: string | null;
  buyer: { username: string } | null;
};

/** The seller has not answered the Stash / Pass / Trade prompt for this spin yet. */
function isDecisionOpen(p: Pick<PurchaseRow, "revealDecidedAt" | "revealedLabel">): boolean {
  return p.revealDecidedAt === null && Boolean(p.revealedLabel);
}

const PENDING_MESSAGE = "Answer the Stash / Pass / Trade prompt for this spin first.";

/** The most results one buyer's spin can land on before the seller has to pick ("spin 2, keep 1"). */
export const SURPRISE_MAX_SPINS_PER_PURCHASE = 10;

async function loadPurchase(purchaseId: string, liveRoomId: string): Promise<PurchaseRow> {
  const p = await prisma.liveItemVariantPurchase.findUnique({
    where: { id: purchaseId },
    select: {
      id: true,
      liveRoomId: true,
      liveRoomItemId: true,
      variantId: true,
      buyerId: true,
      paymentStatus: true,
      revealedLabel: true,
      revealReturnedAt: true,
      revealRespinCount: true,
      revealDecidedAt: true,
      revealHeldLabels: true,
      fulfillmentOrderId: true,
      buyer: { select: { username: true } },
    },
  });
  if (!p || p.liveRoomId !== liveRoomId) throw new SurpriseSetToolError("NOT_FOUND", "Purchase not found in this show.", 404);
  if (p.paymentStatus !== "paid") throw new SurpriseSetToolError("NOT_PAID", "Only paid spins can be changed.", 409);
  return p as PurchaseRow;
}

async function loadSurpriseItem(liveRoomItemId: string) {
  const item = await prisma.liveRoomItem.findUnique({
    where: { id: liveRoomItemId },
    select: { id: true, title: true, salesFormat: true, surpriseSetItems: true },
  });
  if (!item || surpriseSetItemNames(item.surpriseSetItems) === null) {
    throw new SurpriseSetToolError("NOT_SURPRISE_SET", "This item is not a Surprise Set.", 409);
  }
  return item;
}

/** True when a shipping label already exists for the order (or for the live-show package it ships in). */
export async function surpriseOrderHasShippingLabel(orderId: string | null): Promise<boolean> {
  if (!orderId) return false;
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { shippoTransactionId: true, labelUrl: true, fulfillmentStatus: true },
  });
  if (order && orderHasUsableShippingLabel(order)) return true;
  const sessionItem = await prisma.liveShippingSessionItem.findUnique({
    where: { orderId },
    select: { sessionId: true },
  });
  if (!sessionItem) return false;
  const packages = await prisma.shipmentPackage.count({
    where: {
      liveShippingSessionId: sessionItem.sessionId,
      OR: [{ labelUrl: { not: null } }, { shippoTransactionId: { not: null } }],
    },
  });
  return packages > 0;
}

async function bumpVersions(liveRoomId: string, liveRoomItemId: string) {
  await prisma.liveRoomItem.update({ where: { id: liveRoomItemId }, data: { itemVersion: { increment: 1 } } });
  await prisma.liveRoom.update({ where: { id: liveRoomId }, data: { roomVersion: { increment: 1 } } });
  try {
    emitLiveRoomQueueItemsChanged(liveRoomId);
    emitBreakSpotsChanged(liveRoomId);
  } catch (e) {
    console.warn("[surprise-set tools] realtime refresh failed", e);
  }
}

/**
 * Ship weight for an order follows the units it still holds. With none left (all taken out) it falls
 * back to the show's normal weight.
 */
async function reapplyOrderWeight(orderId: string | null, liveRoomItemId: string) {
  if (!orderId) return;
  const kept = await prisma.liveItemVariantPurchase.findMany({
    where: { fulfillmentOrderId: orderId, liveRoomItemId, paymentStatus: "paid", revealedLabel: { not: null } },
    select: { revealedLabel: true },
  });
  const label = kept[kept.length - 1]?.revealedLabel;
  if (label) {
    await applySurpriseSetRevealWeightToShipping({ fulfillmentOrderId: orderId, liveRoomItemId, revealedLabel: label });
    return;
  }
  try {
    const row = await prisma.liveShippingSessionItem.findUnique({
      where: { orderId },
      select: { baseWeightOz: true, incrementalWeightOz: true },
    });
    if (row) {
      await prisma.liveShippingSessionItem.update({
        where: { orderId },
        data: { appliedWeightOz: row.baseWeightOz + row.incrementalWeightOz },
      });
    }
  } catch (e) {
    console.warn("[surprise-set tools] could not reset order weight", e);
  }
}

/** Always tell the buyer when a seller changes what they drew — never silently. */
async function notifyBuyerOfChange(p: { buyerId: string; liveRoomId: string }, title: string, body: string) {
  await createNotification(prisma, {
    userId: p.buyerId,
    type: "surprise_set_changed",
    title,
    body,
    href: `/live/${encodeURIComponent(p.liveRoomId)}`,
  });
}

/**
 * Every spin, respin, keep and trade is posted in the live chat so the whole room (and the seller, who
 * can't watch the reveal while hosting) can see what each spin got. Lines that name a result start with
 * "@buyer got …" on purpose: that is the shape the apps and website hold back until the reveal animation
 * has finished, so the chat never spoils it. Never blocks or fails the action.
 */
async function postSpinChat(liveRoomId: string, body: string) {
  try {
    const room = await prisma.liveRoom.findUnique({ where: { id: liveRoomId }, select: { sellerId: true } });
    if (!room?.sellerId) return;
    const msg = await prisma.liveRoomMessage.create({
      data: { liveRoomId, senderId: room.sellerId, body, messageType: "system" },
      select: { id: true },
    });
    await emitLiveRoomMessageById(msg.id);
  } catch (e) {
    console.warn("[surprise-set tools] chat post failed", e);
  }
}

const chatName = (label: string) => surpriseSetItemNameFromLabel(label);
const chatUser = (p: { buyer: { username: string } | null }) => `@${(p.buyer?.username ?? "buyer").replace(/^@+/, "")}`;

async function audit(data: {
  liveRoomId: string;
  liveRoomItemId: string;
  purchaseId?: string | null;
  kind: "take_out" | "respin" | "edit_items" | "pass" | "stash" | "trade";
  previousLabel?: string | null;
  newLabel?: string | null;
  actorUserId: string;
  detail?: unknown;
}) {
  try {
    await prisma.surpriseSetAdjustment.create({
      data: { ...data, purchaseId: data.purchaseId ?? null, detail: (data.detail ?? undefined) as never },
    });
  } catch (e) {
    console.error("[surprise-set tools] audit write failed", e);
  }
}

/** Put the buyer's drawn unit back in the pool. The spin stays paid; nothing is refunded. */
export async function takeOutSurpriseReveal(args: { liveRoomId: string; purchaseId: string; actorUserId: string }) {
  const p = await loadPurchase(args.purchaseId, args.liveRoomId);
  await loadSurpriseItem(p.liveRoomItemId);
  if (isDecisionOpen(p)) throw new SurpriseSetToolError("PENDING_DECISION", PENDING_MESSAGE, 409);
  if (!p.revealedLabel) {
    throw new SurpriseSetToolError(
      p.revealReturnedAt ? "ALREADY_RETURNED" : "NOT_REVEALED",
      p.revealReturnedAt ? "This spin was already taken out." : "This spin has no result yet.",
      409,
    );
  }
  if (await surpriseOrderHasShippingLabel(p.fulfillmentOrderId)) {
    throw new SurpriseSetToolError("LABEL_EXISTS", LABEL_EXISTS_MESSAGE, 409);
  }
  const previous = p.revealedLabel;

  await prisma.$transaction(async (tx) => {
    // Compare-and-swap on the label so a double tap can't return a unit twice.
    const cleared = await tx.liveItemVariantPurchase.updateMany({
      where: { id: p.id, revealedLabel: previous },
      data: { revealedLabel: null, revealedAbbr: null, revealReturnedAt: new Date(), revealReturnedLabel: previous },
    });
    if (cleared.count === 0) throw new SurpriseSetToolError("ALREADY_RETURNED", "This spin was already taken out.", 409);
    const v = await tx.liveItemVariant.findUnique({
      where: { id: p.variantId },
      select: { quantityInitial: true, quantityRemaining: true, status: true },
    });
    if (v) {
      const next = Math.min(v.quantityInitial, v.quantityRemaining + 1);
      await tx.liveItemVariant.update({
        where: { id: p.variantId },
        data: { quantityRemaining: next, status: v.status === "sold_out" && next > 0 ? "available" : v.status },
      });
    }
  });

  await audit({
    liveRoomId: p.liveRoomId,
    liveRoomItemId: p.liveRoomItemId,
    purchaseId: p.id,
    kind: "take_out",
    previousLabel: previous,
    actorUserId: args.actorUserId,
  });
  await reapplyOrderWeight(p.fulfillmentOrderId, p.liveRoomItemId);
  await bumpVersions(p.liveRoomId, p.liveRoomItemId);
  await notifyBuyerOfChange(
    p,
    "The seller took an item out of your order",
    `“${surpriseSetItemNameFromLabel(previous)}” was returned to the Surprise Set. Your spin was paid for and is not refunded. It will not ship to you.`,
  );
  await postSpinChat(p.liveRoomId, `${chatName(previous)} went back in the set for ${chatUser(p)}`);
  console.info("[surprise-set tools] take out", { purchaseId: p.id, previous });
  return { purchaseId: p.id, previousLabel: previous };
}

/** Draw again for a paid spin (same price). Works on a revealed spin or one that was taken out. */
export async function respinSurpriseReveal(args: { liveRoomId: string; purchaseId: string; actorUserId: string }) {
  const p = await loadPurchase(args.purchaseId, args.liveRoomId);
  const item = await loadSurpriseItem(p.liveRoomItemId);
  if (isDecisionOpen(p)) throw new SurpriseSetToolError("PENDING_DECISION", PENDING_MESSAGE, 409);
  if (!p.revealedLabel && !p.revealReturnedAt) {
    throw new SurpriseSetToolError("NOT_REVEALED", "This spin has no result yet.", 409);
  }
  if (await surpriseOrderHasShippingLabel(p.fulfillmentOrderId)) {
    throw new SurpriseSetToolError("LABEL_EXISTS", LABEL_EXISTS_MESSAGE, 409);
  }
  const wasReturned = !p.revealedLabel;
  if (wasReturned) {
    // A returned spin needs a free unit again (the unit it gave back may have been drawn by someone else).
    const left = await remainingRandomPoolCount({ liveRoomItemId: p.liveRoomItemId, salesFormat: item.salesFormat });
    if (left <= 0) throw new SurpriseSetToolError("POOL_EMPTY", "There are no units left in this set to draw.", 409);
  }
  const previous = p.revealedLabel ?? null;
  const respinNumber = p.revealRespinCount + 1;

  const drawn = await executeRandomVariantRevealOnPurchase({
    purchaseId: p.id,
    liveRoomId: p.liveRoomId,
    liveRoomItemId: p.liveRoomItemId,
    buyerUsername: p.buyer?.username ?? "",
    itemTitle: item.title,
    salesFormat: item.salesFormat,
    respinNumber,
  });
  if (!drawn) throw new SurpriseSetToolError("DRAW_FAILED", "Could not draw a unit right now. Try again.", 409);

  await prisma.liveItemVariantPurchase.update({
    where: { id: p.id },
    data: { revealRespinCount: respinNumber, ...(wasReturned ? { revealReturnedAt: null } : {}) },
  });
  if (wasReturned) {
    const v = await prisma.liveItemVariant.findUnique({
      where: { id: p.variantId },
      select: { quantityRemaining: true },
    });
    if (v) {
      await prisma.liveItemVariant.update({
        where: { id: p.variantId },
        data: { quantityRemaining: Math.max(0, v.quantityRemaining - 1) },
      });
    }
  }

  await audit({
    liveRoomId: p.liveRoomId,
    liveRoomItemId: p.liveRoomItemId,
    purchaseId: p.id,
    kind: "respin",
    previousLabel: previous ?? undefined,
    newLabel: drawn.label,
    actorUserId: args.actorUserId,
    detail: { wasReturned, respinNumber },
  });
  await applySurpriseSetRevealWeightToShipping({
    fulfillmentOrderId: p.fulfillmentOrderId,
    liveRoomItemId: p.liveRoomItemId,
    revealedLabel: drawn.label,
  });
  await bumpVersions(p.liveRoomId, p.liveRoomItemId);
  await notifyBuyerOfChange(
    p,
    "The seller spun your item again",
    previous
      ? `Your “${surpriseSetItemNameFromLabel(previous)}” was returned to the Surprise Set and you got a new result: “${surpriseSetItemNameFromLabel(drawn.label)}”.`
      : `Your spin has a new result: “${surpriseSetItemNameFromLabel(drawn.label)}”.`,
  );
  await postSpinChat(
    p.liveRoomId,
    `${chatUser(p)} got ${chatName(drawn.label)} on a re-spin${previous ? ` (gave back ${chatName(previous)})` : ""}`,
  );
  console.info("[surprise-set tools] respin", { purchaseId: p.id, previous, next: drawn.label });
  return { purchaseId: p.id, previousLabel: previous, label: drawn.label };
}

/** The spin must still be waiting on the seller's Stash / Pass / Trade answer. */
function requireOpenDecision(p: PurchaseRow): string {
  if (p.revealDecidedAt !== null && p.revealDecidedAt !== undefined) {
    throw new SurpriseSetToolError("NOT_PENDING", "This spin was already answered.", 409);
  }
  if (!p.revealedLabel) throw new SurpriseSetToolError("NOT_REVEALED", "This spin has no result yet.", 409);
  return p.revealedLabel;
}

/**
 * PASS — spin again for the same paid spin. The result the buyer landed on is held aside (not back in the
 * pool) so the seller can still choose it later: spin 2 or 3 times, then stash whichever the buyer picks.
 */
export async function passSurpriseSpin(args: { liveRoomId: string; purchaseId: string; actorUserId: string }) {
  const p = await loadPurchase(args.purchaseId, args.liveRoomId);
  const item = await loadSurpriseItem(p.liveRoomItemId);
  const current = requireOpenDecision(p);
  if (await surpriseOrderHasShippingLabel(p.fulfillmentOrderId)) {
    throw new SurpriseSetToolError("LABEL_EXISTS", LABEL_EXISTS_MESSAGE, 409);
  }
  const held = p.revealHeldLabels ?? [];
  if (held.length + 1 >= SURPRISE_MAX_SPINS_PER_PURCHASE) {
    throw new SurpriseSetToolError(
      "TOO_MANY_SPINS",
      `This spin has already landed on ${held.length + 1} results. Pick one to stash.`,
      409,
    );
  }
  const free = await remainingRandomPoolCount({ liveRoomItemId: p.liveRoomItemId, salesFormat: item.salesFormat });
  if (free <= 0) throw new SurpriseSetToolError("POOL_EMPTY", "There are no other units left in this set to spin.", 409);

  const moved = await prisma.liveItemVariantPurchase.updateMany({
    where: { id: p.id, revealedLabel: current, revealDecidedAt: null },
    data: { revealedLabel: null, revealedAbbr: null, revealHeldLabels: [...held, current] },
  });
  if (moved.count === 0) throw new SurpriseSetToolError("NOT_PENDING", "This spin was already answered.", 409);

  const respinNumber = p.revealRespinCount + 1;
  const drawn = await executeRandomVariantRevealOnPurchase({
    purchaseId: p.id,
    liveRoomId: p.liveRoomId,
    liveRoomItemId: p.liveRoomItemId,
    buyerUsername: p.buyer?.username ?? "",
    itemTitle: item.title,
    salesFormat: item.salesFormat,
    respinNumber,
  });
  if (!drawn) {
    await prisma.liveItemVariantPurchase.updateMany({
      where: { id: p.id },
      data: { revealedLabel: current, revealedAbbr: playerSpotReelAbbr(current), revealHeldLabels: held },
    });
    throw new SurpriseSetToolError("DRAW_FAILED", "Could not draw a unit right now. Try again.", 409);
  }
  await prisma.liveItemVariantPurchase.update({ where: { id: p.id }, data: { revealRespinCount: respinNumber } });

  await audit({
    liveRoomId: p.liveRoomId,
    liveRoomItemId: p.liveRoomItemId,
    purchaseId: p.id,
    kind: "pass",
    previousLabel: current,
    newLabel: drawn.label,
    actorUserId: args.actorUserId,
    detail: { held: [...held, current], respinNumber },
  });
  await applySurpriseSetRevealWeightToShipping({
    fulfillmentOrderId: p.fulfillmentOrderId,
    liveRoomItemId: p.liveRoomItemId,
    revealedLabel: drawn.label,
  });
  await bumpVersions(p.liveRoomId, p.liveRoomItemId);
  // Never spin again silently: the buyer is told their result was set aside and what the new spin landed on.
  await notifyBuyerOfChange(
    p,
    "The seller is spinning again for you",
    `“${surpriseSetItemNameFromLabel(current)}” was set aside and your new spin landed on “${surpriseSetItemNameFromLabel(drawn.label)}”. The seller will pick which result you keep.`,
  );
  await postSpinChat(
    p.liveRoomId,
    `${chatUser(p)} got ${chatName(drawn.label)} on the next spin (passed on ${[...held, current].map(chatName).join(", ")})`,
  );
  console.info("[surprise-set tools] pass", { purchaseId: p.id, passed: current, next: drawn.label });
  return { purchaseId: p.id, passedLabel: current, label: drawn.label, heldLabels: [...held, current] };
}

/**
 * STASH — the seller keeps a result for the buyer and the prompt closes. Without a `label` it keeps the
 * latest result; with one it keeps any result this spin landed on ("go back to one it landed on"). Every
 * other result goes back in the pool.
 */
export async function stashSurpriseSpin(args: {
  liveRoomId: string;
  purchaseId: string;
  actorUserId: string;
  label?: string | null;
}) {
  const p = await loadPurchase(args.purchaseId, args.liveRoomId);
  await loadSurpriseItem(p.liveRoomItemId);
  const current = requireOpenDecision(p);
  const held = p.revealHeldLabels ?? [];
  const wanted = args.label?.trim();
  let chosen = current;
  if (wanted) {
    const match = [current, ...held].find((l) => l.trim().toLowerCase() === wanted.toLowerCase());
    if (!match) throw new SurpriseSetToolError("NOT_HELD", "That result is not one of this spin's results.", 409);
    chosen = match;
  }
  const switching = chosen !== current;
  if (switching && (await surpriseOrderHasShippingLabel(p.fulfillmentOrderId))) {
    throw new SurpriseSetToolError("LABEL_EXISTS", LABEL_EXISTS_MESSAGE, 409);
  }
  const done = await prisma.liveItemVariantPurchase.updateMany({
    where: { id: p.id, revealedLabel: current, revealDecidedAt: null },
    data: {
      revealedLabel: chosen,
      revealedAbbr: playerSpotReelAbbr(chosen),
      revealHeldLabels: [],
      revealDecidedAt: new Date(),
    },
  });
  if (done.count === 0) throw new SurpriseSetToolError("NOT_PENDING", "This spin was already answered.", 409);

  const returned = [current, ...held].filter((l) => l !== chosen);
  await audit({
    liveRoomId: p.liveRoomId,
    liveRoomItemId: p.liveRoomItemId,
    purchaseId: p.id,
    kind: "stash",
    previousLabel: current,
    newLabel: chosen,
    actorUserId: args.actorUserId,
    detail: { returned },
  });
  if (switching) {
    await applySurpriseSetRevealWeightToShipping({
      fulfillmentOrderId: p.fulfillmentOrderId,
      liveRoomItemId: p.liveRoomItemId,
      revealedLabel: chosen,
    });
  }
  await bumpVersions(p.liveRoomId, p.liveRoomItemId);
  await notifyBuyerOfChange(
    p,
    switching ? "The seller picked your item" : "Your Surprise Set item is locked in",
    switching
      ? `You are keeping “${surpriseSetItemNameFromLabel(chosen)}”. The other result${returned.length === 1 ? "" : "s"} went back in the Surprise Set.`
      : `You are keeping “${surpriseSetItemNameFromLabel(chosen)}”.`,
  );
  await postSpinChat(
    p.liveRoomId,
    `${chatUser(p)} got to keep ${chatName(chosen)}${returned.length > 0 ? ` (picked from ${[...held, current].map(chatName).join(", ")})` : ""}`,
  );
  console.info("[surprise-set tools] stash", { purchaseId: p.id, chosen, returned });
  return { purchaseId: p.id, label: chosen, returnedLabels: returned };
}

/**
 * TRADE — 2 for 1. The spin that is waiting plus one item the buyer already stashed from this set both go
 * back in the pool, and the waiting spin draws one new item at no charge. The buyer's other spin stays paid
 * but ends up with nothing (like a take out).
 */
export async function tradeSurpriseSpin(args: {
  liveRoomId: string;
  purchaseId: string;
  otherPurchaseId: string;
  actorUserId: string;
}) {
  if (args.otherPurchaseId === args.purchaseId) {
    throw new SurpriseSetToolError("BAD_TRADE", "Pick a different stashed item to trade.", 400);
  }
  const p = await loadPurchase(args.purchaseId, args.liveRoomId);
  const item = await loadSurpriseItem(p.liveRoomItemId);
  const current = requireOpenDecision(p);
  const other = await loadPurchase(args.otherPurchaseId, args.liveRoomId);
  if (
    other.buyerId !== p.buyerId ||
    other.liveRoomItemId !== p.liveRoomItemId ||
    !other.revealedLabel ||
    other.revealDecidedAt === null ||
    other.revealDecidedAt === undefined
  ) {
    throw new SurpriseSetToolError("BAD_TRADE", "That item is not one this buyer has stashed from this set.", 409);
  }
  const otherLabel = other.revealedLabel;
  for (const orderId of new Set([p.fulfillmentOrderId, other.fulfillmentOrderId])) {
    if (await surpriseOrderHasShippingLabel(orderId)) {
      throw new SurpriseSetToolError("LABEL_EXISTS", LABEL_EXISTS_MESSAGE, 409);
    }
  }
  const held = p.revealHeldLabels ?? [];
  const free = await remainingRandomPoolCount({ liveRoomItemId: p.liveRoomItemId, salesFormat: item.salesFormat });
  if (free <= 0) throw new SurpriseSetToolError("POOL_EMPTY", "There are no other units left in this set to spin.", 409);

  await prisma.$transaction(async (tx) => {
    const gaveUp = await tx.liveItemVariantPurchase.updateMany({
      where: { id: other.id, revealedLabel: otherLabel },
      data: { revealedLabel: null, revealedAbbr: null, revealReturnedAt: new Date(), revealReturnedLabel: otherLabel },
    });
    if (gaveUp.count === 0) throw new SurpriseSetToolError("BAD_TRADE", "That item was already changed.", 409);
    const cleared = await tx.liveItemVariantPurchase.updateMany({
      where: { id: p.id, revealedLabel: current, revealDecidedAt: null },
      data: { revealedLabel: null, revealedAbbr: null, revealHeldLabels: [] },
    });
    if (cleared.count === 0) throw new SurpriseSetToolError("NOT_PENDING", "This spin was already answered.", 409);
    const v = await tx.liveItemVariant.findUnique({
      where: { id: other.variantId },
      select: { quantityInitial: true, quantityRemaining: true, status: true },
    });
    if (v) {
      const next = Math.min(v.quantityInitial, v.quantityRemaining + 1);
      await tx.liveItemVariant.update({
        where: { id: other.variantId },
        data: { quantityRemaining: next, status: v.status === "sold_out" && next > 0 ? "available" : v.status },
      });
    }
  });

  const respinNumber = p.revealRespinCount + 1;
  const handedBack = [current, ...held, otherLabel];
  const drawn = await executeRandomVariantRevealOnPurchase({
    purchaseId: p.id,
    liveRoomId: p.liveRoomId,
    liveRoomItemId: p.liveRoomItemId,
    buyerUsername: p.buyer?.username ?? "",
    itemTitle: item.title,
    salesFormat: item.salesFormat,
    respinNumber,
    excludeLabels: handedBack,
  });
  if (!drawn) {
    // Put everything back exactly as it was so the buyer is never left with less than they started with.
    await prisma.$transaction(async (tx) => {
      await tx.liveItemVariantPurchase.updateMany({
        where: { id: other.id },
        data: {
          revealedLabel: otherLabel,
          revealedAbbr: playerSpotReelAbbr(otherLabel),
          revealReturnedAt: null,
          revealReturnedLabel: null,
        },
      });
      await tx.liveItemVariantPurchase.updateMany({
        where: { id: p.id },
        data: { revealedLabel: current, revealedAbbr: playerSpotReelAbbr(current), revealHeldLabels: held },
      });
      const v = await tx.liveItemVariant.findUnique({
        where: { id: other.variantId },
        select: { quantityInitial: true, quantityRemaining: true, status: true },
      });
      if (v) {
        await tx.liveItemVariant.update({
          where: { id: other.variantId },
          data: { quantityRemaining: Math.max(0, v.quantityRemaining - 1) },
        });
      }
    });
    throw new SurpriseSetToolError("DRAW_FAILED", "Could not draw a unit right now. Nothing was changed. Try again.", 409);
  }
  await prisma.liveItemVariantPurchase.update({ where: { id: p.id }, data: { revealRespinCount: respinNumber } });

  await audit({
    liveRoomId: p.liveRoomId,
    liveRoomItemId: p.liveRoomItemId,
    purchaseId: p.id,
    kind: "trade",
    previousLabel: current,
    newLabel: drawn.label,
    actorUserId: args.actorUserId,
    detail: { otherPurchaseId: other.id, otherLabel, held, respinNumber },
  });
  await reapplyOrderWeight(other.fulfillmentOrderId, other.liveRoomItemId);
  await applySurpriseSetRevealWeightToShipping({
    fulfillmentOrderId: p.fulfillmentOrderId,
    liveRoomItemId: p.liveRoomItemId,
    revealedLabel: drawn.label,
  });
  await bumpVersions(p.liveRoomId, p.liveRoomItemId);
  await notifyBuyerOfChange(
    p,
    "You traded 2 items for a new spin",
    `“${surpriseSetItemNameFromLabel(current)}” and “${surpriseSetItemNameFromLabel(otherLabel)}” went back in the Surprise Set. Your new result is “${surpriseSetItemNameFromLabel(drawn.label)}”.`,
  );
  await postSpinChat(
    p.liveRoomId,
    `${chatUser(p)} got ${chatName(drawn.label)} on a trade (handed back ${chatName(current)} + ${chatName(otherLabel)})`,
  );
  console.info("[surprise-set tools] trade", { purchaseId: p.id, otherPurchaseId: other.id, current, otherLabel, next: drawn.label });
  return { purchaseId: p.id, otherPurchaseId: other.id, label: drawn.label, handedBack };
}

export type SurpriseDecisionDTO = {
  purchaseId: string;
  liveRoomItemId: string;
  itemTitle: string;
  buyerUsername: string;
  /** The result the spin is on right now. */
  current: { label: string; name: string };
  /** Earlier results this spin landed on and the seller passed on, oldest first. Each can still be chosen. */
  earlier: Array<{ label: string; name: string }>;
  /** Items this buyer already stashed from this set: any one can be traded with the current result for a new spin. */
  tradeOptions: Array<{ purchaseId: string; label: string; name: string }>;
};

/**
 * Every spin in the show that is waiting on the seller's Stash / Pass / Trade answer, oldest first.
 * The host console shows these as a prompt that stays until each one is answered.
 */
export async function listSurpriseDecisions(liveRoomId: string): Promise<SurpriseDecisionDTO[]> {
  const items = await prisma.liveRoomItem.findMany({
    where: { liveRoomId },
    select: { id: true, title: true, surpriseSetItems: true },
  });
  const surprise = items.filter((i) => surpriseSetItemNames(i.surpriseSetItems) !== null);
  if (surprise.length === 0) return [];
  const itemIds = surprise.map((i) => i.id);
  const titleById = new Map(surprise.map((i) => [i.id, i.title]));

  const open = await prisma.liveItemVariantPurchase.findMany({
    where: {
      liveRoomId,
      liveRoomItemId: { in: itemIds },
      paymentStatus: "paid",
      revealDecidedAt: null,
      revealedLabel: { not: null },
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      liveRoomItemId: true,
      buyerId: true,
      revealedLabel: true,
      revealHeldLabels: true,
      buyer: { select: { username: true } },
    },
  });
  if (open.length === 0) return [];

  const kept = await prisma.liveItemVariantPurchase.findMany({
    where: {
      liveRoomId,
      liveRoomItemId: { in: itemIds },
      buyerId: { in: [...new Set(open.map((o) => o.buyerId))] },
      paymentStatus: "paid",
      revealDecidedAt: { not: null },
      revealedLabel: { not: null },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, liveRoomItemId: true, buyerId: true, revealedLabel: true },
  });

  const entry = (label: string) => ({ label, name: surpriseSetItemNameFromLabel(label) });
  return open.map((o) => ({
    purchaseId: o.id,
    liveRoomItemId: o.liveRoomItemId,
    itemTitle: titleById.get(o.liveRoomItemId) ?? "Surprise Set",
    buyerUsername: o.buyer?.username?.trim() || "buyer",
    current: entry(o.revealedLabel!),
    earlier: (o.revealHeldLabels ?? []).map(entry),
    tradeOptions: kept
      .filter((k) => k.buyerId === o.buyerId && k.liveRoomItemId === o.liveRoomItemId && k.id !== o.id)
      .map((k) => ({ purchaseId: k.id, ...entry(k.revealedLabel!) })),
  }));
}

/**
 * Change the items still in a live set (quantities up or down, add an item, fix a price or weight).
 * Units already drawn keep their label, so no buyer's result can change.
 */
export async function updateSurpriseSetRemainingItems(args: {
  liveRoomId: string;
  liveRoomItemId: string;
  rawItems: unknown;
  actorUserId: string;
}) {
  const item = await prisma.liveRoomItem.findUnique({
    where: { id: args.liveRoomItemId },
    select: { id: true, liveRoomId: true, title: true, surpriseSetItems: true },
  });
  if (!item || item.liveRoomId !== args.liveRoomId) throw new SurpriseSetToolError("NOT_FOUND", "Item not found in this show.", 404);
  if (surpriseSetItemNames(item.surpriseSetItems) === null) {
    throw new SurpriseSetToolError("NOT_SURPRISE_SET", "This item is not a Surprise Set.", 409);
  }
  const variant = await prisma.liveItemVariant.findFirst({
    where: { liveRoomItemId: item.id },
    orderBy: { sortOrder: "asc" },
    select: { id: true, priceUsd: true, quantityInitial: true, quantityRemaining: true, status: true },
  });
  if (!variant) throw new SurpriseSetToolError("NOT_SURPRISE_SET", "This set has no unit price.", 409);

  const check = validateSurpriseSetItems(args.rawItems, item.title);
  if (!check.ok) throw new SurpriseSetToolError("INVALID_ITEMS", check.message, 400);

  const openDecisions = await prisma.liveItemVariantPurchase.count({
    where: { liveRoomItemId: item.id, paymentStatus: "paid", revealHeldLabels: { isEmpty: false } },
  });
  if (openDecisions > 0) {
    throw new SurpriseSetToolError(
      "DECISIONS_OPEN",
      "A spin is waiting on Stash / Pass / Trade. Answer it before editing the set.",
      409,
    );
  }

  const claimed = (
    await prisma.liveItemVariantPurchase.findMany({
      where: { liveRoomItemId: item.id, paymentStatus: "paid", revealedLabel: { not: null } },
      select: { revealedLabel: true },
    })
  ).map((r) => r.revealedLabel!.trim());
  const pending = await prisma.liveItemVariantPurchase.count({
    where: { liveRoomItemId: item.id, paymentStatus: "pending_payment" },
  });

  const rebuilt = rebuildSurpriseSetPool(check.items, claimed);
  if (!rebuilt.ok) throw new SurpriseSetToolError("INVALID_ITEMS", rebuilt.message, 400);
  if (rebuilt.unclaimedUnits < pending) {
    throw new SurpriseSetToolError(
      "INVALID_ITEMS",
      `${pending} buyer${pending === 1 ? " is" : "s are"} paying for a spin right now. Keep at least ${pending} unit${pending === 1 ? "" : "s"} in the set until they finish.`,
      409,
    );
  }
  const labels = normalizeCustomRandomPoolLabels(rebuilt.labels, SURPRISE_SET_MAX_UNITS);
  if (!labels || labels.length !== rebuilt.labels.length) {
    throw new SurpriseSetToolError("INVALID_ITEMS", "Each item in a Surprise Set needs a unique name.", 400);
  }

  const totalUnits = labels.length;
  const nextRemaining = Math.max(0, rebuilt.unclaimedUnits - pending);
  await prisma.$transaction(async (tx) => {
    await tx.liveRoomItem.update({
      where: { id: item.id },
      data: { surpriseSetItems: check.items as never, customRandomPoolLabels: labels as never },
    });
    await tx.liveItemVariant.update({
      where: { id: variant.id },
      data: {
        quantityInitial: totalUnits,
        quantityRemaining: nextRemaining,
        status: nextRemaining > 0 ? (variant.status === "sold_out" ? "available" : variant.status) : "sold_out",
      },
    });
  });

  await audit({
    liveRoomId: args.liveRoomId,
    liveRoomItemId: item.id,
    kind: "edit_items",
    actorUserId: args.actorUserId,
    detail: { before: item.surpriseSetItems, after: check.items, totalUnits, unclaimedUnits: rebuilt.unclaimedUnits },
  });
  await bumpVersions(args.liveRoomId, item.id);
  return { totalUnits, unclaimedUnits: rebuilt.unclaimedUnits, items: check.items };
}

export type SurpriseSetForHost = {
  title: string;
  unitPriceUsd: number;
  items: Array<{ name: string; quantity: number; msrpUsd: number; weightOz?: number; drawn: number }>;
  totalUnits: number;
  drawnUnits: number;
  /** Buyers who are paying for a spin right now (their unit can't be removed). */
  payingNow: number;
};

/** The whole set, including retail prices and weights, for the seller's edit screen (never sent to buyers). */
export async function getSurpriseSetForHost(args: { liveRoomId: string; liveRoomItemId: string }): Promise<SurpriseSetForHost> {
  const item = await prisma.liveRoomItem.findUnique({
    where: { id: args.liveRoomItemId },
    select: { id: true, liveRoomId: true, title: true, surpriseSetItems: true },
  });
  if (!item || item.liveRoomId !== args.liveRoomId) throw new SurpriseSetToolError("NOT_FOUND", "Item not found in this show.", 404);
  if (surpriseSetItemNames(item.surpriseSetItems) === null) {
    throw new SurpriseSetToolError("NOT_SURPRISE_SET", "This item is not a Surprise Set.", 409);
  }
  const variant = await prisma.liveItemVariant.findFirst({
    where: { liveRoomItemId: item.id },
    orderBy: { sortOrder: "asc" },
    select: { priceUsd: true },
  });
  const claimed = (
    await prisma.liveItemVariantPurchase.findMany({
      where: { liveRoomItemId: item.id, paymentStatus: "paid", revealedLabel: { not: null } },
      select: { revealedLabel: true },
    })
  ).map((r) => r.revealedLabel!.trim());
  const payingNow = await prisma.liveItemVariantPurchase.count({
    where: { liveRoomItemId: item.id, paymentStatus: "pending_payment" },
  });
  const drawn = drawnUnitsByItemName(claimed);
  const items = (item.surpriseSetItems as Array<{ name: string; quantity: number; msrpUsd: number; weightOz?: number }>).map((i) => ({
    name: i.name,
    quantity: i.quantity,
    msrpUsd: i.msrpUsd,
    ...(typeof i.weightOz === "number" ? { weightOz: i.weightOz } : {}),
    drawn: drawn.get(i.name.trim().toLowerCase()) ?? 0,
  }));
  return {
    title: item.title,
    unitPriceUsd: variant?.priceUsd ?? 0,
    items,
    totalUnits: items.reduce((n, i) => n + i.quantity, 0),
    drawnUnits: claimed.length,
    payingNow,
  };
}
