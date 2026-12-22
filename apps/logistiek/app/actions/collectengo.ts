'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { prisma } from '@vtk/db';
import { requireManage } from '@/lib/session';
import { saveError, saveOk, type SaveState } from '@vtk/ui/save-state';
import { parseCollectEnGoMail } from '@/lib/collectengo/parse';
import { normalizeProductKey } from '@/lib/collectengo/match';
import { readMailSource } from '@/lib/collectengo/eml';
import { storeParsedOrder } from '@/lib/collectengo/store';
import { pollCollectEnGo } from '@/lib/collectengo/poll';
import { getGmailSettings, getGmailState, pollCollectEnGoGmail, saveGmailState } from '@/lib/collectengo/gmail';
import { GMAIL_SETTING_KEY, normalizeMailbox } from '@/lib/collectengo/gmail-core';
import { startOfBrusselsDay } from '@/lib/week-lanes';
import { syncFlesserkeItemTotals } from '@/lib/uitleen-server';
import { sameOrderNumber } from '@/lib/collectgo-order';
import { writeAudit } from '@/lib/audit';
import { runSerializable } from '@/lib/tx';
import type { ActionResult } from './uitleen';
import { flesserkeRequestHref } from '@/lib/request-href';

function revalidateCollectEnGo(orderId?: string) {
  revalidatePath('/beheer/collectengo');
  if (orderId) revalidatePath(`/beheer/collectengo/${orderId}`);
  revalidatePath('/beheer/flesserke');
  revalidatePath('/flesserke');
}

/** Nu de mailbox nakijken, zonder op de worker te wachten. */
export async function pollCollectEnGoAction(): Promise<ActionResult> {
  await requireManage();
  const result = await pollCollectEnGo();
  revalidateCollectEnGo();

  if (result.errors.length > 0 && result.created + result.replaced === 0) {
    return { ok: false, error: `Mails ophalen lukte niet: ${result.errors[0]}` };
  }
  const parts: string[] = [];
  if (result.created > 0) parts.push(`${result.created} nieuwe bestelling(en)`);
  if (result.replaced > 0) parts.push(`${result.replaced} bijgewerkt`);
  if (result.skipped > 0) parts.push(`${result.skipped} al gekend`);
  return {
    ok: true,
    message: parts.length > 0 ? `Opgehaald: ${parts.join(', ')}.` : 'Geen nieuwe Collect&Go-mails gevonden.',
  };
}

/**
 * De Gmail-bron aan- of uitzetten (zie `lib/collectengo/gmail.ts`).
 *
 * Een instelling in de database en geen omgevingsvariabele: zo staat ze op de
 * server waar het team ze aanzet (productie), en niet vanzelf ook op dev, dat
 * anders dezelfde echte bestellingen in zijn eigen database zou halen.
 *
 * "Vanaf" bepaalt welke mails meetellen. Een andere mailbox of startdatum zet
 * de cursor terug, zodat het nieuwe venster van voren af gelezen wordt; wat al
 * binnen was, houdt de Message-ID tegen. Na het aanzetten volgt meteen een
 * ronde, zodat een ontbrekende scope of een verkeerde mailbox meteen op het
 * scherm staat in plaats van vijf minuten later.
 */
export async function saveCollectEnGoGmailAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireManage();

  const enabled = formData.get('enabled') === 'on';
  const mailbox = normalizeMailbox(String(formData.get('mailbox') ?? ''));
  if (mailbox === null) return saveError('MAILBOX_INVALID');

  const sinceInput = String(formData.get('since') ?? '').trim();
  let since: Date | null = null;
  if (sinceInput) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sinceInput)) return saveError('SINCE_INVALID');
    const day = new Date(`${sinceInput}T00:00:00.000Z`);
    if (Number.isNaN(day.getTime())) return saveError('SINCE_INVALID');
    since = new Date(startOfBrusselsDay(day));
    if (since.getTime() > Date.now()) return saveError('SINCE_FUTURE');
  }

  const previous = await getGmailSettings();
  // Aanzetten zonder datum: vanaf nu. Wat het team al plakte, komt zo niet nog
  // eens binnen.
  if (enabled && !since) since = previous.enabled && previous.since ? previous.since : new Date();

  const value = { enabled, mailbox, since: since?.toISOString() ?? null };
  await prisma.setting.upsert({
    where: { key: GMAIL_SETTING_KEY },
    create: { key: GMAIL_SETTING_KEY, value },
    update: { value },
  });

  const windowChanged = previous.mailbox !== mailbox || previous.since?.getTime() !== since?.getTime();
  if (windowChanged) {
    const state = await getGmailState();
    await saveGmailState({ ...state, cursor: null, lastError: null });
  }

  revalidateCollectEnGo();
  if (!enabled) return saveOk('Gmail staat uit. Plakken blijft werken.');

  const result = await pollCollectEnGoGmail();
  revalidateCollectEnGo();
  if (result.errors.length > 0) return saveError('GMAIL_FAILED', `Opgeslagen, maar Gmail lezen lukte niet: ${result.errors[0]}`);
  const found = result.created + result.replaced;
  return saveOk(
    found > 0
      ? `Gmail staat aan. ${found} bestelling(en) gevonden.`
      : 'Gmail staat aan. Er stond nog geen nieuwe bevestiging; de worker kijkt elke vijf minuten.'
  );
}

