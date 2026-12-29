"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { HostPayFeeButton } from "@/components/break-host/HostPayFeeButton";
import { HostSurpriseSpinActions } from "@/components/break-host/HostSurpriseSpinActions";
import { saleFeeDue } from "@/lib/host-off-platform-fee";
import {
  buildHostOrdersView,
  type HostOrdersFilter,
  type HostOrdersSort,
} from "@/lib/host-orders-view";
import type { HostRecentSaleRowDTO } from "@/lib/live-room-recent-sales";

type Props = {
  open: boolean;
  onClose: () => void;
  roomId: string;
};

function fmtUsd(n: number) {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" });
}

/**
 * Host "Paid orders" popup: every sale this show, numbered in the order they happened, so the host
 * can see exactly who bought what and when. Loads fresh each time it opens.
 */
export function HostOrdersModal(props: Props) {
  // Mount only while open so it always starts from a fresh fetch.
  if (!props.open) return null;
  return <HostOrdersPanel {...props} />;
}

function HostOrdersPanel({ onClose, roomId }: Props) {
  const [rows, setRows] = useState<HostRecentSaleRowDTO[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<HostOrdersFilter>("paid");
  const [sort, setSort] = useState<HostOrdersSort>("newest");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/host-orders`, { cache: "no-store" });
      const j = (await res.json().catch(() => ({}))) as {
        sales?: HostRecentSaleRowDTO[];
        truncated?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setError(j.error ?? "Could not load orders.");
        return;
      }
      setRows(j.sales ?? []);
      setTruncated(Boolean(j.truncated));
    } catch {
      setError("Could not load orders. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const view = useMemo(() => buildHostOrdersView(rows ?? [], { filter, sort }), [rows, filter, sort]);

  const seg = (active: boolean) =>
    `rounded-full px-3 py-1 text-[11px] font-bold transition ${
      active ? "bg-white text-black" : "text-zinc-300 hover:bg-white/10"
    }`;

  return (
    <div
      role="dialog"
      aria-modal
      aria-label="Orders this show"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[min(720px,90vh)] w-full max-w-[640px] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-zinc-950 shadow-[0_30px_90px_-30px_rgba(0,0,0,0.95)]">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
          <div>
            <h2 className="text-[15px] font-extrabold text-white">Orders this show</h2>
            <p className="mt-0.5 text-[12px] text-zinc-400">
              {rows
                ? `${view.paidCount} paid · ${fmtUsd(view.paidTotalUsd)}`
                : loading
                  ? "Loading…"
                  : "—"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-bold text-zinc-200 hover:bg-white/[0.07] disabled:opacity-50"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close orders"
              className="inline-flex size-8 items-center justify-center rounded-lg border border-white/15 text-sm font-bold text-zinc-200 hover:bg-white/[0.07]"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2">
          <div className="flex items-center gap-1 rounded-full border border-white/12 bg-black/40 p-0.5" role="group" aria-label="Show">
            <button type="button" className={seg(filter === "paid")} onClick={() => setFilter("paid")}>
              Paid
            </button>
            <button type="button" className={seg(filter === "all")} onClick={() => setFilter("all")}>
              All activity
            </button>
          </div>
          <div className="flex items-center gap-1 rounded-full border border-white/12 bg-black/40 p-0.5" role="group" aria-label="Order">
            <button type="button" className={seg(sort === "newest")} onClick={() => setSort("newest")}>
              Newest first
            </button>
            <button type="button" className={seg(sort === "oldest")} onClick={() => setSort("oldest")}>
              Oldest first
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
          {error ? (
            <p className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-[12px] text-rose-100">{error}</p>
          ) : rows === null ? (
            <p className="py-8 text-center text-[12px] text-zinc-500">Loading orders…</p>
          ) : view.items.length === 0 ? (
            <p className="py-8 text-center text-[12px] text-zinc-500">
              {filter === "paid" ? "No paid orders on this show yet." : "No activity on this show yet."}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {view.items.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-black/35 px-3 py-2.5"
                >
                  <span className="w-9 shrink-0 text-right font-mono text-[12px] font-bold tabular-nums text-zinc-500">
                    #{r.seq}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-zinc-100">
                      @{r.buyerUsername}
                      {r.spotLabel && r.spotLabel !== r.itemTitle ? (
                        <span className="font-medium text-zinc-400"> · {r.spotLabel}</span>
                      ) : null}
                    </p>
                    <p className="truncate text-[11px] text-zinc-500">
                      {r.itemTitle} · {fmtTime(r.occurredAt)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-[13px] font-bold tabular-nums text-zinc-100">{fmtUsd(r.amountUsd)}</p>
                    {r.surpriseSpin ? (
                      <div className="mt-0.5 flex justify-end">
                        <HostSurpriseSpinActions liveRoomId={roomId} spin={r.surpriseSpin} onChanged={() => void load()} />
                      </div>
                    ) : null}
                    {(() => {
                      const due = saleFeeDue(r);
                      return due ? (
                        <div className="mt-0.5 flex justify-end">
                          <HostPayFeeButton liveRoomId={roomId} purchaseId={due.purchaseId} feeUsd={due.feeUsd} onPaid={() => void load()} />
                        </div>
                      ) : null;
                    })()}
                    <span
                      className={`mt-0.5 inline-block rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ${
                        r.paymentTone === "paid"
                          ? "border border-emerald-500/40 bg-emerald-950/45 text-emerald-200"
                          : r.paymentTone === "retry"
                            ? "border border-rose-500/45 bg-rose-950/40 text-rose-100"
                            : "border border-amber-500/35 bg-amber-950/35 text-amber-100"
                      }`}
                    >
                      {r.statusLabel}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {truncated ? (
            <p className="mt-3 text-center text-[11px] text-zinc-500">Showing the most recent sales only.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
