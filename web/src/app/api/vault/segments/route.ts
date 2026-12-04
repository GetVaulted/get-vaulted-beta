import { NextResponse } from "next/server";
import { CardSightError, isCardSightConfigured, listIdentifiableSegments } from "@/lib/cardsight";
import { resolveVaultUserId } from "@/lib/resolve-vault-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Categories the scanner can read (sports, Pokémon, Magic, …) so the app can offer a picker. */
export async function GET(req: Request) {
  const auth = await resolveVaultUserId(req);
  if (auth instanceof NextResponse) return auth;
  if (!isCardSightConfigured()) return NextResponse.json({ enabled: false, segments: [] });
  try {
    const segments = await listIdentifiableSegments();
    return NextResponse.json({
      enabled: true,
      segments: segments.map((s) => ({ id: s.id, name: s.name, shortname: s.shortname })),
    });
  } catch (e) {
    const status = e instanceof CardSightError ? e.status : 502;
    return NextResponse.json({ error: e instanceof Error ? e.message : "Unavailable" }, { status: status >= 400 ? status : 502 });
  }
}
