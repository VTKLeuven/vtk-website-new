/**
 * Wat er per materiaallijn toegekend is, los van de database (puur, getest in
 * `test/line-grant.test.ts`).
 */

export type LineStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED';

/** Een lijn zoals ze voor een teambewerking op de aanvraag stond. */
export type ExistingLineDecision = {
  itemId: string;
  lineStatus: LineStatus;
  adminNote: string | null;
};

/**
 * Neemt de beslissing en de nota van het team over op de nieuwe lijnen van een
 * teambewerking (B1). Een bewerking vervangt alle lijnen; zonder dit stond een
 * afgewezen lijn daarna weer op "aangevraagd" en was de reden weg.
 *
 * Een item dat er nieuw bijkomt, is toegekend wanneer de aanvraag al
 * goedgekeurd is (het team voegde het zelf toe, en de voorraadcontrole loopt
 * mee), en anders nog aangevraagd.
 */
export function carryLineDecisions<T extends { itemId: string }>(
  before: ExistingLineDecision[],
  after: T[],
  approved: boolean
): Array<T & { lineStatus: LineStatus; adminNote: string | null }> {
  const byItem = new Map<string, ExistingLineDecision>();
  for (const line of before) if (!byItem.has(line.itemId)) byItem.set(line.itemId, line);
  return after.map((line) => {
    const previous = byItem.get(line.itemId);
    if (previous) return { ...line, lineStatus: previous.lineStatus, adminNote: previous.adminNote };
    return { ...line, lineStatus: approved ? 'APPROVED' : 'REQUESTED', adminNote: null };
  });
}
