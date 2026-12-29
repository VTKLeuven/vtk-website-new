'use server';

import { revalidatePath } from 'next/cache';
import type { Prisma } from '@prisma/client';
import { prisma } from '@vtk/db';
import { currentWorkingYear } from '@vtk/auth';
import {
  canAddHelpersEverywhere,
  canEditAllHelpers,
  canManage,
  externalRequestsBlocked,
  isPraesidiumMember,
  requestsAsExternal,
  requireSession,
} from '@/lib/session';
import { getLocale } from '@/lib/i18n';
import { localizeActionResult } from '@/lib/action-translations';
import {
  isEmailish,
  isOnQuarterHour,
  isTripNoteVisibility,
  MAX_HELPERS,
  mayPickPostMember,
  onTripForNotes,
  parseDateOnly,
  startOfWeek,
  todayDateOnly,
} from '@/lib/uitleen';
import {
  availabilityForRange,
  checkFlesserkeStock,
  getLogistiekSettings,
  driverPhones,
  isDriver,
  isPickableHelper,
  isVanDriver,
  vanBookingForMember,
  templateDepotArticles,
  type FlesserkeShortage,
} from '@/lib/uitleen-server';
import { FORM_MESSAGES } from '@/lib/form-messages';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import {
  buildReservationData,
  parseBrusselsDateTime,
  MAX_NOTE_LENGTH,
  type ReservationFormInput,
} from '@/lib/reservation-form';
import { buildTransportBookings, type TransportFormInput } from '@/lib/transport-form';
import { expireOpenPayments, logistiekBaseUrl, paymentGateway } from '@/lib/payments';
import { runSerializable } from '@/lib/tx';
import { carryMemberEdit } from '@/lib/line-grant';
import { carryFlesserkeMemberEdit, holdsStock } from '@/lib/flesserke-decision';
import { planDepotMemberEdit } from '@/lib/depot';
import { checkTemplateDepotLines, mergeTemplateLines } from '@/lib/request-template';
import { parseCollectGoOrderField } from '@/lib/collectgo-order';
import { linkOrdersToReservation } from '@/lib/collectgo-link';
import {
  availabilityDayBounds,
  availabilityWeekBounds,
  isAvailabilityKind,
  repaintDay,
  replaceRange,
  shiftWeeks,
  subtractRange,
  type AvailabilityKind,
  type Range,
} from '@/lib/availability-day';
import { writeAudit } from '@/lib/audit';
import {
  mayCreateTripShift,
  mayRemoveTripShift,
  parseTripShiftInput,
  shiftMatchesTrip,
  tripShiftData,
} from '@/lib/bijrijdshift';
import {
  notifyDriversOfCancellation,
  notifyReservation,
  noticeTeam,
  notifyTeamIfUrgent,
  notifyTransport,
} from '@/lib/uitleen-mail';
import { inputProblem, isQuantityLine, list, str } from '@/lib/action-input';
import { openRequestLimitError, templateLimitError } from '@/lib/request-limits';
import type { Owner } from '@/lib/owner';
import { mailKindOf } from '@/lib/uitleen-notify';

/**
 * `code` is optioneel en enkel voor een fout waar de client iets méér mee doet
 * dan ze tonen: bij `OVERLAP` biedt het formulier een tweede knop aan om de
 * botsing toch door te duwen. De zin in `error` blijft de melding.
 */
export type ActionResult =
  | {
      ok: true;
      message?: string;
      /**
       * Gelukt, maar met een gevolg dat je niet mag missen (het voertuig staat nu
       * dubbel geboekt). De client laat zo'n melding staan tot ze weggeklikt
       * wordt, zoals een fout.
       */
      warning?: boolean;
      /** Er is bij deze aanvraag een nieuw evenement aangemaakt (F6.14). */
      eventCreated?: boolean;
      /** Bij wie de aanvraag ligt; twee wanneer ze gesplitst werd. */
      owners?: Owner[];
    }
  | { ok: false; error: string; code?: string };
// `ReservationFormInput` NIET her-exporteren vanuit dit `'use server'`-bestand:
// Turbopack behandelt elke export van een use-server-module als een server action,
// en een her-geëxporteerde type-binding laat de build falen ("export doesn't exist
// in target module"). Consumers importeren het type rechtstreeks uit
// `@/lib/reservation-form`.

function revalidateMember() {
  revalidatePath('/reservaties');
  revalidatePath('/materiaal');
  revalidatePath('/vervoer');
}

type SessionLike = { user: { id: string; name: string }; groups: Array<{ id: string }> };

/**
 * De poort voor externen (S1): zolang `externalRequestsOpen` uitstaat, kan wie
 * bij geen enkele groep hoort niets indienen of wijzigen.
 *
 * Server-side en niet enkel in het formulier: de knop verbergen houdt niemand
 * tegen die de actie rechtstreeks aanroept, en het is precies deze poort die
 * bepaalt of Logistiek een aanvraag mist.
 *
 * Geeft de fout terug in plaats van te gooien: dit is een verwachte toestand,
 * geen serverfout, en de formulieren tonen `error` letterlijk aan het lid.
 * `createFlesserkeReservationAction` heeft dit niet nodig: die weigert een lid
 * zonder groep sowieso al.
 */
async function externalGate(session: SessionLike): Promise<ActionResult | null> {
  const settings = await getLogistiekSettings();
  if (!externalRequestsBlocked(session, settings)) return null;
  const en = (await getLocale()) === 'en';
  return {
    ok: false,
    error: en
      ? 'Requests from outside VTK are not open yet. Mail logistiek@vtk.be and Logistics will help you.'
      : 'Aanvragen van buiten VTK staan nog niet open. Mail logistiek@vtk.be, dan helpt Logistiek je verder.',
  };
}

/**
 * Leidt het aanvragertype automatisch af uit de gekozen groep in de login. Een
 * praesidiumpost wordt INTERN; een werkgroep of jaarwerking krijgt het aparte
 * WERKGROEP-type ("werkgroep of jaarwerking" in het schema); wie geen groep
 * heeft vraagt EXTERN aan met de eigen naam.
 *
 * `requestsAsExternal` in lib/session.ts volgt dezelfde regel, maar dan vooraf:
 * wie extern aanvraagt, krijgt de evenementen en sjablonen niet te zien.
 */
async function deriveMemberRequester(
  session: SessionLike,
  chosenGroupId?: string
): Promise<{
  requesterType: 'INTERN' | 'WERKGROEP' | 'EXTERN';
  groupId: string | null;
  requesterName?: string;
  /**
   * De groep waarvoor het lid indient, ook bij een werkgroep (waar `groupId`
   * leeg blijft). Nodig voor "Post kiest zelf de chauffeur" (F6.10): die mag wel
   * een werkgroep zijn.
   */
  memberGroupId: string | null;
}> {
  if (session.groups.length > 0) {
    const groupId = session.groups.some((g) => g.id === chosenGroupId)
      ? chosenGroupId!
      : session.groups[0].id;
    const group = await prisma.group.findFirst({
      where: { id: groupId },
      select: { type: true, nameNl: true },
    });
    if (!group) {
      return { requesterType: 'EXTERN', groupId: null, requesterName: session.user.name, memberGroupId: null };
    }
    if (group.type === 'WERKGROEP' || group.type === 'JAARWERKING') {
      return { requesterType: 'WERKGROEP', groupId: null, requesterName: group.nameNl, memberGroupId: groupId };
    }
    return { requesterType: 'INTERN', groupId, requesterName: undefined, memberGroupId: groupId };
  }
  return { requesterType: 'EXTERN', groupId: null, requesterName: session.user.name, memberGroupId: null };
}

/**
 * Het evenement waaraan deze aanvraag hangt, of null.
 *
 * `eventId` is wat het lid koos; `createEvent` betekent "maak er een van met de
 * gegevens die ik net invulde", zodat de volgende aanvraag (het vervoer) eraan
 * kan hangen zonder op het team te wachten. Een onbekend id negeren we stil: dan
 * is het evenement intussen verwijderd, en de aanvraag zelf is belangrijker.
 *
 * In de transactie van de aanvraag zelf (L6 uit de audit van november 2026):
 * mislukte het schrijven van de aanvraag, dan bleef er voordien een evenement
 * zonder aanvraag achter, met de naam die het lid net opnieuw zou intikken.
 */
async function resolveEventId(
  tx: Prisma.TransactionClient,
  session: SessionLike,
  input: {
    eventId?: string | null;
    createEvent?: boolean;
    eventName?: string;
    eventLocation?: string;
    eventStart?: string;
  },
  groupId: string | null
): Promise<{ ok: true; eventId: string | null; created: boolean } | { ok: false; error: string }> {
  const chosen = str(input.eventId).trim();
  if (chosen) {
    const found = await tx.uitleenEvent.findUnique({
      where: { id: chosen },
      select: { id: true },
    });
    return { ok: true, eventId: found?.id ?? null, created: false };
  }
  if (input.createEvent !== true) return { ok: true, eventId: null, created: false };

  const name = str(input.eventName).trim();
  // Het vakje staat aan maar er is geen naam: dat gaf vroeger stil geen
  // evenement en geen foutmelding, en las als een knop die niet werkt (F6.14).
  if (!name) {
    return {
      ok: false,
      error: 'Geef het evenement een naam, of vink "Maak hier een nieuw evenement van" uit.',
    };
  }
  const created = await tx.uitleenEvent.create({
    data: {
      name: name.slice(0, 200),
      location: str(input.eventLocation).trim().slice(0, 300) || null,
      startAt: str(input.eventStart) ? parseBrusselsDateTime(str(input.eventStart)) : null,
      groupId,
      createdById: session.user.id,
    },
    select: { id: true },
  });
  return { ok: true, eventId: created.id, created: true };
}

/** S5: een nieuwe aanvraag weigeren wanneer dit lid er al te veel heeft openstaan. */
async function openRequestCap(userId: string): Promise<ActionResult | null> {
  const error = await openRequestLimitError(userId);
  return error ? { ok: false, error } : null;
}

/**
 * De gekozen lijnen per eigenaar. De client stuurt één lijst; van wie een item
 * is, zegt de databank. Een id dat niet bestaat, blijft bij Logistiek, zodat
 * `buildReservationData` de gewone melding geeft. Zonder lijnen is er één deel,
 * om dezelfde reden.
 */
async function linesByOwner(input: ReservationFormInput) {
  const lines = list(input.lines);
  const ids = lines.filter(isQuantityLine).map((line) => line.itemId);
  const theokotIds = new Set(
    ids.length
      ? (
          await prisma.uitleenItem.findMany({ where: { id: { in: ids }, owner: 'THEOKOT' }, select: { id: true } })
        ).map((item) => item.id)
      : []
  );
  const theokot = lines.filter((line) => isQuantityLine(line) && theokotIds.has(line.itemId));
  const loods = lines.filter((line) => !theokot.includes(line));
  const depotLines = list(input.depotLines);
  const parts: Array<{ owner: Owner; lines: typeof lines; depotLines: typeof depotLines }> = [];
  if (loods.length > 0 || depotLines.length > 0 || theokot.length === 0) {
    parts.push({ owner: 'LOGISTIEK', lines: loods, depotLines });
  }
  if (theokot.length > 0) parts.push({ owner: 'THEOKOT', lines: theokot, depotLines: [] });
  return parts;
}

/**
 * Een aanvraag voor materiaal: uit de loods, uit het depot van de provincie, of
 * allebei in één aanvraag (D15). De lijnen van de loods gaan langs de gewone
 * controle op onze voorraad; die van het depot langs die van het depot (het
 * artikel staat nog in hun catalogus, niet meer dan hun maximum per klant, en
 * niet voor een externe, ook niet wanneer hij ze rechtstreeks meestuurt). Het
 * depot neemt geen voorraad van VTK in en vraagt niets aan de provincie:
 * Logistiek keurt goed en bestelt het daarna zelf. Wie later dan drie weken op
 * voorhand aanvraagt, mag dat; het formulier waarschuwt en het team ziet "kort
 * dag" (`depotShortNotice`).
 *
 * Staat er ook materiaal van het Theokot in, dan worden het twee aanvragen: het
 * Theokot beslist over zijn eigen materiaal, en een aanvraag heeft één team dat
 * ze goedkeurt, klaarzet en terugneemt. Ze worden samen geschreven of geen van
 * beide, en hangen aan hetzelfde evenement.
 */
async function createReservationActionImpl(input: ReservationFormInput): Promise<ActionResult> {
  const session = await requireSession();
  const blocked = (await externalGate(session)) ?? (await openRequestCap(session.user.id));
  if (blocked) return blocked;
  const requester = await deriveMemberRequester(session, input.groupId ?? undefined);
  const groupIds = session.groups.map((g) => g.id);
  const locale = await getLocale();

  const byOwner = await linesByOwner(input);
  const parts: Array<{ owner: Owner; data: Extract<Awaited<ReturnType<typeof buildReservationData>>, { ok: true }> }> =
    [];
  for (const { owner, lines, depotLines } of byOwner) {
    const built = await buildReservationData(
      { ...input, ...requester, lines, depotLines, flesserkeLines: [] },
      groupIds,
      locale,
      { owner }
    );
    if (!built.ok) return built;
    parts.push({ owner, data: built });
  }
  const orderNumber = parseCollectGoOrderField(input.collectGoOrderNumber, locale);
  if (!orderNumber.ok) return orderNumber;

  const outcome = await runSerializable(async (tx) => {
    const event = await resolveEventId(tx, session, input, parts[0].data.scalars.groupId);
    if (!event.ok) return event;
    const created: Array<{ id: string; owner: Owner }> = [];
    for (const { owner, data } of parts) {
      // Boodschappen horen bij Logistiek, niet bij het Theokot.
      const collectGo = owner === 'LOGISTIEK' ? (orderNumber.value ?? null) : null;
      const row = await tx.uitleenReservation.create({
        data: {
          userId: session.user.id,
          owner,
          ...data.scalars,
          eventId: event.eventId,
          collectGoOrderNumber: collectGo,
          lines: { create: data.lineCreates },
          depotLines: { create: data.depotLineCreates },
        },
        select: { id: true },
      });
      if (owner === 'LOGISTIEK') await linkOrdersToReservation(tx, row.id, collectGo);
      created.push({ id: row.id, owner });
    }
    return { ok: true as const, event, created };
  });
  if (!outcome.ok) return { ok: false, error: outcome.error };
  const { event, created } = outcome;

  // Ná de write en zonder de aanvraag te kunnen doen falen (M1); wie een fout
  // ziet omdat de mailserver plat ligt, dient opnieuw in en dan staan er twee.
  // De teammelding vertrekt gebundeld, hoogstens één keer per uur (R4); enkel
  // een aanvraag die binnen 24 uur begint, gaat meteen door. Zie
  // `notifyTeamIfUrgent` en `sendTeamDigests`.
  for (const request of created) {
    await notifyTeamIfUrgent(mailKindOf(request.owner), request.id);
    // M21: wie van het team zelf koos wat hij krijgt, op "Mijn meldingen". Dat
    // scherm is van Logistiek; het Theokot krijgt enkel de gebundelde mail.
    if (request.owner === 'LOGISTIEK') await noticeTeam('materiaal', 'NEW', request.id);
  }

  revalidateMember();
  return {
    ok: true,
    message:
      created.length > 1
        ? 'Twee aanvragen ingediend: een bij Logistiek en een bij het Theokot. Je vindt ze bij Mijn aanvragen.'
        : 'Aanvraag ingediend. Je vindt de status bij Mijn aanvragen.',
    eventCreated: event.created,
    owners: created.map((request) => request.owner),
  };
}

