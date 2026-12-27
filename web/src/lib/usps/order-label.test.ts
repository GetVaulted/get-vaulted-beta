import { beforeEach, describe, expect, it, vi } from "vitest";

const createUspsLabel = vi.fn();
const cancelUspsLabel = vi.fn();
const saveUspsLabelFile = vi.fn();
const getBool = vi.fn();

vi.mock("@/lib/prisma", () => ({ prisma: { uspsLabelFile: { updateMany: vi.fn() } } }));
vi.mock("@/lib/admin/admin-settings", () => ({ getBoolAdminSetting: (...a: unknown[]) => getBool(...a) }));
vi.mock("@/lib/usps/labels", () => ({
  createUspsLabel: (...a: unknown[]) => createUspsLabel(...a),
  cancelUspsLabel: (...a: unknown[]) => cancelUspsLabel(...a),
}));
vi.mock("@/lib/usps/label-storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/usps/label-url")>("@/lib/usps/label-url");
  return { ...actual, saveUspsLabelFile: (...a: unknown[]) => saveUspsLabelFile(...a) };
});

import {
  buyUspsLabelForOrder,
  parcelToUspsUnits,
  shouldUseUspsLabels,
  uspsIdempotencyKeyForOrder,
} from "@/lib/usps/order-label";

const addr = { name: "Jo Seller", street: "1 Main St", city: "Austin", state: "TX", zip: "78701" };
const baseInput = {
  orderId: "ord_1",
  from: addr,
  to: { ...addr, name: "Pat Buyer", street: "9 Oak Ave", city: "Reno", state: "NV", zip: "89501" },
  parcel: { weightOz: 5, lengthIn: 7, widthIn: 5, heightIn: 1 },
};

beforeEach(() => {
  createUspsLabel.mockReset();
  cancelUspsLabel.mockReset();
  saveUspsLabelFile.mockReset();
  getBool.mockReset();
});

describe("shouldUseUspsLabels", () => {
  it("follows the admin switch", async () => {
    getBool.mockResolvedValueOnce(true);
    expect(await shouldUseUspsLabels()).toBe(true);
    getBool.mockResolvedValueOnce(false);
    expect(await shouldUseUspsLabels()).toBe(false);
  });
  it("stays off when the setting cannot be read", async () => {
    getBool.mockRejectedValueOnce(new Error("db down"));
    expect(await shouldUseUspsLabels()).toBe(false);
  });
});

describe("parcelToUspsUnits", () => {
  it("passes ounces and inches through", () => {
    expect(
      parcelToUspsUnits({ weight: "5", mass_unit: "oz", length: "7", width: "5", height: "1", distance_unit: "in" }),
    ).toEqual({ weightOz: 5, lengthIn: 7, widthIn: 5, heightIn: 1 });
  });
  it("converts pounds and centimeters", () => {
    const p = parcelToUspsUnits({ weight: "1", mass_unit: "lb", length: "10", width: "10", height: "10", distance_unit: "cm" });
    expect(p.weightOz).toBe(16);
    expect(p.lengthIn).toBeCloseTo(3.937, 2);
  });
  it("never returns a zero or negative size", () => {
    const p = parcelToUspsUnits({ weight: "0", mass_unit: "oz", length: "x", width: "-1", height: "", distance_unit: "in" });
    expect(p.weightOz).toBeGreaterThan(0);
    expect(p.lengthIn).toBeGreaterThan(0);
  });
});

describe("uspsIdempotencyKeyForOrder", () => {
  const fp = { a: 1 };
  it("is a stable UUID for an order's first label", () => {
    const k = uspsIdempotencyKeyForOrder("ord_1", "initial", fp);
    expect(k).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(uspsIdempotencyKeyForOrder("ord_1", "initial", fp)).toBe(k);
  });
  it("changes when the order or the request changes, and is left to USPS for replacements", () => {
    const k = uspsIdempotencyKeyForOrder("ord_1", "initial", fp);
    expect(uspsIdempotencyKeyForOrder("ord_2", "initial", fp)).not.toBe(k);
    expect(uspsIdempotencyKeyForOrder("ord_1", "initial", { a: 2 })).not.toBe(k);
    expect(uspsIdempotencyKeyForOrder("ord_1", "replacement", fp)).toBeUndefined();
  });
});

describe("buyUspsLabelForOrder", () => {
  const bought = {
    trackingNumber: "9400111899223344556677",
    postageCents: 612,
    label: Buffer.from("%PDF-1.4"),
    labelContentType: "application/pdf",
    receipt: null,
    idempotencyKey: "k",
    metadata: {},
  };

  it("buys a Ground Advantage label, stores it and returns the print link", async () => {
    createUspsLabel.mockResolvedValueOnce(bought);
    saveUspsLabelFile.mockResolvedValueOnce({ id: "f1", token: "t", labelUrl: "https://shopgetvaulted.com/api/labels/usps/" + "b".repeat(64) });
    const out = await buyUspsLabelForOrder(baseInput);
    expect(out).toMatchObject({
      transactionId: "usps:9400111899223344556677",
      trackingNumber: "9400111899223344556677",
      postageCents: 612,
      carrier: "USPS",
      service: "Ground Advantage",
    });
    expect(out.trackingUrl).toContain("tLabels=9400111899223344556677");
    expect(createUspsLabel).toHaveBeenCalledWith(
      expect.objectContaining({ weightOz: 5, imageType: "PDF", labelType: "4X6LABEL", idempotencyKey: expect.any(String) }),
    );
    expect(saveUspsLabelFile).toHaveBeenCalledWith(expect.objectContaining({ orderId: "ord_1", postageCents: 612 }));
    expect(cancelUspsLabel).not.toHaveBeenCalled();
  });

  it("cancels the label if it cannot be saved, so Get Vaulted is not left paying for it", async () => {
    createUspsLabel.mockResolvedValueOnce(bought);
    saveUspsLabelFile.mockRejectedValueOnce(new Error("db write failed"));
    cancelUspsLabel.mockResolvedValueOnce({});
    await expect(buyUspsLabelForOrder(baseInput)).rejects.toThrow("db write failed");
    expect(cancelUspsLabel).toHaveBeenCalledWith("9400111899223344556677");
  });

  it("does not hide the original error if the cancel also fails", async () => {
    createUspsLabel.mockResolvedValueOnce(bought);
    saveUspsLabelFile.mockRejectedValueOnce(new Error("db write failed"));
    cancelUspsLabel.mockRejectedValueOnce(new Error("usps down"));
    await expect(buyUspsLabelForOrder(baseInput)).rejects.toThrow("db write failed");
  });

  it("buys nothing when USPS refuses", async () => {
    createUspsLabel.mockRejectedValueOnce(new Error("USPS label purchase failed (400)."));
    await expect(buyUspsLabelForOrder(baseInput)).rejects.toThrow("USPS label purchase failed");
    expect(saveUspsLabelFile).not.toHaveBeenCalled();
  });
});
