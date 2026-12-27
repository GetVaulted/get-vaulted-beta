import { beforeEach, describe, expect, it, vi } from "vitest";

const labelFindMany = vi.fn();
const labelUpdate = vi.fn();
const orderFindMany = vi.fn();
const getTracking = vi.fn();
const apply = vi.fn();
const configured = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    uspsLabelFile: { findMany: (...a: unknown[]) => labelFindMany(...a), update: (...a: unknown[]) => labelUpdate(...a) },
    order: { findMany: (...a: unknown[]) => orderFindMany(...a) },
  },
}));
vi.mock("@/lib/usps/config", () => ({ isUspsConfigured: () => configured() }));
vi.mock("@/lib/usps/tracking", () => ({ getUspsTracking: (...a: unknown[]) => getTracking(...a) }));
vi.mock("@/services/shipping/carrier-progress", () => ({
  applyCarrierProgressToOrder: (...a: unknown[]) => apply(...a),
}));

import { UspsApiError } from "@/lib/usps/client";
import {
  fulfillmentForUspsStatus,
  shippingStatusForUsps,
  syncUspsTracking,
  uspsTrackingBatchSize,
} from "@/services/shipping/usps-tracking-sync";

const NOW = new Date("2026-12-27T12:00:00Z");
const label = (n: number, createdAt = new Date("2026-12-20T12:00:00Z")) => ({
  id: `l${n}`,
  trackingNumber: `94001${n}`,
  createdAt,
});
const order = (n: number, fulfillmentStatus = "label_created") => ({ id: `o${n}`, fulfillmentStatus });

beforeEach(() => {
  [labelFindMany, labelUpdate, orderFindMany, getTracking, apply, configured].forEach((m) => {
    m.mockReset();
  });
  configured.mockReturnValue(true);
  labelUpdate.mockResolvedValue({});
  apply.mockResolvedValue(true);
});

describe("status mapping", () => {
  it("maps USPS states to the order's fulfillment states", () => {
    expect(fulfillmentForUspsStatus("in_transit")).toBe("in_transit");
    expect(fulfillmentForUspsStatus("out_for_delivery")).toBe("out_for_delivery");
    expect(fulfillmentForUspsStatus("delivered")).toBe("delivered");
    expect(fulfillmentForUspsStatus("returned")).toBe("exception");
    expect(fulfillmentForUspsStatus("failure")).toBe("exception");
    expect(fulfillmentForUspsStatus("pre_transit")).toBeNull();
    expect(fulfillmentForUspsStatus("unknown")).toBeNull();
    expect(shippingStatusForUsps("in_transit")).toBe("TRANSIT");
    expect(shippingStatusForUsps("unknown")).toBeUndefined();
  });
  it("uses a small default batch and honors the env override", () => {
    delete process.env.USPS_TRACKING_MAX_PER_RUN;
    expect(uspsTrackingBatchSize()).toBe(12);
    process.env.USPS_TRACKING_MAX_PER_RUN = "40";
    expect(uspsTrackingBatchSize()).toBe(40);
    process.env.USPS_TRACKING_MAX_PER_RUN = "junk";
    expect(uspsTrackingBatchSize()).toBe(12);
    delete process.env.USPS_TRACKING_MAX_PER_RUN;
  });
});

describe("syncUspsTracking", () => {
  it("does nothing until USPS is set up", async () => {
    configured.mockReturnValue(false);
    const r = await syncUspsTracking({ now: NOW });
    expect(r.skipped).toBe("usps_not_configured");
    expect(labelFindMany).not.toHaveBeenCalled();
  });

  it("moves an order along when USPS shows a new scan", async () => {
    labelFindMany.mockResolvedValueOnce([label(1)]);
    getTracking.mockResolvedValueOnce({ status: "in_transit" });
    orderFindMany.mockResolvedValueOnce([order(1)]);
    const r = await syncUspsTracking({ now: NOW });
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ id: "o1" }), "in_transit", "TRANSIT");
    expect(r).toMatchObject({ checked: 1, updated: 1, errors: 0 });
    expect(labelUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ lastTrackingStatus: "in_transit", trackingDone: false }) }),
    );
  });

  it("finishes a label once delivered", async () => {
    labelFindMany.mockResolvedValueOnce([label(2)]);
    getTracking.mockResolvedValueOnce({ status: "delivered" });
    orderFindMany.mockResolvedValueOnce([order(2, "in_transit")]);
    const r = await syncUspsTracking({ now: NOW });
    expect(apply).toHaveBeenCalledWith(expect.anything(), "delivered", "DELIVERED");
    expect(r.delivered).toBe(1);
    expect(labelUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ trackingDone: true }) }));
  });

  it("does not touch an order that is already at that status", async () => {
    labelFindMany.mockResolvedValueOnce([label(3)]);
    getTracking.mockResolvedValueOnce({ status: "in_transit" });
    orderFindMany.mockResolvedValueOnce([order(3, "in_transit")]);
    await syncUspsTracking({ now: NOW });
    expect(apply).not.toHaveBeenCalled();
  });

  it("waits quietly when USPS has no scan yet, and gives up on very old labels", async () => {
    labelFindMany.mockResolvedValueOnce([label(4), label(5, new Date("2026-09-01T00:00:00Z"))]);
    orderFindMany.mockResolvedValue([order(4)]);
    getTracking.mockResolvedValue(null);
    const r = await syncUspsTracking({ now: NOW });
    expect(r.notFound).toBe(2);
    expect(apply).not.toHaveBeenCalled();
    const datas = labelUpdate.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
    expect(datas[0]).not.toHaveProperty("trackingDone");
    expect(datas[1]).toMatchObject({ trackingDone: true });
  });

  it("stops the run when USPS says slow down, and keeps going past other errors", async () => {
    labelFindMany.mockResolvedValueOnce([label(6), label(7), label(8)]);
    orderFindMany.mockResolvedValue([order(6)]);
    getTracking
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce(new UspsApiError("rate limited", 429, null));
    const r = await syncUspsTracking({ now: NOW });
    expect(getTracking).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ errors: 2, stoppedEarly: "rate_limited" });
  });

  it("updates every order that shares a bundle label", async () => {
    labelFindMany.mockResolvedValueOnce([label(9)]);
    getTracking.mockResolvedValueOnce({ status: "delivered" });
    orderFindMany.mockResolvedValueOnce([order(9, "in_transit"), order(10, "in_transit")]);
    const r = await syncUspsTracking({ now: NOW });
    expect(apply).toHaveBeenCalledTimes(2);
    expect(r.updated).toBe(1);
  });

  it("stops polling an extra bundle package that has no order, without using a USPS lookup", async () => {
    labelFindMany.mockResolvedValueOnce([label(11), label(12, new Date("2026-12-27T11:59:00Z"))]);
    orderFindMany.mockResolvedValue([]);
    const r = await syncUspsTracking({ now: NOW });
    expect(getTracking).not.toHaveBeenCalled();
    expect(r.checked).toBe(0);
    // The old one is finished; the brand-new one is left alone in case its order row is still being saved.
    expect(labelUpdate).toHaveBeenCalledTimes(1);
    expect(labelUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "l11" }, data: expect.objectContaining({ trackingDone: true }) }));
  });
});
