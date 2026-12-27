/**
 * USPS direct-integration settings, read from environment variables (Netlify → Site configuration →
 * Environment variables). Nothing here is ever logged or returned to a browser.
 *
 * Required:
 *   USPS_CLIENT_ID            Consumer Key of your app in the USPS Customer Onboarding Portal
 *   USPS_CLIENT_SECRET        Consumer Secret of that app
 *   USPS_CRID                 Your Customer Registration ID
 *   USPS_MID                  Your Mailer ID (the label owner)
 *   USPS_EPS_ACCOUNT_NUMBER   Your Enterprise Payment account number (postage is paid from it)
 * Optional:
 *   USPS_MANIFEST_MID         Manifest Mailer ID (defaults to USPS_MID)
 *   USPS_API_BASE             https://apis.usps.com (default) or https://apis-tem.usps.com for the test environment
 *   USPS_PRICE_TYPE           COMMERCIAL (default), CONTRACT or RETAIL
 */
export type UspsConfig = {
  apiBase: string;
  clientId: string;
  clientSecret: string;
  crid: string;
  mid: string;
  manifestMid: string;
  epsAccountNumber: string;
  priceType: "COMMERCIAL" | "CONTRACT" | "RETAIL";
};

type Env = Record<string, string | undefined>;

export const USPS_REQUIRED_SETTINGS = [
  "USPS_CLIENT_ID",
  "USPS_CLIENT_SECRET",
  "USPS_CRID",
  "USPS_MID",
  "USPS_EPS_ACCOUNT_NUMBER",
] as const;

export const USPS_PRODUCTION_BASE = "https://apis.usps.com";
export const USPS_TEST_BASE = "https://apis-tem.usps.com";

function clean(v: string | undefined): string {
  return (v ?? "").trim();
}

/** Names of required settings that are not filled in yet (never their values). */
export function missingUspsSettings(env: Env = process.env): string[] {
  return USPS_REQUIRED_SETTINGS.filter((name) => !clean(env[name]));
}

export function readUspsConfig(env: Env = process.env): UspsConfig | null {
  if (missingUspsSettings(env).length > 0) return null;
  const base = clean(env.USPS_API_BASE).replace(/\/+$/, "") || USPS_PRODUCTION_BASE;
  const priceRaw = clean(env.USPS_PRICE_TYPE).toUpperCase();
  const priceType = priceRaw === "CONTRACT" || priceRaw === "RETAIL" ? priceRaw : "COMMERCIAL";
  const mid = clean(env.USPS_MID);
  return {
    apiBase: base,
    clientId: clean(env.USPS_CLIENT_ID),
    clientSecret: clean(env.USPS_CLIENT_SECRET),
    crid: clean(env.USPS_CRID),
    mid,
    manifestMid: clean(env.USPS_MANIFEST_MID) || mid,
    epsAccountNumber: clean(env.USPS_EPS_ACCOUNT_NUMBER),
    priceType,
  };
}

export function isUspsConfigured(env: Env = process.env): boolean {
  return readUspsConfig(env) !== null;
}

/** True when pointed at USPS's test environment (apis-tem), where no real postage is bought. */
export function isUspsTestEnvironment(env: Env = process.env): boolean {
  return clean(env.USPS_API_BASE).includes("apis-tem.");
}
