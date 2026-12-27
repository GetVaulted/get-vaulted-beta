import { prisma } from "@/lib/prisma";

/** Switches an owner can flip from /admin/settings. Add new ones here; the page renders from this list. */
export const ADMIN_SETTINGS = [
  {
    key: "seller_applications_enforced",
    label: "Require seller approval before selling",
    help: "When on, members must be approved (Seller Applications) before they can list or host shows. Grandfathered sellers keep access. Off by default.",
    envFallback: "SELLER_APPLICATIONS_ENFORCED",
  },
  {
    key: "live_video_use_cloudflare",
    label: "Use backup live video (Agora)",
    help: "When on, the in-app Play button sends video through Agora instead of AWS IVS, and buyers watch through Agora too (app version with Agora support required; older app versions show a message and sellers can use OBS or an RTMP app instead). Shows already running keep their provider. Off by default.",
    envFallback: "LIVE_VIDEO_USE_CLOUDFLARE",
  },
  {
    key: "shipping_labels_paused",
    label: "Pause shipping label purchases",
    help: "When on, nobody can buy a new shipping label (sales, live shows, trades). They see a 'shipping labels are being upgraded' message and nothing is bought or charged. Existing labels, printing and tracking keep working. Turn this on while switching to USPS labels. Off by default.",
    envFallback: "SHIPPING_LABELS_PAUSED",
  },
  {
    key: "use_usps_labels",
    label: "Buy shipping labels from USPS",
    help: "When on, new order labels are bought directly from USPS and Get Vaulted pays the postage (nothing is clawed back from the seller). When off, labels come from Shippo as before. Do NOT turn this on until the USPS keys pass 'Check USPS connection' and the rest of the USPS cutover is done. Off by default.",
    envFallback: "USE_USPS_LABELS",
  },
] as const;

export type AdminSettingKey = (typeof ADMIN_SETTINGS)[number]["key"];

export function parseBoolSetting(raw: string | null | undefined): boolean | null {
  if (raw == null) return null;
  const v = raw.trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes" || v === "on") return true;
  if (v === "0" || v === "false" || v === "no" || v === "off") return false;
  return null;
}

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; value: string | null }>();

export function clearAdminSettingCache() {
  cache.clear();
}

/** Raw stored value (null when never set). Cached 30s per server instance; never throws. */
export async function getStoredAdminSetting(key: AdminSettingKey, now = Date.now()): Promise<string | null> {
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  try {
    const row = await prisma.adminSetting.findUnique({ where: { key }, select: { value: true } });
    cache.set(key, { at: now, value: row?.value ?? null });
    return row?.value ?? null;
  } catch {
    return hit?.value ?? null;
  }
}

/** Effective boolean: the saved admin setting wins; otherwise the env var; otherwise false. */
export async function getBoolAdminSetting(key: AdminSettingKey): Promise<boolean> {
  const stored = parseBoolSetting(await getStoredAdminSetting(key));
  if (stored !== null) return stored;
  const def = ADMIN_SETTINGS.find((s) => s.key === key);
  return parseBoolSetting(def ? process.env[def.envFallback] : null) ?? false;
}
