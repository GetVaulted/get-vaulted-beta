import { describe, expect, it } from 'vitest';
import { initialSurpriseSetDraftRows, surpriseSetDraftRowsToItems } from './surpriseSetDraft';
import { validateQuickLiveLot, emptyQuickLiveLotInput } from './liveAuctionPricing';

describe('surpriseSetDraftRowsToItems', () => {
  it('starts with two empty rows and ignores unnamed rows', () => {
    const rows = initialSurpriseSetDraftRows();
    expect(rows).toHaveLength(2);
    expect(surpriseSetDraftRowsToItems(rows)).toEqual([]);
  });

  it('turns text into numbers and omits a blank weight', () => {
    const rows = initialSurpriseSetDraftRows();
    rows[0] = { ...rows[0]!, name: 'Charizard ex', quantity: '2', msrp: '40', weight: '1.5' };
    rows[1] = { ...rows[1]!, name: 'Pack', quantity: '8', msrp: '5.5', weight: '' };
    expect(surpriseSetDraftRowsToItems(rows)).toEqual([
      { name: 'Charizard ex', quantity: 2, msrpUsd: 40, weightOz: 1.5 },
      { name: 'Pack', quantity: 8, msrpUsd: 5.5 },
    ]);
  });
});

describe('validateQuickLiveLot surprise_set', () => {
  const base = { ...emptyQuickLiveLotInput(), title: 'Pokemon surprise set', saleType: 'surprise_set' as const, price: '20' };
  const items = [
    { name: 'Common', quantity: 18, msrpUsd: 3 },
    { name: 'Chase', quantity: 2, msrpUsd: 200 },
  ];

  it('builds one random "Surprise unit" variant sized to the total units, with no price floor', () => {
    const r = validateQuickLiveLot({ ...base, surpriseSetItems: items });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.values.salesFormat).toBe('player_selection');
      expect(r.values.variantAssignmentMode).toBe('random');
      expect(r.values.variants).toHaveLength(1);
      expect(r.values.variants?.[0]).toMatchObject({ label: 'Surprise unit', priceUsd: 20, quantityInitial: 20 });
      expect(r.values.surpriseSetItems).toHaveLength(2);
      expect(r.values.maxLabelWeightOz).toBeNull();
    }
  });

  it('needs a price and valid items', () => {
    expect(validateQuickLiveLot({ ...base, price: '', surpriseSetItems: items }).ok).toBe(false);
    expect(validateQuickLiveLot({ ...base, surpriseSetItems: [items[0]!] }).ok).toBe(false);
  });

  it('validates the max ounces per label', () => {
    expect(validateQuickLiveLot({ ...base, surpriseSetItems: items, surpriseMaxLabelOz: '5' }).ok).toBe(false);
    const ok = validateQuickLiveLot({ ...base, surpriseSetItems: items, surpriseMaxLabelOz: '120' });
    expect(ok.ok && ok.values.maxLabelWeightOz).toBe(120);
  });
});
