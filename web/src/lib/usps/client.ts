import { readUspsConfig, type UspsConfig } from "@/lib/usps/config";

/**
 * Low-level USPS API access: OAuth token + payment-authorization token (both cached) and a fetch
 * wrapper. Everything else (labels, rates, addresses, tracking) is built on `uspsFetch`.
 */
export class UspsApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "UspsApiError";
    this.status = status;
    this.body = body;
  }
}

export class UspsNotConfiguredError extends Error {
  constructor() {
    super("USPS_NOT_CONFIGURED");
    this.name = "UspsNotConfiguredError";
  }
}

export function requireUspsConfig(): UspsConfig {
  const cfg = readUspsConfig();
  if (!cfg) throw new UspsNotConfiguredError();
  return cfg;
}

type CachedToken = { value: string; expiresAtMs: number; key: string };
let oauthCache: CachedToken | null = null;
let paymentCache: CachedToken | null = null;

const REFRESH_EARLY_MS = 5 * 60_000;
/** USPS says payment tokens last 8 hours and should not be requested per label. */
const PAYMENT_TOKEN_TTL_MS = 7 * 60 * 60_000;

export function clearUspsTokenCache() {
  oauthCache = null;
  paymentCache = null;
}

function cacheKey(cfg: UspsConfig): string {
  return `${cfg.apiBase}|${cfg.clientId}|${cfg.crid}|${cfg.mid}|${cfg.epsAccountNumber}`;
}

async function readJsonSafe(res: Response): Promise<unknown> {
  const text = await res.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text.slice(0, 500);
  }
}

function describeError(body: unknown): string {
  if (body && typeof body === "object") {
    const o = body as { error?: unknown; message?: unknown; apiVersion?: unknown };
    const e = o.error;
    if (e && typeof e === "object") {
      const m = (e as { message?: unknown }).message;
      if (typeof m === "string" && m) return m;
    }
    if (typeof e === "string" && e) return e;
    if (typeof o.message === "string" && o.message) return o.message;
  }
  return typeof body === "string" ? body : "";
}

export async function getUspsAccessToken(now = Date.now()): Promise<string> {
  const cfg = requireUspsConfig();
  const key = cacheKey(cfg);
  if (oauthCache && oauthCache.key === key && oauthCache.expiresAtMs - REFRESH_EARLY_MS > now) {
    return oauthCache.value;
  }
  const res = await fetch(`${cfg.apiBase}/oauth2/v3/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
    }),
  });
  const body = await readJsonSafe(res);
  if (!res.ok) {
    throw new UspsApiError(`USPS sign-in failed (${res.status}). ${describeError(body)}`.trim(), res.status, body);
  }
  const token = (body as { access_token?: unknown } | null)?.access_token;
  if (typeof token !== "string" || !token) {
    throw new UspsApiError("USPS sign-in returned no access token.", res.status, body);
  }
  const expiresIn = Number((body as { expires_in?: unknown }).expires_in);
  const ttlMs = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn * 1000 : 8 * 60 * 60_000;
  oauthCache = { value: token, expiresAtMs: now + ttlMs, key };
  return token;
}

export async function getUspsPaymentAuthorizationToken(now = Date.now()): Promise<string> {
  const cfg = requireUspsConfig();
  const key = cacheKey(cfg);
  if (paymentCache && paymentCache.key === key && paymentCache.expiresAtMs > now) return paymentCache.value;
  const access = await getUspsAccessToken(now);
  const res = await fetch(`${cfg.apiBase}/payments/v3/payment-authorization`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${access}` },
    body: JSON.stringify({
      roles: [
        { roleName: "PAYER", CRID: cfg.crid, accountType: "EPS", accountNumber: cfg.epsAccountNumber },
        { roleName: "RATE_HOLDER", CRID: cfg.crid, accountType: "EPS", accountNumber: cfg.epsAccountNumber },
        { roleName: "LABEL_OWNER", CRID: cfg.crid, MID: cfg.mid, manifestMID: cfg.manifestMid },
      ],
    }),
  });
  const body = await readJsonSafe(res);
  if (!res.ok) {
    throw new UspsApiError(
      `USPS payment authorization failed (${res.status}). ${describeError(body)}`.trim(),
      res.status,
      body,
    );
  }
  const token = (body as { paymentAuthorizationToken?: unknown } | null)?.paymentAuthorizationToken;
  if (typeof token !== "string" || !token) {
    throw new UspsApiError("USPS payment authorization returned no token.", res.status, body);
  }
  paymentCache = { value: token, expiresAtMs: now + PAYMENT_TOKEN_TTL_MS, key };
  return token;
}

/** Authenticated request to a USPS API path such as `/prices/v3/base-rates/search`. */
export async function uspsFetch(
  path: string,
  init: RequestInit & { paymentAuthorization?: boolean } = {},
): Promise<Response> {
  const cfg = requireUspsConfig();
  const { paymentAuthorization, headers, ...rest } = init;
  const merged = new Headers(headers);
  merged.set("Authorization", `Bearer ${await getUspsAccessToken()}`);
  if (paymentAuthorization) {
    merged.set("X-Payment-Authorization-Token", await getUspsPaymentAuthorizationToken());
  }
  if (!merged.has("Accept")) merged.set("Accept", "application/json");
  return fetch(`${cfg.apiBase}${path}`, { ...rest, headers: merged });
}

/** Like `uspsFetch` but throws `UspsApiError` for non-2xx and returns parsed JSON. */
export async function uspsJson<T>(path: string, init: RequestInit & { paymentAuthorization?: boolean } = {}): Promise<T> {
  const res = await uspsFetch(path, init);
  const body = await readJsonSafe(res);
  if (!res.ok) {
    throw new UspsApiError(`USPS request failed (${res.status}). ${describeError(body)}`.trim(), res.status, body);
  }
  return body as T;
}

export { describeError as describeUspsError, readJsonSafe as readUspsJsonSafe };
