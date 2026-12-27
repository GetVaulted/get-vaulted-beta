import { UspsApiError, requireUspsConfig, uspsJson } from "@/lib/usps/client";

export type UspsRateRequest = {
  originZip: string;
  destinationZip: string;
  weightOz: number;
  lengthIn: number;
  widthIn: number;
  heightIn: number;
  mailClass?: string;
  rateIndicator?: string;
  processingCategory?: "MACHINABLE" | "NONSTANDARD";
  mailingDate?: string;
};

export type UspsRate = {
  mailClass: string;
  priceCents: number;
  raw: Record<string, unknown>;
};

function zip5(z: string): string {
  return z.replace(/\D/g, "").slice(0, 5);
}

export function buildUspsRateBody(req: UspsRateRequest, priceType: string, accountNumber?: string): Record<string, unknown> {
  const [length, width, height] = [req.lengthIn, req.widthIn, req.heightIn].sort((a, b) => b - a);
  return {
    originZIPCode: zip5(req.originZip),
    destinationZIPCode: zip5(req.destinationZip),
    weight: Math.max(0.01, Math.round((req.weightOz / 16) * 1000) / 1000),
    length,
    width,
    height,
    mailClass: req.mailClass ?? "USPS_GROUND_ADVANTAGE",
    processingCategory: req.processingCategory ?? "MACHINABLE",
    rateIndicator: req.rateIndicator ?? "SP",
    destinationEntryFacilityType: "NONE",
    priceType,
    ...(req.mailingDate ? { mailingDate: req.mailingDate } : {}),
    ...(accountNumber && priceType === "CONTRACT" ? { accountType: "EPS", accountNumber } : {}),
  };
}

/** Postage price for one package (USPS Ground Advantage unless told otherwise). Costs nothing to call. */
export async function searchUspsBaseRate(req: UspsRateRequest): Promise<UspsRate> {
  const cfg = requireUspsConfig();
  const body = await uspsJson<Record<string, unknown>>("/prices/v3/base-rates/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildUspsRateBody(req, cfg.priceType, cfg.epsAccountNumber)),
  });
  const price = Number(body.totalBasePrice ?? (body.rates as Array<{ price?: unknown }> | undefined)?.[0]?.price);
  if (!Number.isFinite(price) || price < 0) {
    throw new UspsApiError("USPS returned no price for this package.", 200, body);
  }
  return { mailClass: req.mailClass ?? "USPS_GROUND_ADVANTAGE", priceCents: Math.round(price * 100), raw: body };
}
