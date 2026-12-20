/**
 * Beslissen per flesserke-lijn (M26), los van de database (puur, getest in
 * `test/flesserke-decision.test.ts`).
 *
 * Een flesserke-lijn draagt sinds december 2026 dezelfde drie velden als een
 * materiaallijn: `lineStatus`, `adminNote` en `requestedQuantity`. Het team
 * vinkt elke lijn af, weigert ze of zet er een ander aantal op, en dat wordt
 * meteen bewaard. Pas "Bevestigen" maakt de aanvraag goedgekeurd of afgewezen;
 * tot dan ziet het lid niets veranderen.
 */

import type { UitleenReservationStatus } from '@prisma/client';
import { carryLineDecisions, carryMemberEdit, requestedOf, type LineStatus } from './line-grant';

/**
 * Prisma-filter voor een lijn die voorraad vasthoudt en meegaat: alles behalve
 * een geweigerde. Elke plek die flesserke optelt (gereserveerd, verbruik,
 * klaarzetlijst, printblad, weekoverzicht) filtert hiermee, zodat een
 * geweigerde lijn nergens meetelt en een verlaagd aantal overal het nieuwe is.
 *
 * Een lijn van vóór M26 is APPROVED of REQUESTED (zie de migratie), en telt dus
 * mee zoals voordien.
 */
export const HOLDING_FLESSERKE_LINE = { lineStatus: { not: 'REJECTED' as const } };

/** Houdt deze lijn voorraad vast? Hetzelfde als {@link HOLDING_FLESSERKE_LINE}. */
export function holdsStock(line: { lineStatus: LineStatus }): boolean {
  return line.lineStatus !== 'REJECTED';
}

export type FlesserkeDecisionLine = {
  itemName: string;
  /** Wat toegekend is. */
  quantity: number;
  /** Wat het lid vroeg; `null` bij een lijn van voor M26 (gelijk aan `quantity`). */
  requestedQuantity: number | null;
  lineStatus: LineStatus;
};

/** Hoever het team is: hoeveel lijnen afgevinkt, geweigerd en nog open. */
export function decisionProgress(lines: ReadonlyArray<{ lineStatus: LineStatus }>) {
  const approved = lines.filter((line) => line.lineStatus === 'APPROVED').length;
  const rejected = lines.filter((line) => line.lineStatus === 'REJECTED').length;
  const open = lines.length - approved - rejected;
  return { total: lines.length, approved, rejected, open, decided: approved + rejected };
}

/**
 * Wat "Bevestigen" met de aanvraag doet.
 *
 * - `REJECT`: elke lijn is geweigerd. Dan is het een afwijzing, met een reden;
 *   een goedkeuring met een lege lijst zou het lid een aanvraag laten afhalen
 *   waarin niets zit. Zelfde regel als bij materiaal ("Alles weigeren is geen
 *   goedkeuring", `ALL_REJECTED`).
 * - `APPROVE`: minstens één lijn gaat mee. Wat nog open stond, gaat mee zoals
 *   het nu staat, net zoals "Goedkeuren" bij materiaal elke open lijn
 *   toekent; het bevestigingsvenster noemt die lijnen.
 * - `EMPTY`: een aanvraag zonder lijnen; niets te bevestigen.
 */
export type ConfirmOutcome =
  | { kind: 'EMPTY' }
  | { kind: 'REJECT' }
  | { kind: 'APPROVE'; granted: number; rejected: number; openGranted: number };

export function confirmOutcome(lines: ReadonlyArray<{ lineStatus: LineStatus }>): ConfirmOutcome {
  if (lines.length === 0) return { kind: 'EMPTY' };
  const progress = decisionProgress(lines);
  if (progress.rejected === progress.total) return { kind: 'REJECT' };
  return {
    kind: 'APPROVE',
    granted: progress.total - progress.rejected,
    rejected: progress.rejected,
    openGranted: progress.open,
  };
}

/**
 * De regel in de historiek bij het bevestigen: wat er niet of anders dan
 * gevraagd toegekend is. `null` wanneer alles ging zoals gevraagd.
 *
 * "1 van de 3 producten niet toegekend (Chips); Jupiler: 4 van 6"
 */
export function confirmNote(lines: ReadonlyArray<FlesserkeDecisionLine>): string | null {
  const rejected = lines.filter((line) => line.lineStatus === 'REJECTED');
  const changed = lines.filter((line) => holdsStock(line) && line.quantity !== requestedOf(line));
  const parts: string[] = [];
  if (rejected.length > 0) {
    parts.push(
      `${rejected.length} van de ${lines.length} ${lines.length === 1 ? 'product' : 'producten'} niet toegekend (${rejected
        .map((line) => line.itemName)
        .join(', ')})`
    );
  }
  for (const line of changed) parts.push(`${line.itemName}: ${line.quantity} van ${requestedOf(line)}`);
  return parts.length > 0 ? parts.join('; ') : null;
}

/**
 * Statussen waarin het lid de beslissing per lijn ziet. Zolang de aanvraag open
 * staat, ziet het lid wat het vroeg en niets van wat het team al afvinkte of
 * aanpaste (M26: "tot Bevestigen verandert er niets voor het lid"). Een
 * geannuleerde aanvraag is nooit beslist.
 */
