import { describe, expect, it } from "vitest";
import { liveShowShippingSettingsDirty } from "@/lib/live-show-shipping-terms";

const saved = {
  shippingMode: "capped" as const,
  shippingCapCents: 999,
  defaultShippingProfileId: null,
  defaultSellerShippingProfileId: "prof_1",
  carrierPreference: "best_rate",
  bundleEligiblePurchases: true,
  sellerPaysOverCap: true,
};

describe("liveShowShippingSettingsDirty", () => {
  it("is false when the form matches what is saved", () => {
    expect(
      liveShowShippingSettingsDirty(saved, { ...saved, defaultShippingProfileId: "" }),
    ).toBe(false);
  });

  it("is true once Free shipping is picked but not saved", () => {
    expect(
      liveShowShippingSettingsDirty(saved, {
        ...saved,
        shippingMode: "free",
        shippingCapCents: null,
        defaultShippingProfileId: "",
      }),
    ).toBe(true);
  });

  it("ignores the cap amount when the mode is not capped", () => {
    const free = { ...saved, shippingMode: "free" as const, shippingCapCents: null };
    expect(liveShowShippingSettingsDirty(free, { ...free, shippingCapCents: 500, defaultShippingProfileId: "" })).toBe(false);
  });

  it("notices a changed cap, profile, carrier or bundle setting", () => {
    expect(liveShowShippingSettingsDirty(saved, { ...saved, shippingCapCents: 1500, defaultShippingProfileId: "" })).toBe(true);
    expect(liveShowShippingSettingsDirty(saved, { ...saved, defaultSellerShippingProfileId: "prof_2", defaultShippingProfileId: "" })).toBe(true);
    expect(liveShowShippingSettingsDirty(saved, { ...saved, carrierPreference: "usps", defaultShippingProfileId: "" })).toBe(true);
    expect(liveShowShippingSettingsDirty(saved, { ...saved, bundleEligiblePurchases: false, defaultShippingProfileId: "" })).toBe(true);
  });
});