async function editReservationActionImpl(
  reservationId: string,
  input: ReservationFormInput
): Promise<ActionResult> {
  const session = await requireSession();
  const blocked = await externalGate(session);
  if (blocked) return blocked;

  // Een depotlijn die al besteld is bij de provincie, ligt vast (D15): wat
  // besteld is, verandert niet met een klik hier. Het formulier stuurt ze niet
  // mee; wie ze toch meestuurt, wijzigt er niets aan. Wie intussen bij geen
  // post meer hoort (de reset van 15 juli), kan het depot niet meer kiezen:
  // dan liggen al zijn depotlijnen vast, in plaats van stil te verdwijnen.
  const lockedLines = await prisma.uitleenDepotLine.findMany({
    where: {
      reservationId,
      reservation: { userId: session.user.id },
      ...(session.groups.length > 0 ? { orderedAt: { not: null } } : {}),
    },
    select: { provincieItemId: true },
  });
  const orderedIds = new Set(lockedLines.map((line) => line.provincieItemId));

  // Van wie de aanvraag is, ligt vast sinds het indienen: bewerken kan er geen
  // materiaal van het andere team bij zetten.
  const owned = await prisma.uitleenReservation.findFirst({
    where: { id: reservationId, userId: session.user.id },
    select: { owner: true },
  });
  if (!owned) return { ok: false, error: 'Reservatie niet gevonden.' };
  const { owner } = owned;

  const requester = await deriveMemberRequester(session, input.groupId ?? undefined);
  const built = await buildReservationData(
    {
      ...input,
      ...requester,
      flesserkeLines: [],
      depotLines: list(input.depotLines).filter((line) => !(isQuantityLine(line) && orderedIds.has(line.itemId))),
    },
    session.groups.map((g) => g.id),
    await getLocale(),
    { keptLineCount: orderedIds.size, owner }
  );
  if (!built.ok) return built;
  const orderNumber = parseCollectGoOrderField(
    owner === 'LOGISTIEK' ? input.collectGoOrderNumber : undefined,
    await getLocale()
  );
  if (!orderNumber.ok) return orderNumber;

  // Statusguard en writes horen bij elkaar: een gelijktijdige goedkeuring mag
  // nooit gevolgd worden door een ongecontroleerde ledenedit.
  const outcome = await runSerializable(async (tx) => {
    const existing = await tx.uitleenReservation.findFirst({
      where: { id: reservationId, userId: session.user.id },
      select: { status: true },
    });
    if (!existing) return 'NOT_FOUND' as const;
    // Bewerken mag ook na goedkeuring (M2), maar dan valt de goedkeuring weg:
    // wie er een tafel bij zet, verandert wat het team beloofd heeft, en dat
    // moet opnieuw langs de voorraadcheck. Vanaf het afhalen is het te laat; dan
    // staat het materiaal al buiten.
    if (existing.status !== 'REQUESTED' && existing.status !== 'APPROVED') {
      return 'LOCKED' as const;
    }
    const wasApproved = existing.status === 'APPROVED';
    // Wat het lid niet wijzigde, houdt de beslissing van het team (M5, B1).
    const before = await tx.uitleenReservationLine.findMany({
      where: { reservationId },
      select: { itemId: true, quantity: true, requestedQuantity: true, lineStatus: true, adminNote: true },
    });
    const lineCreates = carryMemberEdit(before, built.lineCreates);
    // Het depot volgt dezelfde regels, en wat besteld is, blijft staan.
    const depotBefore = await tx.uitleenDepotLine.findMany({
      where: { reservationId },
      select: {
        id: true,
        provincieItemId: true,
        itemName: true,
        quantity: true,
        requestedQuantity: true,
        lineStatus: true,
        adminNote: true,
        warehouse: true,
        orderedAt: true,
      },
    });
    const depot = planDepotMemberEdit(depotBefore, built.depotLineCreates, orderedIds);
    if (!depot.ok) return { kind: 'DEPOT_ORDERED' as const, itemName: depot.itemName };
    await tx.uitleenDepotLine.deleteMany({ where: { reservationId, id: { in: depot.removeIds } } });
    await tx.uitleenReservationLine.deleteMany({ where: { reservationId } });
    await tx.uitleenReservation.update({
      where: { id: reservationId },
      data: {
        ...built.scalars,
        totalPriceCents: lineCreates.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0),
        totalDepositCents: lineCreates.reduce((sum, l) => sum + l.quantity * l.unitDepositCents, 0),
        ...(orderNumber.value !== undefined ? { collectGoOrderNumber: orderNumber.value } : {}),
        lines: { create: lineCreates },
        depotLines: { create: depot.creates },
        ...(wasApproved
          ? {
              status: 'REQUESTED' as const,
              // `decidedAt` blijft bewust staan: samen met de status REQUESTED is
              // dat het teken dat deze aanvraag al eens beslist was en nu opnieuw
              // in de wachtrij staat. Zo hoeft de aanvragenlijst daarvoor geen
              // historiek te bevragen. Bij de volgende goedkeuring wordt hij
              // gewoon overschreven.
              // De betaalwijze hoorde wel bij de vorige beslissing; het team
              // kiest ze opnieuw. Een al betaalde aanvraag komt hier niet: die is
              // niet bewerkbaar (zie `editable` op de detailpagina).
              paymentMode: null,
            }
          : {}),
      },
    });
    if (orderNumber.value !== undefined) {
      await linkOrdersToReservation(tx, reservationId, orderNumber.value);
    }
    if (wasApproved) {
      await writeAudit(tx, { reservationId }, {
        kind: 'STATUS_CHANGED',
        fromStatus: 'APPROVED',
        toStatus: 'REQUESTED',
        note: 'Aangepast door de aanvrager; opnieuw te beslissen',
        actorId: session.user.id,
      });
    }
    return wasApproved ? ('REOPENED' as const) : ('OK' as const);
  });
  if (outcome === 'NOT_FOUND') return { ok: false, error: 'Reservatie niet gevonden.' };
  if (outcome === 'LOCKED') {
    return {
      ok: false,
      error:
        owner === 'THEOKOT'
          ? 'Deze aanvraag is al afgehaald; bewerken kan niet meer. Neem contact op met het Theokot.'
          : 'Deze aanvraag is al afgehaald; bewerken kan niet meer. Neem contact op met Logistiek.',
    };
  }
  if (typeof outcome === 'object') {
    return {
      ok: false,
      error: `"${outcome.itemName}" is intussen besteld bij de provincie en ligt vast. Herlaad de pagina en pas de rest opnieuw aan.`,
    };
  }

  revalidateMember();
  // M21: enkel naar wie op "Mijn meldingen" om aanpassingen vroeg.
  if (owner === 'LOGISTIEK') await noticeTeam('materiaal', 'CHANGED', reservationId);
  if (outcome === 'REOPENED') {
    // Buiten de transactie: een mail over een wijziging die door een rollback
    // niet doorging, is erger dan geen mail.
    await notifyReservation(
      reservationId,
      'EDITED',
      'De aanvraag is aangepast na de goedkeuring en moet opnieuw beslist worden.',
      { actorId: session.user.id }
    );
    return {
      ok: true,
      message:
        owner === 'THEOKOT'
          ? 'Aanvraag bijgewerkt. Het Theokot moet ze opnieuw goedkeuren.'
          : 'Aanvraag bijgewerkt. Logistiek moet ze opnieuw goedkeuren.',
    };
  }
  return { ok: true, message: 'Aanvraag bijgewerkt.' };
}

/**
 * Een flesserke-aanvraag die niet meer in de vrije voorraad past (M3). Een
 * verwachte invoerfout, dus een melding met het product en wat er nog vrij is,
 * geen throw.
 */
function noFlesserkeStock(
  shortage: FlesserkeShortage,
  locale: LogistiekLocale
): { ok: false; error: string; code: 'NO_STOCK' } {
  return {
    ok: false,
    error: FORM_MESSAGES[locale].flesserkeAvailable(shortage.itemName, shortage.available),
    code: 'NO_STOCK',
  };
}

function revalidateFlesserke() {
  revalidatePath('/reservaties');
  revalidatePath('/flesserke');
}

/**
 * Flesserke-aanvraag: aparte reservatie met enkel flesserke-lijnen. Voor de
 * interne werking, dus elk lid van een post, werkgroep of jaarwerking
 * (`FLESSERKE_REQUESTER_TYPES`); externen kunnen dit niet aanvragen.
 */
async function createFlesserkeReservationActionImpl(input: ReservationFormInput): Promise<ActionResult> {
  const session = await requireSession();
  if (session.groups.length === 0) {
    return { ok: false, error: 'Flesserke is enkel voor de interne werking van VTK.' };
  }
  const capped = await openRequestCap(session.user.id);
  if (capped) return capped;
  const requester = await deriveMemberRequester(session, input.groupId ?? undefined);
  const built = await buildReservationData(
    { ...input, ...requester, lines: [], depotLines: [] },
    session.groups.map((g) => g.id),
    await getLocale()
  );
  if (!built.ok) return built;
  const orderNumber = parseCollectGoOrderField(input.collectGoOrderNumber, await getLocale());
  if (!orderNumber.ok) return orderNumber;

  // Evenement en aanvraag samen, zoals bij de materiaalaanvraag (L6). De
  // voorraadcheck zit in dezelfde transactie (M3): flesserke reserveert vanaf het
  // indienen, en twee leden die tegelijk de laatste flessen vragen, mogen niet
  // allebei slagen.
  const locale = await getLocale();
  const outcome = await runSerializable(async (
    tx
  ): Promise<
    | { ok: true; event: { created: boolean }; created: { id: string } }
    | { ok: false; error: string; code?: string }
  > => {
    const shortage = await checkFlesserkeStock(tx, built.flesserkeLineCreates);
    if (shortage) return noFlesserkeStock(shortage, locale);
    const event = await resolveEventId(tx, session, input, built.scalars.groupId);
    if (!event.ok) return event;
    const created = await tx.uitleenReservation.create({
      data: {
        userId: session.user.id,
        ...built.scalars,
        eventId: event.eventId,
        collectGoOrderNumber: orderNumber.value ?? null,
        flesserkeLines: { create: built.flesserkeLineCreates },
      },
      select: { id: true },
    });
    await linkOrdersToReservation(tx, created.id, orderNumber.value ?? null);
    return { ok: true as const, event, created };
  });
  if (!outcome.ok) return outcome;
  const { event, created } = outcome;

  // Zie de materiaalaanvraag hierboven: gebundeld, tenzij het dringend is.
  await notifyTeamIfUrgent('flesserke', created.id);
  await noticeTeam('flesserke', 'NEW', created.id);

  revalidateFlesserke();
  return {
    ok: true,
    message: 'Flesserke-aanvraag ingediend. Je krijgt bericht zodra Logistiek beslist.',
    eventCreated: event.created,
  };
}

async function editFlesserkeReservationActionImpl(
  reservationId: string,
  input: ReservationFormInput
): Promise<ActionResult> {
  const session = await requireSession();
  if (session.groups.length === 0) {
    return { ok: false, error: 'Flesserke is enkel voor de interne werking van VTK.' };
  }

  const requester = await deriveMemberRequester(session, input.groupId ?? undefined);
  const built = await buildReservationData(
    { ...input, ...requester, lines: [], depotLines: [] },
    session.groups.map((g) => g.id),
    await getLocale()
  );
  if (!built.ok) return built;
  const orderNumber = parseCollectGoOrderField(input.collectGoOrderNumber, await getLocale());
  if (!orderNumber.ok) return orderNumber;

  const outcome = await runSerializable(async (tx) => {
    // Een depotaanvraag (D14) bewerk je niet via dit formulier: het zou haar
    // artikels van de provincie laten staan naast materiaal van VTK.
    const existing = await tx.uitleenReservation.findFirst({
      where: { id: reservationId, owner: 'LOGISTIEK', userId: session.user.id, depotLines: { none: {} } },
      select: {
        status: true,
        flesserkeLines: {
          select: { flesserkeItemId: true, quantity: true, requestedQuantity: true, lineStatus: true, adminNote: true },
        },
      },
    });
    if (!existing) return 'NOT_FOUND' as const;
    if (existing.status !== 'REQUESTED') return 'LOCKED' as const;
    // Het team kan al lijnen afgevinkt, geweigerd of aangepast hebben (M26).
    // Een product waarvan het lid het gevraagde aantal niet wijzigde, houdt
    // dat; een ander aantal of een nieuw product is een nieuwe vraag. Dezelfde
    // regels als een materiaallijn (`carryMemberEdit`).
    const lineCreates = carryFlesserkeMemberEdit(existing.flesserkeLines, built.flesserkeLineCreates);
    // De eigen aanvraag telt niet mee: wat ze al vasthield, komt bij het
    // bewerken vrij voor haarzelf (M3). Een geweigerde lijn houdt niets vast.
    const shortage = await checkFlesserkeStock(tx, lineCreates.filter(holdsStock), {
      excludeReservationId: reservationId,
    });
    if (shortage) return shortage;
    await tx.uitleenFlesserkeLine.deleteMany({ where: { reservationId } });
    await tx.uitleenReservation.update({
      where: { id: reservationId },
      data: {
        ...built.scalars,
        ...(orderNumber.value !== undefined ? { collectGoOrderNumber: orderNumber.value } : {}),
        flesserkeLines: { create: lineCreates },
      },
    });
    if (orderNumber.value !== undefined) {
      await linkOrdersToReservation(tx, reservationId, orderNumber.value);
    }
    return 'OK' as const;
  });
  if (outcome === 'NOT_FOUND') return { ok: false, error: 'Aanvraag niet gevonden.' };
  if (outcome === 'LOCKED') {
    return { ok: false, error: 'Deze aanvraag is al beslist; bewerken kan niet meer.' };
  }
  if (outcome !== 'OK') return noFlesserkeStock(outcome, await getLocale());

  revalidateFlesserke();
  await noticeTeam('flesserke', 'CHANGED', reservationId);
  return { ok: true, message: 'Flesserke-aanvraag bijgewerkt.' };
}

