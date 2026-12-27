import { beforeEach, describe, expect, it, vi } from "vitest";

const orderFindUnique = vi.fn();
const orderUpdate = vi.fn();
const buyUsps = vi.fn();
const uspsSwitch = vi.fn();
const uspsConfigured = vi.fn();
const chargeSeller = vi.fn();
const shippoCreateShipment = vi.fn();
const notify = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: { order: { findUnique: (...a: unknown[]) => orderFindUnique(...a), update: (...a: unknown[]) => orderUpdate(...a) } },
}));
vi.mock("@/lib/notifications", () => ({ createNotification: (...a: unknown[]) => notify(...a) }));
vi.mock("@/lib/order-lifecycle-email", () => ({ scheduleOrderLifecycleEmail: vi.fn() }));
vi.mock("@/lib/marketplace/ecosystem-sync", () => ({ emitOrderLifecycleSync: vi.fn() }));
vi.mock("@/lib/seller-commerce-event", () => ({
  SELLER_COMMERCE_KIND: { fulfillmentLabelCreated: "a", fulfillmentException: "b" },
  logSellerCommerceEvent: vi.fn(),
}));
vi.mock("@/lib/label-purchase-gate", () => ({ assertLabelPurchasesAllowed: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/shippo", () => ({
  isShippoConfigured: () => true,
  shippoCreateShipment: (...a: unknown[]) => shippoCreateShipment(...a),
  shippoListRates: vi.fn(),
  shippoPurchaseRate: vi.fn(),
}));
vi.mock("@/lib/usps/config", () => ({ isUspsConfigured: () => uspsConfigured() }));
vi.mock("@/lib/usps/order-label", async () => {
  const actual = await vi.importActual<typeof import("@/lib/usps/order-label")>("@/lib/usps/order-label");
  return {
    ...actual,
    shouldUseUspsLabels: () => uspsSwitch(),
    buyUspsLabelForOrder: (...a: unknown[]) => buyUsps(...a),
  };
});
vi.mock("@/services/shipping/charge-seller-label-cost", () => ({
  chargeSellerForLabelCost: (...a: unknown[]) => chargeSeller(...a),
  markOrderLabelCostReversalFailed: vi.fn(),
}));
vi.mock("@/services/payout/process-payout-tier-events", () => ({ processLabelCreatedPayoutEvaluation: vi.fn() }));

import { fulfillOrderShippingAfterPayment } from "@/services/shipping";

function order(over: Record<string, unknown> = {}) {
  return {
    id: "ord_1",
    sellerId: "seller_1",
    buyerId: "buyer_1",
    listingId: "lst_1",
    status: "paid",
    paymentStatus: "paid",
    fulfillmentStatus: "pending",
    shippoTransactionId: null,
    labelUrl: null,
    carrier: null,
    service: null,
    shipRecipientName: "Pat Buyer",
    shipAddress: "9 Oak Ave",
    shipCity: "Reno",
    shipState: "NV",
    shipZip: "89501",
    shipCountry: "US",
    shippingPriceUsd: 4.99,
    shippingChargedCents: 499,
    listing: {
      id: "lst_1",
      title: "Card",
      parcelWeightOz: 5,
      parcelLengthIn: 7,
      parcelWidthIn: 5,
      parcelHeightIn: 1,
      shippingCategory: "slab",
      platformShippingProfile: null,
    },
    seller: {
      email: "s@example.com",
      shipFromStreet: "1 Main St",
      shipFromCity: "Austin",
      shipFromState: "TX",
      shipFromZip: "78701",
      shipFromCountry: "US",
      shipFromName: "Jo Seller",
      defaultShipFromAddress: null,
    },
    buyer: { email: "b@example.com", username: "patbuyer" },
    buyerAddress: null,
    sellerShipFromAddress: null,
    ...over,
  };
}

