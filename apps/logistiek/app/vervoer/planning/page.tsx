import Link from '@vtk/ui/link';
import { cookies } from 'next/headers';
import { PLANNER_PREFS_COOKIE, parsePlannerPrefs } from '@/components/transport-calendar/prefs';
import type { UitleenRequesterType } from '@prisma/client';
import { PageShell } from '@/components/page-shell';
import { PublicWeek } from './public-week';
import { TransportLegend } from '@/components/transport-calendar/legend';
import type { TripBlock } from '@/components/transport-calendar/types';
import { getLocale, copy } from '@/lib/i18n';
import {
  canEditAllHelpers,
  canManage,
  canSeeTripDetails,
  getSession,
  isPraesidiumMember,
} from '@/lib/session';
import {
  formatBrusselsDay,
  formatDateRange,
  helperPhoneFor,
  isoWeekNumber,
  onTripForNotes,
  ownsTransportBooking,
  parseDateOnly,
  requesterLabel,
  startOfWeek,
  toDateInputValue,
  tripEventName,
  tripHoursLabel,
  tripTitle,
  vehiclesToDraw,
} from '@/lib/uitleen';
import {
  activeGroups,
  adminNotesForTrips,
  calendarVehicles,
  driverColorOverrides,
  driverOptions,
  driverPhones,
  postMemberNames,
  transportRange,
  transportWeekForMembers,
  transportWeekForPraesidium,
  transportWeekPublic,
  tripNotesFor,
} from '@/lib/uitleen-server';
import { filtersToQuery, parseTransportFilters } from '@/lib/transport-filters';
import type { BezettingTrip } from './trip-card';
import { localizedTitle } from '@/lib/page-title';
import { vehicleIconName } from '@/lib/vehicle-icon';

/**
 * Wanneer is een voertuig vrij? (T8)
 *
 * Twee gezichten, met dezelfde lay-out als de transportplanning van het team:
 *
 * - **Zonder login** enkel voertuig, dag en tijdvenster. Geen namen, geen doel,
 *   geen adressen, geen chauffeurs; de query haalt die velden niet eens op en de
 *   pagina staat op noindex. Zo kan iemand zien of de kar vrij is zonder dat de
 *   werking van de kring op straat ligt.
 * - **Ingelogd** ook het evenement en de chauffeur, want dat is precies wat de
 *   feedback vroeg ("zodat je ziet wie welk ritje doet"). Wel zonder adressen,
 *   telefoonnummers en beslisknoppen: dat blijft van het team.
 * - **Logistiek en IT** (`logistiek.manage`, superadmins inbegrepen) kunnen een
 *   rit aanklikken en krijgen er een leeskaart bij: welke post ze aanvroeg, wie
 *   ze indiende, waarvoor ze dient, wat er mee moet, waar ze langs en naartoe
 *   gaat, wie rijdt en meerijdt, en de nota's. Dat is dezelfde projectie als de
 *   teamplanning (`transportRange`) achter dezelfde permissie, dus er komt niets
 *   te voorschijn wat die persoon op /beheer/vervoer niet al zag; het scheelt hem
 *   enkel de omweg langs dat scherm. Knoppen staan er niet: dit blijft een
 *   overzicht om naar te kijken, en beslissen gebeurt op één plek.
 * - **Wie de bijrijders regelt** (`logistiek.helpers`) krijgt de leeskaart van
 *   een post en mag bij elke rit de bijrijders aanpassen, met hun nummer erbij.
 *   Niet de laag van het team: dat recht gaat over wie er meerijdt, niet over
 *   adressen of nota's.
 *
 * Drie gezichten dus, maar nog altijd niet één query met een vlag: elke laag
 * haalt zijn eigen velden op, zodat een vergeten `if` geen namen aan de
 * straatkant kan zetten.
 */
export const generateMetadata = localizedTitle(
  { nl: copy.nl.navPlanning, en: copy.en.navPlanning },
  { robots: { index: false, follow: false } }
);

const DAY_MS = 24 * 60 * 60 * 1000;

