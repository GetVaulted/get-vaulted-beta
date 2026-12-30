/** Buyer shipping modes for a live show. Mirrors `LiveShowShippingMode` on the server. */
export type LiveShippingMode = 'calculated' | 'capped' | 'free';

/** Default per-buyer cap for "Capped" shows (cents). Same as the website default. */
export const LIVE_SHIPPING_DEFAULT_CAP_CENTS = 999;

export const LIVE_SHIPPING_MODE_OPTIONS: ReadonlyArray<{
  mode: LiveShippingMode;
  title: string;
  description: string;
}> = [
  {
    mode: 'capped',
    title: 'Capped shipping',
    description: 'Buyers pay shipping up to $9.99 total for the whole show. You cover anything over that.',
  },
  {
    mode: 'free',
    title: 'Free shipping',
    description: 'Buyers pay $0 shipping. You cover the postage on every order in this show.',
  },
  {
    mode: 'calculated',
    title: 'Calculated shipping',
    description: 'Buyers pay the real postage cost for what they buy.',
  },
];

export function liveShippingModeLabel(mode: LiveShippingMode | null | undefined): string {
  if (mode === 'free') return 'Free shipping';
  if (mode === 'calculated') return 'Calculated shipping';
  return 'Capped shipping';
}

/** Fields for POST /api/live-rooms that go with a shipping mode. */
export function createShippingFieldsForMode(mode: LiveShippingMode): {
  shippingMode: LiveShippingMode;
  shippingCapEnabled: boolean;
  shippingCapCents: number | null;
  freeShippingEnabled: boolean;
} {
  return {
    shippingMode: mode,
    shippingCapEnabled: mode === 'capped',
    shippingCapCents: mode === 'capped' ? LIVE_SHIPPING_DEFAULT_CAP_CENTS : null,
    freeShippingEnabled: mode === 'free',
  };
}

/**
 * True when a change could make buyers pay more than the terms they saw
 * (the server asks the seller to confirm these). Free is the most generous mode.
 */
export function shippingChangeRaisesBuyerCost(
  from: LiveShippingMode,
  to: LiveShippingMode,
  fromCapCents: number | null,
  toCapCents: number | null,
): boolean {
  if (from === to) {
    return to === 'capped' && fromCapCents != null && toCapCents != null && toCapCents > fromCapCents;
  }
  if (to === 'free') return false;
  if (to === 'calculated') return from === 'capped' || from === 'free';
  // to === 'capped'
  return from === 'free';
}
