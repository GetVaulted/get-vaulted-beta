"use client";

import { useState } from "react";
import {
  passSurpriseSpinClient,
  stashSurpriseSpinClient,
  tradeSurpriseSpinClient,
} from "@/lib/surprise-set-host-client";
import type { SurpriseDecisionDTO } from "@/lib/surprise-set-host-tools";

/**
 * The prompt the seller answers after every Surprise Set spin: Stash (keep it), Pass (spin again), or
 * Trade (hand back 2 for 1 new spin). It stays on screen until each spin is answered. "Hide for now" only
 * folds it into a pill so the seller can keep working; the spin stays waiting.
 *
 * "Spin 2, keep 1": Pass as many times as the seller likes, then tap "Keep this one" on any result the spin
 * landed on. Every result not kept goes back in the set.
 */
export function HostSurpriseDecisionPrompt({
  liveRoomId,
  decisions,
  onChanged,
}: {
  liveRoomId: string;
  decisions: SurpriseDecisionDTO[];
  onChanged: () => void;
}) {
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const first = decisions[0] ?? null;
  const firstId = first?.purchaseId ?? null;
  const count = decisions.length;

  // A new spin, or a new result on the same spin, always brings the prompt back (reset while rendering, not in an effect).
  const promptKey = `${firstId ?? ""}|${count}|${first?.current.label ?? ""}`;
  const [seenKey, setSeenKey] = useState(promptKey);
  if (seenKey !== promptKey) {
    setSeenKey(promptKey);
    setHidden(false);
    setPicking(false);
    setError(null);
  }

  if (!first) return null;

  const run = async (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await fn();
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setPicking(false);
    onChanged();
  };

  if (hidden) {
    return (
      <button
        type="button"
        onClick={() => setHidden(false)}
        className="fixed bottom-4 right-4 z-[80] rounded-full border border-amber-300/60 bg-amber-500 px-4 py-2 text-xs font-black uppercase tracking-wide text-black shadow-xl hover:bg-amber-400"
      >
        {count} spin{count === 1 ? "" : "s"} waiting · Stash / Pass / Trade
      </button>
    );
  }

  const allResults = [...first.earlier, first.current];
  const canTrade = first.tradeOptions.length > 0;
  const btn = "rounded-xl px-4 py-3 text-sm font-black uppercase tracking-wide disabled:opacity-50";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Stash, pass or trade this spin"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/12 bg-zinc-950 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[11px] font-black uppercase tracking-widest text-amber-300">
            @{first.buyerUsername} spun{count > 1 ? ` · ${count} waiting` : ""}
          </p>
          <button
            type="button"
            onClick={() => setHidden(true)}
            className="text-[11px] font-semibold text-zinc-400 hover:text-zinc-200"
          >
            Hide for now
          </button>
        </div>

        <p className="mt-3 text-center text-2xl font-black leading-tight text-white">{first.current.name}</p>
        <p className="mt-1 text-center text-xs text-zinc-400">{first.itemTitle}</p>

        {first.earlier.length > 0 ? (
          <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <p className="text-[10px] font-black uppercase tracking-wide text-zinc-400">
              This spin landed on {allResults.length} results. Keep one for the buyer:
            </p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {allResults.map((r, i) => {
                const isCurrent = i === allResults.length - 1;
                return (
                  <li key={r.label} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold text-zinc-100">
                      {r.name}
                      {isCurrent ? <span className="ml-1.5 text-[10px] font-black uppercase text-amber-300">latest</span> : null}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => stashSurpriseSpinClient(liveRoomId, first.purchaseId, r.label))}
                      className="shrink-0 rounded-md border border-emerald-400/45 bg-emerald-500/15 px-2 py-1 text-[10px] font-black uppercase tracking-wide text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      Keep this one
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {picking ? (
          <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <p className="text-[10px] font-black uppercase tracking-wide text-zinc-400">
              Trade {first.current.name} plus one of these for 1 new spin:
            </p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {first.tradeOptions.map((o) => (
                <li key={o.purchaseId} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-semibold text-zinc-100">{o.name}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => tradeSurpriseSpinClient(liveRoomId, first.purchaseId, o.purchaseId))}
                    className="shrink-0 rounded-md border border-sky-400/45 bg-sky-500/15 px-2 py-1 text-[10px] font-black uppercase tracking-wide text-sky-100 hover:bg-sky-500/25 disabled:opacity-50"
                  >
                    Trade these 2
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setPicking(false)} className="mt-2 text-[11px] font-semibold text-zinc-400 hover:text-zinc-200">
              Back
            </button>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => stashSurpriseSpinClient(liveRoomId, first.purchaseId))}
              className={`${btn} bg-emerald-500 text-black hover:bg-emerald-400`}
            >
              Stash
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => passSurpriseSpinClient(liveRoomId, first.purchaseId))}
              className={`${btn} bg-amber-500 text-black hover:bg-amber-400`}
            >
              Pass
            </button>
            <button
              type="button"
              disabled={busy || !canTrade}
              onClick={() => setPicking(true)}
              className={`${btn} bg-sky-500 text-black hover:bg-sky-400`}
            >
              Trade
            </button>
          </div>
        )}

        {!picking ? (
          <p className="mt-3 text-center text-[11px] leading-snug text-zinc-400">
            Stash keeps it. Pass spins again (you can still go back to this one). Trade hands back 2 stashed items for 1 free spin
            {canTrade ? "." : " — needs another stashed item from this buyer."}
          </p>
        ) : null}
        {busy ? <p className="mt-2 text-center text-xs font-semibold text-zinc-300">Working…</p> : null}
        {error ? <p className="mt-2 text-center text-xs font-semibold text-rose-300">{error}</p> : null}
      </div>
    </div>
  );
}
