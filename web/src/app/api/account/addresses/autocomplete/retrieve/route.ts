import { NextResponse } from "next/server";
import { resolveAccountUserId } from "@/lib/resolve-account-auth";
import { resolveShippoAutocompleteAddress } from "@/lib/shippo-address-autocomplete";
import { isShippoConfigured } from "@/lib/shippo";
import { shouldUseUspsLabels } from "@/lib/usps/order-label";

export async function GET(req: Request) {
  const auth = await resolveAccountUserId(req, { skipStripeSiblingSync: true });
  if (auth instanceof NextResponse) return auth;

  // Type-ahead came from Shippo. Once labels are bought from USPS there is no type-ahead: people type the
  // full address and USPS checks it on save. Older app versions still call this and simply get "off".
  if (await shouldUseUspsLabels()) {
    return NextResponse.json({ error: "Address autocomplete is not available." }, { status: 503 });
  }

  const url = new URL(req.url);
  const id = (url.searchParams.get("id") ?? "").trim();
  if (!id) {
    return NextResponse.json({ error: "Missing suggestion id." }, { status: 400 });
  }

  if (!isShippoConfigured()) {
    return NextResponse.json({ error: "Address autocomplete is not configured." }, { status: 503 });
  }

  try {
    const address = await resolveShippoAutocompleteAddress(id);
    if (!address) {
      return NextResponse.json({ error: "Could not resolve that address." }, { status: 404 });
    }
    return NextResponse.json({ address });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[addresses/autocomplete/retrieve]", msg);
    return NextResponse.json({ error: msg.slice(0, 240) }, { status: 502 });
  }
}