/**
 * Een geplakte mail of een `.eml`-bestand inlezen.
 *
 * Vangnet naast de IMAP-ronde: de mail kwam op een privéadres toe, of de mailbox
 * is (nog) niet ingesteld.
 */
export async function importPastedMailAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireManage();

  const pasted = String(formData.get('mail') ?? '');
  const file = formData.get('file');
  let raw = pasted;
  if (file instanceof File && file.size > 0) {
    if (file.size > 5 * 1024 * 1024) return saveError('FILE_TOO_LARGE');
    raw = await file.text();
  }
  if (!raw.trim()) return saveError('EMPTY');

  const source = await readMailSource(raw);
  const parsed = parseCollectEnGoMail({ text: source.text, html: source.html });
  if (!parsed.ok) return saveError('PARSE_FAILED', parsed.error);

  const stored = await storeParsedOrder(parsed.order, {
    source: 'PASTE',
    messageId: source.messageId,
    receivedAt: source.receivedAt ?? undefined,
  });
  revalidateCollectEnGo(stored.order.id);

  // Buiten elke try/catch: `redirect` werkt via een throw. De navigatie naar het
  // importscherm is hier de bevestiging.
  redirect(`/beheer/collectengo/${stored.order.id}`);
}

type LineChoice = {
  lineId: string;
  mode: 'existing' | 'new' | 'skip';
  itemId: string;
  name: string;
  brand: string;
  contentAmount: string;
  contentUnit: string;
  categoryId: string;
  quantity: number;
  expiry: string;
};

function readChoice(formData: FormData, lineId: string): LineChoice {
  const value = (field: string) => String(formData.get(`${field}-${lineId}`) ?? '').trim();
  const mode = value('mode');
  return {
    lineId,
    mode: mode === 'existing' || mode === 'new' ? mode : 'skip',
    itemId: value('item'),
    name: value('name'),
    brand: value('brand'),
    contentAmount: value('contentAmount'),
    contentUnit: value('contentUnit'),
    categoryId: value('category'),
    quantity: Number.parseInt(value('quantity'), 10),
    expiry: value('expiry'),
  };
}

/**
 * De bestelling in de voorraad zetten: per meegenomen lijn een lading, en voor
 * een nieuw product ook het item zelf.
 *
 * Alles in één transactie: half geïmporteerd is erger dan niet geïmporteerd, want
 * dan weet niemand nog welke lijnen al een lading kregen.
 */
