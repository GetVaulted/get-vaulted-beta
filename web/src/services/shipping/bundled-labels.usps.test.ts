import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  sessionFind: vi.fn(),
  spinsFind: vi.fn(),
  lotsFind: vi.fn(),
  pkgCreate: vi.fn(),
  pkgFindMany: vi.fn(),
  orderUpdate: vi.fn(),
  orderUpdateMany: vi.fn(),
  transaction: vi.fn(),
  uspsSwitch: vi.fn(),
  uspsConfigured: vi.fn(),
  buyUsps: vi.fn(),
  createShipment: vi.fn(),
  charge: vi.fn(),
  ensureFinance: vi.fn(),
  notify: vi.fn(),
  groups: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    liveShippingSession: { findFirst: m.sessionFind },
    liveItemVariantPurchase: { findMany: m.spinsFind },
    liveRoomItem: { findMany: m.lotsFind },
    shipmentPackage: { create: m.pkgCreate, findMany: m.pkgFindMany },
    order: { update: m.orderUpdate, updateMany: m.orderUpdateMany },
    $transaction: m.transaction,
  },
}));
vi.mock("@/lib/notifications", () => ({ createNotification: m.notify }));
vi.mock("@/lib/seller-commerce-event", () => ({ SELLER_COMMERCE_KIND: {}, logSellerCommerceEvent: vi.fn() }));
vi.mock("@/lib/label-purchase-gate", () => ({ assertLabelPurchasesAllowed: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/usps/config", () => ({ isUspsConfigured: () => m.uspsConfigured() }));
vi.mock("@/lib/usps/order-label", async () => {
  const actual = await vi.importActual<typeof import("@/lib/usps/order-label")>("@/lib/usps/order-label");
  return { ...actual, shouldUseUspsLabels: () => m.uspsSwitch(), buyUspsLabelForOrder: (...a: unknown[]) => m.buyUsps(...a) };
});
vi.mock("@/lib/shippo-label-contacts", () => ({
  BUYER_SHIPPO_CONTACT_MISSING: "BUYER_CONTACT_INCOMPLETE",
  SELLER_SHIPPO_CONTACT_MISSING: "SELLER_CONTACT_INCOMPLETE",
  resolveBuyerShippoContact: () => null,
  resolveSellerShippoContact: () => null,
  withShippoContact: (a: object) => a,
}));
vi.mock("@/lib/shippo", () => ({
  isShippoConfigured: () => true,
  shippoCreateShipment: m.createShipment,
  shippoGetTransaction: vi.fn(),
  shippoListRates: vi.fn(),
  shippoPurchaseRate: vi.fn(),
}));
vi.mock("@/lib/shippo-label-references", () => ({
  normalizeUsernameForShippoLabel: (u: string) => u,
  shippoLabelTrackingExtra: () => ({}),
  withShippoParcelLabelTracking: (p: object) => p,
}));
vi.mock("@/services/payments", () => ({ PAYMENT_PAID: "paid" }));
vi.mock("@/services/shipping/live-shipping-pricing", () => ({ LIVE_BUNDLED_SHIPPING_DESTINATION_KEY: "__default__" }));
vi.mock("@/services/shipping/live-shipping-quote", () => ({ buildSessionPackageGroups: (...a: unknown[]) => m.groups(...a) }));
vi.mock("@/lib/unified-shipping-engine", () => ({
  filterShippoRatesUspsUps: (r: unknown[]) => r,
  selectShippoRatesForSellerQuote: (r: unknown[]) => r,
}));
vi.mock("@/services/shipping/shippo-label-refund-status", () => ({ isShippoLabelPurchaseSuccessful: () => true }));
vi.mock("@/lib/seller-shipping-label-state", () => ({
  orderHasUsableShippingLabel: (o: { labelUrl: string | null }) => !!o.labelUrl,
}));
vi.mock("@/services/shipping/label-finance", () => ({ ensureShipmentLabelFinanceRecord: m.ensureFinance }));
vi.mock("@/services/shipping/charge-seller-label-cost", () => ({
  chargeSellerForLabelCost: m.charge,
  markOrderLabelCostReversalFailed: vi.fn(),
}));
vi.mock("@/services/payout/process-payout-tier-events", () => ({ processLabelCreatedPayoutEvaluation: vi.fn() }));

import {
  generateAdditionalBundledLabelForSession,
  generateBundledShippoLabelForSession,
} from "@/services/shipping/bundled-labels";

function order(id: string, extra: Partial<Record<string, unknown>> = {}) {
  return {
    id,
    buyerId: "buyer-1",
    sellerId: "seller-1",
    paymentStatus: "paid",
    fulfillmentStatus: "pending",
    shippoTransactionId: null,
    labelUrl: null,
    shipRecipientName: "Pat Buyer",
    shipAddress: "1 Main",
    shipCity: "Austin",
    shipState: "TX",
    shipZip: "78701",
    shipCountry: "US",
    shippingChargedCents: 499,
    buyer: { email: "", username: "pat" },
    buyerAddress: null,
    listing: { id: `l-${id}`, title: "Spot", shipAlone: false, parcelWeightOz: 4, shippingBaseWeightOz: 4, parcelLengthIn: 6, parcelWidthIn: 4, parcelHeightIn: 1 },
    ...extra,
  };
}

function session(orders: unknown[], over: Partial<Record<string, unknown>> = {}) {
  return {
    id: "sess-1",
    sellerId: "seller-1",
    destinationAddressId: null,
    seller: { email: "", shipFromStreet: "9 Ship", shipFromCity: "Reno", shipFromState: "NV", shipFromZip: "89501", shipFromCountry: "US", shipFromName: "Sel", defaultShipFromAddress: null },
    packages: [],
    orders,
    ...over,
  };
}

const bought = (n: number) => ({
  transactionId: `usps:940${n}`,
  trackingNumber: `940${n}`,
  trackingUrl: `https://tools.usps.com/go/TrackConfirmAction?tLabels=940${n}`,
  labelUrl: `https://shopgetvaulted.com/api/labels/usps/${String(n).repeat(64)}`,
  postageCents: 600 + n,
  carrier: "USPS" as const,
  service: "Ground Advantage" as const,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.uspsSwitch.mockResolvedValue(true);
  m.uspsConfigured.mockReturnValue(true);
  m.orderUpdate.mockImplementation((a: unknown) => a);
  m.transaction.mockResolvedValue([]);
  m.pkgFindMany.mockResolvedValue([]);
  m.pkgCreate.mockResolvedValue({ id: "pk-new" });
  m.notify.mockResolvedValue(undefined);
});

describe("generateBundledShippoLabelForSession with the USPS switch on", () => {
  const groups = [
    { packageIndex: 0, items: [], weightOz: 12, lengthIn: 8, widthIn: 6, heightIn: 3 },
    { packageIndex: 1, items: [], weightOz: 20, lengthIn: 10, widthIn: 8, heightIn: 4 },
  ];

  it("buys every package from USPS, labels all the orders, and never charges the seller", async () => {
    m.sessionFind.mockResolvedValue(session([order("o1"), order("o2")]));
    m.groups.mockResolvedValue({ groups });
    m.buyUsps.mockResolvedValueOnce(bought(1)).mockResolvedValueOnce(bought(2));

    const r = await generateBundledShippoLabelForSession("sess-1", "seller-1");

    expect(m.createShipment).not.toHaveBeenCalled();
    expect(m.charge).not.toHaveBeenCalled();
    expect(m.ensureFinance).not.toHaveBeenCalled();
    expect(m.buyUsps).toHaveBeenCalledTimes(2);
    expect(m.buyUsps.mock.calls[0]![0]).toMatchObject({ purpose: "initial", orderId: "o1", from: { state: "NV" }, to: { state: "TX" } });
    expect(m.buyUsps.mock.calls[1]![0]).toMatchObject({ purpose: "additional_package" });
    expect(m.pkgCreate).toHaveBeenCalledTimes(2);
    expect(m.pkgCreate.mock.calls[0]![0].data).toMatchObject({ shippoTransactionId: "usps:9401", labelCostCents: 0, status: "label_created", shippoShipmentId: null });
    expect(r).toMatchObject({ alreadyExisted: false, shippoTransactionId: "usps:9401", trackingNumber: "9401", carrier: "USPS", service: "Ground Advantage", shippingLabelCostCents: 0 });
    // Every order in the bundle shows the first package's label, with no seller label cost recorded.
    const updates = m.orderUpdate.mock.calls.map((c) => (c[0] as { where: { id: string }; data: Record<string, unknown> }));
    expect(updates.map((u) => u.where.id).sort()).toEqual(["o1", "o2"]);
    for (const u of updates) {
      expect(u.data).toMatchObject({ shippoTransactionId: "usps:9401", labelUrl: bought(1).labelUrl, fulfillmentStatus: "label_created", shippingLabelCostCents: 0 });
    }
  });

  it("needs no phone or email, and refuses cleanly when USPS is not set up", async () => {
    m.uspsConfigured.mockReturnValue(false);
    await expect(generateBundledShippoLabelForSession("sess-1", "seller-1")).rejects.toThrow("USPS_NOT_CONFIGURED");
    expect(m.sessionFind).not.toHaveBeenCalled();
  });

  it("marks the orders as a label error when USPS refuses", async () => {
    m.sessionFind.mockResolvedValue(session([order("o1")]));
    m.groups.mockResolvedValue({ groups: [groups[0]] });
    m.buyUsps.mockRejectedValueOnce(new Error("USPS label purchase failed (400)."));
    await expect(generateBundledShippoLabelForSession("sess-1", "seller-1")).rejects.toThrow("USPS label purchase failed");
    expect(m.orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { fulfillmentStatus: "exception", shippingStatus: "label_error" } }),
    );
  });
});

describe("generateAdditionalBundledLabelForSession with the USPS switch on", () => {
  beforeEach(() => {
    m.sessionFind.mockResolvedValue(
      session([order("o1", { labelUrl: "https://label/1", shippoTransactionId: "usps:9400" }), order("o2"), order("o3")], {
        packages: [{ id: "pk0", packageIndex: 0, shippoTransactionId: "usps:9400" }],
      }),
    );
    m.spinsFind.mockResolvedValue([1, 2, 3].map((i) => ({ fulfillmentOrderId: `o${i}`, liveRoomItemId: "lot-1" })));
    m.lotsFind.mockResolvedValue([{ id: "lot-1", surpriseSetItems: [{ name: "Helmet", quantity: 3 }] }]);
  });

  it("buys one extra USPS package without charging the seller", async () => {
    m.buyUsps.mockResolvedValueOnce(bought(5));
    const r = await generateAdditionalBundledLabelForSession("sess-1", "seller-1", {
      parcel: { weightOz: 80, lengthIn: 14, widthIn: 12, heightIn: 12 },
    });
    expect(m.createShipment).not.toHaveBeenCalled();
    expect(m.charge).not.toHaveBeenCalled();
    expect(m.ensureFinance).not.toHaveBeenCalled();
    expect(m.buyUsps).toHaveBeenCalledWith(expect.objectContaining({ purpose: "additional_package", orderId: "o1" }));
    expect(m.pkgCreate.mock.calls[0]![0].data).toMatchObject({ packageIndex: 1, shippoTransactionId: "usps:9405", labelCostCents: 0, status: "label_created" });
    expect(r).toMatchObject({ packageIndex: 1, packagesBought: 2, maxPackages: 3, shippingLabelCostCents: 0, trackingNumber: "9405", carrier: "USPS" });
    expect(r.warning).toBeUndefined();
    expect(m.notify).toHaveBeenCalledTimes(2);
  });
});
