'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@vtk/db';
import { requireManage } from '@/lib/session';
import { writeAudit } from '@/lib/audit';
import { notifyReservation } from '@/lib/uitleen-mail';
import { depotQuantityProblem } from '@/lib/depot';
import type { ActionResult } from '@/app/actions/uitleen';

// ---------------------------------------------------------------------------
// Aanvragen uit het depot van de provincie (D14)
//
// Per lijn: het aantal, toekennen of niet, de balie en het vinkje "besteld bij
// de provincie". De site bestelt zelf niets: Logistiek doet dat op hun site met
// het account van VTK, en zet hier daarna het vinkje.
// ---------------------------------------------------------------------------

function revalidateDepot(reservationId: string) {
  revalidatePath(`/beheer/aanvragen/${reservationId}`);
  revalidatePath('/beheer/aanvragen');
  revalidatePath(`/reservaties/${reservationId}`);
  revalidatePath('/reservaties');
}

const OPEN_STATUSES = ['REQUESTED', 'APPROVED'];

async function lineWithReservation(lineId: string) {
  return prisma.uitleenDepotLine.findUnique({
    where: { id: lineId },
    include: {
      provincieItem: { select: { maxPerCustomer: true, warehouses: true } },
      reservation: { select: { id: true, status: true } },
    },
  });
}

/**
 * Het aantal, de beslissing en de nota van één depotlijn, in één keer (zoals
 * `saveLineDecisionAction` en `saveLineQuantityAction` voor materiaal van VTK).
 *
 * Wat het lid vroeg, blijft in `requestedQuantity` staan. Een lijn die al
 * besteld is, ligt vast: wie dan nog iets wil wijzigen, doet dat eerst bij de
 * provincie en zet het vinkje uit.
 */
