'use server';

import { revalidatePath } from 'next/cache';
import type { Prisma } from '@prisma/client';
import { requireManage } from '@/lib/session';
import { writeAudit } from '@/lib/audit';
import { notifyReservation } from '@/lib/uitleen-mail';
import { checkFlesserkeStock, findFlesserkeShortage, flesserkeReserved } from '@/lib/uitleen-server';
import { runSerializable } from '@/lib/tx';
import { confirmNote, confirmOutcome, holdsStock } from '@/lib/flesserke-decision';
import type { LineStatus } from '@/lib/line-grant';
import { flesserkeRequestHref } from '@/lib/request-href';
import { FORM_MESSAGES } from '@/lib/form-messages';
import { revalidateBeheer } from './shared';

// ---------------------------------------------------------------------------
// Flesserke-aanvragen, per lijn beslist (M26)
//
// Het team vinkt elke lijn af, weigert ze of zet er een ander aantal op, en elke
// klik is meteen bewaard: wie de pagina herlaadt of na een collega opent, ziet
// hoever het beslissen staat. Pas "Bevestigen" maakt de aanvraag goedgekeurd of
// afgewezen en mailt het lid.
//
// Tot dan schrijven de lijnacties geen historiekregel. Elke regel van iemand
// anders geeft de aanvrager het merkteken "gewijzigd" (`unseenChanges`), en het
// lid hoort niets te merken van een beslissing die nog niet bevestigd is. Het
// bevestigen schrijft één regel met wat er anders ging dan gevraagd
// (`confirmNote`).
//
// Enkel voor een aanvraag met alleen flesserke. Een oude gemengde aanvraag
// (materiaal én flesserke) blijft op de pagina van de materiaalaanvraag, waar
// "Goedkeuren" de hele aanvraag in één keer beslist.
// ---------------------------------------------------------------------------

/** Wat de pagina na een lijnactie van die lijn moet weten. */
export type FlesserkeLineState = {
  id: string;
  lineStatus: LineStatus;
  quantity: number;
  requestedQuantity: number | null;
  adminNote: string | null;
};

export type FlesserkeLineResult = { ok: true; line: FlesserkeLineState } | { ok: false; error: string };

/** Bovengrens voor één lijn; meer is een tikfout, geen aanvraag. */
const MAX_LINE_QUANTITY = 9999;

const lineStateSelect = {
  id: true,
  lineStatus: true,
  quantity: true,
  requestedQuantity: true,
  adminNote: true,
} satisfies Prisma.UitleenFlesserkeLineSelect;

const LINE_ERRORS = {
  NOT_FOUND: 'Lijn niet gevonden. Herlaad de pagina.',
  LOCKED:
    'Deze aanvraag is al bevestigd. Wil je nog een lijn wijzigen, draai dan eerst de beslissing terug (onderaan, bij Rechtzetten).',
  MIXED: 'Deze aanvraag bevat ook materiaal; beslis ze op de pagina van de materiaalaanvraag.',
} as const;

type LineGuard = keyof typeof LINE_ERRORS;

/** De lijn en haar aanvraag, met de controles die elke lijnactie deelt. */
async function lineForDecision(tx: Prisma.TransactionClient, lineId: string) {
  const line = await tx.uitleenFlesserkeLine.findUnique({
    where: { id: lineId },
    select: {
      ...lineStateSelect,
      flesserkeItemId: true,
      itemName: true,
      reservation: {
        select: { id: true, status: true, _count: { select: { lines: true, depotLines: true } } },
      },
    },
  });
  if (!line) return { error: 'NOT_FOUND' as LineGuard };
  if (line.reservation._count.lines > 0 || line.reservation._count.depotLines > 0) {
    return { error: 'MIXED' as LineGuard };
  }
  if (line.reservation.status !== 'REQUESTED') return { error: 'LOCKED' as LineGuard };
  return { error: null, line };
}

