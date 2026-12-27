/** Path that serves a stored USPS label. The token in it is the only access control (like a Shippo label link). */
export const USPS_LABEL_PATH_PREFIX = "/api/labels/usps/";

/** Prefix stored in Order.shippoTransactionId so USPS labels never get confused with Shippo ones. */
export const USPS_TRANSACTION_PREFIX = "usps:";

export function uspsTransactionId(trackingNumber: string): string {
  return `${USPS_TRANSACTION_PREFIX}${trackingNumber}`;
}

export function isUspsTransactionId(id: string | null | undefined): boolean {
  return Boolean(id?.trim().startsWith(USPS_TRANSACTION_PREFIX));
}

export function uspsTrackingNumberFromTransactionId(id: string | null | undefined): string | null {
  const v = id?.trim();
  if (!v || !v.startsWith(USPS_TRANSACTION_PREFIX)) return null;
  return v.slice(USPS_TRANSACTION_PREFIX.length) || null;
}

export function uspsTrackingUrl(trackingNumber: string): string {
  return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(trackingNumber)}`;
}

export function siteOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || process.env.NEXTAUTH_URL?.trim() || "https://shopgetvaulted.com";
  return raw.replace(/\/+$/, "");
}

export function isValidUspsLabelToken(token: string): boolean {
  return /^[a-f0-9]{64}$/.test(token);
}

export function buildUspsLabelUrl(token: string): string {
  return `${siteOrigin()}${USPS_LABEL_PATH_PREFIX}${token}`;
}

/** True when `raw` is one of our own USPS label links (used by the print page and the print proxy). */
export function isOwnUspsLabelUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const ownHost = new URL(siteOrigin()).hostname.toLowerCase();
    const host = u.hostname.toLowerCase();
    const hostOk = host === ownHost || host === "shopgetvaulted.com" || host === "www.shopgetvaulted.com";
    if (!hostOk) return false;
    if (!u.pathname.startsWith(USPS_LABEL_PATH_PREFIX)) return false;
    return isValidUspsLabelToken(u.pathname.slice(USPS_LABEL_PATH_PREFIX.length));
  } catch {
    return false;
  }
}