export async function saveDepotLineAction(
  lineId: string,
  input: { quantity: number; lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED'; adminNote: string }
): Promise<ActionResult> {
  const session = await requireManage();
  const line = await lineWithReservation(lineId);
  if (!line) return { ok: false, error: 'Lijn niet gevonden.' };
  const reservation = line.reservation;
  if (!OPEN_STATUSES.includes(reservation.status)) {
    return { ok: false, error: 'Deze aanvraag is afgehaald of afgehandeld; de lijn ligt vast.' };
  }
  if (line.orderedAt) {
    return { ok: false, error: 'Dit artikel is al besteld bij de provincie. Zet eerst "Besteld" uit.' };
  }
  const problem = depotQuantityProblem(input.quantity, line.provincieItem.maxPerCustomer);
  if (problem === 'MIN') {
    return { ok: false, error: 'Kies een aantal van minstens 1. Wil je niets toekennen, kies dan "Niet toekennen".' };
  }
  if (problem === 'MAX') {
    return {
      ok: false,
      error: `De provincie leent hoogstens ${line.provincieItem.maxPerCustomer} stuks per keer uit.`,
    };
  }

  const adminNote = input.adminNote.trim().slice(0, 500);
  // Zoals bij materiaal: voor het goedkeuren blijft een lijn "aangevraagd", enkel
  // "niet toekennen" is dan al een beslissing.
  const decided = reservation.status !== 'REQUESTED';
  const lineStatus = input.lineStatus === 'REJECTED' ? 'REJECTED' : decided ? 'APPROVED' : 'REQUESTED';
  const requestedQuantity = line.requestedQuantity ?? line.quantity;

  const changes: string[] = [];
  if (input.quantity !== line.quantity) {
    changes.push(
      `${line.itemName} (depot): ${line.quantity} → ${input.quantity}${
        input.quantity !== requestedQuantity ? ` (${requestedQuantity} gevraagd)` : ''
      }`
    );
  }
  if (lineStatus !== line.lineStatus) {
    changes.push(
      lineStatus === 'REJECTED'
        ? `Niet toegekend: ${input.quantity}× ${line.itemName} (depot)${adminNote ? ` (${adminNote})` : ''}`
        : `Toch toegekend: ${input.quantity}× ${line.itemName} (depot)`
    );
  }
  if (changes.length === 0 && adminNote === (line.adminNote ?? '')) {
    return { ok: true, message: 'Er was niets gewijzigd.' };
  }

  await prisma.$transaction(async (tx) => {
    await tx.uitleenDepotLine.update({
      where: { id: lineId },
      data: {
        quantity: input.quantity,
        requestedQuantity,
        lineStatus,
        adminNote: adminNote || null,
        // Een ander aantal maakt Klaar en Mee (Logikot, M28) onwaar, zoals bij
        // een lijn uit de loods.
        ...(input.quantity !== line.quantity
          ? { preparedAt: null, preparedById: null, takenAt: null, takenById: null }
          : {}),
      },
    });
    if (changes.length > 0) {
      await writeAudit(tx, { reservationId: reservation.id }, {
        kind: 'EDITED',
        note: changes.join('; '),
        actorId: session.user.id,
      });
    }
  });

  // Na het goedkeuren hoort het lid het meteen; ervoor staat het in de
  // goedkeuringsmail, zoals bij materiaal van VTK.
  if (reservation.status === 'APPROVED' && changes.length > 0) {
    await notifyReservation(reservation.id, 'EDITED', changes.join('; '), { actorId: session.user.id });
  }
  revalidateDepot(reservation.id);
  return { ok: true, message: lineStatus === 'REJECTED' ? 'Lijn niet toegekend.' : 'Opgeslagen.' };
}

/**
 * De balie van de provincie waar Logistiek dit artikel bestelt en ophaalt.
 * Enkel een balie die het artikel heeft; leeg maakt de keuze ongedaan.
 */
export async function setDepotWarehouseAction(lineId: string, warehouse: string): Promise<ActionResult> {
  await requireManage();
  const line = await lineWithReservation(lineId);
  if (!line) return { ok: false, error: 'Lijn niet gevonden.' };
  if (!OPEN_STATUSES.includes(line.reservation.status)) {
    return { ok: false, error: 'Deze aanvraag is afgehaald of afgehandeld; de lijn ligt vast.' };
  }
  const chosen = warehouse.trim();
  if (chosen && !line.provincieItem.warehouses.includes(chosen)) {
    return { ok: false, error: 'Dat artikel ligt niet aan die balie.' };
  }
  await prisma.uitleenDepotLine.update({ where: { id: lineId }, data: { warehouse: chosen || null } });
  revalidateDepot(line.reservation.id);
  return { ok: true, message: chosen ? `Balie ${chosen} gekozen.` : 'Balie leeggemaakt.' };
}

/**
 * "Besteld bij de provincie" aan of uit. Enkel een toegekende lijn op een
 * goedgekeurde aanvraag: bestellen voor het goedkeuren zou iets vastleggen dat
 * het team nog kan weigeren.
 */
export async function setDepotOrderedAction(lineId: string, ordered: boolean): Promise<ActionResult> {
  const session = await requireManage();
  const line = await lineWithReservation(lineId);
  if (!line) return { ok: false, error: 'Lijn niet gevonden.' };
  if (ordered) {
    if (line.reservation.status !== 'APPROVED') {
      return { ok: false, error: 'Bestel pas wanneer de aanvraag goedgekeurd is.' };
    }
    if (line.lineStatus !== 'APPROVED') {
      return { ok: false, error: 'Deze lijn is niet toegekend; er valt niets te bestellen.' };
    }
    if (!line.warehouse) return { ok: false, error: 'Kies eerst de balie waar je bestelt.' };
  } else if (!OPEN_STATUSES.includes(line.reservation.status)) {
    return { ok: false, error: 'Deze aanvraag is afgehaald of afgehandeld; de lijn ligt vast.' };
  }
  if (Boolean(line.orderedAt) === ordered) {
    return { ok: true, message: ordered ? 'Stond al als besteld.' : 'Stond al als niet besteld.' };
  }

  await prisma.$transaction(async (tx) => {
    await tx.uitleenDepotLine.update({
      where: { id: lineId },
      data: ordered ? { orderedAt: new Date(), orderedById: session.user.id } : { orderedAt: null, orderedById: null },
    });
    // Een notitie en geen wijziging: wat het lid krijgt, verandert niet. Wel
    // nieuws voor hem (hij ziet "besteld" bij de lijn), dus het merkteken
    // "gewijzigd" in zijn lijst mag (zie `unseenChanges`).
    await writeAudit(tx, { reservationId: line.reservation.id }, {
      kind: 'NOTE',
      note: ordered
        ? `Besteld bij de provincie: ${line.quantity}× ${line.itemName}, balie ${line.warehouse}`
        : `Bestelling bij de provincie teruggedraaid: ${line.itemName}`,
      actorId: session.user.id,
    });
  });
  revalidateDepot(line.reservation.id);
  return { ok: true, message: ordered ? 'Gemarkeerd als besteld bij de provincie.' : 'Niet meer als besteld gemarkeerd.' };
}
