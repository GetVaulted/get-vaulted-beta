import { randomUUID } from "node:crypto";
import {
  UspsApiError,
  describeUspsError,
  readUspsJsonSafe,
  requireUspsConfig,
  uspsFetch,
} from "@/lib/usps/client";
import { boundaryFromContentType, parseMultipart } from "@/lib/usps/multipart";

export type UspsAddress = {
  /** Person's full name; a single word is sent as a business name instead. */
  name: string;
  company?: string | null;
  street: string;
  street2?: string | null;
  city: string;
  state: string;
  zip: string;
  phone?: string | null;
  email?: string | null;
};

export type UspsLabelRequest = {
  from: UspsAddress;
  to: UspsAddress;
  weightOz: number;
  lengthIn: number;
  widthIn: number;
  heightIn: number;
  /** Defaults to USPS Ground Advantage, which is what every Get Vaulted label uses today. */
  mailClass?: string;
  rateIndicator?: string;
  processingCategory?: "MACHINABLE" | "NONSTANDARD";
  /** YYYY-MM-DD; defaults to today. */
  mailingDate?: string;
  imageType?: "PDF" | "ZPL203DPI" | "ZPL300DPI";
  labelType?: "4X6LABEL" | "6X4LABEL";
  /** Reuse the same key to reprint or cancel this label later. Generated when omitted. */
  idempotencyKey?: string;
};

export type UspsLabelResult = {
  trackingNumber: string;
  postageCents: number;
  label: Buffer;
  labelContentType: string;
  receipt: Buffer | null;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
};

