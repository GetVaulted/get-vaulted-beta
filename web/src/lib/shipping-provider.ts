import { isShippoConfigured } from "@/lib/shippo";
import { isUspsConfigured } from "@/lib/usps/config";
import { shouldUseUspsLabels } from "@/lib/usps/order-label";

/**
 * Is the shipping label provider that is currently switched on ready to use? Follows the
 * "Buy shipping labels from USPS" switch: USPS keys when it is on, the Shippo token when it is off.
 */
export async function labelProviderConfigured(): Promise<boolean> {
  return (await shouldUseUspsLabels()) ? isUspsConfigured() : isShippoConfigured();
}

export const LABELS_NOT_CONFIGURED_MESSAGE =
  "Shipping labels are not set up yet. Get Vaulted needs to finish connecting its shipping provider.";
