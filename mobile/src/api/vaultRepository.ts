import { fetchWebApiAuthed } from '../lib/fetchWebApiAuthed';

export type VaultCard = {
  id: string;
  cardsightCardId: string;
  name: string;
  setName: string | null;
  releaseName: string | null;
  year: string | null;
  manufacturer: string | null;
  cardNumber: string | null;
  parallelName: string | null;
  gradeCompany: string | null;
  gradeValue: string | null;
  quantity: number;
  purchasePriceUsd: number | null;
  notes: string | null;
  valueUsd: number | null;
  valueLowUsd: number | null;
  valueHighUsd: number | null;
  valueSampleCount: number;
  valueStatus: string;
  lastSaleAt: string | null;
  valueUpdatedAt: string | null;
  createdAt: string;
};

export type VaultSummary = {
  cardCount: number;
  pricedCount: number;
  totalValueUsd: number;
  costBasisUsd: number;
};

export type VaultComp = {
  title: string;
  priceUsd: number;
  soldAt: string | null;
  source: string | null;
  url: string | null;
  imageUrl: string | null;
};

export type ScanDetection = {
  confidence: 'High' | 'Medium' | 'Low';
  cardsightCardId: string | null;
  name: string | null;
  number: string | null;
  year: string | null;
  manufacturer: string | null;
  releaseName: string | null;
  setName: string | null;
  segmentId: string | null;
  parallels: Array<{ id: string; name: string; numberedTo: number | null; confidence: string | null }>;
  grading: { company: string | null; grade: string | null; certNumber: string | null; confidence: string | null } | null;
};

export type VaultSegment = { id: string; name: string; shortname: string | null };

type ErrorBody = { error?: string };

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & ErrorBody;
  if (!res.ok) throw new Error((body as ErrorBody).error ?? fallback);
  return body;
}

export async function fetchVault(accessToken: string): Promise<{ cards: VaultCard[]; summary: VaultSummary; scannerEnabled: boolean }> {
  const res = await fetchWebApiAuthed('/api/vault/cards', accessToken);
  return readJson(res, 'Could not load your vault.');
}

export async function fetchVaultSegments(accessToken: string): Promise<{ enabled: boolean; segments: VaultSegment[] }> {
  const res = await fetchWebApiAuthed('/api/vault/segments', accessToken);
  return readJson(res, 'Could not load card categories.');
}

export async function scanCardPhoto(
  accessToken: string,
  localUri: string,
  segment: string | null,
): Promise<{ detections: ScanDetection[]; scansLeftToday: number }> {
  const form = new FormData();
  form.append('image', { uri: localUri, name: `card-${Date.now()}.jpg`, type: 'image/jpeg' } as unknown as Blob);
  if (segment) form.append('segment', segment);
  const res = await fetchWebApiAuthed('/api/vault/scan', accessToken, { method: 'POST', body: form }, { timeoutMs: 60_000 });
  return readJson(res, 'Could not read that card. Try again.');
}

export type AddVaultCardInput = {
  cardsightCardId: string;
  name: string;
  setName?: string | null;
  releaseName?: string | null;
  year?: string | null;
  manufacturer?: string | null;
  cardNumber?: string | null;
  parallelId?: string | null;
  parallelName?: string | null;
  gradeCompany?: string | null;
  gradeValue?: string | null;
  quantity?: number;
  purchasePriceUsd?: number | null;
  confidence?: string | null;
};

export async function addVaultCard(accessToken: string, input: AddVaultCardInput): Promise<{ card: VaultCard; merged: boolean }> {
  const res = await fetchWebApiAuthed(
    '/api/vault/cards',
    accessToken,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) },
    { timeoutMs: 45_000 },
  );
  return readJson(res, 'Could not add that card.');
}

export async function updateVaultCard(
  accessToken: string,
  id: string,
  patch: { quantity?: number; purchasePriceUsd?: number | null; notes?: string | null },
): Promise<VaultCard> {
  const res = await fetchWebApiAuthed(`/api/vault/cards/${encodeURIComponent(id)}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const body = await readJson<{ card: VaultCard }>(res, 'Could not save changes.');
  return body.card;
}

export async function deleteVaultCard(accessToken: string, id: string): Promise<void> {
  const res = await fetchWebApiAuthed(`/api/vault/cards/${encodeURIComponent(id)}`, accessToken, { method: 'DELETE' });
  await readJson<unknown>(res, 'Could not remove that card.');
}

export async function fetchVaultCardComps(
  accessToken: string,
  id: string,
): Promise<{ card: VaultCard; comps: VaultComp[]; asking?: VaultComp[]; note?: string }> {
  const res = await fetchWebApiAuthed(`/api/vault/cards/${encodeURIComponent(id)}/comps`, accessToken, undefined, {
    timeoutMs: 45_000,
  });
  return readJson(res, 'Could not load recent sales.');
}
