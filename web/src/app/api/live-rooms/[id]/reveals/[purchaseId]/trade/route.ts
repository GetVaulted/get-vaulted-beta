import { NextResponse } from "next/server";
import { safeDecodeRouteSegment } from "@/lib/live-loader-debug";
import { requireLiveRoomHostUser } from "@/lib/resolve-live-room-host-user";
import { tradeSurpriseSpin, SurpriseSetToolError } from "@/lib/surprise-set-host-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Seller prompt answer: TRADE. Hand back this spin's result plus one item the buyer already stashed for one new spin.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string; purchaseId: string }> }) {
  const { id: rawRoom, purchaseId: rawPurchase } = await ctx.params;
  const liveRoomId = safeDecodeRouteSegment(rawRoom ?? "");
  const purchaseId = safeDecodeRouteSegment(rawPurchase ?? "");

  const host = await requireLiveRoomHostUser(liveRoomId, req);
  if (host instanceof NextResponse) return host;
  const body = (await req.json().catch(() => ({}))) as { otherPurchaseId?: unknown };
  const otherPurchaseId = typeof body.otherPurchaseId === "string" ? body.otherPurchaseId : "";
  if (!otherPurchaseId) return NextResponse.json({ error: "Pick the stashed item to trade." }, { status: 400 });

  try {
    const result = await tradeSurpriseSpin({ liveRoomId, purchaseId, actorUserId: host.userId, otherPurchaseId });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof SurpriseSetToolError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    }
    console.error("[surprise-set trade]", { liveRoomId, purchaseId, e });
    return NextResponse.json({ error: "Could not trade. Try again." }, { status: 500 });
  }
}