export async function importCollectEnGoOrderAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requireManage();
  const orderId = String(formData.get('orderId') ?? '').trim();
  if (!orderId) return saveError('NOT_FOUND');

  const order = await prisma.collectEnGoOrder.findUnique({
    where: { id: orderId },
    include: { lines: { orderBy: { sortIndex: 'asc' } } },
  });
  if (!order) return saveError('NOT_FOUND');
  if (order.status === 'IMPORTED') return saveError('ALREADY_IMPORTED');

  const choices = order.lines.map((line) => readChoice(formData, line.id));
  const selected = choices.filter((choice) => choice.mode !== 'skip');
  if (selected.length === 0) return saveError('NOTHING_SELECTED');

  for (const choice of selected) {
    if (!Number.isInteger(choice.quantity) || choice.quantity < 1) return saveError('QUANTITY_INVALID');
    if (choice.expiry && !/^\d{4}-\d{2}-\d{2}$/.test(choice.expiry)) return saveError('DATE_INVALID');
    if (choice.mode === 'existing' && !choice.itemId) return saveError('ITEM_REQUIRED');
    if (choice.mode === 'new' && !choice.name) return saveError('NAME_REQUIRED');
  }

  const byId = new Map(order.lines.map((line) => [line.id, line]));

  await prisma.$transaction(async (tx) => {
    for (const choice of selected) {
      const line = byId.get(choice.lineId);
      if (!line) continue;

      let itemId = choice.itemId;
      if (choice.mode === 'new') {
        const created = await tx.uitleenFlesserkeItem.create({
          data: {
            name: choice.name,
            brand: choice.brand || null,
            contentAmount: choice.contentAmount || null,
            contentUnit: choice.contentUnit || null,
            categoryId: choice.categoryId || null,
            quantity: 0,
          },
        });
        itemId = created.id;
      }

      // De notitie zegt waar deze lading vandaan komt; de prijzen blijven bij de
      // bestelling staan (zie docs/design-decisions.md).
      const origin = `C&G ${order.reservationNumber}`;
      await tx.uitleenFlesserkeBatch.create({
        data: {
          itemId,
          quantity: choice.quantity,
          expiryDate: choice.expiry ? new Date(`${choice.expiry}T00:00:00.000Z`) : null,
          note: line.note ? `${origin} - ${line.note}` : origin,
        },
      });
      await syncFlesserkeItemTotals(tx, itemId);

      await tx.collectEnGoOrderLine.update({
        where: { id: line.id },
        data: { flesserkeItemId: itemId, importedQuantity: choice.quantity },
      });

      // Onthouden waar dit product naartoe ging, zodat de volgende bestelling
      // niet opnieuw lijn per lijn aangeduid moet worden.
      const productKey = normalizeProductKey(line.productName);
      await tx.collectEnGoProductMatch.upsert({
        where: { productKey },
        create: { productKey, productName: line.productName, flesserkeItemId: itemId },
        update: { productName: line.productName, flesserkeItemId: itemId },
      });
    }

    await tx.collectEnGoOrder.update({
      where: { id: order.id },
      data: { status: 'IMPORTED', importedAt: new Date(), importedById: session.user.id },
    });
  });

  revalidateCollectEnGo(order.id);
  const skipped = choices.length - selected.length;
  return saveOk(
    `${selected.length} lijn(en) toegevoegd aan de flesserke-voorraad${skipped > 0 ? `; ${skipped} overgeslagen` : ''}.`
  );
}

/**
 * Een bestelling aan een evenement hangen, of ervan losmaken (B1/E5).
 *
 * De import zelf blijft ongewijzigd: de mail bepaalt wat er besteld is, dit
 * bepaalt enkel waar het bij hoort. Zo staan de boodschappen mee op de
 * materiaallijst van dat evenement, en dat is het hele punt: één blad met alles
 * wat er die dag moet zijn.
 */
export async function linkCollectEnGoOrderToEventAction(
  orderId: string,
  eventId: string | null
): Promise<ActionResult> {
  await requireManage();

  const order = await prisma.collectEnGoOrder.findUnique({
    where: { id: orderId },
    select: { id: true },
  });
  if (!order) return { ok: false, error: 'Bestelling niet gevonden.' };

  if (eventId) {
    const event = await prisma.uitleenEvent.findUnique({
      where: { id: eventId },
      select: { id: true },
    });
    if (!event) return { ok: false, error: 'Evenement niet gevonden.' };
  }

  await prisma.collectEnGoOrder.update({ where: { id: order.id }, data: { eventId } });
  revalidateCollectEnGo(order.id);
  revalidatePath('/beheer/evenementen');
  return { ok: true, message: eventId ? 'Gekoppeld aan het evenement.' : 'Losgekoppeld.' };
}

/** Terzijde schuiven: de bestelling blijft staan, maar wacht niet meer. */
export async function ignoreCollectEnGoOrderAction(orderId: string): Promise<ActionResult> {
  await requireManage();
  const order = await prisma.collectEnGoOrder.findUnique({ where: { id: orderId }, select: { status: true } });
  if (!order) return { ok: false, error: 'Deze bestelling bestaat niet meer.' };
  if (order.status === 'IMPORTED') return { ok: false, error: 'Deze bestelling is al geïmporteerd.' };

  await prisma.collectEnGoOrder.update({ where: { id: orderId }, data: { status: 'IGNORED' } });
  revalidateCollectEnGo(orderId);
  return { ok: true, message: 'Bestelling terzijde geschoven.' };
}

