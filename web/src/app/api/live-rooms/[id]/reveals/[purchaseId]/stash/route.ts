import { NextResponse } from "next/server";
import { safeDecodeRouteSegment } from "@/lib/live-loader-debug";
import { requireLiveRoomHostUser } from "@/lib/resolve-live-room-host-user";
import { stashSurpriseSpin, SurpriseSetToolError } from "@/lib/surprise-set-host-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Seller prompt answer: STASH. Keep a result for the buyer (the latest, or any earlier one this spin landed on) and close the prompt.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string; purchaseId: string }> }) {
  const { id: rawRoom, purchaseId: rawPurchase } = await ctx.params;
  const liveRoomId = safeDecodeRouteSegment(rawRoom ?? "");
  const purchaseId = safeDecodeRouteSegment(rawPurchase ?? "");

  const host = await requireLiveRoomHostUser(liveRoomId, req);
  if (host instanceof NextResponse) return host;
  const body = (await req.json().catch(() => ({}))) as { label?: unknown };
  const label = typeof body.label === "string" ? body.label : null;

  try {
    const result = await stashSurpriseSpin({ liveRoomId, purchaseId, actorUserId: host.userId, label });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof SurpriseSetToolError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    }
    console.error("[surprise-set stash]", { liveRoomId, purchaseId, e });
    return NextResponse.json({ error: "Could not stash that item. Try again." }, { status: 500 });
  }
}
