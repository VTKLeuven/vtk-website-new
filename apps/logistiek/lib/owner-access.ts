import 'server-only';
import { prisma } from '@vtk/db';
import type { SessionPayload } from '@vtk/auth';
import { requireOwnerManage } from './session';
import type { Owner } from './owner';

/**
 * Mag deze persoon iets doen met déze aanvraag, deze lijn of dit item?
 *
 * De beheeracties voor een aanvraag en voor de inventaris zijn dezelfde voor
 * Logistiek en het Theokot. Wie er mag, hangt van de rij af en nooit van wat de
 * client meestuurt: een server action is rechtstreeks aan te roepen, met eender
 * welk id.
 *
 * Bestaat de rij niet, dan telt Logistiek: de actie zelf geeft dan haar gewone
 * "niet gevonden".
 */
async function requireOwnerOf(row: { owner: Owner } | null | undefined): Promise<SessionPayload> {
  return requireOwnerManage(row?.owner ?? 'LOGISTIEK');
}

/** Van wie een aanvraag is, om naar de juiste pagina door te sturen; `null` als ze niet bestaat. */
export async function ownerOfReservation(reservationId: string): Promise<Owner | null> {
  const row = await prisma.uitleenReservation.findUnique({ where: { id: reservationId }, select: { owner: true } });
  return row?.owner ?? null;
}

export async function requireReservationManage(reservationId: string): Promise<SessionPayload> {
  return requireOwnerOf(
    await prisma.uitleenReservation.findUnique({ where: { id: reservationId }, select: { owner: true } })
  );
}

/** Een materiaallijn (`UitleenReservationLine`). */
export async function requireLineManage(lineId: string): Promise<SessionPayload> {
  const line = await prisma.uitleenReservationLine.findUnique({
    where: { id: lineId },
    select: { reservation: { select: { owner: true } } },
  });
  return requireOwnerOf(line?.reservation);
}

export async function requireItemManage(itemId: string): Promise<SessionPayload> {
  return requireOwnerOf(await prisma.uitleenItem.findUnique({ where: { id: itemId }, select: { owner: true } }));
}

export async function requireCategoryManage(categoryId: string): Promise<SessionPayload> {
  return requireOwnerOf(
    await prisma.uitleenCategory.findUnique({ where: { id: categoryId }, select: { owner: true } })
  );
}