/** Definitief weg. De ladingen van een geïmporteerde bestelling blijven staan. */
export async function deleteCollectEnGoOrderAction(orderId: string): Promise<ActionResult> {
  await requireManage();
  const order = await prisma.collectEnGoOrder.findUnique({ where: { id: orderId }, select: { id: true } });
  if (!order) return { ok: false, error: 'Deze bestelling bestaat niet meer.' };

  await prisma.collectEnGoOrder.delete({ where: { id: orderId } });
  revalidateCollectEnGo();
  return { ok: true, message: 'Bestelling verwijderd.' };
}

/**
 * Een bestelling losmaken van een aanvraag waar ze vanzelf aan koppelde (D12).
 *
 * Het koppelen gebeurt op het nummer dat het lid opgaf (`lib/collectgo-link.ts`);
 * een tikfout of het nummer van een andere post trekt zo andermans boodschappen
 * op deze aanvraag. Het team maakt dat hier ongedaan.
 *
 * Opdat dezelfde koppeling niet bij het volgende opslaan of de volgende mail
 * terugkomt, gaat ook het ordernummer uit de aanvraag: beide koppelmomenten
 * zoeken op dat nummer, en zonder nummer is er niets om op te koppelen. Zo
 * hoeft er geen kolom bij, en ziet het lid dat het nummer weg is. Tikt het lid
 * het (juiste) nummer opnieuw in, dan koppelt het weer; dat is dan een keuze.
 *
 * Alle mails met dat nummer op deze aanvraag gaan samen los: het scherm toont
 * er één per nummer (`latestCollectGoOrders`), en een oudere versie die bleef
 * hangen, kwam anders bij het volgende opslaan zonder nummer alsnog los.
 *
 * Gaf de koppeling de bestelling het evenement van de aanvraag mee, dan valt
 * dat evenement ook weg; een ander evenement (door het team gekozen) blijft.
 */
export async function unlinkCollectGoOrderAction(reservationId: string, orderId: string): Promise<ActionResult> {
  const session = await requireManage();

  const outcome = await runSerializable(async (tx) => {
    const reservation = await tx.uitleenReservation.findUnique({
      where: { id: reservationId },
      select: { id: true, eventId: true, collectGoOrderNumber: true },
    });
    if (!reservation) return 'NOT_FOUND' as const;
    const order = await tx.collectEnGoOrder.findFirst({
      where: { id: orderId, reservationId },
      select: { reservationNumber: true },
    });
    if (!order) return 'NOT_LINKED' as const;

    const linked = await tx.collectEnGoOrder.findMany({
      where: { reservationId },
      select: { id: true, reservationNumber: true, eventId: true },
    });
    const same = linked.filter(
      (other) => other.id === orderId || sameOrderNumber(other.reservationNumber, order.reservationNumber)
    );
    for (const other of same) {
      await tx.collectEnGoOrder.update({
        where: { id: other.id },
        data: {
          reservationId: null,
          ...(reservation.eventId && other.eventId === reservation.eventId ? { eventId: null } : {}),
        },
      });
    }

    const clearNumber = sameOrderNumber(reservation.collectGoOrderNumber, order.reservationNumber);
    if (clearNumber) {
      await tx.uitleenReservation.update({ where: { id: reservationId }, data: { collectGoOrderNumber: null } });
    }
    await writeAudit(tx, { reservationId }, {
      kind: 'EDITED',
      note: clearNumber
        ? `Collect&Go-bestelling ${order.reservationNumber} ontkoppeld; het ordernummer is uit de aanvraag gehaald`
        : `Collect&Go-bestelling ${order.reservationNumber} ontkoppeld`,
      actorId: session.user.id,
    });
    return 'OK' as const;
  });
  if (outcome === 'NOT_FOUND') return { ok: false, error: 'Aanvraag niet gevonden.' };
  if (outcome === 'NOT_LINKED') {
    return { ok: false, error: 'Deze bestelling hangt niet (meer) aan deze aanvraag. Herlaad de pagina.' };
  }

  revalidatePath(`/beheer/aanvragen/${reservationId}`);
  revalidatePath(flesserkeRequestHref(reservationId));
  revalidatePath('/beheer/aanvragen');
  revalidatePath(`/reservaties/${reservationId}`);
  revalidatePath('/reservaties');
  revalidatePath('/beheer/evenementen');
  revalidateCollectEnGo(orderId);
  return { ok: true, message: 'Bestelling ontkoppeld.' };
}
