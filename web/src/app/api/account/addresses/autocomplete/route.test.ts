import { beforeEach, describe, expect, it, vi } from "vitest";

const uspsSwitch = vi.fn();
const search = vi.fn();
vi.mock("@/lib/resolve-account-auth", () => ({ resolveAccountUserId: async () => "u1" }));
vi.mock("@/lib/usps/order-label", () => ({ shouldUseUspsLabels: () => uspsSwitch() }));
vi.mock("@/lib/shippo", () => ({ isShippoConfigured: () => true }));
vi.mock("@/lib/shippo-address-autocomplete", () => ({
  searchShippoAddressAutocomplete: (...a: unknown[]) => search(...a),
  resolveShippoAutocompleteAddress: vi.fn(),
}));

import { GET } from "./route";

beforeEach(() => {
  uspsSwitch.mockReset();
  search.mockReset();
});

describe("GET /api/account/addresses/autocomplete", () => {
  it("is off (not an error) once labels come from USPS, so older apps just show a plain form", async () => {
    uspsSwitch.mockResolvedValue(true);
    const res = await GET(new Request("https://x.test/api/account/addresses/autocomplete?q=123+main"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ suggestions: [], enabled: false });
    expect(search).not.toHaveBeenCalled();
  });

  it("still asks Shippo while the switch is off", async () => {
    uspsSwitch.mockResolvedValue(false);
    search.mockResolvedValue([{ id: "1", label: "123 Main St", isContainer: false }]);
    const res = await GET(new Request("https://x.test/api/account/addresses/autocomplete?q=123+main"));
    expect(await res.json()).toMatchObject({ enabled: true });
    expect(search).toHaveBeenCalledTimes(1);
  });
});
