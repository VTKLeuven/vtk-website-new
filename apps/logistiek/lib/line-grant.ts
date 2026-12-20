/**
 * Wat er per materiaallijn toegekend is, los van de database (puur, getest in
 * `test/line-grant.test.ts`).
 */

export type LineStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED';

/** Een lijn zoals ze voor een teambewerking op de aanvraag stond. */
export type ExistingLineDecision = {
  itemId: string;
  quantity: number;
  requestedQuantity: number | null;
  lineStatus: LineStatus;
  adminNote: string | null;
};

/**
 * Neemt de beslissing en de nota van het team over op de nieuwe lijnen van een
 * teambewerking (B1). Een bewerking vervangt alle lijnen; zonder dit stond een
 * afgewezen lijn daarna weer op "aangevraagd" en was de reden weg.
 *
 * Ook wat het lid vroeg (M5) blijft staan: het team dat 12 tafels naar 8
 * verlaagt, kent er 8 van de 12 toe; het lid vroeg er niet ineens 8.
 *
 * Een item dat er nieuw bijkomt, is toegekend wanneer de aanvraag al
 * goedgekeurd is (het team voegde het zelf toe, en de voorraadcontrole loopt
 * mee), en anders nog aangevraagd.
 */
export function carryLineDecisions<T extends { itemId: string; quantity: number }>(
  before: ExistingLineDecision[],
  after: T[],
  approved: boolean
): Array<T & { lineStatus: LineStatus; adminNote: string | null; requestedQuantity: number }> {
  const byItem = new Map<string, ExistingLineDecision>();
  for (const line of before) if (!byItem.has(line.itemId)) byItem.set(line.itemId, line);
  return after.map((line) => {
    const previous = byItem.get(line.itemId);
    if (previous) {
      return {
        ...line,
        lineStatus: previous.lineStatus,
        adminNote: previous.adminNote,
        requestedQuantity: requestedOf(previous),
      };
    }
    return { ...line, lineStatus: approved ? 'APPROVED' : 'REQUESTED', adminNote: null, requestedQuantity: line.quantity };
  });
}

/**
 * Een bewerking door het lid zelf. Het formulier toont wat het lid vroeg
 * (`requestedOf`), niet wat het team toekende. Een lijn waarvan het lid het
 * gevraagde aantal niet wijzigde, houdt de beslissing van het team: wat er
 * toegekend is, of ze afgewezen is en waarom. Een gewijzigd aantal of een nieuw
 * item is een nieuwe vraag en staat weer op "aangevraagd".
 *
 * Zonder dit maakte het lid dat enkel een opmerking aanpaste, van "8 van de 12
 * toegekend" gewoon 8 gevraagd, en stond een tap die op was weer aangevraagd,
 * zonder de reden.
 */
export function carryMemberEdit<T extends { itemId: string; quantity: number }>(
  before: ExistingLineDecision[],
  after: T[]
): Array<T & { lineStatus: LineStatus; adminNote: string | null; requestedQuantity: number }> {
  const byItem = new Map<string, ExistingLineDecision>();
  for (const line of before) if (!byItem.has(line.itemId)) byItem.set(line.itemId, line);
  return after.map((line) => {
    const previous = byItem.get(line.itemId);
    if (previous && requestedOf(previous) === line.quantity) {
      return {
        ...line,
        quantity: previous.quantity,
        requestedQuantity: requestedOf(previous),
        lineStatus: previous.lineStatus,
        adminNote: previous.adminNote,
      };
    }
    return { ...line, lineStatus: 'REQUESTED', adminNote: null, requestedQuantity: line.quantity };
  });
}

// ---------------------------------------------------------------------------
// Volledig, deels of niet toegekend (M5)
// ---------------------------------------------------------------------------

/** De hoeveelheden en de beslissing van één lijn. */
export type GrantLine = { lineStatus: LineStatus; quantity: number; requestedQuantity: number | null };

/**
 * `open`: nog niet beslist. `full`: toegekend, minstens zoveel als gevraagd.
 * `partial`: toegekend, minder dan gevraagd. `none`: niet toegekend.
 */
export type LineGrant = 'open' | 'full' | 'partial' | 'none';

/** Wat het lid vroeg. `NULL` (een lijn van voor M5) is "zoveel als er nu staat". */
export function requestedOf(line: { quantity: number; requestedQuantity: number | null }): number {
  return line.requestedQuantity ?? line.quantity;
}

export function lineGrant(line: GrantLine): LineGrant {
  if (line.lineStatus === 'REJECTED') return 'none';
  if (line.lineStatus === 'REQUESTED') return 'open';
  return line.quantity >= requestedOf(line) ? 'full' : 'partial';
}

/**
 * De aanvraag als geheel: volledig als elke lijn volledig is, niet als niets
 * toegekend is, en anders deels. `null` zolang er nog een lijn open staat of er
 * geen materiaallijnen zijn: dan is er nog niets om te tonen.
 */
export function reservationGrant(lines: GrantLine[]): Exclude<LineGrant, 'open'> | null {
  if (lines.length === 0) return null;
  const grants = lines.map(lineGrant);
  if (grants.includes('open')) return null;
  if (grants.every((grant) => grant === 'full')) return 'full';
  if (grants.every((grant) => grant === 'none')) return 'none';
  return 'partial';
}

export const GRANT_LABELS: Record<'nl' | 'en', Record<Exclude<LineGrant, 'open'>, string>> = {
  nl: { full: 'Volledig toegekend', partial: 'Deels toegekend', none: 'Niet toegekend' },
  en: { full: 'Fully granted', partial: 'Partly granted', none: 'Not granted' },
};

/**
 * De korte tekst bij één lijn: "deels: 8 van 12". Kleur alleen zegt niets
 * (WCAG 1.4.1), dus het woord en de aantallen staan er altijd bij.
 *
 * `null` wanneer de lijn niets afwijkends te melden heeft: open en niet
 * aangepast, of toegekend zoals gevraagd. Tien keer "toegekend" onder elkaar is
 * ruis; de aanvraag als geheel draagt dan "Volledig toegekend".
 */
export function lineGrantText(line: GrantLine, locale: 'nl' | 'en' = 'nl'): string | null {
  const grant = lineGrant(line);
  const requested = requestedOf(line);
  const en = locale === 'en';
  switch (grant) {
    case 'open':
      return line.quantity !== requested
        ? en
          ? `${line.quantity} of ${requested} requested`
          : `${line.quantity} van ${requested} gevraagd`
        : null;
    case 'full':
      return line.quantity > requested
        ? en
          ? `granted: ${line.quantity}, ${requested} requested`
          : `toegekend: ${line.quantity}, ${requested} gevraagd`
        : null;
    case 'partial':
      return en ? `partly: ${line.quantity} of ${requested}` : `deels: ${line.quantity} van ${requested}`;
    case 'none':
      return en ? 'not granted' : 'niet toegekend';
  }
}
