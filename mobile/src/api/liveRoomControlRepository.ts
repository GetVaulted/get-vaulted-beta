import { fetchWebApiMobileWithSellerAuth } from '../lib/resolveSellerAccessToken';
import type { LiveRoomHostDetail } from './liveHostRepository';
import { buildDivisionalSupplyVariants } from '../lib/liveBreakPresets';

export type LiveRoomItemRow = {
  id: string;
  title: string;
  displayTitle?: string;
  progressLabel?: string | null;
  quantityInitial?: number;
  soldQuantity?: number;
  remainingQuantity?: number;
  currentUnitNumber?: number | null;
  status: 'queued' | 'active' | 'sold' | 'skipped';
  listingId?: string | null;
  imageUrl?: string;
  quantity?: number;
  currentBidUsd: number | null;
  startingBidUsd: number | null;
  bidIncrementUsd?: number | null;
  reservePriceUsd?: number | null;
  priceUsd: number | null;
  biddingOpen: boolean;
  auctionEndsAt: string | null;
  lastHighBidderId?: string | null;
  lastHighBidderUsername?: string | null;
  activeSpotCommerceMode?: 'fixed' | 'auction' | null;
  auctionVariantId?: string | null;
  itemVersion?: number;
  sortOrder: number;
  salesFormat?: 'auction' | 'buy_now' | 'variant_selection' | 'team_break' | 'player_selection';
  variantAssignmentMode?: 'pick' | 'random' | 'draft';
  /** Present on Surprise Sets (names + counts only; MSRP is never sent). */
  surpriseSetItems?: Array<{ name: string; quantity: number }> | null;
  /** ISO — all spots sold; host can begin break. */
  variantBreakReadyAt?: string | null;
  /** ISO — host started the physical break / rip. */
  variantBreakBeganAt?: string | null;
  randomSpotClaims?: { label: string; buyerUsername: string }[];
  teamBoardMisc?: boolean;
  teamBoardNcaa?: boolean;
  variants?: {
    id: string;
    label: string;
    priceUsd: number;
    quantityRemaining: number;
    soldCount?: number;
    isHot: boolean;
    status: string;
    buyerUsername: string | null;
    color?: string | null;
    sortOrder?: number;
  }[];
};

function apiErrorMessage(res: Response, body: unknown): string {
  if (body && typeof body === 'object') {
    const o = body as { error?: string; code?: string };
    if (o.code === 'LIVE_COMING_SOON' || res.status === 503) {
      return 'Live is disabled on this server. Redeploy beta or set LIVE_MARKETPLACE_ENABLED=1.';
    }
    if (typeof o.error === 'string' && o.error.trim()) return o.error.trim();
  }
  return `Request failed (${res.status})`;
}

async function controlFetch(
  path: string,
  accessToken: string,
  init?: RequestInit,
): Promise<Response> {
  return fetchWebApiMobileWithSellerAuth(path, accessToken, init);
}

