import { NextResponse } from "next/server";
import { safeDecodeRouteSegment } from "@/lib/live-loader-debug";
import { requireLiveRoomHostUser } from "@/lib/resolve-live-room-host-user";
import { SurpriseSetToolError, takeOutSurpriseReveal } from "@/lib/surprise-set-host-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Host tool for trade-in style Surprise Set shows (spin several, keep one): take the unit a buyer
 * drew back out, so it goes back in the pool. The spin stays paid — nothing is refunded.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string; purchaseId: string }> }) {
  const { id: rawRoom, purchaseId: rawPurchase } = await ctx.params;
  const liveRoomId = safeDecodeRouteSegment(rawRoom ?? "");
  const purchaseId = safeDecodeRouteSegment(rawPurchase ?? "");

  const host = await requireLiveRoomHostUser(liveRoomId, req);
  if (host instanceof NextResponse) return host;

  try {
    const result = await takeOutSurpriseReveal({ liveRoomId, purchaseId, actorUserId: host.userId });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof SurpriseSetToolError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    }
    console.error("[surprise-set take-out]", { liveRoomId, purchaseId, e });
    return NextResponse.json({ error: "Could not take that item out. Try again." }, { status: 500 });
  }
}