export function splitRecipientName(name: string): { firstName?: string; lastName?: string; firm?: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { firm: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

function zipParts(zip: string): { ZIPCode: string; ZIPPlus4?: string } {
  const digits = zip.replace(/\D/g, "");
  return digits.length >= 9 ? { ZIPCode: digits.slice(0, 5), ZIPPlus4: digits.slice(5, 9) } : { ZIPCode: digits.slice(0, 5) };
}

function toUspsAddress(a: UspsAddress) {
  const who = splitRecipientName(a.name);
  const company = a.company?.trim();
  return {
    ...(who.firstName ? { firstName: who.firstName, lastName: who.lastName } : {}),
    ...(company || who.firm ? { firm: company || who.firm } : {}),
    streetAddress: a.street.trim(),
    ...(a.street2?.trim() ? { secondaryAddress: a.street2.trim() } : {}),
    city: a.city.trim(),
    state: a.state.trim().toUpperCase(),
    ...zipParts(a.zip),
    ...(a.phone?.trim() ? { phone: a.phone.replace(/\D/g, "").slice(-10) } : {}),
    ...(a.email?.trim() ? { email: a.email.trim() } : {}),
  };
}

export function buildUspsLabelBody(req: UspsLabelRequest, now = new Date()): Record<string, unknown> {
  const weightLb = Math.max(0.01, Math.round((req.weightOz / 16) * 1000) / 1000);
  // USPS wants length as the longest side, then width, then height.
  const [length, width, height] = [req.lengthIn, req.widthIn, req.heightIn].sort((x, y) => y - x);
  return {
    imageInfo: {
      imageType: req.imageType ?? "PDF",
      labelType: req.labelType ?? "4X6LABEL",
      receiptOption: "NONE",
    },
    toAddress: toUspsAddress(req.to),
    fromAddress: toUspsAddress(req.from),
    packageDescription: {
      mailClass: req.mailClass ?? "USPS_GROUND_ADVANTAGE",
      rateIndicator: req.rateIndicator ?? "SP",
      weightUOM: "lb",
      weight: weightLb,
      dimensionsUOM: "in",
      length,
      width,
      height,
      processingCategory: req.processingCategory ?? "MACHINABLE",
      mailingDate: req.mailingDate ?? now.toISOString().slice(0, 10),
      extraServices: [],
      destinationEntryFacilityType: "NONE",
    },
  };
}

function numberOrNull(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
}

/** USPS nests the useful fields under `labelMetadata`; accept either shape. */
export function readLabelMetadata(meta: Record<string, unknown>): { trackingNumber: string | null; postageCents: number | null } {
  const nested = (meta.labelMetadata && typeof meta.labelMetadata === "object" ? meta.labelMetadata : {}) as Record<string, unknown>;
  const tracking = [nested.trackingNumber, meta.trackingNumber].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  const postage = numberOrNull(nested.postage) ?? numberOrNull(meta.postage) ?? numberOrNull(nested.totalBasePrice);
  return {
    trackingNumber: tracking?.trim() ?? null,
    postageCents: postage == null ? null : Math.round(postage * 100),
  };
}

function decodeBase64Part(body: Buffer): Buffer {
  return Buffer.from(body.toString("latin1").replace(/\s+/g, ""), "base64");
}

/** Buy a label. This spends real postage from your USPS Enterprise Payment account. */
export async function createUspsLabel(req: UspsLabelRequest): Promise<UspsLabelResult> {
  requireUspsConfig();
  const idempotencyKey = req.idempotencyKey ?? randomUUID();
  const res = await uspsFetch("/labels/v3/label", {
    method: "POST",
    paymentAuthorization: true,
    headers: { "Content-Type": "application/json", "X-Idempotency-Key": idempotencyKey },
    body: JSON.stringify(buildUspsLabelBody(req)),
  });

  const contentType = res.headers.get("content-type");
  if (!res.ok) {
    const body = await readUspsJsonSafe(res);
    throw new UspsApiError(`USPS label purchase failed (${res.status}). ${describeUspsError(body)}`.trim(), res.status, body);
  }

  const raw = Buffer.from(await res.arrayBuffer());
  const boundary = boundaryFromContentType(contentType);
  if (!boundary) {
    throw new UspsApiError("USPS label response was not in the expected multipart format.", res.status, contentType);
  }
  const parts = parseMultipart(raw, boundary);
  if (parts.length < 2) {
    throw new UspsApiError("USPS label response was missing the label image.", res.status, `${parts.length} parts`);
  }

  let metadata: Record<string, unknown>;
  try {
    metadata = JSON.parse(parts[0].body.toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new UspsApiError("USPS label response had unreadable details.", res.status, null);
  }
  const { trackingNumber, postageCents } = readLabelMetadata(metadata);
  if (!trackingNumber) throw new UspsApiError("USPS label response had no tracking number.", res.status, metadata);
  if (postageCents == null) throw new UspsApiError("USPS label response had no postage amount.", res.status, metadata);

  const label = decodeBase64Part(parts[1].body);
  if (label.length === 0) throw new UspsApiError("USPS label image was empty.", res.status, null);
  const labelContentType =
    parts[1].headers["content-type"]?.split(";")[0]?.trim() ||
    ((req.imageType ?? "PDF") === "PDF" ? "application/pdf" : "application/octet-stream");
  const receipt = parts[2] ? decodeBase64Part(parts[2].body) : null;

  return { trackingNumber, postageCents, label, labelContentType, receipt, idempotencyKey, metadata };
}

export type UspsCancelResult = { trackingNumber: string; status: string; disputeId: string | null };

/** Cancel an unused label, or submit a refund request if USPS has already manifested it. */
export async function cancelUspsLabel(trackingNumber: string): Promise<UspsCancelResult> {
  const res = await uspsFetch(`/labels/v3/label/${encodeURIComponent(trackingNumber)}`, {
    method: "DELETE",
    paymentAuthorization: true,
  });
  const body = await readUspsJsonSafe(res);
  if (!res.ok) {
    throw new UspsApiError(`USPS label cancel failed (${res.status}). ${describeUspsError(body)}`.trim(), res.status, body);
  }
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  return {
    trackingNumber: typeof o.trackingNumber === "string" ? o.trackingNumber : trackingNumber,
    status: typeof o.status === "string" ? o.status : "UNKNOWN",
    disputeId: typeof o.disputeId === "string" ? o.disputeId : null,
  };
}
