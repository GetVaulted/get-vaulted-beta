import { beforeEach, describe, expect, it, vi } from "vitest";

const uspsSwitch = vi.fn();
const uspsConfigured = vi.fn();
const quote = vi.fn();

vi.mock("@/lib/usps/config", () => ({ isUspsConfigured: () => uspsConfigured() }));
vi.mock("@/lib/usps/order-label", () => ({ shouldUseUspsLabels: () => uspsSwitch() }));
vi.mock("@/lib/usps/quote", async () => {
  const actual = await vi.importActual<typeof import("@/lib/usps/quote")>("@/lib/usps/quote");
  return { ...actual, quoteUspsGroundCents: (...a: unknown[]) => quote(...a) };
});

import { POST } from "./route";

const call = (body: unknown) =>
  POST(new Request("https://x.test/api/shipping/listing-rates", { method: "POST", body: JSON.stringify(body) }));
const good = { ship_from_zip: "78701", ship_to_zip: "10001", weight_lb: 0.3, length_in: 7, width_in: 5, height_in: 1 };

beforeEach(() => {
  [uspsSwitch, uspsConfigured, quote].forEach((m) => {
    m.mockReset();
  });
  uspsConfigured.mockReturnValue(true);
});

describe("POST /api/shipping/listing-rates", () => {
  it("tells the caller to keep using Shippo while the USPS switch is off", async () => {
    uspsSwitch.mockResolvedValue(false);
    const res = await call(good);
    expect(await res.json()).toEqual({ provider: "shippo", rates: [] });
    expect(quote).not.toHaveBeenCalled();
  });

  it("returns the USPS Ground Advantage price when the switch is on", async () => {
    uspsSwitch.mockResolvedValue(true);
    quote.mockResolvedValueOnce(487);
    const res = await call(good);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.provider).toBe("usps");
    expect(json.rates[0]).toMatchObject({ carrier: "USPS", serviceLevel: "Ground Advantage", amount: "4.87" });
    expect(quote).toHaveBeenCalledWith(expect.objectContaining({ weightOz: 0.3 * 16, toZip: "10001" }));
  });

  it("uses a typical ZIP when the buyer's ZIP is not known yet", async () => {
    uspsSwitch.mockResolvedValue(true);
    quote.mockResolvedValueOnce(500);
    await call({ ...good, ship_to_zip: undefined });
    expect(quote).toHaveBeenCalledWith(expect.objectContaining({ toZip: "10001" }));
  });

  it("rejects missing ZIPs and sizes, and international requests", async () => {
    uspsSwitch.mockResolvedValue(true);
    expect((await call({ ...good, ship_from_zip: "12" })).status).toBe(400);
    expect((await call({ ...good, weight_lb: 0 })).status).toBe(400);
    const intl = await call({ ...good, international: true });
    expect((await intl.json()).rates).toEqual([]);
    expect(quote).not.toHaveBeenCalled();
  });

  it("says so, instead of crashing, when USPS fails", async () => {
    uspsSwitch.mockResolvedValue(true);
    quote.mockRejectedValueOnce(new Error("429"));
    const res = await call(good);
    expect(res.status).toBe(502);
    expect((await res.json()).rates).toEqual([]);
  });
});