beforeEach(() => {
  [orderFindUnique, orderUpdate, buyUsps, uspsSwitch, uspsConfigured, chargeSeller, shippoCreateShipment, notify].forEach((m) => {
    m.mockReset();
  });
  uspsConfigured.mockReturnValue(true);
  orderUpdate.mockResolvedValue({});
  notify.mockResolvedValue(undefined);
});

describe("fulfillOrderShippingAfterPayment with the USPS switch on", () => {
  it("buys the label from USPS, saves it on the order, and never claws anything back from the seller", async () => {
    uspsSwitch.mockResolvedValue(true);
    orderFindUnique.mockResolvedValueOnce(order());
    buyUsps.mockResolvedValueOnce({
      transactionId: "usps:9400",
      trackingNumber: "9400",
      trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400",
      labelUrl: "https://shopgetvaulted.com/api/labels/usps/" + "c".repeat(64),
      postageCents: 612,
      carrier: "USPS",
      service: "Ground Advantage",
    });

    await fulfillOrderShippingAfterPayment("ord_1");

    expect(shippoCreateShipment).not.toHaveBeenCalled();
    expect(chargeSeller).not.toHaveBeenCalled();
    expect(buyUsps).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "ord_1",
        purpose: "initial",
        from: expect.objectContaining({ street: "1 Main St", state: "TX" }),
        to: expect.objectContaining({ name: "Pat Buyer", state: "NV" }),
        parcel: expect.objectContaining({ weightOz: expect.any(Number) }),
      }),
    );
    const data = orderUpdate.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data).find((d) => d.labelUrl);
    expect(data).toMatchObject({
      shippoTransactionId: "usps:9400",
      carrier: "USPS",
      service: "Ground Advantage",
      trackingNumber: "9400",
      fulfillmentStatus: "label_created",
    });
    // The payout waits until a seller's label cost is clawed back, so a USPS label must not record one.
    expect(data).not.toHaveProperty("shippingLabelCostCents");
  });

  it("does not need a phone or email on either address", async () => {
    uspsSwitch.mockResolvedValue(true);
    orderFindUnique.mockResolvedValueOnce(order({ seller: { ...order().seller, email: "" }, buyer: { email: "", username: "x" } }));
    buyUsps.mockResolvedValueOnce({
      transactionId: "usps:1",
      trackingNumber: "1",
      trackingUrl: "u",
      labelUrl: "l",
      postageCents: 500,
      carrier: "USPS",
      service: "Ground Advantage",
    });
    await expect(fulfillOrderShippingAfterPayment("ord_1")).resolves.toBeUndefined();
  });

  it("refuses with a clear error when USPS is not set up yet", async () => {
    uspsSwitch.mockResolvedValue(true);
    uspsConfigured.mockReturnValue(false);
    await expect(fulfillOrderShippingAfterPayment("ord_1")).rejects.toThrow("USPS_NOT_CONFIGURED");
    expect(buyUsps).not.toHaveBeenCalled();
  });

  it("marks the order as a label error and rethrows when USPS refuses", async () => {
    uspsSwitch.mockResolvedValue(true);
    orderFindUnique.mockResolvedValueOnce(order());
    buyUsps.mockRejectedValueOnce(new Error("USPS label purchase failed (400)."));
    await expect(fulfillOrderShippingAfterPayment("ord_1")).rejects.toThrow("USPS label purchase failed");
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { fulfillmentStatus: "exception", shippingStatus: "label_error" } }),
    );
  });
});

describe("fulfillOrderShippingAfterPayment with the USPS switch off", () => {
  it("still uses Shippo and never calls USPS", async () => {
    uspsSwitch.mockResolvedValue(false);
    orderFindUnique.mockResolvedValueOnce(order());
    shippoCreateShipment.mockRejectedValueOnce(new Error("shippo path reached"));
    await expect(fulfillOrderShippingAfterPayment("ord_1")).rejects.toThrow();
    expect(buyUsps).not.toHaveBeenCalled();
  });
});
