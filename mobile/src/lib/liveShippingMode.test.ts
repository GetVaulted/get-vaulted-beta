import { describe, expect, it } from 'vitest';
import { createShippingFieldsForMode, shippingChangeRaisesBuyerCost } from './liveShippingMode';

describe('createShippingFieldsForMode', () => {
  it('free clears the cap and sets the free flag', () => {
    expect(createShippingFieldsForMode('free')).toEqual({
      shippingMode: 'free',
      shippingCapEnabled: false,
      shippingCapCents: null,
      freeShippingEnabled: true,
    });
  });
  it('capped carries the $9.99 default', () => {
    expect(createShippingFieldsForMode('capped').shippingCapCents).toBe(999);
    expect(createShippingFieldsForMode('capped').freeShippingEnabled).toBe(false);
  });
  it('calculated has neither', () => {
    const f = createShippingFieldsForMode('calculated');
    expect(f.shippingCapEnabled).toBe(false);
    expect(f.freeShippingEnabled).toBe(false);
  });
});

describe('shippingChangeRaisesBuyerCost', () => {
  it('switching to free never raises cost', () => {
    expect(shippingChangeRaisesBuyerCost('capped', 'free', 999, null)).toBe(false);
    expect(shippingChangeRaisesBuyerCost('calculated', 'free', null, null)).toBe(false);
  });
  it('switching to calculated or from free to capped raises cost', () => {
    expect(shippingChangeRaisesBuyerCost('capped', 'calculated', 999, null)).toBe(true);
    expect(shippingChangeRaisesBuyerCost('free', 'capped', null, 999)).toBe(true);
  });
  it('calculated to capped lowers cost', () => {
    expect(shippingChangeRaisesBuyerCost('calculated', 'capped', null, 999)).toBe(false);
  });
});
