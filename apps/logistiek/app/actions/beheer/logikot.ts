'use server';

import { revalidatePath } from 'next/cache';
import { requireLineManage, requireReservationManage } from '@/lib/owner-access';
import { requireManage } from '@/lib/session';
import { isLogikotCheck, isLogikotKind, type LogikotCheck, type LogikotKind } from '@/lib/logikot';
import { applyAllChecks, applyLineCheck } from '@/lib/uitleen-server/logikot';
import type { ActionResult } from '@/app/actions/uitleen';
import { revalidateLogikot } from './shared';

/**
 * Logikot (M28): Klaar en Mee aantikken op de telefoon, per lijn en per
 * aanvraag. De regels staan in `lib/logikot.ts`, het schrijven in
 * `lib/uitleen-server/logikot.ts`; `setLinePreparedAction` op de aanvraag zelf
 * loopt langs dezelfde weg.
 *
 * Een verwachte weigering (niet beslist, al teruggebracht, een lijn die er niet
 * meer is) komt terug als fout en wordt een rode toast; enkel een onverwachte
 * fout gooit.
 */

const BAD_INPUT: ActionResult = { ok: false, error: 'Onbekende soort lijn of vinkje.' };

export async function setLogikotLineAction(
  kind: LogikotKind,
  lineId: string,
  check: LogikotCheck,
  on: boolean
): Promise<ActionResult> {
  if (!isLogikotKind(kind) || !isLogikotCheck(check) || typeof lineId !== 'string' || typeof on !== 'boolean') {
    await requireManage();
    return BAD_INPUT;
  }
  // Een lijn "uit de loods" kan ook een lijn van het Theokot zijn: zelfde tabel.
  const session = kind === 'loods' ? await requireLineManage(lineId) : await requireManage();
  const outcome = await applyLineCheck(session.user.id, kind, lineId, check, on);
  // Ook na een weigering: de lijst toont dan meteen hoe het echt staat (een
  // lijn die intussen weg is, een aanvraag die net afgehaald werd).
  if (outcome.reservationId) revalidateLogikot(outcome.reservationId);
  else revalidatePath('/beheer/logikot', 'layout');
  return outcome.ok ? { ok: true } : { ok: false, error: outcome.error, code: outcome.code };
}

export async function setLogikotAllAction(
  reservationId: string,
  check: LogikotCheck,
  on: boolean
): Promise<ActionResult> {
  if (!isLogikotCheck(check) || typeof reservationId !== 'string' || typeof on !== 'boolean') {
    await requireManage();
    return BAD_INPUT;
  }
  const session = await requireReservationManage(reservationId);
  const outcome = await applyAllChecks(session.user.id, reservationId, check, on);
  if (outcome.reservationId) revalidateLogikot(outcome.reservationId);
  return outcome.ok ? { ok: true, message: outcome.message } : { ok: false, error: outcome.error, code: outcome.code };
}
