import { NextResponse } from "next/server";
import { resolveListingsUserId } from "@/lib/resolve-listings-auth";

/** Any signed-in member (web session or mobile Bearer). Vault is for collectors, not just sellers. */
export async function resolveVaultUserId(request: Request): Promise<{ userId: string } | NextResponse> {
  return resolveListingsUserId(request);
}
