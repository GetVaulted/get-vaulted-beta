import { beforeEach, describe, expect, it, vi } from "vitest";

const purchaseFind = vi.fn();
const purchaseUpdate = vi.fn();
const purchaseUpdateMany = vi.fn();
const purchaseFindMany = vi.fn();
const purchaseCount = vi.fn();
const variantFind = vi.fn();
const variantFindFirst = vi.fn();
const variantUpdate = vi.fn();
const itemFind = vi.fn();
const itemUpdate = vi.fn();
const roomUpdate = vi.fn();
const adjustmentCreate = vi.fn();
const sessionItemFind = vi.fn();
const sessionItemUpdate = vi.fn();
const orderFind = vi.fn();
const packageCount = vi.fn();
const draw = vi.fn();
const poolCount = vi.fn();
const applyWeight = vi.fn();

const tx = {
  liveItemVariantPurchase: { updateMany: (...a: unknown[]) => purchaseUpdateMany(...a) },
  liveItemVariant: { findUnique: (...a: unknown[]) => variantFind(...a), update: (...a: unknown[]) => variantUpdate(...a) },
  liveRoomItem: { update: (...a: unknown[]) => itemUpdate(...a) },
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    liveItemVariantPurchase: {
      findUnique: (...a: unknown[]) => purchaseFind(...a),
      update: (...a: unknown[]) => purchaseUpdate(...a),
      findMany: (...a: unknown[]) => purchaseFindMany(...a),
      count: (...a: unknown[]) => purchaseCount(...a),
    },
    liveItemVariant: { findUnique: (...a: unknown[]) => variantFind(...a), findFirst: (...a: unknown[]) => variantFindFirst(...a), update: (...a: unknown[]) => variantUpdate(...a) },
    liveRoomItem: { findUnique: (...a: unknown[]) => itemFind(...a), update: (...a: unknown[]) => itemUpdate(...a) },
    liveRoom: { update: (...a: unknown[]) => roomUpdate(...a) },
    surpriseSetAdjustment: { create: (...a: unknown[]) => adjustmentCreate(...a) },
    liveShippingSessionItem: { findUnique: (...a: unknown[]) => sessionItemFind(...a), update: (...a: unknown[]) => sessionItemUpdate(...a) },
    order: { findUnique: (...a: unknown[]) => orderFind(...a) },
    shipmentPackage: { count: (...a: unknown[]) => packageCount(...a) },
    $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
  },
}));
const notify = vi.fn();
vi.mock("@/lib/notifications", () => ({ createNotification: (...a: unknown[]) => notify(...a) }));
vi.mock("@/lib/realtime-emit-server", () => ({
  emitBreakSpotsChanged: vi.fn(),
  emitLiveRoomQueueItemsChanged: vi.fn(),
}));
vi.mock("@/lib/live-item-variant-random-reveal", () => ({
  executeRandomVariantRevealOnPurchase: (...a: unknown[]) => draw(...a),
  remainingRandomPoolCount: (...a: unknown[]) => poolCount(...a),
  surpriseSetItemNames: (raw: unknown) => (Array.isArray(raw) && raw.length ? raw.map((r: { name: string }) => r.name) : null),
}));
vi.mock("@/services/shipping/surprise-set-shipping-weight", () => ({
  applySurpriseSetRevealWeightToShipping: (...a: unknown[]) => applyWeight(...a),
}));

import {
  getSurpriseSetForHost,
  respinSurpriseReveal,
  SurpriseSetToolError,
  takeOutSurpriseReveal,
  updateSurpriseSetRemainingItems,
} from "@/lib/surprise-set-host-tools";

const SET = [
  { name: "Chase", quantity: 3, msrpUsd: 100 },
  { name: "Pack", quantity: 4, msrpUsd: 8 },
];

const paid = (over: Record<string, unknown> = {}) => ({
  id: "p1",
  liveRoomId: "room",
  liveRoomItemId: "item",
  variantId: "var",
  buyerId: "b1",
  paymentStatus: "paid",
  revealedLabel: "Chase (2 of 3)",
  revealReturnedAt: null,
  revealRespinCount: 0,
  fulfillmentOrderId: "o1",
  buyer: { username: "kim" },
  ...over,
});

beforeEach(() => {
  [
    purchaseFind, purchaseUpdate, purchaseUpdateMany, purchaseFindMany, purchaseCount, variantFind, variantFindFirst,
    variantUpdate, itemFind, itemUpdate, roomUpdate, adjustmentCreate, sessionItemFind, sessionItemUpdate, orderFind,
    packageCount, draw, poolCount, applyWeight, notify,
  ].forEach((m) => {
    m.mockReset();
  });
  itemFind.mockResolvedValue({ id: "item", liveRoomId: "room", title: "Surprise set", salesFormat: "player_selection", surpriseSetItems: SET });
  orderFind.mockResolvedValue({ shippoTransactionId: null, labelUrl: null, fulfillmentStatus: null });
  sessionItemFind.mockResolvedValue(null);
  purchaseFindMany.mockResolvedValue([]);
  purchaseUpdateMany.mockResolvedValue({ count: 1 });
  variantFind.mockResolvedValue({ quantityInitial: 7, quantityRemaining: 0, status: "sold_out", quantityRemaining0: 0 });
  adjustmentCreate.mockResolvedValue({});
  roomUpdate.mockResolvedValue({});
  itemUpdate.mockResolvedValue({});
  variantUpdate.mockResolvedValue({});
});

