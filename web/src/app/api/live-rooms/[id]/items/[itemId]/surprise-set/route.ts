import { NextResponse } from "next/server";
import { safeDecodeRouteSegment } from "@/lib/live-loader-debug";
import { requireLiveRoomHostUser } from "@/lib/resolve-live-room-host-user";
import { getSurpriseSetForHost, SurpriseSetToolError, updateSurpriseSetRemainingItems } from "@/lib/surprise-set-host-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Host only: the whole set (with retail prices and weights) and how many of each item were already drawn. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; itemId: string }> }) {
  const { id: rawRoom, itemId: rawItem } = await ctx.params;
  const liveRoomId = safeDecodeRouteSegment(rawRoom ?? "");
  const liveRoomItemId = safeDecodeRouteSegment(rawItem ?? "");

  const host = await requireLiveRoomHostUser(liveRoomId, req);
  if (host instanceof NextResponse) return host;

  try {
    const set = await getSurpriseSetForHost({ liveRoomId, liveRoomItemId });
    return NextResponse.json({ set }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof SurpriseSetToolError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    }
    console.error("[surprise-set load]", { liveRoomId, liveRoomItemId, e });
    return NextResponse.json({ error: "Could not load the set." }, { status: 500 });
  }
}

/**
 * Host tool: edit the items still in a live Surprise Set. Body: `{ items: [{ name, quantity, msrpUsd, weightOz? }] }`
 * listing the WHOLE set as it should be. Units already drawn can't change or be removed.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string; itemId: string }> }) {
  const { id: rawRoom, itemId: rawItem } = await ctx.params;
  const liveRoomId = safeDecodeRouteSegment(rawRoom ?? "");
  const liveRoomItemId = safeDecodeRouteSegment(rawItem ?? "");

  const host = await requireLiveRoomHostUser(liveRoomId, req);
  if (host instanceof NextResponse) return host;

  let body: { items?: unknown };
  try {
    body = (await req.json()) as { items?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const result = await updateSurpriseSetRemainingItems({
      liveRoomId,
      liveRoomItemId,
      rawItems: body.items,
      actorUserId: host.userId,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof SurpriseSetToolError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    }
    console.error("[surprise-set edit items]", { liveRoomId, liveRoomItemId, e });
    return NextResponse.json({ error: "Could not update the set. Try again." }, { status: 500 });
  }
}