/**
 * Een sjabloon maken van wat er nu in het aanvraagformulier staat (M5): de
 * lijnen uit de loods en die uit het depot van de provincie (D15).
 *
 * Elk lid mag dit, niet enkel Logistiek: de posten vroegen er zelf om, en het
 * oude argument (na één jaar dertig varianten van "cantus") gaat over de
 * keuzelijst en niet over wie mag aanmaken. De rem zit dan ook in de UI en niet
 * in de rechten: "Nieuw sjabloon" staat onderaan de keuzelijst met de bestaande
 * sjablonen, zodat je er eerst langs moet.
 *
 * De post is een label, geen filter: iedereen ziet elk sjabloon (zie
 * `requestTemplates`). Hij komt uit de groep waarnamens je aanvraagt, en enkel
 * als je daar echt bij hoort.
 *
 * Een depotlijn volgt de regels van het depot: een artikel dat niet meer in de
 * catalogus van de provincie staat, weigert het sjabloon met zijn naam (in "Jouw
 * aanvraag" staat het al met die waarschuwing en een knop om het weg te halen),
 * en meer dan het maximum wordt dat maximum, zoals de plusknop al doet. Een
 * externe komt hier niet: die maakt geen sjablonen, met of zonder depot.
 */
async function createTemplateFromSelectionActionImpl(input: {
  name: string;
  description?: string;
  groupId?: string | null;
  lines: Array<{ itemId: string; quantity: number }>;
  /** Artikels uit het depot; `itemId` is de id van `ProvincieItem`, zoals in een aanvraag. */
  depotLines?: Array<{ itemId: string; quantity: number }>;
}): Promise<ActionResult> {
  const session = await requireSession();
  // Een sjabloon is voor iedereen te kiezen; een externe krijgt er elders geen
  // te zien (B3), en mag er dus ook geen publiceren (S4). Zoals bij flesserke.
  // Daarmee kan een externe ook geen depotlijnen in een sjabloon zetten (D14).
  if (requestsAsExternal(session)) {
    return { ok: false, error: 'Sjablonen zijn er voor de posten en werkgroepen van VTK.' };
  }
  const tooMany = await templateLimitError(session.user.id);
  if (tooMany) return { ok: false, error: tooMany };

  const name = str(input.name).trim().slice(0, 120);
  if (!name) return { ok: false, error: 'Geef het sjabloon een naam.' };

  // Twee keer hetzelfde item in één sjabloon botst op de unieke index; optellen
  // geeft een nette lijst in plaats van een databasefout.
  const loodsInput = mergeTemplateLines(
    list(input.lines).filter(isQuantityLine).map((line) => ({ id: line.itemId, quantity: line.quantity }))
  );
  const depotInput = mergeTemplateLines(
    list(input.depotLines).filter(isQuantityLine).map((line) => ({ id: line.itemId, quantity: line.quantity }))
  );
  if (loodsInput.length === 0 && depotInput.length === 0) {
    return { ok: false, error: 'Kies eerst materiaal; een leeg sjabloon heeft geen nut.' };
  }

  const depot = checkTemplateDepotLines(depotInput, await templateDepotArticles(depotInput.map((line) => line.id)));
  if (depot.gone.length > 0) {
    return {
      ok: false,
      error: `"${depot.gone[0]}" staat niet meer in de catalogus van de provincie. Haal het uit je aanvraag en bewaar het sjabloon opnieuw.`,
    };
  }

  // Enkel bestaand, actief materiaal: een sjabloon dat naar een verwijderd item
  // wijst, zou bij elk gebruik stilzwijgend een lijn overslaan.
  const items = loodsInput.length
    ? await prisma.uitleenItem.findMany({
        where: { id: { in: loodsInput.map((line) => line.id) }, active: true, owner: 'LOGISTIEK' },
        select: { id: true },
      })
    : [];
  const known = new Set(items.map((item) => item.id));
  const lines = loodsInput.filter((line) => known.has(line.id)).map((line) => [line.id, line.quantity] as const);
  if (lines.length === 0 && depot.lines.length === 0) {
    return { ok: false, error: 'Geen van de gekozen items staat nog in de catalogus.' };
  }

  const groupId =
    input.groupId && session.groups.some((group) => group.id === input.groupId)
      ? input.groupId
      : null;

  // De naamcontrole en het aanmaken samen (L6): twee leden die tegelijk een
  // sjabloon "Cantus" bewaren, kregen er anders allebei een. De naam is hierboven
  // al ingekort, dus de controle kijkt naar wat er echt bewaard wordt.
  const outcome = await runSerializable(async (tx) => {
    const existing = await tx.uitleenRequestTemplate.findFirst({
      where: { name, active: true },
      select: { id: true },
    });
    if (existing) return 'DUPLICATE' as const;
    await tx.uitleenRequestTemplate.create({
      data: {
        name,
        description: str(input.description).trim().slice(0, 300) || null,
        groupId,
        createdById: session.user.id,
        lines: { create: lines.map(([itemId, quantity]) => ({ itemId, quantity })) },
        depotLines: { create: depot.lines },
      },
    });
    return 'CREATED' as const;
  });
  if (outcome === 'DUPLICATE') {
    return {
      ok: false,
      error: `Er bestaat al een sjabloon met de naam "${name}". Kies een andere naam, of gebruik het bestaande.`,
    };
  }

  revalidatePath('/materiaal');
  revalidatePath('/beheer/sjablonen');
  return { ok: true, message: `Sjabloon "${name}" bewaard. Iedereen kan het nu kiezen.` };
}

/**
 * De basisgegevens van je eigen evenement bijwerken (E1).
 *
 * Wat de aanvrager mag wijzigen, is wat hij zelf het best weet: waar het
 * doorgaat, wanneer het begint en eindigt, en hoeveel volk er komt. De nota
 * blijft van het team ("materiaal blijft staan tot maandag") en de naam blijft
 * staan, want daar hangen de aanvragen met hun eigen momentopname aan.
 *
 * Enkel voor een evenement van je eigen post of werkgroep, of een dat je zelf
 * aanmaakte; dezelfde grens als `memberEvents`.
 */
async function saveMemberEventActionImpl(input: {
  eventId: string;
  location: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  expectedAttendance: string;
}): Promise<ActionResult> {
  const session = await requireSession();
  const groupIds = session.groups.map((group) => group.id);

  const event = await prisma.uitleenEvent.findFirst({
    where: {
      id: input.eventId,
      OR: [
        ...(groupIds.length > 0 ? [{ groupId: { in: groupIds } }] : []),
        { createdById: session.user.id },
      ],
    },
    select: { id: true },
  });
  if (!event) return { ok: false, error: 'Dit evenement is niet van jou.' };

  const startAt = input.startDate
    ? parseBrusselsDateTime(`${input.startDate}T${input.startTime || '00:00'}`)
    : null;
  if (input.startDate && !startAt) return { ok: false, error: 'De startdag is ongeldig.' };
  const endAt = input.endDate
    ? parseBrusselsDateTime(`${input.endDate}T${input.endTime || '23:59'}`)
    : null;
  if (input.endDate && !endAt) return { ok: false, error: 'De einddag is ongeldig.' };
  if (startAt && endAt && endAt < startAt) {
    return { ok: false, error: 'Het einde ligt voor het begin.' };
  }

  const attendanceRaw = str(input.expectedAttendance).trim();
  const attendance = attendanceRaw ? Number(attendanceRaw) : null;
  if (attendance !== null && (!Number.isInteger(attendance) || attendance < 0)) {
    return { ok: false, error: 'De verwachte opkomst moet een getal zijn.' };
  }

  await prisma.uitleenEvent.update({
    where: { id: event.id },
    data: {
      location: str(input.location).trim().slice(0, 300) || null,
      startAt,
      startTimeKnown: Boolean(input.startDate && input.startTime),
      endAt,
      expectedAttendance: attendance,
    },
  });

  revalidatePath('/evenementen');
  revalidatePath(`/evenementen/${event.id}`);
  revalidatePath('/beheer/evenementen');
  return { ok: true, message: 'Evenement bijgewerkt.' };
}

/**
 * Materiaal noteren dat niet van Logistiek komt (E5): het theokot, de
 * vicepraeses, iemands eigen boxen.
 *
 * Puur informatief, zonder voorraad. Het staat er zodat de materiaallijst die de
 * dag zelf meegaat compleet is; stond de helft in een spreadsheet, dan gaat er
 * mis met precies dat deel dat niemand kon nalezen.
 */
async function addEventExtraItemActionImpl(input: {
  eventId: string;
  source: string;
  itemName: string;
  quantity: string;
  note?: string;
}): Promise<ActionResult> {
  const session = await requireSession();
  const groupIds = session.groups.map((group) => group.id);

  const event = await prisma.uitleenEvent.findFirst({
    where: {
      id: input.eventId,
      OR: [
        ...(groupIds.length > 0 ? [{ groupId: { in: groupIds } }] : []),
        { createdById: session.user.id },
      ],
    },
    select: { id: true },
  });
  if (!event) return { ok: false, error: 'Dit evenement is niet van jou.' };

  const itemName = str(input.itemName).trim();
  const source = str(input.source).trim();
  if (!itemName) return { ok: false, error: 'Geef aan over welk materiaal het gaat.' };
  if (!source) return { ok: false, error: 'Geef aan waar het vandaan komt.' };
  const quantity = Number(str(input.quantity).trim() || '1');
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return { ok: false, error: 'Het aantal moet een getal groter dan nul zijn.' };
  }

  await prisma.uitleenEventExtraItem.create({
    data: {
      eventId: event.id,
      source: source.slice(0, 120),
      itemName: itemName.slice(0, 200),
      quantity,
      note: (input.note ?? '').trim().slice(0, 300) || null,
      createdById: session.user.id,
    },
  });

  revalidatePath(`/evenementen/${event.id}`);
  revalidatePath('/beheer/evenementen');
  return { ok: true, message: 'Toegevoegd aan de materiaallijst.' };
}

/** Zo'n genoteerd stuk materiaal weer weghalen (E5). */
async function removeEventExtraItemActionImpl(itemId: string): Promise<ActionResult> {
  const session = await requireSession();
  const groupIds = session.groups.map((group) => group.id);

  const item = await prisma.uitleenEventExtraItem.findFirst({
    where: {
      id: itemId,
      event: {
        OR: [
          ...(groupIds.length > 0 ? [{ groupId: { in: groupIds } }] : []),
          { createdById: session.user.id },
        ],
      },
    },
    select: { id: true, eventId: true },
  });
  if (!item) return { ok: false, error: 'Dit item is niet van jou.' };

  await prisma.uitleenEventExtraItem.delete({ where: { id: item.id } });
  revalidatePath(`/evenementen/${item.eventId}`);
  revalidatePath('/beheer/evenementen');
  return { ok: true, message: 'Van de lijst gehaald.' };
}

/**
 * Onthouden dat de aanvrager deze aanvraag gezien heeft (R5).
 *
 * Loopt vanuit de detailpagina, niet vanuit een server component: een
 * paginabezoek mag niets wegschrijven, en een GET die een kolom aanpast is
 * precies wat een prefetch of een crawler ongewild kan doen.
 *
 * Alleen de aanvrager zelf: een collega uit dezelfde post die meekijkt, mag het
 * merkteken niet voor hem wegnemen.
 */
export async function markReservationSeenAction(reservationId: string): Promise<void> {
  const session = await requireSession();
  await prisma.uitleenReservation.updateMany({
    where: { id: reservationId, userId: session.user.id },
    data: { requesterSeenAt: new Date() },
  });
  revalidatePath('/reservaties');
}

/** Zie {@link markReservationSeenAction}, maar dan voor een rit. */
export async function markVanBookingSeenAction(bookingId: string): Promise<void> {
  const session = await requireSession();
  await prisma.uitleenTransportBooking.updateMany({
    where: { id: bookingId, userId: session.user.id },
    data: { requesterSeenAt: new Date() },
  });
  revalidatePath('/reservaties');
}

