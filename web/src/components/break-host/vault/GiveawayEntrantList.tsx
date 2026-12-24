"use client";

import { useCallback, useEffect, useState } from "react";
import {
  buildEntrantViews,
  parseGiveawayEntriesPayload,
  type GiveawayEntrantView,
} from "@/lib/host-giveaway-entries";

/** Who has entered a giveaway (host view). Loads when mounted and whenever `refreshKey` changes. */
export function GiveawayEntrantList({
  liveRoomId,
  giveawayId,
  kind,
  refreshKey,
}: {
  liveRoomId: string;
  giveawayId: string;
  kind: "open" | "buyers";
  /** Changes when the entry count changes so the list stays current while entries are open. */
  refreshKey?: string | number;
}) {
  const [rows, setRows] = useState<GiveawayEntrantView[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/live-rooms/${encodeURIComponent(liveRoomId)}/giveaways/${encodeURIComponent(giveawayId)}/entries`,
        { credentials: "include" },
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = (json as { error?: unknown } | null)?.error;
        throw new Error(typeof msg === "string" && msg.trim() ? msg : "Could not load entrants.");
      }
      setRows(buildEntrantViews(parseGiveawayEntriesPayload(json), kind));
    } catch (e) {
      setRows(null);
      setError(e instanceof Error ? e.message : "Could not load entrants.");
    } finally {
      setLoading(false);
    }
  }, [giveawayId, kind, liveRoomId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (error) {
    return (
      <div className="mt-2 flex items-center gap-2 text-[10px]">
        <span className="font-semibold text-rose-300">{error}</span>
        <button type="button" onClick={() => void load()} className="font-black uppercase text-zinc-300 underline">
          Retry
        </button>
      </div>
    );
  }
  if (loading && !rows) return <p className="mt-2 text-[10px] text-zinc-500">Loading entrants…</p>;
  if (!rows?.length) return <p className="mt-2 text-[10px] text-zinc-500">No entrants yet.</p>;

  return (
    <ol className="mt-2 max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-white/[0.06] bg-black/30 p-1.5 [scrollbar-width:thin]">
      {rows.map((r) => (
        <li key={r.userId} className="flex items-center gap-2 text-[10px]">
          <span className="w-5 shrink-0 text-right tabular-nums text-zinc-600">{r.position}</span>
          <span className="min-w-0 flex-1 truncate font-semibold text-zinc-100">@{r.username}</span>
          {r.methodLabel ? (
            <span className="shrink-0 rounded border border-white/10 px-1 text-[8px] font-bold uppercase text-zinc-400">
              {r.methodLabel}
            </span>
          ) : null}
          {r.leftShow ? <span className="shrink-0 text-[8px] font-bold uppercase text-amber-300/80">Left show</span> : null}
        </li>
      ))}
    </ol>
  );
}