export async function fetchLiveRoomDetailWithItems(
  accessToken: string,
  roomId: string,
): Promise<LiveRoomHostDetail & { items: LiveRoomItemRow[]; activeItem: LiveRoomItemRow | null }> {
  const res = await controlFetch(`/api/live-rooms/${encodeURIComponent(roomId)}`, accessToken);
  let j: { room?: LiveRoomHostDetail & { items?: LiveRoomItemRow[]; activeItem?: LiveRoomItemRow | null } } =
    {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  if (!j.room?.id) throw new Error('Room not found.');
  const items = Array.isArray(j.room.items) ? j.room.items : [];
  return {
    ...j.room,
    items,
    activeItem: j.room.activeItem ?? items.find((i) => i.status === 'active') ?? null,
  };
}

export async function createLiveRoomQueueItem(
  accessToken: string,
  roomId: string,
  input: {
    title: string;
    imageUrl?: string;
    salesFormat?: 'auction' | 'buy_now' | 'variant_selection' | 'team_break' | 'player_selection';
    listingId?: string | null;
    quantity?: number | null;
    startingBidUsd?: number | null;
    reservePriceUsd?: number | null;
    priceUsd?: number | null;
    variants?: Array<{
      label: string;
      priceUsd: number;
      quantityInitial?: number;
      sortOrder?: number;
      color?: string;
      isHot?: boolean;
    }>;
    variantAssignmentMode?: 'pick' | 'random' | 'draft';
    sellerShippingProfileId?: string | null;
    shippingProfileId?: string | null;
    teamBoardNcaa?: boolean;
    teamBoardLeagueExtras?: string[];
    customRandomPoolLabels?: string[] | null;
    surpriseSetItems?: Array<{ name: string; quantity: number; msrpUsd: number; weightOz?: number }> | null;
    maxLabelWeightOz?: number | null;
  },
): Promise<string> {
  const body: Record<string, unknown> = {
    title: input.title.trim(),
    imageUrl: input.imageUrl?.trim() ?? '',
    listingId: input.listingId ?? null,
    quantity: input.quantity ?? 1,
    startingBidUsd: input.startingBidUsd ?? null,
    reservePriceUsd: input.reservePriceUsd ?? null,
    priceUsd: input.priceUsd ?? null,
  };
  if (input.salesFormat) {
    body.salesFormat = input.salesFormat;
  } else if (!input.listingId) {
    body.salesFormat = 'auction';
  }
  if (input.variantAssignmentMode) {
    body.variantAssignmentMode = input.variantAssignmentMode;
  }
  if (input.variants?.length) {
    body.variants = input.variants;
  }
  if (input.teamBoardNcaa === true) {
    body.teamBoardNcaa = true;
  }
  if (input.teamBoardLeagueExtras?.length) {
    body.teamBoardLeagueExtras = input.teamBoardLeagueExtras;
  }
  if (input.customRandomPoolLabels?.length) {
    body.customRandomPoolLabels = input.customRandomPoolLabels;
  }
  if (input.surpriseSetItems?.length) {
    body.surpriseSetItems = input.surpriseSetItems;
    if (input.maxLabelWeightOz != null) body.maxLabelWeightOz = input.maxLabelWeightOz;
  }
  if (input.sellerShippingProfileId?.trim()) {
    body.sellerShippingProfileId = input.sellerShippingProfileId.trim();
  } else if (input.shippingProfileId?.trim()) {
    body.shippingProfileId = input.shippingProfileId.trim();
  }
  const res = await controlFetch(`/api/live-rooms/${encodeURIComponent(roomId)}/items`, accessToken, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  let j: unknown;
  try {
    j = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  const id = (j as { id?: string } | null)?.id?.trim();
  if (!id) throw new Error('Queue item saved but the server did not return an id. Pull to refresh.');
  return id;
}

export type LiveShopInventoryListing = {
  id: string;
  title: string;
  imageUrl: string;
  priceUsd: number | null;
  startingBidUsd: number | null;
  buyingFormat: string;
  status: string;
  inventoryChannel: 'marketplace' | 'live_show';
  alreadyInQueue: boolean;
  inventoryHeld: boolean;
  available: boolean;
};

export async function fetchLiveRoomShopInventory(
  accessToken: string,
  roomId: string,
): Promise<LiveShopInventoryListing[]> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(roomId)}/shop-inventory`,
    accessToken,
  );
  let j: { listings?: LiveShopInventoryListing[]; error?: string } = {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  return Array.isArray(j.listings) ? j.listings : [];
}

export type PriorLiveRoomOption = {
  id: string;
  title: string;
  status: string;
};

export async function fetchPriorLiveRoomsForCopy(
  accessToken: string,
  currentRoomId: string,
): Promise<PriorLiveRoomOption[]> {
  const res = await controlFetch(`/api/live-rooms?mine=1&includeEnded=1&limit=40`, accessToken);
  let j: { rooms?: PriorLiveRoomOption[]; error?: string } = {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  return (Array.isArray(j.rooms) ? j.rooms : []).filter((r) => r.id && r.id !== currentRoomId);
}

export async function importLiveRoomItemsFromRoom(
  accessToken: string,
  roomId: string,
  sourceRoomId: string,
): Promise<{ imported: number; skipped: number; sourceTitle?: string }> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(roomId)}/items/import-from-room`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ sourceRoomId }),
    },
  );
  let j: { imported?: number; skipped?: number; sourceTitle?: string; error?: string } = {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  return {
    imported: typeof j.imported === 'number' ? j.imported : 0,
    skipped: typeof j.skipped === 'number' ? j.skipped : 0,
    sourceTitle: j.sourceTitle,
  };
}

