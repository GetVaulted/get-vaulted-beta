import { describe, expect, it } from "vitest";
import { candidatesFromDetections } from "./vault-scan";

describe("candidatesFromDetections", () => {
  it("returns an exact match", () => {
    const r = candidatesFromDetections([{ confidence: "High", card: { id: "a", name: "Card A", parallelSuggestions: [{ id: "p1", name: "Gold" }] } }]);
    expect(r).toHaveLength(1);
    expect(r[0].cardsightCardId).toBe("a");
    expect(r[0].parallels[0].name).toBe("Gold");
  });

  it("uses suggestions when the main match has no id", () => {
    const r = candidatesFromDetections([
      { confidence: "Medium", card: { setName: "Base", suggestions: [{ id: "s1", name: "Guess 1" }, { id: "s2", name: "Guess 2" }] } },
    ]);
    expect(r.map((c) => c.cardsightCardId)).toEqual(["s1", "s2"]);
    expect(r[0].confidence).toBe("Medium");
  });

  it("puts the closest card first and removes duplicates", () => {
    const r = candidatesFromDetections([
      { confidence: "High", zIndex: -1, card: { id: "back", name: "Back" } },
      { confidence: "Low", zIndex: 0, card: { id: "front", name: "Front", suggestions: [{ id: "back", name: "Back" }] } },
    ]);
    expect(r.map((c) => c.cardsightCardId)).toEqual(["front", "back"]);
  });

  it("ignores slab-only detections with no card and handles empty input", () => {
    expect(candidatesFromDetections([{ confidence: "High", card: {}, grading: { certNumber: "1" } }])).toEqual([]);
    expect(candidatesFromDetections(undefined)).toEqual([]);
  });

  it("caps the list", () => {
    const suggestions = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, name: `S${i}` }));
    expect(candidatesFromDetections([{ confidence: "Low", card: { suggestions } }])).toHaveLength(6);
  });

  it("carries slab grading to every candidate from that detection", () => {
    const r = candidatesFromDetections([
      { confidence: "High", card: { id: "a", name: "A" }, grading: { company: { abbreviation: "PSA" }, grade: { value: 10 }, certNumber: "99" } },
    ]);
    expect(r[0].grading).toEqual({ company: "PSA", grade: "10", certNumber: "99", confidence: null });
  });
});
