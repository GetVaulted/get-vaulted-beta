import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isAllowedShippoLabelUrl } from "@/lib/shippo-label-format";
import {
  buildUspsLabelUrl,
  isOwnUspsLabelUrl,
  isUspsTransactionId,
  uspsTrackingNumberFromTransactionId,
  uspsTransactionId,
} from "@/lib/usps/label-url";

const TOKEN = "a".repeat(64);

describe("USPS label links", () => {
  // A developer's local .env may point the site at http://localhost; these tests are about the live https site.
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shopgetvaulted.com");
    vi.stubEnv("NEXTAUTH_URL", "https://shopgetvaulted.com");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds a link that the print proxy and print page accept", () => {
    const url = buildUspsLabelUrl(TOKEN);
    expect(url.startsWith("https://")).toBe(true);
    expect(isOwnUspsLabelUrl(url)).toBe(true);
    expect(isAllowedShippoLabelUrl(url)).toBe(true);
  });

  it("rejects other hosts, plain http, wrong paths and malformed tokens", () => {
    expect(isOwnUspsLabelUrl(`https://evil.example/api/labels/usps/${TOKEN}`)).toBe(false);
    expect(isOwnUspsLabelUrl(`http://shopgetvaulted.com/api/labels/usps/${TOKEN}`)).toBe(false);
    expect(isOwnUspsLabelUrl(`https://shopgetvaulted.com/api/other/${TOKEN}`)).toBe(false);
    expect(isOwnUspsLabelUrl("https://shopgetvaulted.com/api/labels/usps/short")).toBe(false);
    expect(isOwnUspsLabelUrl("https://shopgetvaulted.com/api/labels/usps/" + "G".repeat(64))).toBe(false);
    expect(isOwnUspsLabelUrl("not a url")).toBe(false);
    expect(isAllowedShippoLabelUrl(`https://evil.example/api/labels/usps/${TOKEN}`)).toBe(false);
  });

  it("round-trips the stored transaction id", () => {
    const id = uspsTransactionId("9400111899223344556677");
    expect(id).toBe("usps:9400111899223344556677");
    expect(isUspsTransactionId(id)).toBe(true);
    expect(isUspsTransactionId("txn_abc")).toBe(false);
    expect(isUspsTransactionId(null)).toBe(false);
    expect(uspsTrackingNumberFromTransactionId(id)).toBe("9400111899223344556677");
    expect(uspsTrackingNumberFromTransactionId("txn_abc")).toBeNull();
  });
});