async function cancelReservationActionImpl(reservationId: string): Promise<ActionResult> {
  const session = await requireSession();

  const reservation = await prisma.uitleenReservation.findFirst({
    where: { id: reservationId, userId: session.user.id },
    include: { payments: true },
  });
  if (!reservation) return { ok: false, error: 'Reservatie niet gevonden.' };
  if (reservation.status !== 'REQUESTED' && reservation.status !== 'APPROVED') {
    return { ok: false, error: 'Deze aanvraag kan je niet meer annuleren.' };
  }
  if (reservation.payments.length > 0) {
    if (!reservation.payments.some((payment) => payment.status === 'SUCCEEDED')) {
      const expired = await expireOpenPayments(reservation.payments);
      if (!expired.ok) return { ok: false, error: expired.error };
    }
  }
  if (reservation.payments.some((payment) => payment.status === 'SUCCEEDED')) {
    return {
      ok: false,
      error: 'Deze aanvraag is al betaald; mail logistiek@vtk.be om ze te annuleren.',
    };
  }

  // Lezen, annuleren en de historiek schrijven in één transactie: wat het team
  // te horen krijgt, hangt af van de toestand vlak voor het annuleren (L1).
  const outcome = await runSerializable(async (tx) => {
    const current = await tx.uitleenReservation.findFirst({
      where: {
        id: reservation.id,
        userId: session.user.id,
        status: { in: ['REQUESTED', 'APPROVED'] },
        payments: { none: { status: 'SUCCEEDED' } },
      },
      select: {
        owner: true,
        status: true,
        teamNotifiedAt: true,
        lines: { select: { id: true }, take: 1 },
        flesserkeLines: { select: { id: true }, take: 1 },
        depotLines: { select: { id: true }, take: 1 },
      },
    });
    if (!current) return null;
    // Kreeg het team de aanvraag al te zien, of stond ze goedgekeurd, dan gaat
    // de annulatie terug in de wachtrij van de teammelding (`teamNotifiedAt`
    // null). Een aanvraag die nog niemand zag, verdwijnt gewoon: stempelen.
    const tellTeam = current.status === 'APPROVED' || current.teamNotifiedAt !== null;
    await tx.uitleenReservation.update({
      where: { id: reservation.id },
      data: { status: 'CANCELLED', teamNotifiedAt: tellTeam ? null : new Date() },
    });
    await writeAudit(
      tx,
      { reservationId: reservation.id },
      {
        kind: 'STATUS_CHANGED',
        fromStatus: current.status,
        toStatus: 'CANCELLED',
        note: 'Geannuleerd door de aanvrager',
        actorId: session.user.id,
      }
    );
    if (current.owner === 'THEOKOT') return { tellTeam, kinds: ['theokot' as const] };
    const kinds: Array<'materiaal' | 'flesserke' | 'theokot'> = [];
    // Een depotaanvraag (D14) loopt mee in de meldingen van materiaal.
    if (current.lines.length > 0 || current.depotLines.length > 0) kinds.push('materiaal');
    if (current.flesserkeLines.length > 0) kinds.push('flesserke');
    return { tellTeam, kinds };
  });
  if (!outcome) {
    return { ok: false, error: 'Deze aanvraag kan niet meer veilig geannuleerd worden.' };
  }

  revalidateMember();
  revalidatePath('/beheer');
  revalidatePath('/beheer/aanvragen');
  revalidatePath('/beheer/theokot', 'layout');
  // Begint ze binnen het etmaal, dan meteen; anders in de uurlijkse bundel.
  if (outcome.tellTeam) {
    for (const kind of outcome.kinds) await notifyTeamIfUrgent(kind, reservation.id);
  }
  // De persoonlijke wachtrij altijd: wie de aanvraag nog niet zag, krijgt er
  // ook de annulatie niet van (zie `instantRecipients` en `digestPlan`).
  for (const kind of outcome.kinds) {
    if (kind !== 'theokot') await noticeTeam(kind, 'CANCELLED', reservation.id);
  }
  return { ok: true, message: 'Aanvraag geannuleerd.' };
}

/** Live beschikbaarheid voor de gekozen periode (zachte indicatie in de catalogus). */
async function checkAvailabilityActionImpl(input: {
  pickupDate: string;
  returnDate: string;
}): Promise<{ ok: true; availability: Array<{ itemId: string; available: number }> } | { ok: false }> {
  await requireSession();
  const pickupDate = parseDateOnly(input.pickupDate);
  const returnDate = parseDateOnly(input.returnDate);
  if (!pickupDate || !returnDate || returnDate < pickupDate) return { ok: false };
  return { ok: true, availability: await availabilityForRange(pickupDate, returnDate) };
}

async function createVanBookingActionImpl(input: TransportFormInput & {
  /** Koepel-evenement (A8), of `createEvent` om er een te maken van `eventName`. */
  eventId?: string | null;
  createEvent?: boolean;
  /** Post of werkgroep waarvoor de rit dient; leeg = de eerste van het lid. */
  groupId?: string | null;
}): Promise<ActionResult> {
  const session = await requireSession();
  const blocked = (await externalGate(session)) ?? (await openRequestCap(session.user.id));
  if (blocked) return blocked;

  // Zoals bij een materiaalaanvraag: de rit hangt aan de post waarvoor ze dient.
  // Dat stond hier niet, waardoor elke rit van een lid als "Interne post" zonder
  // naam in het beheer stond en de post ze onderling niet kon zien.
  const requester = await deriveMemberRequester(session, input.groupId ?? undefined);
  const built = await buildTransportBookings(input, {
    userId: session.user.id,
    eventId: null,
    requesterType: requester.requesterType,
    groupId: requester.groupId,
    requesterName: requester.requesterName ?? null,
    // De aanvragende post kiest standaard zelf de chauffeur (F6.10). Een extern
    // lid heeft geen post, en bij de kar valt het in `buildTransportBookings` weg.
    assignedGroupId: requester.memberGroupId,
    locale: await getLocale(),
  });
  if (!built.ok) return { ok: false, error: built.error };

  // Het evenement pas ná de validatie van de rit, en in dezelfde transactie als
  // de ritten en hun bijrijders (L6): zo blijft er geen evenement of halve
  // aanvraag achter van iets wat daarna toch mislukte.
  const outcome = await runSerializable(async (tx) => {
    const event = await resolveEventId(tx, session, { ...input, eventStart: undefined }, requester.groupId);
    if (!event.ok) return event;

    const created = await tx.uitleenTransportBooking.createManyAndReturn({
      data: built.bookings.map((booking) => ({ ...booking, eventId: event.eventId })),
      select: { id: true },
    });

    // Bijrijders per boeking (V2). `createMany` kan geen geneste rijen
    // schrijven, en heen en terug krijgen dezelfde rijen: daarna leiden ze hun
    // eigen leven, want op de terugrit kan iemand anders meerijden.
    if (built.helpers.length > 0) {
      await tx.uitleenTransportHelper.createMany({
        data: created.flatMap((booking) =>
          built.helpers.map((helper) => ({
            transportBookingId: booking.id,
            name: helper.name,
            phone: helper.phone,
            addedById: session.user.id,
          }))
        ),
      });
    }
    return { ok: true as const, event, created };
  });
  if (!outcome.ok) return { ok: false, error: outcome.error };
  const { event, created } = outcome;

  // Eén melding per aanvraag en niet per boeking: heen en terug (of twee
  // voertuigen) zijn samen één vraag, en de mail toont ze allebei. Ze vertrekt
  // gebundeld (R4); enkel een rit die binnen 24 uur begint, gaat meteen door.
  if (created[0]) await notifyTeamIfUrgent('transport', created[0].id);
  if (created[0]) await noticeTeam('transport', 'NEW', created[0].id);

  revalidateMember();
  const what =
    built.vehicleCount > 1
      ? `${built.vehicleCount} voertuigen aangevraagd`
      : built.roundTrip
        ? 'Heen- en terugrit aangevraagd'
        : 'Rit aangevraagd';
  return {
    ok: true,
    message: `${what}. Je vindt de status bij Mijn aanvragen.`,
    eventCreated: event.created,
  };
}

/**
 * Je eigen rit aanpassen, ook nadat ze goedgekeurd is (T5, T13).
 *
 * Wat je mag wijzigen, is wat je zelf het best weet: de uren, waarvoor de rit
 * dient en waar ze heen gaat. Het voertuig en de chauffeur blijven van het team;
 * die hangen aan de planning van de hele week.
 *
 * Was ze goedgekeurd, dan valt die goedkeuring weg. De botsingscontrole gebeurt
 * bij het goedkeuren, dus verschoven uren zonder nieuwe beslissing zouden twee
 * ritten op hetzelfde moment kunnen zetten. Vanaf het afronden kan er niets meer
 * aan: die rit is gereden.
 */
async function editVanBookingActionImpl(
  bookingId: string,
  input: {
    startAt: string;
    endAt: string;
    purpose: string;
    destination: string;
    pickupAddress: string;
  }
): Promise<ActionResult> {
  const session = await requireSession();
  const blocked = await externalGate(session);
  if (blocked) return blocked;

  const purpose = str(input.purpose).trim();
  if (!purpose) return { ok: false, error: 'Beschrijf waarvoor je het voertuig nodig hebt.' };

  const startAt = parseBrusselsDateTime(input.startAt);
  const endAt = parseBrusselsDateTime(input.endAt);
  if (!startAt || !endAt) return { ok: false, error: 'Vul een geldig begin- en einduur in.' };
  if (endAt <= startAt) return { ok: false, error: 'Het einduur ligt voor het beginuur.' };
  if (!isOnQuarterHour(startAt) || !isOnQuarterHour(endAt)) {
    return { ok: false, error: 'Kies uren op het kwartier (bv. 14:00, 14:15).' };
  }

  const outcome = await runSerializable(async (tx) => {
    const existing = await tx.uitleenTransportBooking.findFirst({
      where: { id: bookingId, userId: session.user.id },
      select: { status: true },
    });
    if (!existing) return 'NOT_FOUND' as const;
    if (existing.status !== 'REQUESTED' && existing.status !== 'APPROVED') {
      return 'LOCKED' as const;
    }
    const wasApproved = existing.status === 'APPROVED';
    await tx.uitleenTransportBooking.update({
      where: { id: bookingId },
      data: {
        startAt,
        endAt,
        purpose: purpose.slice(0, 300),
        destination: str(input.destination).trim().slice(0, 300) || null,
        pickupAddress: str(input.pickupAddress).trim().slice(0, 300) || null,
        ...(wasApproved
          ? {
              // Zie `editReservationAction`: `decidedAt` blijft staan als teken
              // dat deze rit al eens beslist was.
              status: 'REQUESTED' as const,
              paymentMode: null,
            }
          : {}),
      },
    });
    await writeAudit(tx, { transportBookingId: bookingId }, {
      kind: wasApproved ? 'STATUS_CHANGED' : 'EDITED',
      fromStatus: wasApproved ? 'APPROVED' : null,
      toStatus: wasApproved ? 'REQUESTED' : null,
      note: wasApproved
        ? 'Aangepast door de aanvrager; opnieuw te beslissen'
        : 'Aangepast door de aanvrager',
      actorId: session.user.id,
    });
    return wasApproved ? ('REOPENED' as const) : ('OK' as const);
  });

  if (outcome === 'NOT_FOUND') return { ok: false, error: 'Rit niet gevonden.' };
  if (outcome === 'LOCKED') {
    return { ok: false, error: 'Deze rit is afgerond of geannuleerd; aanpassen kan niet meer.' };
  }

  revalidateMember();
  revalidatePath('/beheer/vervoer');
  revalidatePath('/beheer/vervoer/week');
  await noticeTeam('transport', 'CHANGED', bookingId);
  if (outcome === 'REOPENED') {
    await notifyTransport(
      [bookingId],
      'EDITED',
      'De rit is aangepast na de goedkeuring en moet opnieuw beslist worden.',
      { actorId: session.user.id }
    );
    return { ok: true, message: 'Rit bijgewerkt. Logistiek moet ze opnieuw goedkeuren.' };
  }
  return { ok: true, message: 'Rit bijgewerkt.' };
}

async function cancelVanBookingActionImpl(bookingId: string): Promise<ActionResult> {
  const session = await requireSession();

  const booking = await prisma.uitleenTransportBooking.findFirst({
    where: { id: bookingId, userId: session.user.id },
    include: { payments: true },
  });
  if (!booking) return { ok: false, error: 'Rit niet gevonden.' };
  if (booking.status !== 'REQUESTED' && booking.status !== 'APPROVED') {
    return { ok: false, error: 'Deze rit kan je niet meer annuleren.' };
  }
  if (booking.payments.length > 0 && !booking.payments.some((payment) => payment.status === 'SUCCEEDED')) {
    const expired = await expireOpenPayments(booking.payments);
    if (!expired.ok) return { ok: false, error: expired.error };
  }
  if (booking.payments.some((payment) => payment.status === 'SUCCEEDED')) {
    return { ok: false, error: 'Deze rit is al betaald; mail logistiek@vtk.be om ze te annuleren.' };
  }

  // Een heen-en-terugaanvraag annuleer je in haar geheel: enkel de heenrit
  // annuleren laat een terugrit staan die niemand meer gaat rijden. Lezen,
  // annuleren en de historiek schrijven in één transactie, zoals bij een
  // materiaalaanvraag (L1).
  const legs = await runSerializable(async (tx) => {
    const current = await tx.uitleenTransportBooking.findMany({
      where: {
        ...(booking.tripGroupId ? { tripGroupId: booking.tripGroupId } : { id: booking.id }),
        userId: session.user.id,
        status: { in: ['REQUESTED', 'APPROVED'] },
        payments: { none: { status: 'SUCCEEDED' } },
      },
      select: { id: true, status: true, teamNotifiedAt: true },
    });
    if (current.length === 0) return [];
    // Zie `cancelReservationAction`: wat het team al zag of goedkeurde, komt in
    // de teammelding; wat nog niemand zag, wordt gestempeld en verdwijnt.
    const tellTeam = current.some((leg) => leg.status === 'APPROVED' || leg.teamNotifiedAt !== null);
    await tx.uitleenTransportBooking.updateMany({
      where: { id: { in: current.map((leg) => leg.id) } },
      data: { status: 'CANCELLED', teamNotifiedAt: tellTeam ? null : new Date() },
    });
    for (const leg of current) {
      await writeAudit(
        tx,
        { transportBookingId: leg.id },
        {
          kind: 'STATUS_CHANGED',
          fromStatus: leg.status,
          toStatus: 'CANCELLED',
          note: 'Geannuleerd door de aanvrager',
          actorId: session.user.id,
        }
      );
    }
    return current.map((leg) => ({ id: leg.id, tellTeam }));
  });
  if (legs.length === 0) {
    return { ok: false, error: 'Deze rit kan niet meer veilig geannuleerd worden.' };
  }

  revalidateMember();
  revalidatePath('/beheer');
  revalidatePath('/beheer/vervoer');
  revalidatePath('/beheer/vervoer/week');
  // De chauffeur meteen; het team meteen als de rit binnen het etmaal vertrekt,
  // anders in de uurlijkse bundel.
  await notifyDriversOfCancellation(
    legs.map((leg) => leg.id),
    session.user.id
  );
  // Elke helft proberen: de wachtrij neemt van een heen-en-terugaanvraag maar
  // één helft op, en welke dat is, hangt af van de volgorde van aanmaken. De
  // eerste die raak is, stempelt ze allebei.
  if (legs[0].tellTeam) {
    for (const leg of legs) await notifyTeamIfUrgent('transport', leg.id);
  }
  // Eén keer per aanvraag: heen en terug zijn samen één melding.
  await noticeTeam('transport', 'CANCELLED', legs[0].id);
  return {
    ok: true,
    message: legs.length > 1 ? 'Heen- en terugrit geannuleerd.' : 'Rit geannuleerd.',
  };
}