/**
 * Past dit product nog, als deze lijn wordt zoals `next`? Enkel het product van
 * de lijn zelf: een tekort op een andere lijn van dezelfde aanvraag mag deze
 * klik niet tegenhouden. Wat deze aanvraag van het product vasthoudt, telt
 * opnieuw mee; de rest van de aanvraag niet (`excludeReservationId`).
 */
async function itemShortage(
  tx: Prisma.TransactionClient,
  reservationId: string,
  lineId: string,
  flesserkeItemId: string,
  next: { lineStatus: LineStatus; quantity: number }
) {
  const siblings = await tx.uitleenFlesserkeLine.findMany({
    where: { reservationId, flesserkeItemId },
    select: { id: true, flesserkeItemId: true, itemName: true, quantity: true, lineStatus: true },
  });
  const after = siblings.map((sibling) => (sibling.id === lineId ? { ...sibling, ...next } : sibling));
  return checkFlesserkeStock(tx, after.filter(holdsStock), { excludeReservationId: reservationId });
}

function revalidateDecision(reservationId: string) {
  revalidatePath(flesserkeRequestHref(reservationId));
  revalidatePath('/beheer/flesserke/aanvragen');
  // De vrije voorraad verandert mee: een geweigerde lijn geeft meteen vrij.
  revalidatePath('/beheer/flesserke');
  revalidatePath('/flesserke');
}

function shortageMessage(shortage: { itemName: string; available: number }): string {
  return `${FORM_MESSAGES.nl.flesserkeAvailable(shortage.itemName, shortage.available)} Verlaag het aantal of weiger de lijn.`;
}

/**
 * Eén lijn afvinken (APPROVED), weigeren (REJECTED) of terug open zetten
 * (REQUESTED). Een geweigerde lijn opnieuw toekennen neemt weer voorraad in, en
 * doet daarom dezelfde controle als het indienen: intussen kan iemand anders
 * die flessen gevraagd hebben.
 */
export async function setFlesserkeLineStatusAction(
  lineId: string,
  lineStatus: LineStatus
): Promise<FlesserkeLineResult> {
  await requireManage();
  if (lineStatus !== 'REQUESTED' && lineStatus !== 'APPROVED' && lineStatus !== 'REJECTED') {
    return { ok: false, error: 'Onbekende beslissing.' };
  }

  const outcome = await runSerializable(async (tx) => {
    const found = await lineForDecision(tx, lineId);
    if (found.error) return { error: found.error };
    const { line } = found;
    if (line.lineStatus === lineStatus) return { error: null, line, reservationId: line.reservation.id };
    if (line.lineStatus === 'REJECTED') {
      const shortage = await itemShortage(tx, line.reservation.id, line.id, line.flesserkeItemId, {
        lineStatus,
        quantity: line.quantity,
      });
      if (shortage) return { error: 'NO_STOCK' as const, shortage };
    }
    const updated = await tx.uitleenFlesserkeLine.update({
      where: { id: lineId },
      data: { lineStatus },
      select: lineStateSelect,
    });
    return { error: null, line: updated, reservationId: line.reservation.id };
  });

  if (outcome.error === 'NO_STOCK') return { ok: false, error: shortageMessage(outcome.shortage) };
  if (outcome.error) return { ok: false, error: LINE_ERRORS[outcome.error] };
  revalidateDecision(outcome.reservationId);
  return { ok: true, line: stateOf(outcome.line) };
}

/**
 * Het toegekende aantal van één lijn. Wat het lid vroeg, blijft staan
 * (`requestedQuantity`, bij de eerste aanpassing vastgezet). Hoger dan gevraagd
 * mag, met dezelfde voorraadcontrole als het indienen: flesserke houdt vast
 * vanaf het indienen (M3). Lager geeft meteen vrij.
 *
 * Het aantal verandert de beslissing niet: een open lijn met een ander aantal
 * blijft open, en gaat bij het bevestigen mee met dat aantal.
 */
