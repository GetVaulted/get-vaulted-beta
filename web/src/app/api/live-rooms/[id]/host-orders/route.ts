import { NextResponse } from "next/server";
import { parseHostOrdersLimit } from "@/lib/host-orders-view";
import { safeDecodeRouteSegment } from "@/lib/live-loader-debug";
import { fetchHostRecentSales } from "@/lib/live-room-recent-sales";
import { requireLiveRoomHostUser } from "@/lib/resolve-live-room-host-user";

export const dynamic = "force-dynamic";

/**
 * Every sale for this show (not just the console's newest-25 feed) — powers the host's "Paid orders"
 * popup. Same access rule as the host console: the room's host, or an admin.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const liveRoomId = safeDecodeRouteSegment(raw ?? "");

  const hostAuth = await requireLiveRoomHostUser(liveRoomId, req);
  if (hostAuth instanceof NextResponse) return hostAuth;

  const limit = parseHostOrdersLimit(new URL(req.url).searchParams.get("limit"));
  try {
    const sales = await fetchHostRecentSales(liveRoomId, hostAuth.room.sellerId, { limit });
    return NextResponse.json({ sales, truncated: sales.length >= limit });
  } catch (e) {
    console.error("[host-orders] fetchHostRecentSales failed", { liveRoomId, e });
    return NextResponse.json({ error: "Could not load orders." }, { status: 500 });
  }
}
