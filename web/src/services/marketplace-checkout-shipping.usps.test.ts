import { beforeEach, describe, expect, it, vi } from "vitest";

const listingFind = vi.fn();
const uspsSwitch = vi.fn();
const uspsConfigured = vi.fn();
const quote = vi.fn();
const shippoCreate = vi.fn();

vi.mock("@/lib/prisma", () => ({ prisma: { listing: { findUnique: (...a: unknown[]) => listingFind(...a) } } }));
vi.mock("@/lib/usps/config", () => ({ isUspsConfigured: () => uspsConfigured() }));
vi.mock("@/lib/usps/order-label", async () => {
  const actual = await vi.importActual<typeof import("@/lib/usps/order-label")>("@/lib/usps/order-label");
  return { ...actual, shouldUseUspsLabels: () => uspsSwitch() };
});
vi.mock("@/lib/usps/quote", async () => {
  const actual = await vi.importActual<typeof import("@/lib/usps/quote")>("@/lib/usps/quote");
  return { ...actual, quoteUspsGroundCents: (...a: unknown[]) => quote(...a) };
});
vi.mock("@/lib/shippo", () => ({
  isShippoConfigured: () => true,
  shippoCreateShipment: (...a: unknown[]) => shippoCreate(...a),
  shippoListRates: vi.fn().mockResolvedValue({ results: [] }),
}));
vi.mock("@/lib/listing-publish", () => ({ hasCompleteParcel: () => true }));
vi.mock("@/lib/marketplace-parcel-defaults", () => ({
  resolveMarketplaceQuoteParcel: () => ({ weight: "5", mass_unit: "oz", length: "7", width: "5", height: "1", distance_unit: "in" }),
}));

import { fetchMarketplaceCheckoutShippingRates, resolveMarketplaceCheckoutShipping } from "@/services/marketplace-checkout-shipping";

const listing = {
  id: "lst_1",
  shippingPriceUsd: 0,
  marketplaceShippingOfferScope: "all",
  marketplaceAllowedRateKeys: [],
  marketplaceAllowedCarriers: [],
  shipFromAddress: null,
  platformShippingProfile: null,
  seller: { shipFromName: "Sel", shipFromStreet: "9 Ship", shipFromCity: "Reno", shipFromState: "NV", shipFromZip: "89501", shipFromCountry: "US" },
};
const shipTo = { shipRecipientName: "Pat", shipAddress: "1 Main", shipCity: "Austin", shipState: "TX", shipZip: "78701", shipCountry: "US" };

beforeEach(() => {
  [listingFind, uspsSwitch, uspsConfigured, quote, shippoCreate].forEach((m) => {
    m.mockReset();
  });
  listingFind.mockResolvedValue(listing);
  uspsConfigured.mockReturnValue(true);
});

describe("marketplace checkout rates with the USPS switch on", () => {
  it("offers the USPS Ground Advantage price and never calls Shippo", async () => {
    uspsSwitch.mockResolvedValue(true);
    quote.mockResolvedValueOnce(487);
    const r = await fetchMarketplaceCheckoutShippingRates({ listingId: "lst_1", shipTo });
    expect(shippoCreate).not.toHaveBeenCalled();
    expect(quote).toHaveBeenCalledWith(expect.objectContaining({ fromZip: "89501", toZip: "78701", weightOz: 5 }));
    expect(r.rates).toHaveLength(1);
    expect(r.rates[0]).toMatchObject({ carrier: "USPS", serviceLevel: "Ground Advantage", amount: "4.87" });
    expect(r.mock).toBe(false);
  });

  it("charges the buyer exactly the quoted USPS price at checkout", async () => {
    uspsSwitch.mockResolvedValue(true);
    quote.mockResolvedValue(612);
    const picked = await resolveMarketplaceCheckoutShipping({
      listingId: "lst_1",
      shipTo,
      selectedShippingRateId: "usps|ground advantage",
    });
    expect(picked).toMatchObject({ shippingPriceUsd: 6.12, carrier: "USPS", service: "Ground Advantage" });
  });

  it("offers nothing for a non-US address", async () => {
    uspsSwitch.mockResolvedValue(true);
    const r = await fetchMarketplaceCheckoutShippingRates({ listingId: "lst_1", shipTo: { ...shipTo, shipCountry: "CA" } });
    expect(r.rates).toEqual([]);
    expect(quote).not.toHaveBeenCalled();
  });

  it("shows sample prices (marked mock) until USPS is set up", async () => {
    uspsSwitch.mockResolvedValue(true);
    uspsConfigured.mockReturnValue(false);
    const r = await fetchMarketplaceCheckoutShippingRates({ listingId: "lst_1", shipTo });
    expect(r.mock).toBe(true);
    expect(quote).not.toHaveBeenCalled();
  });
});

describe("marketplace checkout rates with the USPS switch off", () => {
  it("still asks Shippo", async () => {
    uspsSwitch.mockResolvedValue(false);
    shippoCreate.mockResolvedValueOnce({ object_id: "shp", rates: [] });
    await fetchMarketplaceCheckoutShippingRates({ listingId: "lst_1", shipTo });
    expect(shippoCreate).toHaveBeenCalledTimes(1);
    expect(quote).not.toHaveBeenCalled();
  });
});