export type MoveSoldSpotsPreview = {
  from: { id: string; title: string; status: string };
  to: { id: string; title: string; status: string };
  items: { id: string; title: string; paidSpots: number; pendingSpots: number; bids: number; moving: boolean }[];
  buyers: { username: string; spots: number }[];
  totals: { items: number; paidSpots: number; pendingSpots: number; bids: number; buyers: number };
  willLinkContinuation: boolean;
  blockers: string[];
  warnings: string[];
};

/**
 * Seller "Move sold spots" — step 1: look at what would move (writes nothing). Pass no `itemIds` to
 * list the lots in the old show; pass the picked lots to get blockers, warnings, and totals for them.
 */
export async function previewMoveSoldSpots(
  accessToken: string,
  roomId: string,
  sourceRoomId: string,
  itemIds: string[],
): Promise<MoveSoldSpotsPreview> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(roomId)}/items/move-from-room`,
    accessToken,
    { method: 'POST', body: JSON.stringify({ sourceRoomId, itemIds }) },
  );
  let j: { preview?: MoveSoldSpotsPreview; error?: string } = {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok || !j.preview) throw new Error(apiErrorMessage(res, j));
  return j.preview;
}

/** Seller "Move sold spots" — step 2: do the move. `totals` must be the ones the seller just reviewed. */
export async function moveSoldSpotsFromRoom(
  accessToken: string,
  roomId: string,
  sourceRoomId: string,
  itemIds: string[],
  totals: MoveSoldSpotsPreview['totals'],
): Promise<{ moved: { items: number; purchases: number }; sourceTitle?: string }> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(roomId)}/items/move-from-room`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        sourceRoomId,
        itemIds,
        confirm: true,
        expect: {
          items: totals.items,
          paidSpots: totals.paidSpots,
          pendingSpots: totals.pendingSpots,
          buyers: totals.buyers,
        },
      }),
    },
  );
  let j: { moved?: { items?: number; purchases?: number }; sourceTitle?: string; error?: string } = {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  return {
    moved: { items: j.moved?.items ?? 0, purchases: j.moved?.purchases ?? 0 },
    sourceTitle: j.sourceTitle,
  };
}

export async function patchLiveRoomItem(
  accessToken: string,
  roomId: string,
  itemId: string,
  body: Record<string, unknown>,
): Promise<void> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(roomId)}/items/${encodeURIComponent(itemId)}`,
    accessToken,
    { method: 'PATCH', body: JSON.stringify(body) },
  );
  let j: unknown;
  try {
    j = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
}

export async function patchLiveItemVariants(
  accessToken: string,
  roomId: string,
  itemId: string,
  updates: Array<{ id: string; priceUsd?: number; isHot?: boolean }>,
): Promise<void> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(roomId)}/items/${encodeURIComponent(itemId)}/variants`,
    accessToken,
    { method: 'PATCH', body: JSON.stringify({ updates }) },
  );
  let j: unknown;
  try {
    j = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
}

/**
 * One-click "Divisional Supply": appends 8 more spots (one per real NFL division, labeled with
 * a " Supply" suffix) to a live Pick Your Team or Pick Division board, once its main board has
 * sold out. Reuses the same variants endpoint as `appendLiveItemSupplementalVariants` — no new
 * backend route needed, since the endpoint already accepts an explicit `variants` array.
 */
export async function appendDivisionalSupplyVariants(
  accessToken: string,
  roomId: string,
  itemId: string,
  priceUsd: number,
): Promise<void> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(roomId)}/items/${encodeURIComponent(itemId)}/variants`,
    accessToken,
    { method: 'POST', body: JSON.stringify({ variants: buildDivisionalSupplyVariants(priceUsd) }) },
  );
  let j: unknown;
  try {
    j = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
}

/** Add brand-new named spots to a live team/division break board (e.g. "Extra random" fillers). */
export async function appendLiveItemSupplementalVariants(
  accessToken: string,
  roomId: string,
  itemId: string,
  supplemental: {
    name: string;
    priceUsd: number;
    spotCount: number;
    feedsIntoTitle: string;
  },
): Promise<void> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(roomId)}/items/${encodeURIComponent(itemId)}/variants`,
    accessToken,
    { method: 'POST', body: JSON.stringify({ supplemental }) },
  );
  let j: unknown;
  try {
    j = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
}