const MEMBER_DECIDED: ReadonlyArray<UitleenReservationStatus> = ['APPROVED', 'PICKED_UP', 'RETURNED', 'REJECTED'];

export function memberSeesDecision(status: UitleenReservationStatus): boolean {
  return MEMBER_DECIDED.includes(status);
}

/**
 * De flesserke-lijnen zoals het lid ze ziet: `shown` is het aantal op het
 * scherm, in de lijst en in het overzicht van het evenement.
 *
 * - Open (of geannuleerd): alles zoals gevraagd, niets geweigerd.
 * - Afgewezen: niets gaat mee, wat de lijnen ook zeggen. Een gemengde
 *   aanvraag die bij materiaal in haar geheel afgewezen werd, laat haar
 *   flesserke-lijnen staan zoals ze waren.
 * - Goedgekeurd, afgehaald of teruggebracht: wat meegaat met het toegekende
 *   aantal, en de geweigerde apart.
 */
export type GrantedLine = Pick<FlesserkeDecisionLine, 'quantity' | 'requestedQuantity' | 'lineStatus'>;

export function memberFlesserkeLines<L extends GrantedLine>(
  status: UitleenReservationStatus,
  lines: ReadonlyArray<L>
): { decided: boolean; granted: Array<L & { shown: number }>; refused: Array<L & { shown: number }> } {
  if (!memberSeesDecision(status)) {
    return { decided: false, granted: lines.map((line) => ({ ...line, shown: requestedOf(line) })), refused: [] };
  }
  if (status === 'REJECTED') {
    return { decided: true, granted: [], refused: lines.map((line) => ({ ...line, shown: requestedOf(line) })) };
  }
  return {
    decided: true,
    granted: lines.filter(holdsStock).map((line) => ({ ...line, shown: line.quantity })),
    refused: lines.filter((line) => !holdsStock(line)).map((line) => ({ ...line, shown: requestedOf(line) })),
  };
}

/** Een flesserke-lijn zoals ze voor een bewerking op de aanvraag stond. */
export type ExistingFlesserkeLine = {
  flesserkeItemId: string;
  quantity: number;
  requestedQuantity: number | null;
  lineStatus: LineStatus;
  adminNote: string | null;
};

type WithItem<T> = T & { itemId: string };

function toItemKeyed<T extends { flesserkeItemId: string }>(lines: ReadonlyArray<T>): Array<WithItem<T>> {
  return lines.map((line) => ({ ...line, itemId: line.flesserkeItemId }));
}

function withoutItemKey<T extends { itemId: string }>(line: T): Omit<T, 'itemId'> {
  const rest: Partial<T> = { ...line };
  delete rest.itemId;
  return rest as Omit<T, 'itemId'>;
}

/**
 * Een bewerking door het lid van een open flesserke-aanvraag: dezelfde regels
 * als een materiaallijn (`carryMemberEdit`). Een product waarvan het lid het
 * gevraagde aantal niet wijzigde, houdt wat het team er al mee deed (afgevinkt,
 * geweigerd, een ander aantal, de nota); een gewijzigd aantal of een nieuw
 * product is een nieuwe vraag en staat weer open.
 */
export function carryFlesserkeMemberEdit<T extends { flesserkeItemId: string; quantity: number }>(
  before: ReadonlyArray<ExistingFlesserkeLine>,
  after: ReadonlyArray<T>
): Array<T & { lineStatus: LineStatus; adminNote: string | null; requestedQuantity: number }> {
  return carryMemberEdit(toItemKeyed(before), toItemKeyed(after)).map(withoutItemKey) as Array<
    T & { lineStatus: LineStatus; adminNote: string | null; requestedQuantity: number }
  >;
}

/**
 * Een bewerking door het team van de hele aanvraag ("Aanvraag bewerken"): de
 * beslissing, de nota en wat het lid vroeg blijven per product staan
 * (`carryLineDecisions`). Een product dat het team toevoegt aan een
 * goedgekeurde aanvraag, is meteen toegekend.
 */
export function carryFlesserkeTeamEdit<T extends { flesserkeItemId: string; quantity: number }>(
  before: ReadonlyArray<ExistingFlesserkeLine>,
  after: ReadonlyArray<T>,
  approved: boolean
): Array<T & { lineStatus: LineStatus; adminNote: string | null; requestedQuantity: number }> {
  return carryLineDecisions(toItemKeyed(before), toItemKeyed(after), approved).map(withoutItemKey) as Array<
    T & { lineStatus: LineStatus; adminNote: string | null; requestedQuantity: number }
  >;
}

/**
 * Wat de migratie `20261220195656_uitleen_flesserke_lijnbeslissing` aan een
 * bestaande lijn gaf, als functie: de beslissing volgt de aanvraag, want tot
 * dan werd een flesserke-aanvraag in haar geheel beslist. De SQL in de
 * migratie is de waarheid; deze functie legt dezelfde regel vast in een test.
 */
export function backfilledLineStatus(status: UitleenReservationStatus): LineStatus {
  if (status === 'APPROVED' || status === 'PICKED_UP' || status === 'RETURNED') return 'APPROVED';
  if (status === 'REJECTED') return 'REJECTED';
  return 'REQUESTED';
}
