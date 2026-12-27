import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { buildUspsLabelUrl, isValidUspsLabelToken } from "@/lib/usps/label-url";

export * from "@/lib/usps/label-url";

export function newUspsLabelToken(): string {
  return randomBytes(32).toString("hex");
}

export type SaveUspsLabelInput = {
  orderId: string | null;
  trackingNumber: string;
  postageCents: number;
  contentType: string;
  label: Buffer;
  receipt?: Buffer | null;
  idempotencyKey?: string | null;
};

/** Store a label USPS just sold us and return the link sellers print from. */
export async function saveUspsLabelFile(input: SaveUspsLabelInput): Promise<{ id: string; token: string; labelUrl: string }> {
  const token = newUspsLabelToken();
  const row = await prisma.uspsLabelFile.create({
    data: {
      token,
      orderId: input.orderId,
      trackingNumber: input.trackingNumber,
      postageCents: input.postageCents,
      contentType: input.contentType,
      data: new Uint8Array(input.label),
      receipt: input.receipt ? new Uint8Array(input.receipt) : null,
      idempotencyKey: input.idempotencyKey ?? null,
    },
    select: { id: true },
  });
  return { id: row.id, token, labelUrl: buildUspsLabelUrl(token) };
}

export async function loadUspsLabelFileByToken(
  token: string,
): Promise<{ contentType: string; data: Buffer; canceled: boolean } | null> {
  if (!isValidUspsLabelToken(token)) return null;
  const row = await prisma.uspsLabelFile.findUnique({
    where: { token },
    select: { contentType: true, data: true, canceledAt: true },
  });
  if (!row) return null;
  return { contentType: row.contentType, data: Buffer.from(row.data), canceled: row.canceledAt != null };
}
