import { NextResponse } from "next/server";
import { CardSightError, identifyCardImage, isCardSightConfigured } from "@/lib/cardsight";
import { prisma } from "@/lib/prisma";
import { resolveVaultUserId } from "@/lib/resolve-vault-user";
import { candidatesFromDetections } from "@/lib/vault-scan";
import { MAX_SCANS_PER_DAY, scansUsedToday } from "@/lib/vault-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** POST multipart: `image` (jpeg/png/webp), optional `segment` (e.g. "football", "pokemon"). Returns matches to confirm. */
export async function POST(req: Request) {
  const auth = await resolveVaultUserId(req);
  if (auth instanceof NextResponse) return auth;
  if (!isCardSightConfigured()) {
    return NextResponse.json({ error: "Card scanning is not turned on yet." }, { status: 503 });
  }

  if ((await scansUsedToday(auth.userId)) >= MAX_SCANS_PER_DAY) {
    return NextResponse.json(
      { error: `You've reached today's scan limit (${MAX_SCANS_PER_DAY}). It resets within 24 hours.` },
      { status: 429 },
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Send the photo as multipart form data." }, { status: 400 });
  }
  const file = form.get("image") ?? form.get("file");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "Add a photo of the card." }, { status: 400 });
  if (file.size === 0) return NextResponse.json({ error: "That photo is empty." }, { status: 400 });
  if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: "That photo is too large (8 MB max)." }, { status: 413 });
  const mime = file.type && file.type.startsWith("image/") ? file.type : "image/jpeg";
  const segmentRaw = form.get("segment");
  const segment = typeof segmentRaw === "string" && /^[A-Za-z0-9 _-]{1,60}$/.test(segmentRaw.trim()) ? segmentRaw.trim() : null;

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = await identifyCardImage({ image: bytes, mimeType: mime, segment });
    const detections = candidatesFromDetections(res.detections);
    const advisories = (res.messages ?? []).map((m) => m.message).filter((m): m is string => Boolean(m));

    // Visible in Netlify function logs so a "no match" can be told apart from "nothing found in the photo".
    console.info("[vault-scan]", {
      segment,
      bytes: file.size,
      detectedCount: res.detectedCount ?? null,
      identifiedCount: res.identifiedCount ?? null,
      rawDetections: res.detections?.length ?? 0,
      returned: detections.length,
      confidences: (res.detections ?? []).map((d) => d.confidence),
      advisories,
    });

    await prisma.vaultScanLog.create({ data: { userId: auth.userId, identifiedCount: detections.length } });
    return NextResponse.json({
      detections,
      diagnostics: {
        detectedCount: res.detectedCount ?? null,
        identifiedCount: res.identifiedCount ?? null,
        advisories,
      },
      scansLeftToday: Math.max(0, MAX_SCANS_PER_DAY - (await scansUsedToday(auth.userId))),
    });
  } catch (e) {
    if (e instanceof CardSightError) {
      const status = e.status === 429 ? 503 : e.status >= 400 && e.status < 600 ? e.status : 502;
      return NextResponse.json({ error: e.message }, { status });
    }
    return NextResponse.json({ error: "Could not read that card. Try again." }, { status: 500 });
  }
}
