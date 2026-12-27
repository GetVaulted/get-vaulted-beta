import { isUspsTestEnvironment, missingUspsSettings, readUspsConfig } from "@/lib/usps/config";
import { UspsApiError, getUspsAccessToken, getUspsPaymentAuthorizationToken, clearUspsTokenCache } from "@/lib/usps/client";

export type UspsCheckStep = { step: string; ok: boolean; detail: string };

export type UspsCheckResult = {
  ok: boolean;
  environment: "test" | "production" | "not_configured";
  steps: UspsCheckStep[];
};

/**
 * Safe end-to-end check of the USPS setup: settings present, sign-in works, and postage payment
 * authorization works. Buys nothing and never returns any secret.
 */
export async function checkUspsConnection(): Promise<UspsCheckResult> {
  const missing = missingUspsSettings();
  if (missing.length > 0 || !readUspsConfig()) {
    return {
      ok: false,
      environment: "not_configured",
      steps: [{ step: "Settings", ok: false, detail: `Still missing in Netlify: ${missing.join(", ")}` }],
    };
  }
  const environment = isUspsTestEnvironment() ? "test" : "production";
  const steps: UspsCheckStep[] = [
    { step: "Settings", ok: true, detail: `All required settings are filled in (${environment} environment).` },
  ];

  clearUspsTokenCache();
  try {
    await getUspsAccessToken();
    steps.push({ step: "USPS sign-in", ok: true, detail: "USPS accepted the client ID and secret." });
  } catch (e) {
    steps.push({ step: "USPS sign-in", ok: false, detail: e instanceof Error ? e.message : "Sign-in failed." });
    return { ok: false, environment, steps };
  }

  try {
    await getUspsPaymentAuthorizationToken();
    steps.push({
      step: "Postage payment",
      ok: true,
      detail: "USPS accepted the CRID, MID and Enterprise Payment account for buying labels.",
    });
  } catch (e) {
    const status = e instanceof UspsApiError ? ` (HTTP ${e.status})` : "";
    steps.push({
      step: "Postage payment",
      ok: false,
      detail: `${e instanceof Error ? e.message : "Payment authorization failed."}${status}`,
    });
    return { ok: false, environment, steps };
  }
  return { ok: true, environment, steps };
}
