import { randomInt } from "crypto";
import { Prisma } from "@/generated/prisma/client";
import type { LiveItemSalesFormat, LiveItemVariantAssignmentMode } from "@/generated/prisma/client";
import type { TransactionClient } from "@/generated/prisma/internal/prismaNamespace";
import { prisma } from "@/lib/prisma";
import {
  LIVE_ITEM_VARIANT_PRESETS,
  NFL_DIVISIONS_PRESET,
  NFL_TEAMS_PRESET,
  parseLiveBoardPack,
  type LiveBoardPackId,
} from "@/lib/live-item-variant-presets";
import { emitVaultRevealSpinAndWait } from "@/lib/realtime-emit-server";
import {
  formatDivisionReelAbbr,
  VAULT_REVEAL_DEFAULT_DURATION_MS,
  type VaultRevealSpinPayload,
} from "@/lib/vault-reveal-spin";
import { SURPRISE_SET_MAX_UNITS, surpriseSetItemNameFromLabel } from "../../../shared/surprise-set";
import { buildSurpriseCardFields } from "../../../shared/surprise-reveal-card";
import {
  normalizeCustomRandomPoolLabels,
  playerSpotReelAbbr,
} from "../../../shared/live-player-spot-list";

export type RandomPoolEntry = { label: string; abbr: string };

/**
 * Draw attempts before giving up and treating the pool as exhausted (see FIX 1/FIX 3).
 * FIX 6: bumped from 3 to 8 — under high concurrency near pool exhaustion, a handful of
 * consecutive P2002 unique-violation retries (just a re-read + re-attempt, cheap) can lose the
 * race every time even though unclaimed labels still exist. A false-positive "exhausted" here
 * triggers the refund/alert safety net for a purchase that could have succeeded, which is more
 * costly than a few extra retries — bias toward more retries being safer.
 */
const MAX_DRAW_ATTEMPTS = 8;

export function isRandomVariantAssignment(mode: LiveItemVariantAssignmentMode | string | null | undefined): boolean {
  return mode === "random";
}

/** Resolve league pack from the random pool variant `color` (`nba_teams`, `nhl_teams`, …). */
export function boardPackFromVariantColor(color: string | null | undefined): LiveBoardPackId {
  const raw = (color ?? "").trim().toLowerCase();
  if (raw.endsWith("_teams")) {
    return parseLiveBoardPack(raw.replace(/_teams$/, ""));
  }
  return "nfl";
}

export function randomPoolFromCustomLabels(labels: string[]): RandomPoolEntry[] {
  return labels.map((label) => ({
    label,
    abbr: playerSpotReelAbbr(label),
  }));
}

export function randomPoolForSalesFormat(
  format: LiveItemSalesFormat,
  boardPack: LiveBoardPackId = "nfl",
  opts?: { includeNcaa?: boolean; customLabels?: string[] | null },
): RandomPoolEntry[] {
  if (format === "player_selection") {
    const labels = opts?.customLabels ?? [];
    return randomPoolFromCustomLabels(labels);
  }
  if (format === "team_break") {
    return NFL_DIVISIONS_PRESET.map((d) => ({
      label: d.label,
      abbr: formatDivisionReelAbbr(d.label),
    }));
  }
  const presetKey = `${boardPack}_teams` as keyof typeof LIVE_ITEM_VARIANT_PRESETS;
  const options = LIVE_ITEM_VARIANT_PRESETS[presetKey]?.options ?? NFL_TEAMS_PRESET;
  const pool = options.map((t) => ({ label: t.label, abbr: t.abbr ?? t.label }));
  if (opts?.includeNcaa && boardPack === "nfl") {
    pool.push({ label: "NCAA", abbr: "NCAA" });
  }
  return pool;
}

type Db = typeof prisma | TransactionClient;

async function resolveBoardPackForItem(db: Db, liveRoomItemId: string): Promise<LiveBoardPackId> {
  const variant = await db.liveItemVariant.findFirst({
    where: { liveRoomItemId },
    orderBy: { sortOrder: "asc" },
    select: { color: true },
  });
  return boardPackFromVariantColor(variant?.color);
}

async function resolveIncludeNcaaForItem(db: Db, liveRoomItemId: string): Promise<boolean> {
  const item = await db.liveRoomItem.findUnique({
    where: { id: liveRoomItemId },
    select: { teamBoardNcaa: true },
  });
  return item?.teamBoardNcaa === true;
}

/** Item names of a Surprise Set (stored JSON), or null when the item isn't one. */
export function surpriseSetItemNames(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const names = raw
    .map((e) => (e && typeof e === "object" && typeof (e as { name?: unknown }).name === "string" ? (e as { name: string }).name : ""))
    .filter((n) => n.trim().length > 0);
  return names.length > 0 ? names : null;
}

