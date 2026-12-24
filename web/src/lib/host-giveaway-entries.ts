/** Host-side helpers for the giveaway entrants list (mirrors the phone's entrant list). */

export type GiveawayEntryRow = {
  userId: string;
  username: string;
  method?: "watch_enter" | "purchase" | "amoe_form";
  activeInRoom?: boolean;
};

export function entryMethodLabel(method: GiveawayEntryRow["method"]): string | null {
  switch (method) {
    case "purchase":
      return "Purchase";
    case "amoe_form":
      return "AMOE";
    case "watch_enter":
      return "In show";
    default:
      return null;
  }
}

export type GiveawayEntrantView = {
  position: number;
  userId: string;
  username: string;
  /** Only shown on buyers giveaways, where how they got in matters. */
  methodLabel: string | null;
  /** Entered from the room but has since left the show (open giveaways). */
  leftShow: boolean;
};

/** Normalise the API payload into display rows. Keeps the server's draw-pool order. */
export function buildEntrantViews(
  entries: GiveawayEntryRow[],
  kind: "open" | "buyers",
): GiveawayEntrantView[] {
  return entries.map((e, i) => ({
    position: i + 1,
    userId: e.userId,
    username: e.username,
    methodLabel: kind === "buyers" ? entryMethodLabel(e.method) : null,
    leftShow: kind === "open" && e.method === "watch_enter" && e.activeInRoom === false,
  }));
}

export function parseGiveawayEntriesPayload(json: unknown): GiveawayEntryRow[] {
  const list = (json as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (e): e is GiveawayEntryRow =>
      !!e && typeof e === "object" && typeof (e as GiveawayEntryRow).userId === "string" && typeof (e as GiveawayEntryRow).username === "string",
  );
}