describe("takeOutSurpriseReveal", () => {
  it("puts the unit back in the pool and re-opens a sold-out set, without touching the payment", async () => {
    purchaseFind.mockResolvedValue(paid());
    const r = await takeOutSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" });
    expect(r.previousLabel).toBe("Chase (2 of 3)");
    expect(purchaseUpdateMany).toHaveBeenCalledWith({
      where: { id: "p1", revealedLabel: "Chase (2 of 3)" },
      data: expect.objectContaining({ revealedLabel: null, revealedAbbr: null, revealReturnedLabel: "Chase (2 of 3)" }),
    });
    expect(purchaseUpdateMany.mock.calls[0]![0].data).not.toHaveProperty("paymentStatus");
    expect(variantUpdate).toHaveBeenCalledWith({ where: { id: "var" }, data: { quantityRemaining: 1, status: "available" } });
    expect(notify).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: "b1", type: "surprise_set_changed", body: expect.stringContaining("Chase") }));
    expect(adjustmentCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "take_out", previousLabel: "Chase (2 of 3)", actorUserId: "host" }) });
  });

  it("is refused once a label exists for the buyer's order", async () => {
    purchaseFind.mockResolvedValue(paid());
    orderFind.mockResolvedValue({ shippoTransactionId: "usps:9400", labelUrl: "https://x/label", fulfillmentStatus: "label_created" });
    await expect(takeOutSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "LABEL_EXISTS", status: 409 });
    expect(purchaseUpdateMany).not.toHaveBeenCalled();
  });

  it("is refused when a live-show package already has a label", async () => {
    purchaseFind.mockResolvedValue(paid());
    sessionItemFind.mockResolvedValue({ sessionId: "s1" });
    packageCount.mockResolvedValue(1);
    await expect(takeOutSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "LABEL_EXISTS" });
  });

  it("only works on paid spins that belong to this show and have a result", async () => {
    purchaseFind.mockResolvedValue(paid({ liveRoomId: "other" }));
    await expect(takeOutSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    purchaseFind.mockResolvedValue(paid({ paymentStatus: "pending_payment" }));
    await expect(takeOutSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "NOT_PAID" });
    purchaseFind.mockResolvedValue(paid({ revealedLabel: null, revealReturnedAt: new Date() }));
    await expect(takeOutSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "ALREADY_RETURNED" });
  });

  it("refuses a lot that is not a Surprise Set", async () => {
    purchaseFind.mockResolvedValue(paid());
    itemFind.mockResolvedValue({ id: "item", title: "x", salesFormat: "player_selection", surpriseSetItems: null });
    await expect(takeOutSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toBeInstanceOf(SurpriseSetToolError);
  });

  it("a double tap cannot return the unit twice", async () => {
    purchaseFind.mockResolvedValue(paid());
    purchaseUpdateMany.mockResolvedValue({ count: 0 });
    await expect(takeOutSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "ALREADY_RETURNED" });
    expect(variantUpdate).not.toHaveBeenCalled();
  });
});

describe("respinSurpriseReveal", () => {
  it("draws again at the same price and counts the replay", async () => {
    purchaseFind.mockResolvedValue(paid());
    draw.mockResolvedValue({ label: "Pack (1 of 4)", abbr: "PK" });
    const r = await respinSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" });
    expect(r).toMatchObject({ previousLabel: "Chase (2 of 3)", label: "Pack (1 of 4)" });
    expect(draw).toHaveBeenCalledWith(expect.objectContaining({ purchaseId: "p1", respinNumber: 1 }));
    expect(purchaseUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { revealRespinCount: 1 } });
    expect(variantUpdate).not.toHaveBeenCalled();
    expect(applyWeight).toHaveBeenCalledWith(expect.objectContaining({ revealedLabel: "Pack (1 of 4)" }));
    expect(notify).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: "b1", body: expect.stringMatching(/Chase.*Pack/) }));
  });

  it("gives a taken-out spin a fresh unit and uses up one unit of stock again", async () => {
    purchaseFind.mockResolvedValue(paid({ revealedLabel: null, revealReturnedAt: new Date(), revealRespinCount: 2 }));
    poolCount.mockResolvedValue(3);
    draw.mockResolvedValue({ label: "Chase (1 of 3)", abbr: "CH" });
    variantFind.mockResolvedValue({ quantityRemaining: 3 });
    await respinSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" });
    expect(draw).toHaveBeenCalledWith(expect.objectContaining({ respinNumber: 3 }));
    expect(purchaseUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { revealRespinCount: 3, revealReturnedAt: null } });
    expect(variantUpdate).toHaveBeenCalledWith({ where: { id: "var" }, data: { quantityRemaining: 2 } });
  });

  it("says so when there is nothing left to draw", async () => {
    purchaseFind.mockResolvedValue(paid({ revealedLabel: null, revealReturnedAt: new Date() }));
    poolCount.mockResolvedValue(0);
    await expect(respinSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "POOL_EMPTY" });
    expect(draw).not.toHaveBeenCalled();
  });

  it("is refused once a label exists, and reports a failed draw", async () => {
    purchaseFind.mockResolvedValue(paid());
    orderFind.mockResolvedValue({ shippoTransactionId: "x", labelUrl: null, fulfillmentStatus: null });
    await expect(respinSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "LABEL_EXISTS" });
    orderFind.mockResolvedValue({ shippoTransactionId: null, labelUrl: null, fulfillmentStatus: null });
    draw.mockResolvedValue(null);
    await expect(respinSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "DRAW_FAILED" });
  });
});

