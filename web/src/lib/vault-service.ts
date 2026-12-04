import { prisma } from "@/lib/prisma";
import { CardSightError, getCardPricing, type CardSightPricingResponse } from "@/lib/cardsight";
import { askingFromRecords, estimateValue, selectRecords, type VaultComp, type VaultValueEstimate } from "@/lib/vault-comps";

export const MAX_VAULT_CARDS = 2000;
export const MAX_SCANS_PER_DAY = 40;
/** Each stored value is refreshed at most this often (protects the CardSight call budget). */
export const REFRESH_AFTER_DAYS = Number(process.env.VAULT_REFRESH_AFTER_DAYS) > 0 ? Number(process.env.VAULT_REFRESH_AFTER_DAYS) : 7;
/** Max cards the daily cron prices per run. */
export const CRON_BATCH_SIZE = Number(process.env.VAULT_CRON_BATCH) > 0 ? Number(process.env.VAULT_CRON_BATCH) : 120;

type VaultCardRow = NonNullable<Awaited<ReturnType<typeof prisma.vaultCard.findFirst>>>;

export type VaultCardDto = {
  id: string;
  cardsightCardId: string;
  name: string;
  setName: string | null;
  releaseName: string | null;
  year: string | null;
  manufacturer: string | null;
  cardNumber: string | null;
  parallelName: string | null;
  gradeCompany: string | null;
  gradeValue: string | null;
  quantity: number;
  purchasePriceUsd: number | null;
  notes: string | null;
  valueUsd: number | null;
  valueLowUsd: number | null;
  valueHighUsd: number | null;
  valueSampleCount: number;
  valueStatus: string;
  lastSaleAt: string | null;
  valueUpdatedAt: string | null;
  createdAt: string;
};

export function toVaultCardDto(c: VaultCardRow): VaultCardDto {
  return {
    id: c.id,
    cardsightCardId: c.cardsightCardId,
    name: c.name,
    setName: c.setName,
    releaseName: c.releaseName,
    year: c.year,
    manufacturer: c.manufacturer,
    cardNumber: c.cardNumber,
    parallelName: c.parallelName,
    gradeCompany: c.gradeCompany,
    gradeValue: c.gradeValue,
    quantity: c.quantity,
    purchasePriceUsd: c.purchasePriceUsd,
    notes: c.notes,
    valueUsd: c.lastValueUsd,
    valueLowUsd: c.lastValueLowUsd,
    valueHighUsd: c.lastValueHighUsd,
    valueSampleCount: c.lastValueSampleCount,
    valueStatus: c.valueStatus,
    lastSaleAt: c.lastSaleAt?.toISOString() ?? null,
    valueUpdatedAt: c.lastValueAt?.toISOString() ?? null,
    createdAt: c.createdAt.toISOString(),
  };
}

export function estimateForCard(
  pricing: CardSightPricingResponse | null | undefined,
  card: Pick<VaultCardRow, "gradeCompany" | "gradeValue">,
): VaultValueEstimate {
  return estimateValue(selectRecords(pricing, { company: card.gradeCompany, value: card.gradeValue }));
}

/** Saves a fresh estimate onto the card. Keeps the previous value when CardSight has no sales this time. */
export async function saveEstimate(card: VaultCardRow, est: VaultValueEstimate): Promise<VaultCardRow> {
  const now = new Date();
  if (est.status === "ok") {
    return prisma.vaultCard.update({
      where: { id: card.id },
      data: {
        lastValueUsd: est.valueUsd,
        lastValueLowUsd: est.lowUsd,
        lastValueHighUsd: est.highUsd,
        lastValueSampleCount: est.sampleCount,
        lastSaleAt: est.lastSaleAt,
        lastValueAt: now,
        lastCheckedAt: now,
        valueStatus: "ok",
      },
    });
  }
  return prisma.vaultCard.update({
    where: { id: card.id },
    data: { lastCheckedAt: now, valueStatus: card.lastValueUsd != null ? "ok" : "no_sales" },
  });
}

/** Prices one card now (one CardSight call). Never throws: failures leave the old value in place. */
export async function refreshVaultCard(
  card: VaultCardRow,
): Promise<{ card: VaultCardRow; comps: VaultComp[]; asking: VaultComp[]; error?: string }> {
  try {
    const pricing = await getCardPricing(card.cardsightCardId, { parallelId: card.parallelId });
    const est = estimateForCard(pricing, card);
    const saved = await saveEstimate(card, est);

    // No completed sales: look for current asking prices so the owner still has something to go on.
    let asking: VaultComp[] = [];
    if (est.status !== "ok") {
      try {
        const askPricing = await getCardPricing(card.cardsightCardId, {
          parallelId: card.parallelId,
          listingType: "fixed",
          period: "6m",
          limit: 15,
        });
        asking = askingFromRecords(selectRecords(askPricing, { company: card.gradeCompany, value: card.gradeValue }));
      } catch {
        // The asking-price lookup is a bonus; never fail the refresh over it.
      }
    }
    return { card: saved, comps: est.comps, asking };
  } catch (e) {
    const message = e instanceof CardSightError ? e.message : "Could not refresh this value.";
    const saved = await prisma.vaultCard.update({
      where: { id: card.id },
      data: { lastCheckedAt: new Date(), valueStatus: card.lastValueUsd != null ? "ok" : "error" },
    });
    return { card: saved, comps: [], asking: [], error: message };
  }
}

export async function scansUsedToday(userId: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return prisma.vaultScanLog.count({ where: { userId, createdAt: { gte: since } } });
}

export function summarize(cards: Array<Pick<VaultCardDto, "valueUsd" | "quantity" | "purchasePriceUsd">>) {
  let totalValueUsd = 0;
  let totalCostUsd = 0;
  let pricedCount = 0;
  let cardCount = 0;
  for (const c of cards) {
    cardCount += c.quantity;
    if (c.valueUsd != null) {
      totalValueUsd += c.valueUsd * c.quantity;
      pricedCount += 1;
      if (c.purchasePriceUsd != null) totalCostUsd += c.purchasePriceUsd * c.quantity;
    }
  }
  return {
    cardCount,
    pricedCount,
    totalValueUsd: Math.round(totalValueUsd * 100) / 100,
    /** Cost basis only for cards that also have a value, so gain/loss compares like with like. */
    costBasisUsd: Math.round(totalCostUsd * 100) / 100,
  };
}
