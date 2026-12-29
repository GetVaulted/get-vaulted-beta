"use client";

import { useEffect, useMemo, useState } from "react";
import { loadSurpriseSetForHost, saveSurpriseSetItems } from "@/lib/surprise-set-host-client";
import {
  SURPRISE_SET_MAX_UNITS,
  formatOddsPercent,
  validateSurpriseSetItems,
} from "../../../../shared/surprise-set";

type Row = { id: string; name: string; quantity: string; msrp: string; weight: string; drawn: number };

const newId = () => Math.random().toString(36).slice(2, 10);
const inputClass =
  "w-full rounded-lg border border-white/10 bg-[#0c0c10] px-2.5 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600 disabled:opacity-60";

/**
 * Edit what is still in a live Surprise Set. Units already drawn are locked: an item's quantity can't go
 * below what was drawn, and a drawn item can't be removed or renamed. Buyers see updated odds right away.
 * Mount it only while it is open: it loads the set once, when it appears.
 */
export function HostEditSurpriseSetModal({
  liveRoomId,
  itemId,
  onClose,
  onSaved,
}: {
  liveRoomId: string;
  itemId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [title, setTitle] = useState("");
  const [unitPrice, setUnitPrice] = useState<number | null>(null);
  const [payingNow, setPayingNow] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadSurpriseSetForHost(liveRoomId, itemId).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setLoadError(res.error);
        return;
      }
      setTitle(res.set.title);
      setUnitPrice(res.set.unitPriceUsd);
      setPayingNow(res.set.payingNow);
      setRows(
        res.set.items.map((i) => ({
          id: newId(),
          name: i.name,
          quantity: String(i.quantity),
          msrp: String(i.msrpUsd),
          weight: i.weightOz != null ? String(i.weightOz) : "",
          drawn: i.drawn,
        })),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [liveRoomId, itemId]);

  const items = useMemo(
    () =>
      (rows ?? [])
        .filter((r) => r.name.trim())
        .map((r) => ({
          name: r.name,
          quantity: r.quantity.trim() === "" ? Number.NaN : Number(r.quantity),
          msrpUsd: r.msrp.trim() === "" ? Number.NaN : Number(r.msrp),
          ...(r.weight.trim() === "" ? {} : { weightOz: Number(r.weight) }),
        })),
    [rows],
  );
  const check = useMemo(() => validateSurpriseSetItems(items, title, unitPrice), [items, title, unitPrice]);
  const belowDrawn = (rows ?? []).find((r) => r.name.trim() && Number(r.quantity) < r.drawn);
  const problem = belowDrawn
    ? `“${belowDrawn.name}” has already been drawn ${belowDrawn.drawn} time${belowDrawn.drawn === 1 ? "" : "s"}. Its quantity can’t go below ${belowDrawn.drawn}.`
    : !check.ok
      ? check.message
      : null;

  const update = (id: string, patch: Partial<Row>) => setRows((cur) => (cur ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const save = async () => {
    if (problem || saving) return;
    setSaving(true);
    setSaveError(null);
    const res = await saveSurpriseSetItems(liveRoomId, itemId, items);
    setSaving(false);
    if (!res.ok) {
      setSaveError(res.error);
      return;
    }
    onSaved();
    onClose();
  };

  const totalDrawn = (rows ?? []).reduce((n, r) => n + r.drawn, 0);
  const totalUnits = (rows ?? []).reduce((n, r) => (r.name.trim() && Number(r.quantity) > 0 ? n + Math.floor(Number(r.quantity)) : n), 0);

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Edit Surprise Set items">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#101015] p-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-zinc-100">Edit items in this set</h2>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Change what’s still in the set. Items already drawn are locked, and buyers see the new odds right away.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md px-2 text-xl leading-none text-zinc-500 hover:text-zinc-200" aria-label="Close">
            ×
          </button>
        </div>

        {loadError ? <p className="mt-4 text-sm text-rose-300">{loadError}</p> : null}
        {!rows && !loadError ? <p className="mt-4 text-sm text-zinc-400">Loading the set…</p> : null}

        {rows ? (
          <>
            <div className="mt-3 flex items-baseline justify-between text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
              <span>
                {totalDrawn} drawn · {Math.max(0, totalUnits - totalDrawn)} left
              </span>
              <span>
                {totalUnits} / {SURPRISE_SET_MAX_UNITS} units
              </span>
            </div>
            <div className="mt-2 grid grid-cols-[1fr_56px_76px_64px_28px] gap-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
              <span>Item</span>
              <span>Qty</span>
              <span>Retail $</span>
              <span>Oz each</span>
              <span />
            </div>
            <div className="mt-1 flex flex-col gap-2">
              {rows.map((r, i) => (
                <div key={r.id}>
                  <div className="grid grid-cols-[1fr_56px_76px_64px_28px] items-center gap-2">
                    <input
                      id={`edit-surprise-name-${r.id}`}
                      value={r.name}
                      onChange={(e) => update(r.id, { name: e.target.value })}
                      disabled={r.drawn > 0}
                      placeholder="Item name"
                      maxLength={48}
                      className={inputClass}
                      aria-label={`Item ${i + 1} name`}
                    />
                    <input
                      id={`edit-surprise-qty-${r.id}`}
                      value={r.quantity}
                      onChange={(e) => update(r.id, { quantity: e.target.value.replace(/[^\d]/g, "") })}
                      inputMode="numeric"
                      className={inputClass}
                      aria-label={`Item ${i + 1} quantity`}
                    />
                    <input
                      id={`edit-surprise-msrp-${r.id}`}
                      value={r.msrp}
                      onChange={(e) => update(r.id, { msrp: e.target.value.replace(/[^\d.]/g, "") })}
                      inputMode="decimal"
                      className={inputClass}
                      aria-label={`Item ${i + 1} retail price`}
                    />
                    <input
                      id={`edit-surprise-weight-${r.id}`}
                      value={r.weight}
                      onChange={(e) => update(r.id, { weight: e.target.value.replace(/[^\d.]/g, "") })}
                      inputMode="decimal"
                      placeholder="oz"
                      className={inputClass}
                      aria-label={`Item ${i + 1} shipping weight in ounces`}
                    />
                    <button
                      type="button"
                      onClick={() => setRows((cur) => (cur ?? []).filter((x) => x.id !== r.id))}
                      disabled={r.drawn > 0 || rows.length <= 2}
                      className="rounded-md text-lg leading-none text-zinc-500 hover:text-rose-300 disabled:opacity-30"
                      aria-label={`Remove item ${i + 1}`}
                      title={r.drawn > 0 ? "Already drawn — lower the quantity instead" : "Remove item"}
                    >
                      ×
                    </button>
                  </div>
                  {r.drawn > 0 ? (
                    <p className="mt-0.5 text-[10px] text-zinc-500">
                      {r.drawn} already drawn · quantity can’t go below {r.drawn}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setRows((cur) => [...(cur ?? []), { id: newId(), name: "", quantity: "1", msrp: "", weight: "", drawn: 0 }])}
              className="mt-2 rounded-lg border border-white/12 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/[0.06]"
            >
              + Add item
            </button>

            {payingNow > 0 ? (
              <p className="mt-3 text-[11px] text-amber-200">
                {payingNow} buyer{payingNow === 1 ? " is" : "s are"} paying for a spin right now. Keep at least that many units in the set.
              </p>
            ) : null}
            {problem ? (
              <p className="mt-3 text-[11px] text-rose-300">{problem}</p>
            ) : check.ok ? (
              <p className="mt-3 text-[11px] text-emerald-300">
                Looks good — {check.totalUnits} units, and the top item has a {formatOddsPercent(check.topItemOdds)} chance to be drawn.
              </p>
            ) : null}
            {saveError ? <p className="mt-2 text-[11px] font-semibold text-rose-300">{saveError}</p> : null}

            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-lg border border-white/12 px-4 py-2 text-sm font-semibold text-zinc-300 hover:bg-white/[0.06]">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={Boolean(problem) || saving}
                className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-bold text-black hover:bg-amber-300 disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