describe("updateSurpriseSetRemainingItems", () => {
  beforeEach(() => {
    variantFindFirst.mockResolvedValue({ id: "var", priceUsd: 8, quantityInitial: 7, quantityRemaining: 5, status: "available" });
    purchaseFindMany.mockResolvedValue([{ revealedLabel: "Chase (1 of 3)" }, { revealedLabel: "Pack (2 of 4)" }]);
    purchaseCount.mockResolvedValue(0);
  });

  it("saves new quantities, keeping drawn labels, and resets the stock to what is really left", async () => {
    const r = await updateSurpriseSetRemainingItems({
      liveRoomId: "room",
      liveRoomItemId: "item",
      actorUserId: "host",
      rawItems: [
        { name: "Chase", quantity: 3, msrpUsd: 100 },
        { name: "Pack", quantity: 8, msrpUsd: 8 },
      ],
    });
    expect(r).toMatchObject({ totalUnits: 11, unclaimedUnits: 9 });
    const poolCall = itemUpdate.mock.calls.find((c) => c[0].data.customRandomPoolLabels)![0];
    expect(poolCall.data.customRandomPoolLabels).toEqual(expect.arrayContaining(["Chase (1 of 3)", "Pack (2 of 4)"]));
    expect(variantUpdate).toHaveBeenCalledWith({ where: { id: "var" }, data: { quantityInitial: 11, quantityRemaining: 9, status: "available" } });
  });

  it("will not drop an item below what was drawn, or leave fewer units than buyers paying right now", async () => {
    purchaseFindMany.mockResolvedValue([{ revealedLabel: "Chase (1 of 3)" }, { revealedLabel: "Pack (2 of 4)" }, { revealedLabel: "Pack (3 of 4)" }]);
    await expect(
      updateSurpriseSetRemainingItems({
        liveRoomId: "room", liveRoomItemId: "item", actorUserId: "host",
        rawItems: [{ name: "Chase", quantity: 3, msrpUsd: 100 }, { name: "Pack", quantity: 1, msrpUsd: 8 }],
      }),
    ).rejects.toMatchObject({ code: "INVALID_ITEMS" });
    purchaseCount.mockResolvedValue(3);
    await expect(
      updateSurpriseSetRemainingItems({
        liveRoomId: "room", liveRoomItemId: "item", actorUserId: "host",
        rawItems: [{ name: "Chase", quantity: 1, msrpUsd: 100 }, { name: "Pack", quantity: 2, msrpUsd: 8 }],
      }),
    ).rejects.toMatchObject({ code: "INVALID_ITEMS", status: 409 });
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("applies the same price floor as creating a set", async () => {
    await expect(
      updateSurpriseSetRemainingItems({
        liveRoomId: "room", liveRoomItemId: "item", actorUserId: "host",
        rawItems: [{ name: "Chase", quantity: 3, msrpUsd: 100 }, { name: "Pack", quantity: 4, msrpUsd: 5 }],
      }),
    ).rejects.toMatchObject({ code: "INVALID_ITEMS", status: 400 });
  });
});

describe("getSurpriseSetForHost", () => {
  it("returns the full set with how many of each item were drawn, and never leaves the host", async () => {
    variantFindFirst.mockResolvedValue({ priceUsd: 8 });
    purchaseFindMany.mockResolvedValue([{ revealedLabel: "Chase (1 of 3)" }, { revealedLabel: "Pack (2 of 4)" }, { revealedLabel: "Pack (3 of 4)" }]);
    purchaseCount.mockResolvedValue(1);
    const set = await getSurpriseSetForHost({ liveRoomId: "room", liveRoomItemId: "item" });
    expect(set).toMatchObject({ unitPriceUsd: 8, totalUnits: 7, drawnUnits: 3, payingNow: 1 });
    expect(set.items).toEqual([
      { name: "Chase", quantity: 3, msrpUsd: 100, drawn: 1 },
      { name: "Pack", quantity: 4, msrpUsd: 8, drawn: 2 },
    ]);
  });

  it("is refused for another show's item", async () => {
    itemFind.mockResolvedValue({ id: "item", liveRoomId: "other", title: "x", surpriseSetItems: SET });
    await expect(getSurpriseSetForHost({ liveRoomId: "room", liveRoomItemId: "item" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
