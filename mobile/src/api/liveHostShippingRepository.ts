import { fetchWebApiMobileWithSellerAuth } from '../lib/resolveSellerAccessToken';
import { resolveLiveHostDefaultShippingProfileId } from '../lib/liveShowCategoryShippingProfile';
import { LIVE_SHIPPING_DEFAULT_CAP_CENTS, type LiveShippingMode } from '../lib/liveShippingMode';

export type LiveHostShippingProfileOption = {
  id: string;
  name: string;
  sourceSlug?: string;
  isDefault?: boolean;
  defaultWeightOz?: number;
  defaultLengthIn?: number;
  defaultWidthIn?: number;
  defaultHeightIn?: number;
  incrementalWeightOz?: number | null;
};

export type LiveHostShippingDashboard = {
  room: {
    category?: string | null;
    defaultShippingProfileId: string | null;
    defaultSellerShippingProfileId: string | null;
    shippingMode?: LiveShippingMode;
    shippingCapCents?: number | null;
    status?: string;
  };
  profiles: LiveHostShippingProfileOption[];
  sellerProfiles: LiveHostShippingProfileOption[];
};

export async function fetchSellerShippingProfiles(
  accessToken: string,
): Promise<LiveHostShippingProfileOption[]> {
  const res = await fetchWebApiMobileWithSellerAuth('/api/account/seller/shipping-profiles', accessToken);
  if (res.status === 401) {
    throw new Error('Session expired. Sign in again to load shipping profiles.');
  }
  if (!res.ok) {
    throw new Error('Could not load shipping profiles from the server.');
  }
  const body = (await res.json().catch(() => null)) as {
    profiles?: LiveHostShippingProfileOption[];
  } | null;
  return Array.isArray(body?.profiles) ? body.profiles : [];
}

export async function fetchLiveHostShippingDashboard(
  accessToken: string,
  liveRoomId: string,
): Promise<LiveHostShippingDashboard | null> {
  const res = await fetchWebApiMobileWithSellerAuth(
    `/api/live-rooms/${encodeURIComponent(liveRoomId)}/host-shipping`,
    accessToken,
  );
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as LiveHostShippingDashboard | null;
  if (!body?.room) return null;
  return body;
}

export function liveHostShippingProfileOptions(dashboard: LiveHostShippingDashboard): LiveHostShippingProfileOption[] {
  return dashboard.sellerProfiles.length > 0 ? dashboard.sellerProfiles : dashboard.profiles;
}

export function liveHostDefaultProfileId(dashboard: LiveHostShippingDashboard): string {
  const options = liveHostShippingProfileOptions(dashboard);
  return resolveLiveHostDefaultShippingProfileId({
    profiles: options.map((p) => ({
      id: p.id,
      sourceSlug: p.sourceSlug ?? '',
      isDefault: p.isDefault,
    })),
    roomDefaultSellerShippingProfileId: dashboard.room.defaultSellerShippingProfileId,
    roomDefaultShippingProfileId: dashboard.room.defaultShippingProfileId,
    category: dashboard.room.category ?? null,
  });
}

/**
 * Change how buyers pay shipping for a show. Applies to future purchases only; the server keeps a
 * terms version so buyers see the new terms before their next purchase.
 */
export async function saveLiveHostShippingMode(
  accessToken: string,
  liveRoomId: string,
  mode: LiveShippingMode,
): Promise<void> {
  const res = await fetchWebApiMobileWithSellerAuth(
    `/api/live-rooms/${encodeURIComponent(liveRoomId)}/host-shipping`,
    accessToken,
    {
      method: 'PATCH',
      body: JSON.stringify({
        shippingMode: mode,
        shippingCapEnabled: mode === 'capped',
        shippingCapCents: mode === 'capped' ? LIVE_SHIPPING_DEFAULT_CAP_CENTS : null,
        freeShippingEnabled: mode === 'free',
        confirmFutureOnly: true,
        confirmTermsChange: true,
      }),
    },
  );
  if (res.status === 401) throw new Error('Session expired. Sign in again to change shipping.');
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) {
    throw new Error(typeof body?.error === 'string' && body.error ? body.error : 'Could not save shipping. Try again.');
  }
}
