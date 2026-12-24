import { describe, expect, it } from "vitest";
import { parseFeeCheckoutResponse, saleFeeDue } from "@/lib/host-off-platform-fee";

describe("saleFeeDue", () => {
  it("needs both a purchase id and a positive fee", () => {
    expect(saleFeeDue({ platformFeeDueUsd: 2.4, purchaseId: "p1" })).toEqual({ purchaseId: "p1", feeUsd: 2.4 });
    expect(saleFeeDue({ platformFeeDueUsd: 0, purchaseId: "p1" })).toBeNull();
    expect(saleFeeDue({ platformFeeDueUsd: null, purchaseId: "p1" })).toBeNull();
    expect(saleFeeDue({ platformFeeDueUsd: 2, purchaseId: null })).toBeNull();
    expect(saleFeeDue({ platformFeeDueUsd: 2, purchaseId: "  " })).toBeNull();
  });
});

describe("parseFeeCheckoutResponse", () => {
  it("returns the payment link", () => {
    expect(parseFeeCheckoutResponse(200, { ok: true, alreadyPaid: false, url: " https://pay.example/x ", feeUsd: 2.4 })).toEqual({
      ok: true,
      alreadyPaid: false,
      url: "https://pay.example/x",
      feeUsd: 2.4,
    });
  });
  it("treats an already-paid fee as success with no link", () => {
    expect(parseFeeCheckoutResponse(200, { ok: true, alreadyPaid: true, url: null, feeUsd: 2 })).toEqual({
      ok: true,
      alreadyPaid: true,
      url: null,
      feeUsd: 2,
    });
  });
  it("surfaces the server's error message", () => {
    expect(parseFeeCheckoutResponse(409, { error: "Fee already settled." })).toEqual({ ok: false, error: "Fee already settled." });
    expect(parseFeeCheckoutResponse(500, null)).toEqual({ ok: false, error: "Could not start the fee payment." });
  });
  it("rejects a 200 with neither a link nor alreadyPaid", () => {
    expect(parseFeeCheckoutResponse(200, { ok: true })).toEqual({ ok: false, error: "Could not start the fee payment." });
  });
});
