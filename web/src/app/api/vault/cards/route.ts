import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveVaultUserId } from "@/lib/resolve-vault-user";
import { MAX_VAULT_CARDS, refreshVaultCard, summarize, toVaultCardDto } from "@/lib/vault-service";
import { isCardSightConfigured } from "@/lib/cardsight";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

/** The signed-in member's own vault. Values are private to the owner. */
export async function GET(req: Request) {
  const auth = await resolveVaultUserId(req);
  if (auth instanceof NextResponse) return auth;
  const rows = await prisma.vaultCard.findMany({
    where: { userId: auth.userId },
    orderBy: { createdAt: "desc" },
    take: MAX_VAULT_CARDS,
  });
  const cards = rows.map(toVaultCardDto);
  return NextResponse.json({ cards, summary: summarize(cards), scannerEnabled: isCardSightConfigured() });
}

function str(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

function money(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[$,]/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
}

/** Add a confirmed scan to the vault, then price it right away. */
export async function POST(req: Request) {
  const auth = await resolveVaultUserId(req);
  if (auth instanceof NextResponse) return auth;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const cardsightCardId = str(body.cardsightCardId, 80);
  const name = str(body.name, 200);
  if (!cardsightCardId || !name) return NextResponse.json({ error: "Missing card details." }, { status: 400 });

  const count = await prisma.vaultCard.count({ where: { userId: auth.userId } });
  if (count >= MAX_VAULT_CARDS) {
    return NextResponse.json({ error: `Your vault is full (${MAX_VAULT_CARDS} cards).` }, { status: 409 });
  }

  const quantityRaw = Number(body.quantity);
  const quantity = Number.isInteger(quantityRaw) && quantityRaw >= 1 && quantityRaw <= 999 ? quantityRaw : 1;
  const parallelId = str(body.parallelId, 80);
  const gradeCompany = str(body.gradeCompany, 20);
  const gradeValue = str(body.gradeValue, 10);

  // Same card + parallel + grade already in the vault: bump the quantity instead of making a duplicate row.
  const existing = await prisma.vaultCard.findFirst({
    where: { userId: auth.userId, cardsightCardId, parallelId, gradeCompany, gradeValue },
  });

  let row;
  if (existing) {
    row = await prisma.vaultCard.update({
      where: { id: existing.id },
      data: { quantity: Math.min(999, existing.quantity + quantity) },
    });
  } else {
    row = await prisma.vaultCard.create({
      data: {
        userId: auth.userId,
        cardsightCardId,
        cardsightSetId: str(body.cardsightSetId, 80),
        segment: str(body.segment, 60),
        name,
        setName: str(body.setName, 200),
        releaseName: str(body.releaseName, 200),
        year: str(body.year, 10),
        manufacturer: str(body.manufacturer, 100),
        cardNumber: str(body.cardNumber, 40),
        parallelId,
        parallelName: str(body.parallelName, 120),
        gradeCompany,
        gradeValue,
        quantity,
        purchasePriceUsd: money(body.purchasePriceUsd),
        notes: str(body.notes, 1000),
        confidence: str(body.confidence, 10),
      },
    });
  }

  if (isCardSightConfigured() && (!existing || existing.lastValueUsd == null)) {
    row = (await refreshVaultCard(row)).card;
  }
  return NextResponse.json({ card: toVaultCardDto(row), merged: Boolean(existing) }, { status: existing ? 200 : 201 });
}
