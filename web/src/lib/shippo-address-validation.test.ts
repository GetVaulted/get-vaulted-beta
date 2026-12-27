import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/shippo", () => ({
  isShippoConfigured: vi.fn(() => true),
  shippoValidateAddress: vi.fn(),
}));

vi.mock("@/lib/usps/order-label", () => ({ shouldUseUspsLabels: vi.fn(async () => false) }));
vi.mock("@/lib/usps/config", () => ({ isUspsConfigured: vi.fn(() => true) }));
vi.mock("@/lib/usps/addresses", () => ({ standardizeUspsAddress: vi.fn() }));

import { isShippoConfigured, shippoValidateAddress } from "@/lib/shippo";
import { verifyAddressForShipping } from "@/lib/shippo-address-validation";
import { shouldUseUspsLabels } from "@/lib/usps/order-label";
import { isUspsConfigured } from "@/lib/usps/config";
import { standardizeUspsAddress } from "@/lib/usps/addresses";

describe("verifyAddressForShipping", () => {
  beforeEach(() => {
    vi.mocked(isShippoConfigured).mockReturnValue(true);
    vi.mocked(shouldUseUspsLabels).mockResolvedValue(false);
    vi.mocked(isUspsConfigured).mockReturnValue(true);
    vi.mocked(standardizeUspsAddress).mockReset();
    vi.mocked(shippoValidateAddress).mockReset();
  });

  const base = {
    fullName: "Jane Collector",
    line1: "123 Main St",
    line2: null,
    city: "Austin",
    state: "TX",
    postalCode: "78701",
    country: "US",
  };

  it("returns verified fields when Shippo validates", async () => {
    vi.mocked(shippoValidateAddress).mockResolvedValue({
      name: "Jane Collector",
      street1: "123 Main St",
      city: "Austin",
      state: "TX",
      zip: "78701",
      country: "US",
      validation_results: { is_valid: true, messages: [] },
    });

    const result = await verifyAddressForShipping(base);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.verified).toBe(true);
      expect(result.fields.postalCode).toBe("78701");
    }
  });

  it("rejects invalid addresses with carrier messages", async () => {
    vi.mocked(shippoValidateAddress).mockResolvedValue({
      name: "Jane Collector",
      street1: "123 Main St",
      city: "Austin",
      state: "TX",
      zip: "00000",
      country: "US",
      validation_results: {
        is_valid: false,
        messages: [{ text: "Invalid Zip Code" }],
      },
    });

    const result = await verifyAddressForShipping(base);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.messages).toContain("Invalid Zip Code");
    }
  });

  it("skips verification when Shippo is not configured", async () => {
    vi.mocked(isShippoConfigured).mockReturnValue(false);
    const result = await verifyAddressForShipping(base);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.verified).toBe(false);
    }
  });

  describe("with the USPS switch on", () => {
    const usps = (over: Record<string, unknown> = {}) => ({
      ok: true as const,
      address: { street: "123 MAIN ST", street2: null, city: "AUSTIN", state: "TX", zip: "78701", zip4: "1234" },
      dpv: "Y",
      notes: [],
      ...over,
    });

    beforeEach(() => {
      vi.mocked(shouldUseUspsLabels).mockResolvedValue(true);
    });

    it("never calls Shippo, and keeps the person's spelling when USPS only changed capitals", async () => {
      vi.mocked(standardizeUspsAddress).mockResolvedValue(usps());
      const result = await verifyAddressForShipping(base);
      expect(shippoValidateAddress).not.toHaveBeenCalled();
      expect(result).toMatchObject({ ok: true, verified: true, corrected: false });
      if (result.ok) expect(result.fields).toEqual(base);
    });

    it("applies a real USPS correction and says so", async () => {
      vi.mocked(standardizeUspsAddress).mockResolvedValue(
        usps({ address: { street: "123 MAIN ST", street2: null, city: "AUSTIN", state: "TX", zip: "78702", zip4: null }, notes: ["ZIP Code corrected"] }),
      );
      const result = await verifyAddressForShipping(base);
      expect(result).toMatchObject({ ok: true, verified: true, corrected: true, messages: ["ZIP Code corrected"] });
      if (result.ok) expect(result.fields.postalCode).toBe("78702");
    });

    it("rejects an address USPS cannot find, with USPS's reason", async () => {
      vi.mocked(standardizeUspsAddress).mockResolvedValue({ ok: false, reason: "Address Not Found." });
      const result = await verifyAddressForShipping(base);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toBe("Address Not Found. Check the street, city, state and ZIP.");
    });

    it("asks for the unit number when USPS says it is missing", async () => {
      vi.mocked(standardizeUspsAddress).mockResolvedValue(usps({ dpv: "D" }));
      const result = await verifyAddressForShipping(base);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/apartment, suite or unit/);
      vi.mocked(standardizeUspsAddress).mockResolvedValue(usps({ dpv: "D", address: { street: "123 MAIN ST", street2: "APT 4", city: "AUSTIN", state: "TX", zip: "78701", zip4: null } }));
      expect((await verifyAddressForShipping({ ...base, line2: "Apt 4" })).ok).toBe(true);
    });

    it("saves the address unverified when USPS is down or rate-limited", async () => {
      vi.mocked(standardizeUspsAddress).mockRejectedValue(new Error("429"));
      const result = await verifyAddressForShipping(base);
      expect(result).toMatchObject({ ok: true, verified: false, corrected: false });
    });

    it("skips the check when USPS is not set up or the address is not in the US", async () => {
      vi.mocked(isUspsConfigured).mockReturnValue(false);
      expect(await verifyAddressForShipping(base)).toMatchObject({ ok: true, verified: false });
      vi.mocked(isUspsConfigured).mockReturnValue(true);
      expect(await verifyAddressForShipping({ ...base, country: "CA" })).toMatchObject({ ok: true, verified: false });
      expect(standardizeUspsAddress).not.toHaveBeenCalled();
    });
  });
});
