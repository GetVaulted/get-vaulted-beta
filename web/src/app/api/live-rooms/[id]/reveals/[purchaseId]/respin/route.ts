import { NextResponse } from "next/server";
import { safeDecodeRouteSegment } from "@/lib/live-loader-debug";
import { requireLiveRoomHostUser } from "@/lib/resolve-live-room-host-user";
import { respinSurpriseReveal, SurpriseSetToolError } from "@/lib/surprise-set-host-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Host tool: spin a paid Surprise Set purchase again at the same price. The old unit (if any) goes
 * back in the pool, a new one is drawn, and the reveal plays again in the room.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string; purchaseId: string }> }) {
  const { id: rawRoom, purchaseId: rawPurchase } = await ctx.params;
  const liveRoomId = safeDecodeRouteSegment(rawRoom ?? "");
  const purchaseId = safeDecodeRouteSegment(rawPurchase ?? "");

  const host = await requireLiveRoomHostUser(liveRoomId, req);
  if (host instanceof NextResponse) return host;

  try {
    const result = await respinSurpriseReveal({ liveRoomId, purchaseId, actorUserId: host.userId });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof SurpriseSetToolError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    }
    console.error("[surprise-set respin]", { liveRoomId, purchaseId, e });
    return NextResponse.json({ error: "Could not spin again. Try again." }, { status: 500 });
  }
}
