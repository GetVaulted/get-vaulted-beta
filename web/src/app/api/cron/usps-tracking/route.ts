import { NextResponse } from "next/server";
import { reportCronAnomaly } from "@/lib/cron-anomaly-alert";
import { syncUspsTracking } from "@/services/shipping/usps-tracking-sync";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Checks USPS for scans on labels bought directly from USPS and moves those orders along
 * (shipped, in transit, out for delivery, delivered). Runs every 15 minutes from
 * netlify/functions/usps-tracking-cron.ts. Protect with CRON_SECRET.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
    }
  } else if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const report = await syncUspsTracking();
    if (report.errors > 0) reportCronAnomaly("usps-tracking", `${report.errors} tracking lookup(s) failed`);
    return NextResponse.json({ ok: true, report });
  } catch (e) {
    reportCronAnomaly("usps-tracking", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: "USPS tracking sync failed" }, { status: 500 });
  }
}
