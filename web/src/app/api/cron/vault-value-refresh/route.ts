import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { CardSightError, getBulkPricing, isCardSightConfigured } from "@/lib/cardsight";
import { CRON_BATCH_SIZE, REFRESH_AFTER_DAYS, estimateForCard, saveEstimate } from "@/lib/vault-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Once a day: re-price the vault cards that have gone longest without a check (never more than
 * CRON_BATCH_SIZE per run, and each card at most once per REFRESH_AFTER_DAYS). That keeps CardSight
 * usage predictable no matter how many cards members add.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
    }
  } else if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isCardSightConfigured()) return NextResponse.json({ ok: true, skipped: "CARDSIGHT_API_KEY not set" });

  const staleBefore = new Date(Date.now() - REFRESH_AFTER_DAYS * 24 * 60 * 60 * 1000);
  const due = await prisma.vaultCard.findMany({
    where: { OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: staleBefore } }] },
    orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }],
    take: CRON_BATCH_SIZE,
  });
  if (due.length === 0) return NextResponse.json({ ok: true, due: 0, priced: 0 });

  // Bulk pricing takes one parallel filter per request, so group by parallel (base cards share "null").
  const groups = new Map<string, typeof due>();
  for (const c of due) {
    const key = c.parallelId ?? "";
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }

  let priced = 0;
  let noSales = 0;
  let failed = 0;

  for (const [parallelKey, cards] of groups) {
    const uniqueIds = [...new Set(cards.map((c) => c.cardsightCardId))];
    for (let i = 0; i < uniqueIds.length; i += 100) {
      const chunk = uniqueIds.slice(i, i + 100);
      try {
        const res = await getBulkPricing(chunk, { parallelId: parallelKey || null });
        const byCard = new Map(res.results.map((r) => [r.card_id, r]));
        for (const card of cards.filter((c) => chunk.includes(c.cardsightCardId))) {
          const r = byCard.get(card.cardsightCardId);
          if (!r?.success || !r.data) {
            failed += 1;
            await prisma.vaultCard.update({ where: { id: card.id }, data: { lastCheckedAt: new Date() } });
            continue;
          }
          const est = estimateForCard(r.data, card);
          await saveEstimate(card, est);
          if (est.status === "ok") priced += 1;
          else noSales += 1;
        }
      } catch (e) {
        failed += cards.filter((c) => chunk.includes(c.cardsightCardId)).length;
        console.error("[vault-value-refresh] bulk pricing failed", e instanceof CardSightError ? e.message : e);
        // Quota/auth problems will not fix themselves mid-run: stop spending calls.
        if (e instanceof CardSightError && (e.status === 401 || e.status === 403 || e.status === 429)) {
          return NextResponse.json({ ok: false, error: e.message, due: due.length, priced, noSales, failed }, { status: 200 });
        }
      }
    }
  }

  return NextResponse.json({ ok: true, due: due.length, priced, noSales, failed });
}
