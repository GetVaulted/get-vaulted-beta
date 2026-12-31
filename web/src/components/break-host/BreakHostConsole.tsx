"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LiveVideoStage } from "@/components/live-auction/LiveVideoStage";
import { TeamBoardHostPanel } from "@/components/team-board/TeamBoardHostPanel";
import { TeamBoardOverlay } from "@/components/team-board/TeamBoardOverlay";
import { TeamBoardChromeButton } from "@/components/team-board/TeamBoardChromeButton";
import { LiveSellerCommandCenter } from "@/components/break-host/LiveSellerCommandCenter";
import { SellerLiveTermsGate } from "@/components/break-host/SellerLiveTermsGate";
import { LiveAuctionSoldCelebration } from "@/components/live-auction/LiveAuctionSoldCelebration";
import { LiveSpotTakenCelebration } from "@/components/live-auction/LiveSpotTakenCelebration";
import { VaultRevealOverlay } from "@/components/live-auction/VaultRevealOverlay";
import { useRevealChatHold } from "@/hooks/useRevealChatHold";
import { VaultHostAnnouncements } from "@/components/break-host/vault/VaultHostAnnouncements";
import { VaultHostLiveChatPanel } from "@/components/break-host/vault/VaultHostLiveChatPanel";
import { ExpandableLiveChatOverlay } from "@/components/live-auction/ExpandableLiveChatOverlay";
import { VaultHostStageEdgeRail } from "@/components/break-host/vault/VaultHostStageEdgeRail";
import { VaultHostRightRail } from "@/components/break-host/vault/VaultHostRightRail";
import { VaultPinnedLot } from "@/components/break-host/vault/VaultPinnedLot";
import { addModalModeForTab, isGiveawayTab, type SellerQueueAddModalMode, type SellerQueueTab } from "@/lib/seller-queue-tabs";
import type { LiveGiveawayDTO } from "@/lib/live-giveaway";
import {
  createLiveGiveawayClient,
  deleteLiveGiveawayClient,
  patchLiveGiveawayClient,
} from "@/lib/live-giveaway-client";
import { AddQueueItemModal, type AddQueueItemAuctionPayload, type AddQueueItemCloseReason, type AddQueueItemGiveawayPayload } from "@/components/break-host/AddQueueItemModal";
import { VaultQueueDrawer } from "@/components/break-host/vault/VaultQueueDrawer";
import { HostVariantCommerceStage } from "@/components/break-host/HostVariantCommerceStage";
import { LiveSweet16Draft } from "@/components/live-auction/LiveSweet16Draft";
import { HostRecentSalesTile } from "@/components/break-host/HostRecentSalesTile";
import { HostDashboardKpis } from "@/components/break-host/HostDashboardKpis";
import { HostDashboardLayout } from "@/components/break-host/HostDashboardLayout";
import { HOST_CONSOLE_SHELL_KEY, resolveHostConsoleShell } from "@/lib/host-console-shell";
import { LiveShowFeeTierTile } from "@/components/break-host/LiveShowFeeTierTile";
import { LiveShowShippingPanel } from "@/components/break-host/LiveShowShippingPanel";
import { LiveHostRoomGovernance } from "@/components/trust/LiveHostRoomGovernance";
import { LiveShowSalesTile } from "@/components/break-host/LiveShowSalesTile";
import { HostAddSupplementalModal } from "@/components/break-host/HostAddSupplementalModal";
import { HostShowNotesModal } from "@/components/break-host/HostShowNotesModal";
import { HostOrdersModal } from "@/components/break-host/HostOrdersModal";
import { HostSurpriseDecisionPrompt } from "@/components/break-host/HostSurpriseDecisionPrompt";
import type { SurpriseDecisionDTO } from "@/lib/surprise-set-host-tools";
import { HostMoveSoldSpotsModal } from "@/components/break-host/HostMoveSoldSpotsModal";
import { HostEditBreakSpotsModal, variantItemForSpotEditor } from "@/components/break-host/HostEditBreakSpotsModal";
import { HostEditSurpriseSetModal } from "@/components/break-host/HostEditSurpriseSetModal";
import {
  HostEditLotPricingModal,
  lotPricingEditableItem,
  type LotPricingValues,
  type LotSaleType,
} from "@/components/break-host/HostEditLotPricingModal";
import {
  buildExclusiveHostPinUpdates,
  hostPinnedBuyerVariant,
  isVariantSalesFormat,
  nextHostPinnedVariantId,
} from "@/lib/live-item-variant-presets";
import { HOST_PIN_BLOCKED_AUCTION_LIVE_MSG, hostPinLotBlocked } from "@/lib/host-queue-selection";
import {
  canHostStartLiveAuction,
  resolveLiveAuctionHostStartLotPhase,
} from "@/lib/live-auction-host-start";
import { isLiveRoomBroadcastOnAir, isLiveRoomRemotePublisherActive } from "@/lib/live-room-broadcast-on-air";
import { isObsDesktopBroadcastMode } from "@/lib/live-obs-channel-mode";
import { canonicalLiveRoomUrl } from "@/lib/live-room-share-metadata";
import { liveRoomChatOpen } from "@/lib/live-room-chat-policy";
import {
  readHostCommercePanelMinimized,
  writeHostCommercePanelMinimized,
} from "@/lib/host-commerce-panel-session";
import {
  readHostTeamBoardPanelCollapsed,
  writeHostTeamBoardPanelCollapsed,
} from "@/lib/host-team-board-panel-session";
import type { VaultMode } from "@/components/break-host/vault/vault-modes";
import { vaultModeRootClass } from "@/components/break-host/vault/vault-modes";
import type { LiveStageMotionBurst } from "@/components/live-stage/LiveAuctionHud";
import {
  LiveLotTransitionBanner,
  type LiveLotTransitionPhase,
} from "@/components/live-stage/LiveLotTransitionBanner";
import {
  computeLiveRoomEnergy,
  countRecentBids,
  isBidWar,
  pushBidTimestamp,
} from "@/lib/live-room-energy";
import { HostStreamSetupCard } from "@/components/live-auction/HostStreamSetupCard";
import { SellerConsoleActionBar } from "@/components/seller/SellerConsoleActionBar";
import { SellerConsoleInventoryRail } from "@/components/seller/SellerConsoleInventoryRail";
import { SellerConsoleStatsPanel } from "@/components/seller/SellerConsoleStatsPanel";
import { SellerGoLiveSetupPanel } from "@/components/seller/SellerGoLiveSetupPanel";
import { LiveRoomShareSheet } from "@/components/live-auction/LiveRoomShareSheet";
import { useHostStagePublish } from "@/hooks/useHostStagePublish";
import { useRealtimeRoomPresence } from "@/hooks/useRealtimeRoomPresence";
import { logIvsWeb } from "@/lib/ivs-web-broadcast-log";
import { useRealtimeRoomSubscription } from "@/hooks/useRealtimeRoomSubscription";
import { useLiveRoomModerationState } from "@/hooks/useLiveRoomModerationState";
import { syncLiveRoomViewerCount } from "@/lib/sync-live-room-viewer-count";
import { logLiveDebugEvent } from "@/lib/live-debug";
import { parseVaultRevealSpinPayload, type VaultRevealSpinPayload } from "@/lib/vault-reveal-spin";
import {
  createLiveRoomItem,
  deleteLiveRoomItem,
  finalizeOverdueLiveAuctions,
  importLiveRoomItemsFromRoom,
  manualAssignLiveItemVariant,
  changeLiveVariantBuyer,
  restoreLiveItemVariant,
  retireLiveItemVariant,
  patchLiveItemVariants,
  patchLiveRoomAction,
  patchLiveRoomItemStatus,
  sendLiveRoomSystemMessage,
  startLiveRoomItemAuction,
  beginLiveRoomTeamBreak,
  patchLiveRoomItemLotPricing,
} from "@/lib/live-room-control-client";
import { appendLiveRoomMessageDedupe, mergeLiveRoomMessagesById } from "@/lib/realtime-merge-messages";
import { mergeHostQueueRows } from "@/lib/realtime-merge-queue";
import type { LiveRoomItemDTO, LiveRoomMessageDTO, SellerPaymentFailureDTO } from "@/lib/live-room-serialize";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser-client";
import type { LiveRoomStatus } from "@/generated/prisma/client";
import type { HostRecentSaleRowDTO } from "@/lib/live-room-recent-sales";
import type { LiveShowFeeTierSnapshot } from "@/lib/platform-fee-policy";
import {
  logSellerShowSummaryEvent,
  type LiveShowSellerSummaryDTO,
} from "@/lib/live-show-seller-summary-shared";
import {
  mergeLiveRoomItemsForActiveItemEvent,
  mergeLiveRoomItemsForBidPlaced,
} from "@/lib/live-room-realtime-merge";
import { mergeVariantPurchasedIntoItems } from "@/lib/live-room-variant-merge";
import { estimateClockSkewMs, syncedWallTimeMs } from "@/lib/server-clock-sync";
import { parsePurchaseCompletedCelebration, type LiveAuctionCloseCelebration } from "@/lib/live-auction-winner-display";
import {
  parseAuctionWinSpotCelebration,
  parseVariantPurchasedCelebration,
  type LiveSpotTakenCelebration as LiveSpotTakenCelebrationPayload,
} from "@/lib/live-spot-celebration";
import { liveAuctionDisplayBidUsd } from "@/lib/live-auction-overlay-price";
import { parseTeamBoardPublicPayload, type TeamBoardPublicPayload } from "@/lib/team-board-public";
import { DEFAULT_AUCTION_SEC } from "@/lib/live-auction-duration";

/** Stable empty list so the reveal chat hold doesn't recompute every render before data loads. */
const NO_MESSAGES: LiveRoomMessageDTO[] = [];

type RoomPayload = {
  id: string;
  sellerId: string;
  title: string;
  /** In-room show notes (seller-authored); empty string when none. */
  showNotes?: string | null;
  status: string;
  discoveryVisibility?: "public" | "private";
  roomVersion: number;
  viewerCount: number;
  breakFormat: string;
  breakDisplayTitle: string;
  breakSpotPriceUsd: number | null;
  breakTotalSpots: number | null;
  breakTeamLabels: string[];
  breakFilledLockedAt: string | null;
  assignmentsLockedAt: string | null;
  randomizedAt: string | null;
  randomizationSeed: string | null;
  randomizationPreview: string | null;
  randomizationResult: string | null;
  lockPurchases: boolean;
  breakPaused: boolean;
  teamBoardLeague: "nfl" | "nba" | "mlb" | "nhl";
  scheduledStartAt: string | null;
  /** When the seller started the live room (host console “Start stream”). */
  startedAt: string | null;
  streamHealth?: string;
  streamPaused?: boolean;
  streamMode?: string;
  ingestEndpoint?: string | null;
  thumbnailUrl?: string | null;
};

type ClaimRow = {
  id: string;
  spotLabel: string;
  priceUsd: number;
  claimStatus: string;
  paidAt: string | null;
  lockedAt: string | null;
  user: { id: string; username: string; email: string };
  createdAt: string;
};

type QueueRow = {
  /** Full row from host-console API (`serializeLiveRoomItem` + high-bidder enrichment). */
  item: LiveRoomItemDTO;
  claim: ClaimRow | null;
  claims: ClaimRow[];
};

type HitRow = {
  id: string;
  liveRoomItemId: string | null;
  title: string;
  spotLabel: string;
  notes: string;
  imageUrl: string;
  buyer: { id: string; username: string } | null;
  createdAt: string;
};

type HostPayload = {
  syncScope?: "lite" | "full";
  room: RoomPayload;
  queueItems: QueueRow[];
  orphanSpots: ClaimRow[];
  messages: LiveRoomMessageDTO[];
  hits: HitRow[];
  isAdmin: boolean;
  recentSales?: HostRecentSaleRowDTO[];
  feeTier?: LiveShowFeeTierSnapshot | null;
  sellerSummary?: LiveShowSellerSummaryDTO | null;
  sellerUnresolvedPaymentFailures?: SellerPaymentFailureDTO[];
  externalFulfillmentPaidCount?: number;
  variantExternalFulfillmentCount?: number;
  giveaways?: LiveGiveawayDTO[];
  /** Surprise Set spins waiting on the seller's Stash / Pass / Trade answer (sent on every poll, light or full). */
  surpriseDecisions?: SurpriseDecisionDTO[];
};

