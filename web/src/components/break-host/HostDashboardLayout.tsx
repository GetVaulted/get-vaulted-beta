"use client";

import { useCallback, useState } from "react";
import {
  HostDashboardLayoutClassic,
  type HostDashboardLayoutProps,
} from "@/components/break-host/HostDashboardLayoutClassic";

export type { HostDashboardLayoutProps };

const VIEW_STORAGE_KEY = "gv.hostConsole.layout";
type ConsoleView = "studio" | "classic";

function readStoredView(): ConsoleView {
  try {
    return window.localStorage.getItem(VIEW_STORAGE_KEY) === "classic" ? "classic" : "studio";
  } catch {
    return "studio";
  }
}

type StudioTab = "chat" | "insights";

/**
 * PC host console, laid out like TikTok LIVE Studio:
 *   top     — controls (Go Live / Pause / Stop, share, OBS …) and a one-line stats strip
 *   left    — "Now selling" controls pinned above the lineup
 *   centre  — big vertical live preview with a control bar under it
 *   right   — live chat, with a tab for show insights (sales, fees, shipping, moderation)
 *
 * It only rearranges the same slots the classic layout renders, so every control keeps working.
 * The classic layout stays one click away ("Classic view") and the choice is remembered per browser.
 */
export function HostDashboardLayout(props: HostDashboardLayoutProps) {
  const [view, setView] = useState<ConsoleView>(() => (typeof window === "undefined" ? "studio" : readStoredView()));

  const switchView = useCallback((next: ConsoleView) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      /* private mode etc. — the choice just won't persist */
    }
  }, []);

  if (view === "classic") {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col">
        <HostDashboardLayoutClassic {...props} />
        <button
          type="button"
          onClick={() => switchView("studio")}
          className="absolute bottom-3 right-3 z-[80] rounded-full border border-white/15 bg-black/80 px-3 py-1.5 text-[11px] font-bold text-zinc-100 shadow-lg backdrop-blur hover:bg-white/10"
        >
          Try Studio view
        </button>
      </div>
    );
  }

  return <HostStudioLayout {...props} onClassic={() => switchView("classic")} />;
}

function HostStudioLayout({
  actionBar,
  kpis,
  renderVideo,
  videoTools,
  chat,
  nowSelling,
  teamBoard,
  centerActions,
  lineup,
  tiles,
  moderation,
  overlays,
  onClassic,
}: HostDashboardLayoutProps & { onClassic: () => void }) {
  const [tab, setTab] = useState<StudioTab>("chat");
  const [modOpen, setModOpen] = useState(false);

  const tabClass = (active: boolean) =>
    `relative px-3 py-2.5 text-[13px] font-bold transition-colors ${
      active ? "text-white" : "text-zinc-500 hover:text-zinc-200"
    }`;
  const tabUnderline = (active: boolean) =>
    active ? <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[#fe2c55]" aria-hidden /> : null;

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col gap-2 overflow-hidden bg-black p-2"
      data-host-dashboard
      data-tt-studio
    >
      {actionBar}
      {kpis}

      <div className="tt-studio-grid relative grid min-h-0 flex-1 gap-2">
        {/* LEFT — now selling (pinned) + lineup */}
        <aside className="flex min-h-0 min-w-0 flex-col gap-2" aria-label="Selling controls and lineup">
          <section
            className="tt-studio-panel max-h-[46%] shrink-0 overflow-y-auto overscroll-contain p-2"
            aria-label="Now selling controls"
          >
            {nowSelling}
          </section>
          <section className="tt-studio-panel flex min-h-0 flex-1 flex-col overflow-hidden" aria-label="Lineup">
            {lineup}
          </section>
        </aside>

        {/* CENTRE — live preview, control bar, team board */}
        <main className="flex min-h-0 min-w-0 flex-col gap-2">
          <div className="tt-studio-stage relative min-h-0 flex-1 overflow-hidden rounded-xl" data-host-dashboard-video>
            <div className="absolute inset-0">{renderVideo(true)}</div>
          </div>

          <div className="tt-studio-panel flex shrink-0 flex-wrap items-center gap-2 px-2.5 py-2">
            <span className="mr-1 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-zinc-400">
              <span className="size-1.5 rounded-full bg-[#fe2c55]" aria-hidden />
              Preview
            </span>
            {videoTools}
            {centerActions}
            <button
              type="button"
              onClick={onClassic}
              className="ml-auto inline-flex h-7 items-center rounded-lg border border-white/12 px-2.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            >
              Classic view
            </button>
          </div>

          {teamBoard ? (
            <div className="tt-studio-panel max-h-[40%] shrink-0 overflow-y-auto overscroll-contain p-2">{teamBoard}</div>
          ) : null}
        </main>

        {/* RIGHT — chat / insights */}
        <aside className="tt-studio-panel flex min-h-0 min-w-0 flex-col overflow-hidden" aria-label="Chat and insights">
          <div className="flex shrink-0 items-center border-b border-white/[0.08] px-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "chat"}
              onClick={() => setTab("chat")}
              className={tabClass(tab === "chat")}
            >
              Live chat
              {tabUnderline(tab === "chat")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "insights"}
              onClick={() => setTab("insights")}
              className={tabClass(tab === "insights")}
            >
              Show insights
              {tabUnderline(tab === "insights")}
            </button>
          </div>
          {/* Both stay mounted so chat keeps its scroll position and live state while you look at insights. */}
          <div className={tab === "chat" ? "flex min-h-0 flex-1 flex-col overflow-hidden" : "hidden"}>{chat}</div>
          <div
            className={
              tab === "insights" ? "flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-2" : "hidden"
            }
          >
            {tiles}
          </div>
          {/* Slow mode + co-moderators stay one click away from the chat, on either tab. */}
          {moderation ? (
            <div className="shrink-0 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setModOpen((v) => !v)}
                aria-expanded={modOpen}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left text-[12px] font-bold text-zinc-200 hover:bg-white/[0.04]"
              >
                <span>
                  Moderation <span className="font-medium text-zinc-500">· slow mode, moderators</span>
                </span>
                <span className="text-zinc-500" aria-hidden>
                  {modOpen ? "▾" : "▸"}
                </span>
              </button>
              {/* Stays mounted while collapsed so settings and in-flight changes aren't lost. */}
              <div className={modOpen ? "max-h-[min(340px,45vh)] overflow-y-auto overscroll-contain px-3 pb-3" : "hidden"}>
                {moderation}
              </div>
            </div>
          ) : null}
        </aside>
      </div>

      {overlays ? <div className="pointer-events-none fixed inset-0 z-[75]">{overlays}</div> : null}
    </div>
  );
}
