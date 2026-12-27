import { UspsApiError, uspsFetch, readUspsJsonSafe } from "@/lib/usps/client";

export type UspsStandardizedAddress = {
  street: string;
  street2: string | null;
  city: string;
  state: string;
  zip: string;
  zip4: string | null;
};

/** What USPS says about the address beyond the standardized fields. Both are optional in USPS replies. */
export type UspsAddressNotes = {
  /** USPS delivery-point confirmation: "Y" confirmed, "S" confirmed but unit not, "D" unit missing, "N" not confirmed. */
  dpv: string | null;
  /** Plain-English correction notes USPS attached, e.g. "Street name changed". */
  notes: string[];
};

export type UspsAddressCheck =
  | { ok: true; address: UspsStandardizedAddress } & UspsAddressNotes
  | { ok: false; reason: string };

/** Ask USPS to standardize a US address (adds ZIP+4, fixes casing). Free to call. */
export async function standardizeUspsAddress(input: {
  street: string;
  street2?: string | null;
  city: string;
  state: string;
  zip?: string | null;
}): Promise<UspsAddressCheck> {
  const qs = new URLSearchParams({ streetAddress: input.street.trim(), state: input.state.trim().toUpperCase() });
  if (input.street2?.trim()) qs.set("secondaryAddress", input.street2.trim());
  if (input.city.trim()) qs.set("city", input.city.trim());
  const zip = (input.zip ?? "").replace(/\D/g, "").slice(0, 5);
  if (zip) qs.set("ZIPCode", zip);

  const res = await uspsFetch(`/addresses/v3/address?${qs.toString()}`);
  const body = await readUspsJsonSafe(res);
  if (res.status === 400 || res.status === 404) {
    const msg = (body as { error?: { message?: unknown } } | null)?.error?.message;
    return { ok: false, reason: typeof msg === "string" && msg ? msg : "USPS could not find this address." };
  }
  if (!res.ok) throw new UspsApiError(`USPS address check failed (${res.status}).`, res.status, body);
  const a = (body as { address?: Record<string, unknown> } | null)?.address;
  if (!a || typeof a.streetAddress !== "string") return { ok: false, reason: "USPS could not find this address." };
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const extra = body as { additionalInfo?: { DPVConfirmation?: unknown }; corrections?: unknown } | null;
  const dpv = str(extra?.additionalInfo?.DPVConfirmation)?.toUpperCase() ?? null;
  const notes = Array.isArray(extra?.corrections)
    ? (extra.corrections as Array<{ text?: unknown }>).map((c) => str(c?.text)).filter((t): t is string => t != null)
    : [];
  return {
    ok: true,
    dpv,
    notes,
    address: {
      street: a.streetAddress,
      street2: str(a.secondaryAddress),
      city: str(a.city) ?? input.city,
      state: str(a.state) ?? input.state,
      zip: str(a.ZIPCode) ?? zip,
      zip4: str(a.ZIPPlus4),
    },
  };
}