export async function setFlesserkeLineQuantityAction(lineId: string, quantity: number): Promise<FlesserkeLineResult> {
  await requireManage();
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
    return { ok: false, error: 'Kies een aantal van minstens 1. Wil je niets geven, weiger dan de lijn.' };
  }

  const outcome = await runSerializable(async (tx) => {
    const found = await lineForDecision(tx, lineId);
    if (found.error) return { error: found.error };
    const { line } = found;
    if (line.lineStatus === 'REJECTED') return { error: 'REJECTED' as const };
    if (line.quantity === quantity) return { error: null, line, reservationId: line.reservation.id };
    if (quantity > line.quantity) {
      const shortage = await itemShortage(tx, line.reservation.id, line.id, line.flesserkeItemId, {
        lineStatus: line.lineStatus,
        quantity,
      });
      if (shortage) return { error: 'NO_STOCK' as const, shortage };
    }
    const updated = await tx.uitleenFlesserkeLine.update({
      where: { id: lineId },
      data: { quantity, requestedQuantity: line.requestedQuantity ?? line.quantity },
      select: lineStateSelect,
    });
    return { error: null, line: updated, reservationId: line.reservation.id };
  });

  if (outcome.error === 'NO_STOCK') return { ok: false, error: shortageMessage(outcome.shortage) };
  if (outcome.error === 'REJECTED') {
    return { ok: false, error: 'Deze lijn is geweigerd; vink ze eerst aan om een aantal te geven.' };
  }
  if (outcome.error) return { ok: false, error: LINE_ERRORS[outcome.error] };
  revalidateDecision(outcome.reservationId);
  return { ok: true, line: stateOf(outcome.line) };
}

/**
 * De nota van Logistiek bij één lijn ("nog 4 in de kelder", of waarom ze
 * geweigerd is). Het lid ziet ze na het bevestigen, op het scherm en in de mail.
 */
export async function setFlesserkeLineNoteAction(lineId: string, adminNote: string): Promise<FlesserkeLineResult> {
  await requireManage();
  const note = String(adminNote ?? '')
    .trim()
    .slice(0, 500);

  const outcome = await runSerializable(async (tx) => {
    const found = await lineForDecision(tx, lineId);
    if (found.error) return { error: found.error };
    const updated = await tx.uitleenFlesserkeLine.update({
      where: { id: lineId },
      data: { adminNote: note || null },
      select: lineStateSelect,
    });
    return { error: null, line: updated, reservationId: found.line.reservation.id };
  });

  if (outcome.error) return { ok: false, error: LINE_ERRORS[outcome.error] };
  revalidatePath(flesserkeRequestHref(outcome.reservationId));
  return { ok: true, line: stateOf(outcome.line) };
}

function stateOf(line: FlesserkeLineState): FlesserkeLineState {
  return {
    id: line.id,
    lineStatus: line.lineStatus,
    quantity: line.quantity,
    requestedQuantity: line.requestedQuantity,
    adminNote: line.adminNote,
  };
}

const CONFIRM_ERRORS = {
  NOT_FOUND: 'Aanvraag niet gevonden.',
  NOT_REQUESTED: 'Deze aanvraag is al beslist. Herlaad de pagina.',
  MIXED: LINE_ERRORS.MIXED,
  EMPTY: 'Deze aanvraag heeft geen lijnen; er valt niets te bevestigen.',
  NOTE_REQUIRED:
    'Elke lijn is geweigerd, dus de aanvraag wordt afgewezen. Geef een reden mee; het lid ziet die bij de aanvraag en in de mail.',
} as const;

