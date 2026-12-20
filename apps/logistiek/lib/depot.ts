/**
 * Aanvragen uit het depot van de provincie (D14), los van de database (getest
 * in `test/depot.test.ts`). Ook in de browser te gebruiken: geen `server-only`.
 *
 * Het depot is de uitleendienst van de provincie Vlaams-Brabant. Een post vraagt
 * er iets uit aan op /materiaal, bron Depot (D15), in dezelfde aanvraag als
 * materiaal uit de loods; Logistiek keurt goed, bestelt het zelf op de site
 * van de provincie met het account van VTK, haalt het op aan een balie en zet
 * het in de loods. Zie docs/provincie-uitleendienst.md.
 */

import { todayDateOnly } from './uitleen';
import { carryMemberEdit, type LineStatus } from './line-grant';

/**
 * Drie weken op voorhand (D14, de How to logi). Enkel een waarschuwing: later
 * aanvragen mag, het team ziet dan dat het kort dag is.
 */
export const DEPOT_LEAD_DAYS = 21;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Hoeveel hele dagen tussen de dag van aanvragen (Belgische kalender) en de
 * afhaaldag. `pickupDate` is een datum zonder uur (UTC-middernacht), zoals in
 * de database; `requestedAt` een echt tijdstip. Op de Brusselse kalender, zodat
 * een aanvraag om 23:30 niet als de dag erna telt (of omgekeerd in de zomer).
 */
export function depotDaysAhead(pickupDate: Date, requestedAt: Date): number {
  return Math.round((pickupDate.getTime() - todayDateOnly(requestedAt).getTime()) / DAY_MS);
}

/** Kort dag: minder dan drie weken tussen aanvragen en afhalen. */
export function depotShortNotice(pickupDate: Date, requestedAt: Date = new Date()): boolean {
  return depotDaysAhead(pickupDate, requestedAt) < DEPOT_LEAD_DAYS;
}

export type DepotQuantityProblem = 'MIN' | 'MAX';

/**
 * Mag dit aantal? Minstens één, en niet meer dan wat de provincie per klant
 * uitleent (`maxPerCustomer`, `null` = geen maximum).
 */
export function depotQuantityProblem(quantity: number, maxPerCustomer: number | null): DepotQuantityProblem | null {
  if (!Number.isInteger(quantity) || quantity < 1) return 'MIN';
  if (maxPerCustomer !== null && maxPerCustomer > 0 && quantity > maxPerCustomer) return 'MAX';
  return null;
}

/** Een depotlijn zoals de lijst "Te bestellen" ze nodig heeft. */
export type DepotOrderLine = {
  id: string;
  reservationId: string;
  itemName: string;
  rentMagicId: string;
  quantity: number;
  warehouse: string | null;
  lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED';
  orderedAt: Date | null;
  reservation: {
    status: string;
    eventName: string;
    requester: string;
    pickupDate: Date;
    returnDate: Date;
  };
};

/** Een balie met wat er daar besteld moet worden. `warehouse` leeg = nog geen balie gekozen. */
export type DepotOrderGroup<T extends DepotOrderLine = DepotOrderLine> = {
  warehouse: string | null;
  lines: T[];
};

/**
 * Staat deze lijn op de lijst "Te bestellen"? Toegekend, op een aanvraag die
 * goedgekeurd is en nog niet afgehaald, en nog niet besteld. Een afgehaalde
 * aanvraag is al besteld geweest, ook als niemand het vinkje zette.
 */
export function isDepotToOrder(line: Pick<DepotOrderLine, 'lineStatus' | 'orderedAt' | 'reservation'>): boolean {
  return line.lineStatus === 'APPROVED' && line.orderedAt === null && line.reservation.status === 'APPROVED';
}

const WAREHOUSE_ORDER = ['Leuven', 'Bekkevoort', 'Asse'];

/**
 * Wat er nog besteld moet worden, per balie: zo kopieert Logistiek het in één
 * keer naar de site van de provincie, waar je per balie en per periode bestelt.
 * Balies in de volgorde van de provincie, "nog geen balie" achteraan; binnen een
 * balie de vroegste afhaling eerst.
 */
export function depotToOrderGroups<T extends DepotOrderLine>(lines: T[]): DepotOrderGroup<T>[] {
  const groups = new Map<string | null, T[]>();
  for (const line of lines) {
    if (!isDepotToOrder(line)) continue;
    const key = line.warehouse && line.warehouse.trim() ? line.warehouse : null;
    const list = groups.get(key) ?? [];
    list.push(line);
    groups.set(key, list);
  }
  const rank = (warehouse: string | null) => {
    if (warehouse === null) return WAREHOUSE_ORDER.length + 1;
    const index = WAREHOUSE_ORDER.indexOf(warehouse);
    return index === -1 ? WAREHOUSE_ORDER.length : index;
  };
  return [...groups.entries()]
    .map(([warehouse, list]) => ({
      warehouse,
      lines: [...list].sort(
        (a, b) =>
          a.reservation.pickupDate.getTime() - b.reservation.pickupDate.getTime() ||
          a.itemName.localeCompare(b.itemName, 'nl')
      ),
    }))
    .sort((a, b) => rank(a.warehouse) - rank(b.warehouse) || (a.warehouse ?? '').localeCompare(b.warehouse ?? '', 'nl'));
}

