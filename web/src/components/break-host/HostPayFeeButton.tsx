"use client";

import { useState } from "react";
import { createOffPlatformFeeCheckout } from "@/lib/host-off-platform-fee";

function fmtUsd(n: number) {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * "Pay fee $X" for an off-platform (mark-sold) sale. Opens the payment page in a new tab so the host
 * never leaves the live console. If the browser blocks the new tab, a link is shown instead.
 */
export function HostPayFeeButton({
  liveRoomId,
  purchaseId,
  feeUsd,
  onPaid,
}: {
  liveRoomId: string;
  purchaseId: string;
  feeUsd: number;
  /** Called when the server says this fee is already settled, so the list can refresh. */
  onPaid?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);

  const pay = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setFallbackUrl(null);
    // Open the tab now (inside the click) so popup blockers allow it; point it at the payment page after.
    const tab = typeof window !== "undefined" ? window.open("", "_blank") : null;
    try {
      const res = await createOffPlatformFeeCheckout(liveRoomId, purchaseId);
      if (!res.ok) {
        tab?.close();
        setError(res.error);
        return;
      }
      if (res.alreadyPaid || !res.url) {
        tab?.close();
        onPaid?.();
        return;
      }
      if (tab) {
        tab.opener = null;
        tab.location.href = res.url;
      } else {
        setFallbackUrl(res.url);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <button
        type="button"
        onClick={() => void pay()}
        disabled={busy}
        className="rounded-md border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-amber-100 hover:bg-amber-500/25 disabled:opacity-50"
      >
        {busy ? "Opening…" : `Pay fee ${fmtUsd(feeUsd)}`}
      </button>
      {fallbackUrl ? (
        <a href={fallbackUrl} target="_blank" rel="noopener noreferrer" className="text-[10px] font-semibold text-amber-200 underline">
          Open payment page
        </a>
      ) : null}
      {error ? <span className="max-w-[12rem] text-right text-[10px] font-semibold text-rose-300">{error}</span> : null}
    </span>
  );
}
