/** A Surprise Set spin waiting on the seller's Stash / Pass / Trade answer. */
export type HostSurpriseDecision = {
  purchaseId: string;
  liveRoomItemId: string;
  itemTitle: string;
  buyerUsername: string;
  /** The result the spin is on right now. */
  current: { label: string; name: string };
  /** Earlier results this spin landed on and the seller passed on. Each can still be kept. */
  earlier: Array<{ label: string; name: string }>;
  /** Items this buyer already stashed from this set. Any one can be traded with the current result. */
  tradeOptions: Array<{ purchaseId: string; label: string; name: string }>;
};

function parseLabelName(raw: unknown): { label: string; name: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const label = typeof o.label === 'string' ? o.label.trim() : '';
  if (!label) return null;
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : label;
  return { label, name };
}

/** Returns null when the server did not send the field at all (an older server), so the app keeps what it had. */
export function parseSurpriseDecisions(raw: unknown): HostSurpriseDecision[] | null {
  if (!Array.isArray(raw)) return null;
  const out: HostSurpriseDecision[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const o = entry as Record<string, unknown>;
    const purchaseId = typeof o.purchaseId === 'string' ? o.purchaseId.trim() : '';
    const current = parseLabelName(o.current);
    if (!purchaseId || !current) continue;
    const earlier = (Array.isArray(o.earlier) ? o.earlier : [])
      .map(parseLabelName)
      .filter((e): e is { label: string; name: string } => e != null);
    const tradeOptions = (Array.isArray(o.tradeOptions) ? o.tradeOptions : [])
      .map((t) => {
        const base = parseLabelName(t);
        const id = t && typeof t === 'object' && typeof (t as Record<string, unknown>).purchaseId === 'string'
          ? ((t as Record<string, unknown>).purchaseId as string).trim()
          : '';
        return base && id ? { purchaseId: id, ...base } : null;
      })
      .filter((t): t is { purchaseId: string; label: string; name: string } => t != null);
    out.push({
      purchaseId,
      liveRoomItemId: typeof o.liveRoomItemId === 'string' ? o.liveRoomItemId : '',
      itemTitle: typeof o.itemTitle === 'string' && o.itemTitle.trim() ? o.itemTitle.trim() : 'Surprise Set',
      buyerUsername: typeof o.buyerUsername === 'string' && o.buyerUsername.trim() ? o.buyerUsername.trim() : 'buyer',
      current,
      earlier,
      tradeOptions,
    });
  }
  return out;
}