function dayLabel(date: Date): string {
  return new Intl.DateTimeFormat('nl-BE', { timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric' }).format(
    date
  );
}

/**
 * De lijst als platte tekst, om te plakken in een notitie of naast de site van
 * de provincie. Per balie een kop, per lijn aantal, artikel, nummer, periode en
 * voor wie.
 */
export function depotToOrderText(groups: DepotOrderGroup[]): string {
  return groups
    .map((group) =>
      [
        group.warehouse ? `Balie ${group.warehouse}` : 'Nog geen balie gekozen',
        ...group.lines.map(
          (line) =>
            `- ${line.quantity}x ${line.itemName} (nr. ${line.rentMagicId}), ${dayLabel(line.reservation.pickupDate)} tot ${dayLabel(
              line.reservation.returnDate
            )}, ${line.reservation.requester}: ${line.reservation.eventName}`
        ),
      ].join('\n')
    )
    .join('\n\n');
}

// ---------------------------------------------------------------------------
// Een bewerking door het lid (D15)
// ---------------------------------------------------------------------------

/** Een depotlijn zoals ze voor de bewerking op de aanvraag stond. */
export type ExistingDepotLine = {
  id: string;
  provincieItemId: string;
  itemName: string;
  quantity: number;
  requestedQuantity: number | null;
  lineStatus: LineStatus;
  adminNote: string | null;
  warehouse: string | null;
  orderedAt: Date | null;
};

export type DepotLineAfterEdit<T> = T & {
  requestedQuantity: number;
  lineStatus: LineStatus;
  adminNote: string | null;
  warehouse: string | null;
};

export type DepotMemberEditPlan<T> =
  | {
      ok: true;
      /** Lijnen die blijven zoals ze zijn: al besteld bij de provincie. */
      keepIds: string[];
      /** Lijnen die weg mogen; `creates` zet ze terug zoals het lid ze nu wil. */
      removeIds: string[];
      creates: Array<DepotLineAfterEdit<T>>;
    }
  /** Een artikel dat het lid wijzigt, is intussen besteld bij de provincie. */
  | { ok: false; itemName: string };

/**
 * Wat een bewerking door het lid met de depotlijnen doet, los van de database
 * (getest in `test/depot.test.ts`).
 *
 * - **Wat al besteld is bij de provincie, blijft staan zoals het is**, ook als
 *   het lid het weghaalde of een ander aantal vroeg: wat besteld is, verandert
 *   niet met een klik hier. Het formulier toont zo'n lijn zonder knoppen en
 *   zegt waarom. `orderedAtStart` zijn de artikels die besteld waren toen de
 *   actie begon; de actie haalt die al uit de invoer.
 * - **De rest volgt dezelfde regels als een lijn uit de loods**
 *   (`carryMemberEdit`): een ongewijzigd gevraagd aantal houdt de beslissing en
 *   de nota van het team, een ander aantal of een nieuw artikel is weer
 *   aangevraagd. De balie die Logistiek koos, blijft bij het artikel.
 * - Werd een artikel dat het lid nog wijzigt intussen besteld (tussen het lezen
 *   en de transactie), dan gaat de bewerking niet door: herladen toont het.
 */
export function planDepotMemberEdit<T extends { provincieItemId: string; quantity: number }>(
  before: ExistingDepotLine[],
  after: T[],
  orderedAtStart: ReadonlySet<string>
): DepotMemberEditPlan<T> {
  const kept = before.filter((line) => line.orderedAt !== null || orderedAtStart.has(line.provincieItemId));
  const keptItems = new Map(kept.map((line) => [line.provincieItemId, line]));
  const clash = after.find((line) => keptItems.has(line.provincieItemId));
  if (clash) return { ok: false, itemName: keptItems.get(clash.provincieItemId)!.itemName };

  const open = before.filter((line) => !keptItems.has(line.provincieItemId));
  const warehouseOf = new Map(open.map((line) => [line.provincieItemId, line.warehouse]));
  const carried = carryMemberEdit(
    open.map((line) => ({
      itemId: line.provincieItemId,
      quantity: line.quantity,
      requestedQuantity: line.requestedQuantity,
      lineStatus: line.lineStatus,
      adminNote: line.adminNote,
    })),
    after.map((line) => ({ ...line, itemId: line.provincieItemId }))
  );
  return {
    ok: true,
    keepIds: kept.map((line) => line.id),
    removeIds: open.map((line) => line.id),
    // `itemId` was enkel de sleutel voor `carryMemberEdit`; een depotlijn kent
    // alleen `provincieItemId`.
    creates: carried.map(
      ({ itemId, ...line }) => ({ ...line, warehouse: warehouseOf.get(itemId) ?? null }) as unknown as DepotLineAfterEdit<T>
    ),
  };
}
