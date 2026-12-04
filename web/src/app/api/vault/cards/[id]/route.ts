import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveVaultUserId } from "@/lib/resolve-vault-user";
import { toVaultCardDto } from "@/lib/vault-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await resolveVaultUserId(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;

  const card = await prisma.vaultCard.findFirst({ where: { id, userId: auth.userId } });
  if (!card) return NextResponse.json({ error: "Card not found." }, { status: 404 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const data: { quantity?: number; purchasePriceUsd?: number | null; notes?: string | null } = {};
  if ("quantity" in body) {
    const q = Number(body.quantity);
    if (!Number.isInteger(q) || q < 1 || q > 999) return NextResponse.json({ error: "Quantity must be 1–999." }, { status: 400 });
    data.quantity = q;
  }
  if ("purchasePriceUsd" in body) {
    if (body.purchasePriceUsd === null || body.purchasePriceUsd === "") data.purchasePriceUsd = null;
    else {
      const n = Number(body.purchasePriceUsd);
      if (!Number.isFinite(n) || n < 0 || n >= 10_000_000) return NextResponse.json({ error: "Enter a valid price." }, { status: 400 });
      data.purchasePriceUsd = Math.round(n * 100) / 100;
    }
  }
  if ("notes" in body) {
    data.notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 1000) : null;
  }

  const updated = await prisma.vaultCard.update({ where: { id }, data });
  return NextResponse.json({ card: toVaultCardDto(updated) });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await resolveVaultUserId(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const res = await prisma.vaultCard.deleteMany({ where: { id, userId: auth.userId } });
  if (res.count === 0) return NextResponse.json({ error: "Card not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
