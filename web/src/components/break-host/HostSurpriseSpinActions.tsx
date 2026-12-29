"use client";

import { useState } from "react";
import type { HostRecentSaleRowDTO } from "@/lib/live-room-recent-sales";
import { respinSurpriseUnit, takeOutSurpriseUnit } from "@/lib/surprise-set-host-client";

type Spin = NonNullable<HostRecentSaleRowDTO["surpriseSpin"]>;

/**
 * "Take out" / "Spin again" for one Surprise Set spin in the host's sales list.
 * Each needs a second tap to confirm. The buyer is told about the change, and nothing is refunded.
 */
export function HostSurpriseSpinActions({
  liveRoomId,
  spin,
  onChanged,
}: {
  liveRoomId: string;
  spin: Spin;
  onChanged?: () => void;
}) {
  const [confirm, setConfirm] = useState<"take_out" | "respin" | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  if (!spin.canTakeOut && !spin.canRespin) return null;

  const run = async (kind: "take_out" | "respin") => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const res = kind === "take_out" ? await takeOutSurpriseUnit(liveRoomId, spin.purchaseId) : await respinSurpriseUnit(liveRoomId, spin.purchaseId);
    setBusy(false);
    setConfirm(null);
    if (!res.ok) {
      setMessage({ kind: "error", text: res.error });
      return;
    }
    setMessage({
      kind: "ok",
      text: kind === "take_out" ? "Taken out and returned to the set." : "Spun again — the reveal is playing.",
    });
    onChanged?.();
  };

  const btn =
    "rounded-md border px-2 py-0.5 text-[10px] font-black uppercase tracking-wide disabled:opacity-50";

  return (
    <span className="inline-flex flex-col items-end gap-1">
      {confirm ? (
        <span className="inline-flex flex-col items-end gap-1">
          <span className="max-w-[14rem] text-right text-[10px] font-semibold text-zinc-300">
            {confirm === "take_out"
              ? "Put this item back in the set? The buyer keeps the spin, no refund."
              : "Draw a new item for this buyer at the same price?"}
          </span>
          <span className="inline-flex gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(confirm)}
              className={`${btn} border-amber-400/45 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25`}
            >
              {busy ? "Working…" : confirm === "take_out" ? "Yes, take out" : "Yes, spin"}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirm(null)} className={`${btn} border-white/15 text-zinc-300 hover:bg-white/[0.06]`}>
              Cancel
            </button>
          </span>
        </span>
      ) : (
        <span className="inline-flex gap-1">
          {spin.canTakeOut ? (
            <button type="button" onClick={() => setConfirm("take_out")} className={`${btn} border-white/15 text-zinc-200 hover:bg-white/[0.06]`}>
              Take out
            </button>
          ) : null}
          {spin.canRespin ? (
            <button type="button" onClick={() => setConfirm("respin")} className={`${btn} border-white/15 text-zinc-200 hover:bg-white/[0.06]`}>
              Spin again
            </button>
          ) : null}
        </span>
      )}
      {message ? (
        <span className={`max-w-[14rem] text-right text-[10px] font-semibold ${message.kind === "ok" ? "text-emerald-300" : "text-rose-300"}`}>
          {message.text}
        </span>
      ) : null}
    </span>
  );
}
