"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { useChatScrollToBottom } from "@/hooks/useChatScrollToBottom";
import type { LiveRoomMessageDTO } from "@/lib/live-room-serialize";
import { resolvePinnedModeratorUsername } from "@/lib/trust/resolve-pinned-moderator-username";
import { useLiveRoomModerationState } from "@/hooks/useLiveRoomModerationState";
import { LiveChatMessageRowActions } from "@/components/trust/LiveChatMessageRowActions";
import {
  LiveChatUserActionMenu,
  type LiveChatUserActionTarget,
} from "@/components/trust/LiveChatUserActionMenu";
import { LiveChatUsernameButton } from "@/components/trust/LiveChatUsernameButton";
import { LiveChatAvatar } from "@/components/live-auction/LiveChatAvatar";
import { MentionComposer } from "@/components/mentions/MentionComposer";
import { MentionText } from "@/components/mentions/MentionText";
import { sellerProfilePath } from "@/lib/seller-profile-url";
import { TopBuyerBadge } from "@/components/live-auction/TopBuyerBadge";
import { useTopBuyerId } from "@/hooks/useTopBuyerId";
import { LIVE_ROOM_CHAT_HISTORY_MAX } from "@/lib/live-room-chat-policy";
import { isInlineViewerEventBody } from "@/lib/live-room-viewer-events";
import { appendLiveRoomMessageDedupe } from "@/lib/realtime-merge-messages";

const PALETTE = ["text-sky-300", "text-emerald-300", "text-violet-300", "text-amber-300", "text-rose-300", "text-cyan-300"] as const;

function colorForUser(username: string | undefined) {
  const u = username ?? "";
  let h = 0;
  for (let i = 0; i < u.length; i++) h = (h + u.charCodeAt(i) * 13) % 1000;
  return PALETTE[h % PALETTE.length];
}

function isNamedSystemMessage(m: LiveRoomMessageDTO) {
  return m.messageType === "system" && Boolean(m.senderUsername) && m.senderUsername !== "System";
}

function chatLabelForMessage(m: LiveRoomMessageDTO) {
  if (isNamedSystemMessage(m)) return m.senderUsername as string;
  if (m.messageType === "system") return "System";
  if (m.messageType === "purchase") return "Event";
  return m.senderUsername ?? "User";
}

function chatLabelClassForMessage(
  m: LiveRoomMessageDTO,
  hostUserId: string,
  moderators: { userId: string }[] = [],
) {
  if (m.messageType === "staff") return "font-bold text-sky-300/95";
  if (m.senderId === hostUserId && m.messageType === "chat") return "font-bold text-amber-300/95";
  if (m.messageType === "chat" && moderators.some((mod) => mod.userId === m.senderId) && m.senderId !== hostUserId) {
    return "font-bold text-violet-300/95";
  }
  if (isNamedSystemMessage(m)) return `font-bold ${colorForUser(m.senderUsername)}`;
  if (m.messageType === "system") return "font-bold text-amber-200/95";
  if (m.messageType === "purchase") return "font-bold text-emerald-300/95";
  return "font-bold text-zinc-100";
}

function shouldShowChatAvatar(m: LiveRoomMessageDTO) {
  return m.messageType === "chat" || m.messageType === "staff" || isNamedSystemMessage(m);
}

function isInlineViewerEventMessage(m: LiveRoomMessageDTO) {
  return m.messageType === "system" && isInlineViewerEventBody(m.body);
}

type VaultHostLiveChatPanelProps = {
  liveRoomId: string;
  hostUserId: string;
  messages: LiveRoomMessageDTO[];
  systemMsg: string;
  onSystemMsgChange: (v: string) => void;
  onSendSystem: () => void;
  busy: boolean;
  viewerCount?: number;
  onMessagesRefresh?: () => void;
  onMessagesChange?: (next: LiveRoomMessageDTO[] | ((prev: LiveRoomMessageDTO[]) => LiveRoomMessageDTO[])) => void;
  /** `sidebar` = full-height desktop column; `overlay` = mobile/in-stage panel. */
  variant?: "sidebar" | "overlay";
  uiDimmed?: boolean;
};

