import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getBoolAdminSetting } from "@/lib/admin/admin-settings";
import { cancelUspsLabel, createUspsLabel, type UspsAddress } from "@/lib/usps/labels";
import { saveUspsLabelFile, uspsTrackingUrl, uspsTransactionId } from "@/lib/usps/label-storage";
import type { ShippoParcel } from "@/lib/shippo";

/**
 * Is the "Buy shipping labels from USPS" switch on? Anything that goes wrong reading it means "no", so a
 * database hiccup can never push sellers onto USPS before Bryan has turned it on.
 */
export async function shouldUseUspsLabels(): Promise<boolean> {
  try {
    return await getBoolAdminSetting("use_usps_labels");
  } catch {
    return false;
  }
}

export type UspsParcelOz = { weightOz: number; lengthIn: number; widthIn: number; heightIn: number };

const OZ_PER: Record<string, number> = { oz: 1, lb: 16, g: 0.03527396, kg: 35.27396 };
const IN_PER: Record<string, number> = { in: 1, cm: 0.393701 };

/** Convert the parcel shape used for Shippo quotes into the ounces/inches USPS wants. */
export function parcelToUspsUnits(parcel: ShippoParcel): UspsParcelOz {
  const oz = OZ_PER[parcel.mass_unit] ?? 1;
  const inch = IN_PER[parcel.distance_unit] ?? 1;
  const n = (v: string) => {
    const x = Number(v);
    return Number.isFinite(x) && x > 0 ? x : 0.1;
  };
  return {
    weightOz: Math.max(0.1, n(parcel.weight) * oz),
    lengthIn: n(parcel.length) * inch,
    widthIn: n(parcel.width) * inch,
    heightIn: n(parcel.height) * inch,
  };
}

/**
 * USPS wants a UUID as the idempotency key. For an order's first label the key is fixed for a given request, so if we buy a
 * label and then crash before saving it, trying again returns the SAME label instead of buying (and paying
 * for) a second one. Replacement labels get a fresh key.
 */
export function uspsIdempotencyKeyForOrder(
  orderId: string,
  purpose: "initial" | "replacement" | "additional_package",
  /** Everything the label depends on (addresses + parcel). A changed request must not reuse an old key. */
  fingerprint: unknown,
): string | undefined {
  if (purpose !== "initial") return undefined;
  const h = createHash("sha256").update(`gv-usps-label:initial:${orderId}:${JSON.stringify(fingerprint)}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export type BuyUspsLabelForOrderInput = {
  orderId: string;
  from: UspsAddress;
  to: UspsAddress;
  parcel: UspsParcelOz;
  purpose?: "initial" | "replacement" | "additional_package";
};

export type BoughtUspsLabel = {
  /** Value for Order.shippoTransactionId ("usps:<tracking>"). */
  transactionId: string;
  trackingNumber: string;
  trackingUrl: string;
  labelUrl: string;
  /** What Get Vaulted paid USPS. Informational only: it is never charged back to the seller. */
  postageCents: number;
  carrier: "USPS";
  service: "Ground Advantage";
};

/**
 * Buy a USPS Ground Advantage label and store the file. Get Vaulted pays the postage; nothing here touches
 * the seller's balance. If saving the file fails after USPS has sold the label, the label is canceled so we
 * are not left paying for postage nobody can print.
 */
export async function buyUspsLabelForOrder(input: BuyUspsLabelForOrderInput): Promise<BoughtUspsLabel> {
  const purpose = input.purpose ?? "initial";
  const bought = await createUspsLabel({
    from: input.from,
    to: input.to,
    weightOz: input.parcel.weightOz,
    lengthIn: input.parcel.lengthIn,
    widthIn: input.parcel.widthIn,
    heightIn: input.parcel.heightIn,
    imageType: "PDF",
    labelType: "4X6LABEL",
    idempotencyKey: uspsIdempotencyKeyForOrder(input.orderId, purpose, { from: input.from, to: input.to, parcel: input.parcel }),
  });

  try {
    const saved = await saveUspsLabelFile({
      orderId: input.orderId,
      trackingNumber: bought.trackingNumber,
      postageCents: bought.postageCents,
      contentType: bought.labelContentType,
      label: bought.label,
      receipt: bought.receipt,
      idempotencyKey: bought.idempotencyKey,
    });
    return {
      transactionId: uspsTransactionId(bought.trackingNumber),
      trackingNumber: bought.trackingNumber,
      trackingUrl: uspsTrackingUrl(bought.trackingNumber),
      labelUrl: saved.labelUrl,
      postageCents: bought.postageCents,
      carrier: "USPS",
      service: "Ground Advantage",
    };
  } catch (e) {
    console.error("[usps] label bought but could not be saved; canceling it", { orderId: input.orderId, trackingNumber: bought.trackingNumber, error: e });
    try {
      await cancelUspsLabel(bought.trackingNumber);
    } catch (cancelErr) {
      console.error("[usps] could not cancel unsaved label; refund it in USPS", { trackingNumber: bought.trackingNumber, cancelErr });
    }
    throw e;
  }
}

/** Mark a stored label canceled so its print link stops working (called after a USPS cancel). */
export async function markUspsLabelCanceled(trackingNumber: string): Promise<void> {
  await prisma.uspsLabelFile.updateMany({
    where: { trackingNumber, canceledAt: null },
    data: { canceledAt: new Date() },
  });
}
