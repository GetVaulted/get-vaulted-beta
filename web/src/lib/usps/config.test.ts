import { describe, expect, it } from "vitest";
import { isUspsConfigured, isUspsTestEnvironment, missingUspsSettings, readUspsConfig } from "./config";

const FULL = {
  USPS_CLIENT_ID: "id",
  USPS_CLIENT_SECRET: "secret",
  USPS_CRID: "123",
  USPS_MID: "900000001",
  USPS_EPS_ACCOUNT_NUMBER: "1000000000",
};

describe("usps config", () => {
  it("lists missing settings by name only", () => {
    expect(missingUspsSettings({})).toEqual([
      "USPS_CLIENT_ID",
      "USPS_CLIENT_SECRET",
      "USPS_CRID",
      "USPS_MID",
      "USPS_EPS_ACCOUNT_NUMBER",
    ]);
    expect(missingUspsSettings({ ...FULL, USPS_CRID: "  " })).toEqual(["USPS_CRID"]);
    expect(readUspsConfig({ ...FULL, USPS_MID: "" })).toBeNull();
    expect(isUspsConfigured({})).toBe(false);
  });

  it("applies defaults: production URL, manifest MID = MID, commercial prices", () => {
    const cfg = readUspsConfig(FULL);
    expect(cfg).toMatchObject({
      apiBase: "https://apis.usps.com",
      manifestMid: "900000001",
      priceType: "COMMERCIAL",
    });
    expect(isUspsConfigured(FULL)).toBe(true);
  });

  it("honours overrides, trims a trailing slash, and detects the test environment", () => {
    const env = { ...FULL, USPS_API_BASE: "https://apis-tem.usps.com/", USPS_MANIFEST_MID: "900000002", USPS_PRICE_TYPE: "contract" };
    expect(readUspsConfig(env)).toMatchObject({
      apiBase: "https://apis-tem.usps.com",
      manifestMid: "900000002",
      priceType: "CONTRACT",
    });
    expect(isUspsTestEnvironment(env)).toBe(true);
    expect(isUspsTestEnvironment(FULL)).toBe(false);
  });
});
