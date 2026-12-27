import { NextResponse } from "next/server";
import { isUspsConfigured } from "@/lib/usps/config";
import { shouldUseUspsLabels } from "@/lib/usps/order-label";
import { quoteUspsGroundCents, uspsGroundCheckoutQuote } from "@/lib/usps/quote";

export const runtime = "nodejs";

/** Only used when the buyer's ZIP is not known yet: a mid-distance ZIP so the number is a fair "typical" price. */
const BENCHMARK_TO_ZIP = "10001";

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Shipping price preview for the phone app's "create listing" screen.
 *
 * The app asks a Netlify function for Shippo rates. That function now asks this route first:
 * - USPS labels switched ON  -> answers `{ provider: "usps", rates: [...] }` and the app shows those.
 * - USPS labels switched OFF -> answers `{ provider: "shippo", rates: [] }` and the function carries on with
 *   Shippo exactly as before.
 * The answer is only a public price quote, so it needs no sign-in.
 */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!(await shouldUseUspsLabels())) {
    return NextResponse.json({ provider: "shippo", rates: [] });
  }
  if (!isUspsConfigured()) {
    return NextResponse.json({ provider: "usps", rates: [], error: "Shipping rates are not available yet." });
  }
  if (body.international === true) {
    return NextResponse.json({ provider: "usps", rates: [], error: "Get Vaulted ships within the US only." });
  }

  const fromZip = String(body.ship_from_zip ?? "").replace(/\D/g, "").slice(0, 5);
  const toRaw = String(body.ship_to_zip ?? "").replace(/\D/g, "").slice(0, 5);
  const toZip = toRaw.length === 5 ? toRaw : BENCHMARK_TO_ZIP;
  const weightLb = num(body.weight_lb);
  const l = num(body.length_in);
  const w = num(body.width_in);
  const h = num(body.height_in);
  if (fromZip.length !== 5) {
    return NextResponse.json({ provider: "usps", rates: [], error: "Enter a valid 5-digit US ship-from ZIP code." }, { status: 400 });
  }
  if (weightLb == null || l == null || w == null || h == null) {
    return NextResponse.json({ provider: "usps", rates: [], error: "Package weight and dimensions must be greater than zero." }, { status: 400 });
  }

  try {
    const cents = await quoteUspsGroundCents({
      fromZip,
      toZip,
      weightOz: weightLb * 16,
      lengthIn: l,
      widthIn: w,
      heightIn: h,
    });
    return NextResponse.json({ provider: "usps", rates: [uspsGroundCheckoutQuote(cents)], mock: false });
  } catch (e) {
    console.error("[listing-rates] USPS quote failed", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ provider: "usps", rates: [], error: "Could not get a USPS rate right now. Try again in a moment." }, { status: 502 });
  }
}
