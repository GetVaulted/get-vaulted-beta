import { beforeEach, describe, expect, it, vi } from "vitest";

const uspsSwitch = vi.fn();
const uspsConfigured = vi.fn();
const shippoConfigured = vi.fn();
vi.mock("@/lib/usps/order-label", () => ({ shouldUseUspsLabels: () => uspsSwitch() }));
vi.mock("@/lib/usps/config", () => ({ isUspsConfigured: () => uspsConfigured() }));
vi.mock("@/lib/shippo", () => ({ isShippoConfigured: () => shippoConfigured() }));

import { labelProviderConfigured } from "@/lib/shipping-provider";

beforeEach(() => {
  [uspsSwitch, uspsConfigured, shippoConfigured].forEach((m) => {
    m.mockReset();
  });
});

describe("labelProviderConfigured", () => {
  it("checks the Shippo token while the USPS switch is off", async () => {
    uspsSwitch.mockResolvedValue(false);
    shippoConfigured.mockReturnValue(true);
    uspsConfigured.mockReturnValue(false);
    expect(await labelProviderConfigured()).toBe(true);
  });
  it("checks the USPS keys once the switch is on, even if Shippo is gone", async () => {
    uspsSwitch.mockResolvedValue(true);
    shippoConfigured.mockReturnValue(false);
    uspsConfigured.mockReturnValue(true);
    expect(await labelProviderConfigured()).toBe(true);
    uspsConfigured.mockReturnValue(false);
    expect(await labelProviderConfigured()).toBe(false);
  });
});
