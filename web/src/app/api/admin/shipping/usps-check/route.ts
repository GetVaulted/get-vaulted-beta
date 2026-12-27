import { NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/admin/admin-permissions";
import { checkUspsConnection } from "@/lib/usps/connection-check";

export const runtime = "nodejs";

/** Safe USPS setup check for the Admin → Settings page. Buys nothing; never returns secrets. */
export async function GET(request: Request) {
  const gate = await requireAdminPermission("settings.manage", request);
  if (!gate.ok) return gate.response;
  return NextResponse.json(await checkUspsConnection(), { headers: { "Cache-Control": "no-store" } });
}