/**
 * "Bevestigen": de beslissing per lijn wordt de beslissing over de aanvraag.
 *
 * - Minstens één lijn gaat mee: goedgekeurd, met de toegekende aantallen. Wat
 *   nog open stond, gaat mee zoals het staat (zoals "Goedkeuren" bij
 *   materiaal). De voorraadcontrole is die van het goedkeuren: wie eerder
 *   aanvroeg of al goedgekeurd is, gaat voor (`requestedBefore`).
 * - Elke lijn geweigerd: afgewezen, en dan is `note` de verplichte reden.
 *
 * Het lid krijgt de mail die het nu ook krijgt (goedgekeurd of afgewezen), ná
 * de transactie.
 */
export async function confirmFlesserkeRequestAction(
  reservationId: string,
  input: { note: string }
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const session = await requireManage();
  const note = String(input?.note ?? '')
    .trim()
    .slice(0, 1000);

  const outcome = await runSerializable(async (tx) => {
    const reservation = await tx.uitleenReservation.findUnique({
      where: { id: reservationId, owner: 'LOGISTIEK' },
      select: {
        id: true,
        status: true,
        createdAt: true,
        _count: { select: { lines: true, depotLines: true } },
        flesserkeLines: {
          select: {
            id: true,
            flesserkeItemId: true,
            itemName: true,
            quantity: true,
            requestedQuantity: true,
            lineStatus: true,
            item: { select: { name: true, quantity: true } },
          },
        },
      },
    });
    if (!reservation) return { error: 'NOT_FOUND' as const };
    if (reservation._count.lines > 0 || reservation._count.depotLines > 0) return { error: 'MIXED' as const };
    if (reservation.status !== 'REQUESTED') return { error: 'NOT_REQUESTED' as const };

    const decision = confirmOutcome(reservation.flesserkeLines);
    if (decision.kind === 'EMPTY') return { error: 'EMPTY' as const };

    if (decision.kind === 'REJECT') {
      if (!note) return { error: 'NOTE_REQUIRED' as const };
      await tx.uitleenReservation.update({
        where: { id: reservation.id },
        data: { status: 'REJECTED', adminNote: note, decidedAt: new Date(), decidedById: session.user.id },
      });
      await writeAudit(
        tx,
        { reservationId: reservation.id },
        {
          kind: 'STATUS_CHANGED',
          fromStatus: 'REQUESTED',
          toStatus: 'REJECTED',
          note: `elke lijn geweigerd; reden: ${note}`,
          actorId: session.user.id,
        }
      );
      return { error: null, event: 'REJECTED' as const, granted: 0, total: reservation.flesserkeLines.length };
    }

    const holding = reservation.flesserkeLines.filter(holdsStock);
    const reserved = await flesserkeReserved(tx, {
      excludeReservationId: reservation.id,
      requestedBefore: reservation.createdAt,
    });
    const stock = new Map(
      holding.map((line) => [line.flesserkeItemId, { name: line.item.name, quantity: line.item.quantity }])
    );
    const shortage = findFlesserkeShortage(holding, stock, reserved);
    if (shortage) return { error: 'NO_STOCK' as const, shortage };

    await tx.uitleenReservation.update({
      where: { id: reservation.id },
      data: {
        status: 'APPROVED',
        // Flesserke is voor de interne werking en wordt niet aangerekend; zie
        // `DecisionForms`, dat voor een interne aanvraag dezelfde waarde zet.
        paymentMode: 'OFFLINE',
        adminNote: note || null,
        decidedAt: new Date(),
        decidedById: session.user.id,
      },
    });
    // Wat nog open stond, gaat mee zoals het staat; geweigerd blijft geweigerd.
    await tx.uitleenFlesserkeLine.updateMany({
      where: { reservationId: reservation.id, lineStatus: 'REQUESTED' },
      data: { lineStatus: 'APPROVED' },
    });
    const summary = confirmNote(
      reservation.flesserkeLines.map((line) => ({
        ...line,
        lineStatus: line.lineStatus === 'REQUESTED' ? ('APPROVED' as const) : line.lineStatus,
      }))
    );
    await writeAudit(
      tx,
      { reservationId: reservation.id },
      {
        kind: 'STATUS_CHANGED',
        fromStatus: 'REQUESTED',
        toStatus: 'APPROVED',
        note: summary ?? undefined,
        actorId: session.user.id,
      }
    );
    return {
      error: null,
      event: 'APPROVED' as const,
      granted: decision.granted,
      total: reservation.flesserkeLines.length,
    };
  });

  if (outcome.error === 'NO_STOCK') {
    return {
      ok: false,
      error: `${FORM_MESSAGES.nl.flesserkeAvailable(outcome.shortage.itemName, outcome.shortage.available)} Wat eerder aangevraagd of goedgekeurd werd, gaat voor. Verlaag het aantal of weiger de lijn.`,
    };
  }
  if (outcome.error) return { ok: false, error: CONFIRM_ERRORS[outcome.error] };

  // Pas na de transactie: een mail over een beslissing die door een rollback
  // niet doorging, is erger dan geen mail.
  await notifyReservation(reservationId, outcome.event, outcome.event === 'REJECTED' ? note : null, {
    actorId: session.user.id,
  });
  revalidateBeheer();
  revalidateDecision(reservationId);
  revalidatePath(`/reservaties/${reservationId}`);
  return {
    ok: true,
    message:
      outcome.event === 'REJECTED'
        ? 'Aanvraag afgewezen. Het lid krijgt een mail met de reden.'
        : outcome.granted === outcome.total
          ? 'Aanvraag goedgekeurd. Het lid krijgt een mail.'
          : `Aanvraag goedgekeurd: ${outcome.granted} van de ${outcome.total} producten toegekend. Het lid krijgt een mail.`,
  };
}