async function resolveCustomPoolLabelsForItem(db: Db, liveRoomItemId: string): Promise<string[] | null> {
  const item = await db.liveRoomItem.findUnique({
    where: { id: liveRoomItemId },
    select: { customRandomPoolLabels: true, salesFormat: true, surpriseSetItems: true },
  });
  if (item?.salesFormat !== "player_selection") return null;
  // Draw from every stored label. Lists are already capped when they're saved (60 for player breaks,
  // SURPRISE_SET_MAX_UNITS for Surprise Sets), so capping again here could only drop units — and if a
  // set ever lost its item list, a 60 cap silently removed everything past the 60th label from the draw.
  return normalizeCustomRandomPoolLabels(item.customRandomPoolLabels, SURPRISE_SET_MAX_UNITS);
}

/**
 * The reveal payload broadcast to the room (and returned to the buyer by the reveal endpoint).
 * Surprise Sets get `surpriseCard` so clients play the TikTok-style card instead of the reel.
 */
export function buildRandomRevealSpinPayload(args: {
  purchaseId: string;
  itemTitle: string;
  remaining: RandomPoolEntry[];
  winnerIndex: number;
  buyerUsername: string;
  surpriseSetItemNames: string[] | null;
  /** 0 / undefined for the first reveal; 1, 2, ... when the seller spins the same purchase again. */
  respinNumber?: number;
}): VaultRevealSpinPayload {
  // A re-spin needs its own id, or clients that already played `random-<purchase>` would skip it.
  const spinId = `random-${args.purchaseId}${args.respinNumber && args.respinNumber > 0 ? `-r${args.respinNumber}` : ""}`;
  const winner = args.remaining[args.winnerIndex]!;
  // The shuffle only shows items that can still be won: an item whose every unit is already taken (or held
  // aside for another spin) must not appear, or the room thinks it is still in play. `remaining` is exactly
  // the units open for this draw, winner included, so the names come from it (in the seller's item order).
  const openNames = args.surpriseSetItemNames
    ? new Set(args.remaining.map((r) => surpriseSetItemNameFromLabel(r.label).toLowerCase()))
    : null;
  const surpriseCard = args.surpriseSetItemNames
    ? buildSurpriseCardFields(
        args.surpriseSetItemNames.filter((n) => openNames!.has(n.trim().toLowerCase())),
        winner.label,
      ) ?? undefined
    : undefined;
  if (surpriseCard) {
    // Surprise Sets can hold 500 units. Clients without the card (older app builds) fall back to the
    // reel, which was built for ~32 entries and crams 500 unit labels together. Give the reel one
    // entry per item name instead — it lands on the won item, and updated clients show the card.
    const reelLabels = surpriseCard.cardItems;
    const reelWinner = Math.max(
      0,
      reelLabels.findIndex((n) => n.toLowerCase() === surpriseCard.cardWinner.toLowerCase()),
    );
    return {
      spinId,
      kind: "random_reveal",
      title: args.itemTitle.trim() || "Random reveal",
      labels: reelLabels,
      winnerIndex: reelWinner,
      winnerLabel: surpriseCard.cardWinner,
      durationMs: VAULT_REVEAL_DEFAULT_DURATION_MS,
      referenceId: args.purchaseId,
      segmentAbbrs: reelLabels.map((n) => playerSpotReelAbbr(n)),
      buyerUsername: args.buyerUsername.replace(/^@+/, ""),
      surpriseCard,
    };
  }
  return {
    spinId,
    kind: "random_reveal",
    title: args.itemTitle.trim() || "Random reveal",
    labels: args.remaining.map((r) => r.label),
    winnerIndex: args.winnerIndex,
    winnerLabel: winner.label,
    durationMs: VAULT_REVEAL_DEFAULT_DURATION_MS,
    referenceId: args.purchaseId,
    segmentAbbrs: args.remaining.map((r) => r.abbr),
    buyerUsername: args.buyerUsername.replace(/^@+/, ""),
  };
}

async function loadSurpriseSetItemNames(db: Db, liveRoomItemId: string): Promise<string[] | null> {
  const item = await db.liveRoomItem.findUnique({
    where: { id: liveRoomItemId },
    select: { surpriseSetItems: true },
  });
  return surpriseSetItemNames(item?.surpriseSetItems);
}

/**
 * Rebuild the reveal for a purchase that already has its label — lets the buyer's own device play the
 * animation from an API response even if it missed the realtime broadcast. Returns null until the
 * purchase has been revealed.
 */