export default async function VervoerPlanningPage({
  searchParams,
}: {
  searchParams: Promise<{
    week?: string;
    voertuig?: string;
    chauffeur?: string;
    post?: string;
    status?: string;
    aanvrager?: string;
  }>;
}) {
  const [query, locale, session, cookieStore] = await Promise.all([
    searchParams,
    getLocale(),
    getSession(),
    cookies(),
  ]);
  // Dezelfde kijkvoorkeuren als de planning van het team (zoom, wat er in een
  // blok staat), op de server gelezen zodat de week meteen goed verschijnt.
  const prefs = parsePlannerPrefs(cookieStore.get(PLANNER_PREFS_COOKIE)?.value);
  const { week } = query;
  // Dezelfde filters als de planning van het team, uit dezelfde queryparameters:
  // een gefilterde week blijft zo een deelbare link, en de terugknop werkt.
  const parsed = parseTransportFilters(query);
  const en = locale === 'en';
  const team = session ? canManage(session) : false;
  // Het praesidium, werkgroepen en jaarwerkingen krijgen de details ook, maar niet dezelfde: zie de projecties.
  const praesidium = session ? !team && canSeeTripDetails(session) : false;

  // **Een filter mag niet meer prijsgeven dan het rooster zelf.** De filterbalk
  // toont deze twee groepen enkel aan wie de namen en de aanvrager toch al
  // ziet, maar een keuzelijst is geen poort: `?chauffeur=<id>` in de adresbalk
  // zou anders een bezoeker zonder login laten uitvissen welke ritten één
  // bepaalde persoon rijdt, op een pagina die bewust geen namen toont.
  const filters = {
    ...parsed,
    driverIds: session ? parsed.driverIds : [],
    // Dezelfde reden voor de postfilter (F4.1): zonder login staat er geen
    // aanvrager in een blok, en `?post=<id>` zou anders een bezoeker laten
    // uitvissen wanneer één bepaalde post rijdt.
    groupIds: team || praesidium ? parsed.groupIds : [],
    requesterTypes: team || praesidium ? parsed.requesterTypes : [],
  };

  const monday = startOfWeek((week && parseDateOnly(week)) || new Date());
  const nextMonday = new Date(monday.getTime() + 7 * DAY_MS);
  const days = Array.from({ length: 7 }, (_, index) =>
    new Date(monday.getTime() + index * DAY_MS).toISOString()
  );

  // Aparte projecties in plaats van één met een vlag: zo kan er geen veld uit
  // een hogere laag in een lagere belanden.
  const [
    teamBookings,
    postBookings,
    memberBookings,
    publicBookings,
    allVehicles,
    driverColors,
    drivers,
    groups,
  ] = await Promise.all([
    team ? transportRange(monday, nextMonday, filters) : Promise.resolve(null),
    praesidium
      ? transportWeekForPraesidium(monday, nextMonday, filters)
      : Promise.resolve(null),
    session && !team && !praesidium
      ? transportWeekForMembers(monday, nextMonday, filters)
      : Promise.resolve(null),
    session ? Promise.resolve(null) : transportWeekPublic(monday, nextMonday, filters),
    calendarVehicles(),
    // Enkel zinvol voor wie de chauffeurs ook te zien krijgt; zonder login staat
    // er geen naam en dus ook geen kleur per persoon.
    session ? driverColorOverrides() : Promise.resolve({}),
    // De namen om op te filteren, om diezelfde reden enkel met login: zonder
    // login staat er geen chauffeur op het rooster, en dan hoort er ook geen
    // lijst met namen in een filterpaneel te staan.
    session ? driverOptions() : Promise.resolve([]),
    // De posten en werkgroepen om op te filteren (F4.1). Enkel voor wie de
    // aanvrager toch al ziet; de filter zelf wordt hierboven ook gewist.
    team || praesidium ? activeGroups() : Promise.resolve([]),
  ]);

  const thisWeek = startOfWeek(new Date());
  // De filters blijven staan wanneer je van week naar week bladert: ze horen bij
  // waar je naar kijkt, niet bij wanneer. Zelfde regel als op /beheer/vervoer/week.
  const filterQuery = new URLSearchParams(filtersToQuery(filters)).toString();
  const weekHref = (monday: Date) =>
    `/vervoer/planning?week=${toDateInputValue(monday)}${filterQuery ? `&${filterQuery}` : ''}`;
  const previousHref = weekHref(new Date(monday.getTime() - 7 * DAY_MS));
  const nextHref = weekHref(nextMonday);
  const thisWeekHref = filterQuery ? `/vervoer/planning?${filterQuery}` : '/vervoer/planning';

  // Precies één van de vier lijsten is gevuld; welke, hangt af van wie er kijkt.
  const shownBookings = teamBookings ?? postBookings ?? memberBookings ?? publicBookings ?? [];
  // De actieve voertuigen, plus wie deze week gereden heeft: een gehuurd busje
  // dat achteraf op non-actief gaat, houdt zo zijn naam en zijn arcering in de
  // week waarin het reed (F4.22).
  const vehicles = vehiclesToDraw(allVehicles, shownBookings);
  const vehicleById = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]));

  /**
   * Mogen de bijrijders van deze rit nog bijgewerkt worden, en door deze
   * persoon? (V2)
   *
   * Het team en wie `logistiek.helpers` heeft altijd (`canEditAllHelpers`); een
   * lid enkel bij een eigen rit of een rit van de eigen post of werkgroep. Dat
   * is precies de reden dat dit bestaat: wie meerijdt is vaak pas de dag
   * voordien bekend, en dan staat de aanvrager niet naast je. Na het rijden of
   * het afwijzen niet meer: dan is het geschiedenis, en de server weigert het
   * ook (`addTripHelperAction`).
   */
  const allHelpers = session ? canEditAllHelpers(session) : false;
  // Elk praesidiumlid mag bij elke rit een bijrijder toevoegen (F6.24), maar enkel
  // de eigen toevoegingen weghalen; de server toetst dat nog eens.
  const addsEverywhere = session ? isPraesidiumMember(session) : false;
  const viewer = session
    ? { userId: session.user.id, groupIds: session.groups.map((group) => group.id) }
    : null;
  const helpersEditable = (booking: {
    status: string;
    userId: string;
    requesterType: UitleenRequesterType;
    groupId: string | null;
    assignedGroupId: string | null;
  }) =>
    (booking.status === 'REQUESTED' || booking.status === 'APPROVED') &&
    (allHelpers || addsEverywhere || (viewer !== null && ownsTransportBooking(booking, viewer)));

  /**
   * Is dit een rit van een post of werkgroep van de kijker (F4.15)?
   *
   * Aangevraagd dóór je post of doorgegeven áán je post: allebei "van ons", net
   * zoals de filter op post allebei de velden neemt. Zonder sessie staat dit
   * overal uit; dan is er geen "mijn post".
   */
  const isMine = (booking: { groupId?: string | null; assignedGroupId?: string | null }) =>
    viewer !== null &&
    ((booking.groupId !== null &&
      booking.groupId !== undefined &&
      viewer.groupIds.includes(booking.groupId)) ||
      (booking.assignedGroupId !== null &&
        booking.assignedGroupId !== undefined &&
        viewer.groupIds.includes(booking.assignedGroupId)));

  /** Dag plus tijdvenster, hier al tekst: dat formatteren hoort in Belgische tijd. */
  const whenLabel = (startAt: Date, endAt: Date) =>
    `${formatBrusselsDay(startAt)} · ${tripHoursLabel(startAt, endAt)}`;
  const legLabel = (leg: 'HEEN' | 'TERUG' | null) =>
    leg === 'HEEN' ? 'Heenrit' : leg === 'TERUG' ? 'Terugrit' : null;

  // Het nummer van de chauffeur in het kaartje (F4.13). Eén query op precies de
  // chauffeurs die op dit scherm staan, en niets zonder login: daar staat geen
  // naam, dus al zeker geen nummer.
  const cardBookings = teamBookings ?? postBookings ?? [];
  const cardDriverPhones = await driverPhones(
    [...new Set(cardBookings.map((booking) => booking.driverId).filter((id): id is string => Boolean(id)))]
  );

  // De nota's (F6.16). Het team leest ze alle, een post enkel die van de ritten
  // waar hij zelf bij hoort (aanvrager, chauffeur of de post erachter). Voor de
  // rest van de ritten vragen we ze niet eens op: een nota die niet uit de
  // databank komt, kan het scherm ook niet laten lekken.
  const onTripIds = new Set(
    viewer
      ? cardBookings.filter((booking) => onTripForNotes(booking, viewer)).map((booking) => booking.id)
      : []
  );
  // De leden van de post om een bijrijder uit te kiezen (M25), enkel namen. Het
  // team voor elke rit; een post enkel voor de ritten van haar eigen post: zo
  // ziet niemand wie er in een andere post zit.
  const pickGroupIds = cardBookings
    .filter((booking) => booking.status === 'REQUESTED' || booking.status === 'APPROVED')
    .map((booking) => booking.groupId)
    .filter((groupId): groupId is string =>
      Boolean(groupId) && (Boolean(teamBookings) || (viewer?.groupIds.includes(groupId as string) ?? false))
    );
  const memberNames = await postMemberNames(pickGroupIds);
  const pickMembersFor = (booking: { groupId: string | null; group: { nameNl: string } | null }) => {
    const members = booking.groupId ? memberNames.get(booking.groupId) : undefined;
    return members && members.length > 0 && booking.group ? { groupName: booking.group.nameNl, members } : null;
  };
  const [notesPerTrip, ownAdminNotes] = await Promise.all([
    session && cardBookings.length > 0
      ? tripNotesFor(teamBookings ? cardBookings.map((booking) => booking.id) : [...onTripIds], {
          userId: session.user.id,
          onTripIds: [...onTripIds],
          logistiek: Boolean(teamBookings),
        })
      : Promise.resolve(new Map()),
    postBookings ? adminNotesForTrips([...onTripIds]) : Promise.resolve(new Map<string, string>()),
  ]);

  /**
   * Wat er in het kaartje staat wanneer iemand een rit aanklikt.
   *
   * Twee niveaus, elk uit zijn eigen query: het team ziet ook de nummers, het
   * ophaaladres en de nota's, een post ziet de rit zelf. De velden die een post
   * niet hoort te zien, staan hier hard op `null` en worden niet eens opgehaald,
   * zodat er niets meereist naar de browser wat het scherm toch niet toont.
   */
  const trips: BezettingTrip[] | undefined = teamBookings?.map((booking) => ({
    id: booking.id,
    title: tripTitle(booking),
    eventName: tripEventName(booking),
    requester: requesterLabel(booking),
    userName: booking.user.name,
    status: booking.status,
    vehicleName: booking.vehicle.nameNl,
    whenLabel: whenLabel(booking.startAt, booking.endAt),
    legLabel: legLabel(booking.tripLeg),
    purpose: booking.purpose,
    driverName: booking.driver?.name ?? null,
    driverPhone: booking.driverId ? (cardDriverPhones.get(booking.driverId)?.number ?? null) : null,
    needsDriver: vehicleById.get(booking.vehicleId)?.needsDriver ?? true,
    cargoNote: booking.cargoNote,
    pickupAddress: booking.pickupAddress,
    destination: booking.destination,
    helpers: booking.helpers,
    helpersNote: booking.helpersNote,
    helpersPhone: booking.helpersPhone,
    canEditHelpers: booking.status === 'REQUESTED' || booking.status === 'APPROVED',
    pickMembers: pickMembersFor(booking),
    contactPhone: booking.contactPhone,
    memberNote: booking.memberNote,
    adminNote: booking.adminNote,
    reservationId: booking.reservationId,
    notes: notesPerTrip.get(booking.id) ?? [],
    canNote: true,
  })) ??
  postBookings?.map((booking) => {
    // `postBookings` bestaat enkel met een sessie, dus `viewer` staat er.
    const own = viewer !== null && ownsTransportBooking(booking, viewer);
    return {
      id: booking.id,
      title: tripTitle(booking),
      eventName: tripEventName(booking),
      requester: requesterLabel(booking),
      userName: booking.user.name,
      status: booking.status,
      vehicleName: vehicleById.get(booking.vehicleId)?.nameNl ?? '',
      whenLabel: whenLabel(booking.startAt, booking.endAt),
      legLabel: legLabel(booking.tripLeg),
      purpose: booking.purpose,
      driverName: booking.driver?.name ?? null,
      // Ook voor een post: "wie rijdt en hoe bereik ik hem" is de vraag van de
      // dag zelf, en het nummer van de chauffeur is daarvoor bedoeld. Het
      // nummer van de aanvrager blijft van het team; dat is iets anders.
      driverPhone: booking.driverId ? (cardDriverPhones.get(booking.driverId)?.number ?? null) : null,
      needsDriver: vehicleById.get(booking.vehicleId)?.needsDriver ?? true,
      cargoNote: booking.cargoNote,
      destination: booking.destination,
      // Het nummer van een bijrijder hoort bij de post die de rit aanvroeg en
      // niet bij de hele kring: bij de rit van iemand anders blijft de naam
      // staan en valt het nummer weg. Wie de bijrijders van elke rit regelt
      // (`logistiek.helpers`), houdt het nummer: die belt ze. Een bijrijder die
      // uit de post gekozen werd, toont zijn nummer enkel aan de chauffeur
      // (`helperPhoneFor`); het team kijkt hier niet, dat krijgt `teamBookings`.
      // `removable`: bij een rit die niet van jou is, enkel wie je zelf toevoegde
      // (F6.24). `addedById` zelf reist niet mee naar de browser.
      helpers: booking.helpers.map((helper) => ({
        id: helper.id,
        name: helper.name,
        phone: helperPhoneFor(helper, {
          manages: false,
          driver: booking.driverId !== null && booking.driverId === viewer?.userId,
          typed: own || allHelpers,
        }),
        removable: own || allHelpers || helper.addedById === viewer?.userId,
        userId: helper.userId,
      })),
      helpersNote: booking.helpersNote,
      canEditHelpers: helpersEditable(booking),
      pickMembers: helpersEditable(booking) ? pickMembersFor(booking) : null,
      // Van het team: een nummer en een kotadres zijn van een persoon. De nota van
      // het lid blijft ook weg. "Extra info van Logistiek" en de nota's staan er
      // enkel bij een rit van je eigen post (F6.16); andermans rit krijgt niets.
      pickupAddress: null,
      helpersPhone: null,
      contactPhone: null,
      memberNote: null,
      adminNote: ownAdminNotes.get(booking.id) ?? null,
      reservationId: null,
      notes: notesPerTrip.get(booking.id) ?? [],
      canNote: onTripIds.has(booking.id),
    };
  });

  const blocks: TripBlock[] =
    teamBookings?.map((booking) => ({
      id: booking.id,
      vehicleId: booking.vehicleId,
      startAt: booking.startAt.toISOString(),
      endAt: booking.endAt.toISOString(),
      status: booking.status,
      title: tripTitle(booking),
      eventName: tripEventName(booking),
      // De post staat niet standaard in het blok (een kwartierrit is 24 pixels
      // hoog), maar wel in de tooltip en in het voorleesbare label; het kaartje
      // zegt de rest.
      subtitle: requesterLabel(booking),
      driver:
        booking.driver && booking.driverId
          ? { id: booking.driverId, name: booking.driver.name }
          : null,
      // Reizen mee zodat "Weergave" ze in het blok kan zetten. Enkel in de twee
      // lagen die ze toch al mogen zien (het team en een post); een lid zonder
      // groep en een bezoeker zonder login krijgen ze niet, en daar staan die
      // twee vinkjes dan ook niet.
      destination: booking.destination,
      cargoNote: booking.cargoNote,
      conflict: false,
      mine: isMine(booking),
    })) ??
    postBookings?.map((booking) => ({
      id: booking.id,
      vehicleId: booking.vehicleId,
      startAt: booking.startAt.toISOString(),
      endAt: booking.endAt.toISOString(),
      status: booking.status,
      title: tripTitle(booking),
      eventName: tripEventName(booking),
      subtitle: requesterLabel(booking),
      driver:
        booking.driver && booking.driverId
          ? { id: booking.driverId, name: booking.driver.name }
          : null,
      destination: booking.destination,
      cargoNote: booking.cargoNote,
      conflict: false,
      mine: isMine(booking),
    })) ??
    memberBookings?.map((booking) => ({
      id: booking.id,
      vehicleId: booking.vehicleId,
      startAt: booking.startAt.toISOString(),
      endAt: booking.endAt.toISOString(),
      status: booking.status,
      title: tripTitle(booking),
      eventName: tripEventName(booking),
      subtitle: null,
      driver:
        booking.driver && booking.driverId
          ? { id: booking.driverId, name: booking.driver.name }
          : null,
      conflict: false,
    })) ??
    (publicBookings ?? []).map((booking) => ({
      id: booking.id,
      vehicleId: booking.vehicleId,
      startAt: booking.startAt.toISOString(),
      endAt: booking.endAt.toISOString(),
      status: booking.status,
      title:
        booking.status === 'REQUESTED' ? (en ? 'requested' : 'aangevraagd') : en ? 'booked' : 'bezet',
      subtitle: null,
      driver: null,
      conflict: false,
    }));

  return (
    <PageShell
      title={copy[locale].navPlanning}
      intro={en ? 'When is a vehicle free?' : 'Wanneer is een voertuig vrij?'}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">
            {en ? 'Week' : 'Week'} {isoWeekNumber(monday)}
          </h2>
          <p className="text-sm text-vtk-muted">
            {formatDateRange(monday, new Date(nextMonday.getTime() - DAY_MS), locale)}
          </p>
        </div>
        <nav
          className="flex flex-wrap items-center gap-2 text-sm"
          aria-label={en ? 'Pick a week' : 'Week kiezen'}
        >
          <Link
            href={previousHref}
            className="rounded-full border border-vtk-navy/15 px-3 py-1.5 font-medium text-vtk-ink transition hover:border-vtk-navy/40"
          >
            ← {en ? 'Previous' : 'Vorige'}
          </Link>
          <Link
            href={thisWeekHref}
            aria-current={monday.getTime() === thisWeek.getTime() ? 'true' : undefined}
            className={
              monday.getTime() === thisWeek.getTime()
                ? 'rounded-full border border-vtk-navy bg-vtk-navy px-3 py-1.5 font-semibold text-vtk-on-emphasis'
                : 'rounded-full border border-vtk-navy/15 px-3 py-1.5 font-medium text-vtk-ink transition hover:border-vtk-navy/40'
            }
          >
            {en ? 'This week' : 'Deze week'}
          </Link>
          <Link
            href={nextHref}
            className="rounded-full border border-vtk-navy/15 px-3 py-1.5 font-medium text-vtk-ink transition hover:border-vtk-navy/40"
          >
            {en ? 'Next' : 'Volgende'} →
          </Link>
          <Link
            href="/vervoer"
            className="ml-2 font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
          >
            {en ? 'Request a trip' : 'Rit aanvragen'}
          </Link>
        </nav>
      </div>

      {vehicles.length === 0 ? (
        <p className="mt-5 text-sm text-vtk-muted">
          {en ? 'No vehicles yet.' : 'Er staan nog geen voertuigen klaar.'}
        </p>
      ) : (
        <div className="mt-5 grid gap-5">
          <PublicWeek
            initialPrefs={prefs}
            days={days}
            vehicles={vehicles.map((vehicle) => ({
              id: vehicle.id,
              name: en ? vehicle.nameEn : vehicle.nameNl,
              code: vehicle.code,
              icon: vehicle.icon,
              pattern: vehicle.pattern,
              needsDriver: vehicle.needsDriver,
            }))}
            blocks={blocks}
            emptyLabel={en ? 'Nothing booked this week.' : 'Niets geboekt deze week.'}
            showDriver={Boolean(session)}
            driverColors={driverColors}
            trips={trips}
            locale={locale}
            manage={team}
            anchor={monday.toISOString()}
            filters={filters}
            filterVehicles={vehicles.map((vehicle) => ({
              id: vehicle.id,
              name: en ? vehicle.nameEn : vehicle.nameNl,
              icon: vehicleIconName(vehicle),
            }))}
            filterDrivers={drivers.map((driver) => ({ id: driver.id, name: driver.name }))}
            filterPosts={groups.map((group) => ({
              id: group.id,
              name: en ? group.nameEn : group.nameNl,
              kind: group.type,
            }))}
            canFilterRequester={team || praesidium}
            nav={{ previousHref, nextHref, todayHref: thisWeekHref }}
          />

          {/* De legende tekent de echte blokken (F4.16). De zin die hier stond,
              beloofde "geel met een rode streepjesrand" terwijl de CSS al een
              ronde lang grijs tekende; een legende in woorden is een tweede
              waarheid over hetzelfde. */}
          <TransportLegend
            vehicles={vehicles.map((vehicle) => ({
              name: en ? vehicle.nameEn : vehicle.nameNl,
              pattern: vehicle.pattern,
            }))}
            showDriver={Boolean(session)}
            showMine={team || praesidium}
            locale={locale}
          />
        </div>
      )}
    </PageShell>
  );
}
