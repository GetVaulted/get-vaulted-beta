import { beforeEach, describe, expect, it, vi } from "vitest";
import { revealChatLineBuyer } from "../../../shared/reveal-chat-hold";

const purchaseFind = vi.fn();
const purchaseUpdate = vi.fn();
const purchaseUpdateMany = vi.fn();
const purchaseFindMany = vi.fn();
const purchaseCount = vi.fn();
const variantFind = vi.fn();
const variantFindFirst = vi.fn();
const variantUpdate = vi.fn();
const itemFind = vi.fn();
const itemFindMany = vi.fn();
const itemUpdate = vi.fn();
const roomUpdate = vi.fn();
const roomFind = vi.fn();
const messageCreate = vi.fn();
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
      updateMany: (...a: unknown[]) => purchaseUpdateMany(...a),
      findMany: (...a: unknown[]) => purchaseFindMany(...a),
      count: (...a: unknown[]) => purchaseCount(...a),
    },
    liveItemVariant: { findUnique: (...a: unknown[]) => variantFind(...a), findFirst: (...a: unknown[]) => variantFindFirst(...a), update: (...a: unknown[]) => variantUpdate(...a) },
    liveRoomItem: { findUnique: (...a: unknown[]) => itemFind(...a), findMany: (...a: unknown[]) => itemFindMany(...a), update: (...a: unknown[]) => itemUpdate(...a) },
    liveRoom: { update: (...a: unknown[]) => roomUpdate(...a), findUnique: (...a: unknown[]) => roomFind(...a) },
    liveRoomMessage: { create: (...a: unknown[]) => messageCreate(...a) },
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
  emitLiveRoomMessageById: vi.fn().mockResolvedValue(undefined),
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
  listSurpriseDecisions,
  passSurpriseSpin,
  respinSurpriseReveal,
  stashSurpriseSpin,
  tradeSurpriseSpin,
  SurpriseSetToolError,
  takeOutSurpriseReveal,
  updateSurpriseSetRemainingItems,
} from "@/lib/surprise-set-host-tools";

/** `count` is used for "buyers paying now" and for "spins waiting on Stash / Pass / Trade"; tell them apart by the filter. */
function setCounts(paying: number, waiting = 0) {
  purchaseCount.mockImplementation(async (a: { where?: { revealHeldLabels?: unknown } }) =>
    a?.where?.revealHeldLabels ? waiting : paying,
  );
}

/** The chat lines posted in the live room, in order. */
const chatLines = () => messageCreate.mock.calls.map((c) => (c[0] as { data: { body: string } }).data.body);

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
    variantUpdate, itemFind, itemFindMany, itemUpdate, roomUpdate, roomFind, messageCreate, adjustmentCreate, sessionItemFind, sessionItemUpdate, orderFind,
    packageCount, draw, poolCount, applyWeight, notify,
  ].forEach((m) => {
    m.mockReset();
  });
  itemFind.mockResolvedValue({ id: "item", liveRoomId: "room", title: "Surprise set", salesFormat: "player_selection", surpriseSetItems: SET });
  orderFind.mockResolvedValue({ shippoTransactionId: null, labelUrl: null, fulfillmentStatus: null });
  sessionItemFind.mockResolvedValue(null);
  purchaseFindMany.mockResolvedValue([]);
  setCounts(0);
  purchaseUpdateMany.mockResolvedValue({ count: 1 });
  variantFind.mockResolvedValue({ quantityInitial: 7, quantityRemaining: 0, status: "sold_out", quantityRemaining0: 0 });
  adjustmentCreate.mockResolvedValue({});
  roomUpdate.mockResolvedValue({});
  roomFind.mockResolvedValue({ sellerId: "seller" });
  messageCreate.mockResolvedValue({ id: "m1" });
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
    expect(chatLines()).toEqual(["Chase went back in the set for @kim"]);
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
    expect(chatLines()).toEqual(["@kim got Pack on a re-spin (gave back Chase)"]);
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
    setCounts(0);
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
    setCounts(3);
    await expect(
      updateSurpriseSetRemainingItems({
        liveRoomId: "room", liveRoomItemId: "item", actorUserId: "host",
        rawItems: [{ name: "Chase", quantity: 1, msrpUsd: 100 }, { name: "Pack", quantity: 2, msrpUsd: 8 }],
      }),
    ).rejects.toMatchObject({ code: "INVALID_ITEMS", status: 409 });
    expect(itemUpdate).not.toHaveBeenCalled();
  });
});