// ---------------------------------------------------------------------------
// Online betalen
// ---------------------------------------------------------------------------

export type StartPaymentResult = { ok: true; url: string } | { ok: false; error: string };

const CHECKOUT_MINUTES = 30;

/**
 * Start een online betaling voor een goedgekeurde reservatie of rit en geeft de
 * checkout-URL van de provider terug; de client stuurt de browser erheen.
 * Enkel de huurprijs wordt online betaald; de waarborg blijft cash bij afhaling.
 */
async function startPaymentActionImpl(
  target: 'reservation' | 'van',
  id: string
): Promise<StartPaymentResult> {
  const session = await requireSession();

  const record =
    target === 'reservation'
      ? await prisma.uitleenReservation.findFirst({
          where: { id, userId: session.user.id },
          include: { payments: true },
        })
      : await prisma.uitleenTransportBooking.findFirst({
          where: { id, userId: session.user.id },
          include: { payments: true },
        });

  if (!record) return { ok: false, error: 'Niet gevonden.' };
  const payableStatus =
    record.status === 'APPROVED' ||
    (target === 'van' && record.status === 'COMPLETED');
  if (!payableStatus) {
    return { ok: false, error: 'Betalen kan pas nadat de aanvraag goedgekeurd is.' };
  }
  if (record.paymentMode !== 'ONLINE') {
    return { ok: false, error: 'Deze reservatie betaal je ter plaatse, niet online.' };
  }
  if (record.paidOfflineAt || record.payments.some((payment) => payment.status === 'SUCCEEDED')) {
    return { ok: false, error: 'Al betaald.' };
  }
  const amountCents =
    target === 'reservation'
      ? (record as { totalPriceCents: number }).totalPriceCents
      : (record as { priceCents: number }).priceCents;
  if (amountCents <= 0) return { ok: false, error: 'Er valt niets online te betalen.' };

  // Een nog lopende checkout hergebruiken we in plaats van er een tweede te starten.
  const pending = record.payments.find(
    (payment) =>
      (payment.status === 'CREATED' || payment.status === 'PENDING') &&
      (!payment.expiresAt || payment.expiresAt > new Date())
  );
  if (pending?.checkoutUrl) return { ok: true, url: pending.checkoutUrl };
  if (pending) {
    return { ok: false, error: 'Je betaling wordt klaargezet. Probeer over enkele seconden opnieuw.' };
  }

  const gateway = paymentGateway();
  const attempt = record.payments.length + 1;
  const idempotencyKey = `${target === 'reservation' ? 'res' : 'van'}:${record.id}:${attempt}`;
  const expiresAt = new Date(Date.now() + CHECKOUT_MINUTES * 60 * 1000);
  const base = logistiekBaseUrl();
  const detailPath = target === 'reservation' ? `/reservaties/${record.id}` : `/vervoer/${record.id}`;

  let payment;
  try {
    payment = await prisma.uitleenPayment.create({
      data: {
        reservationId: target === 'reservation' ? record.id : null,
        transportBookingId: target === 'van' ? record.id : null,
        provider: gateway.name,
        idempotencyKey,
        amountCents,
        expiresAt,
      },
    });
  } catch (error) {
    // Twee gelijktijdige klikken gebruiken dezelfde attempt/idempotency key. De
    // winnaar maakt de checkout; de andere request maakt nooit een tweede aan.
    const concurrent = await prisma.uitleenPayment.findUnique({
      where: { provider_idempotencyKey: { provider: gateway.name, idempotencyKey } },
    });
    if (concurrent?.checkoutUrl) return { ok: true, url: concurrent.checkoutUrl };
    if (concurrent) {
      return { ok: false, error: 'Je betaling wordt klaargezet. Probeer over enkele seconden opnieuw.' };
    }
    throw error;
  }

  try {
    const checkout = await gateway.createCheckout({
      orderId: record.id,
      orderNumber: record.id.slice(-8).toUpperCase(),
      buyerEmail: session.user.email,
      eventName: target === 'reservation' ? 'VTK uitleendienst' : 'VTK transport',
      currency: 'EUR',
      lines: [
        {
          name: target === 'reservation' ? 'Huur materiaal' : 'Transport',
          quantity: 1,
          unitAmountCents: amountCents,
        },
      ],
      expiresAt,
      successUrl: `${base}${detailPath}?betaling=1`,
      cancelUrl: `${base}${detailPath}`,
      attempt,
    });

    await prisma.uitleenPayment.update({
      where: { id: payment.id },
      data: {
        providerCheckoutId: checkout.checkoutId,
        providerPaymentId: checkout.paymentId ?? null,
        checkoutUrl: checkout.url,
        status: checkout.status === 'SUCCEEDED' ? 'SUCCEEDED' : 'PENDING',
        succeededAt: checkout.status === 'SUCCEEDED' ? new Date() : null,
      },
    });

    return { ok: true, url: checkout.url };
  } catch (error) {
    // Zonder deze regel liet een storing bij Mollie geen enkel spoor na: het lid
    // zag "niet bereikbaar", de logs bleven leeg (S7).
    console.error(`[betaling] checkout aanmaken mislukt voor ${target} ${record.id}:`, error);
    await prisma.uitleenPayment.update({
      where: { id: payment.id },
      data: { status: 'FAILED', failedAt: new Date() },
    });
    return { ok: false, error: 'De betaalprovider is niet bereikbaar. Probeer straks opnieuw.' };
  }
}

// ---------------------------------------------------------------------------
// Beschikbaarheid van chauffeurs (V1)
// ---------------------------------------------------------------------------

/**
 * Een venster waarin je kan rijden toevoegen.
 *
 * Hier en niet in `app/actions/beheer.ts`: een chauffeur heeft geen
 * `logistiek.manage` (zie `UitleenDriver` in de schema-comment), en zijn eigen
 * beschikbaarheid ingeven is precies wat hij zonder beheerrechten moet kunnen.
 * Dezelfde `isDriver()`-hercheck als `approveTransportAction` gebruikt.
 *
 * Overlappende vensters worden samengevoegd: twee keer "zaterdagvoormiddag"
 * intekenen hoort geen twee banden op te leveren die je apart moet weghalen.
 */
async function addAvailabilityActionImpl(input: {
  startAt: string;
  endAt: string;
  note?: string;
  /** Beschikbaar, liever niet of enkel in noodgeval; standaard beschikbaar. */
  kind?: AvailabilityKind;
}): Promise<ActionResult> {
  const session = await requireSession();
  if (!(await isVanDriver(session.user.id))) {
    return { ok: false, error: 'Enkel karchauffeurs kunnen beschikbaarheid doorgeven.' };
  }

  const range = parseAvailabilityRange(input);
  if ('error' in range) return { ok: false, error: range.error };
  const kind: AvailabilityKind = isAvailabilityKind(input.kind) ? input.kind : 'JA';

  const note = (input.note ?? '').trim().slice(0, 300) || null;

  await runSerializable((tx) =>
    placeAvailabilityWindow(tx, session.user.id, { ...range, kind, note })
  );

  revalidatePath('/ritten/beschikbaarheid');
  revalidatePath('/beheer/vervoer/week');
  return { ok: true, message: 'Beschikbaarheid opgeslagen.' };
}

/**
 * Een venster korter of langer maken, of van soort veranderen: de randen die je
 * in het rooster versleept, en de soort die je in het menuutje van een band
 * kiest.
 *
 * Geen `remove` gevolgd door een `add` vanuit de browser: dat zijn twee
 * roundtrips, en faalt de tweede, dan is je venster weg in plaats van verzet.
 * Hier gebeurt het in één transactie, met dezelfde regels als bij toevoegen:
 * raakt de nieuwe rand een venster van dezelfde soort, dan smelten ze samen;
 * schuift ze over een andere soort, dan maakt die plaats. De nota gaat mee, en
 * de soort ook, tenzij je er een nieuwe meegeeft.
 */
async function editAvailabilityActionImpl(
  id: string,
  input: { startAt: string; endAt: string; kind?: AvailabilityKind }
): Promise<ActionResult> {
  const session = await requireSession();
  if (!(await isVanDriver(session.user.id))) {
    return { ok: false, error: 'Enkel karchauffeurs kunnen beschikbaarheid doorgeven.' };
  }

  const range = parseAvailabilityRange(input);
  if ('error' in range) return { ok: false, error: range.error };
  if (input.kind !== undefined && !isAvailabilityKind(input.kind)) {
    return { ok: false, error: 'Die soort beschikbaarheid ken ik niet.' };
  }

  const edited = await runSerializable(async (tx) => {
    // Enkel je eigen venster; het team beheert dit niet voor je.
    const row = await tx.uitleenDriverAvailability.findFirst({
      where: { id, userId: session.user.id },
      select: { id: true, kind: true, note: true },
    });
    if (!row) return false;
    await tx.uitleenDriverAvailability.delete({ where: { id: row.id } });
    await placeAvailabilityWindow(tx, session.user.id, {
      ...range,
      kind: input.kind ?? row.kind,
      note: row.note,
    });
    return true;
  });
  if (!edited) return { ok: false, error: 'Dit venster bestaat niet (meer).' };

  revalidatePath('/ritten/beschikbaarheid');
  revalidatePath('/beheer/vervoer/week');
  return { ok: true, message: 'Venster aangepast.' };
}

/** Hoe ver een herstel mag reiken: een week plus de nacht erna, met wat marge. */
const MAX_RESTORE_SPAN_MS = 9 * 24 * 60 * 60 * 1000;
/** Meer vensters in één week bestaat niet; dit is een rem op rommel, geen limiet. */
const MAX_RESTORE_WINDOWS = 300;

/**
 * Een stuk van je beschikbaarheid terugzetten zoals het stond: de knop
 * "Ongedaan maken" in de melding na een sleep.
 *
 * Het stuk en hoe het eruitzag, komen van de browser, die het net voor de
 * wijziging vastlegde. Dat mag: het gaat enkel over je eigen vensters, en wat
 * je hier meestuurt, had je ook gewoon kunnen intekenen. Wat buiten het stuk
 * ligt, blijft staan (`replaceRange`), ook wanneer de server je venster bij de
 * wijziging met dat ernaast had samengevoegd.
 */
async function restoreAvailabilityActionImpl(input: {
  startAt: string;
  endAt: string;
  windows: Array<{ startAt: string; endAt: string; kind: AvailabilityKind; note: string | null }>;
}): Promise<ActionResult> {
  const session = await requireSession();
  if (!(await isVanDriver(session.user.id))) {
    return { ok: false, error: 'Enkel karchauffeurs kunnen beschikbaarheid doorgeven.' };
  }

  const from = new Date(input.startAt);
  const to = new Date(input.endAt);
  if (
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(to.getTime()) ||
    to <= from ||
    to.getTime() - from.getTime() > MAX_RESTORE_SPAN_MS ||
    !Array.isArray(input.windows) ||
    input.windows.length > MAX_RESTORE_WINDOWS
  ) {
    return { ok: false, error: 'Dit kan niet meer ongedaan gemaakt worden.' };
  }
  const wanted: Range[] = [];
  for (const window of input.windows) {
    const startAt = new Date(window?.startAt);
    const endAt = new Date(window?.endAt);
    if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime())) continue;
    if (!isAvailabilityKind(window.kind)) continue;
    const note = typeof window.note === 'string' ? window.note.trim().slice(0, 300) || null : null;
    wanted.push({ startAt, endAt, kind: window.kind, note });
  }

  await runSerializable(async (tx) => {
    await replaceAvailabilityRange(tx, session.user.id, wanted, from, to);
  });

  revalidatePath('/ritten/beschikbaarheid');
  revalidatePath('/beheer/vervoer/week');
  return { ok: true, message: 'Teruggezet zoals het stond.' };
}

/**
 * Je beschikbaarheid van vorige week overnemen in deze week.
 *
 * De meeste chauffeurs hebben elke week ongeveer hetzelfde rooster, en dat
 * telkens opnieuw intekenen is precies het werk waardoor mensen het laten.
 * Vervangt wat er deze week al stond: twee roosters over elkaar leggen geeft
 * een week die geen van beide is. Het scherm vraagt daarom eerst bevestiging
 * wanneer er al iets stond, en biedt achteraf "Ongedaan maken".
 *
 * Dezelfde uren op de klok, ook over een zomeruurwissel heen (`shiftWeeks`), en
 * dezelfde weekgrens als het raster: maandag 05:00. De weeknota gaat niet mee;
 * "ik ben er vrijdag niet" van vorige week geldt deze week niet vanzelf.
 */
