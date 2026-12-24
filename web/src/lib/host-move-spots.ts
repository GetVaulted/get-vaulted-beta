/** Shapes + request builders for the seller "Move sold spots" flow (POST items/move-from-room). */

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

/** Step 1 — look only (nothing is written). Empty `itemIds` lists the movable lots in the old show. */
export function buildMovePreviewBody(sourceRoomId: string, itemIds: string[]) {
  return { sourceRoomId, itemIds };
}

/** Step 2 — do the move. `totals` must be the ones the seller just reviewed; the server refuses (409) if they changed. */
export function buildMoveConfirmBody(sourceRoomId: string, itemIds: string[], totals: MoveSoldSpotsPreview["totals"]) {
  return {
    sourceRoomId,
    itemIds,
    confirm: true,
    expect: {
      items: totals.items,
      paidSpots: totals.paidSpots,
      pendingSpots: totals.pendingSpots,
      buyers: totals.buyers,
    },
  };
}

/** Only lots that actually have sold spots can move. */
export function movableLots(items: MoveSoldSpotsPreview["items"]) {
  return items.filter((i) => i.paidSpots > 0);
}

/** Only an ended show can give up its sold spots. */
export function endedShowsOnly<T extends { id: string; status: string }>(rooms: T[], currentRoomId: string): T[] {
  return rooms.filter((r) => r.id !== currentRoomId && r.status === "ended");
}