/** Host team board: mark a PYT/PYD team sold via off-platform settlement (seller owes platform fee). */
export async function manualAssignLiveItemVariant(args: {
  accessToken: string;
  roomId: string;
  itemId: string;
  variantId: string;
  username: string;
  priceUsd: number;
  settlementMethod: string;
  zeroReason?: string;
  note?: string;
}): Promise<{
  buyerUsername: string;
  label: string;
  totalUsd: number;
  purchaseId: string;
  platformFeeCents: number;
  platformFeePercent: number;
  platformFeeStatus: string;
  platformFeeDue: boolean;
}> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/items/${encodeURIComponent(args.itemId)}/variants/${encodeURIComponent(args.variantId)}/manual-assign`,
    args.accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        username: args.username,
        priceUsd: args.priceUsd,
        settlementMethod: args.settlementMethod,
        ...(args.zeroReason ? { zeroReason: args.zeroReason } : {}),
        ...(args.note?.trim() ? { note: args.note.trim() } : {}),
      }),
    },
  );
  let j: {
    error?: string;
    buyerUsername?: string;
    label?: string;
    totalUsd?: number;
    purchaseId?: string;
    platformFeeCents?: number;
    platformFeePercent?: number;
    platformFeeStatus?: string;
    platformFeeDue?: boolean;
  } = {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  return {
    buyerUsername: j.buyerUsername?.trim() || args.username.replace(/^@+/, ''),
    label: j.label?.trim() || 'Team',
    totalUsd: typeof j.totalUsd === 'number' ? j.totalUsd : 0,
    purchaseId: j.purchaseId?.trim() || '',
    platformFeeCents: typeof j.platformFeeCents === 'number' ? j.platformFeeCents : 0,
    platformFeePercent: typeof j.platformFeePercent === 'number' ? j.platformFeePercent : 0,
    platformFeeStatus: j.platformFeeStatus?.trim() || 'waived',
    platformFeeDue: Boolean(j.platformFeeDue),
  };
}

/** Host pays Get Vaulted platform fee for an off-platform mark-sold sale. */
export async function createOffPlatformPlatformFeeCheckout(args: {
  accessToken: string;
  roomId: string;
  purchaseId: string;
}): Promise<{ url: string | null; alreadyPaid: boolean; feeUsd: number }> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/off-platform-fees/${encodeURIComponent(args.purchaseId)}/checkout`,
    args.accessToken,
    { method: 'POST', body: JSON.stringify({}) },
  );
  let j: { error?: string; url?: string | null; alreadyPaid?: boolean; feeUsd?: number } = {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  return {
    url: typeof j.url === 'string' && j.url.trim() ? j.url.trim() : null,
    alreadyPaid: Boolean(j.alreadyPaid),
    feeUsd: typeof j.feeUsd === 'number' ? j.feeUsd : 0,
  };
}

/** Host team board: remove a team without recording a sale or Show sales amount. */
export async function retireLiveItemVariant(args: {
  accessToken: string;
  roomId: string;
  itemId: string;
  variantId: string;
}): Promise<{ label: string }> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/items/${encodeURIComponent(args.itemId)}/variants/${encodeURIComponent(args.variantId)}/retire`,
    args.accessToken,
    { method: 'POST', body: JSON.stringify({}) },
  );
  let j: { error?: string; label?: string } = {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  return { label: j.label?.trim() || 'Team' };
}

/** Host team board: bring an unavailable team back (e.g. for a late supp sale). */
export async function restoreLiveItemVariant(args: {
  accessToken: string;
  roomId: string;
  itemId: string;
  variantId: string;
}): Promise<{ label: string; quantityRemaining: number; alreadyOpen: boolean }> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/items/${encodeURIComponent(args.itemId)}/variants/${encodeURIComponent(args.variantId)}/restore`,
    args.accessToken,
    { method: 'POST', body: JSON.stringify({}) },
  );
  let j: { error?: string; label?: string; quantityRemaining?: number; alreadyOpen?: boolean } = {};
  try {
    j = (await res.json()) as typeof j;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  return {
    label: j.label?.trim() || 'Team',
    quantityRemaining: typeof j.quantityRemaining === 'number' ? j.quantityRemaining : 1,
    alreadyOpen: Boolean(j.alreadyOpen),
  };
}

