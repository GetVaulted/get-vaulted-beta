import { normalizeUsStateCode } from "@/lib/us-state-code";
import { isShippoConfigured, shippoValidateAddress, type ShippoValidatedAddressResponse } from "@/lib/shippo";
import { isUspsConfigured } from "@/lib/usps/config";
import { standardizeUspsAddress } from "@/lib/usps/addresses";
import { shouldUseUspsLabels } from "@/lib/usps/order-label";

export type AddressFieldsForVerification = {
  fullName: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

export type AddressVerificationResult =
  | {
      ok: true;
      verified: boolean;
      fields: AddressFieldsForVerification;
      corrected: boolean;
      messages: string[];
    }
  | {
      ok: false;
      error: string;
      messages: string[];
    };

function trimField(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t) return null;
  return t.slice(0, max);
}

function normalizeVerifiedState(state: string, country: string): string {
  if (country === "US") return normalizeUsStateCode(state) ?? state;
  return state;
}

function shippoMessages(response: ShippoValidatedAddressResponse): string[] {
  const raw = response.validation_results?.messages ?? [];
  const texts = raw
    .map((m) => (typeof m.text === "string" ? m.text.trim() : ""))
    .filter(Boolean);
  return [...new Set(texts)];
}

function fieldsFromShippoResponse(
  input: AddressFieldsForVerification,
  response: ShippoValidatedAddressResponse,
): AddressFieldsForVerification {
  const country = trimField(response.country, 2)?.toUpperCase() ?? input.country;
  const line1 = trimField(response.street1, 200) ?? input.line1;
  const line2 = trimField(response.street2, 200) ?? input.line2;
  const city = trimField(response.city, 120) ?? input.city;
  const stateRaw = trimField(response.state, 120) ?? input.state;
  const postalCode = trimField(response.zip, 32) ?? input.postalCode;
  return {
    fullName: trimField(response.name, 160) ?? input.fullName,
    line1,
    line2,
    city,
    state: normalizeVerifiedState(stateRaw, country),
    postalCode,
    country,
  };
}

function fieldsChanged(before: AddressFieldsForVerification, after: AddressFieldsForVerification): boolean {
  return (
    before.fullName !== after.fullName ||
    before.line1 !== after.line1 ||
    (before.line2 ?? "") !== (after.line2 ?? "") ||
    before.city !== after.city ||
    before.state !== after.state ||
    before.postalCode !== after.postalCode ||
    before.country !== after.country
  );
}

function shippoSaysValid(response: ShippoValidatedAddressResponse): boolean {
  if (response.validation_results?.is_valid === true) return true;
  if (response.validation_results?.is_valid === false) return false;
  const state = (response.object_state ?? "").toUpperCase();
  if (state === "VALID") return true;
  if (state === "INVALID") return false;
  return true;
}

function squash(v: string | null | undefined): string {
  return (v ?? "").replace(/\s+/g, " ").trim().toUpperCase();
}

/**
 * Check a US address with USPS when labels are bought from USPS.
 *
 * - Not configured, or not a US address: accepted but marked unverified.
 * - USPS cannot find it: rejected with USPS's reason.
 * - USPS says a unit/apartment number is missing: rejected with a clear message.
 * - USPS is slow, rate-limited or down: accepted but marked unverified. A hiccup on their side must
 *   not stop someone from saving an address or checking out.
 * - USPS only changed the capital letters: the person's own spelling is kept and it does not count as a correction.
 */
async function verifyAddressWithUsps(input: AddressFieldsForVerification): Promise<AddressVerificationResult> {
  const unchecked: AddressVerificationResult = { ok: true, verified: false, fields: input, corrected: false, messages: [] };
  if (input.country !== "US" || !isUspsConfigured()) return unchecked;

  let check: Awaited<ReturnType<typeof standardizeUspsAddress>>;
  try {
    check = await standardizeUspsAddress({
      street: input.line1,
      street2: input.line2,
      city: input.city,
      state: input.state,
      zip: input.postalCode,
    });
  } catch (e) {
    console.warn("[address-verify] USPS check unavailable; saving unverified", e instanceof Error ? e.message : String(e));
    return unchecked;
  }

  if (!check.ok) {
    const reason = check.reason.trim().replace(/[.\s]+$/, "");
    const error = `${reason}. Check the street, city, state and ZIP.`;
    return { ok: false, error, messages: [error] };
  }
  if (check.dpv === "D" && !input.line2?.trim()) {
    const error = "USPS says this building needs an apartment, suite or unit number. Add it and try again.";
    return { ok: false, error, messages: [error] };
  }

  const a = check.address;
  const keep = (mine: string | null, usps: string | null): string | null =>
    squash(mine) === squash(usps) ? mine : usps;
  const fields: AddressFieldsForVerification = {
    fullName: input.fullName,
    line1: keep(input.line1, a.street) ?? input.line1,
    line2: keep(input.line2, a.street2),
    city: keep(input.city, a.city) ?? input.city,
    state: normalizeVerifiedState(a.state, "US"),
    postalCode: a.zip || input.postalCode,
    country: "US",
  };
  return { ok: true, verified: true, fields, corrected: fieldsChanged(input, fields), messages: check.notes };
}

/** Verify a ship-to / ship-from address: with USPS once labels come from USPS, otherwise with Shippo when configured. */
export async function verifyAddressForShipping(
  input: AddressFieldsForVerification,
): Promise<AddressVerificationResult> {
  if (await shouldUseUspsLabels()) return verifyAddressWithUsps(input);

  if (!isShippoConfigured()) {
    return { ok: true, verified: false, fields: input, corrected: false, messages: [] };
  }

  try {
    const response = await shippoValidateAddress({
      name: input.fullName,
      street1: input.line1,
      street2: input.line2 ?? undefined,
      city: input.city,
      state: input.state,
      zip: input.postalCode,
      country: input.country,
    });

    const messages = shippoMessages(response);
    if (!shippoSaysValid(response)) {
      return {
        ok: false,
        error: messages[0] ?? "Address could not be verified. Check street, city, state, and ZIP.",
        messages: messages.length
          ? messages
          : ["Address could not be verified. Check street, city, state, and ZIP."],
      };
    }

    const fields = fieldsFromShippoResponse(input, response);
    return {
      ok: true,
      verified: true,
      fields,
      corrected: fieldsChanged(input, fields),
      messages,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      error: "Address verification is temporarily unavailable. Try again in a moment.",
      messages: [msg.slice(0, 240)],
    };
  }
}

export function formatAddressVerificationError(result: Extract<AddressVerificationResult, { ok: false }>): string {
  if (result.messages.length <= 1) return result.error;
  return `${result.error}\n${result.messages.slice(1).join("\n")}`;
}
