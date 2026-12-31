/**
 * Surprise Sets sell one spin at a time. A buyer's turn runs from the moment they start paying until the
 * seller answers Stash / Pass / Trade, and nobody else can buy a spin from the same set during it.
 * Without this, a second buyer could pay (and draw a unit) while the first buyer's results are still being
 * picked, which also changes the odds.
 *
 * The turn is counted from the database, so it holds across servers:
 *  - a spin that is paid but not answered yet (it has a result, results held aside, or is still drawing);
 *  - a spin that is being paid right now (started in the last couple of minutes, so an abandoned checkout
 *    cannot block the set for long).
 * The purchase route also locks the item row first, so two buyers tapping in the same instant cannot
 * both slip through before either one's turn is recorded.
 */
type OpenSpin =
  | { paymentStatus: "paid"; revealDecidedAt: null; revealedLabel: { not: null } }
  | { paymentStatus: "paid"; revealDecidedAt: null; revealHeldLabels: { isEmpty: false } }
  | { paymentStatus: "paid"; revealDecidedAt: null; createdAt: { gte: Date } }
  | { paymentStatus: "pending_payment"; createdAt: { gte: Date } };

type CountDb = {
  liveItemVariantPurchase: {
    count: (args: { where: { liveRoomItemId: string; OR: OpenSpin[] } }) => Promise<number>;
  };
};

export const SURPRISE_SPIN_IN_PROGRESS_MESSAGE =
  "The seller is finishing the last spin. Try again in a moment.";

/** How long a started-but-unfinished payment (or a draw still running) holds the turn. */
export const SURPRISE_TURN_PAYMENT_WINDOW_MS = 120_000;

/** True while another buyer's spin on this item is being paid for, drawn, or waiting on the seller. */
export async function surpriseSpinInProgress(db: CountDb, liveRoomItemId: string, now: Date = new Date()): Promise<boolean> {
  const recent = new Date(now.getTime() - SURPRISE_TURN_PAYMENT_WINDOW_MS);
  const open = await db.liveItemVariantPurchase.count({
    where: {
      liveRoomItemId,
      OR: [
        { paymentStatus: "paid", revealDecidedAt: null, revealedLabel: { not: null } },
        { paymentStatus: "paid", revealDecidedAt: null, revealHeldLabels: { isEmpty: false } },
        { paymentStatus: "paid", revealDecidedAt: null, createdAt: { gte: recent } },
        { paymentStatus: "pending_payment", createdAt: { gte: recent } },
      ],
    },
  });
  return open > 0;
}
