import { describe, expect, it } from "vitest";
import {
  effectiveSellerPayoutProcessor,
  isSellerPayoutRailReady,
  normalizePayPalPayoutEmail,
  sellerUsesPayPalPayout,
} from "@/lib/seller-payout-rail";

describe("seller-payout-rail", () => {
  it("defaults effective processor to STRIPE when PayPal flag is off", () => {
    const prev = process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    process.env.PAYPAL_SELLER_PAYOUTS_ENABLED = "false";
    expect(
      effectiveSellerPayoutProcessor({ preferredSellerPayoutProcessor: "PAYPAL" }),
    ).toBe("STRIPE");
    process.env.PAYPAL_SELLER_PAYOUTS_ENABLED = prev;
  });

  it("enables PayPal rail when credentials exist and selection is switched on", async () => {
    const prev = process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    const prevSel = process.env.PAYPAL_SELLER_SELECTION_ENABLED;
    const id = process.env.PAYPAL_CLIENT_ID;
    const secret = process.env.PAYPAL_CLIENT_SECRET;
    delete process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    process.env.PAYPAL_SELLER_SELECTION_ENABLED = "true";
    process.env.PAYPAL_CLIENT_ID = "id";
    process.env.PAYPAL_CLIENT_SECRET = "secret";
    const { isPayPalSellerPayoutsEnabled, isPayPalSellerSelectionEnabled } = await import("@/lib/paypal");
    expect(isPayPalSellerPayoutsEnabled()).toBe(true);
    expect(isPayPalSellerSelectionEnabled()).toBe(true);
    expect(
      effectiveSellerPayoutProcessor({ preferredSellerPayoutProcessor: "PAYPAL" }),
    ).toBe("PAYPAL");
    if (prev === undefined) delete process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    else process.env.PAYPAL_SELLER_PAYOUTS_ENABLED = prev;
    if (prevSel === undefined) delete process.env.PAYPAL_SELLER_SELECTION_ENABLED;
    else process.env.PAYPAL_SELLER_SELECTION_ENABLED = prevSel;
    process.env.PAYPAL_CLIENT_ID = id;
    process.env.PAYPAL_CLIENT_SECRET = secret;
  });

  it("PayPal is 'coming soon' by default: new sales use Stripe but PayPal payouts stay available", async () => {
    const prev = process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    const prevSel = process.env.PAYPAL_SELLER_SELECTION_ENABLED;
    const id = process.env.PAYPAL_CLIENT_ID;
    const secret = process.env.PAYPAL_CLIENT_SECRET;
    delete process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    delete process.env.PAYPAL_SELLER_SELECTION_ENABLED;
    const prevStripeKey = process.env.STRIPE_SECRET_KEY;
    process.env.STRIPE_SECRET_KEY = "sk_test_1234567890";
    process.env.PAYPAL_CLIENT_ID = "id";
    process.env.PAYPAL_CLIENT_SECRET = "secret";
    const { isPayPalSellerPayoutsEnabled, isPayPalSellerSelectionEnabled } = await import("@/lib/paypal");
    // Existing PayPal-tagged orders can still be paid out...
    expect(isPayPalSellerPayoutsEnabled()).toBe(true);
    // ...but nobody can be routed to PayPal for new sales.
    expect(isPayPalSellerSelectionEnabled()).toBe(false);
    expect(
      effectiveSellerPayoutProcessor({ preferredSellerPayoutProcessor: "PAYPAL" }),
    ).toBe("STRIPE");
    expect(sellerUsesPayPalPayout({ preferredSellerPayoutProcessor: "PAYPAL" })).toBe(false);
    // A seller who only had PayPal set up now needs Stripe.
    expect(
      isSellerPayoutRailReady({
        preferredSellerPayoutProcessor: "PAYPAL",
        stripeAccountId: null,
        stripeOnboardingComplete: false,
        paypalPayoutEmail: "seller@example.com",
        paypalPayoutVerifiedAt: new Date(),
      }),
    ).toBe(false);
    if (prevStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prevStripeKey;
    if (prev === undefined) delete process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    else process.env.PAYPAL_SELLER_PAYOUTS_ENABLED = prev;
    if (prevSel === undefined) delete process.env.PAYPAL_SELLER_SELECTION_ENABLED;
    else process.env.PAYPAL_SELLER_SELECTION_ENABLED = prevSel;
    process.env.PAYPAL_CLIENT_ID = id;
    process.env.PAYPAL_CLIENT_SECRET = secret;
  });

  it("selection stays off when the payout rail itself is forced off", async () => {
    const prev = process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    const prevSel = process.env.PAYPAL_SELLER_SELECTION_ENABLED;
    process.env.PAYPAL_SELLER_PAYOUTS_ENABLED = "false";
    process.env.PAYPAL_SELLER_SELECTION_ENABLED = "true";
    const { isPayPalSellerSelectionEnabled } = await import("@/lib/paypal");
    expect(isPayPalSellerSelectionEnabled()).toBe(false);
    if (prev === undefined) delete process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    else process.env.PAYPAL_SELLER_PAYOUTS_ENABLED = prev;
    if (prevSel === undefined) delete process.env.PAYPAL_SELLER_SELECTION_ENABLED;
    else process.env.PAYPAL_SELLER_SELECTION_ENABLED = prevSel;
  });

  it("treats PayPal preference as ready only with verified email", () => {
    const prev = process.env.PAYPAL_SELLER_PAYOUTS_ENABLED;
    const id = process.env.PAYPAL_CLIENT_ID;
    const secret = process.env.PAYPAL_CLIENT_SECRET;
    const prevSel = process.env.PAYPAL_SELLER_SELECTION_ENABLED;
    process.env.PAYPAL_SELLER_PAYOUTS_ENABLED = "true";
    process.env.PAYPAL_SELLER_SELECTION_ENABLED = "true";
    process.env.PAYPAL_CLIENT_ID = "id";
    process.env.PAYPAL_CLIENT_SECRET = "secret";

    expect(
      sellerUsesPayPalPayout({ preferredSellerPayoutProcessor: "PAYPAL" }),
    ).toBe(true);
    expect(
      isSellerPayoutRailReady({
        preferredSellerPayoutProcessor: "PAYPAL",
        stripeAccountId: null,
        stripeOnboardingComplete: false,
        paypalPayoutEmail: "seller@example.com",
        paypalPayoutVerifiedAt: new Date(),
      }),
    ).toBe(true);
    expect(
      isSellerPayoutRailReady({
        preferredSellerPayoutProcessor: "PAYPAL",
        stripeAccountId: null,
        stripeOnboardingComplete: false,
        paypalPayoutEmail: "seller@example.com",
        paypalPayoutVerifiedAt: null,
      }),
    ).toBe(false);

    process.env.PAYPAL_SELLER_PAYOUTS_ENABLED = prev;
    if (prevSel === undefined) delete process.env.PAYPAL_SELLER_SELECTION_ENABLED;
    else process.env.PAYPAL_SELLER_SELECTION_ENABLED = prevSel;
    process.env.PAYPAL_CLIENT_ID = id;
    process.env.PAYPAL_CLIENT_SECRET = secret;
  });

  it("normalizes PayPal emails", () => {
    expect(normalizePayPalPayoutEmail("  Seller@Example.COM ")).toBe("seller@example.com");
    expect(normalizePayPalPayoutEmail("not-an-email")).toBeNull();
  });
});
