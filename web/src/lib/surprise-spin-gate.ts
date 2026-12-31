/**
 * Surprise Sets sell one spin at a time: while the seller has not answered Stash / Pass / Trade for a
 * buyer's spin, nobody else can buy a spin from the same set. Without this, a second buyer could pay (and
 * draw a unit) while the first buyer's results are still being picked, which also changes the odds.
 */
type CountDb = {
  liveItemVariantPurchase: {
    count: (args: {
      where: {
        liveRoomItemId: string;
        paymentStatus: "paid";
        revealDecidedAt: null;
        OR: Array<{ revealedLabel: { not: null } } | { revealHeldLabels: { isEmpty: false } }>;
      };
    }) => Promise<number>;
  };
};

export const SURPRISE_SPIN_IN_PROGRESS_MESSAGE =
  "The seller is finishing the last spin. Try again in a moment.";

/** True while a paid spin on this item is still waiting on the seller's Stash / Pass / Trade answer. */
export async function surpriseSpinInProgress(db: CountDb, liveRoomItemId: string): Promise<boolean> {
  const open = await db.liveItemVariantPurchase.count({
    where: {
      liveRoomItemId,
      paymentStatus: "paid",
      revealDecidedAt: null,
      OR: [{ revealedLabel: { not: null } }, { revealHeldLabels: { isEmpty: false } }],
    },
  });
  return open > 0;
}
