import { describe, expect, it, vi } from 'vitest';
import {
  isPhoneVerificationRequiredResponse,
  notifyPhoneVerificationRequired,
  subscribePhoneVerificationRequired,
} from './phoneVerificationEvents';

describe('phone verification events', () => {
  it('recognises the server refusal only on a 403 with the code', () => {
    const body = '{"error":"Verify your phone number to bid, buy…","code":"PHONE_VERIFICATION_REQUIRED"}';
    expect(isPhoneVerificationRequiredResponse(403, body)).toBe(true);
    expect(isPhoneVerificationRequiredResponse(402, body)).toBe(false);
    expect(isPhoneVerificationRequiredResponse(403, '{"code":"PURCHASES_LOCKED"}')).toBe(false);
    expect(isPhoneVerificationRequiredResponse(200, body)).toBe(false);
  });

  it('notifies subscribers, stops after unsubscribe, and survives a throwing listener', () => {
    const a = vi.fn();
    const bad = vi.fn(() => {
      throw new Error('boom');
    });
    const offA = subscribePhoneVerificationRequired(a);
    const offBad = subscribePhoneVerificationRequired(bad);
    notifyPhoneVerificationRequired();
    expect(a).toHaveBeenCalledTimes(1);
    expect(bad).toHaveBeenCalledTimes(1);
    offA();
    offBad();
    notifyPhoneVerificationRequired();
    expect(a).toHaveBeenCalledTimes(1);
  });
});
