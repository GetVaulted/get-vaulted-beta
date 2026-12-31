import { describe, expect, it } from 'vitest';
import { parseSurpriseDecisions } from './surpriseDecisions';

describe('parseSurpriseDecisions', () => {
  it('keeps what the app had when the server did not send the field', () => {
    expect(parseSurpriseDecisions(undefined)).toBeNull();
    expect(parseSurpriseDecisions('nope')).toBeNull();
  });

  it('reads the spin, the earlier results and what can be traded', () => {
    const out = parseSurpriseDecisions([
      {
        purchaseId: 'p1',
        liveRoomItemId: 'item',
        itemTitle: 'Mystery set',
        buyerUsername: 'kim',
        current: { label: 'Pack (1 of 4)', name: 'Pack' },
        earlier: [{ label: 'Chase (2 of 3)', name: 'Chase' }],
        tradeOptions: [{ purchaseId: 'p0', label: 'Pack (3 of 4)', name: 'Pack' }],
      },
    ]);
    expect(out).toEqual([
      {
        purchaseId: 'p1',
        liveRoomItemId: 'item',
        itemTitle: 'Mystery set',
        buyerUsername: 'kim',
        current: { label: 'Pack (1 of 4)', name: 'Pack' },
        earlier: [{ label: 'Chase (2 of 3)', name: 'Chase' }],
        tradeOptions: [{ purchaseId: 'p0', label: 'Pack (3 of 4)', name: 'Pack' }],
      },
    ]);
  });

  it('skips broken rows and fills in friendly defaults', () => {
    const out = parseSurpriseDecisions([
      null,
      { purchaseId: '', current: { label: 'x' } },
      { purchaseId: 'p2', current: { label: 'Chase (1 of 3)' }, tradeOptions: [{ label: 'no id' }, { purchaseId: 'p9', label: 'Pack (1 of 4)' }] },
    ]);
    expect(out).toEqual([
      {
        purchaseId: 'p2',
        liveRoomItemId: '',
        itemTitle: 'Surprise Set',
        buyerUsername: 'buyer',
        current: { label: 'Chase (1 of 3)', name: 'Chase (1 of 3)' },
        earlier: [],
        tradeOptions: [{ purchaseId: 'p9', label: 'Pack (1 of 4)', name: 'Pack (1 of 4)' }],
      },
    ]);
  });

  it('an empty list means nothing is waiting', () => {
    expect(parseSurpriseDecisions([])).toEqual([]);
  });
});
