import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = {
  USPS_CLIENT_ID: "cid",
  USPS_CLIENT_SECRET: "csecret",
  USPS_CRID: "1111",
  USPS_MID: "900000001",
  USPS_EPS_ACCOUNT_NUMBER: "1000000000",
  USPS_API_BASE: "https://apis-tem.usps.com",
};

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
let handlers: Array<(url: string, init: RequestInit) => Response | Promise<Response>> = [];

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

beforeEach(async () => {
  calls = [];
  handlers = [];
  for (const [k, v] of Object.entries(ENV)) process.env[k] = v;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      const h = handlers.shift();
      if (!h) throw new Error(`unexpected fetch ${url}`);
      return h(String(url), init);
    }),
  );
  const { clearUspsTokenCache } = await import("./client");
  clearUspsTokenCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of Object.keys(ENV)) delete process.env[k];
});

const oauth = () => json(200, { access_token: "ACCESS", expires_in: 28799 });
const payment = () => json(200, { paymentAuthorizationToken: "PAY" });

describe("usps client tokens", () => {
  it("signs in with client credentials and caches the token", async () => {
    const { getUspsAccessToken } = await import("./client");
    handlers.push(oauth);
    expect(await getUspsAccessToken()).toBe("ACCESS");
    expect(await getUspsAccessToken()).toBe("ACCESS");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://apis-tem.usps.com/oauth2/v3/token");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      grant_type: "client_credentials",
      client_id: "cid",
      client_secret: "csecret",
    });
  });

  it("requests the payment token once with PAYER and LABEL_OWNER roles", async () => {
    const { getUspsPaymentAuthorizationToken } = await import("./client");
    handlers.push(oauth, payment);
    expect(await getUspsPaymentAuthorizationToken()).toBe("PAY");
    expect(await getUspsPaymentAuthorizationToken()).toBe("PAY");
    expect(calls).toHaveLength(2);
    const roles = JSON.parse(String(calls[1].init.body)).roles as Array<{ roleName: string }>;
    expect(roles.map((r) => r.roleName)).toEqual(["PAYER", "RATE_HOLDER", "LABEL_OWNER"]);
    expect(new Headers(calls[1].init.headers).get("authorization")).toBe("Bearer ACCESS");
  });

  it("explains a failed sign-in without leaking the secret", async () => {
    const { getUspsAccessToken, UspsApiError } = await import("./client");
    handlers.push(() => json(401, { error: { message: "Invalid client" } }));
    const err = await getUspsAccessToken().catch((e) => e);
    expect(err).toBeInstanceOf(UspsApiError);
    expect(String(err.message)).toContain("401");
    expect(String(err.message)).toContain("Invalid client");
    expect(String(err.message)).not.toContain("csecret");
  });

  it("throws a clear error when settings are missing", async () => {
    delete process.env.USPS_CRID;
    const { getUspsAccessToken } = await import("./client");
    await expect(getUspsAccessToken()).rejects.toThrow("USPS_NOT_CONFIGURED");
  });
});

describe("usps labels", () => {
  const req = {
    from: { name: "Ship Er", street: "1 Main St", city: "Austin", state: "tx", zip: "78701" },
    to: { name: "Buy Er", street: "2 Oak Ave", street2: "Apt 3", city: "Denver", state: "CO", zip: "80202-1234", email: "b@x.com" },
    weightOz: 4,
    lengthIn: 6,
    widthIn: 4,
    heightIn: 1,
  };

  it("builds the request body USPS expects", async () => {
    const { buildUspsLabelBody } = await import("./labels");
    const body = buildUspsLabelBody(req, new Date("2026-12-27T12:00:00Z")) as {
      toAddress: Record<string, unknown>;
      fromAddress: Record<string, unknown>;
      packageDescription: Record<string, unknown>;
    };
    expect(body.packageDescription).toMatchObject({
      mailClass: "USPS_GROUND_ADVANTAGE",
      rateIndicator: "SP",
      weightUOM: "lb",
      weight: 0.25,
      length: 6,
      width: 4,
      height: 1,
      mailingDate: "2026-12-27",
    });
    expect(body.toAddress).toMatchObject({ firstName: "Buy", lastName: "Er", ZIPCode: "80202", ZIPPlus4: "1234", secondaryAddress: "Apt 3" });
    expect(body.fromAddress).toMatchObject({ state: "TX", ZIPCode: "78701" });
  });

  it("sends a one-word name as a business name", async () => {
    const { splitRecipientName } = await import("./labels");
    expect(splitRecipientName("Madonna")).toEqual({ firm: "Madonna" });
    expect(splitRecipientName("Mary Ann Smith")).toEqual({ firstName: "Mary", lastName: "Ann Smith" });
  });

  it("buys a label, decodes the multipart answer and returns tracking + postage", async () => {
    const { createUspsLabel } = await import("./labels");
    const b = "LBL";
    const multipart = [
      `--${b}`,
      "Content-Type: application/json",
      "",
      JSON.stringify({ labelMetadata: { trackingNumber: "9400111899223197428490", postage: 4.62 } }),
      `--${b}`,
      "Content-Type: application/pdf",
      "",
      Buffer.from("%PDF-fake").toString("base64"),
      `--${b}--`,
      "",
    ].join("\r\n");
    handlers.push(
      oauth,
      payment,
      () => new Response(multipart, { status: 200, headers: { "content-type": `multipart/form-data; boundary=${b}` } }),
    );
    const out = await createUspsLabel({ ...req, idempotencyKey: "11111111-1111-1111-1111-111111111111" });
    expect(out.trackingNumber).toBe("9400111899223197428490");
    expect(out.postageCents).toBe(462);
    expect(out.label.toString()).toBe("%PDF-fake");
    expect(out.labelContentType).toBe("application/pdf");
    const labelCall = calls[2];
    expect(labelCall.url).toBe("https://apis-tem.usps.com/labels/v3/label");
    const h = new Headers(labelCall.init.headers);
    expect(h.get("x-payment-authorization-token")).toBe("PAY");
    expect(h.get("x-idempotency-key")).toBe("11111111-1111-1111-1111-111111111111");
    expect(h.get("authorization")).toBe("Bearer ACCESS");
  });

  it("surfaces a USPS refusal without buying", async () => {
    const { createUspsLabel } = await import("./labels");
    handlers.push(oauth, payment, () => json(400, { error: { message: "Invalid ZIP Code" } }));
    await expect(createUspsLabel(req)).rejects.toThrow(/400.*Invalid ZIP Code/);
  });

  it("cancels a label by tracking number", async () => {
    const { cancelUspsLabel } = await import("./labels");
    handlers.push(oauth, payment, () => json(200, { trackingNumber: "9400X", status: "CANCELED" }));
    expect(await cancelUspsLabel("9400X")).toEqual({ trackingNumber: "9400X", status: "CANCELED", disputeId: null });
    expect(calls[2].url).toBe("https://apis-tem.usps.com/labels/v3/label/9400X");
    expect(calls[2].init.method).toBe("DELETE");
  });
});