describe("getSurpriseSetForHost", () => {
  it("returns the full set with how many of each item were drawn, and never leaves the host", async () => {
    variantFindFirst.mockResolvedValue({ priceUsd: 8 });
    purchaseFindMany.mockResolvedValue([{ revealedLabel: "Chase (1 of 3)" }, { revealedLabel: "Pack (2 of 4)" }, { revealedLabel: "Pack (3 of 4)" }]);
    setCounts(1);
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

describe("the Stash / Pass / Trade prompt", () => {
  const open = (over: Record<string, unknown> = {}) => paid({ revealDecidedAt: null, revealHeldLabels: [], ...over });
  const decided = (over: Record<string, unknown> = {}) => paid({ revealDecidedAt: new Date(), revealHeldLabels: [], ...over });

  describe("stashSurpriseSpin", () => {
    it("keeps the latest result and closes the prompt", async () => {
      purchaseFind.mockResolvedValue(open());
      const r = await stashSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" });
      expect(r).toMatchObject({ label: "Chase (2 of 3)", returnedLabels: [] });
      expect(purchaseUpdateMany).toHaveBeenCalledWith({
        where: { id: "p1", revealedLabel: "Chase (2 of 3)", revealDecidedAt: null },
        data: expect.objectContaining({ revealedLabel: "Chase (2 of 3)", revealHeldLabels: [], revealDecidedAt: expect.any(Date) }),
      });
      expect(notify).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: "b1", body: expect.stringContaining("keeping") }));
      expect(chatLines()).toEqual(["@kim got to keep Chase"]);
      expect(messageCreate).toHaveBeenCalledWith({
        data: { liveRoomId: "room", senderId: "seller", body: "@kim got to keep Chase", messageType: "system" },
        select: { id: true },
      });
    });

    it("can go back to a result the spin landed on earlier and sends the rest back to the set", async () => {
      purchaseFind.mockResolvedValue(open({ revealedLabel: "Pack (1 of 4)", revealHeldLabels: ["Chase (2 of 3)"] }));
      const r = await stashSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host", label: "chase (2 of 3)" });
      expect(r).toMatchObject({ label: "Chase (2 of 3)", returnedLabels: ["Pack (1 of 4)"] });
      expect(purchaseUpdateMany.mock.calls[0]![0].data).toMatchObject({ revealedLabel: "Chase (2 of 3)", revealHeldLabels: [] });
      expect(applyWeight).toHaveBeenCalledWith(expect.objectContaining({ revealedLabel: "Chase (2 of 3)" }));
      expect(chatLines()).toEqual(["@kim got to keep Chase (picked from Chase, Pack)"]);
      expect(notify).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: "b1", body: expect.stringContaining("Chase") }));
    });

    it("only keeps a result this spin actually landed on, and only while the prompt is open", async () => {
      purchaseFind.mockResolvedValue(open());
      await expect(stashSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host", label: "Pack (4 of 4)" })).rejects.toMatchObject({ code: "NOT_HELD" });
      purchaseFind.mockResolvedValue(decided());
      await expect(stashSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "NOT_PENDING" });
      purchaseFind.mockResolvedValue(open());
      purchaseUpdateMany.mockResolvedValue({ count: 0 });
      await expect(stashSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "NOT_PENDING" });
    });

    it("will not switch to a different result once a label exists", async () => {
      purchaseFind.mockResolvedValue(open({ revealedLabel: "Pack (1 of 4)", revealHeldLabels: ["Chase (2 of 3)"] }));
      orderFind.mockResolvedValue({ shippoTransactionId: "usps:9400", labelUrl: "https://x/label", fulfillmentStatus: "label_created" });
      await expect(stashSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host", label: "Chase (2 of 3)" })).rejects.toMatchObject({ code: "LABEL_EXISTS" });
      expect(purchaseUpdateMany).not.toHaveBeenCalled();
    });
  });

  describe("passSurpriseSpin", () => {
    it("holds the result aside (not back in the pool) and draws a new one", async () => {
      purchaseFind.mockResolvedValue(open());
      poolCount.mockResolvedValue(5);
      draw.mockResolvedValue({ label: "Pack (1 of 4)", abbr: "PK" });
      const r = await passSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" });
      expect(r).toMatchObject({ passedLabel: "Chase (2 of 3)", label: "Pack (1 of 4)", heldLabels: ["Chase (2 of 3)"] });
      expect(purchaseUpdateMany).toHaveBeenCalledWith({
        where: { id: "p1", revealedLabel: "Chase (2 of 3)", revealDecidedAt: null },
        data: { revealedLabel: null, revealedAbbr: null, revealHeldLabels: ["Chase (2 of 3)"] },
      });
      expect(draw).toHaveBeenCalledWith(expect.objectContaining({ purchaseId: "p1", respinNumber: 1 }));
      expect(purchaseUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { revealRespinCount: 1 } });
      expect(variantUpdate).not.toHaveBeenCalled();
      // the whole room can see what the spin got
      expect(chatLines()).toEqual(["@kim got Pack on the next spin (passed on Chase)"]);
      // the buyer is told, never spun again silently
      expect(notify).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ userId: "b1", title: expect.stringContaining("spinning again"), body: expect.stringMatching(/Chase.*Pack/) }),
      );
    });

    it("keeps every earlier result when the seller passes again", async () => {
      purchaseFind.mockResolvedValue(open({ revealedLabel: "Pack (1 of 4)", revealHeldLabels: ["Chase (2 of 3)"], revealRespinCount: 1 }));
      poolCount.mockResolvedValue(4);
      draw.mockResolvedValue({ label: "Pack (2 of 4)", abbr: "PK" });
      await passSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" });
      expect(purchaseUpdateMany.mock.calls[0]![0].data.revealHeldLabels).toEqual(["Chase (2 of 3)", "Pack (1 of 4)"]);
      expect(draw).toHaveBeenCalledWith(expect.objectContaining({ respinNumber: 2 }));
      expect(chatLines()).toEqual(["@kim got Pack on the next spin (passed on Chase, Pack)"]);
    });

    it("words every result line so the reveal animation is not spoiled in chat", async () => {
      purchaseFind.mockResolvedValue(open());
      poolCount.mockResolvedValue(5);
      draw.mockResolvedValue({ label: "Pack (1 of 4)", abbr: "PK" });
      await passSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" });
      // clients hold "@buyer got …" lines until that buyer's reveal has finished playing
      expect(revealChatLineBuyer(chatLines()[0])).toBe("kim");
    });

    it("still passes when the chat post fails", async () => {
      purchaseFind.mockResolvedValue(open());
      poolCount.mockResolvedValue(5);
      draw.mockResolvedValue({ label: "Pack (1 of 4)", abbr: "PK" });
      messageCreate.mockRejectedValue(new Error("chat down"));
      await expect(passSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).resolves.toMatchObject({ label: "Pack (1 of 4)" });
    });

    it("says so when no other unit is left, and puts the result back if the draw fails", async () => {
      purchaseFind.mockResolvedValue(open());
      poolCount.mockResolvedValue(0);
      await expect(passSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "POOL_EMPTY" });
      expect(purchaseUpdateMany).not.toHaveBeenCalled();

      poolCount.mockResolvedValue(2);
      draw.mockResolvedValue(null);
      await expect(passSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "DRAW_FAILED" });
      expect(purchaseUpdateMany).toHaveBeenLastCalledWith({
        where: { id: "p1" },
        data: expect.objectContaining({ revealedLabel: "Chase (2 of 3)", revealHeldLabels: [] }),
      });
    });

    it("caps how many results one spin can pile up", async () => {
      const heldNine = Array.from({ length: 9 }, (_, i) => `Pack (${i + 1} of 4)`);
      purchaseFind.mockResolvedValue(open({ revealHeldLabels: heldNine }));
      await expect(passSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "TOO_MANY_SPINS" });
    });
  });

  describe("tradeSurpriseSpin", () => {
    const other = (over: Record<string, unknown> = {}) =>
      decided({ id: "p0", revealedLabel: "Pack (3 of 4)", fulfillmentOrderId: "o0", ...over });

    beforeEach(() => {
      purchaseFind.mockImplementation(async ({ where }: { where: { id: string } }) =>
        where.id === "p1" ? open({ revealHeldLabels: ["Pack (1 of 4)"] }) : other(),
      );
      poolCount.mockResolvedValue(3);
      draw.mockResolvedValue({ label: "Chase (1 of 3)", abbr: "CH" });
      variantFind.mockResolvedValue({ quantityInitial: 7, quantityRemaining: 1, status: "available" });
    });

    it("hands back the waiting result plus one stashed item for one new spin", async () => {
      const r = await tradeSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", otherPurchaseId: "p0", actorUserId: "host" });
      expect(r).toMatchObject({ label: "Chase (1 of 3)", handedBack: ["Chase (2 of 3)", "Pack (1 of 4)", "Pack (3 of 4)"] });
      // the stashed spin ends up empty (like a take out) and its unit is open again
      expect(purchaseUpdateMany).toHaveBeenCalledWith({
        where: { id: "p0", revealedLabel: "Pack (3 of 4)" },
        data: expect.objectContaining({ revealedLabel: null, revealReturnedLabel: "Pack (3 of 4)" }),
      });
      expect(variantUpdate).toHaveBeenCalledWith({ where: { id: "var" }, data: { quantityRemaining: 2, status: "available" } });
      // the waiting spin is cleared, then redrawn without landing on either item it just gave back
      expect(purchaseUpdateMany).toHaveBeenCalledWith({
        where: { id: "p1", revealedLabel: "Chase (2 of 3)", revealDecidedAt: null },
        data: { revealedLabel: null, revealedAbbr: null, revealHeldLabels: [] },
      });
      expect(draw).toHaveBeenCalledWith(
        expect.objectContaining({ purchaseId: "p1", excludeLabels: ["Chase (2 of 3)", "Pack (1 of 4)", "Pack (3 of 4)"] }),
      );
      expect(notify).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: "b1", body: expect.stringContaining("new result") }));
      expect(chatLines()).toEqual(["@kim got Chase on a trade (handed back Chase + Pack)"]);
    });

    it("only trades items this buyer already stashed from this same set", async () => {
      purchaseFind.mockImplementation(async ({ where }: { where: { id: string } }) =>
        where.id === "p1" ? open() : other({ buyerId: "someone-else" }),
      );
      await expect(tradeSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", otherPurchaseId: "p0", actorUserId: "host" })).rejects.toMatchObject({ code: "BAD_TRADE" });
      purchaseFind.mockImplementation(async ({ where }: { where: { id: string } }) =>
        where.id === "p1" ? open() : other({ liveRoomItemId: "another-item" }),
      );
      await expect(tradeSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", otherPurchaseId: "p0", actorUserId: "host" })).rejects.toMatchObject({ code: "BAD_TRADE" });
      purchaseFind.mockImplementation(async ({ where }: { where: { id: string } }) =>
        where.id === "p1" ? open() : other({ revealDecidedAt: null }),
      );
      await expect(tradeSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", otherPurchaseId: "p0", actorUserId: "host" })).rejects.toMatchObject({ code: "BAD_TRADE" });
      await expect(tradeSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", otherPurchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "BAD_TRADE" });
      expect(draw).not.toHaveBeenCalled();
    });

    it("is refused once either order has a label, or when no other unit is left", async () => {
      orderFind.mockResolvedValue({ shippoTransactionId: "usps:1", labelUrl: "https://x", fulfillmentStatus: "label_created" });
      await expect(tradeSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", otherPurchaseId: "p0", actorUserId: "host" })).rejects.toMatchObject({ code: "LABEL_EXISTS" });
      orderFind.mockResolvedValue({ shippoTransactionId: null, labelUrl: null, fulfillmentStatus: null });
      poolCount.mockResolvedValue(0);
      await expect(tradeSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", otherPurchaseId: "p0", actorUserId: "host" })).rejects.toMatchObject({ code: "POOL_EMPTY" });
      expect(purchaseUpdateMany).not.toHaveBeenCalled();
    });

    it("puts everything back as it was if the new draw fails", async () => {
      draw.mockResolvedValue(null);
      await expect(tradeSurpriseSpin({ liveRoomId: "room", purchaseId: "p1", otherPurchaseId: "p0", actorUserId: "host" })).rejects.toMatchObject({ code: "DRAW_FAILED" });
      expect(purchaseUpdateMany).toHaveBeenCalledWith({
        where: { id: "p0" },
        data: expect.objectContaining({ revealedLabel: "Pack (3 of 4)", revealReturnedAt: null }),
      });
      expect(purchaseUpdateMany).toHaveBeenCalledWith({
        where: { id: "p1" },
        data: expect.objectContaining({ revealedLabel: "Chase (2 of 3)", revealHeldLabels: ["Pack (1 of 4)"] }),
      });
    });
  });

  describe("the older tools wait for the prompt", () => {
    it("take out and spin again are refused while the prompt is open", async () => {
      purchaseFind.mockResolvedValue(open());
      await expect(takeOutSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "PENDING_DECISION" });
      await expect(respinSurpriseReveal({ liveRoomId: "room", purchaseId: "p1", actorUserId: "host" })).rejects.toMatchObject({ code: "PENDING_DECISION" });
    });

    it("editing the set is refused while a spin holds results aside", async () => {
      variantFindFirst.mockResolvedValue({ id: "var", priceUsd: 8, quantityInitial: 7, quantityRemaining: 5, status: "available" });
      setCounts(0, 1);
      await expect(
        updateSurpriseSetRemainingItems({
          liveRoomId: "room", liveRoomItemId: "item", actorUserId: "host",
          rawItems: [{ name: "Chase", quantity: 3, msrpUsd: 100 }, { name: "Pack", quantity: 4, msrpUsd: 8 }],
        }),
      ).rejects.toMatchObject({ code: "DECISIONS_OPEN" });
    });
  });

  describe("listSurpriseDecisions", () => {
    it("lists open spins with earlier results and what the buyer can trade", async () => {
      itemFindMany.mockResolvedValue([
        { id: "item", title: "Surprise set", surpriseSetItems: SET },
        { id: "team", title: "Team break", surpriseSetItems: null },
      ]);
      purchaseFindMany
        .mockResolvedValueOnce([
          { id: "p1", liveRoomItemId: "item", buyerId: "b1", revealedLabel: "Pack (1 of 4)", revealHeldLabels: ["Chase (2 of 3)"], buyer: { username: "kim" } },
        ])
        .mockResolvedValueOnce([
          { id: "p0", liveRoomItemId: "item", buyerId: "b1", revealedLabel: "Pack (3 of 4)" },
          { id: "px", liveRoomItemId: "item", buyerId: "b2", revealedLabel: "Pack (2 of 4)" },
        ]);
      const list = await listSurpriseDecisions("room");
      expect(list).toEqual([
        {
          purchaseId: "p1",
          liveRoomItemId: "item",
          itemTitle: "Surprise set",
          buyerUsername: "kim",
          current: { label: "Pack (1 of 4)", name: "Pack" },
          earlier: [{ label: "Chase (2 of 3)", name: "Chase" }],
          tradeOptions: [{ purchaseId: "p0", label: "Pack (3 of 4)", name: "Pack" }],
        },
      ]);
      expect(purchaseFindMany.mock.calls[0]![0].where).toMatchObject({ revealDecidedAt: null, paymentStatus: "paid", liveRoomItemId: { in: ["item"] } });
    });

    it("does no more work when the show has no Surprise Set or nothing is waiting", async () => {
      itemFindMany.mockResolvedValue([{ id: "team", title: "Team break", surpriseSetItems: null }]);
      expect(await listSurpriseDecisions("room")).toEqual([]);
      expect(purchaseFindMany).not.toHaveBeenCalled();
      itemFindMany.mockResolvedValue([{ id: "item", title: "Surprise set", surpriseSetItems: SET }]);
      purchaseFindMany.mockResolvedValue([]);
      expect(await listSurpriseDecisions("room")).toEqual([]);
      expect(purchaseFindMany).toHaveBeenCalledTimes(1);
    });
  });
});
