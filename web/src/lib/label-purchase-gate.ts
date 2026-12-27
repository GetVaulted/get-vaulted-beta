import { NextResponse } from "next/server";
import { getBoolAdminSetting } from "@/lib/admin/admin-settings";

/**
 * "Pause shipping label purchases" switch (Admin → Settings). While it is on, nothing buys a new
 * shipping label: the purchase paths below refuse BEFORE any label is bought or any money moves.
 * Existing labels, printing, tracking and refunds are not affected. Off by default.
 *
 * Built for the move to buying USPS labels directly: keep it on until the new label setup is ready.
 * If the setting can't be read (database hiccup) this fails open, so a read error never strands sellers.
 */
export const LABEL_PURCHASES_PAUSED_CODE = "LABEL_PURCHASES_PAUSED";

export const LABEL_PURCHASES_PAUSED_MESSAGE =
  "Shipping labels are being upgraded, so new labels can't be bought right now. Your order stays in your ship queue.";

export class LabelPurchasesPausedError extends Error {
  readonly code = LABEL_PURCHASES_PAUSED_CODE;
  constructor() {
    super(LABEL_PURCHASES_PAUSED_MESSAGE);
    this.name = "LabelPurchasesPausedError";
  }
}

export async function areLabelPurchasesPaused(): Promise<boolean> {
  try {
    return await getBoolAdminSetting("shipping_labels_paused");
  } catch {
    return false;
  }
}

/** Call at the very top of anything that buys a label, before it writes or charges anything. */
export async function assertLabelPurchasesAllowed(): Promise<void> {
  if (await areLabelPurchasesPaused()) throw new LabelPurchasesPausedError();
}

export function isLabelPurchasesPausedError(e: unknown): e is LabelPurchasesPausedError {
  return (
    e instanceof LabelPurchasesPausedError ||
    (e instanceof Error && (e as { code?: unknown }).code === LABEL_PURCHASES_PAUSED_CODE)
  );
}

/** The 503 a route returns when label purchases are paused, or null when `e` is some other error. */
export function labelPurchasesPausedResponse(e: unknown): NextResponse | null {
  if (!isLabelPurchasesPausedError(e)) return null;
  return NextResponse.json(
    { error: LABEL_PURCHASES_PAUSED_MESSAGE, code: LABEL_PURCHASES_PAUSED_CODE },
    { status: 503 },
  );
}
