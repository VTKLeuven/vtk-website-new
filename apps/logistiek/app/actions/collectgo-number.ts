'use server';

import { revalidatePath } from 'next/cache';
import { saveError, saveOk, type SaveState } from '@vtk/ui/save-state';
import { externalRequestsBlocked, requireSession } from '@/lib/session';
import { getLocale } from '@/lib/i18n';
import { getLogistiekSettings } from '@/lib/uitleen-server';
import { runSerializable } from '@/lib/tx';
import { writeAudit } from '@/lib/audit';
import { linkOrdersToReservation } from '@/lib/collectgo-link';
import { normalizeCollectGoOrderNumber, orderNumberKey, parseCollectGoOrderField } from '@/lib/collectgo-order';
import {
  acceptsCollectGoNumber,
  collectGoNumberAuditNote,
  collectGoNumberSavedMessage,
  mayPassCollectGoNumber,
  sameStoredNumber,
  type CollectGoNumberErrorCode,
} from '@/lib/member-collectgo';

/**
 * Het Collect&Go-ordernummer van één aanvraag doorgeven, wijzigen of wissen
 * (M29), los van het aanvraagformulier: ook na het afhalen, en ook voor wie de
 * aanvraag niet zelf indiende maar ze wel ziet (zie `mayPassCollectGoNumber`).
 *
 * Zoals bij het bewaren van de aanvraag: het nummer en de koppeling met de
 * bestelmail in één transactie, zodat een mail die al binnen is meteen koppelt
 * en een gewijzigd nummer de koppeling meeneemt. Status, lijnen en voorraad
 * blijven ongemoeid; een goedgekeurde aanvraag moet niet opnieuw beslist worden.
 *
 * Een verkeerde koppeling maakt het team nog altijd ongedaan met
 * `unlinkCollectGoOrderAction` (D12); daarna kan het lid hier het juiste nummer
 * intikken.
 */
export async function setCollectGoNumberAction(
  reservationId: string,
  _prev: SaveState,
  formData: FormData
): Promise<SaveState> {
  const session = await requireSession();
  const locale = await getLocale();
  const refuse = (code: CollectGoNumberErrorCode) => saveError(code);

  if (typeof reservationId !== 'string' || reservationId === '') return refuse('NO_ACCESS');
  // De poort voor externen (S1) geldt voor elke wijziging aan een aanvraag.
  if (externalRequestsBlocked(session, await getLogistiekSettings())) return refuse('EXTERNAL_CLOSED');

  const parsed = parseCollectGoOrderField(formData.get('collectGoOrderNumber'), locale);
  // `undefined`: het veld kwam niet mee. Dat is hier geen "niets wijzigen" zoals
  // in het aanvraagformulier: dit formulier bestaat enkel uit dat veld.
  if (!parsed.ok || parsed.value === undefined) return refuse('INVALID_NUMBER');
  const number = parsed.value;

  const outcome = await runSerializable(async (tx) => {
    const reservation = await tx.uitleenReservation.findUnique({
      where: { id: reservationId },
      select: {
        id: true,
        userId: true,
        requesterType: true,
        groupId: true,
        status: true,
        owner: true,
        eventId: true,
        collectGoOrderNumber: true,
        event: { select: { groupId: true, createdById: true } },
      },
    });
    // Onbestaand en niet van jou geven hetzelfde antwoord: wie de aanvraag niet
    // mag zien, leert er ook niet uit dat ze bestaat.
    if (!reservation || !mayPassCollectGoNumber({ userId: session.user.id, groups: session.groups }, reservation)) {
      return { kind: 'REFUSED' as const, code: 'NO_ACCESS' as const };
    }
    // Bij het Theokot horen geen boodschappen.
    if (reservation.owner !== 'LOGISTIEK' || !acceptsCollectGoNumber(reservation.status)) return { kind: 'REFUSED' as const, code: 'CLOSED' as const };

    const before = reservation.collectGoOrderNumber;
    if (sameStoredNumber(before, number)) {
      return { kind: 'UNCHANGED' as const, eventId: reservation.eventId };
    }

    // Welke bestellingen hingen er al aan: die pagina's in het beheer tonen de
    // koppeling en moeten mee ververst worden.
    const previouslyLinked = await tx.collectEnGoOrder.findMany({ where: { reservationId }, select: { id: true } });
    await tx.uitleenReservation.update({ where: { id: reservationId }, data: { collectGoOrderNumber: number } });
    const linked = await linkOrdersToReservation(tx, reservationId, number);
    await writeAudit(tx, { reservationId }, {
      kind: 'EDITED',
      note: collectGoNumberAuditNote(before, number),
      actorId: session.user.id,
    });

    // Koppelde er niets, terwijl er wel een mail met dit nummer is? Dan hangt
    // ze aan een andere aanvraag die nog loopt: wie eerst kwam, houdt ze (zie
    // `linkOrdersToReservation`). Dat zeggen we, anders wacht het lid op een
    // mail die al lang binnen is.
    let elsewhere = false;
    if (number && linked === 0) {
      const key = orderNumberKey(number);
      const candidates = await tx.collectEnGoOrder.findMany({
        where: {
          reservationNumber: { endsWith: key },
          status: { not: 'IGNORED' },
          reservationId: { not: null },
          NOT: { reservationId },
        },
        select: { reservationNumber: true },
      });
      elsewhere = candidates.some((order) => {
        const normalized = normalizeCollectGoOrderNumber(order.reservationNumber);
        return normalized !== null && orderNumberKey(normalized) === key;
      });
    }
    const nowLinked = await tx.collectEnGoOrder.findMany({ where: { reservationId }, select: { id: true, status: true } });

    return {
      kind: 'SAVED' as const,
      eventId: reservation.eventId,
      first: before === null,
      // Een genegeerde mail staat ook bij de aanvraag niet (`collectGoOrdersForReservation`).
      linked: nowLinked.filter((order) => order.status !== 'IGNORED').length,
      elsewhere,
      orderIds: [...new Set([...previouslyLinked, ...nowLinked].map((order) => order.id))],
    };
  });

  if (outcome.kind === 'REFUSED') return refuse(outcome.code);
  if (outcome.kind === 'UNCHANGED') {
    return saveOk(
      locale === 'en'
        ? 'Nothing changed: this number was already there.'
        : 'Niets gewijzigd: dit nummer stond er al.'
    );
  }

  revalidatePath('/reservaties');
  revalidatePath(`/reservaties/${reservationId}`);
  revalidatePath('/evenementen');
  if (outcome.eventId) revalidatePath(`/evenementen/${outcome.eventId}`);
  revalidatePath('/beheer/aanvragen');
  revalidatePath(`/beheer/aanvragen/${reservationId}`);
  revalidatePath(`/beheer/aanvragen/${reservationId}/print`);
  revalidatePath('/beheer/evenementen');
  revalidatePath('/beheer/collectengo');
  for (const orderId of outcome.orderIds) revalidatePath(`/beheer/collectengo/${orderId}`);

  return saveOk(
    collectGoNumberSavedMessage(
      number === null
        ? { kind: 'CLEARED' }
        : { kind: 'SET', first: outcome.first, linked: outcome.linked, elsewhere: outcome.elsewhere },
      locale
    )
  );
}
