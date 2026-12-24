"use client";

import { useCallback, useEffect, useState } from "react";
import {
  buildMoveConfirmBody,
  buildMovePreviewBody,
  endedShowsOnly,
  movableLots,
  type MoveSoldSpotsPreview,
} from "@/lib/host-move-spots";

type Props = {
  open: boolean;
  onClose: () => void;
  roomId: string;
  /** Called after spots moved, so the console can reload its lineup and sales. */
  onMoved: (result: { items: number; sourceTitle?: string }) => void;
};

type RoomOption = { id: string; title: string; status: string };

async function postMove(roomId: string, body: unknown): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/items/move-from-room`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, json };
}

/**
 * "Move sold spots" — finish a break across two shows. Pick an ended show, pick the lots whose spots
 * already sold, review who and what moves, confirm. Same two-step flow as the phone app: nothing is
 * written until the host confirms, and the server refuses if anything changed since the review.
 */
export function HostMoveSoldSpotsModal(props: Props) {
  if (!props.open) return null;
  return <MoveSpotsPanel {...props} />;
}

function MoveSpotsPanel({ onClose, roomId, onMoved }: Props) {
  const [rooms, setRooms] = useState<RoomOption[] | null>(null);
  const [sourceId, setSourceId] = useState("");
  const [lots, setLots] = useState<MoveSoldSpotsPreview["items"]>([]);
  const [lotsLoading, setLotsLoading] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [review, setReview] = useState<MoveSoldSpotsPreview | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/live-rooms?mine=1&includeEnded=1&limit=40", { cache: "no-store" });
        const j = (await res.json().catch(() => ({}))) as { rooms?: RoomOption[]; error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setError(j.error ?? "Could not load your past shows.");
          setRooms([]);
          return;
        }
        setRooms(endedShowsOnly(Array.isArray(j.rooms) ? j.rooms : [], roomId));
      } catch {
        if (!cancelled) {
          setError("Could not load your past shows. Check your connection and try again.");
          setRooms([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !working) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, working]);

  const chooseShow = useCallback(
    async (id: string) => {
      if (working || id === sourceId) return;
      setSourceId(id);
      setPicked([]);
      setReview(null);
      setLots([]);
      setError(null);
      setLotsLoading(true);
      try {
        const r = await postMove(roomId, buildMovePreviewBody(id, []));
        const preview = r.json.preview as MoveSoldSpotsPreview | undefined;
        if (!r.ok || !preview) {
          setError(typeof r.json.error === "string" ? r.json.error : "Could not load that show.");
          return;
        }
        setLots(movableLots(preview.items));
      } catch {
        setError("Could not load that show. Check your connection and try again.");
      } finally {
        setLotsLoading(false);
      }
    },
    [roomId, sourceId, working],
  );

  const togglePick = (id: string) => {
    if (working) return;
    setReview(null);
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const reviewMove = async () => {
    if (working || !sourceId || picked.length === 0) return;
    setWorking(true);
    setError(null);
    try {
      const r = await postMove(roomId, buildMovePreviewBody(sourceId, picked));
      const preview = r.json.preview as MoveSoldSpotsPreview | undefined;
      if (!r.ok || !preview) {
        setError(typeof r.json.error === "string" ? r.json.error : "Could not review that move.");
        return;
      }
      setReview(preview);
    } catch {
      setError("Could not review that move. Check your connection and try again.");
    } finally {
      setWorking(false);
    }
  };

  const confirmMove = async () => {
    if (working || !review || review.blockers.length > 0) return;
    setWorking(true);
    setError(null);
    try {
      const r = await postMove(roomId, buildMoveConfirmBody(sourceId, picked, review.totals));
      if (!r.ok) {
        setError(typeof r.json.error === "string" ? r.json.error : "Could not move the spots. Nothing was changed.");
        setReview(null); // numbers on screen may be stale — review again
        return;
      }
      const moved = (r.json.moved ?? {}) as { items?: number };
      onMoved({
        items: typeof moved.items === "number" ? moved.items : review.totals.items,
        sourceTitle: typeof r.json.sourceTitle === "string" ? r.json.sourceTitle : review.from.title,
      });
      onClose();
    } catch {
      setError("Could not move the spots. Nothing was changed.");
      setReview(null);
    } finally {
      setWorking(false);
    }
  };

  const rowCls = (on: boolean) =>
    `flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition disabled:opacity-60 ${
      on ? "border-white/45 bg-white/[0.08]" : "border-white/[0.08] bg-black/35 hover:bg-white/[0.05]"
    }`;

  return (
    <div
      role="dialog"
      aria-modal
      aria-label="Move sold spots"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !working) onClose();
      }}
    >
      <div className="flex max-h-[min(760px,92vh)] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-zinc-950 shadow-[0_30px_90px_-30px_rgba(0,0,0,0.95)]">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
          <div>
            <h2 className="text-[15px] font-extrabold text-white">Move sold spots</h2>
            <p className="mt-0.5 max-w-[460px] text-[12px] leading-snug text-zinc-400">
              Finish a break across two shows. Pick a show that has ended and the lots whose spots already sold. They
              move here with their buyers. Nothing is copied or charged again.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={working}
            aria-label="Close"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/15 text-sm font-bold text-zinc-200 hover:bg-white/[0.07] disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-zinc-500">1 · Show to move from</p>
          {rooms === null ? (
            <p className="text-[12px] text-zinc-500">Loading your shows…</p>
          ) : rooms.length === 0 ? (
            <p className="text-[12px] text-zinc-500">You have no ended shows to move spots from.</p>
          ) : (
            <ul className="space-y-1.5">
              {rooms.map((r) => (
                <li key={r.id}>
                  <button type="button" disabled={working} onClick={() => void chooseShow(r.id)} className={rowCls(sourceId === r.id)}>
                    <span className="min-w-0 truncate text-[13px] font-semibold text-zinc-100">{r.title || "Untitled show"}</span>
                    <span className="shrink-0 text-[11px] text-zinc-500">{sourceId === r.id ? "Selected" : "Ended"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {sourceId ? (
            <>
              <p className="pt-1 text-[10px] font-black uppercase tracking-[0.16em] text-zinc-500">2 · Lots with sold spots</p>
              {lotsLoading ? (
                <p className="text-[12px] text-zinc-500">Loading lots…</p>
              ) : lots.length === 0 && !error ? (
                <p className="text-[12px] text-zinc-500">
                  This show has no lots with sold spots. Use Copy last show for lots that did not sell.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {lots.map((lot) => {
                    const on = picked.includes(lot.id);
                    return (
                      <li key={lot.id}>
                        <button type="button" disabled={working} onClick={() => togglePick(lot.id)} className={rowCls(on)} aria-pressed={on}>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-semibold text-zinc-100">{lot.title || "Untitled lot"}</span>
                            <span className="block text-[11px] text-zinc-500">
                              {lot.paidSpots} sold spot{lot.paidSpots === 1 ? "" : "s"}
                              {lot.pendingSpots > 0 ? ` · ${lot.pendingSpots} waiting on payment` : ""}
                            </span>
                          </span>
                          <span className="shrink-0 text-[15px] text-zinc-300" aria-hidden>
                            {on ? "☑" : "☐"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          ) : null}

          {error ? <p className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-[12px] text-rose-100">{error}</p> : null}

          {review ? (
            <div className="space-y-1.5 rounded-xl border border-white/[0.12] bg-black/40 p-3">
              <p className="text-[13px] font-bold text-white">
                Moving {review.totals.items} lot{review.totals.items === 1 ? "" : "s"} · {review.totals.paidSpots} sold spot
                {review.totals.paidSpots === 1 ? "" : "s"} · {review.totals.buyers} buyer{review.totals.buyers === 1 ? "" : "s"}
              </p>
              <p className="text-[11px] text-zinc-400">
                From “{review.from.title || "Untitled show"}” to “{review.to.title || "this show"}”.
              </p>
              {review.buyers.slice(0, 8).map((b) => (
                <p key={b.username} className="text-[11px] text-zinc-300">
                  @{b.username} · {b.spots} spot{b.spots === 1 ? "" : "s"}
                </p>
              ))}
              {review.buyers.length > 8 ? <p className="text-[11px] text-zinc-500">and {review.buyers.length - 8} more</p> : null}
              {review.blockers.map((b) => (
                <p key={b} className="text-[12px] font-semibold text-rose-300">
                  {b}
                </p>
              ))}
              {review.warnings.map((w) => (
                <p key={w} className="text-[12px] text-amber-200">
                  {w}
                </p>
              ))}
              <p className="text-[11px] text-zinc-500">This moves the lots out of the old show. It can’t be undone from the console.</p>
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/[0.08] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={working}
            className="rounded-lg border border-white/15 px-3 py-2 text-[12px] font-bold text-zinc-200 hover:bg-white/[0.07] disabled:opacity-50"
          >
            Cancel
          </button>
          {!review ? (
            <button
              type="button"
              onClick={() => void reviewMove()}
              disabled={working || picked.length === 0}
              className="rounded-lg bg-white px-4 py-2 text-[12px] font-extrabold text-black disabled:opacity-40"
            >
              {working ? "Reviewing…" : `Review move${picked.length ? ` (${picked.length})` : ""}`}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void confirmMove()}
              disabled={working || review.blockers.length > 0}
              className="rounded-lg bg-white px-4 py-2 text-[12px] font-extrabold text-black disabled:opacity-40"
            >
              {working ? "Moving…" : "Confirm move"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
