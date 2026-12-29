import { afterEach, describe, expect, it, vi } from "vitest";
import { respinSurpriseUnit, saveSurpriseSetItems, takeOutSurpriseUnit } from "@/lib/surprise-set-host-client";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
afterEach(() => {
  fetchMock.mockReset();
});

const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe("Surprise Set host client", () => {
  it("posts to the take-out and respin routes for the right purchase", async () => {
    fetchMock.mockResolvedValue(reply(200, { ok: true, previousLabel: "A (1 of 2)" }));
    expect(await takeOutSurpriseUnit("room 1", "p/1")).toMatchObject({ ok: true });
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/live-rooms/room%201/reveals/p%2F1/take-out");
    await respinSurpriseUnit("room1", "p1");
    expect(fetchMock.mock.calls[1]![0]).toBe("/api/live-rooms/room1/reveals/p1/respin");
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ method: "POST" });
  });

  it("returns the server's own message when it refuses (for example a label exists)", async () => {
    fetchMock.mockResolvedValue(reply(409, { error: "Void the label first." }));
    expect(await takeOutSurpriseUnit("r", "p")).toEqual({ ok: false, error: "Void the label first." });
  });

  it("explains a lost connection instead of throwing", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const res = await respinSurpriseUnit("r", "p");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Could not reach the server/);
  });

  it("sends the whole item list when saving the set", async () => {
    fetchMock.mockResolvedValue(reply(200, { ok: true, totalUnits: 9 }));
    await saveSurpriseSetItems("r", "i", [{ name: "A", quantity: 2, msrpUsd: 5 }]);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: "PATCH", body: JSON.stringify({ items: [{ name: "A", quantity: 2, msrpUsd: 5 }] }) });
  });
});