export async function buildRandomRevealSpinForPurchase(purchaseId: string): Promise<{
  spin: VaultRevealSpinPayload;
  buyerId: string;
  liveRoomId: string;
} | null> {
  const purchase = await prisma.liveItemVariantPurchase.findUnique({
    where: { id: purchaseId },
    select: {
      id: true,
      buyerId: true,
      liveRoomId: true,
      liveRoomItemId: true,
      revealedLabel: true,
      revealRespinCount: true,
      buyer: { select: { username: true } },
    },
  });
  const revealed = purchase?.revealedLabel?.trim();
  if (!purchase || !revealed) return null;
  const item = await prisma.liveRoomItem.findUnique({
    where: { id: purchase.liveRoomItemId },
    select: { title: true, salesFormat: true, surpriseSetItems: true },
  });
  if (!item) return null;

  const pool = await resolveRandomPool({
    liveRoomItemId: purchase.liveRoomItemId,
    salesFormat: item.salesFormat,
    db: prisma,
  });
  // Labels still open plus this purchase's own — approximately what the reel showed at draw time.
  const taken = await assignedLabelsForItem(prisma, purchase.liveRoomItemId);
  const revealedKey = revealed.toLowerCase();
  const remaining = pool.filter((p) => {
    const key = p.label.trim().toLowerCase();
    return key === revealedKey || !taken.has(key);
  });
  let winnerIndex = remaining.findIndex((p) => p.label.trim().toLowerCase() === revealedKey);
  if (winnerIndex < 0) {
    remaining.push({ label: revealed, abbr: playerSpotReelAbbr(revealed) });
    winnerIndex = remaining.length - 1;
  }

  const spin = buildRandomRevealSpinPayload({
    purchaseId: purchase.id,
    itemTitle: item.title,
    remaining,
    winnerIndex,
    buyerUsername: purchase.buyer?.username ?? "",
    surpriseSetItemNames: surpriseSetItemNames(item.surpriseSetItems),
    respinNumber: purchase.revealRespinCount,
  });
  return { spin, buyerId: purchase.buyerId, liveRoomId: purchase.liveRoomId };
}

/**
 * Uniform, unpredictable draw. `crypto.randomInt` uses rejection sampling, so every index in
 * [0, max) is exactly equally likely. The candidates are shuffled first, so where an entry sits in
 * the seller's list (e.g. every chase item typed in first) can never affect its chance.
 */
export function drawUniformIndex(max: number): number {
  if (max <= 1) return 0;
  return randomInt(max);
}

