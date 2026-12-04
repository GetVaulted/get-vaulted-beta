import type { CardSightCardDetails, CardSightConfidence, CardSightDetection } from "@/lib/cardsight";

/**
 * CardSight only puts a card `id` on the main match when it is sure of the exact card. For Medium and Low
 * confidence it sends its best guesses in `card.suggestions` instead, and for a set-level match it sends no
 * id at all. We turn every usable guess into a candidate the member can confirm.
 */

export type ScanParallel = { id: string; name: string; numberedTo: number | null; confidence: string | null };

export type ScanCandidate = {
  confidence: CardSightConfidence;
  cardsightCardId: string;
  name: string | null;
  number: string | null;
  year: string | null;
  manufacturer: string | null;
  releaseName: string | null;
  setName: string | null;
  segmentId: string | null;
  parallels: ScanParallel[];
  grading: { company: string | null; grade: string | null; certNumber: string | null; confidence: string | null } | null;
};

export const MAX_CANDIDATES = 6;

function gradingText(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const pick = o.abbreviation ?? o.shortname ?? o.name ?? o.value ?? o.label;
    return pick == null ? null : String(pick);
  }
  return null;
}

function toCandidate(
  card: CardSightCardDetails,
  confidence: CardSightConfidence,
  det: CardSightDetection,
  includeParallels: boolean,
): ScanCandidate | null {
  if (!card.id) return null;
  return {
    confidence,
    cardsightCardId: card.id,
    name: card.name ?? null,
    number: card.number ?? null,
    year: card.year ?? null,
    manufacturer: card.manufacturer ?? null,
    releaseName: card.releaseName ?? null,
    setName: card.setName ?? null,
    segmentId: card.segmentId ?? null,
    parallels: includeParallels
      ? (card.parallelSuggestions ?? []).slice(0, 6).map((p) => ({
          id: p.id,
          name: p.name,
          numberedTo: p.numberedTo ?? null,
          confidence: p.confidence ?? null,
        }))
      : [],
    grading: det.grading
      ? {
          company: gradingText(det.grading.company),
          grade: gradingText(det.grading.grade),
          certNumber: det.grading.certNumber ?? null,
          confidence: det.grading.confidence ?? null,
        }
      : null,
  };
}

export function candidatesFromDetections(detections: CardSightDetection[] | null | undefined): ScanCandidate[] {
  const sorted = [...(detections ?? [])].sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0));
  const seen = new Set<string>();
  const out: ScanCandidate[] = [];

  const push = (c: ScanCandidate | null) => {
    if (!c || seen.has(c.cardsightCardId)) return;
    seen.add(c.cardsightCardId);
    out.push(c);
  };

  for (const det of sorted) {
    const card = det.card ?? {};
    push(toCandidate(card, det.confidence, det, true));
    for (const s of card.suggestions ?? []) push(toCandidate(s, det.confidence, det, false));
  }
  return out.slice(0, MAX_CANDIDATES);
}
