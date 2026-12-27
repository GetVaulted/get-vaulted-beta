import { beforeEach, describe, expect, it, vi } from "vitest";

const searchRate = vi.fn();
vi.mock("@/lib/usps/rates", () => ({ searchUspsBaseRate: (...a: unknown[]) => searchRate(...a) }));

import { clearUspsQuoteCache, quoteUspsGroundCents, uspsGroundCheckoutQuote } from "@/lib/usps/quote";

const base = { fromZip: "78701", toZip: "10001", weightOz: 5, lengthIn: 7, widthIn: 5, heightIn: 1 };

beforeEach(() => {
  searchRate.mockReset();
  clearUspsQuoteCache();
});

describe("quoteUspsGroundCents", () => {
  it("rounds weight and size UP so a quote never undercharges", async () => {
    searchRate.mockResolvedValueOnce({ priceCents: 487 });
    expect(await quoteUspsGroundCents({ ...base, weightOz: 4.2, lengthIn: 6.1 })).toBe(487);
    expect(searchRate).toHaveBeenCalledWith(
      expect.objectContaining({ originZip: "78701", destinationZip: "10001", weightOz: 5, lengthIn: 7 }),
    );
  });

  it("remembers a price so USPS is only asked once", async () => {
    searchRate.mockResolvedValue({ priceCents: 500 });
    await quoteUspsGroundCents(base);
    await quoteUspsGroundCents({ ...base, weightOz: 4.5 }); // rounds to the same 5 oz
    expect(searchRate).toHaveBeenCalledTimes(1);
    await quoteUspsGroundCents({ ...base, toZip: "94103" });
    expect(searchRate).toHaveBeenCalledTimes(2);
  });

  it("shares one lookup between identical requests that arrive together", async () => {
    let release!: (v: { priceCents: number }) => void;
    searchRate.mockReturnValueOnce(new Promise((res) => { release = res; }));
    const both = Promise.all([quoteUspsGroundCents(base), quoteUspsGroundCents(base)]);
    release({ priceCents: 612 });
    expect(await both).toEqual([612, 612]);
    expect(searchRate).toHaveBeenCalledTimes(1);
  });

  it("does not remember a failure", async () => {
    searchRate.mockRejectedValueOnce(new Error("429")).mockResolvedValueOnce({ priceCents: 450 });
    await expect(quoteUspsGroundCents(base)).rejects.toThrow("429");
    expect(await quoteUspsGroundCents(base)).toBe(450);
  });

  it("needs real ZIP codes", async () => {
    await expect(quoteUspsGroundCents({ ...base, toZip: "abc" })).rejects.toThrow("USPS_QUOTE_NEEDS_ZIP");
    expect(searchRate).not.toHaveBeenCalled();
  });
});

describe("uspsGroundCheckoutQuote", () => {
  it("builds the single option offered at checkout", () => {
    expect(uspsGroundCheckoutQuote(487)).toMatchObject({
      id: "usps|ground advantage",
      carrier: "USPS",
      serviceLevel: "Ground Advantage",
      amount: "4.87",
      currency: "USD",
      trackingIncluded: true,
    });
  });
});
