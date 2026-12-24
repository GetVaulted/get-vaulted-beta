"use client";

import { useEffect, useMemo, useState } from "react";
import type { LiveRoomItemDTO } from "@/lib/live-room-serialize";
import { isVariantSalesFormat, variantBuyerSelectLabel } from "@/lib/live-item-variant-presets";
import { formatSoldSpotBuyerLabel } from "@/lib/live-variant-spot-board";

type SpotDraft = {
  id: string;
  label: string;
  priceUsd: number;
  isHot: boolean;
  sold: boolean;
  /** Host took it off the board without a sale ('Mark unavailable'). */
  removed: boolean;
  buyerUsername: string | null;
};

function parseUsd(raw: string): number | null {
  const cleaned = raw.replace(/[^\d.]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

function fmtUsd(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function variantsToDrafts(item: LiveRoomItemDTO): SpotDraft[] {
  return [...(item.variants ?? [])]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((v) => ({
      id: v.id,
      label: v.label,
      priceUsd: v.priceUsd,
      isHot: v.isHot,
      removed: v.status === "removed",
      sold: v.status !== "removed" && (v.quantityRemaining <= 0 || v.status === "sold_out"),
      buyerUsername: v.buyerUsername?.trim()?.replace(/^@+/, "") ?? null,
    }));
}

type Props = {
  open: boolean;
  item: LiveRoomItemDTO | null;
  busy?: boolean;
  onClose: () => void;
  onSave: (itemId: string, updates: Array<{ id: string; priceUsd?: number; isHot?: boolean }>) => void;
  /** Fix the buyer on a spot the host marked sold (typed the wrong username). */
  onChangeBuyer?: (variantId: string, username: string) => Promise<{ ok: boolean; error?: string }>;
  /** Take a team off the board without a sale. */
  onRetire?: (variantId: string) => Promise<{ ok: boolean; error?: string }>;
  /** Bring an unavailable team back. */
  onRestore?: (variantId: string) => Promise<{ ok: boolean; error?: string }>;
};

export function HostEditBreakSpotsModal({
  open,
  item,
  busy = false,
  onClose,
  onSave,
  onChangeBuyer,
  onRetire,
  onRestore,
}: Props) {
  const [spots, setSpots] = useState<SpotDraft[]>([]);
  const [basePrice, setBasePrice] = useState("");

  useEffect(() => {
    if (!open || !item) {
      setSpots([]);
      setBasePrice("");
      return;
    }
    setSpots(variantsToDrafts(item));
    setBasePrice("");
  }, [
    item?.id,
    open,
    // Refresh sold/open state when host marks spots sold while the editor can reopen.
    item?.variants
      ?.map((v) => `${v.id}:${v.quantityRemaining}:${v.status}:${v.priceUsd}:${v.isHot ? 1 : 0}`)
      .join("|"),
  ]);

  const boardLabel = item ? variantBuyerSelectLabel(item.salesFormat) : "Teams";
  const openCount = spots.filter((s) => !s.sold && !s.removed).length;
  const locked = item?.status === "sold";

  const applyBaseToOpen = () => {
    const parsed = parseUsd(basePrice);
    if (parsed == null) return;
    setSpots((prev) => prev.map((s) => (s.sold || s.removed ? s : { ...s, priceUsd: parsed })));
    setBasePrice("");
  };

  const toggleHot = (id: string) => {
    setSpots((prev) => prev.map((s) => (s.id === id && !s.sold && !s.removed ? { ...s, isHot: !s.isHot } : s)));
  };

  const setSpotPrice = (id: string, raw: string) => {
    const parsed = parseUsd(raw);
    if (parsed == null) return;
    setSpots((prev) => prev.map((s) => (s.id === id && !s.sold && !s.removed ? { ...s, priceUsd: parsed } : s)));
  };

  const save = () => {
    if (!item) return;
    const updates = spots
      .filter((s) => s.id && !s.sold && !s.removed)
      .map((s) => ({ id: s.id, priceUsd: s.priceUsd, isHot: s.isHot }));
    if (updates.length === 0) return;
    onSave(item.id, updates);
  };

  if (!open || !item || !isVariantSalesFormat(item.salesFormat)) return null;

  return (
    <div
      role="dialog"
      aria-modal
      aria-label="Edit team spots"
      className="fixed inset-x-0 bottom-0 top-[var(--site-header-offset)] z-[72] flex items-end justify-center bg-black/75 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[min(92dvh,720px)] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-amber-400/25 bg-[#0c0b10] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-200/90">{boardLabel}</p>
            <h2 className="mt-0.5 truncate text-base font-black text-white">{item.displayTitle || item.title}</h2>
            <p className="mt-0.5 text-[11px] font-semibold text-zinc-500">
              {openCount} open · tap a team to adjust price · ★ pins featured
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg border border-white/12 px-2.5 py-1 text-sm text-zinc-400 hover:bg-white/[0.06]"
          >
            ×
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {!locked ? (
            <div className="mb-3 flex items-end gap-2">
              <label className="min-w-0 flex-1">
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-zinc-500">
                  Set all open spots
                </span>
                <div className="relative">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-500">
                    $
                  </span>
                  <input
                    inputMode="decimal"
                    value={basePrice}
                    onChange={(e) => setBasePrice(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-white/12 bg-black/40 py-2 pl-6 pr-2 text-sm font-semibold text-zinc-100 outline-none focus:border-amber-400/40"
                  />
                </div>
              </label>
              <button
                type="button"
                disabled={busy || !basePrice.trim()}
                onClick={applyBaseToOpen}
                className="shrink-0 rounded-lg border border-white/12 bg-white/[0.06] px-3 py-2 text-[10px] font-black uppercase tracking-wide text-zinc-200 disabled:opacity-40"
              >
                Apply
              </button>
            </div>
          ) : (
            <p className="mb-3 text-sm text-rose-300">This break is sold — spot pricing is locked. You can still correct a buyer.</p>
          )}

          <div className="flex flex-wrap gap-2">
            {spots.map((spot) => (
              <SpotEditorPill
                key={spot.id}
                spot={spot}
                disabled={busy || locked}
                onToggleHot={() => toggleHot(spot.id)}
                onPriceBlur={(raw) => setSpotPrice(spot.id, raw)}
                onChangeBuyer={onChangeBuyer ? (username) => onChangeBuyer(spot.id, username) : undefined}
                onRetire={onRetire ? () => onRetire(spot.id) : undefined}
                onRestore={onRestore ? () => onRestore(spot.id) : undefined}
              />
            ))}
          </div>
        </div>

        <div className="flex shrink-0 gap-2 border-t border-white/[0.08] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {!locked ? (
            <button
              type="button"
              disabled={busy}
              onClick={save}
              className="min-h-11 flex-1 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 text-sm font-black uppercase tracking-wide text-zinc-950 disabled:opacity-45"
            >
              {busy ? "Saving…" : "Save spots"}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 flex-1 rounded-xl border border-white/15 text-sm font-bold text-zinc-300"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function SpotEditorPill({
  spot,
  disabled,
  onToggleHot,
  onPriceBlur,
  onChangeBuyer,
  onRetire,
  onRestore,
}: {
  spot: SpotDraft;
  disabled?: boolean;
  onToggleHot: () => void;
  onPriceBlur: (raw: string) => void;
  onChangeBuyer?: (username: string) => Promise<{ ok: boolean; error?: string }>;
  onRetire?: () => Promise<{ ok: boolean; error?: string }>;
  onRestore?: () => Promise<{ ok: boolean; error?: string }>;
}) {
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const runAvailability = async (fn?: () => Promise<{ ok: boolean; error?: string }>) => {
    if (!fn) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await fn();
      if (!res.ok) setActionError(res.error ?? "That didn’t work. Try again.");
    } finally {
      setActionBusy(false);
    }
  };
  const [draft, setDraft] = useState<string | null>(null);
  const [editingBuyer, setEditingBuyer] = useState(false);
  const [buyerDraft, setBuyerDraft] = useState("");
  const [buyerSaving, setBuyerSaving] = useState(false);
  const [buyerError, setBuyerError] = useState<string | null>(null);

  const startBuyerEdit = () => {
    setBuyerDraft(spot.buyerUsername ?? "");
    setBuyerError(null);
    setEditingBuyer(true);
  };
  const saveBuyer = async () => {
    if (!onChangeBuyer) return;
    const next = buyerDraft.trim().replace(/^@+/, "");
    if (next.length < 3) {
      setBuyerError("Enter the buyer’s username.");
      return;
    }
    setBuyerSaving(true);
    setBuyerError(null);
    try {
      const res = await onChangeBuyer(next);
      if (!res.ok) {
        setBuyerError(res.error ?? "Could not change the buyer.");
        return;
      }
      setEditingBuyer(false);
    } finally {
      setBuyerSaving(false);
    }
  };
  const display = draft ?? fmtUsd(spot.priceUsd);

  useEffect(() => {
    setDraft(null);
  }, [spot.priceUsd]);

  return (
    <div
      className={`relative min-w-[7rem] max-w-[48%] flex-grow rounded-2xl border px-2.5 py-2 ${
        spot.removed
          ? "border-dashed border-rose-400/30 bg-rose-950/20"
          : spot.sold
          ? "border-dashed border-white/15 bg-white/[0.02]"
          : spot.isHot
            ? "border-amber-400/45 bg-amber-500/10"
            : "border-white/15 bg-white/[0.03]"
      }`}
    >
      {!spot.sold && !spot.removed ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onToggleHot}
          className={`absolute -top-1.5 right-1.5 rounded-full px-1.5 py-0.5 text-[8px] font-black uppercase ${
            spot.isHot ? "bg-red-600 text-white" : "bg-black/50 text-zinc-500 hover:text-amber-300"
          }`}
          aria-label={`${spot.isHot ? "Unpin" : "Pin"} ${spot.label}`}
        >
          {spot.isHot ? "Hot" : "★"}
        </button>
      ) : null}
      <p className={`truncate text-xs font-bold ${spot.sold || spot.removed ? "text-zinc-500 line-through" : "text-zinc-100"}`}>
        {spot.label}
      </p>
      {spot.removed ? (
        <div className="mt-1 space-y-1">
          <p className="text-[10px] font-semibold text-rose-300/90">Unavailable — no sale recorded</p>
          {onRestore ? (
            <button
              type="button"
              disabled={disabled || actionBusy}
              onClick={() => void runAvailability(onRestore)}
              className="w-full rounded-md border border-white/20 px-1.5 py-1 text-[10px] font-black uppercase text-zinc-100 hover:bg-white/10 disabled:opacity-50"
            >
              {actionBusy ? "Bringing back…" : "Bring back"}
            </button>
          ) : null}
          {actionError ? <p className="text-[10px] font-semibold text-rose-300">{actionError}</p> : null}
        </div>
      ) : spot.sold ? (
        editingBuyer ? (
          <div className="mt-1 space-y-1">
            <input
              autoFocus
              value={buyerDraft}
              disabled={buyerSaving}
              onChange={(e) => setBuyerDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void saveBuyer();
                if (e.key === "Escape") setEditingBuyer(false);
              }}
              placeholder="@username"
              aria-label={`Correct buyer for ${spot.label}`}
              className="w-full rounded-md border border-amber-400/40 bg-black/50 px-1.5 py-1 text-[11px] font-bold text-zinc-100 outline-none"
            />
            <div className="flex gap-1">
              <button
                type="button"
                disabled={buyerSaving}
                onClick={() => void saveBuyer()}
                className="flex-1 rounded-md bg-amber-500 px-1.5 py-1 text-[10px] font-black uppercase text-zinc-950 disabled:opacity-50"
              >
                {buyerSaving ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                disabled={buyerSaving}
                onClick={() => setEditingBuyer(false)}
                className="rounded-md border border-white/15 px-1.5 py-1 text-[10px] font-bold text-zinc-300"
              >
                Cancel
              </button>
            </div>
            {buyerError ? <p className="text-[10px] font-semibold text-rose-300">{buyerError}</p> : null}
          </div>
        ) : (
          <div className="mt-1 flex items-center justify-between gap-1">
            <p className="min-w-0 truncate text-[10px] font-semibold text-emerald-300/80">
              {formatSoldSpotBuyerLabel(spot.buyerUsername)}
            </p>
            {onChangeBuyer ? (
              <button
                type="button"
                onClick={startBuyerEdit}
                className="shrink-0 rounded-md border border-amber-400/40 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-200 hover:bg-amber-400/10"
              >
                Change
              </button>
            ) : null}
          </div>
        )
      ) : (
        <div className="relative mt-1">
          <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] text-zinc-500">
            $
          </span>
          <input
            inputMode="decimal"
            disabled={disabled}
            value={display}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (draft != null) onPriceBlur(draft);
              setDraft(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            className="w-full rounded-md border border-white/10 bg-black/35 py-1 pl-4 pr-1 text-[11px] font-bold tabular-nums text-amber-200 outline-none focus:border-amber-400/40 disabled:opacity-50"
          />
        </div>
      )}
      {!spot.sold && !spot.removed && onRetire ? (
        <>
          <button
            type="button"
            disabled={disabled || actionBusy}
            onClick={() => void runAvailability(onRetire)}
            title="Take this off the board without recording a sale"
            className="mt-1 w-full rounded-md border border-white/12 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-zinc-400 hover:border-rose-400/40 hover:text-rose-200 disabled:opacity-50"
          >
            {actionBusy ? "Removing…" : "Mark unavailable"}
          </button>
          {actionError ? <p className="mt-1 text-[10px] font-semibold text-rose-300">{actionError}</p> : null}
        </>
      ) : null}
    </div>
  );
}

export function variantItemForSpotEditor(args: {
  activeBoardRow: { item: LiveRoomItemDTO } | null;
  previewQueueRow?: { item: LiveRoomItemDTO } | null;
}): LiveRoomItemDTO | null {
  const active = args.activeBoardRow?.item;
  if (active && isVariantSalesFormat(active.salesFormat)) return active;
  const preview = args.previewQueueRow?.item;
  if (
    preview &&
    isVariantSalesFormat(preview.salesFormat) &&
    preview.status !== "sold" &&
    preview.status !== "skipped"
  ) {
    return preview;
  }
  return null;
}