function shuffled<T>(items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

async function assignedLabelsForItem(
  db: Db,
  liveRoomItemId: string,
  /** A purchase being re-spun: its own current label counts as open, so the redraw is fair to every unit. */
  excludePurchaseId?: string,
): Promise<Set<string>> {
  const assigned = await db.liveItemVariantPurchase.findMany({
    where: {
      liveRoomItemId,
      paymentStatus: "paid",
      OR: [{ revealedLabel: { not: null } }, { revealHeldLabels: { isEmpty: false } }],
    },
    select: { id: true, revealedLabel: true, revealHeldLabels: true },
  });
  const taken = new Set<string>();
  for (const r of assigned) {
    if (r.revealedLabel && r.id !== excludePurchaseId) taken.add(r.revealedLabel.trim().toLowerCase());
    // Results the seller passed on ("spin 2, keep 1") stay out of the draw until the seller decides.
    for (const held of r.revealHeldLabels ?? []) taken.add(held.trim().toLowerCase());
  }
  return taken;
}

async function resolveRandomPool(args: {
  liveRoomItemId: string;
  salesFormat: LiveItemSalesFormat;
  db: Db;
  boardPack?: LiveBoardPackId;
  includeNcaa?: boolean;
  customLabels?: string[] | null;
}): Promise<RandomPoolEntry[]> {
  if (args.salesFormat === "player_selection") {
    const labels =
      args.customLabels ?? (await resolveCustomPoolLabelsForItem(args.db, args.liveRoomItemId)) ?? [];
    return randomPoolForSalesFormat("player_selection", "nfl", { customLabels: labels });
  }
  const boardPack = args.boardPack ?? (await resolveBoardPackForItem(args.db, args.liveRoomItemId));
  const includeNcaa =
    args.includeNcaa ?? (boardPack === "nfl" ? await resolveIncludeNcaaForItem(args.db, args.liveRoomItemId) : false);
  return randomPoolForSalesFormat(args.salesFormat, boardPack, { includeNcaa });
}

/**
 * Count of pool labels not yet claimed for this item. Shared by the purchase route (FIX 3 — reject
 * new purchases once the pool is fully claimed, independent of raw `quantityRemaining`) and the
 * draw logic below. Accepts an optional transaction client so the purchase route can check this as
 * part of the same reservation transaction.
 */
export async function remainingRandomPoolCount(args: {
  liveRoomItemId: string;
  salesFormat: LiveItemSalesFormat;
  db?: Db;
  boardPack?: LiveBoardPackId;
  includeNcaa?: boolean;
  customLabels?: string[] | null;
}): Promise<number> {
  const db = args.db ?? prisma;
  const pool = await resolveRandomPool({ ...args, db });
  if (pool.length === 0) return 0;
  const taken = await assignedLabelsForItem(db, args.liveRoomItemId);
  return pool.filter((p) => !taken.has(p.label.trim().toLowerCase())).length;
}

function isUniqueConstraintError(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

/**
 * Assign a random team/division/player on paid purchase and broadcast the Vault Reveal wheel.
 *
 * The read-filter-pick-write sequence below is NOT run inside a single serializable transaction:
 * two concurrent purchases could still both read the same "assigned" snapshot before either write
 * commits. Instead, the DB-level unique constraint on `(liveRoomItemId, revealedLabel)` is the real
 * concurrency control — one of the two concurrent writes for the same label will fail with a unique
 * violation (P2002), and that caller retries the draw against a freshly re-read "taken" set. This
 * converges quickly because each retry excludes at least one more label than the last attempt.
 */
export async function executeRandomVariantRevealOnPurchase(args: {
  purchaseId: string;
  liveRoomId: string;
  liveRoomItemId: string;
  buyerUsername: string;
  itemTitle: string;
  salesFormat: LiveItemSalesFormat;
  boardPack?: LiveBoardPackId;
  includeNcaa?: boolean;
  customLabels?: string[] | null;
  /** Set when the seller spins an already-paid purchase again (Surprise Set tools). */
  respinNumber?: number;
  /** Labels this draw must not land on (a trade never hands back one of the two items just given up). */
  excludeLabels?: string[];
}): Promise<{ label: string; abbr: string } | null> {
  const pool = await resolveRandomPool({
    liveRoomItemId: args.liveRoomItemId,
    salesFormat: args.salesFormat,
    db: prisma,
    boardPack: args.boardPack,
    includeNcaa: args.includeNcaa,
    customLabels: args.customLabels,
  });
  if (pool.length === 0) return null;

  for (let attempt = 0; attempt < MAX_DRAW_ATTEMPTS; attempt++) {
    const taken = await assignedLabelsForItem(prisma, args.liveRoomItemId, args.purchaseId);
    for (const l of args.excludeLabels ?? []) taken.add(l.trim().toLowerCase());
    const remaining = shuffled(pool.filter((p) => !taken.has(p.label.trim().toLowerCase())));
    if (remaining.length === 0) return null;

    const winnerIndex = drawUniformIndex(remaining.length);
    const winner = remaining[winnerIndex]!;
    // Audit trail for every draw (Netlify function logs): how many units were left and what was drawn.
    console.info("[random reveal] draw", {
      purchaseId: args.purchaseId,
      liveRoomItemId: args.liveRoomItemId,
      attempt,
      poolSize: pool.length,
      remaining: remaining.length,
      winner: winner.label,
    });

    try {
      await prisma.liveItemVariantPurchase.update({
        where: { id: args.purchaseId },
        data: { revealedLabel: winner.label, revealedAbbr: winner.abbr },
      });
    } catch (e) {
      if (isUniqueConstraintError(e)) {
        // Another concurrent purchase claimed this exact label first — re-read the (now updated)
        // taken set and try again instead of failing the whole purchase.
        continue;
      }
      throw e;
    }

    const spin = buildRandomRevealSpinPayload({
      purchaseId: args.purchaseId,
      itemTitle: args.itemTitle,
      remaining,
      winnerIndex,
      buyerUsername: args.buyerUsername,
      surpriseSetItemNames: await loadSurpriseSetItemNames(prisma, args.liveRoomItemId).catch(() => null),
      respinNumber: args.respinNumber,
    });
    // Awaited: the label is already saved, so a failed broadcast must never fail the purchase — but a
    // fire-and-forget one was being dropped when the serverless function froze after responding.
    try {
      await emitVaultRevealSpinAndWait(args.liveRoomId, spin);
    } catch (e) {
      console.error("[random reveal] broadcast failed", e);
    }

    return winner;
  }

  // Exhausted all retries — every label this call attempted was won by a concurrent purchase, or
  // the pool is genuinely exhausted. The caller (FIX 3) must treat this exactly like exhaustion:
  // refund/alert rather than leaving the buyer charged with nothing.
  return null;
}
