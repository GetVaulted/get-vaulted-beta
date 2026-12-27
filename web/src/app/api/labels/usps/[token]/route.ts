import { NextResponse } from "next/server";
import { loadUspsLabelFileByToken } from "@/lib/usps/label-storage";

export const runtime = "nodejs";

/**
 * Serves a label bought directly from USPS. The 256-bit token in the URL is the access control, the same
 * way a Shippo label link works, so it opens from the phone app and a print window without signing in.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const file = await loadUspsLabelFileByToken(token);
  if (!file) return NextResponse.json({ error: "Label not found." }, { status: 404 });
  if (file.canceled) return NextResponse.json({ error: "This label was canceled." }, { status: 410 });

  return new NextResponse(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