describe("usps rates, addresses, tracking", () => {
  it("prices a package in cents", async () => {
    const { searchUspsBaseRate, buildUspsRateBody } = await import("./rates");
    handlers.push(oauth, () => json(200, { totalBasePrice: 4.31 }));
    const rate = await searchUspsBaseRate({ originZip: "78701", destinationZip: "80202-1234", weightOz: 8, lengthIn: 5, widthIn: 9, heightIn: 1 });
    expect(rate.priceCents).toBe(431);
    const sent = JSON.parse(String(calls[1].init.body));
    expect(sent).toMatchObject({ originZIPCode: "78701", destinationZIPCode: "80202", weight: 0.5, length: 9, width: 5, height: 1, priceType: "COMMERCIAL" });
    expect(buildUspsRateBody({ originZip: "1", destinationZip: "2", weightOz: 1, lengthIn: 1, widthIn: 1, heightIn: 1 }, "CONTRACT", "42")).toMatchObject({
      accountType: "EPS",
      accountNumber: "42",
    });
  });

  it("standardizes an address, and reports one USPS cannot find", async () => {
    const { standardizeUspsAddress } = await import("./addresses");
    handlers.push(oauth, () => json(200, { address: { streetAddress: "2 OAK AVE", secondaryAddress: "APT 3", city: "DENVER", state: "CO", ZIPCode: "80202", ZIPPlus4: "1234" } }));
    const ok = await standardizeUspsAddress({ street: "2 oak ave", street2: "apt 3", city: "denver", state: "co" });
    expect(ok).toEqual({
      ok: true,
      address: { street: "2 OAK AVE", street2: "APT 3", city: "DENVER", state: "CO", zip: "80202", zip4: "1234" },
      dpv: null,
      notes: [],
    });
    handlers.push(() => json(400, { error: { message: "Address Not Found." } }));
    expect(await standardizeUspsAddress({ street: "0 Nowhere", city: "x", state: "CO" })).toEqual({ ok: false, reason: "Address Not Found." });
  });

  it("normalizes tracking status text", async () => {
    const { normalizeUspsTrackingStatus } = await import("./tracking");
    expect(normalizeUspsTrackingStatus("Delivered", "Delivered, Front Door")).toBe("delivered");
    expect(normalizeUspsTrackingStatus("In Transit", "Arrived at Hub")).toBe("in_transit");
    expect(normalizeUspsTrackingStatus("Pre-Shipment", "Shipping Label Created")).toBe("pre_transit");
    expect(normalizeUspsTrackingStatus("Alert", "Undeliverable as Addressed")).toBe("failure");
    expect(normalizeUspsTrackingStatus("", "")).toBe("unknown");
  });

  it("returns null for an unknown tracking number", async () => {
    const { getUspsTracking } = await import("./tracking");
    handlers.push(oauth, () => json(404, { error: { message: "not found" } }));
    expect(await getUspsTracking("000")).toBeNull();
  });
});

describe("usps connection check", () => {
  it("names what is missing and stops", async () => {
    delete process.env.USPS_CLIENT_SECRET;
    const { checkUspsConnection } = await import("./connection-check");
    const r = await checkUspsConnection();
    expect(r.ok).toBe(false);
    expect(r.environment).toBe("not_configured");
    expect(r.steps[0].detail).toContain("USPS_CLIENT_SECRET");
  });

  it("passes when both tokens are issued, and reports the failing step otherwise", async () => {
    const { checkUspsConnection } = await import("./connection-check");
    handlers.push(oauth, payment);
    const good = await checkUspsConnection();
    expect(good).toMatchObject({ ok: true, environment: "test" });
    expect(good.steps.every((s) => s.ok)).toBe(true);

    handlers.push(oauth, () => json(403, { error: { message: "Access is denied" } }));
    const bad = await checkUspsConnection();
    expect(bad.ok).toBe(false);
    expect(bad.steps.at(-1)).toMatchObject({ step: "Postage payment", ok: false });
    expect(bad.steps.at(-1)?.detail).toContain("Access is denied");
  });
});