export async function deleteLiveRoomQueueItem(
  accessToken: string,
  roomId: string,
  itemId: string,
): Promise<void> {
  const res = await controlFetch(
    `/api/live-rooms/${encodeURIComponent(roomId)}/items/${encodeURIComponent(itemId)}`,
    accessToken,
    { method: 'DELETE' },
  );
  let j: unknown;
  try {
    j = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
}

async function surpriseToolRequest<T>(path: string, accessToken: string, init: RequestInit, parse: (j: Record<string, unknown>) => T): Promise<T> {
  const res = await controlFetch(path, accessToken, init);
  let j: Record<string, unknown> = {};
  try {
    j = (await res.json()) as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(apiErrorMessage(res, j));
  return parse(j);
}

/** Surprise Set: take the unit a buyer drew back out (it returns to the pool; the spin stays paid, no refund). */
export function takeOutSurpriseUnit(args: { accessToken: string; roomId: string; purchaseId: string }): Promise<void> {
  return surpriseToolRequest(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/reveals/${encodeURIComponent(args.purchaseId)}/take-out`,
    args.accessToken,
    { method: 'POST', body: JSON.stringify({}) },
    () => undefined,
  );
}

/** Surprise Set: draw again for the same paid spin (same price). */
export function respinSurpriseUnit(args: { accessToken: string; roomId: string; purchaseId: string }): Promise<{ label: string | null }> {
  return surpriseToolRequest(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/reveals/${encodeURIComponent(args.purchaseId)}/respin`,
    args.accessToken,
    { method: 'POST', body: JSON.stringify({}) },
    (j) => ({ label: typeof j.label === 'string' ? j.label : null }),
  );
}

/** Surprise Set prompt — STASH: keep a result for the buyer (the latest, or an earlier one this spin landed on). */
export function stashSurpriseUnit(args: { accessToken: string; roomId: string; purchaseId: string; label?: string | null }): Promise<{ label: string | null }> {
  return surpriseToolRequest(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/reveals/${encodeURIComponent(args.purchaseId)}/stash`,
    args.accessToken,
    { method: 'POST', body: JSON.stringify(args.label ? { label: args.label } : {}) },
    (j) => ({ label: typeof j.label === 'string' ? j.label : null }),
  );
}

/** Surprise Set prompt — PASS: spin again; the result it landed on is held aside so it can still be kept. */
export function passSurpriseUnit(args: { accessToken: string; roomId: string; purchaseId: string }): Promise<{ label: string | null }> {
  return surpriseToolRequest(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/reveals/${encodeURIComponent(args.purchaseId)}/pass`,
    args.accessToken,
    { method: 'POST', body: JSON.stringify({}) },
    (j) => ({ label: typeof j.label === 'string' ? j.label : null }),
  );
}

/** Surprise Set prompt — TRADE: hand back this result plus one stashed item for one new spin. */
export function tradeSurpriseUnits(args: { accessToken: string; roomId: string; purchaseId: string; otherPurchaseId: string }): Promise<{ label: string | null }> {
  return surpriseToolRequest(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/reveals/${encodeURIComponent(args.purchaseId)}/trade`,
    args.accessToken,
    { method: 'POST', body: JSON.stringify({ otherPurchaseId: args.otherPurchaseId }) },
    (j) => ({ label: typeof j.label === 'string' ? j.label : null }),
  );
}

export type SurpriseSetForHost = {
  title: string;
  unitPriceUsd: number;
  items: Array<{ name: string; quantity: number; msrpUsd: number; weightOz?: number; drawn: number }>;
  totalUnits: number;
  drawnUnits: number;
  payingNow: number;
};

/** The whole set with retail prices and weights (seller only). */
export function fetchSurpriseSetForHost(args: { accessToken: string; roomId: string; itemId: string }): Promise<SurpriseSetForHost> {
  return surpriseToolRequest(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/items/${encodeURIComponent(args.itemId)}/surprise-set`,
    args.accessToken,
    { method: 'GET' },
    (j) => j.set as SurpriseSetForHost,
  );
}

/** Replace the items still in a live Surprise Set. Units already drawn can't change. */
export function saveSurpriseSetItems(args: {
  accessToken: string;
  roomId: string;
  itemId: string;
  items: Array<{ name: string; quantity: number; msrpUsd: number; weightOz?: number }>;
}): Promise<void> {
  return surpriseToolRequest(
    `/api/live-rooms/${encodeURIComponent(args.roomId)}/items/${encodeURIComponent(args.itemId)}/surprise-set`,
    args.accessToken,
    { method: 'PATCH', body: JSON.stringify({ items: args.items }) },
    () => undefined,
  );
}