function fmtHostSpotUsd(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "$—";
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function fmtHostQueueMoney(
  item: Pick<
    QueueRow["item"],
    "priceUsd" | "startingBidUsd" | "currentBidUsd" | "lastHighBidderId" | "lastHighBidderUsername"
  >,
) {
  return fmtHostSpotUsd(
    liveAuctionDisplayBidUsd({
      currentBidUsd: item.currentBidUsd,
      startingBidUsd: item.startingBidUsd,
      lastHighBidderId: item.lastHighBidderId,
      lastHighBidderUsername: item.lastHighBidderUsername,
    }),
  );
}

const HOST_AUCTION_DURATION_CHOICES: { sec: number; label: string }[] = [
  { sec: 5, label: "5s" },
  { sec: 10, label: "10s" },
  { sec: 15, label: "15s" },
  { sec: 20, label: "20s" },
  { sec: 30, label: "30s" },
];

function formatHostAuctionCountdownMs(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function hostQueueTitleLine(item: Pick<LiveRoomItemDTO, "title" | "displayTitle">) {
  return item.displayTitle?.trim() || item.title;
}

/** Elapsed since room went live (H:MM:SS). */
function formatLiveDurationHms(startedAtIso: string, nowMs: number) {
  const t0 = new Date(startedAtIso).getTime();
  if (Number.isNaN(t0)) return "0:00:00";
  const sec = Math.max(0, Math.floor((nowMs - t0) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function BreakHostConsole({ roomId, roomType = "break" }: { roomId: string; roomType?: string }) {
  // Break rooms add team-board / team-break tooling. Auction and sale rooms reuse the same host
  // console for camera streaming, queue, auctions, chat, and go-live, minus the break-only extras.
  const isBreak = roomType === "break";
  const router = useRouter();
  const { data: session } = useSession();
  const [data, setData] = useState<HostPayload | null>(null);
  const hostDataRef = useRef<HostPayload | null>(null);
  hostDataRef.current = data;
  // Presence is for live viewer counts only — saved/scheduled shows must not open a presence session.
  const liveViewerCount = useRealtimeRoomPresence({
    liveRoomId: roomId,
    enabled: Boolean(roomId) && data?.room?.status === "live",
    trackSelf: false,
  });
  useEffect(() => {
    if (!roomId || liveViewerCount == null) return;
    void syncLiveRoomViewerCount({ liveRoomId: roomId, viewerCount: liveViewerCount });
    // Keep-alive: discovery treats the persisted count as expired after 90s without a write, and an
    // unchanged count would otherwise never be re-sent (viewers no longer report it in big rooms).
    const keepAliveId = window.setInterval(() => {
      void syncLiveRoomViewerCount({ liveRoomId: roomId, viewerCount: liveViewerCount });
    }, 30_000);
    return () => window.clearInterval(keepAliveId);
  }, [roomId, liveViewerCount]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  /** Short-lived buyer/room activity hint (does not replace error `toast`). */
  const [hostNotice, setHostNotice] = useState<string | null>(null);
  const hostNoticeTimerRef = useRef<number | null>(null);
  const lastBreakSpotNoticeAtRef = useRef(0);

  const [systemMsg, setSystemMsg] = useState("");

  const [queueAddModal, setQueueAddModal] = useState<SellerQueueAddModalMode>(null);
  const [obsSetupModalOpen, setObsSetupModalOpen] = useState(false);
  const [showNotesModalOpen, setShowNotesModalOpen] = useState(false);
  const [ordersModalOpen, setOrdersModalOpen] = useState(false);
  const [moveSpotsOpen, setMoveSpotsOpen] = useState(false);
  // Seller can close the go-live camera/mic setup panel to see the stage/queue behind it
  // before they are ready, then reopen it from the action bar's "Camera setup" button.
  const [goLiveSetupDismissed, setGoLiveSetupDismissed] = useState(false);

  const [teamBoardData, setTeamBoardData] = useState<TeamBoardPublicPayload | null>(null);
  const [teamBoardBusy, setTeamBoardBusy] = useState(false);
  const [hostTeamBoardOpen, setHostTeamBoardOpen] = useState(false);
  const [hostTeamBoardCollapsed, setHostTeamBoardCollapsed] = useState(false);
  const [selectedQueueItemId, setSelectedQueueItemId] = useState("");
  const [hostAuctionDurationSec, setHostAuctionDurationSec] = useState<number>(DEFAULT_AUCTION_SEC);
  const [hostClutchTimeEnabled, setHostClutchTimeEnabled] = useState(false);
  const [streamPreviewMuted, setStreamPreviewMuted] = useState(true);
  // PC console shell: the Studio/dashboard layout is the default; ?layout=legacy restores the old desktop layout.
  const [dashboardLayout, setDashboardLayout] = useState(true);
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(HOST_CONSOLE_SHELL_KEY);
    } catch {
      /* storage unavailable: use the default */
    }
    const { shell, persist } = resolveHostConsoleShell(window.location.search, stored);
    try {
      if (persist === "legacy") window.localStorage.setItem(HOST_CONSOLE_SHELL_KEY, "legacy");
      else if (persist === "clear") window.localStorage.removeItem(HOST_CONSOLE_SHELL_KEY);
    } catch {
      /* ignore */
    }
    setDashboardLayout(shell === "dashboard");
  }, []);
  const [hostLiveItemAuctionBusy, setHostLiveItemAuctionBusy] = useState(false);
  const [teamBreakBusy, setTeamBreakBusy] = useState(false);
  const [auctionTickHost, setAuctionTickHost] = useState(0);
  const [hostClockSkewMs, setHostClockSkewMs] = useState(0);
  const [hostQueueTab, setHostQueueTab] = useState<SellerQueueTab>("auction");
  const [vaultMode, setVaultMode] = useState<VaultMode>("auction_night");
  const [vaultCommandOpen, setVaultCommandOpen] = useState(false);
  const [hostLineupOpen, setHostLineupOpen] = useState(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [hostCommerceMinimized, setHostCommerceMinimized] = useState(false);
  /** Bumped on realtime Sweet 16 draft events so the host's draft panel refetches immediately. */
  const [sweet16Tick, setSweet16Tick] = useState(0);
  const [supplementalModalOpen, setSupplementalModalOpen] = useState(false);
  const [variantSpotEditOpen, setVariantSpotEditOpen] = useState(false);
  const [lotPricingEditItemId, setLotPricingEditItemId] = useState<string | null>(null);
  const [surpriseEditItemId, setSurpriseEditItemId] = useState<string | null>(null);
  const [lastSupplemental, setLastSupplemental] = useState<{ itemId: string; name: string; priceUsd: number } | null>(null);
  const [pinVariantBusy, setPinVariantBusy] = useState(false);
  const [markSoldVariantBusy, setMarkSoldVariantBusy] = useState(false);
  const [stageMotionBurst, setStageMotionBurst] = useState<LiveStageMotionBurst>(null);
  const [bidsLastMinute, setBidsLastMinute] = useState(0);
  const [lotTransitionPhase, setLotTransitionPhase] = useState<LiveLotTransitionPhase>("idle");
  const [lotTransitionWinner, setLotTransitionWinner] = useState<string | null>(null);
  const [lotTransitionAmount, setLotTransitionAmount] = useState<string | null>(null);
  const [lotTransitionNextTitle, setLotTransitionNextTitle] = useState<string | null>(null);
  const bidTimestampsRef = useRef<number[]>([]);
  const stageMotionTimerRef = useRef<number | null>(null);
  const lotTransitionTimerRef = useRef<number | null>(null);
  const lotTransitionTimersRef = useRef<number[]>([]);
  const [realtimeConnectionStatus, setRealtimeConnectionStatus] = useState("Connecting…");
  const [sellerSummaryRefreshError, setSellerSummaryRefreshError] = useState(false);
  const prevSellerSummaryRef = useRef<LiveShowSellerSummaryDTO | null>(null);
  const [soldCelebration, setSoldCelebration] = useState<LiveAuctionCloseCelebration | null>(null);
  const [spotCelebration, setSpotCelebration] = useState<LiveSpotTakenCelebrationPayload | null>(null);
  const [vaultRevealSpin, setVaultRevealSpin] = useState<VaultRevealSpinPayload | null>(null);
  // "@buyer got X" chat lines wait for the reveal to finish on the host screen too.
  const { visibleMessages: hostVisibleMessages } = useRevealChatHold(data?.messages ?? NO_MESSAGES, vaultRevealSpin);
  const seenVaultRevealSpinIdsRef = useRef<Set<string>>(new Set());
  const lastRefreshAtRef = useRef<number | null>(null);
  const reconnectCountRef = useRef(0);
  const fallbackRefreshTimerRef = useRef<number | null>(null);
  const lastRoomVersionRef = useRef(0);
  const autoCloseNudgedItemRef = useRef<Set<string>>(new Set());
  const lastItemVersionRef = useRef<Record<string, number>>({});
  const trackedActiveItemIdRef = useRef<string | null>(null);
  const lastEventAtByTypeRef = useRef<Record<string, number>>({});
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const [streamPlaybackRefreshNonce, setStreamPlaybackRefreshNonce] = useState(0);
  const [hostStreamCardRefreshNonce, setHostStreamCardRefreshNonce] = useState(0);
  const hostModeration = useLiveRoomModerationState(roomId, true);
  const [modBusy, setModBusy] = useState(false);
  const [modError, setModError] = useState<string | null>(null);

  /** After first successful host-console load for this mount/room; avoids wiping UI on poll network blips. */
  const hostConsoleHydratedRef = useRef(false);
  const loadGenerationRef = useRef(0);
  const queueSnapshotDebounceRef = useRef<number | null>(null);
  const goLivePatchRequestedRef = useRef(false);
  /** Sticky last known viewer count — avoid flashing 0 while presence/broadcast reconnects. */
  const stickyViewerCountRef = useRef<number | null>(null);
  const prevActiveVariantItemRef = useRef<string | null>(null);

  const publicUrl = useMemo(() => canonicalLiveRoomUrl(roomId), [roomId]);

  useEffect(() => {
    hostConsoleHydratedRef.current = false;
  }, [roomId]);

  const load = useCallback(async (opts?: { lite?: boolean }) => {
    const generation = ++loadGenerationRef.current;
    try {
      const t0 = Date.now();
      const res = await fetch(
        `/api/live-rooms/${encodeURIComponent(roomId)}/host-console${opts?.lite ? "?lite=1" : ""}`,
        { cache: "no-store" },
      );
      const t1 = Date.now();
      if (!res.ok) {
        const raw = await res.text();
        let msg = `Could not load host console (HTTP ${res.status}).`;
        try {
          const j = JSON.parse(raw) as { error?: string; detail?: string };
          if (typeof j.error === "string" && j.error.trim()) msg = j.error.trim();
          if (res.status >= 500 && typeof j.detail === "string" && j.detail.trim()) {
            msg = `${msg} ${j.detail.trim()}`;
          }
        } catch {
          /* ignore */
        }
        if (res.status === 403 && msg.includes("only for break")) {
          msg = "Host console is only for break rooms. Open the public room page instead.";
        }
        if (res.status === 404) {
          msg = "Host console: room not found. Check the URL or DATABASE_URL.";
        }
        if (hostConsoleHydratedRef.current && res.status >= 500) {
          setRefreshWarning(`${msg} Showing last synced queue — retrying automatically.`);
          return;
        }
        if (hostConsoleHydratedRef.current && res.status !== 404 && res.status !== 403) {
          setRefreshWarning(msg);
          return;
        }
        setLoadError(msg);
        setData(null);
        hostConsoleHydratedRef.current = false;
        return;
      }
      if (generation !== loadGenerationRef.current) return;
      setLoadError(null);
      setRefreshWarning(null);
      const j = (await res.json()) as HostPayload & { serverNowMs?: number };
      if (typeof j.serverNowMs === "number") {
        setHostClockSkewMs(estimateClockSkewMs(t0, t1, j.serverNowMs));
      }
      if (!j?.room || typeof j.room.status !== "string") {
        if (hostConsoleHydratedRef.current) {
          setRefreshWarning("Host console returned invalid room data. Showing last synced queue.");
          return;
        }
        setLoadError("Could not load host console (invalid room data).");
        setData(null);
        hostConsoleHydratedRef.current = false;
        return;
      }
      if (generation !== loadGenerationRef.current) return;
      if (j.sellerSummary) {
        setSellerSummaryRefreshError(false);
      } else if (hostConsoleHydratedRef.current) {
        setSellerSummaryRefreshError(true);
      }
      setData((prev) => {
        const nextSummary = j.sellerSummary ?? prev?.sellerSummary ?? null;
        if (!prev) {
          return {
            ...j,
            recentSales: j.recentSales ?? [],
            feeTier: j.feeTier ?? j.sellerSummary?.feeTier ?? null,
            sellerSummary: nextSummary,
            sellerUnresolvedPaymentFailures: j.sellerUnresolvedPaymentFailures ?? [],
          };
        }
        return {
          ...j,
          recentSales:
            j.syncScope === "lite"
              ? (prev.recentSales ?? [])
              : (j.recentSales ?? prev.recentSales ?? []),
          feeTier: j.feeTier ?? j.sellerSummary?.feeTier ?? prev.feeTier ?? null,
          sellerSummary: nextSummary,
          sellerUnresolvedPaymentFailures:
            j.syncScope === "lite"
              ? (prev.sellerUnresolvedPaymentFailures ?? [])
              : (j.sellerUnresolvedPaymentFailures ?? prev.sellerUnresolvedPaymentFailures ?? []),
          hits: j.syncScope === "lite" ? (prev.hits ?? []) : (j.hits ?? prev.hits ?? []),
          queueItems: mergeHostQueueRows(prev.queueItems, j.queueItems ?? []),
          messages: mergeLiveRoomMessagesById(prev.messages, j.messages),
        };
      });
      lastRoomVersionRef.current = typeof j.room?.roomVersion === "number" ? j.room.roomVersion : lastRoomVersionRef.current;
      const nextItemVersions: Record<string, number> = {};
      for (const row of j.queueItems ?? []) {
        if (typeof row.item.itemVersion === "number") nextItemVersions[row.item.id] = row.item.itemVersion;
      }
      lastItemVersionRef.current = nextItemVersions;
      lastRefreshAtRef.current = Date.now();
      hostConsoleHydratedRef.current = true;
    } catch {
      if (!hostConsoleHydratedRef.current) {
        setLoadError("Could not reach the server. Check your connection or refresh.");
        setData(null);
      } else {
        setRefreshWarning("Could not refresh the queue. Showing last synced state — retrying automatically.");
      }
    }
  }, [roomId]);

  const scheduleFallbackRefresh = useCallback(
    (reason: string, delayMs = 120) => {
      if (fallbackRefreshTimerRef.current != null) window.clearTimeout(fallbackRefreshTimerRef.current);
      fallbackRefreshTimerRef.current = window.setTimeout(() => {
        fallbackRefreshTimerRef.current = null;
        logLiveDebugEvent({
          event: "fallback_refresh",
          roomId,
          lastRefreshAtMs: lastRefreshAtRef.current,
          extra: { reason, surface: "host_console" },
        });
        void load();
      }, Math.max(0, delayMs));
    },
    [load, roomId],
  );

  const activeBoardRow = useMemo(() => {
    const rows = data?.queueItems;
    if (!rows?.length) return null;
    const active = rows.find((q) => q.item.status.toLowerCase() === "active");
    if (active) return active;
    // Pre-sale: mirror the buyer-side fallback in LiveAuctionRoom (no item is "active" yet
    // pre-Go-Live) so the host's mark-sold board is reachable before the show starts, matching
    // isRoomOpenForHostOffPlatformMarkSold's intent of allowing "scheduled" | "live" | "ended".
    if (data?.room?.status === "scheduled") {
      return (
        rows.find(
          (q) =>
            q.item.status.toLowerCase() === "queued" &&
            isVariantSalesFormat(q.item.salesFormat) &&
            (q.item.variants?.length ?? 0) > 0,
        ) ?? null
      );
    }
    return null;
  }, [data?.queueItems, data?.room?.status]);

  const selectedQueueRow = useMemo(() => {
    const rows = data?.queueItems;
    if (!rows?.length) return null;
    return rows.find((q) => q.item.id === selectedQueueItemId) ?? rows[0] ?? null;
  }, [data?.queueItems, selectedQueueItemId]);

  const previewQueueRow = selectedQueueRow;

  const variantSpotEditItem = useMemo(
    () => variantItemForSpotEditor({ activeBoardRow, previewQueueRow }),
    [activeBoardRow, previewQueueRow],
  );

  useEffect(() => {
    const item = activeBoardRow?.item;
    if (
      item?.id &&
      item.id !== prevActiveVariantItemRef.current &&
      isVariantSalesFormat(item.salesFormat) &&
      (item.variants?.length ?? 0) > 0 &&
      item.variantAssignmentMode !== "random"
    ) {
      setHostCommerceMinimized(false);
    }
    prevActiveVariantItemRef.current = item?.id ?? null;
  }, [activeBoardRow?.item]);

  // Keep the PYT/PYD board expanded as a sold roster while break is ready / in progress.
  useEffect(() => {
    const item = activeBoardRow?.item;
    if (!item || !isVariantSalesFormat(item.salesFormat)) return;
    if (item.variantBreakReadyAt || item.variantBreakBeganAt) {
      setHostCommerceMinimized(false);
    }
  }, [
    activeBoardRow?.item?.id,
    activeBoardRow?.item?.variantBreakReadyAt,
    activeBoardRow?.item?.variantBreakBeganAt,
  ]);

  useEffect(() => {
    const row = activeBoardRow;
    if (!row?.item.biddingOpen || !row.item.auctionEndsAt) return undefined;
    const ends = Date.parse(row.item.auctionEndsAt);
    if (!Number.isFinite(ends)) return undefined;
    const itemId = row.item.id;
    const id = window.setInterval(() => {
      setAuctionTickHost((n) => n + 1);
      // Server-authoritative auto-close nudge: once our synced clock passes the timer, ask the
      // server to finalize (it re-checks endsAt, so this can't close early). Fire once per lot;
      // the GET read-sweep is the backstop if this never runs.
      if (
        !autoCloseNudgedItemRef.current.has(itemId) &&
        syncedWallTimeMs(hostClockSkewMs) >= ends + 1500
      ) {
        autoCloseNudgedItemRef.current.add(itemId);
        void finalizeOverdueLiveAuctions(roomId).then(() => {
          console.info("[auction close ui] seller finalize complete, refreshing snapshot", {
            roomId,
            itemId,
          });
          queueMicrotask(() => {
            void load();
            router.refresh();
          });
        });
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [activeBoardRow, hostClockSkewMs, load, roomId, router]);

  const handleHostStartLiveItemAuction = useCallback(async () => {
    const row =
      hostDataRef.current?.queueItems.find((q) => q.item.status.toLowerCase() === "active") ?? null;
    const targetItem = row?.item;
    console.log("[stage hud] start clicked", {
      roomId,
      itemId: targetItem?.id ?? null,
      salesFormat: targetItem?.salesFormat ?? null,
      biddingOpen: targetItem?.biddingOpen ?? null,
      status: targetItem?.status ?? null,
    });
    if (!row || !targetItem) {
      setToast("Pin a lot first, then start bidding.");
      return;
    }
    setHostLiveItemAuctionBusy(true);
    setToast(null);
    let success = false;
    try {
      const res = await startLiveRoomItemAuction(roomId, targetItem.id, hostAuctionDurationSec, hostClutchTimeEnabled);
      if (!res.ok) {
        setToast(res.error);
        return;
      }
      success = true;
      const d = res.data as {
        breakRoundClosed?: unknown;
        serverNowMs?: number;
        item?: unknown;
        roomVersion?: number;
        itemVersion?: number;
        auctionEndsAt?: string | null;
        biddingOpen?: boolean;
        clutchTimeEnabled?: boolean;
      };
      if (d.breakRoundClosed === true) {
        setToast("Last unit sold — this lot is complete.");
      } else {
        setToast("Bidding is open.");
      }
      if (typeof d.serverNowMs === "number") {
        const t = Date.now();
        setHostClockSkewMs(estimateClockSkewMs(t, t, d.serverNowMs));
      }
      const aid = targetItem.id;
      const base =
        d.item && typeof d.item === "object" && typeof (d.item as LiveRoomItemDTO).id === "string"
          ? (d.item as LiveRoomItemDTO)
          : targetItem;
      const merged: LiveRoomItemDTO = {
        ...base,
        auctionEndsAt:
          typeof d.auctionEndsAt === "string" || d.auctionEndsAt === null ? d.auctionEndsAt : base.auctionEndsAt,
        biddingOpen: typeof d.biddingOpen === "boolean" ? d.biddingOpen : base.biddingOpen,
        clutchTimeEnabled: typeof d.clutchTimeEnabled === "boolean" ? d.clutchTimeEnabled : base.clutchTimeEnabled,
        itemVersion:
          typeof d.itemVersion === "number" ? Math.max(base.itemVersion, d.itemVersion) : base.itemVersion,
      };
      const rv = typeof d.roomVersion === "number" ? d.roomVersion : undefined;
      if (typeof rv === "number") {
        lastRoomVersionRef.current = Math.max(lastRoomVersionRef.current, rv);
      }
      lastItemVersionRef.current[merged.id] = Math.max(lastItemVersionRef.current[merged.id] ?? 0, merged.itemVersion);
      setData((prev) => {
        if (!prev) return prev;
        const queueItems = prev.queueItems.map((row) => (row.item.id === aid ? { ...row, item: merged } : row));
        const roomVersion =
          typeof rv === "number" ? Math.max(prev.room.roomVersion ?? 0, rv) : prev.room.roomVersion;
        return { ...prev, room: { ...prev.room, roomVersion }, queueItems };
      });
      setAuctionTickHost((n) => n + 1);
    } finally {
      setHostLiveItemAuctionBusy(false);
    }
    if (success) {
      queueMicrotask(() => {
        void load();
        router.refresh();
      });
    }
  }, [hostAuctionDurationSec, hostClutchTimeEnabled, load, roomId, router]);

  const shouldProcessRealtimePayload = useCallback(
    (type: string, payload: Record<string, unknown> | null | undefined): boolean => {
      if (!payload) return true;
      const eventId = typeof payload.eventId === "string" ? payload.eventId : null;
      if (eventId) {
        if (seenEventIdsRef.current.has(eventId)) return false;
        seenEventIdsRef.current.add(eventId);
        if (seenEventIdsRef.current.size > 500) {
          seenEventIdsRef.current = new Set(Array.from(seenEventIdsRef.current).slice(-250));
        }
      }
      const emittedAt = typeof payload.emittedAt === "string" ? payload.emittedAt : null;
      if (emittedAt) {
        const emittedMs = Date.parse(emittedAt);
        if (!Number.isNaN(emittedMs)) {
          const last = lastEventAtByTypeRef.current[type] ?? 0;
          if (emittedMs < last) return false;
          lastEventAtByTypeRef.current[type] = emittedMs;
        }
      }
      const roomVersion = typeof payload.roomVersion === "number" ? payload.roomVersion : null;
      if (roomVersion != null) {
        const last = lastRoomVersionRef.current;
        if (roomVersion < last) return false;
        if (roomVersion > last + 1) scheduleFallbackRefresh(`${type}_room_version_gap`, 80);
        lastRoomVersionRef.current = Math.max(last, roomVersion);
      }
      const itemId = typeof payload.itemId === "string" ? payload.itemId : null;
      const itemVersion = typeof payload.itemVersion === "number" ? payload.itemVersion : null;
      if (itemId && itemVersion != null) {
        const last = lastItemVersionRef.current[itemId] ?? 0;
        if (itemVersion < last) return false;
        if (itemVersion > last + 1) scheduleFallbackRefresh(`${type}_item_version_gap`, 80);
        lastItemVersionRef.current[itemId] = Math.max(last, itemVersion);
      }
      return true;
    },
    [scheduleFallbackRefresh],
  );

  const flashHostNotice = useCallback((msg: string) => {
    setHostNotice(msg);
    if (hostNoticeTimerRef.current != null) window.clearTimeout(hostNoticeTimerRef.current);
    hostNoticeTimerRef.current = window.setTimeout(() => {
      setHostNotice(null);
      hostNoticeTimerRef.current = null;
    }, 3200);
  }, []);

  const cancelHostPaymentRetry = useCallback(
    async (failureId: string) => {
      try {
        const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/payment-failure/cancel`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ failureId }),
        });
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          flashHostNotice(j.error ?? "Could not cancel payment retry.");
          return;
        }
        flashHostNotice("Payment retry cancelled · spot returned to board");
        void load();
      } catch {
        flashHostNotice("Could not cancel payment retry.");
      }
    },
    [flashHostNotice, load, roomId],
  );

  const handleBeginTeamBreak = useCallback(async () => {
    const row =
      hostDataRef.current?.queueItems.find((q) => q.item.status.toLowerCase() === "active") ?? null;
    if (!row?.item.variantBreakReadyAt || row.item.variantBreakBeganAt) return;
    setTeamBreakBusy(true);
    setToast(null);
    try {
      const res = await beginLiveRoomTeamBreak(roomId, row.item.id);
      if (!res.ok) {
        setToast(res.error);
        return;
      }
      setToast("Break has begun.");
      flashHostNotice("Break has begun.");
      await load();
      router.refresh();
    } finally {
      setTeamBreakBusy(false);
    }
  }, [flashHostNotice, load, roomId, router]);

  const flashStageMotion = useCallback((burst: LiveStageMotionBurst, ms = 750) => {
    setStageMotionBurst(burst);
    if (stageMotionTimerRef.current != null) window.clearTimeout(stageMotionTimerRef.current);
    stageMotionTimerRef.current = window.setTimeout(() => {
      setStageMotionBurst(null);
      stageMotionTimerRef.current = null;
    }, ms);
  }, []);

  const clearLotTransitionTimers = useCallback(() => {
    if (lotTransitionTimerRef.current != null) {
      window.clearTimeout(lotTransitionTimerRef.current);
      lotTransitionTimerRef.current = null;
    }
    for (const id of lotTransitionTimersRef.current) window.clearTimeout(id);
    lotTransitionTimersRef.current = [];
  }, []);

  const scheduleLotTransition = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    lotTransitionTimersRef.current.push(id);
    return id;
  }, []);

  const runLotSoldTransition = useCallback(
    (winner: string | null, amount: string | null, nextTitle: string | null) => {
      clearLotTransitionTimers();
      setLotTransitionWinner(winner);
      setLotTransitionAmount(amount);
      setLotTransitionNextTitle(nextTitle);
      setLotTransitionPhase("sold_spotlight");
      flashStageMotion("sold", 1400);

      scheduleLotTransition(() => {
        setLotTransitionPhase("next_intro");
        scheduleLotTransition(() => {
          if (nextTitle) {
            setLotTransitionPhase("incoming");
            scheduleLotTransition(() => {
              setLotTransitionPhase("idle");
              setLotTransitionWinner(null);
              setLotTransitionAmount(null);
              setLotTransitionNextTitle(null);
            }, 1200);
          } else {
            setLotTransitionPhase("idle");
            setLotTransitionWinner(null);
            setLotTransitionAmount(null);
          }
        }, 900);
      }, 1600);
    },
    [clearLotTransitionTimers, flashStageMotion, scheduleLotTransition],
  );

  useEffect(
    () => () => {
      if (hostNoticeTimerRef.current != null) window.clearTimeout(hostNoticeTimerRef.current);
      if (stageMotionTimerRef.current != null) window.clearTimeout(stageMotionTimerRef.current);
      clearLotTransitionTimers();
    },
    [clearLotTransitionTimers],
  );

  // Watchdog: never let the sold spotlight / transition banner stick on the seller console (e.g. if
  // a competing realtime event cleared the scheduled transition timers, or the close fired from a
  // buyer-triggered server sweep). Force the transient sold state back to idle after a hard max so
  // the seller UI never requires a manual page refresh to move forward.
  useEffect(() => {
    if (lotTransitionPhase === "idle") return undefined;
    const id = window.setTimeout(() => {
      clearLotTransitionTimers();
      setLotTransitionPhase("idle");
      setLotTransitionWinner(null);
      setLotTransitionAmount(null);
      setLotTransitionNextTitle(null);
      setSoldCelebration(null);
      console.info("[auction close ui] seller sold popup cleared", { roomId });
    }, 6000);
    return () => window.clearTimeout(id);
  }, [lotTransitionPhase, clearLotTransitionTimers, roomId]);

  const loadTeamBoard = useCallback(async () => {
    try {
      const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/team-board`, { cache: "no-store" });
      if (!res.ok) return;
      const raw: unknown = await res.json();
      const j = parseTeamBoardPublicPayload(raw);
      if (j) setTeamBoardData(j);
    } catch {
      /* ignore transient network errors */
    }
  }, [roomId]);

  const mergeHostMessagesFromApi = useCallback(async () => {
    try {
      const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/messages`, { cache: "no-store" });
      if (!res.ok) return;
      const j = (await res.json()) as { messages?: LiveRoomMessageDTO[] };
      const incoming = Array.isArray(j.messages) ? j.messages : [];
      setData((prev) => {
        if (!prev) return prev;
        return { ...prev, messages: mergeLiveRoomMessagesById(prev.messages, incoming) };
      });
    } catch {
      /* Failed to fetch — next poll retries */
    }
  }, [roomId]);

  const runHostModeration = useCallback(
    async (actionType: string, extra?: { targetUserId?: string; metadata?: Record<string, unknown> }) => {
      setModBusy(true);
      setModError(null);
      try {
        const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/moderation`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actionType, ...extra }),
        });
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setModError(j.error ?? "Moderation action failed.");
          return;
        }
        void hostModeration.reload();
      } finally {
        setModBusy(false);
      }
    },
    [hostModeration, roomId],
  );

  const assignHostModerator = useCallback(
    async (userId: string) => {
      setModBusy(true);
      setModError(null);
      try {
        const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/moderators`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId }),
        });
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setModError(j.error ?? "Could not assign moderator.");
          return;
        }
        void hostModeration.reload();
      } finally {
        setModBusy(false);
      }
    },
    [hostModeration, roomId],
  );

  const revokeHostModerator = useCallback(
    async (userId: string) => {
      setModBusy(true);
      setModError(null);
      try {
        const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/moderators`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId }),
        });
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setModError(j.error ?? "Could not remove moderator.");
          return;
        }
        void hostModeration.reload();
      } finally {
        setModBusy(false);
      }
    },
    [hostModeration, roomId],
  );

  const chatPollActive = liveRoomChatOpen(data?.room?.status);
  useEffect(() => {
    if (!chatPollActive) return;
    void mergeHostMessagesFromApi();
    const id = window.setInterval(() => void mergeHostMessagesFromApi(), 4000);
    return () => window.clearInterval(id);
  }, [chatPollActive, mergeHostMessagesFromApi]);

  useEffect(() => {
    void load();
    const hasRealtime = Boolean(getSupabaseBrowserClient());
    const roomLive = data?.room?.status === "live";
    const pollMs = roomLive ? 5_000 : hasRealtime ? 15_000 : 5_000;
    const t = setInterval(() => void load({ lite: true }), pollMs);
    return () => clearInterval(t);
  }, [load, data?.room?.status]);

  // OBS scheduled rooms (legacy RTMPS or WHIP): poll IVS sync so Start Streaming auto-starts commerce.
  useEffect(() => {
    if (!roomId) return;
    if (data?.room?.status !== "scheduled") return;
    if (
      !isObsDesktopBroadcastMode({
        streamMode: data.room.streamMode,
        ingestEndpoint: data.room.ingestEndpoint,
      })
    )
      return;
    let cancelled = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/stream?sync=1`, {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const j = (await res.json().catch(() => ({}))) as { stream?: { streamHealth?: string } };
        const health = (j.stream?.streamHealth ?? "").toLowerCase();
        if (health === "live" || health === "connecting") {
          void load({ lite: true });
        }
      } catch {
        /* next tick */
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 8_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [roomId, data?.room?.status, data?.room?.streamMode, data?.room?.ingestEndpoint, load]);

  useEffect(() => {
    void loadTeamBoard();
  }, [loadTeamBoard]);

  useEffect(() => {
    const onVisibilityOrOnline = () => {
      scheduleFallbackRefresh("visibility_or_online", 60);
    };
    document.addEventListener("visibilitychange", onVisibilityOrOnline);
    window.addEventListener("online", onVisibilityOrOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityOrOnline);
      window.removeEventListener("online", onVisibilityOrOnline);
      if (fallbackRefreshTimerRef.current != null) window.clearTimeout(fallbackRefreshTimerRef.current);
    };
  }, [scheduleFallbackRefresh]);

  useEffect(() => {
    if (!data?.queueItems?.length) {
      setSelectedQueueItemId("");
      trackedActiveItemIdRef.current = null;
      return;
    }
    const active = data.queueItems.find((q) => q.item.status === "active") ?? null;
    const activeId = active?.item.id ?? null;
    setSelectedQueueItemId((prev) => {
      if (activeId && activeId !== trackedActiveItemIdRef.current) {
        trackedActiveItemIdRef.current = activeId;
        return activeId;
      }
      if (prev && data.queueItems.some((q) => q.item.id === prev)) return prev;
      if (activeId) {
        trackedActiveItemIdRef.current = activeId;
        return activeId;
      }
      trackedActiveItemIdRef.current = null;
      const queued = data.queueItems.find((q) => q.item.status === "queued");
      return (queued ?? data.queueItems[0]).item.id;
    });
  }, [data]);

  // While an auction is running, lock PC lineup selection to the DB-active lot so the console
  // matches phone/buyer view (no “selected but not pinned” confusion mid-bid).
  // Must stay above loading early-returns (Rules of Hooks).
  useEffect(() => {
    const active = data?.queueItems?.find((q) => q.item.status === "active")?.item;
    if (!active?.biddingOpen || isVariantSalesFormat(active.salesFormat)) return;
    if (!active.auctionEndsAt) return;
    const ends = Date.parse(active.auctionEndsAt);
    if (!Number.isFinite(ends) || ends <= syncedWallTimeMs(hostClockSkewMs)) return;
    setSelectedQueueItemId((prev) => (prev === active.id ? prev : active.id));
  }, [data?.queueItems, hostClockSkewMs]);

  useRealtimeRoomSubscription({
    liveRoomId: roomId,
    enabled: Boolean(roomId),
    includeStaffChat: true,
    onLiveRoomMessage: (m) => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "chat_message", surface: "host_console" },
      });
      if (m.messageType === "purchase") {
        flashHostNotice("Purchase · check chat / sales");
      }
      setData((prev) => {
        if (!prev) return prev;
        return { ...prev, messages: appendLiveRoomMessageDedupe(prev.messages, m) };
      });
    },
    onMessagesRefreshMerge: () => void mergeHostMessagesFromApi(),
    onQueueItemsChange: () => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "queue_items", surface: "host_console" },
      });
      if (queueSnapshotDebounceRef.current != null) {
        window.clearTimeout(queueSnapshotDebounceRef.current);
      }
      queueSnapshotDebounceRef.current = window.setTimeout(() => {
        queueSnapshotDebounceRef.current = null;
        void load();
      }, 120);
    },
    onGiveawaysChange: () => void load(),
    onVaultRevealSpin: (payload) => {
      const spin = parseVaultRevealSpinPayload(payload);
      if (!spin || seenVaultRevealSpinIdsRef.current.has(spin.spinId)) return;
      seenVaultRevealSpinIdsRef.current.add(spin.spinId);
      setVaultRevealSpin(spin);
      void load();
    },
    onTeamBreakReady: () => {
      flashHostNotice("All divisions sold. Break is ready to begin.");
      void load();
    },
    onTeamBreakBegan: () => {
      flashHostNotice("Break has begun.");
      void load();
    },
    onVariantPurchased: (payload) => {
      if (!shouldProcessRealtimePayload("variant_purchased", payload)) return;
      const taken = parseVariantPurchasedCelebration(payload);
      if (taken) setSpotCelebration(taken);
      const buyer =
        (typeof payload === "object" && payload && "buyerUsername" in payload
          ? String((payload as { buyerUsername?: string }).buyerUsername ?? "")
          : ""
        ).replace(/^@+/, "") || taken?.username || "buyer";
      const label =
        (typeof payload === "object" && payload && "label" in payload
          ? String((payload as { label?: string }).label ?? "")
          : ""
        ).trim() || taken?.label || "a spot";
      flashHostNotice(`@${buyer} took ${label}`);
      setData((prev) => {
        if (!prev) return prev;
        const itemId =
          typeof payload === "object" && payload && "itemId" in payload
            ? String((payload as { itemId?: string }).itemId ?? "")
            : "";
        const variantId =
          typeof payload === "object" && payload && "variantId" in payload
            ? String((payload as { variantId?: string }).variantId ?? "")
            : "";
        if (!itemId || !variantId) return prev;
        const flat = prev.queueItems.map((r) => r.item);
        const mergedFlat = mergeVariantPurchasedIntoItems(flat, {
          itemId,
          variantId,
          itemVersion:
            typeof payload === "object" && payload && "itemVersion" in payload
              ? Number((payload as { itemVersion?: number }).itemVersion)
              : undefined,
          quantity:
            typeof payload === "object" && payload && "quantity" in payload
              ? Number((payload as { quantity?: number }).quantity)
              : 1,
        });
        const byId = new Map(mergedFlat.map((it) => [it.id, it]));
        return {
          ...prev,
          queueItems: prev.queueItems.map((row) => {
            const it = byId.get(row.item.id);
            return it ? { ...row, item: it } : row;
          }),
        };
      });
      void load();
    },
    onSweet16DraftStarted: () => setSweet16Tick((n) => n + 1),
    onSweet16DraftPickMade: () => setSweet16Tick((n) => n + 1),
    onSweet16DraftComplete: () => {
      setSweet16Tick((n) => n + 1);
      void load();
    },
    onBreakSpotsChange: () => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "break_spots", surface: "host_console" },
      });
      const now = Date.now();
      if (now - lastBreakSpotNoticeAtRef.current > 12_000) {
        lastBreakSpotNoticeAtRef.current = now;
        flashHostNotice("Spots / claims updated");
      }
      void load();
      void loadTeamBoard();
    },
    onListingBid: () => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "listing_bid", surface: "host_console" },
      });
      void load();
    },
    onTeamBoardChange: () => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "team_board", surface: "host_console" },
      });
      void loadTeamBoard();
    },
    onBidPlaced: (payload) => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "bid_placed", surface: "host_console" },
      });
      if (!shouldProcessRealtimePayload("bid_placed", payload)) return;
      const amt = typeof payload.amountUsd === "number" ? payload.amountUsd : null;
      if (amt != null) flashHostNotice(`Live bid · ${fmtHostSpotUsd(amt)}`);
      const now = Date.now();
      bidTimestampsRef.current = pushBidTimestamp(bidTimestampsRef.current, now);
      setBidsLastMinute(countRecentBids(bidTimestampsRef.current, now));
      const bidWar = isBidWar(bidTimestampsRef.current, now);
      const activeEnds = hostDataRef.current?.queueItems.find((q) => q.item.status === "active")?.item.auctionEndsAt;
      let lastSecond = false;
      if (activeEnds) {
        const ends = Date.parse(activeEnds);
        const skew = hostClockSkewMs;
        const remaining = ends - (now + (Number.isFinite(skew) ? skew : 0));
        lastSecond = Number.isFinite(remaining) && remaining <= 5000 && remaining > 0;
      }
      flashStageMotion(bidWar ? "bid_war" : lastSecond ? "last_second" : "bid");
      setData((prev) => {
        if (!prev || typeof payload.amountUsd !== "number" || typeof payload.itemId !== "string") return prev;
        const flat = prev.queueItems.map((r) => r.item);
        const mergedFlat = mergeLiveRoomItemsForBidPlaced(flat, payload);
        const byId = new Map(mergedFlat.map((it) => [it.id, it]));
        const queueItems = prev.queueItems.map((row) => {
          const it = byId.get(row.item.id);
          return it ? { ...row, item: it } : row;
        });
        return {
          ...prev,
          room: {
            ...prev.room,
            roomVersion:
              typeof payload.roomVersion === "number" ? Math.max(prev.room.roomVersion ?? 0, payload.roomVersion) : prev.room.roomVersion,
          },
          queueItems,
        };
      });
      const snBid = (payload as Record<string, unknown>).serverNowMs;
      if (typeof snBid === "number") {
        const t = Date.now();
        setHostClockSkewMs(estimateClockSkewMs(t, t, snBid));
      }
    },
    onActiveItemChanged: (payload) => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "active_item_changed", surface: "host_console" },
      });
      if (!shouldProcessRealtimePayload("active_item_changed", payload)) return;
      if (!payload.itemId) {
        scheduleFallbackRefresh("active_item_changed_missing_item", 80);
        return;
      }
      setData((prev) => {
        if (!prev) return prev;
        const flat = prev.queueItems.map((r) => r.item);
        const mergedFlat = mergeLiveRoomItemsForActiveItemEvent(flat, payload);
        const byId = new Map(mergedFlat.map((it) => [it.id, it]));
        const queueItems = prev.queueItems.map((row) => {
          const it = byId.get(row.item.id);
          return it ? { ...row, item: it } : row;
        });
        const roomVersion =
          typeof payload.roomVersion === "number"
            ? Math.max(prev.room.roomVersion ?? 0, payload.roomVersion)
            : prev.room.roomVersion;
        return { ...prev, room: { ...prev.room, roomVersion }, queueItems };
      });
      const snActive = (payload as Record<string, unknown>).serverNowMs;
      if (typeof snActive === "number") {
        const t = Date.now();
        setHostClockSkewMs(estimateClockSkewMs(t, t, snActive));
      }
      scheduleFallbackRefresh("active_item_changed_reconcile", 120);
      void load();
    },
    onAuctionStarted: (payload) => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "auction_started", surface: "host_console" },
      });
      if (!shouldProcessRealtimePayload("auction_started", payload)) return;
      flashHostNotice("Room is live for buyers");
      setData((prev) =>
        !prev
          ? prev
          : {
              ...prev,
              room: {
                ...prev.room,
                status: "live",
                roomVersion:
                  typeof payload.roomVersion === "number" ? Math.max(prev.room.roomVersion ?? 0, payload.roomVersion) : prev.room.roomVersion,
              },
            },
      );
      const snStarted = (payload as Record<string, unknown>).serverNowMs;
      if (typeof snStarted === "number") {
        const t = Date.now();
        setHostClockSkewMs(estimateClockSkewMs(t, t, snStarted));
      }
    },
    onAuctionEnded: (payload) => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "auction_ended", surface: "host_console" },
      });
      if (!shouldProcessRealtimePayload("auction_ended", payload)) return;
      flashHostNotice("Auction ended · room closing for buyers");
      setData((prev) =>
        !prev
          ? prev
          : {
              ...prev,
              room: {
                ...prev.room,
                status: "ended",
                roomVersion:
                  typeof payload.roomVersion === "number" ? Math.max(prev.room.roomVersion ?? 0, payload.roomVersion) : prev.room.roomVersion,
              },
            },
      );
    },
    onPurchaseCompleted: (payload) => {
      logLiveDebugEvent({
        event: "event_received",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { type: "purchase_completed", surface: "host_console" },
      });
      logSellerShowSummaryEvent("seller_show_paid_order_event", {
        showId: roomId,
        orderId:
          typeof (payload as { orderId?: unknown }).orderId === "string"
            ? (payload as { orderId?: string }).orderId
            : null,
        eventId: typeof payload.eventId === "string" ? payload.eventId : null,
        event: "purchase_completed",
        previousSalesCents: prevSellerSummaryRef.current?.grossShowSalesCents ?? null,
        paidOrderCount: prevSellerSummaryRef.current?.paidOrderCount ?? null,
        currentTier: prevSellerSummaryRef.current?.currentFeeRatePercent ?? null,
        nextTier: prevSellerSummaryRef.current?.feeTier.nextTierFeePercent ?? null,
      });
      if (!shouldProcessRealtimePayload("purchase_completed", payload)) return;
      const celebration = parsePurchaseCompletedCelebration(payload);
      const spotTaken =
        celebration?.kind === "sold"
          ? parseAuctionWinSpotCelebration({
              winnerUsername: celebration.winnerUsername,
              winningAmountUsd: celebration.winningAmountUsd,
              itemTitle:
                hostDataRef.current?.queueItems.find((q) => q.item.id === celebration.itemId)?.item.displayTitle ??
                hostDataRef.current?.queueItems.find((q) => q.item.id === celebration.itemId)?.item.title ??
                null,
              noBids: false,
            })
          : null;
      if (spotTaken) setSpotCelebration(spotTaken);
      if (celebration) setSoldCelebration(celebration);
      if (celebration?.kind === "sold") {
        const nextQueued = hostDataRef.current?.queueItems.find((q) => q.item.status === "queued");
        const nextTitle = nextQueued?.item.displayTitle?.trim() || nextQueued?.item.title || null;
        runLotSoldTransition(
          celebration.winnerUsername,
          fmtHostSpotUsd(celebration.winningAmountUsd),
          nextTitle,
        );
      } else if (celebration?.kind === "no_bids") {
        flashStageMotion("no_bids", 1200);
        setLotTransitionPhase("idle");
      }
      if (payload.paymentStatus === "payment_failed") {
        const who =
          celebration?.kind === "sold" ? celebration.winnerUsername ?? "buyer" : "buyer";
        flashHostNotice(`Payment failed · @${who.replace(/^@/, "")} — awaiting recovery`);
      } else if (celebration?.kind === "sold") {
        flashHostNotice("Item sold · syncing");
      } else if (celebration?.kind === "no_bids" && payload.itemSoldOut === true) {
        flashHostNotice("No bids · lot skipped");
      }
      scheduleFallbackRefresh("purchase_completed", 40);
      void load();
    },
    onPaymentFailed: (payload) => {
      const who = payload.buyerUsername?.trim() || "buyer";
      const amt =
        typeof payload.amountUsd === "number" && Number.isFinite(payload.amountUsd)
          ? fmtHostSpotUsd(payload.amountUsd)
          : "";
      flashHostNotice(`Payment failed · @${who.replace(/^@/, "")}${amt ? ` · ${amt}` : ""}`);
      void load();
    },
    onPaymentRecovered: (payload) => {
      const who = payload.buyerUsername?.trim() || "buyer";
      flashHostNotice(`Payment recovered for @${who.replace(/^@/, "")}`);
      void load();
    },
    onRoomStateEvent: () => scheduleFallbackRefresh("room_state_event", 100),
    onStreamStatusChange: () => {
      setStreamPlaybackRefreshNonce((n) => n + 1);
      setHostStreamCardRefreshNonce((n) => n + 1);
    },
    onReconnect: () => {
      reconnectCountRef.current += 1;
      logLiveDebugEvent({
        event: "realtime_reconnect",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { reconnectCount: reconnectCountRef.current, surface: "host_console" },
      });
      logSellerShowSummaryEvent("seller_show_summary_reconnect_refresh", {
        showId: roomId,
        previousSalesCents: prevSellerSummaryRef.current?.grossShowSalesCents ?? null,
        paidOrderCount: prevSellerSummaryRef.current?.paidOrderCount ?? null,
        currentTier: prevSellerSummaryRef.current?.currentFeeRatePercent ?? null,
        nextTier: prevSellerSummaryRef.current?.feeTier.nextTierFeePercent ?? null,
      });
      setStreamPlaybackRefreshNonce((n) => n + 1);
      setHostStreamCardRefreshNonce((n) => n + 1);
      scheduleFallbackRefresh("reconnect", 40);
      void load();
    },
    onConnectionStateChange: ({ status, reconnectCount }) => {
      if (status === "SUBSCRIBED") setRealtimeConnectionStatus("Connected");
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        setRealtimeConnectionStatus("Reconnecting…");
      } else if (status === "JOINING") {
        setRealtimeConnectionStatus(reconnectCount > 0 ? "Reconnecting…" : "Connecting…");
      }
      logLiveDebugEvent({
        event: "realtime_connection_state",
        roomId,
        lastRefreshAtMs: lastRefreshAtRef.current,
        extra: { status, reconnectCount, surface: "host_console" },
      });
    },
  });

  const patchTeamBoard = async (body: Record<string, unknown>) => {
    setTeamBoardBusy(true);
    setToast(null);
    try {
      const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/team-board`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const raw: unknown = await res.json().catch(() => ({}));
      const j = raw as { error?: unknown; message?: unknown };
      if (!res.ok) {
        const err = j.error;
        const msg =
          typeof err === "string"
            ? err
            : typeof j.message === "string"
              ? j.message
              : `Team board update failed (${res.status}).`;
        setToast(msg);
        return false;
      }
      const parsed = parseTeamBoardPublicPayload(raw);
      if (parsed) setTeamBoardData(parsed);
      await loadTeamBoard();
      router.refresh();
      return true;
    } finally {
      setTeamBoardBusy(false);
    }
  };

  const patchRoom = (action: "start" | "end") => {
    if (action === "end" && !window.confirm("End this live room for everyone?")) return;
    return void (async () => {
      setBusy(true);
      setToast(null);
      try {
        const res = await patchLiveRoomAction(roomId, action);
        if (!res.ok) {
          setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
          return;
        }
        await load();
        router.refresh();
      } finally {
        setBusy(false);
      }
    })();
  };

  const sendSystem = () => {
    if (!systemMsg.trim()) return;
    return void (async () => {
      setBusy(true);
      setToast(null);
      try {
        const res = await sendLiveRoomSystemMessage(roomId, systemMsg.trim());
        if (!res.ok) {
          setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
          return;
        }
        setSystemMsg("");
        await mergeHostMessagesFromApi();
        router.refresh();
      } finally {
        setBusy(false);
      }
    })();
  };

  const patchItem = (itemId: string, status: string) => {
    if (status !== "queued" && status !== "active" && status !== "sold" && status !== "skipped") return;
    return void (async () => {
      setBusy(true);
      setToast(null);
      try {
        const res = await patchLiveRoomItemStatus(roomId, itemId, status);
        if (!res.ok) {
          setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
          return;
        }
        await load();
        router.refresh();
      } finally {
        setBusy(false);
      }
    })();
  };

  const handleSelectQueueItem = (itemId: string) => {
    setSelectedQueueItemId(itemId);
  };

  const deleteQueueItem = (itemId: string) =>
    void (async () => {
      setBusy(true);
      setToast(null);
      try {
        const res = await deleteLiveRoomItem(roomId, itemId);
        if (!res.ok) {
          setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
          return;
        }
        setSelectedQueueItemId((prev) => (prev === itemId ? "" : prev));
        await load();
        router.refresh();
      } finally {
        setBusy(false);
      }
    })();

  const handleQueueAddModalClose = useCallback((_reason: AddQueueItemCloseReason) => {
    setQueueAddModal(null);
  }, []);

  const handleSubmitAuctionAdd = useCallback(
    async (payload: AddQueueItemAuctionPayload): Promise<boolean> => {
      const miscPayload =
        hostDataRef.current?.room.teamBoardLeague === "nfl"
          ? {
              teamBoardMisc: payload.teamBoardMisc,
              teamBoardNcaa: payload.teamBoardNcaa,
              teamBoardLeagueExtras: payload.teamBoardLeagueExtras,
            }
          : {};
      const variantPayload = isVariantSalesFormat(payload.salesFormat)
        ? {
            salesFormat: payload.salesFormat,
            variants: payload.variants,
            variantAssignmentMode: payload.variantAssignmentMode ?? "pick",
            ...(payload.customRandomPoolLabels?.length
              ? { customRandomPoolLabels: payload.customRandomPoolLabels }
              : {}),
            ...(payload.surpriseSetItems?.length ? { surpriseSetItems: payload.surpriseSetItems } : {}),
            ...(payload.surpriseSetItems?.length && payload.maxLabelWeightOz
              ? { maxLabelWeightOz: payload.maxLabelWeightOz }
              : {}),
          }
        : { salesFormat: payload.salesFormat };
      setBusy(true);
      setToast(null);
      try {
        const res = await createLiveRoomItem(roomId, {
          title: payload.title,
          imageUrl: payload.imageUrl,
          priceUsd: payload.priceUsd,
          startingBidUsd: payload.startingBidUsd,
          quantity: payload.quantity,
          sellerShippingProfileId: payload.sellerShippingProfileId ?? null,
          shippingProfileId: payload.shippingProfileId ?? null,
          ...miscPayload,
          ...variantPayload,
        });
        if (!res.ok) {
          setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
          return false;
        }
        await load();
        router.refresh();
        setToast("Added to lineup — pin from the queue when ready.");
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message.trim() : "";
        setToast(msg ? `Could not add item (${msg}).` : "Could not add item. Check your connection and try again.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load, roomId, router],
  );

  const handleSubmitFromShop = useCallback(
    async (listingIds: string[]): Promise<boolean> => {
      setBusy(true);
      setToast(null);
      try {
        let added = 0;
        const errors: string[] = [];
        for (const listingId of listingIds) {
          const res = await createLiveRoomItem(roomId, {
            title: "",
            listingId,
          });
          if (!res.ok) {
            errors.push(res.error);
            continue;
          }
          added += 1;
        }
        await load();
        router.refresh();
        if (added === 0) {
          setToast(errors[0] ?? "Could not add shop items.");
          return false;
        }
        setToast(
          errors.length
            ? `Added ${added} from shop (${errors.length} skipped).`
            : `Added ${added} from shop — pin from the queue when ready.`,
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message.trim() : "";
        setToast(msg ? `Could not add from shop (${msg}).` : "Could not add from shop.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load, roomId, router],
  );

  const handleImportFromPriorRoom = useCallback(
    async (sourceRoomId: string): Promise<boolean> => {
      setBusy(true);
      setToast(null);
      try {
        const res = await importLiveRoomItemsFromRoom(roomId, sourceRoomId);
        if (!res.ok) {
          setToast(res.error);
          return false;
        }
        await load();
        router.refresh();
        const label = res.data.sourceTitle?.trim() || "prior show";
        setToast(
          res.data.skipped > 0
            ? `Copied ${res.data.imported} from ${label} (${res.data.skipped} already in lineup).`
            : `Copied ${res.data.imported} from ${label}.`,
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message.trim() : "";
        setToast(msg ? `Could not copy lineup (${msg}).` : "Could not copy lineup.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load, roomId, router],
  );

  const runGiveawayAction = useCallback(
    async (giveawayId: string, action: "open_entries" | "close_entries" | "cancel" | "draw") => {
      setBusy(true);
      setToast(null);
      try {
        const res = await patchLiveGiveawayClient(roomId, giveawayId, action);
        if (!res.ok) {
          setToast(res.error);
          return;
        }
        if (action === "draw" && res.data.spin) {
          const spin = parseVaultRevealSpinPayload({ spin: res.data.spin });
          if (spin && !seenVaultRevealSpinIdsRef.current.has(spin.spinId)) {
            seenVaultRevealSpinIdsRef.current.add(spin.spinId);
            setVaultRevealSpin(spin);
          }
        }
        await load();
        if (action === "draw") {
          const winner = res.data.giveaway.winnerUsername?.trim();
          if (winner) setToast(`Winner @${winner}`);
          else if (res.data.spin) setToast("Giveaway drawn.");
        } else if (action === "open_entries") {
          setToast("Entries open.");
        } else if (action === "close_entries") {
          setToast("Entries closed.");
        } else if (action === "cancel") {
          setToast("Giveaway cancelled.");
        }
      } finally {
        setBusy(false);
      }
    },
    [load, roomId],
  );

  const handleSubmitGiveawayAdd = useCallback(
    async (payload: AddQueueItemGiveawayPayload): Promise<boolean> => {
      setBusy(true);
      setToast(null);
      try {
        const res = await createLiveGiveawayClient(roomId, payload);
        if (!res.ok) {
          setToast(res.error);
          return false;
        }
        await load();
        setHostQueueTab(payload.kind === "buyers" ? "buyers_giveaway" : "giveaway");
        setToast(
          payload.kind === "buyers"
            ? "Buyers giveaway created — AMOE link is in official rules."
            : "Giveaway created.",
        );
        return true;
      } finally {
        setBusy(false);
      }
    },
    [load, roomId],
  );

  const handleDeleteGiveaway = useCallback(
    async (giveawayId: string) => {
      setBusy(true);
      setToast(null);
      try {
        const res = await deleteLiveGiveawayClient(roomId, giveawayId);
        if (!res.ok) {
          setToast(res.error);
          return;
        }
        await load();
      } finally {
        setBusy(false);
      }
    },
    [load, roomId],
  );

  const copyPublic = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setToast("Public link copied.");
    } catch {
      setToast("Could not copy link.");
    }
  };

  const handleShareRoom = useCallback(() => {
    setShareOpen(true);
  }, []);

  const toggleStreamPreviewMute = useCallback(() => {
    setStreamPreviewMuted((prev) => {
      const next = !prev;
      const video = document.querySelector<HTMLVideoElement>('video[data-live-stage-video="true"]');
      if (video) {
        video.muted = next;
        if (!next) void video.play().catch(() => undefined);
      }
      return next;
    });
  }, []);

  const [liveStreamTimerTick, setLiveStreamTimerTick] = useState(0);
  const liveStreamTimerActive = data?.room?.status === "live" && Boolean(data.room.startedAt);
  useEffect(() => {
    if (!liveStreamTimerActive) return;
    const id = window.setInterval(() => setLiveStreamTimerTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [liveStreamTimerActive]);

  useEffect(() => {
    if (!obsSetupModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setObsSetupModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [obsSetupModalOpen]);

  const refreshHostStreamSurfaces = useCallback(() => {
    setHostStreamCardRefreshNonce((n) => n + 1);
    setStreamPlaybackRefreshNonce((n) => n + 1);
  }, []);

  const handleWebcamBroadcastStarted = useCallback(() => {
    if (data?.room?.status === "live" || goLivePatchRequestedRef.current) {
      logIvsWeb("room go-live skipped", {
        reason: data?.room?.status === "live" ? "room_already_live" : "patch_already_requested",
      });
      return;
    }
    logIvsWeb("room go-live patch requested");
    goLivePatchRequestedRef.current = true;
    void patchRoom("start");
  }, [data?.room?.status, patchRoom]);

  // Never auto-grab the PC camera — when the seller is already live on phone, preview would
  // fail or fight the phone publisher and show a false "Stream didn't start" error.
  const webcamBroadcast = useHostStagePublish({
    roomId,
    onBroadcastStarted: handleWebcamBroadcastStarted,
    onStreamRefresh: refreshHostStreamSurfaces,
    autoPreview: false,
  });

  /**
   * Go Live / Use PC camera: starts WebRTC Stage publish on this browser AND ensures the room
   * is live. When the phone is already on air, this is an explicit camera take-over.
   */
  const handleGoLive = useCallback(() => {
    setVaultCommandOpen(false);
    // OBS path: open the room only — PC webcam Go Live would steal buyers off OBS.
    if (
      isObsDesktopBroadcastMode({
        streamMode: data?.room?.streamMode,
        ingestEndpoint: data?.room?.ingestEndpoint,
      })
    ) {
      goLivePatchRequestedRef.current = true;
      void patchRoom("start");
      setToast("Show started — keep Start Streaming on in OBS. Video comes from OBS, not this camera.");
      return;
    }
    // Do NOT mark the room live here. handleWebcamBroadcastStarted (passed below as
    // onBroadcastStarted) already does that -- but only once the Stage connection actually
    // reaches CONNECTED. Calling patchRoom("start") eagerly here, in parallel with
    // webcamBroadcast.start(), defeated that guard: a denied camera/mic permission (or any other
    // getUserMedia/join failure) still flipped the room to live for buyers with nothing actually
    // broadcasting, and left this PC's console with no local or remote publisher and no way to
    // end the show short of grabbing another device.
    void webcamBroadcast.start();
  }, [data?.room?.streamMode, data?.room?.ingestEndpoint, patchRoom, webcamBroadcast]);

  // Preview only when this PC will be the camera. If the show is already on air from the phone,
  // stay in companion mode (no getUserMedia) so the console loads without a stream error.
  // OBS rooms never need a PC webcam preview — video comes from OBS.
  useEffect(() => {
    if (!data?.room) return;
    if (
      isObsDesktopBroadcastMode({
        streamMode: data.room.streamMode,
        ingestEndpoint: data.room.ingestEndpoint,
      })
    ) {
      webcamBroadcast.releasePreview();
      return;
    }
    // Whether to keep this PC's camera preview released: only when another device is actually
    // publishing video right now (isLiveRoomRemotePublisherActive), not the looser "on air for
    // commerce" signal. The looser check stays true through soft warm-up/offline states, so a
    // crashed phone host left this stuck in companion mode forever, blocking camera resume on
    // this PC until the seller ended and restarted the whole show.
    const onAir = isLiveRoomRemotePublisherActive({
      status: data.room.status,
      streamHealth: data.room.streamHealth ?? "offline",
      streamPaused: data.room.streamPaused,
    });
    const local =
      webcamBroadcast.phase === "live" ||
      webcamBroadcast.phase === "paused" ||
      webcamBroadcast.phase === "starting" ||
      webcamBroadcast.phase === "stopping";
    if (onAir && !local) {
      webcamBroadcast.releasePreview();
      return;
    }
    if (!onAir && webcamBroadcast.phase === "idle") {
      void webcamBroadcast.startPreview();
    }
  }, [
    data?.room,
    data?.room?.status,
    data?.room?.streamHealth,
    data?.room?.streamPaused,
    data?.room?.streamMode,
    webcamBroadcast.phase,
    webcamBroadcast.releasePreview,
    webcamBroadcast.startPreview,
  ]);

  const handlePauseStream = useCallback(() => {
    void (async () => {
      try {
        const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/stream-settings`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ streamPaused: true }),
        });
        if (!res.ok) throw new Error("pause_failed");
        await webcamBroadcast.pause();
        refreshHostStreamSurfaces();
      } catch {
        setToast("Could not pause stream.");
      }
    })();
  }, [refreshHostStreamSurfaces, roomId, webcamBroadcast]);

  const handleResumeStream = useCallback(() => {
    void (async () => {
      try {
        // Republish first — clearing Host paused before camera is back leaves buyers on Waiting…
        await webcamBroadcast.resume();
        const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/stream-settings`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ streamPaused: false }),
        });
        if (!res.ok) throw new Error("resume_failed");
        refreshHostStreamSurfaces();
      } catch {
        setToast("Could not resume stream.");
      }
    })();
  }, [refreshHostStreamSurfaces, roomId, webcamBroadcast]);

  /** Stop stream = End live (OBS + phone). Soft Stage-only stop left shows "live" with nowhere to exit. */
  const handleStopStream = useCallback(() => {
    const status = data?.room?.status;
    if (status === "live" || status === "scheduled") {
      if (!window.confirm("End this live room for everyone?")) return;
      void (async () => {
        setBusy(true);
        setToast(null);
        try {
          await webcamBroadcast.stop().catch(() => undefined);
          const res = await patchLiveRoomAction(roomId, "end");
          if (!res.ok) {
            setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
            return;
          }
          await load();
          router.refresh();
        } finally {
          setBusy(false);
        }
      })();
      return;
    }
    void webcamBroadcast.stop();
  }, [data?.room?.status, load, roomId, router, webcamBroadcast]);

  const handlePreviewVideoDevice = useCallback(
    (deviceId: string) => {
      void webcamBroadcast.restartPreviewWithDevices(deviceId, webcamBroadcast.selectedAudioDeviceId);
    },
    [webcamBroadcast],
  );

  const handlePreviewAudioDevice = useCallback(
    (deviceId: string) => {
      void webcamBroadcast.restartPreviewWithDevices(webcamBroadcast.selectedVideoDeviceId, deviceId);
    },
    [webcamBroadcast],
  );

  const overlayDiffersFromActive = useMemo(() => {
    if (!data?.queueItems?.length) return false;
    const selected =
      data.queueItems.find((q) => q.item.id === selectedQueueItemId) ?? data.queueItems[0] ?? null;
    const active = data.queueItems.find((q) => q.item.status.toLowerCase() === "active") ?? null;
    return Boolean(selected && active && active.item.id !== selected.item.id);
  }, [data, selectedQueueItemId]);

  useEffect(() => {
    setHostCommerceMinimized(readHostCommercePanelMinimized(roomId));
  }, [roomId]);

  useEffect(() => {
    setHostTeamBoardCollapsed(readHostTeamBoardPanelCollapsed(roomId));
  }, [roomId]);

  const toggleHostTeamBoardPanel = useCallback(() => {
    setHostTeamBoardOpen((open) => {
      const next = !open;
      if (next) {
        setHostTeamBoardCollapsed(false);
        writeHostTeamBoardPanelCollapsed(roomId, false);
      }
      return next;
    });
  }, [roomId]);

  const minimizeHostTeamBoardPanel = useCallback(() => {
    setHostTeamBoardCollapsed(true);
    writeHostTeamBoardPanelCollapsed(roomId, true);
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1399px)").matches) {
      setHostTeamBoardOpen(false);
    }
  }, [roomId]);

  const closeHostTeamBoardPanel = useCallback(() => {
    setHostTeamBoardOpen(false);
  }, []);

  const expandHostTeamBoardPanel = useCallback(() => {
    setHostTeamBoardCollapsed(false);
    writeHostTeamBoardPanelCollapsed(roomId, false);
  }, [roomId]);

  const toggleHostCommerceMinimized = useCallback(() => {
    setHostCommerceMinimized((prev) => {
      const next = !prev;
      writeHostCommercePanelMinimized(roomId, next);
      return next;
    });
  }, [roomId]);

  useEffect(() => {
    if (!overlayDiffersFromActive) return;
    const selected =
      data?.queueItems.find((q) => q.item.id === selectedQueueItemId) ?? data?.queueItems[0] ?? null;
    const active = data?.queueItems.find((q) => q.item.status.toLowerCase() === "active") ?? null;
    console.info("[room state] seller overlay blocked — variant item not pinned active", {
      roomId,
      activeItemId: active?.item.id ?? null,
      selectedItemId: selected?.item.id ?? null,
      selectedTitle: selected?.item.title ?? null,
    });
  }, [overlayDiffersFromActive, roomId, data, selectedQueueItemId]);

  useEffect(() => {
    const next = data?.sellerSummary ?? null;
    const prev = prevSellerSummaryRef.current;
    if (!next) return;
    if (
      prev &&
      (prev.grossShowSalesCents !== next.grossShowSalesCents || prev.paidOrderCount !== next.paidOrderCount)
    ) {
      logSellerShowSummaryEvent("seller_show_sales_changed", {
        showId: roomId,
        previousSalesCents: prev.grossShowSalesCents,
        newSalesCents: next.grossShowSalesCents,
        paidOrderCount: next.paidOrderCount,
        currentTier: next.currentFeeRatePercent,
        nextTier: next.feeTier.nextTierFeePercent,
      });
    }
    if (prev && prev.currentFeeRatePercent !== next.currentFeeRatePercent) {
      logSellerShowSummaryEvent("seller_show_fee_tier_changed", {
        showId: roomId,
        previousSalesCents: prev.grossShowSalesCents,
        newSalesCents: next.grossShowSalesCents,
        paidOrderCount: next.paidOrderCount,
        currentTier: next.currentFeeRatePercent,
        nextTier: next.feeTier.nextTierFeePercent,
      });
    }
    prevSellerSummaryRef.current = next;
  }, [data?.sellerSummary, roomId]);

  const hostPinnedVariant = useMemo(() => {
    const item = activeBoardRow?.item;
    if (!item?.variants?.length) return null;
    return hostPinnedBuyerVariant(item.variants, item.variantAssignmentMode);
  }, [activeBoardRow?.item]);

  const hostBroadcastOnAir = useMemo(() => {
    const room = data?.room;
    if (!room || room.status !== "live") return false;
    if (
      isLiveRoomBroadcastOnAir({
        status: room.status,
        streamHealth: room.streamHealth ?? "offline",
        streamPaused: room.streamPaused,
      })
    ) {
      return true;
    }
    return (
      webcamBroadcast.phase === "live" ||
      webcamBroadcast.phase === "paused" ||
      webcamBroadcast.phase === "starting"
    );
  }, [data?.room, webcamBroadcast.phase]);

  /** Moved above the loading/error bail-outs below -- must run on every render (Rules of Hooks). */
  const lotPricingEditItem = useMemo(() => {
    if (!lotPricingEditItemId) return null;
    const row = data?.queueItems.find((q) => q.item.id === lotPricingEditItemId);
    return row ? lotPricingEditableItem(row.item) ?? row.item : null;
  }, [data?.queueItems, lotPricingEditItemId]);

  if (loadError && !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#050508] px-4 text-center text-sm text-rose-300">
        <p>{loadError}</p>
        <Link href="/seller/live" className="mt-4 text-gold-bright hover:underline">
          ← Seller live
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="fixed inset-x-0 bottom-0 top-[var(--site-header-offset)] z-40 flex flex-col overflow-hidden bg-[#050508]">
        <div className="shrink-0 border-b border-zinc-800 bg-zinc-950/95 px-3 py-3">
          <div className="h-3 w-40 animate-pulse rounded bg-white/[0.06] motion-reduce:animate-none" />
          <div className="mt-2 h-6 w-[min(80%,20rem)] animate-pulse rounded bg-white/[0.05] motion-reduce:animate-none" />
        </div>
        <div className="min-h-0 flex-1 animate-pulse p-3 motion-reduce:animate-none">
          <div className="h-[min(46dvh,26rem)] w-full rounded-2xl bg-white/[0.04]" />
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="h-11 rounded-xl bg-white/[0.05]" />
            <div className="h-11 rounded-xl bg-white/[0.05]" />
            <div className="h-11 rounded-xl bg-white/[0.05]" />
          </div>
        </div>
        <p className="sr-only">Loading host console</p>
      </div>
    );
  }

  const { room } = data;
  if (liveViewerCount != null) stickyViewerCountRef.current = liveViewerCount;
  const viewerCount = liveViewerCount ?? stickyViewerCountRef.current ?? 0;
  const roomStatusKey = room.status.toLowerCase();

  const hostUsername =
    session?.user?.username?.trim() ||
    session?.user?.name?.trim() ||
    session?.user?.email?.split("@")[0]?.trim() ||
    "Host";

  const streamTitle = room.breakDisplayTitle || room.title;
  /** Match buyer live room ticker style (no bid / claim strip on the stage). */
  const stageOverlayMessage = `${streamTitle}${room.breakPaused ? " · Break paused" : ""}${room.lockPurchases ? " · Purchases locked" : ""}`;

  void liveStreamTimerTick;
  const streamTimerDisplay =
    room.status === "live" && room.startedAt ? formatLiveDurationHms(room.startedAt, Date.now()) : "0:00:00";

  const handleHostTeamPick = async (teamAbbr: string) => {
    setTeamBoardBusy(true);
    setToast(null);
    try {
      const res = await fetch(`/api/live-rooms/${encodeURIComponent(roomId)}/team-board/pick`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamAbbr }),
      });
      const raw: unknown = await res.json().catch(() => ({}));
      const errBody = raw as { error?: string };
      if (!res.ok) {
        setToast(typeof errBody.error === "string" ? errBody.error : "Could not record pick.");
        return;
      }
      const parsed = parseTeamBoardPublicPayload(raw);
      if (parsed) setTeamBoardData(parsed);
      await loadTeamBoard();
      router.refresh();
    } finally {
      setTeamBoardBusy(false);
    }
  };

  const hostTeamBoardPanelBody =
    teamBoardData && teamBoardData.teams.length > 0 ? (
      <TeamBoardOverlay
        presentation="embedded"
        state={{ ...teamBoardData.state, visible: true }}
        picks={teamBoardData.picks}
        teams={teamBoardData.teams}
        viewerUserId={session?.user?.id ?? null}
        isRoomHost
        canSelectTiles={room.status === "live" && !teamBoardData.state.locked}
        busy={teamBoardBusy}
        onPick={(abbr) => void handleHostTeamPick(abbr)}
      />
    ) : (
      <p className="px-1 py-2 text-center text-xs text-zinc-500">Team list is loading…</p>
    );

  /** Purchasable / on-air commerce — DB-active item only (must match buyer GET). */
  const overlayQueueRow = activeBoardRow;

  const biddingWindowStillRunningHost = Boolean(
    activeBoardRow?.item.biddingOpen &&
      !isVariantSalesFormat(activeBoardRow.item.salesFormat) &&
      activeBoardRow.item.auctionEndsAt &&
      Number.isFinite(Date.parse(activeBoardRow.item.auctionEndsAt)) &&
      Date.parse(activeBoardRow.item.auctionEndsAt) > syncedWallTimeMs(hostClockSkewMs),
  );
  void auctionTickHost;
  const hostAuctionCountdownLabel =
    activeBoardRow?.item.biddingOpen &&
    activeBoardRow.item.auctionEndsAt &&
    !isVariantSalesFormat(activeBoardRow.item.salesFormat)
      ? (() => {
          const ends = Date.parse(activeBoardRow.item.auctionEndsAt!);
          if (!Number.isFinite(ends)) return null;
          return formatHostAuctionCountdownMs(ends - syncedWallTimeMs(hostClockSkewMs));
        })()
      : null;
  const hostActiveLotBidPhase = resolveLiveAuctionHostStartLotPhase(
    activeBoardRow?.item ?? null,
    syncedWallTimeMs(hostClockSkewMs),
  );

  const hostLocalPublishing =
    webcamBroadcast.phase === "live" ||
    webcamBroadcast.phase === "paused" ||
    webcamBroadcast.phase === "starting" ||
    webcamBroadcast.phase === "stopping";

  /**
   * Phone (or another device) owns the camera; this PC is queue/pricing/chat only.
   * Uses isLiveRoomRemotePublisherActive (strict: streamHealth must actually be "live"), not the
   * looser isLiveRoomBroadcastOnAir used for commerce warm-up grace. The looser check stays true
   * through "connecting"/soft-offline states, so after a host's app crashed or force-quit mid
   * broadcast, reopening the console falsely showed "live on phone" with no way to reclaim the
   * camera from here - sellers had to end the show and start a brand new one to recover.
   */
  const hostCompanionMode =
    isLiveRoomRemotePublisherActive({
      status: room.status,
      streamHealth: room.streamHealth ?? "offline",
      streamPaused: room.streamPaused,
    }) && !hostLocalPublishing;

  // Shared eligibility for the go-live camera/mic setup panel (independent of whether the
  // seller has dismissed it) -- used both to render the panel and to decide whether the
  // action bar's "Camera setup" reopen button should show.
  const goLiveSetupEligible =
    !hostCompanionMode &&
    room.status !== "live" &&
    webcamBroadcast.phase !== "live" &&
    webcamBroadcast.phase !== "starting";
  const hostStartLiveAuctionEnabled = canHostStartLiveAuction(activeBoardRow?.item ?? null, {
    broadcastOnAir: hostBroadcastOnAir,
    lotBidPhase: hostActiveLotBidPhase,
    isVariantItem: activeBoardRow != null && isVariantSalesFormat(activeBoardRow.item.salesFormat),
    hasPinnedVariant: Boolean(hostPinnedVariant),
    activeSpotCommerceMode: activeBoardRow?.item.activeSpotCommerceMode ?? null,
  });

  const hostPinLotEnabled = !hostPinLotBlocked(activeBoardRow);

  const handleHostPostItem = (itemId: string) => {
    if (hostPinLotBlocked(activeBoardRow)) {
      setToast(HOST_PIN_BLOCKED_AUCTION_LIVE_MSG);
      return;
    }
    void patchItem(itemId, "active");
  };

  const handleHostPinSelected = () => {
    if (hostPinLotBlocked(activeBoardRow)) {
      setToast(HOST_PIN_BLOCKED_AUCTION_LIVE_MSG);
      return;
    }
    if (selectedQueueItemId) void patchItem(selectedQueueItemId, "active");
  };

  const lineupCount = data.queueItems.filter((q) => q.item.status !== "sold" && q.item.status !== "skipped").length;

  const recentChatCount = (() => {
    const cutoff = Date.now() - 120_000;
    return data.messages.filter((m) => {
      if (m.messageType !== "chat" && m.messageType !== "bid") return false;
      const t = Date.parse(m.createdAt);
      return Number.isFinite(t) && t >= cutoff;
    }).length;
  })();

  const roomEnergy = computeLiveRoomEnergy({
    viewerCount,
    recentMessageCount: recentChatCount,
    bidsLastMinute,
    auctionLive: biddingWindowStillRunningHost,
  });

  const handleHostEndAuction = () => {
    const item = activeBoardRow?.item;
    if (!item) return;
    if (item.lastHighBidderId?.trim()) patchItem(item.id, "sold");
    else patchItem(item.id, "skipped");
  };

  const handleHostNextItem = () => {
    const active = activeBoardRow?.item;
    return void (async () => {
      if (active?.status === "active" && !biddingWindowStillRunningHost) {
        const status = active.lastHighBidderId?.trim() ? "sold" : "skipped";
        setBusy(true);
        setToast(null);
        try {
          const res = await patchLiveRoomItemStatus(roomId, active.id, status);
          if (!res.ok) {
            setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
            return;
          }
          if (res.data?.resetAuction === true) {
            await load();
            router.refresh();
            return;
          }
          const itemSoldOut = res.data?.itemSoldOut !== false;
          await load();
          router.refresh();
          if (!itemSoldOut) {
            setToast("Unit sold — next numbered unit is now active.");
            return;
          }
        } finally {
          setBusy(false);
        }
      }
      const next = hostDataRef.current?.queueItems.find((q) => q.item.status === "queued");
      if (next) handleHostPostItem(next.item.id);
    })();
  };

  const hostInventoryRail = (
    <SellerConsoleInventoryRail
      tab={hostQueueTab}
      onTab={setHostQueueTab}
      rows={data.queueItems}
      giveaways={data.giveaways ?? []}
      selectedId={selectedQueueItemId}
      onSelect={handleSelectQueueItem}
      viewerCount={viewerCount}
      busy={busy}
      onPost={handleHostPostItem}
      onSkip={(id) => void patchItem(id, "skipped")}
      onDelete={(id) => void deleteQueueItem(id)}
      onEdit={(id) => handleOpenQueueItemEditor(id)}
      onAddItem={() => setQueueAddModal("auction")}
      onAddGiveaway={() => setQueueAddModal(addModalModeForTab(hostQueueTab))}
      onGiveawayOpenEntries={(id) => void runGiveawayAction(id, "open_entries")}
      onGiveawayCloseEntries={(id) => void runGiveawayAction(id, "close_entries")}
      onGiveawayDraw={(id) => void runGiveawayAction(id, "draw")}
      onGiveawayCancel={(id) => void runGiveawayAction(id, "cancel")}
      onGiveawayDelete={(id) => void handleDeleteGiveaway(id)}
      onGiveawayTimerExpired={() => void load()}
      onPinSelected={handleHostPinSelected}
      onNextItem={handleHostNextItem}
      onStartAuction={() => void handleHostStartLiveItemAuction()}
      pinDisabled={busy || !selectedQueueItemId || !hostPinLotEnabled}
      pinBlockedReason={!hostPinLotEnabled ? HOST_PIN_BLOCKED_AUCTION_LIVE_MSG : undefined}
      startAuctionEnabled={hostStartLiveAuctionEnabled}
      startAuctionBusy={hostLiveItemAuctionBusy}
      roomLive={room.status === "live"}
      hasActiveLot={activeBoardRow != null}
    />
  );

  const handleAppendSupplemental = async (payload: {
    name: string;
    priceUsd: number;
    spotCount: number;
    feedsIntoTitle: string;
  }): Promise<boolean> => {
    const parent = activeBoardRow?.item;
    const itemId = parent?.id;
    if (!parent || !itemId || !isVariantSalesFormat(parent.salesFormat)) return false;
    const base = payload.name.trim().slice(0, 80);
    const count = Math.min(64, Math.max(1, Math.floor(payload.spotCount)));
    const variants = Array.from({ length: count }, (_, i) => ({
      label: count === 1 ? base : `${base} #${i + 1}`.slice(0, 120),
      priceUsd: payload.priceUsd,
      quantityInitial: 1,
      sortOrder: i,
      color: "",
    }));
    setBusy(true);
    setToast(null);
    try {
      // A supplemental is its own lot in the queue. It must never add spots to the team board
      // (the item it "feeds into"), so it is created as a separate queue item.
      const res = await createLiveRoomItem(roomId, {
        title: base,
        imageUrl: parent.imageUrl ?? "",
        priceUsd: payload.priceUsd,
        quantity: count,
        salesFormat: parent.salesFormat === "team_break" ? "team_break" : "variant_selection",
        variantAssignmentMode: "pick",
        variants,
      });
      if (!res.ok) {
        setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
        return false;
      }
      setLastSupplemental({ itemId, name: payload.name, priceUsd: payload.priceUsd });
      await load();
      router.refresh();
      setToast(`Added "${base}" to the lineup (${count} spot${count === 1 ? "" : "s"}) — pin it from the queue when ready.`);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message.trim() : "";
      setToast(msg ? `Could not add supplemental (${msg}).` : "Could not add supplemental. Check your connection and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** One-tap repeat of the last supplemental added to THIS board -- no reopening the modal. */
  const handleRepeatSupplemental = () => {
    if (!activeBoardRow || !lastSupplemental || activeBoardRow.item.id !== lastSupplemental.itemId) return;
    void handleAppendSupplemental({
      name: lastSupplemental.name,
      priceUsd: lastSupplemental.priceUsd,
      spotCount: 1,
      feedsIntoTitle: activeBoardRow.item.displayTitle?.trim() || activeBoardRow.item.title,
    });
  };

  const repeatSupplementalLabel =
    lastSupplemental && activeBoardRow?.item.id === lastSupplemental.itemId
      ? `${lastSupplemental.name} \u00b7 $${lastSupplemental.priceUsd}`
      : null;

  const handleOpenVariantSpotEditor = () => {
    if (!variantSpotEditItem) return;
    // A Surprise Set has no per-team spots to edit: its editor is the list of items still in the set.
    if ((variantSpotEditItem.surpriseSetItems?.length ?? 0) > 0) {
      setSurpriseEditItemId(variantSpotEditItem.id);
      return;
    }
    setVariantSpotEditOpen(true);
  };

  /** Queue "Edit" button: variant/break lots use the spot editor, plain auction/buy_now lots use the pricing modal. */
  const handleOpenQueueItemEditor = (itemId: string) => {
    const row = data?.queueItems.find((q) => q.item.id === itemId);
    if (!row) return;
    if ((row.item.surpriseSetItems?.length ?? 0) > 0) {
      setSurpriseEditItemId(itemId);
      return;
    }
    if (isVariantSalesFormat(row.item.salesFormat)) {
      setSelectedQueueItemId(itemId);
      setVariantSpotEditOpen(true);
      return;
    }
    setLotPricingEditItemId(itemId);
  };

  const handleSaveLotPricing = async (
    itemId: string,
    values: LotPricingValues,
    previousSaleType: LotSaleType,
  ) => {
    const existingItem = data?.queueItems.find((q) => q.item.id === itemId)?.item;
    // Switching buy_now -> auction with no explicit starting bid: carry the old buy-it-now price
    // over as the starting bid so there's never a window where the lot is buyable at a stale $1
    // default (mirrors the mobile host console's pricing editor).
    let startingBidUsd = values.startingBidUsd;
    if (previousSaleType === "buy_now" && values.saleType === "auction" && startingBidUsd == null) {
      startingBidUsd = existingItem?.priceUsd ?? null;
    }
    setBusy(true);
    setToast(null);
    try {
      const res = await patchLiveRoomItemLotPricing(roomId, itemId, {
        saleType: values.saleType,
        previousSaleType,
        quantity: values.quantity,
        startingBidUsd,
        reservePriceUsd: values.saleType === "auction" ? existingItem?.reservePriceUsd ?? null : null,
        priceUsd: values.priceUsd,
      });
      if (!res.ok) {
        setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
        return;
      }
      setLotPricingEditItemId(null);
      await load();
      router.refresh();
      setToast("Pricing updated.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveVariantSpots = async (
    itemId: string,
    updates: Array<{ id: string; priceUsd?: number; isHot?: boolean }>,
  ) => {
    setBusy(true);
    setToast(null);
    try {
      const res = await patchLiveItemVariants(roomId, itemId, updates);
      if (!res.ok) {
        setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
        return;
      }
      setVariantSpotEditOpen(false);
      await load();
      router.refresh();
      setToast("Spot prices updated.");
    } finally {
      setBusy(false);
    }
  };

  const handleMarkSoldLiveVariant = async (args: {
    variantId: string;
    username: string;
    priceUsd: number;
    settlementMethod: string;
    zeroReason?: string;
    note?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const itemId = activeBoardRow?.item.id;
    if (!itemId) return { ok: false, error: "No active item to mark sold." };
    setMarkSoldVariantBusy(true);
    setToast(null);
    try {
      const res = await manualAssignLiveItemVariant(roomId, itemId, args.variantId, {
        username: args.username,
        priceUsd: args.priceUsd,
        settlementMethod: args.settlementMethod,
        zeroReason: args.zeroReason,
        note: args.note,
      });
      if (!res.ok) {
        // Report the failure back to the form (via the return value) instead of only toasting it,
        // so the caller can keep the form open with what the host typed rather than discarding it.
        const error = res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error;
        return { ok: false, error };
      }
      await load();
      router.refresh();
      setToast(`Marked sold to @${res.data.buyerUsername} for ${res.data.totalUsd.toLocaleString("en-US", { style: "currency", currency: "USD" })}.`);
      return { ok: true };
    } finally {
      setMarkSoldVariantBusy(false);
    }
  };

  const handleChangeVariantBuyer = async (
    variantId: string,
    username: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    const itemId = variantSpotEditItem?.id;
    if (!itemId) return { ok: false, error: "No lot selected." };
    const res = await changeLiveVariantBuyer(roomId, itemId, variantId, username);
    if (!res.ok) return { ok: false, error: res.error };
    await load();
    router.refresh();
    setToast(`Buyer changed to @${res.data.buyerUsername}.`);
    return { ok: true };
  };

  const handleRetireVariant = async (variantId: string): Promise<{ ok: boolean; error?: string }> => {
    const itemId = variantSpotEditItem?.id;
    if (!itemId) return { ok: false, error: "No lot selected." };
    const res = await retireLiveItemVariant(roomId, itemId, variantId);
    if (!res.ok) return { ok: false, error: res.error };
    await load();
    router.refresh();
    const label = typeof res.data.label === "string" && res.data.label.trim() ? res.data.label.trim() : "Team";
    setToast(`${label} is unavailable. No sale was recorded.`);
    return { ok: true };
  };

  const handleRestoreVariant = async (variantId: string): Promise<{ ok: boolean; error?: string }> => {
    const itemId = variantSpotEditItem?.id;
    if (!itemId) return { ok: false, error: "No lot selected." };
    const res = await restoreLiveItemVariant(roomId, itemId, variantId);
    if (!res.ok) return { ok: false, error: res.error };
    await load();
    router.refresh();
    const label = typeof res.data.label === "string" && res.data.label.trim() ? res.data.label.trim() : "Team";
    setToast(`${label} is back on the board.`);
    return { ok: true };
  };

  const handlePinLiveVariant = async (variantId: string) => {
    const itemId = activeBoardRow?.item.id;
    const variants = activeBoardRow?.item.variants;
    if (!itemId || !variants?.length) return;
    setPinVariantBusy(true);
    setToast(null);
    try {
      // Tapping the already-pinned spot unpins it (back to the whole board).
      const nextPinned = nextHostPinnedVariantId(variants, variantId);
      const updates = buildExclusiveHostPinUpdates(variants, nextPinned);
      const res = await patchLiveItemVariants(roomId, itemId, updates);
      if (!res.ok) {
        setToast(res.issues.length ? `${res.error}\n\n${res.issues.join("\n")}` : res.error);
        return;
      }
      await load();
      router.refresh();
      setToast(nextPinned ? "Team open for buyers — they can claim or buy now." : "Unpinned — buyers see the whole board.");
    } finally {
      setPinVariantBusy(false);
    }
  };

  const commandCenterProps = {
    roomTitle: streamTitle,
    roomStatus: room.status,
    viewerCount,
    streamTimerDisplay,
    connectionLabel: realtimeConnectionStatus,
    connectionOk: realtimeConnectionStatus === "Connected",
    busy,
    overlayQueueRow,
    activeBoardRow,
    previewQueueRow,
    overlayDiffersFromActive,
    hostAuctionCountdownLabel,
    biddingWindowOpen: biddingWindowStillRunningHost,
    hostStartLiveAuctionEnabled,
    hostLiveItemAuctionBusy,
    hostPinLotEnabled,
    onPatchRoom: patchRoom,
    onStartAuction: () => void handleHostStartLiveItemAuction(),
    onEndAuction: handleHostEndAuction,
    onPinSelected: handleHostPinSelected,
    onNextItem: handleHostNextItem,
    queueTab: hostQueueTab,
    onQueueTab: setHostQueueTab,
    queueRows: data.queueItems,
    selectedQueueItemId,
    onSelectQueueItem: handleSelectQueueItem,
    onPostItem: handleHostPostItem,
    onSkipItem: (id: string) => void patchItem(id, "skipped"),
    onDeleteItem: (id: string) => void deleteQueueItem(id),
    onEditItem: (id: string) => handleOpenQueueItemEditor(id),
    onAddAuction: () => {
      setVaultCommandOpen(false);
      setQueueAddModal("auction");
    },
    onAddGiveaway: () => {
      setVaultCommandOpen(false);
      setQueueAddModal(addModalModeForTab(hostQueueTab));
    },
    giveaways: data.giveaways ?? [],
    onGiveawayOpenEntries: (id: string) => void runGiveawayAction(id, "open_entries"),
    onGiveawayCloseEntries: (id: string) => void runGiveawayAction(id, "close_entries"),
    onGiveawayDraw: (id: string) => void runGiveawayAction(id, "draw"),
    onGiveawayCancel: (id: string) => void runGiveawayAction(id, "cancel"),
    onGiveawayDelete: (id: string) => void handleDeleteGiveaway(id),
    onGiveawayTimerExpired: () => void load(),
    onGoLive: handleGoLive,
    onToggleTeamBoard: isBreak ? toggleHostTeamBoardPanel : undefined,
    teamBoardPanelOpen: isBreak ? hostTeamBoardOpen : false,
    onOpenObs: () => {
      setVaultCommandOpen(false);
      setObsSetupModalOpen(true);
    },
    onOpenNotes: () => {
      setVaultCommandOpen(false);
      setShowNotesModalOpen(true);
    },
    hasNotes: Boolean(data.room.showNotes?.trim()),
    onCopyPublic: () => void copyPublic(),
    recentSales: data.recentSales ?? [],
    feeTier: data.feeTier ?? null,
    sellerSummary: data.sellerSummary ?? null,
    sellerSummaryLoading: !data.sellerSummary && !sellerSummaryRefreshError,
    sellerSummaryRefreshError,
    vaultMode,
    onVaultModeChange: setVaultMode,
    roomEnergyScore: roomEnergy.score,
    roomEnergyLevel: roomEnergy.level,
    roomGovernance: {
      slowModeSeconds: hostModeration.slowModeSeconds,
      moderators: hostModeration.moderators,
      modQueue: hostModeration.modQueue,
      busy: modBusy,
      error: modError,
      onSetSlowMode: (seconds: number) => void runHostModeration("slow_mode", { metadata: { seconds } }),
      onAssignModerator: (userId: string) => void assignHostModerator(userId),
      onRevokeModerator: (userId: string) => void revokeHostModerator(userId),
    },
    onOpenQueueDrawer: () => setQueueDrawerOpen((v) => !v),
    queueDrawerOpen,
    uiDimmed: false,
    liveRoomId: roomId,
  };

  const hostDesktopItemOverlay = (
    <VaultPinnedLot
      variant="desktop"
      embedded
      roomId={roomId}
      vaultMode={vaultMode}
      overlayQueueRow={overlayQueueRow}
      activeBoardRow={activeBoardRow}
      previewQueueRow={previewQueueRow}
      roomStatusLive={room.status === "live"}
      viewerCount={viewerCount}
      hostAuctionCountdownLabel={hostAuctionCountdownLabel}
      biddingWindowOpen={biddingWindowStillRunningHost}
      hostAuctionDurationSec={hostAuctionDurationSec}
      onHostAuctionDurationSec={setHostAuctionDurationSec}
      hostClutchTimeEnabled={hostClutchTimeEnabled}
      onToggleClutch={() => setHostClutchTimeEnabled((v) => !v)}
      hostStartLiveAuctionEnabled={hostStartLiveAuctionEnabled}
      hostLiveItemAuctionBusy={hostLiveItemAuctionBusy}
      hostPinLotEnabled={hostPinLotEnabled}
      onStartAuction={() => void handleHostStartLiveItemAuction()}
      onBeginTeamBreak={isBreak ? () => void handleBeginTeamBreak() : undefined}
      teamBreakBusy={teamBreakBusy}
      onEndAuction={handleHostEndAuction}
      onNextItem={handleHostNextItem}
      onPinSelected={handleHostPinSelected}
      hostBusy={busy}
      hostClockSkewMs={hostClockSkewMs}
      energyLevel={roomEnergy.level}
      motionBurst={stageMotionBurst}
      lotTransitionPhase={lotTransitionPhase}
      hostCommerceMinimized={hostCommerceMinimized}
      onToggleHostCommerceMinimized={toggleHostCommerceMinimized}
      onEditVariantSpots={variantSpotEditItem ? handleOpenVariantSpotEditor : undefined}
    />
  );

  const hostMobileItemOverlay = (
    <VaultPinnedLot
      variant="mobile"
      vaultMode={vaultMode}
      overlayQueueRow={overlayQueueRow}
      activeBoardRow={activeBoardRow}
      previewQueueRow={previewQueueRow}
      roomStatusLive={room.status === "live"}
      viewerCount={viewerCount}
      hostAuctionCountdownLabel={hostAuctionCountdownLabel}
      biddingWindowOpen={biddingWindowStillRunningHost}
      hostAuctionDurationSec={hostAuctionDurationSec}
      onHostAuctionDurationSec={setHostAuctionDurationSec}
      hostClutchTimeEnabled={hostClutchTimeEnabled}
      onToggleClutch={() => setHostClutchTimeEnabled((v) => !v)}
      hostStartLiveAuctionEnabled={hostStartLiveAuctionEnabled}
      hostLiveItemAuctionBusy={hostLiveItemAuctionBusy}
      hostPinLotEnabled={hostPinLotEnabled}
      onStartAuction={() => void handleHostStartLiveItemAuction()}
      onPinSelected={handleHostPinSelected}
      hostClockSkewMs={hostClockSkewMs}
      hostCommerceMinimized={hostCommerceMinimized}
      onToggleHostCommerceMinimized={toggleHostCommerceMinimized}
      onEditVariantSpots={variantSpotEditItem ? handleOpenVariantSpotEditor : undefined}
    />
  );

  // Deliberately NOT a Pause/Stop/Energy pill anymore. This used to render its own
  // <VaultBroadcastControl> + <LiveRoomEnergyMeter> as an overlay on top of the video - directly
  // duplicating the real Pause/Stop/Go-Live controls already in SellerConsoleActionBar (top of
  // the page, both desktop and mobile layouts) and the energy meter already in
  // SellerConsoleStatsPanel below the stage. Two live "Stop" buttons controlling the same
  // broadcast, floating in different places, is a real usability hazard during a live show - one
  // control surface for those is enough. Kept only the "Vault controls" entry point into the
  // mobile command-center sheet, which isn't shown anywhere else.
  const vaultControlsPill = (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => setVaultCommandOpen(true)}
        className="inline-flex max-w-[9rem] items-center gap-1 rounded-full border border-amber-400/30 bg-gradient-to-r from-amber-500/15 to-yellow-500/10 px-2 py-[3px] text-[8px] font-black uppercase tracking-[0.12em] text-amber-50 shadow-[0_0_22px_-10px_rgba(245,158,11,0.55)] backdrop-blur-md max-[360px]:max-w-[7.5rem] max-[360px]:gap-0.5 max-[360px]:px-1.5 max-[360px]:text-[7px] max-[360px]:tracking-[0.08em] min-[1024px]:hidden"
      >
        <span className="inline-flex size-1.5 shrink-0 rounded-full bg-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.9)] motion-safe:animate-pulse" aria-hidden />
        <span className="truncate">Vault controls</span>
      </button>
    </div>
  );

  const hostLiveChatPanel = (
    <VaultHostLiveChatPanel
      liveRoomId={roomId}
      hostUserId={room.sellerId}
      messages={hostVisibleMessages}
      systemMsg={systemMsg}
      onSystemMsgChange={setSystemMsg}
      onSendSystem={() => void sendSystem()}
      busy={busy}
      viewerCount={viewerCount}
      onMessagesRefresh={() => void mergeHostMessagesFromApi()}
      onMessagesChange={(next) => {
        setData((prev) => {
          if (!prev) return prev;
          const messages = typeof next === "function" ? next(prev.messages) : next;
          return { ...prev, messages };
        });
      }}
      variant="sidebar"
      uiDimmed={false}
    />
  );

  const hostLiveChatPanelMobile = (
    <VaultHostLiveChatPanel
      liveRoomId={roomId}
      hostUserId={room.sellerId}
      messages={hostVisibleMessages}
      systemMsg={systemMsg}
      onSystemMsgChange={setSystemMsg}
      onSendSystem={() => void sendSystem()}
      busy={busy}
      onMessagesRefresh={() => void mergeHostMessagesFromApi()}
      onMessagesChange={(next) => {
        setData((prev) => {
          if (!prev) return prev;
          const messages = typeof next === "function" ? next(prev.messages) : next;
          return { ...prev, messages };
        });
      }}
      variant="overlay"
    />
  );

  const hostMobileChatOverlay = (
    <ExpandableLiveChatOverlay>
      {hostLiveChatPanelMobile}
    </ExpandableLiveChatOverlay>
  );

  const hostStageProps = {
    layout: "fillHeight" as const,
    overlayMessage: stageOverlayMessage,
    viewers: viewerCount,
    hostName: `@${hostUsername}`,
    streamTitle,
    isLive: roomStatusKey === "live",
    roomStatus: room.status as LiveRoomStatus,
    liveRoomId: roomId,
    /** Host is always signed in — enable Stage WebRTC so companion PC isn't stuck on laggy HLS. */
    viewerAuthenticated: true,
    streamPlaybackRefreshNonce,
    scheduledStartAt: room.scheduledStartAt ?? null,
    thumbnailUrl: room.thumbnailUrl ?? null,
    hostSellerId: room.sellerId,
    onBack: () => router.push("/seller/live"),
    actionOverlay: null,
    mobileActionOverlay: activeBoardRow ? hostMobileItemOverlay : null,
    compactActionOverlay: false,
    cinematicActionOverlay: false,
    // Desktop auction timer/controls sit under the video (not over the feed).
    centeredActionOverlay: false,
    ambientBleed: true,
    stageEnergyScore: roomEnergy.score,
    vaultMode,
    vaultEnergyLevel: roomEnergy.level,
    uiDimmed: false,
    stageOverlay: (
      <>
        <LiveLotTransitionBanner
          phase={lotTransitionPhase}
          winnerUsername={lotTransitionWinner}
          soldAmount={lotTransitionAmount}
          nextItemTitle={lotTransitionNextTitle}
        />
        <HostVariantCommerceStage
          activeBoardRow={activeBoardRow}
          busy={busy}
          commerceMinimized={hostCommerceMinimized}
          onToggleCommerceMinimized={toggleHostCommerceMinimized}
          onAddSupplemental={() => setSupplementalModalOpen(true)}
          onRepeatSupplemental={repeatSupplementalLabel ? handleRepeatSupplemental : undefined}
          repeatSupplementalLabel={repeatSupplementalLabel}
          onEditSpots={variantSpotEditItem ? handleOpenVariantSpotEditor : undefined}
          onPinVariant={handlePinLiveVariant}
          pinVariantBusy={pinVariantBusy}
          liveRoomId={roomId}
          onMarkSold={handleMarkSoldLiveVariant}
          markSoldBusy={markSoldVariantBusy}
        />
      </>
    ),
    chatOverlay: hostMobileChatOverlay,
    chatOverlayClassName: "min-[1024px]:hidden",
    stageEdgeRail: (
      <VaultHostStageEdgeRail
        roomId={roomId}
        disabled={busy}
        muted={streamPreviewMuted}
        onToggleMute={toggleStreamPreviewMute}
        onShare={() => void handleShareRoom()}
        onOpenCommandCenter={() => setVaultCommandOpen(true)}
        onOpenObs={() => setObsSetupModalOpen(true)}
        onOpenNotes={() => setShowNotesModalOpen(true)}
      />
    ),
    sellerHostRail: (
      <VaultHostRightRail
        roomId={roomId}
        onOpenCommandCenter={() => setVaultCommandOpen(true)}
        onOpenLineup={() => setHostLineupOpen((open) => !open)}
        lineupCount={lineupCount}
        onOpenObs={() => setObsSetupModalOpen(true)}
        onOpenNotes={() => setShowNotesModalOpen(true)}
        hasNotes={Boolean(data.room.showNotes?.trim())}
        disabled={busy}
      />
    ),
    hostRailClassName: "min-[1024px]:hidden",
    topChromeTrailing: vaultControlsPill,
    // Restores the host's way into the team board (Pick Your Team / division breaks) -- the
    // panel and its open/close state (hostTeamBoardOpen, TeamBoardHostPanel below) were still
    // fully wired, but nothing rendered the button that reaches them. LiveVideoStage has a
    // purpose-built slot for exactly this ("Shown below the Live / audience row ... e.g. host
    // team board control"); it just wasn't being passed.
    stageBelowAudience: isBreak ? (
      <TeamBoardChromeButton
        league={teamBoardData?.state.league ?? "nba"}
        tileCount={teamBoardData?.teams.length}
        boardVisible={hostTeamBoardOpen}
        disabled={!teamBoardData?.teams.length}
        onPress={toggleHostTeamBoardPanel}
      />
    ) : undefined,
  };

  const hostStagePropsMobile = {
    ...hostStageProps,
    layout: "fillHeight" as const,
    stageEdgeRail: undefined,
    compactActionOverlay: false,
    centeredActionOverlay: true,
    actionOverlay: activeBoardRow ? hostDesktopItemOverlay : null,
    mobileActionOverlay: activeBoardRow ? hostMobileItemOverlay : null,
  };

  // Small corner tile: same stream, none of the overlays/chrome (those return when expanded).
  const dashboardCompactStageProps = {
    ...hostStageProps,
    stageOverlay: null,
    stageEdgeRail: undefined,
    stageBelowAudience: undefined,
    topChromeTrailing: undefined,
    sellerHostRail: undefined,
    chatOverlay: undefined,
    actionOverlay: null,
    mobileActionOverlay: null,
    ambientBleed: false,
    onBack: undefined,
  };
  const dashboardExpandedStageProps = {
    ...hostStageProps,
    stageEdgeRail: undefined,
    stageBelowAudience: undefined,
    actionOverlay: null,
    mobileActionOverlay: null,
    chatOverlay: undefined,
  };

  const dashboardLayoutNode = (
    <HostDashboardLayout
      actionBar={
        <SellerConsoleActionBar
          onShare={() => void handleShareRoom()}
          onAddItem={() => setQueueAddModal("auction")}
          onObs={() => setObsSetupModalOpen(true)}
          goLiveSetupHidden={goLiveSetupEligible && goLiveSetupDismissed}
          onOpenGoLiveSetup={() => setGoLiveSetupDismissed(false)}
          broadcastPhase={webcamBroadcast.phase}
          roomLive={room.status === "live"}
          companionMode={hostCompanionMode}
          onGoLive={handleGoLive}
          onStopStream={handleStopStream}
          onPauseStream={handlePauseStream}
          onResumeStream={handleResumeStream}
          streamTimerDisplay={streamTimerDisplay}
          viewerCount={viewerCount}
          liteMode={webcamBroadcast.liteMode}
          onToggleLiteMode={webcamBroadcast.setLiteMode}
          micMuted={webcamBroadcast.micMuted}
          onToggleMic={webcamBroadcast.setMicMuted}
        />
      }
      kpis={
        <HostDashboardKpis
          summary={data.sellerSummary ?? null}
          loading={!data.sellerSummary && !sellerSummaryRefreshError}
          refreshError={sellerSummaryRefreshError}
          viewerCount={viewerCount}
          streamTimerDisplay={streamTimerDisplay}
          connectionLabel={realtimeConnectionStatus}
          connectionOk={realtimeConnectionStatus === "Connected"}
          roomEnergyScore={roomEnergy.score}
          roomEnergyLevel={roomEnergy.level}
          onOrdersClick={() => setOrdersModalOpen(true)}
        />
      }
      renderVideo={(expanded) => (
        <>
          <LiveVideoStage {...(expanded ? dashboardExpandedStageProps : dashboardCompactStageProps)} />

        </>
      )}
      videoTools={
        <>
          <button
            type="button"
            onClick={toggleStreamPreviewMute}
            aria-label={streamPreviewMuted ? "Unmute preview" : "Mute preview"}
            title={streamPreviewMuted ? "Unmute preview" : "Mute preview"}
            className="inline-flex h-7 items-center justify-center rounded-lg border border-white/20 bg-black/70 px-2 text-[10px] font-bold uppercase tracking-wide text-zinc-100 backdrop-blur hover:bg-white/10"
          >
            {streamPreviewMuted ? "Muted" : "Sound"}
          </button>
          <button
            type="button"
            onClick={() => setShowNotesModalOpen(true)}
            className="inline-flex h-7 items-center justify-center rounded-lg border border-white/20 bg-black/70 px-2 text-[10px] font-bold uppercase tracking-wide text-zinc-100 backdrop-blur hover:bg-white/10"
          >
            Notes
          </button>
        </>
      }
      chat={hostLiveChatPanel}
      nowSelling={hostDesktopItemOverlay}
      centerActions={
        <>
          {isBreak ? (
            <TeamBoardChromeButton
              league={teamBoardData?.state.league ?? "nba"}
              tileCount={teamBoardData?.teams.length}
              boardVisible={hostTeamBoardOpen}
              disabled={!teamBoardData?.teams.length}
              onPress={toggleHostTeamBoardPanel}
            />
          ) : null}
          <button
            type="button"
            onClick={() => setMoveSpotsOpen(true)}
            disabled={room.status === "ended"}
            title="Bring sold spots over from a show that already ended"
            className="inline-flex h-7 items-center justify-center rounded-lg border border-white/20 bg-black/70 px-2 text-[10px] font-bold uppercase tracking-wide text-zinc-100 backdrop-blur hover:bg-white/10 disabled:opacity-40"
          >
            Move sold spots
          </button>
        </>
      }
      teamBoard={
        hostTeamBoardOpen ? (
          <TeamBoardHostPanel
            league={teamBoardData?.state.league ?? "nba"}
            tileCount={teamBoardData?.teams.length}
            collapsed={hostTeamBoardCollapsed}
            disabled={teamBoardBusy || room.status === "ended"}
            onToggleCollapsed={minimizeHostTeamBoardPanel}
            onExpandCollapsed={expandHostTeamBoardPanel}
            onClose={closeHostTeamBoardPanel}
          >
            {hostTeamBoardPanelBody}
          </TeamBoardHostPanel>
        ) : undefined
      }
      overlays={
        <SellerGoLiveSetupPanel
            visible={goLiveSetupEligible && !goLiveSetupDismissed}
            phase={webcamBroadcast.phase}
            error={webcamBroadcast.previewError ?? webcamBroadcast.error}
            previewStream={webcamBroadcast.previewStream}
            devices={webcamBroadcast.devices}
            selectedVideoDeviceId={webcamBroadcast.selectedVideoDeviceId}
            selectedAudioDeviceId={webcamBroadcast.selectedAudioDeviceId}
            onVideoDevice={handlePreviewVideoDevice}
            onAudioDevice={handlePreviewAudioDevice}
            liteMode={webcamBroadcast.liteMode}
            onToggleLiteMode={webcamBroadcast.setLiteMode}
            verticalMode={webcamBroadcast.verticalMode}
            verticalActive={webcamBroadcast.verticalActive}
            onToggleVerticalMode={webcamBroadcast.setVerticalMode}
            onObs={() => setObsSetupModalOpen(true)}
            onGoLive={handleGoLive}
            onClose={() => setGoLiveSetupDismissed(true)}
            busy={busy}
          />
      }
      lineup={hostInventoryRail}
      tiles={
        <>
          <HostRecentSalesTile rows={data.recentSales ?? []} maxRows={5} liveRoomId={roomId} onFeePaid={() => void load()} />
          <LiveShowFeeTierTile tier={data.feeTier ?? null} summary={data.sellerSummary ?? null} />
          <LiveShowShippingPanel liveRoomId={roomId} compact />
        </>
      }
      moderation={<LiveHostRoomGovernance {...commandCenterProps.roomGovernance} liveRoomId={roomId} />}
    />
  );

  const hostPaymentFailures = data?.sellerUnresolvedPaymentFailures ?? [];

  return (
    <div
      className={`fixed inset-x-0 bottom-0 top-[var(--site-header-offset)] z-40 flex min-h-0 flex-col overflow-y-auto overflow-x-hidden overscroll-y-contain bg-black text-sm leading-normal text-zinc-100 ${vaultModeRootClass(vaultMode)}`}
      data-seller-host-console
    >
      <SellerLiveTermsGate />
      {hostPaymentFailures.length > 0 ? (
        <div className="pointer-events-none fixed left-1/2 top-[calc(var(--site-header-offset)+0.5rem)] z-[70] w-[min(92vw,28rem)] -translate-x-1/2 px-2">
          <div className="pointer-events-auto rounded-2xl border border-rose-500/35 bg-rose-950/70 px-3 py-2 text-[11px] leading-snug text-rose-50 shadow-lg backdrop-blur-xl ring-1 ring-rose-400/25">
            <p className="font-bold uppercase tracking-wide text-rose-200">Payment failed — commerce blocked</p>
            {hostPaymentFailures.slice(0, 3).map((f) => (
              <div key={f.id} className="mt-1.5 flex items-start justify-between gap-2">
                <p className="min-w-0 flex-1">
                  @{f.buyerUsername?.replace(/^@/, "") ?? "buyer"} · {fmtHostSpotUsd(f.amountUsd)}
                  {f.itemTitle ? ` · ${f.itemTitle}` : ""}
                </p>
                <button
                  type="button"
                  className="shrink-0 rounded-lg border border-rose-300/35 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-100 hover:bg-rose-500/25"
                  onClick={() => void cancelHostPaymentRetry(f.id)}
                >
                  Cancel retry
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {(toast || hostNotice || refreshWarning) ? (
        <div className={`pointer-events-none fixed left-1/2 ${hostPaymentFailures.length > 0 ? "top-[calc(var(--site-header-offset)+5.5rem)]" : "top-[calc(var(--site-header-offset)+0.5rem)]"} z-[62] w-[min(92vw,26rem)] -translate-x-1/2 px-2`}>
          <div className="pointer-events-auto space-y-2">
            {refreshWarning ? (
              <p
                role="status"
                className="break-words rounded-2xl border border-rose-500/30 bg-rose-950/50 px-3 py-2 text-[11px] leading-snug text-rose-50 shadow-[0_16px_50px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl whitespace-pre-wrap ring-1 ring-rose-400/20"
              >
                {refreshWarning}
              </p>
            ) : null}
            {toast ? (
              <p
                role="alert"
                className="break-words rounded-2xl border border-amber-500/25 bg-amber-950/55 px-3 py-2 text-[11px] leading-snug text-amber-50 shadow-[0_16px_50px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl whitespace-pre-wrap ring-1 ring-amber-400/20"
              >
                {toast}
              </p>
            ) : hostNotice ? (
              <p
                role="status"
                className="rounded-2xl border border-emerald-500/25 bg-emerald-950/45 px-3 py-2 text-[11px] leading-snug text-emerald-50 shadow-[0_16px_50px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl ring-1 ring-emerald-400/20"
              >
                {hostNotice}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {webcamBroadcast.error && !hostCompanionMode && webcamBroadcast.phase === "idle" ? (
        <div className="pointer-events-none fixed left-1/2 top-[calc(var(--site-header-offset)+0.5rem)] z-[63] w-[min(92vw,30rem)] -translate-x-1/2 px-2">
          <div className="pointer-events-auto rounded-2xl border border-rose-500/35 bg-rose-950/75 px-3 py-2.5 text-[12px] leading-snug text-rose-50 shadow-[0_16px_50px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl ring-1 ring-rose-400/25">
            <p className="font-bold uppercase tracking-wide text-rose-200">Stream didn’t start</p>
            <p className="mt-1">{webcamBroadcast.error}</p>
            <button
              type="button"
              onClick={() => void webcamBroadcast.start()}
              className="mt-2 inline-flex min-h-9 items-center rounded-lg border border-rose-300/40 bg-rose-500/15 px-3 text-xs font-bold text-rose-50 hover:bg-rose-500/25"
            >
              Retry Start Stream
            </button>
          </div>
        </div>
      ) : null}

      {/* First screen: stage fills the fixed console; root overflow-y-auto scrolls to content below. */}
      <div className="relative flex h-full min-h-full w-full shrink-0 flex-col p-1 sm:p-1.5 min-[1024px]:p-0">
        {/* Desktop dashboard (Studio) layout — the default. ?layout=legacy mounts the legacy desktop block below instead. */}
        {dashboardLayout ? (
          <div className="relative hidden min-h-0 flex-1 flex-col overflow-hidden min-[1024px]:flex">{dashboardLayoutNode}</div>
        ) : (
        /* Desktop — chat | stage + auction timer | shop queue */
        <div className="relative hidden min-h-0 flex-1 flex-col overflow-hidden min-[1024px]:flex">
          <SellerConsoleActionBar
            onShare={() => void handleShareRoom()}
            onAddItem={() => setQueueAddModal("auction")}
            onObs={() => setObsSetupModalOpen(true)}
            goLiveSetupHidden={goLiveSetupEligible && goLiveSetupDismissed}
            onOpenGoLiveSetup={() => setGoLiveSetupDismissed(false)}
            broadcastPhase={webcamBroadcast.phase}
            roomLive={room.status === "live"}
            companionMode={hostCompanionMode}
            onGoLive={handleGoLive}
            onStopStream={handleStopStream}
            onPauseStream={handlePauseStream}
            onResumeStream={handleResumeStream}
            streamTimerDisplay={streamTimerDisplay}
            viewerCount={viewerCount}
            liteMode={webcamBroadcast.liteMode}
            onToggleLiteMode={webcamBroadcast.setLiteMode}
          micMuted={webcamBroadcast.micMuted}
          onToggleMic={webcamBroadcast.setMicMuted}
          />
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(280px,22vw)_minmax(0,1fr)_minmax(300px,24vw)]">
            <aside className="flex min-h-0 flex-col overflow-hidden border-r border-white/[0.08] bg-zinc-950/95">
              {hostLiveChatPanel}
            </aside>

            <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-black">
              <div className="relative min-h-0 flex-1">
                <LiveVideoStage {...hostStageProps} />
                <SellerGoLiveSetupPanel
                  visible={goLiveSetupEligible && !goLiveSetupDismissed}
                  phase={webcamBroadcast.phase}
                  error={webcamBroadcast.previewError ?? webcamBroadcast.error}
                  previewStream={webcamBroadcast.previewStream}
                  devices={webcamBroadcast.devices}
                  selectedVideoDeviceId={webcamBroadcast.selectedVideoDeviceId}
                  selectedAudioDeviceId={webcamBroadcast.selectedAudioDeviceId}
                  onVideoDevice={handlePreviewVideoDevice}
                  onAudioDevice={handlePreviewAudioDevice}
                  liteMode={webcamBroadcast.liteMode}
                  onToggleLiteMode={webcamBroadcast.setLiteMode}
                  verticalMode={webcamBroadcast.verticalMode}
                  verticalActive={webcamBroadcast.verticalActive}
                  onToggleVerticalMode={webcamBroadcast.setVerticalMode}
                  onObs={() => setObsSetupModalOpen(true)}
                  onGoLive={handleGoLive}
                  onClose={() => setGoLiveSetupDismissed(true)}
                  busy={busy}
                />
              </div>
              <div className="shrink-0 border-t border-amber-400/15 bg-zinc-950/95 px-2 py-2">
                {hostDesktopItemOverlay}
              </div>
            </div>

            <aside className="flex min-h-0 flex-col overflow-hidden border-l border-white/[0.08] bg-zinc-950/95">
              {/* Fill only to the bottom of the video (spacer mirrors the timer strip under the stage). */}
              <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                {hostInventoryRail}
                {hostTeamBoardOpen ? (
                  <div className="shrink-0 border-t border-white/[0.08] p-2">
                    <TeamBoardHostPanel
                      league={teamBoardData?.state.league ?? "nba"}
                      tileCount={teamBoardData?.teams.length}
                      collapsed={hostTeamBoardCollapsed}
                      disabled={teamBoardBusy || room.status === "ended"}
                      onToggleCollapsed={minimizeHostTeamBoardPanel}
                      onExpandCollapsed={expandHostTeamBoardPanel}
                      onClose={closeHostTeamBoardPanel}
                    >
                      {hostTeamBoardPanelBody}
                    </TeamBoardHostPanel>
                  </div>
                ) : null}
              </div>
              <div
                className="pointer-events-none invisible shrink-0 select-none border-t border-transparent px-2 py-2"
                aria-hidden
              >
                {hostDesktopItemOverlay}
              </div>
            </aside>
          </div>
        </div>
        )}

        {/* Mobile / tablet — stage + floating controls */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-zinc-950/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] min-[1024px]:hidden">
          <SellerConsoleActionBar
            onShare={() => void handleShareRoom()}
            onAddItem={() => setQueueAddModal("auction")}
            onOpenLineup={() => setHostLineupOpen((open) => !open)}
            lineupCount={lineupCount}
            lineupActive={hostLineupOpen}
            onObs={() => setObsSetupModalOpen(true)}
            goLiveSetupHidden={goLiveSetupEligible && goLiveSetupDismissed}
            onOpenGoLiveSetup={() => setGoLiveSetupDismissed(false)}
            broadcastPhase={webcamBroadcast.phase}
            roomLive={room.status === "live"}
            companionMode={hostCompanionMode}
            onGoLive={handleGoLive}
            onStopStream={handleStopStream}
            onPauseStream={handlePauseStream}
            onResumeStream={handleResumeStream}
            streamTimerDisplay={streamTimerDisplay}
            viewerCount={viewerCount}
            liteMode={webcamBroadcast.liteMode}
            onToggleLiteMode={webcamBroadcast.setLiteMode}
          micMuted={webcamBroadcast.micMuted}
          onToggleMic={webcamBroadcast.setMicMuted}
          />
          <VaultHostAnnouncements variant="mobileOverlay" />
          <div className="relative min-h-0 flex-1">
            <LiveVideoStage {...hostStagePropsMobile} />
            <SellerGoLiveSetupPanel
              visible={goLiveSetupEligible && !goLiveSetupDismissed}
              phase={webcamBroadcast.phase}
              error={webcamBroadcast.previewError ?? webcamBroadcast.error}
              previewStream={webcamBroadcast.previewStream}
              devices={webcamBroadcast.devices}
              selectedVideoDeviceId={webcamBroadcast.selectedVideoDeviceId}
              selectedAudioDeviceId={webcamBroadcast.selectedAudioDeviceId}
              onVideoDevice={handlePreviewVideoDevice}
              onAudioDevice={handlePreviewAudioDevice}
              liteMode={webcamBroadcast.liteMode}
              onToggleLiteMode={webcamBroadcast.setLiteMode}
              verticalMode={webcamBroadcast.verticalMode}
              verticalActive={webcamBroadcast.verticalActive}
              onToggleVerticalMode={webcamBroadcast.setVerticalMode}
              onObs={() => setObsSetupModalOpen(true)}
              onGoLive={handleGoLive}
              onClose={() => setGoLiveSetupDismissed(true)}
              busy={busy}
            />
          </div>
        </div>
      </div>

      {/* Show sales + quick stats under the stage — fixed tile heights; list scrolls inside. */}
      <section
        data-host-console-below
        className={`relative z-[1] w-full shrink-0 border-t border-white/[0.08] bg-zinc-950 px-3 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] min-[1024px]:px-5 ${dashboardLayout ? "min-[1024px]:hidden" : ""}`}
      >
        <div className="mx-auto grid max-w-6xl items-start gap-3 min-[800px]:grid-cols-[minmax(11rem,15rem)_minmax(0,1fr)_minmax(12rem,16rem)]">
          <LiveShowSalesTile
            summary={data.sellerSummary ?? null}
            loading={!data.sellerSummary && !sellerSummaryRefreshError}
            refreshError={sellerSummaryRefreshError}
          />
          <HostRecentSalesTile rows={data.recentSales ?? []} maxRows={8} liveRoomId={roomId} onFeePaid={() => void load()} />
          <div className="hidden min-[1024px]:block">
            <SellerConsoleStatsPanel
              viewerCount={viewerCount}
              streamTimerDisplay={streamTimerDisplay}
              connectionLabel={realtimeConnectionStatus}
              connectionOk={realtimeConnectionStatus === "Connected"}
              roomEnergyScore={roomEnergy.score}
              roomEnergyLevel={roomEnergy.level}
              recentSales={data.recentSales ?? []}
              feeTier={data.feeTier ?? null}
              sellerSummary={data.sellerSummary ?? null}
              sellerSummaryLoading={!data.sellerSummary && !sellerSummaryRefreshError}
              sellerSummaryRefreshError={sellerSummaryRefreshError}
            />
          </div>
        </div>
      </section>

      {hostLineupOpen ? (
        <div
          role="dialog"
          aria-label="Lineup"
          className="fixed inset-x-0 bottom-0 z-[67] flex max-h-[min(78dvh,42rem)] flex-col border-t border-violet-400/20 bg-zinc-950/98 shadow-[0_-16px_48px_-16px_rgba(0,0,0,0.9)] min-[1024px]:hidden"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-3 py-2.5">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200/90">Lineup</p>
              <p className="text-[11px] text-zinc-400">{lineupCount} lot{lineupCount === 1 ? "" : "s"} · tap Pin to go on block</p>
            </div>
            <button
              type="button"
              aria-label="Close lineup"
              className="rounded-lg border border-white/12 px-3 py-1.5 text-[10px] font-bold text-zinc-300 hover:bg-white/[0.06]"
              onClick={() => setHostLineupOpen(false)}
            >
              Close
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {hostInventoryRail}
          </div>
        </div>
      ) : null}

      {hostTeamBoardOpen && !hostTeamBoardCollapsed ? (
        <div
          role="dialog"
          aria-label="Team board"
          className="fixed inset-x-0 bottom-0 z-[66] flex max-h-[50dvh] flex-col border-t border-white/10 bg-zinc-950/98 shadow-[0_-12px_40px_-16px_rgba(0,0,0,0.85)] min-[1024px]:hidden"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-3 py-2">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-gold-bright/90">Team board</p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Minimize team board"
                className="rounded-lg border border-white/12 px-2.5 py-1 text-[10px] font-bold text-zinc-300"
                onClick={minimizeHostTeamBoardPanel}
              >
                Minimize
              </button>
              <button
                type="button"
                aria-label="Close team board"
                className="rounded-lg border border-white/12 px-2.5 py-1 text-[10px] font-bold text-zinc-300"
                onClick={closeHostTeamBoardPanel}
              >
                Close
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-auto px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
            {hostTeamBoardPanelBody}
          </div>
        </div>
      ) : null}

      {vaultCommandOpen ? (
        <div className="fixed inset-0 z-[65] min-[1024px]:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setVaultCommandOpen(false)} aria-hidden />
          <div className="absolute inset-x-0 bottom-0 top-[var(--site-header-offset)] overflow-hidden rounded-t-2xl border border-white/10 shadow-2xl">
            <LiveSellerCommandCenter
              {...commandCenterProps}
              variant="overlay"
              onClose={() => setVaultCommandOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <LiveAuctionSoldCelebration
        celebration={soldCelebration}
        onDone={() => setSoldCelebration(null)}
        viewerRole="seller"
      />
      <LiveSpotTakenCelebration celebration={spotCelebration} onDone={() => setSpotCelebration(null)} />
      <VaultRevealOverlay
        spin={vaultRevealSpin}
        onDismiss={() => setVaultRevealSpin(null)}
        viewerUsername={
          session?.user?.username?.trim() ||
          session?.user?.name?.trim() ||
          session?.user?.email?.split("@")[0]?.trim() ||
          null
        }
        viewerUserId={session?.user?.id ?? null}
      />

      {obsSetupModalOpen ? (
        <div
          role="dialog"
          aria-modal
          aria-label="OBS stream setup"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          onClick={() => setObsSetupModalOpen(false)}
        >
          <div
            className="max-h-[min(92dvh,900px)] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-950 p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => setObsSetupModalOpen(false)}
                className="rounded-lg border border-white/12 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/[0.06]"
              >
                Close
              </button>
            </div>
            <HostStreamSetupCard roomId={roomId} compact realtimeRefreshNonce={hostStreamCardRefreshNonce} />
          </div>
        </div>
      ) : null}

      <HostOrdersModal open={ordersModalOpen} onClose={() => setOrdersModalOpen(false)} roomId={roomId} />

      <HostSurpriseDecisionPrompt
        liveRoomId={roomId}
        decisions={data.surpriseDecisions ?? []}
        onChanged={() => void load()}
      />

      <HostMoveSoldSpotsModal
        open={moveSpotsOpen}
        onClose={() => setMoveSpotsOpen(false)}
        roomId={roomId}
        onMoved={({ items, sourceTitle }) => {
          setToast(`Moved ${items} lot${items === 1 ? "" : "s"}${sourceTitle ? ` from “${sourceTitle}”` : ""} into this show.`);
          void load();
        }}
      />

      <HostShowNotesModal
        open={showNotesModalOpen}
        onClose={() => setShowNotesModalOpen(false)}
        roomId={roomId}
        initialNotes={data.room.showNotes ?? ""}
        onSaved={(notes) => setData((prev) => (prev ? { ...prev, room: { ...prev.room, showNotes: notes } } : prev))}
      />

      {activeBoardRow && isVariantSalesFormat(activeBoardRow.item.salesFormat) ? (
        <HostAddSupplementalModal
          open={supplementalModalOpen}
          onClose={() => setSupplementalModalOpen(false)}
          roomId={roomId}
          parentItem={activeBoardRow.item}
          busy={busy}
          onSubmit={handleAppendSupplemental}
        />
      ) : null}

      {/* Sweet 16 Break: Randomize order -> Start draft. The panel renders nothing unless the active
          lot is a Sweet 16 lot whose 16 teams have sold (sales closed). */}
      <LiveSweet16Draft
        liveRoomId={roomId}
        items={data.queueItems.map((q) => q.item)}
        isHost
        roomEnded={data.room.status === "ended"}
        onDraftComplete={() => void load()}
        refreshKey={sweet16Tick}
      />

      <HostEditBreakSpotsModal
        open={variantSpotEditOpen}
        item={variantSpotEditItem}
        busy={busy}
        onClose={() => setVariantSpotEditOpen(false)}
        onSave={(itemId, updates) => void handleSaveVariantSpots(itemId, updates)}
        onChangeBuyer={handleChangeVariantBuyer}
        onRetire={handleRetireVariant}
        onRestore={handleRestoreVariant}
      />

      {surpriseEditItemId ? (
        <HostEditSurpriseSetModal
          liveRoomId={roomId}
          itemId={surpriseEditItemId}
          onClose={() => setSurpriseEditItemId(null)}
          onSaved={() => {
            setToast("Surprise Set updated.");
            void load();
          }}
        />
      ) : null}

      <HostEditLotPricingModal
        open={lotPricingEditItemId != null}
        item={lotPricingEditItem}
        busy={busy}
        onClose={() => setLotPricingEditItemId(null)}
        onSave={(itemId, values, previousSaleType) => void handleSaveLotPricing(itemId, values, previousSaleType)}
      />

      <AddQueueItemModal
        open={queueAddModal != null}
        mode={queueAddModal}
        liveRoomId={roomId}
        teamBoardLeague={data.room.teamBoardLeague}
        busy={busy}
        onRequestClose={handleQueueAddModalClose}
        onSubmitAuction={handleSubmitAuctionAdd}
        onSubmitGiveaway={handleSubmitGiveawayAdd}
        onSubmitFromShop={handleSubmitFromShop}
        onImportFromPriorRoom={handleImportFromPriorRoom}
      />

      <LiveRoomShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        roomId={roomId}
        showTitle={data?.room ? data.room.breakDisplayTitle || data.room.title : "Live show"}
        hostUsername={
          session?.user?.username?.trim() ||
          session?.user?.name?.trim() ||
          session?.user?.email?.split("@")[0]?.trim() ||
          "Host"
        }
        isLive={data?.room?.status === "live"}
        canNotifyFollowers={data?.room?.discoveryVisibility !== "private"}
        onToast={(msg) => setToast(msg)}
      />
    </div>
  );
}