async function copyPreviousWeekAvailabilityActionImpl(input: {
  /** Een dag in de week, als `YYYY-MM-DD`; de maandag volgt eruit. */
  week: string;
}): Promise<ActionResult> {
  const session = await requireSession();
  if (!(await isVanDriver(session.user.id))) {
    return { ok: false, error: 'Enkel karchauffeurs kunnen beschikbaarheid doorgeven.' };
  }

  const day = parseDateOnly(input.week);
  if (!day) return { ok: false, error: 'Die week begrijp ik niet.' };
  const monday = startOfWeek(day);
  const { weekStart, weekEnd } = availabilityWeekBounds(monday);
  const previous = availabilityWeekBounds(new Date(monday.getTime() - 7 * 24 * 60 * 60 * 1000));

  const copied = await runSerializable(async (tx) => {
    const source = await tx.uitleenDriverAvailability.findMany({
      where: {
        userId: session.user.id,
        startAt: { lt: previous.weekEnd },
        endAt: { gt: previous.weekStart },
      },
      select: { startAt: true, endAt: true, kind: true, note: true },
    });
    if (source.length === 0) return 0;
    // Op vorige week geknipt voor het opschuiven: een venster dat over de
    // weekgrens liep, brengt anders een stuk van déze week mee naar de
    // volgende.
    const wanted = source.map((row) => ({
      startAt: shiftWeeks(row.startAt < previous.weekStart ? previous.weekStart : row.startAt, 1),
      endAt: shiftWeeks(row.endAt > previous.weekEnd ? previous.weekEnd : row.endAt, 1),
      kind: row.kind,
      note: row.note,
    }));
    await replaceAvailabilityRange(tx, session.user.id, wanted, weekStart, weekEnd);
    return source.length;
  });
  if (copied === 0) {
    return { ok: false, error: 'Vorige week staat er niets in om over te nemen.' };
  }

  revalidatePath('/ritten/beschikbaarheid');
  revalidatePath('/beheer/vervoer/week');
  return {
    ok: true,
    message:
      copied === 1
        ? '1 venster van vorige week overgenomen.'
        : `${copied} vensters van vorige week overgenomen.`,
  };
}

/**
 * Wat er tussen `from` en `to` staat vervangen door `wanted`. Gedeeld door een
 * week overnemen en ongedaan maken; het rekenwerk staat puur in
 * `replaceRange`.
 */
async function replaceAvailabilityRange(
  tx: Prisma.TransactionClient,
  userId: string,
  wanted: Range[],
  from: Date,
  to: Date
): Promise<void> {
  const touching = await tx.uitleenDriverAvailability.findMany({
    where: { userId, startAt: { lt: to }, endAt: { gt: from } },
    select: { id: true, startAt: true, endAt: true, kind: true, note: true },
  });
  if (touching.length > 0) {
    await tx.uitleenDriverAvailability.deleteMany({
      where: { id: { in: touching.map((row) => row.id) } },
    });
  }
  const ranges = replaceRange(touching, wanted, from, to);
  if (ranges.length > 0) {
    await tx.uitleenDriverAvailability.createMany({
      data: ranges.map((range) => ({
        userId,
        startAt: range.startAt,
        endAt: range.endAt,
        kind: range.kind,
        note: range.note ?? null,
      })),
    });
  }
}

/** Begin en einde van een venster, als het geldige kwartieren zijn. */
function parseAvailabilityRange(input: {
  startAt: string;
  endAt: string;
}): { startAt: Date; endAt: Date } | { error: string } {
  const startAt = parseBrusselsDateTime(input.startAt);
  const endAt = parseBrusselsDateTime(input.endAt);
  if (!startAt || !endAt) return { error: 'Kies een begin- en eindmoment.' };
  if (endAt <= startAt) return { error: 'Het einde ligt voor het begin.' };
  if (!isOnQuarterHour(startAt) || !isOnQuarterHour(endAt)) {
    return { error: 'Kies uren op het kwartier (bv. 14:00, 14:15).' };
  }
  return { startAt, endAt };
}

/**
 * Eén venster neerleggen tussen wat er al staat. Gedeeld door toevoegen en
 * verzetten, zodat een versleepte rand precies doet wat een nieuwe sleep doet.
 */
async function placeAvailabilityWindow(
  tx: Prisma.TransactionClient,
  userId: string,
  window: { startAt: Date; endAt: Date; kind: AvailabilityKind; note: string | null }
): Promise<void> {
  const { startAt, endAt, kind, note } = window;
  // Alles wat dit venster raakt. `lte`/`gte` en niet `lt`/`gt`: twee vensters
  // die op elkaar aansluiten (12:00-14:00 en 14:00-18:00) zijn één blok van 12
  // tot 18, en als twee banden naast elkaar zien ze eruit als een gaatje dat
  // er niet is.
  const touching = await tx.uitleenDriverAvailability.findMany({
    where: { userId, startAt: { lte: endAt }, endAt: { gte: startAt } },
    select: { id: true, startAt: true, endAt: true, note: true, kind: true },
  });
  // Dezelfde soort gaat erin op; een andere soort maakt plaats. Zonder dat
  // tweede zou hetzelfde uur tegelijk "beschikbaar" en "enkel in noodgeval"
  // zeggen, en dan is er geen antwoord meer.
  const same = touching.filter((row) => row.kind === kind);
  const others = touching.filter((row) => row.kind !== kind);

  const from = same.reduce((earliest, row) => (row.startAt < earliest ? row.startAt : earliest), startAt);
  const to = same.reduce((latest, row) => (row.endAt > latest ? row.endAt : latest), endAt);
  // De nota van het nieuwe venster wint; die van de oude blijft staan wanneer
  // het nieuwe er geen heeft, zodat "enkel met de auto" niet stil verdwijnt.
  const keptNote = note ?? same.find((row) => row.note)?.note ?? null;

  if (touching.length > 0) {
    await tx.uitleenDriverAvailability.deleteMany({
      where: { id: { in: touching.map((row) => row.id) } },
    });
  }
  await tx.uitleenDriverAvailability.create({
    data: { userId, startAt: from, endAt: to, kind, note: keptNote },
  });
  // Wat er van de andere soorten buiten dit venster lag, komt terug.
  const remainder = others.flatMap((row) =>
    subtractRange({ startAt: row.startAt, endAt: row.endAt, kind: row.kind }, from, to)
  );
  if (remainder.length > 0) {
    await tx.uitleenDriverAvailability.createMany({
      data: remainder.map((range) => ({
        userId,
        startAt: range.startAt,
        endAt: range.endAt,
        kind: range.kind,
      })),
    });
  }
}

/**
 * De beschikbaarheid van één dag in één keer herschrijven (V1, mobiel).
 *
 * Het intekenrooster op een telefoon werkt per uurvakje: je veegt over de uren
 * dat je kan, en veegt er nog eens over om ze weg te halen. Dat is geen "voeg
 * toe" en geen "haal weg" maar "zo ziet die dag er nu uit", en daar hoort één
 * actie bij. Met alleen `add` en `remove` erbovenop zou een halve dag wissen
 * neerkomen op een venster weghalen en er twee terugzetten, met drie
 * roundtrips en een half opgeslagen dag als er eentje faalt.
 *
 * De dagranden zijn Belgisch en liggen op 05:00, niet op middernacht: wie tot
 * twee uur 's nachts kan rijden, zegt dat op de dag van de avond ervoor
 * (`DAG_START_UUR`). Vensters die over die rand lopen worden gesplitst: één dag
 * herschrijven mag de dagen ernaast niet stil wegvegen. Zie
 * `lib/availability-day.ts`, waar dat rekenwerk puur en getest staat.
 */
async function setAvailabilityDayActionImpl(input: {
  /** De dag, als `YYYY-MM-DD` in Belgische tijd. */
  day: string;
  /** De vakjes die aan staan (0 tot en met 23 vanaf 05:00), met hun soort. */
  hours: Array<{ hour: number; kind: AvailabilityKind }>;
}): Promise<ActionResult> {
  const session = await requireSession();
  if (!(await isVanDriver(session.user.id))) {
    return { ok: false, error: 'Enkel karchauffeurs kunnen beschikbaarheid doorgeven.' };
  }

  const day = parseDateOnly(input.day);
  if (!day) return { ok: false, error: 'Die dag begrijp ik niet.' };
  const { dayStart, dayEnd } = availabilityDayBounds(day);

  // Rommel eruit filteren en niet weigeren: dit komt van een raster waarop je
  // veegt, niet van een formulier waarin je typt.
  const hours = Array.isArray(input.hours)
    ? input.hours.filter((cell) => Number.isInteger(cell?.hour) && isAvailabilityKind(cell?.kind))
    : [];

  await runSerializable(async (tx) => {
    const touching = await tx.uitleenDriverAvailability.findMany({
      where: { userId: session.user.id, startAt: { lt: dayEnd }, endAt: { gt: dayStart } },
      select: { id: true, startAt: true, endAt: true, kind: true, note: true },
    });

    if (touching.length > 0) {
      await tx.uitleenDriverAvailability.deleteMany({
        where: { id: { in: touching.map((row) => row.id) } },
      });
    }

    // Wat er buiten deze dag lag, komt terug; wat erbinnen lag, wordt vervangen
    // door wat er nu aangeduid staat. Met de nota's erbij: zie `repaintDay`.
    const ranges = repaintDay(touching, hours, dayStart, dayEnd);

    if (ranges.length > 0) {
      await tx.uitleenDriverAvailability.createMany({
        data: ranges.map((range) => ({
          userId: session.user.id,
          startAt: range.startAt,
          endAt: range.endAt,
          kind: range.kind,
          note: range.note ?? null,
        })),
      });
    }
  });

  revalidatePath('/ritten/beschikbaarheid');
  revalidatePath('/beheer/vervoer/week');
  return { ok: true, message: 'Beschikbaarheid opgeslagen.' };
}

/**
 * Hoeveel tekst er in de weeknota past.
 *
 * Ruim genoeg voor een paar zinnen en niet meer: dit staat in de planning naast
 * een naam, en een verhaal van duizend tekens leest daar niemand. Wie meer kwijt
 * moet, belt.
 */
const MAX_AVAILABILITY_NOTE = 500;

/**
 * De algemene nota bij je beschikbaarheid van één week (F4.5).
 *
 * Naast de nota per venster en niet in de plaats ervan: Logistiek vroeg om er
 * één "in het algemeen, ni per individueel stukje". Leeg maken wist de rij, want
 * een lege nota en geen nota zijn hetzelfde en twee manieren om niets te zeggen
 * is er één te veel.
 *
 * De week wordt hier op maandag gezet en niet zomaar overgenomen: kwam er een
 * woensdag binnen, dan stond er een tweede rij voor dezelfde week en won stil de
 * ene of de andere tekst.
 */
async function setAvailabilityNoteActionImpl(input: {
  /** Een dag in de week, als `YYYY-MM-DD`; de maandag volgt eruit. */
  week: string;
  text: string;
}): Promise<ActionResult> {
  const session = await requireSession();
  if (!(await isVanDriver(session.user.id))) {
    return { ok: false, error: 'Enkel karchauffeurs kunnen beschikbaarheid doorgeven.' };
  }

  const day = parseDateOnly(input.week);
  if (!day) return { ok: false, error: 'Die week begrijp ik niet.' };
  const weekStart = startOfWeek(day);

  const text = typeof input.text === 'string' ? str(input.text).trim() : '';
  if (text.length > MAX_AVAILABILITY_NOTE) {
    return { ok: false, error: `Hou het bij ${MAX_AVAILABILITY_NOTE} tekens; dit staat naast je naam in de planning.` };
  }

  if (text === '') {
    // Een lege nota is geen nota, maar de rij kan ook het gewenste aantal ritten
    // van deze week dragen (M17); dat blijft staan.
    await prisma.uitleenDriverAvailabilityNote.deleteMany({
      where: { userId: session.user.id, weekStart, tripsWanted: null },
    });
    await prisma.uitleenDriverAvailabilityNote.updateMany({
      where: { userId: session.user.id, weekStart },
      data: { text: '' },
    });
  } else {
    await prisma.uitleenDriverAvailabilityNote.upsert({
      where: { userId_weekStart: { userId: session.user.id, weekStart } },
      create: { userId: session.user.id, weekStart, text },
      update: { text },
    });
  }

  revalidatePath('/ritten/beschikbaarheid');
  revalidatePath('/beheer/vervoer/week');
  return { ok: true, message: text === '' ? 'Nota weggehaald.' : 'Nota opgeslagen.' };
}

/** Een venster weghalen. Enkel je eigen; het team beheert dit niet voor je. */
async function removeAvailabilityActionImpl(id: string): Promise<ActionResult> {
  const session = await requireSession();
  const deleted = await prisma.uitleenDriverAvailability.deleteMany({
    where: { id, userId: session.user.id },
  });
  if (deleted.count === 0) return { ok: false, error: 'Dit venster bestaat niet (meer).' };

  revalidatePath('/ritten/beschikbaarheid');
  revalidatePath('/beheer/vervoer/week');
  return { ok: true, message: 'Venster weggehaald.' };
}

// ---------------------------------------------------------------------------
// Bijrijders (V2)
// ---------------------------------------------------------------------------

/**
 * Wie er mag rommelen aan de bijrijders van een rit.
 *
 * De aanvrager, én een collega van dezelfde post of werkgroep. Dat tweede is de
 * hele reden dat dit bestaat: iemand van Sport vraagt de rit aan, en de twee die
 * effectief meerijden zijn pas de dag voordien bekend, vaak bij iemand anders.
 * `vanBookingForMember` bepaalt al wie de rit mag zíén; dit is dezelfde regel,
 * maar dan om te schrijven.
 *
 * Voor élke rit kan het team het via `logistiek.manage` (de chauffeur belt hen
 * wanneer er onderweg iets verandert), en wie `logistiek.helpers` heeft via de
 * transportplanning; zie `canEditAllHelpers`.
 */
async function canEditHelpers(
  session: SessionLike & { user: { id: string } },
  bookingId: string,
  mayEditAll: boolean
): Promise<boolean> {
  if (mayEditAll) return true;
  const booking = await vanBookingForMember(
    bookingId,
    session.user.id,
    session.groups.map((group) => group.id)
  );
  return booking !== null;
}

