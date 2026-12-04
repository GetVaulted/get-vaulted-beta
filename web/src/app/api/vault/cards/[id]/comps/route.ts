import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveVaultUserId } from "@/lib/resolve-vault-user";
import { isCardSightConfigured } from "@/lib/cardsight";
import { refreshVaultCard, toVaultCardDto } from "@/lib/vault-service";
import type { VaultComp } from "@/lib/vault-comps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

type Ctx = { params: Promise<{ id: string }> };

// Short-lived in-memory cache so reopening a card does not spend another API call. Purged by TTL, never persisted.
const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; comps: VaultComp[]; asking: VaultComp[] }>();

/** Recent sold comps behind this card's value. Owner only. Also refreshes the stored value. */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await resolveVaultUserId(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;

  const card = await prisma.vaultCard.findFirst({ where: { id, userId: auth.userId } });
  if (!card) return NextResponse.json({ error: "Card not found." }, { status: 404 });

  const hit = cache.get(card.id);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return NextResponse.json({ card: toVaultCardDto(card), comps: hit.comps, asking: hit.asking });
  }
  if (!isCardSightConfigured()) {
    return NextResponse.json({ card: toVaultCardDto(card), comps: [], asking: [], note: "Live comps are not turned on yet." });
  }

  const { card: fresh, comps, asking, error } = await refreshVaultCard(card);
  if (!error) {
    cache.set(card.id, { at: Date.now(), comps, asking });
    if (cache.size > 500) {
      for (const [k, v] of cache) if (Date.now() - v.at > CACHE_TTL_MS) cache.delete(k);
    }
  }
  return NextResponse.json({ card: toVaultCardDto(fresh), comps, asking, ...(error ? { note: error } : {}) });
}