/**
 * De hele aanvraag afwijzen, wat de lijnen ook zeggen ("dubbel ingediend").
 * Elke lijn wordt geweigerd, zodat het lid nergens een product als toegekend
 * ziet staan; "Afwijzing terugdraaien" zet ze terug open
 * (`reopenReservationAction`).
 */
export async function rejectFlesserkeRequestAction(
  reservationId: string,
  reason: string
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const session = await requireManage();
  const note = String(reason ?? '')
    .trim()
    .slice(0, 1000);
  if (!note) return { ok: false, error: 'Geef een reden mee; het lid ziet die bij de aanvraag en in de mail.' };

  const outcome = await runSerializable(async (tx) => {
    const reservation = await tx.uitleenReservation.findUnique({
      where: { id: reservationId, owner: 'LOGISTIEK' },
      select: { id: true, status: true, _count: { select: { lines: true, depotLines: true } } },
    });
    if (!reservation) return 'NOT_FOUND' as const;
    if (reservation._count.lines > 0 || reservation._count.depotLines > 0) return 'MIXED' as const;
    if (reservation.status !== 'REQUESTED') return 'NOT_REQUESTED' as const;
    await tx.uitleenReservation.update({
      where: { id: reservation.id },
      data: { status: 'REJECTED', adminNote: note, decidedAt: new Date(), decidedById: session.user.id },
    });
    await tx.uitleenFlesserkeLine.updateMany({ where: { reservationId }, data: { lineStatus: 'REJECTED' } });
    await writeAudit(
      tx,
      { reservationId },
      {
        kind: 'STATUS_CHANGED',
        fromStatus: 'REQUESTED',
        toStatus: 'REJECTED',
        note: `reden: ${note}`,
        actorId: session.user.id,
      }
    );
    return null;
  });
  if (outcome) return { ok: false, error: CONFIRM_ERRORS[outcome] };

  await notifyReservation(reservationId, 'REJECTED', note, { actorId: session.user.id });
  revalidateBeheer();
  revalidateDecision(reservationId);
  revalidatePath(`/reservaties/${reservationId}`);
  return { ok: true, message: 'Aanvraag afgewezen. Het lid krijgt een mail met de reden.' };
}
