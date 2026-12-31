import { NextResponse } from "next/server";
import { safeDecodeRouteSegment } from "@/lib/live-loader-debug";
import { requireLiveRoomHostUser } from "@/lib/resolve-live-room-host-user";
import { passSurpriseSpin, SurpriseSetToolError } from "@/lib/surprise-set-host-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Seller prompt answer: PASS. Spin again for this paid spin. The result it landed on is held aside so it can still be stashed later.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string; purchaseId: string }> }) {
  const { id: rawRoom, purchaseId: rawPurchase } = await ctx.params;
  const liveRoomId = safeDecodeRouteSegment(rawRoom ?? "");
  const purchaseId = safeDecodeRouteSegment(rawPurchase ?? "");

  const host = await requireLiveRoomHostUser(liveRoomId, req);
  if (host instanceof NextResponse) return host;

  try {
    const result = await passSurpriseSpin({ liveRoomId, purchaseId, actorUserId: host.userId });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof SurpriseSetToolError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    }
    console.error("[surprise-set pass]", { liveRoomId, purchaseId, e });
    return NextResponse.json({ error: "Could not spin again. Try again." }, { status: 500 });
  }
}
