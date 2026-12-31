/** Form rows for building a Surprise Set (all text so inputs stay editable while typing). */
export type SurpriseSetDraftRow = { id: string; name: string; quantity: string; msrp: string; weight: string };

const newId = () => Math.random().toString(36).slice(2, 10);

export function newSurpriseSetDraftRow(): SurpriseSetDraftRow {
  return { id: newId(), name: '', quantity: '1', msrp: '', weight: '' };
}

/** Two empty rows: a set needs at least two different items. */
export function initialSurpriseSetDraftRows(): SurpriseSetDraftRow[] {
  return [newSurpriseSetDraftRow(), newSurpriseSetDraftRow()];
}

/** Rows with a name become API items. Blank names are ignored; bad numbers become NaN so validation rejects them. */
export function surpriseSetDraftRowsToItems(
  rows: SurpriseSetDraftRow[],
): Array<{ name: string; quantity: number; msrpUsd: number; weightOz?: number }> {
  return rows
    .filter((r) => r.name.trim())
    .map((r) => ({
      name: r.name,
      quantity: r.quantity.trim() === '' ? Number.NaN : Number(r.quantity),
      msrpUsd: r.msrp.trim() === '' ? Number.NaN : Number(r.msrp),
      ...(r.weight.trim() === '' ? {} : { weightOz: Number(r.weight) }),
    }));
}
