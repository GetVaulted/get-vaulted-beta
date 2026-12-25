/**
 * Lets the network layer tell the phone-verification screen that the server just refused something
 * because the buyer's phone is not verified. The server flags the account in the same request, so
 * re-checking the status right away makes the verify screen appear immediately instead of the next time
 * the app returns to the foreground.
 */

const listeners = new Set<() => void>();

export function subscribePhoneVerificationRequired(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function notifyPhoneVerificationRequired(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* a listener must never break a network call */
    }
  }
}

/** True for the server's "verify your phone" refusal (HTTP 403 with this code in the JSON body). */
export function isPhoneVerificationRequiredResponse(status: number, bodyText: string): boolean {
  return status === 403 && bodyText.includes('"PHONE_VERIFICATION_REQUIRED"');
}