export function VaultHostLiveChatPanel({
  liveRoomId,
  hostUserId,
  messages,
  systemMsg,
  onSystemMsgChange,
  onSendSystem,
  busy,
  viewerCount = 0,
  onMessagesRefresh,
  onMessagesChange,
  variant = "overlay",
  uiDimmed = false,
}: VaultHostLiveChatPanelProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"chat" | "watching">("chat");
  const [userActionTarget, setUserActionTarget] = useState<LiveChatUserActionTarget | null>(null);
  const [staffOnly, setStaffOnly] = useState(false);
  const [staffSending, setStaffSending] = useState(false);
  const mod = useLiveRoomModerationState(liveRoomId, Boolean(liveRoomId));
  const topBuyerId = useTopBuyerId();

  const sendStaffChat = useCallback(async () => {
    const text = systemMsg.trim();
    if (!text || staffSending || busy) return;
    setStaffSending(true);
    const pendingId = `pending:staff:${Date.now()}`;
    const optimistic: LiveRoomMessageDTO = {
      id: pendingId,
      liveRoomId,
      senderId: hostUserId,
      senderUsername: "You",
      senderAvatarUrl: null,
      body: text,
      messageType: "staff",
      createdAt: new Date().toISOString(),
      mentions: [],
    };
    onMessagesChange?.((prev) => appendLiveRoomMessageDedupe(prev, optimistic));
    onSystemMsgChange("");
    try {
      const res = await fetch(`/api/live-rooms/${encodeURIComponent(liveRoomId)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text, staffOnly: true }),
      });
      const j = (await res.json().catch(() => ({}))) as { message?: LiveRoomMessageDTO; error?: string };
      if (!res.ok || !j.message) {
        onMessagesChange?.((prev) => prev.filter((m) => m.id !== pendingId));
        onSystemMsgChange(text);
        return;
      }
      onMessagesChange?.((prev) => {
        const stripped = prev.filter((m) => m.id !== pendingId);
        return appendLiveRoomMessageDedupe(stripped, j.message!);
      });
      onMessagesRefresh?.();
    } finally {
      setStaffSending(false);
    }
  }, [
    busy,
    hostUserId,
    liveRoomId,
    onMessagesChange,
    onMessagesRefresh,
    onSystemMsgChange,
    staffSending,
    systemMsg,
  ]);
  const pinnedModeratorUsername =
    resolvePinnedModeratorUsername({
      pinnedModeratorUsername: mod.pinnedModeratorUsername,
      pinnedModeratorUserId: mod.pinnedModeratorUserId,
      moderators: mod.moderators,
    }) ?? "";
  const pinnedIsHost = Boolean(
    hostUserId && mod.pinnedModeratorUserId && mod.pinnedModeratorUserId === hostUserId,
  );
  const visibleMessages = useMemo(() => {
    if (messages.length <= LIVE_ROOM_CHAT_HISTORY_MAX) return messages;
    return messages.slice(-LIVE_ROOM_CHAT_HISTORY_MAX);
  }, [messages]);
  const chatScroll = useChatScrollToBottom(visibleMessages.length, tab === "chat");

  const recentChatters = useMemo(() => {
    const chatOnly = messages.filter((m) => m.messageType === "chat");
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = chatOnly.length - 1; i >= 0 && out.length < 24; i--) {
      const u = chatOnly[i]?.senderUsername?.trim();
      if (!u || u === "System" || seen.has(u.toLowerCase())) continue;
      seen.add(u.toLowerCase());
      out.push(u);
    }
    return out;
  }, [messages]);

  const shellClass =
    variant === "sidebar"
      ? `flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-transparent ${uiDimmed ? "live-stage-ui-dimmed" : "live-stage-ui-awake"}`
      : "pointer-events-auto flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-black/45 shadow-[0_12px_40px_-20px_rgba(0,0,0,0.9)] backdrop-blur-[var(--live-blur-xl)]";

  const showTabs = variant === "sidebar";
  const msgClass = variant === "sidebar" ? "text-[12px] leading-snug" : "text-[13px] leading-snug max-[380px]:text-[12px]";
  const msgListClass = variant === "sidebar" ? "space-y-1 px-1.5 py-1.5" : "space-y-2 px-3 py-2";

  const userActionMenu = (
    <LiveChatUserActionMenu
      liveRoomId={liveRoomId}
      hostUserId={hostUserId}
      isHost={mod.isHost}
      isModerator={mod.isModerator}
      canModerate
      moderatorLevel={mod.moderatorLevel}
      allowedActions={mod.allowedActions}
      target={userActionTarget}
      onClose={() => setUserActionTarget(null)}
      onTag={() => {}}
      onViewProfile={(userId) => {
        const username = userActionTarget?.username?.trim();
        if (username) router.push(sellerProfilePath(username));
        else if (userId) router.push(sellerProfilePath(userId));
      }}
      onModerationComplete={() => onMessagesRefresh?.()}
    />
  );

  return (
    <div className={shellClass}>
      {showTabs ? (
        <div className="shrink-0 px-1.5 pt-1.5">
          <div className="live-stage-chat-tabs flex gap-0.5 p-0.5">
            <button
              type="button"
              onClick={() => setTab("chat")}
              className={`flex-1 rounded-lg px-1.5 py-0.5 text-[8px] font-black uppercase tracking-[0.14em] transition ${
                tab === "chat"
                  ? "border border-amber-400/15 bg-amber-400/10 text-amber-100"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setTab("watching")}
              className={`flex-1 rounded-lg px-1.5 py-0.5 text-[8px] font-black uppercase tracking-[0.14em] transition ${
                tab === "watching"
                  ? "border border-amber-400/15 bg-amber-400/10 text-amber-100"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Live
            </button>
          </div>
        </div>
      ) : (
        <div className="shrink-0 border-b border-white/[0.08] px-3 py-2">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-zinc-400">Live Chat</p>
        </div>
      )}

      {(showTabs ? tab === "chat" : true) ? (
        <>
          <div
            ref={chatScroll.ref}
            onScroll={chatScroll.onScroll}
            data-testid="host-live-chat-messages"
            className={`chat-messages flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain [-webkit-overflow-scrolling:touch] touch-pan-y ${msgListClass}`}
          >
            {/* Pushes a short list to the bottom. (justify-end here made the older messages above the
                top edge impossible to scroll to, so you could not scroll up to read the chat.) */}
            <div className="mt-auto shrink-0" aria-hidden />
            {visibleMessages.length === 0 ? (
              <p className="py-8 text-center text-xs font-medium text-zinc-500">No chat messages yet.</p>
            ) : (
              visibleMessages.map((m) => {
                const label = chatLabelForMessage(m);
                const labelClass = chatLabelClassForMessage(m, hostUserId, mod.moderators);
                const isSystem = m.messageType === "system";
                const inlineEvent = isInlineViewerEventMessage(m);
                const isBid = m.messageType === "bid";
                const isPurchase = m.messageType === "purchase";
                const isStaff = m.messageType === "staff";
                const isHost =
                  m.senderId === hostUserId && (m.messageType === "chat" || m.messageType === "staff");
                const isMod =
                  (m.messageType === "chat" || m.messageType === "staff") &&
                  !isHost &&
                  mod.moderators.some((moderator) => moderator.userId === m.senderId);
                const rowClass = isBid ? "chat-msg-bid" : isPurchase ? "chat-msg-purchase" : "";
                const showAvatar = shouldShowChatAvatar(m);
                const avatarSize = variant === "sidebar" ? 28 : 24;
                return (
                  <div key={m.id} className={`group chat-msg-row flex items-start gap-2 ${msgClass} ${rowClass}`}>
                    {showAvatar ? (
                      <LiveChatAvatar
                        username={m.senderUsername}
                        avatarUrl={m.senderAvatarUrl}
                        size={avatarSize}
                        isHost={isHost}
                        isModerator={isMod}
                        className="mt-0.5 shrink-0"
                      />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <LiveChatUsernameButton
                        label={label}
                        className={labelClass}
                        message={m}
                        onOpen={setUserActionTarget}
                      />
                      {isHost ? (
                        <span className="ml-1 text-[9px] font-black uppercase tracking-wide text-amber-300/90">
                          HOST
                        </span>
                      ) : null}
                      {isMod ? (
                        <span className="ml-1 text-[9px] font-black uppercase tracking-wide text-violet-300/90">
                          MOD
                        </span>
                      ) : null}
                      {isStaff ? (
                        <span className="ml-1 text-[9px] font-black uppercase tracking-wide text-sky-300/90">
                          STAFF
                        </span>
                      ) : null}
                      {topBuyerId && m.senderId === topBuyerId && m.messageType === "chat" ? (
                        <span className="ml-1 inline-flex align-middle" title="Top buyer on Get Vaulted">
                          <TopBuyerBadge size={15} />
                        </span>
                      ) : null}
                      {inlineEvent ? (
                        <span className={`ml-1 ${isSystem || isBid ? "font-semibold text-amber-50" : isPurchase ? "font-semibold text-emerald-100" : isStaff ? "text-sky-100" : "text-zinc-100"}`}>
                          <MentionText body={m.body} mentions={m.mentions} />
                        </span>
                      ) : (
                        <>
                          <span className="text-zinc-500">: </span>
                          <span className={`ml-1 ${isSystem || isBid ? "font-semibold text-amber-50" : isPurchase ? "font-semibold text-emerald-100" : isStaff ? "text-sky-100" : "text-zinc-100"}`}>
                            <MentionText body={m.body} mentions={m.mentions} />
                          </span>
                        </>
                      )}
                      {(m.messageType === "chat" || m.messageType === "staff") && m.senderId !== hostUserId ? (
                        <LiveChatMessageRowActions
                          liveRoomId={liveRoomId}
                          messageId={m.id}
                          senderId={m.senderId}
                          senderUsername={m.senderUsername}
                          hostUserId={hostUserId}
                          canModerate
                          onModerationComplete={() => onMessagesRefresh?.()}
                        />
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {mod.pinnedMessageActive && mod.pinnedModeratorMessage ? (
            <div className="shrink-0 px-2 pt-1">
              <div className="flex items-start gap-2 rounded-xl border border-white/20 bg-black/50 px-2.5 py-2 backdrop-blur-sm">
                <LiveChatAvatar
                  username={pinnedModeratorUsername}
                  avatarUrl={mod.pinnedModeratorAvatarUrl}
                  size={24}
                  isHost={pinnedIsHost}
                  isModerator={!pinnedIsHost}
                  className="mt-0.5 shrink-0"
                />
                <p className="min-w-0 flex-1 text-[12px] leading-snug">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {pinnedModeratorUsername ? (
                      <span
                        className={
                          pinnedIsHost ? "font-extrabold text-amber-300/95" : "font-extrabold text-violet-300/95"
                        }
                      >
                        {pinnedModeratorUsername}
                      </span>
                    ) : null}
                    <span
                      className={
                        pinnedIsHost
                          ? "inline-flex rounded bg-amber-500/25 px-1 py-0.5 text-[9px] font-bold leading-none text-amber-200"
                          : "inline-flex rounded bg-zinc-500/90 px-1 py-0.5 text-[9px] font-bold leading-none text-white"
                      }
                    >
                      {pinnedIsHost ? "Host" : "Mod"}
                    </span>
                  </span>
                  <span className="mt-0.5 block font-medium text-zinc-50">{mod.pinnedModeratorMessage}</span>
                </p>
              </div>
            </div>
          ) : null}

          <div className={`shrink-0 ${variant === "sidebar" ? "p-1.5" : "border-t border-white/[0.06] bg-zinc-900/50 p-3"}`}>
            <div className={variant === "sidebar" ? "live-stage-chat-input-tray p-1.5" : ""}>
            <div className="mb-1.5 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setStaffOnly(false)}
                className={`rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-wide ${
                  !staffOnly ? "bg-white/15 text-zinc-50" : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                Everyone
              </button>
              <button
                type="button"
                onClick={() => setStaffOnly(true)}
                className={`rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-wide ${
                  staffOnly ? "bg-sky-500/30 text-sky-100" : "text-zinc-500 hover:text-zinc-300"
                }`}
                title="Only host and moderators see these"
              >
                Staff
              </button>
            </div>
            <MentionComposer
              liveRoomId={liveRoomId}
              value={systemMsg}
              onChange={onSystemMsgChange}
              placeholder={staffOnly ? "Staff only…" : "Send to chat…"}
              rows={variant === "sidebar" ? 1 : 2}
              maxLength={2000}
              className={`w-full resize-none rounded-lg border bg-black/55 text-zinc-50 placeholder:text-zinc-500 outline-none ${
                staffOnly ? "border-sky-400/40 focus:border-sky-300/50" : "border-white/12 focus:border-amber-300/35"
              } ${variant === "sidebar" ? "px-2 py-1.5 text-[12px]" : "px-2.5 py-2 text-[12px]"}`}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (!systemMsg.trim()) return;
                  if (staffOnly) void sendStaffChat();
                  else if (!busy) onSendSystem();
                }
              }}
            />
            <button
              type="button"
              disabled={busy || staffSending || !systemMsg.trim()}
              onClick={() => {
                if (staffOnly) void sendStaffChat();
                else onSendSystem();
              }}
              className={`mt-1.5 w-full rounded-lg font-black uppercase tracking-wide text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] disabled:opacity-40 ${
                staffOnly
                  ? "bg-gradient-to-r from-sky-500/85 to-cyan-400/85"
                  : "bg-gradient-to-r from-amber-500/85 to-yellow-400/85"
              } ${variant === "sidebar" ? "py-1.5 text-[9px]" : "py-2 text-[10px]"}`}
            >
              {staffOnly ? "Send staff" : "Send to chat"}
            </button>
            </div>
          </div>
        </>
      ) : showTabs ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-amber-200/70">In the room</p>
          <p className="mt-2 text-2xl font-black tabular-nums text-white">{viewerCount.toLocaleString()}</p>
          <p className="text-xs font-medium text-zinc-400">viewers watching now</p>
          {recentChatters.length > 0 ? (
            <div className="mt-4 space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">Recent in chat</p>
              {recentChatters.map((u) => (
                <p key={u} className={`text-sm font-semibold ${colorForUser(u)}`}>
                  @{u}
                </p>
              ))}
            </div>
          ) : (
            <p className="mt-6 text-center text-xs text-zinc-600">Viewer names appear as chat activity picks up.</p>
          )}
        </div>
      ) : null}
      {userActionMenu}
    </div>
  );
}