/**
 * Een eigen nota bij een rit, met een zichtbaarheid per nota (F4.20).
 *
 * Naast `memberNote` (wat de aanvrager bij het aanvragen schreef) en
 * `adminNote` (de boodschap van Logistiek, die meegaat in de mail): die twee
 * horen bij de rit zelf en staan er één keer op. Dit zijn de notities van de
 * mensen eromheen, elk met een auteur en een zichtbaarheid.
 *
 * **Wie mag er een schrijven**: iedereen die de rit al ziet als de zijne, plus
 * het team. Dat is ruimer dan `canEditHelpers`, want de toegewezen chauffeur
 * telt hier mee: hij staat niet noodzakelijk bij de aanvragende post en is toch
 * degene die rijdt. Zie `onTripForNotes`.
 *
 * **Op elke rit, ook een gereden.** Anders dan bij de bijrijders, waar een
 * gereden rit geschiedenis is die niet meer mag veranderen: een nota verandert
 * niets aan de rit, en "de kar stond bijna leeg" is net iets dat je achteraf
 * opschrijft.
 *
 * Wijzigen en wissen doet enkel de auteur, ook het team niet: het heet een eigen
 * nota, en een privénota die een beheerder kan bewerken is er geen.
 */
const MAX_TRIP_NOTE = 1000;

async function noteTrip(session: SessionLike, bookingId: string) {
  const booking = await prisma.uitleenTransportBooking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      userId: true,
      requesterType: true,
      groupId: true,
      assignedGroupId: true,
      driverId: true,
    },
  });
  if (!booking) return null;
  const onTrip = onTripForNotes(booking, {
    userId: session.user.id,
    groupIds: session.groups.map((group) => group.id),
  });
  return { booking, onTrip };
}

function revalidateTripNotes() {
  revalidatePath('/ritten');
  revalidatePath('/vervoer/planning');
  revalidatePath('/beheer/vervoer');
  revalidatePath('/beheer/vervoer/week');
}

async function addTripNoteActionImpl(
  bookingId: string,
  input: { text: string; visibility: string }
): Promise<ActionResult> {
  const session = await requireSession();

  const text = str(input.text).trim();
  if (!text) return { ok: false, error: 'Schrijf iets in de nota.' };
  if (!isTripNoteVisibility(input.visibility)) {
    return { ok: false, error: 'Kies wie deze nota mag lezen.' };
  }

  const found = await noteTrip(session, bookingId);
  if (!found) return { ok: false, error: 'Rit niet gevonden.' };
  // Het team mag overal een nota bij zetten; het is de plek waar Logistiek de
  // rit toch al openslaat.
  if (!found.onTrip && !canManage(session)) {
    return { ok: false, error: 'Je kan bij deze rit geen nota schrijven.' };
  }

  await prisma.uitleenTransportNote.create({
    data: {
      bookingId,
      authorId: session.user.id,
      text: text.slice(0, MAX_TRIP_NOTE),
      visibility: input.visibility,
    },
  });

  revalidateTripNotes();
  return { ok: true, message: 'Nota opgeslagen.' };
}

async function editTripNoteActionImpl(
  noteId: string,
  input: { text: string; visibility: string }
): Promise<ActionResult> {
  const session = await requireSession();

  const text = str(input.text).trim();
  if (!text) return { ok: false, error: 'Schrijf iets in de nota.' };
  if (!isTripNoteVisibility(input.visibility)) {
    return { ok: false, error: 'Kies wie deze nota mag lezen.' };
  }

  // `updateMany` met de auteur in de `where`: dan bestaat er geen moment waarop
  // de nota van iemand anders geladen is.
  const changed = await prisma.uitleenTransportNote.updateMany({
    where: { id: noteId, authorId: session.user.id },
    data: { text: text.slice(0, MAX_TRIP_NOTE), visibility: input.visibility },
  });
  if (changed.count === 0) return { ok: false, error: 'Dit is jouw nota niet.' };

  revalidateTripNotes();
  return { ok: true, message: 'Nota aangepast.' };
}

async function removeTripNoteActionImpl(noteId: string): Promise<ActionResult> {
  const session = await requireSession();

  const removed = await prisma.uitleenTransportNote.deleteMany({
    where: { id: noteId, authorId: session.user.id },
  });
  if (removed.count === 0) return { ok: false, error: 'Dit is jouw nota niet.' };

  revalidateTripNotes();
  return { ok: true, message: 'Nota weggehaald.' };
}

/**
 * Een bijrijder toevoegen: met de hand (naam en nummer), of gekozen uit de leden
 * van de post (`memberId`, M25).
 *
 * Bij een gekozen lid komen de naam en het nummer van de server en niet uit het
 * formulier: de keuzelijst krijgt enkel namen (een post ziet de nummers van haar
 * leden hier niet), en het nummer komt uit dezelfde bronnen als dat van een
 * chauffeur (`driverPhones`). Het lid moet dit werkingsjaar bij de post van de
 * rit horen, of de aanvrager zelf zijn (`isPickableHelper`); kiezen doen enkel
 * het team, de aanvrager en de post zelf (`mayPickPostMember`).
 *
 * Ook ná het opslaan ziet de post dat nummer niet: het komt mee uit het eigen
 * contactnummer dat dat lid ooit enkel aan Logistiek gaf. Het staat op de rij,
 * maar elk scherm en de agendafeed tonen het enkel aan het team en de chauffeur
 * (`helperPhoneFor`), tot Logistiek er anders over beslist.
 */
async function addTripHelperActionImpl(
  bookingId: string,
  input: { name?: string; phone?: string; memberId?: string }
): Promise<ActionResult> {
  const session = await requireSession();

  const memberId = str(input.memberId).trim();
  const typedName = str(input.name).trim();
  if (!memberId && !typedName) return { ok: false, error: 'Vul de naam van de bijrijder in.' };

  // Elk praesidiumlid mag een bijrijder toevoegen aan elke rit (F6.24).
  if (!(await canEditHelpers(session, bookingId, canAddHelpersEverywhere(session)))) {
    return { ok: false, error: 'Je kan deze rit niet aanpassen.' };
  }

  const booking = await prisma.uitleenTransportBooking.findUnique({
    where: { id: bookingId },
    select: { status: true, groupId: true, userId: true, _count: { select: { helpers: true } } },
  });
  if (!booking) return { ok: false, error: 'Rit niet gevonden.' };
  // Een gereden of afgewezen rit is geschiedenis; wie er toen meereed, verandert
  // achteraf niet meer.
  if (booking.status !== 'REQUESTED' && booking.status !== 'APPROVED') {
    return { ok: false, error: 'Deze rit is afgerond of geannuleerd.' };
  }
  if (booking._count.helpers >= MAX_HELPERS) {
    return { ok: false, error: `Er passen er maximaal ${MAX_HELPERS} op een rit.` };
  }

  let helper: { name: string; phone: string | null; userId: string | null };
  if (memberId) {
    // Kiezen uit de leden is smaller dan met de hand toevoegen: enkel het team,
    // de aanvrager en de post zelf. `canAddHelpersEverywhere` hierboven laat elk
    // praesidiumlid door, en dan kon een andere post met een id uit de browser
    // een lid van deze post (met zijn nummer) op de rit zetten.
    if (!mayPickPostMember(viewerOf(session), booking)) {
      return { ok: false, error: 'Enkel de post van deze rit kan er een lid als bijrijder kiezen.' };
    }
    const member = await isPickableHelper(booking, memberId);
    if (!member) return { ok: false, error: 'Dit lid hoort niet bij de post van deze rit.' };
    const already = await prisma.uitleenTransportHelper.count({
      where: { transportBookingId: bookingId, userId: member.id },
    });
    if (already > 0) return { ok: false, error: `${member.name} rijdt al mee.` };
    const phone = (await driverPhones([member.id])).get(member.id)?.number ?? null;
    helper = { name: member.name, phone, userId: member.id };
  } else {
    helper = { name: typedName, phone: str(input.phone).trim().slice(0, 60) || null, userId: null };
  }

  await prisma.uitleenTransportHelper.create({
    data: {
      transportBookingId: bookingId,
      name: helper.name.slice(0, 120),
      phone: helper.phone,
      userId: helper.userId,
      addedById: session.user.id,
    },
  });

  revalidateMember();
  revalidatePath('/ritten');
  // Ook het bezettingsoverzicht: daar werkt een post de bijrijders van zijn
  // eigen rit bij, en `revalidatePath('/vervoer')` raakt die subroute niet.
  revalidatePath('/vervoer/planning');
  revalidatePath('/beheer/vervoer');
  revalidatePath('/beheer/vervoer/week');
  return { ok: true, message: 'Bijrijder toegevoegd.' };
}

async function removeTripHelperActionImpl(helperId: string): Promise<ActionResult> {
  const session = await requireSession();

  const helper = await prisma.uitleenTransportHelper.findUnique({
    where: { id: helperId },
    select: { transportBookingId: true, addedById: true },
  });
  if (!helper) return { ok: false, error: 'Deze bijrijder staat er niet (meer).' };
  // Een praesidiumlid mag overal toevoegen maar enkel de eigen toevoegingen weer
  // weghalen (F6.24); de rest blijft van de aanvrager, de post en het team.
  const mayEditAll =
    canEditAllHelpers(session) ||
    (isPraesidiumMember(session) && helper.addedById === session.user.id);
  if (!(await canEditHelpers(session, helper.transportBookingId, mayEditAll))) {
    return { ok: false, error: 'Je kan deze rit niet aanpassen.' };
  }

  await prisma.uitleenTransportHelper.delete({ where: { id: helperId } });

  revalidateMember();
  revalidatePath('/ritten');
  revalidatePath('/vervoer/planning');
  revalidatePath('/beheer/vervoer');
  revalidatePath('/beheer/vervoer/week');
  return { ok: true, message: 'Bijrijder weggehaald.' };
}

/**
 * Een bijrijdshift aanmaken vanuit de rit: een shift op vtk.be/shift waarop een
 * lid zich inschrijft om mee te rijden (`lib/bijrijdshift.ts`).
 *
 * **Wie mag**: het team, de aanvrager en de leden van de post die de rit
 * aanvroeg (`mayCreateTripShift`). Een andere post niet, ook niet die waaraan de
 * rit doorgegeven is: een shift telt voor een post, en die zet een andere post
 * niet.
 *
 * **Enkel een goedgekeurde rit die nog moet vertrekken.** Een aanvraag kan nog
 * afgewezen worden of andere uren krijgen, en dan stonden er leden ingeschreven
 * voor een rit die niet doorgaat. Eén shift per rit: wie meer bijrijders zoekt,
 * zet er meer plaatsen op, en een dubbele klik maakt er geen twee.
 *
 * Schrijft ook in het logboek van vtk.be (`AdminAuditLog`), zoals elke shift die
 * daar ontstaat (`createShift` in apps/web/lib/shift/server.ts).
 */
async function createTripShiftActionImpl(bookingId: string, input: unknown): Promise<ActionResult> {
  const session = await requireSession();
  const parsed = parseTripShiftInput(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const trip = await prisma.uitleenTransportBooking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      userId: true,
      groupId: true,
      status: true,
      purpose: true,
      startAt: true,
      endAt: true,
      pickupAddress: true,
      destination: true,
      vehicle: { select: { nameNl: true, nameEn: true } },
      group: { select: { code: true, nameNl: true, nameEn: true } },
      _count: { select: { shifts: true } },
    },
  });
  if (!trip || !mayCreateTripShift(viewerOf(session), trip)) {
    return { ok: false, error: 'Je kan deze rit niet aanpassen.' };
  }
  if (trip.status !== 'APPROVED') {
    return { ok: false, error: 'Een bijrijdshift kan zodra Logistiek de rit goedkeurt.' };
  }
  if (trip.startAt.getTime() <= Date.now()) {
    return { ok: false, error: 'Deze rit is al vertrokken.' };
  }
  if (trip._count.shifts > 0) {
    return { ok: false, error: 'Deze rit heeft al een bijrijdshift.' };
  }

  const data = tripShiftData(trip, parsed.value);
  await prisma.$transaction(async (tx) => {
    const shift = await tx.shift.create({ data });
    await tx.adminAuditLog.create({
      data: {
        actorId: session.user.id,
        actorName: session.user.name.slice(0, 200),
        action: 'create',
        entity: 'shift',
        entityId: shift.id,
        target: shift.name.slice(0, 200),
        summary: `${shift.maxParticipants} plaats(en), ${shift.reward} bonnetje(s), vanuit de uitleendienst`,
      },
    });
  });

  revalidateTripShift();
  return { ok: true, message: 'Bijrijdshift staat op vtk.be/shift.' };
}

/**
 * De uren van de rit opnieuw op haar bijrijdshift zetten. De shift volgt een
 * verschoven rit niet vanzelf (`shiftMatchesTrip`); het blok bij de rit toont
 * het verschil en deze knop.
 */
async function syncTripShiftActionImpl(shiftId: string): Promise<ActionResult> {
  const session = await requireSession();
  const shift = await prisma.shift.findUnique({
    where: { id: shiftId },
    select: {
      id: true,
      name: true,
      startTime: true,
      endTime: true,
      transportBooking: { select: { id: true, userId: true, groupId: true, startAt: true, endAt: true } },
    },
  });
  const trip = shift?.transportBooking;
  if (!shift || !trip) return { ok: false, error: 'Deze bijrijdshift bestaat niet (meer).' };
  if (!mayCreateTripShift(viewerOf(session), trip)) {
    return { ok: false, error: 'Je kan deze rit niet aanpassen.' };
  }
  if (shiftMatchesTrip({ startAt: shift.startTime, endAt: shift.endTime }, trip)) {
    return { ok: true, message: 'De shift staat al op de uren van de rit.' };
  }

  await prisma.$transaction(async (tx) => {
    await tx.shift.update({
      where: { id: shift.id },
      data: { startTime: trip.startAt, endTime: trip.endAt },
    });
    await tx.adminAuditLog.create({
      data: {
        actorId: session.user.id,
        actorName: session.user.name.slice(0, 200),
        action: 'update',
        entity: 'shift',
        entityId: shift.id,
        target: shift.name.slice(0, 200),
        summary: 'uren gelijkgezet met de rit, vanuit de uitleendienst',
      },
    });
  });

  revalidateTripShift();
  return { ok: true, message: 'De shift staat weer op de uren van de rit.' };
}

/**
 * De bijrijdshift van een rit weer weghalen, bv. wanneer ze op de verkeerde rit
 * of met te veel plaatsen gezet werd. Wie haar mocht zetten, mag haar weghalen
 * (`mayCreateTripShift`); zonder dit kon dat enkel in /admin/shiften, en daar
 * heeft Logistiek meestal geen recht.
 *
 * **Na vertrek blijft een shift met ingeschreven leden staan**
 * (`mayRemoveTripShift`): ze is dan de enige plek waar staat wie meereed en
 * bonnetjes verdiende. Een lege shift mag dan nog wel weg.
 *
 * Wie ingeschreven is, verliest de inschrijving (`ShiftParticipant` met
 * `onDelete: Cascade`) en krijgt geen bericht, net als bij verwijderen in
 * /admin/shiften. De bevestiging in het blok noemt hen bij naam.
 */
async function deleteTripShiftActionImpl(shiftId: string): Promise<ActionResult> {
  const session = await requireSession();
  const shift = await prisma.shift.findUnique({
    where: { id: shiftId },
    select: {
      id: true,
      name: true,
      _count: { select: { participants: true } },
      transportBooking: { select: { id: true, userId: true, groupId: true, startAt: true } },
    },
  });
  const trip = shift?.transportBooking;
  if (!shift || !trip) return { ok: false, error: 'Deze bijrijdshift bestaat niet (meer).' };
  if (!mayCreateTripShift(viewerOf(session), trip)) {
    return { ok: false, error: 'Je kan deze rit niet aanpassen.' };
  }
  if (!mayRemoveTripShift({ tripStartAt: trip.startAt, participants: shift._count.participants }, new Date())) {
    return {
      ok: false,
      error: 'De rit is al vertrokken en er stonden leden op de shift; ze blijft staan voor hun bonnetjes.',
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.shift.delete({ where: { id: shift.id } });
    await tx.adminAuditLog.create({
      data: {
        actorId: session.user.id,
        actorName: session.user.name.slice(0, 200),
        action: 'delete',
        entity: 'shift',
        entityId: shift.id,
        target: shift.name.slice(0, 200),
        summary: `shift verwijderd vanuit de uitleendienst; ${shift._count.participants} ingeschreven lid/leden staan er niet meer op`,
      },
    });
  });

  revalidateTripShift();
  return { ok: true, message: 'Bijrijdshift weggehaald van vtk.be/shift.' };
}

function viewerOf(session: Awaited<ReturnType<typeof requireSession>>) {
  return {
    userId: session.user.id,
    groupIds: session.groups.map((group) => group.id),
    manages: canManage(session),
  };
}

function revalidateTripShift() {
  revalidateMember();
  revalidatePath('/vervoer/[id]', 'page');
  revalidatePath('/ritten');
  revalidatePath('/beheer/vervoer');
  revalidatePath('/beheer/vervoer/week');
}

/**
 * De chauffeur van een rit die aan jouw post doorgegeven is.
 *
 * De tegenhanger van `assignTripGroupAction` in het beheer: Logistiek geeft een
 * autorit door aan een post, en dán mag die post er zelf iemand op zetten. Zonder
 * deze actie zou de mail naar de verantwoordelijke eindigen in "antwoord even
 * aan Logistiek wie er rijdt", en dan is er niets doorgegeven.
 *
 * Drie poorten, en alle drie nodig:
 *
 * 1. **De rit moet aan een van jouw posten doorgegeven zijn.** Niet "je bent
 *    lid van de post die ze aanvroeg": aanvragen is iets anders dan ze mogen
 *    invullen, en dat tweede is precies wat Logistiek expliciet doorgeeft.
 * 2. **Niet bij de kar.** Die vraagt een goedgekeurde karchauffeur; een post
 *    kan dat niet beoordelen. De rit hoort er niet eens te staan, maar een
 *    voertuigwissel achteraf mag dit niet stil openzetten.
 * 3. **De chauffeur is een lid van diezelfde post, of staat al in de
 *    chauffeurslijst.** Anders is dit een manier om iedereen op de site
 *    leestoegang tot een rit te geven.
 */
async function setGroupTripDriverActionImpl(
  bookingId: string,
  driverId: string
): Promise<ActionResult> {
  const session = await requireSession();
  const myGroupIds = session.groups.map((group) => group.id);

  const booking = await prisma.uitleenTransportBooking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      status: true,
      assignedGroupId: true,
      driverId: true,
      vehicle: { select: { needsVanDriver: true, nameNl: true } },
    },
  });
  if (!booking) return { ok: false, error: 'Rit niet gevonden.' };
  if (!booking.assignedGroupId || !myGroupIds.includes(booking.assignedGroupId)) {
    return { ok: false, error: 'Deze rit is niet aan jouw post doorgegeven.' };
  }
  if (booking.status !== 'REQUESTED' && booking.status !== 'APPROVED') {
    return { ok: false, error: 'Deze rit is afgerond of geannuleerd.' };
  }
  if (booking.vehicle.needsVanDriver) {
    return {
      ok: false,
      error: `${booking.vehicle.nameNl} vraagt een goedgekeurde karchauffeur; vraag Logistiek om er een aan te duiden.`,
    };
  }

  const wanted = driverId.trim();
  let driverName: string | null = null;
  if (wanted) {
    const member = await prisma.user.findFirst({
      where: {
        id: wanted,
        active: true,
        deletedAt: null,
        OR: [
          { memberships: { some: { groupId: booking.assignedGroupId, year: currentWorkingYear() } } },
          { uitleenDriver: { isNot: null } },
        ],
      },
      select: { name: true },
    });
    if (!member) {
      return { ok: false, error: 'Kies iemand van je eigen post, of iemand uit de chauffeurslijst.' };
    }
    driverName = member.name;
  }

  await prisma.uitleenTransportBooking.update({
    where: { id: bookingId },
    data: { driverId: wanted || null },
  });
  await writeAudit(prisma, { transportBookingId: bookingId }, {
    kind: 'EDITED',
    note: driverName ? `chauffeur door de post: ${driverName}` : 'chauffeur door de post verwijderd',
    actorId: session.user.id,
  });

  revalidatePath('/ritten');
  revalidatePath('/beheer/vervoer');
  revalidatePath('/beheer/vervoer/week');
  return {
    ok: true,
    message: driverName ? `${driverName} rijdt deze rit.` : 'Chauffeur verwijderd.',
  };
}

/**
 * De rand van elke ledenactie: eerst de invoer toetsen (S6), dan de action, en
 * het antwoord in de taal van het lid (N3).
 */
async function guarded<T>(args: unknown[], run: () => Promise<T>): Promise<T> {
  const locale = await getLocale();
  if (inputProblem(args)) {
    // Geen gewone invoer: geen foutpagina, wel een melding. Met de cast omdat
    // elke action hier `{ ok: false, error }` als mislukking kent.
    return localizeActionResult(
      { ok: false, error: 'Deze aanvraag kon niet gelezen worden. Herlaad de pagina en probeer opnieuw.' } as T,
      locale
    );
  }
  return localizeActionResult(await run(), locale);
}

// ---------------------------------------------------------------------------
// De geëxporteerde actions: dezelfde als hierboven, met hun melding in de taal
// van het lid (N3). De zinnen hierboven blijven Nederlands en zijn de bron;
// `lib/action-translations.ts` vertaalt ze, en de test daarvan faalt voor een
// nieuwe zin zonder vertaling.
// ---------------------------------------------------------------------------

export async function createReservationAction(...args: Parameters<typeof createReservationActionImpl>): ReturnType<typeof createReservationActionImpl> {
  return guarded(args, () => createReservationActionImpl(...args));
}

export async function editReservationAction(...args: Parameters<typeof editReservationActionImpl>): ReturnType<typeof editReservationActionImpl> {
  return guarded(args, () => editReservationActionImpl(...args));
}

export async function createFlesserkeReservationAction(...args: Parameters<typeof createFlesserkeReservationActionImpl>): ReturnType<typeof createFlesserkeReservationActionImpl> {
  return guarded(args, () => createFlesserkeReservationActionImpl(...args));
}

export async function editFlesserkeReservationAction(...args: Parameters<typeof editFlesserkeReservationActionImpl>): ReturnType<typeof editFlesserkeReservationActionImpl> {
  return guarded(args, () => editFlesserkeReservationActionImpl(...args));
}

export async function createTemplateFromSelectionAction(...args: Parameters<typeof createTemplateFromSelectionActionImpl>): ReturnType<typeof createTemplateFromSelectionActionImpl> {
  return guarded(args, () => createTemplateFromSelectionActionImpl(...args));
}

export async function saveMemberEventAction(...args: Parameters<typeof saveMemberEventActionImpl>): ReturnType<typeof saveMemberEventActionImpl> {
  return guarded(args, () => saveMemberEventActionImpl(...args));
}

export async function addEventExtraItemAction(...args: Parameters<typeof addEventExtraItemActionImpl>): ReturnType<typeof addEventExtraItemActionImpl> {
  return guarded(args, () => addEventExtraItemActionImpl(...args));
}

export async function removeEventExtraItemAction(...args: Parameters<typeof removeEventExtraItemActionImpl>): ReturnType<typeof removeEventExtraItemActionImpl> {
  return guarded(args, () => removeEventExtraItemActionImpl(...args));
}

export async function cancelReservationAction(...args: Parameters<typeof cancelReservationActionImpl>): ReturnType<typeof cancelReservationActionImpl> {
  return guarded(args, () => cancelReservationActionImpl(...args));
}

export async function checkAvailabilityAction(...args: Parameters<typeof checkAvailabilityActionImpl>): ReturnType<typeof checkAvailabilityActionImpl> {
  return guarded(args, () => checkAvailabilityActionImpl(...args));
}

export async function createVanBookingAction(...args: Parameters<typeof createVanBookingActionImpl>): ReturnType<typeof createVanBookingActionImpl> {
  return guarded(args, () => createVanBookingActionImpl(...args));
}

export async function editVanBookingAction(...args: Parameters<typeof editVanBookingActionImpl>): ReturnType<typeof editVanBookingActionImpl> {
  return guarded(args, () => editVanBookingActionImpl(...args));
}

export async function cancelVanBookingAction(...args: Parameters<typeof cancelVanBookingActionImpl>): ReturnType<typeof cancelVanBookingActionImpl> {
  return guarded(args, () => cancelVanBookingActionImpl(...args));
}

export async function startPaymentAction(...args: Parameters<typeof startPaymentActionImpl>): ReturnType<typeof startPaymentActionImpl> {
  return guarded(args, () => startPaymentActionImpl(...args));
}

export async function addAvailabilityAction(...args: Parameters<typeof addAvailabilityActionImpl>): ReturnType<typeof addAvailabilityActionImpl> {
  return guarded(args, () => addAvailabilityActionImpl(...args));
}

export async function editAvailabilityAction(...args: Parameters<typeof editAvailabilityActionImpl>): ReturnType<typeof editAvailabilityActionImpl> {
  return guarded(args, () => editAvailabilityActionImpl(...args));
}

export async function restoreAvailabilityAction(...args: Parameters<typeof restoreAvailabilityActionImpl>): ReturnType<typeof restoreAvailabilityActionImpl> {
  return guarded(args, () => restoreAvailabilityActionImpl(...args));
}

export async function copyPreviousWeekAvailabilityAction(...args: Parameters<typeof copyPreviousWeekAvailabilityActionImpl>): ReturnType<typeof copyPreviousWeekAvailabilityActionImpl> {
  return guarded(args, () => copyPreviousWeekAvailabilityActionImpl(...args));
}

export async function setAvailabilityDayAction(...args: Parameters<typeof setAvailabilityDayActionImpl>): ReturnType<typeof setAvailabilityDayActionImpl> {
  return guarded(args, () => setAvailabilityDayActionImpl(...args));
}

export async function setAvailabilityNoteAction(...args: Parameters<typeof setAvailabilityNoteActionImpl>): ReturnType<typeof setAvailabilityNoteActionImpl> {
  return guarded(args, () => setAvailabilityNoteActionImpl(...args));
}

export async function removeAvailabilityAction(...args: Parameters<typeof removeAvailabilityActionImpl>): ReturnType<typeof removeAvailabilityActionImpl> {
  return guarded(args, () => removeAvailabilityActionImpl(...args));
}

export async function addTripNoteAction(...args: Parameters<typeof addTripNoteActionImpl>): ReturnType<typeof addTripNoteActionImpl> {
  return guarded(args, () => addTripNoteActionImpl(...args));
}

export async function editTripNoteAction(...args: Parameters<typeof editTripNoteActionImpl>): ReturnType<typeof editTripNoteActionImpl> {
  return guarded(args, () => editTripNoteActionImpl(...args));
}

export async function removeTripNoteAction(...args: Parameters<typeof removeTripNoteActionImpl>): ReturnType<typeof removeTripNoteActionImpl> {
  return guarded(args, () => removeTripNoteActionImpl(...args));
}

export async function addTripHelperAction(...args: Parameters<typeof addTripHelperActionImpl>): ReturnType<typeof addTripHelperActionImpl> {
  return guarded(args, () => addTripHelperActionImpl(...args));
}

export async function removeTripHelperAction(...args: Parameters<typeof removeTripHelperActionImpl>): ReturnType<typeof removeTripHelperActionImpl> {
  return guarded(args, () => removeTripHelperActionImpl(...args));
}

export async function createTripShiftAction(...args: Parameters<typeof createTripShiftActionImpl>): ReturnType<typeof createTripShiftActionImpl> {
  return guarded(args, () => createTripShiftActionImpl(...args));
}

export async function syncTripShiftAction(...args: Parameters<typeof syncTripShiftActionImpl>): ReturnType<typeof syncTripShiftActionImpl> {
  return guarded(args, () => syncTripShiftActionImpl(...args));
}

export async function deleteTripShiftAction(...args: Parameters<typeof deleteTripShiftActionImpl>): ReturnType<typeof deleteTripShiftActionImpl> {
  return guarded(args, () => deleteTripShiftActionImpl(...args));
}

export async function setGroupTripDriverAction(...args: Parameters<typeof setGroupTripDriverActionImpl>): ReturnType<typeof setGroupTripDriverActionImpl> {
  return guarded(args, () => setGroupTripDriverActionImpl(...args));
}
