'use client';

import { useCallback, useEffect, useOptimistic, useRef, useState, useTransition } from 'react';
import Link from '@vtk/ui/link';
import { useRouter } from 'next/navigation';
import {
  CalendarNav,
  TransportCalendar,
} from '@/components/transport-calendar/transport-calendar';
import { TransportFilterBar } from '@/components/transport-calendar/filters';
import { TransportLegend } from '@/components/transport-calendar/legend';
import { TripInspector } from '@/components/transport-calendar/trip-inspector';
import type {
  AvailabilityBand,
  CalendarVehicle,
  TripBlock,
} from '@/components/transport-calendar/types';
import type { CalendarView } from '@/lib/calendar-range';
import type { DriverColorOverrides } from '@/lib/driver-colors';
import type { TransportFilters } from '@/lib/transport-filters';
import { AuditTimeline } from '@/components/audit-timeline';
import { PhoneLink } from '@/components/phone-link';
import { TripHelpers } from '@/components/trip-helpers';
import { TripShift } from '@/components/trip-shift';
import type { TripShiftView } from '@/lib/uitleen-server/bijrijdshift';
import { withoutRequester, type TripPostMembers } from '@/lib/trip-post-members';
import { TripNotes, type TripNoteView } from '@/components/trip-notes';
import { EventLink } from '@/components/event-link';
import type { SelectableEvent } from '@/components/event-picker';
import { ChangedByTeamBadge } from '@/components/changed-by-team-badge';
import { VanStatusBadge } from '@/components/status-badge';
import type { UitleenAuditEntry, DriverOption } from '@/lib/uitleen-server';
import { TransportControls } from '../transport-controls';
import { TransportDecisionForms, type DecisionLeg } from '../transport-decision-forms';
import { TripEditForm, type TripEditValues } from './trip-edit-form';
import { NewTripForm, type NewTripValues } from './new-trip-form';
import type { TripHandoverMode } from '@/lib/uitleen';
import { EventEditForm, type PlannerEvent } from './event-edit-form';
import type { TripEventOption } from '@/components/trip-event-select';
import {
  AvailabilityBoard,
  type BoardNote,
} from '@/components/transport-calendar/availability-board';
import type { CalendarEventBar } from '@/components/transport-calendar/event-bars';
import {
  adminEditTransportAction,
  deleteTransportAction,
  deleteTripSeriesFromAction,
} from '@/app/actions/beheer';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import { useToast } from '@vtk/ui/toast';
import { toDatetimeLocalValue } from '@/lib/uitleen';
import type {
  UitleenPricingMode,
  UitleenRequesterType,
  UitleenTransportBookingStatus,
} from '@prisma/client';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { updatePlannerPrefs, type PlannerPrefs } from '@/components/transport-calendar/prefs';
import { AvailabilityLegend } from './availability-legend';
import { DriverFitList, driverNotesFor } from './driver-fit-list';
import type { DriverLoads } from '@/lib/driver-load';
import { WeekSummary, type SummaryKind } from './week-summary';
import { vehicleIconName } from '@/lib/vehicle-icon';

/**
 * De transportplanning waarop de verantwoordelijke werkt (T7, P1, P4).
 *
 * Een rit aanklikken opent een paneel naast de kalender met **alles** over die
 * rit, en met de knoppen die erbij horen: beslissen zolang ze te beslissen is,
 * daarna de uren, de lading en de nota's aanpassen, en de chauffeur en het
 * voertuig kiezen.
 *
 * Wat daar bewust níét staat: **"Rit afronden"**. Je klikt hier de hele dag
 * ritten aan om te schuiven; een knop die de rit definitief afsluit, is dan één
 * misklik van je verwijderd. Afronden hoort bij `/beheer/vervoer`, waar je er
 * bewust naartoe gaat.
 *
 * **Verwijderen staat er wél, bij elke rit zonder betaling** (R1). Tot september
 * 2026 enkel bij een rit die het team zelf intekende, maar dan bleven gereden
 * ritten en ritten uit een aanvraag van iemand anders op de planning staan
 * zonder dat een beheerder ze kwijt kon. Wat er bij een rit op het spel staat
 * (een aanvrager die geen bericht krijgt, een chauffeur die ze kwijt is), zegt
 * de bevestiging. Hangt er een betaling aan, dan staat de knop er niet: een knop
 * die altijd weigert, leert mensen op knoppen te klikken die niets doen. Zie
 * `canDeleteTransport`, `transportDeleteDescription` en docs/design-decisions.md.
 */
/**
 * Wat de bevestiging zegt voor een reeks (F6.22): wat er weggaat, en wat blijft.
 * Het getal komt uit `seriesPositions`, dus het belooft niet meer dan de actie haalt.
 */
function seriesDeleteDescription(series: { index: number; removableFromHere: number }): string {
  const earlier = series.index - 1;
  const stays =
    earlier === 0
      ? 'Ritten die al gereden zijn of een betaling hebben blijven staan.'
      : `${earlier === 1 ? 'De eerdere rit blijft' : `De ${earlier} eerdere ritten blijven`} staan, en ritten die al gereden zijn of een betaling hebben ook.`;
  return `Dit verwijdert deze rit en de volgende van de reeks (samen ${series.removableFromHere}), met hun historiek en bijrijders. ${stays} Er gaat geen bericht naar iemand.`;
}

export type PlannerTrip = {
  id: string;
  purpose: string;
  /** Waarvoor de rit dient, op één regel (`tripTitle`). */
  title: string;
  cargoNote: string | null;
  /** De momentopname op de rit; zonder `event` de naam die de aanvrager intikte. */
  eventName: string | null;
  /** Het gekoppelde evenement, met zijn naam zoals ze nu is. */
  event: { id: string; name: string } | null;
  reservationId: string | null;
  requesterLabel: string;
  /** De aanvrager; enkel om die uit de ledenlijst bij de bijrijders te laten. */
  userId: string;
  userName: string;
  contactPhone: string | null;
  pickupAddress: string | null;
  destination: string | null;
  helpers: Array<{ id: string; name: string; phone: string | null }>;
  helpersNote: string | null;
  helpersPhone: string | null;
  /** De bijrijdshiften op vtk.be die op deze rit meerijden (`TripShift`). */
  shifts: TripShiftView[];
  memberNote: string | null;
  adminNote: string | null;
  notifyEmail: string | null;
  startAt: string;
  endAt: string;
  /** Begin en einde als datetime-local-waarden, voor het bewerkformulier. */
  edit: TripEditValues;
  status: UitleenTransportBookingStatus;
  vehicleId: string;
  vehicleName: string;
  driverId: string | null;
  driver: { id: string; name: string } | null;
  /** De post die deze rit zelf mag invullen, of null. */
  assignedGroupId: string | null;
  /**
   * De post waarvoor deze rit rijdt, met haar naam (F4.4). Staat naast
   * `edit.requesterChoice` omdat die enkel een id draagt: is de post intussen
   * op non-actief gezet, dan staat ze niet meer in `groups` en heeft de
   * keuzelijst niets om te tonen.
   */
  requesterGroup: { id: string; name: string } | null;
  pricingMode: UitleenPricingMode;
  requesterType: UitleenRequesterType;
  priceLabel: string | null;
  needsDriver: boolean;
  needsVanDriver: boolean;
  paid: boolean;
  /** Mag deze rit echt weg? Elke rit zonder betaling (R1). */
  canDelete: boolean;
  /** Hoeveel ritten er dan weggaan: heen en terug verdwijnen samen. */
  deleteCount: number;
  /** Wat de bevestiging zegt: wat er weggaat en wie het merkt. */
  deleteDescription: string;
  /** De ritten van dezelfde aanvraag, voor het goedkeurformulier. */
  legs: DecisionLeg[];
  sameDayBookings: string[];
  /** Goedgekeurde ritten met hetzelfde voertuig die deze overlappen. */
  conflictsWith: Array<{ id: string; label: string }>;
  history: UitleenAuditEntry[];
  /**
   * De eigen nota's bij deze rit (F4.20), al gefilterd op wat dit teamlid mag
   * lezen. Andermans privénota's komen niet eens uit de databank; zie
   * `tripNotesFor`.
   */
  notes: TripNoteView[];
  /** Wat het team aan deze aanvraag veranderde (F6.11); leeg als niets. */
  teamChanges: string[];
  /** Waar de rit in haar reeks staat (F6.22); `null` voor een losse rit. */
  series: { index: number; total: number; removableFromHere: number } | null;
};

export function TransportPlanner({
  view,
  anchor,
  days,
  vehicles,
  blocks,
  trips,
  postMembers,
  shiftUrl,
  drivers,
  vehicleOptions,
  groups,
  handoverNotify,
  events,
  eventOptions,
  linkableEvents,
  availability,
  availabilityNotes,
  driverLoads,
  driverColors,
  filters,
  hiddenNote,
  nav,
  heading,
  initialPrefs,
  initialAvailability,
  layout,
  focus,
  customRange,
}: {
  view: CalendarView;
  anchor: string;
  days: string[];
  /** Tijdrooster of raster van weken; zie `CalendarRange.layout`. */
  layout: 'time' | 'month';
  /** Bij een raster: de dagen van het bereik zelf, de rest vervaagt. */
  focus: { from: string; to: string } | null;
  /** Bij "Aangepast": het gekozen bereik, als `YYYY-MM-DD`, voor de keuze. */
  customRange: { first: string; last: string } | null;
  vehicles: CalendarVehicle[];
  blocks: TripBlock[];
  trips: PlannerTrip[];
  /**
   * Per post de leden met hun nummer, voor het bijrijdersblok van een rit
   * zonder bijrijder. Eén keer per post en niet per rit: een week telt vaak
   * vijf ritten van dezelfde post.
   */
  postMembers: Record<string, TripPostMembers['members']>;
  /** vtk.be/shift, voor de link bij een bijrijdshift. */
  shiftUrl: string;
  drivers: DriverOption[];
  vehicleOptions: Array<{ id: string; name: string; needsVanDriver: boolean; needsDriver?: boolean }>;
  /** Posten en werkgroepen waarvoor het team zelf een rit kan inplannen. */
  /** `kind` zet ze in het filterpaneel bij de posten, werkgroepen of jaarwerkingen. */
  groups: Array<{ id: string; name: string; kind?: 'PRAESIDIUM' | 'WERKGROEP' | 'JAARWERKING' }>;
  /**
   * Wie er een mail krijgt wanneer je de rit aan een post doorgeeft (F4.8b).
   * Het formulier zegt dat ter plaatse, want die instelling staat twee schermen
   * verderop en beloven dat er iemand verwittigd wordt terwijl dat niet gebeurt,
   * is erger dan niets beloven.
   */
  handoverNotify: TripHandoverMode;
  /** De evenementen boven het rooster, met wat het paneel nodig heeft (P5). */
  events: PlannerEvent[];
  /**
   * De evenementen waaraan een nieuwe rit gehangen kan worden (A8). Ruimer dan
   * de strook erboven: die toont enkel dit venster en valt weg wanneer de filter
   * uitstaat, terwijl de keuzelijst altijd moet werken.
   */
  eventOptions: TripEventOption[];
  /**
   * Waaraan je een bestaande rit hangt, in de rij "Evenement" van het paneel.
   * Dezelfde lijst als op Ritten, zodat beide schermen hetzelfde aanbieden.
   */
  linkableEvents: SelectableEvent[];
  /** Wanneer de chauffeurs kunnen rijden (V1); leeg wanneer de filter uitstaat. */
  availability: AvailabilityBand[];
  /** Wat ze over de week in het algemeen kwijt wilden (F4.5). */
  availabilityNotes: BoardNote[];
  /** Hoeveel ritten elke chauffeur per week wil en al heeft (M17, M20). */
  driverLoads?: DriverLoads;
  driverColors?: DriverColorOverrides;
  filters: TransportFilters;
  /** Wat er door de filters niet getoond wordt, in woorden. */
  hiddenNote: string[];
  nav: {
    previousHref: string;
    nextHref: string;
    todayHref: string;
    isToday: boolean;
    label: string;
  };
  /** "Week 47" met het datumbereik eronder; staat in de kop van de kalender. */
  heading: { title: string; subtitle: string };
  /** De kijkvoorkeuren uit de cookie; zie `components/transport-calendar/prefs.ts`. */
  initialPrefs: PlannerPrefs | null;
  /**
   * Staat de beschikbaarheid aan bij het openen: de cookie, of een oude link met
   * `?beschikbaar=1` (toen was het een filter).
   */
  initialAvailability: boolean;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [, startTransition] = useTransition();
  const [openId, setOpenId] = useState<string | null>(null);
  /** De rit die je aan het intekenen bent, met de uren die je sleepte. */
  const [draft, setDraft] = useState<NewTripValues | null>(null);
  const [openEventId, setOpenEventId] = useState<string | null>(null);
  const trip = trips.find((entry) => entry.id === openId) ?? null;
  const tripDriverPhone = trip?.driverId
    ? (drivers.find((driver) => driver.id === trip.driverId)?.phone ?? null)
    : null;
  /** "kan", "liever niet" achter elke naam in de keuzelijsten van deze rit. */
  const tripDriverNotes = trip ? driverNotesFor(trip, drivers, availability, trips, driverLoads) : undefined;
  const openEvent = events.find((entry) => entry.id === openEventId) ?? null;

  /**
   * De knop Beschikbaarheid in de werkbalk: de sporen van de chauffeurs in de
   * week, aan of uit in één klik.
   *
   * Het was een vinkje achter "Filters", en dat werkte niet: wie een rit wil
   * verdelen, zoekt geen filter maar wil zien wie kan. Een filter is het ook
   * niet; er verdwijnt niets. Daarom een knop, en een voorkeur van één persoon
   * (in de cookie, zie `prefs.ts`) in plaats van een stuk van de URL. De
   * vensters zelf komen altijd mee met de pagina (de strook "Wie kan er rijden"
   * eronder gebruikt ze ook), dus omzetten vraagt niets aan de server en is
   * meteen zichtbaar.
   *
   * Komt de pagina opnieuw van de server met een andere beginstand (een oude
   * link met `?beschikbaar=1`), dan volgt de knop die; zie de React-handleiding
   * over state aanpassen wanneer een prop verandert.
   */
  const [showAvailability, setShowAvailability] = useState(initialAvailability);
  const [availabilityProp, setAvailabilityProp] = useState(initialAvailability);
  if (availabilityProp !== initialAvailability) {
    setAvailabilityProp(initialAvailability);
    setShowAvailability(initialAvailability);
  }
  const toggleAvailability = useCallback(() => {
    const next = !showAvailability;
    setShowAvailability(next);
    updatePlannerPrefs({ availability: next });
    // Een oude link met `?beschikbaar=1` zou bij het herladen de knop overrulen
    // (de URL wint van de cookie). Zonder verzoek aan de server: Next volgt
    // `history.replaceState` zelf.
    const url = new URL(window.location.href);
    if (url.searchParams.has('beschikbaar')) {
      url.searchParams.delete('beschikbaar');
      window.history.replaceState(null, '', `${url.pathname}${url.search}`);
    }
  }, [showAvailability]);

  const eventBars: CalendarEventBar[] | undefined = filters.showEvents
    ? events.map((event) => ({
        id: event.id,
        name: event.name,
        location: event.location,
        startAt: event.startAt,
        endAt: event.endAt,
        timeKnown: event.timeKnown,
        groupName: event.groupName,
        requestCount: event.requestCount,
        tripCount: event.tripCount,
      }))
    : undefined;

  /**
   * De ritten zoals ze er nú uitzien, met een versleepte rit al op haar nieuwe
   * plek.
   *
   * Zonder dit sprong een rit bij het loslaten terug naar waar ze stond, tot de
   * server een seconde later de nieuwe week terugstuurde; je zag je eigen sleep
   * dus mislukken voor hij lukte. `useOptimistic` draait terug zodra de actie
   * klaar is, en dan staan de echte uren er al: `revalidateBeheer` stuurt de
   * nieuwe week mee met het antwoord. Weigert de server, dan staat de rit weer
   * waar ze stond, met de foutmelding erbij.
   */
  const [shownBlocks, placeOptimistic] = useOptimistic(
    blocks,
    (state, moved: { id: string; startAt: string; endAt: string }) =>
      state.map((block) =>
        block.id === moved.id ? { ...block, startAt: moved.startAt, endAt: moved.endAt } : block
      )
  );

  /**
   * De ritten zoals de server ze het laatst stuurde, leesbaar vanuit een melding
   * die er al even staat. "Ongedaan maken" zet enkel de uren terug en stuurt de
   * rest van de rit mee zoals ze nú is: met de velden van vóór de sleep zou een
   * chauffeur die je intussen toewees, stil weer verdwijnen.
   */
  const latestTrips = useRef(trips);
  useEffect(() => {
    latestTrips.current = trips;
  }, [trips]);

  /**
   * Een rit verslepen of rekken in de kalender, ook naar een andere dag.
   *
   * Dezelfde actie als het formulier in het paneel, met één verschil: **slepen
   * mag meteen over een andere rit vallen**, zonder tussenstap. Slepen ís het
   * schuiven waarvoor de botsing toegelaten werd; een bevestigingsvraag per sleep
   * zou precies het gebaar breken dat het probleem oplost. Stil gebeurt het niet:
   * de schaduw wordt al rood tijdens het slepen, de melding blijft staan tot je
   * ze wegklikt en beide blokken worden rood.
   *
   * De melding draagt "Ongedaan maken": een misgreep was anders enkel terug te
   * draaien door de rit terug te slepen, tot op het kwartier.
   */
  const moveBlock: (blockId: string, startAt: Date, endAt: Date, undoing?: boolean) => void =
    useCallback(
      (blockId, startAt, endAt, undoing = false) => {
        const target = latestTrips.current.find((entry) => entry.id === blockId);
        if (!target) return;
        const before = { startAt: new Date(target.startAt), endAt: new Date(target.endAt) };
        // "Voor wie" blijft hier bewust achter: slepen verzet uren, en de actie
        // raakt de post enkel aan wanneer ze die expliciet meekrijgt.
        const { requesterChoice: _choice, requesterOther: _other, ...fields } = target.edit;
        startTransition(async () => {
          placeOptimistic({
            id: blockId,
            startAt: startAt.toISOString(),
            endAt: endAt.toISOString(),
          });
          const result = await unsentGuard.run(() => adminEditTransportAction(blockId, {
            ...fields,
            startAt: toDatetimeLocalValue(startAt),
            endAt: toDatetimeLocalValue(endAt),
            allowOverlap: true,
          }));
          if (result === UNSENT) return;
          if (result.ok) {
            showToast({
              message: undoing ? 'Rit teruggezet.' : (result.message ?? 'Rit verplaatst.'),
              variant: 'success',
              duration: result.warning ? 0 : undefined,
              // Het terugzetten zelf krijgt geen knop meer: "ongedaan maken van
              // ongedaan maken" is gewoon opnieuw slepen.
              action: undoing
                ? undefined
                : {
                    label: 'Ongedaan maken',
                    onClick: () => moveBlock(blockId, before.startAt, before.endAt, true),
                  },
            });
          } else {
            showToast({ message: result.error, variant: 'error', duration: 0 });
          }
          router.refresh();
        });
      },
      [placeOptimistic, router, showToast]
    );

  /**
   * Wat er nog moet gebeuren, met een knop per soort om het af te gaan: te
   * beslissen, zonder chauffeur, en de ritten die botsen.
   *
   * Botsen mag sinds kort tijdelijk, en dat is enkel verantwoord zolang je het
   * niet kan vergeten: een rood blok in een week waar je niet naar kijkt, ziet
   * niemand. Elke teller loopt bij elke klik naar de volgende rit van zijn soort,
   * zodat "twee dingen nog rechtzetten" een lijstje is dat je afwerkt in plaats
   * van een kleur die je moet opmerken. De teller voor botsingen stond eerst
   * alleen, in de werkbalk; zie `WeekSummary` waarom hij daar weg is.
   *
   * Enkel wat in deze weergave zichtbaar is: verder kijken dan het venster zou
   * een teller opleveren die naar iets wijst wat niet op het scherm staat.
   * "Zonder chauffeur" telt de goedgekeurde ritten; een aanvraag krijgt haar
   * chauffeur bij het beslissen en staat al bij "te beslissen".
   */
  const byStart = (a: PlannerTrip, b: PlannerTrip) => a.startAt.localeCompare(b.startAt);
  const toDecide = trips.filter((entry) => entry.status === 'REQUESTED').sort(byStart);
  const withoutDriver = trips
    .filter((entry) => entry.status === 'APPROVED' && !entry.driverId && entry.needsDriver)
    .sort(byStart);
  const clashing = trips.filter((entry) => entry.conflictsWith.length > 0).sort(byStart);
  const [cursor, setCursor] = useState<Record<SummaryKind, number>>({ req: 0, nod: 0, clash: 0 });
  const step = useCallback(
    (kind: SummaryKind) => {
      const list = kind === 'req' ? toDecide : kind === 'nod' ? withoutDriver : clashing;
      if (list.length === 0) return;
      const index = cursor[kind] % list.length;
      setCursor((current) => ({ ...current, [kind]: index + 1 }));
      const id = list[index].id;
      // Eerst in beeld en dan openen: het kaartje legt zich naast het blok op de
      // plek waar het op dat moment staat. Het blok in het rooster als het er
      // is, anders de pil in de ingeklapte nacht of de balk in de maand.
      const selector = `[data-trip="${CSS.escape(id)}"]`;
      const block =
        document.querySelector<HTMLElement>(`[data-inspector-host="grid"] ${selector}`) ??
        document.querySelector<HTMLElement>(selector);
      block?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      setDraft(null);
      setOpenEventId(null);
      setOpenId(id);
    },
    [clashing, cursor, toDecide, withoutDriver]
  );

  const createRange = useCallback(
    (startAt: Date, endAt: Date) => {
      // Slepen op een leeg rooster kan ook zonder voertuig, en een formulier dat
      // bij het opslaan "Kies een voertuig" antwoordt op een keuzelijst zonder
      // keuzes, is een doodlopend straatje. Zeg het hier, waar het gebaar valt.
      if (vehicleOptions.length === 0) {
        showToast({
          message: 'Voeg eerst een voertuig toe bij Instellingen; daarna kan je ritten inplannen.',
          variant: 'error',
          duration: 0,
        });
        return;
      }
      setOpenId(null);
      setDraft({
        startAt: toDatetimeLocalValue(startAt),
        endAt: toDatetimeLocalValue(endAt),
        vehicleId: vehicleOptions[0]?.id ?? '',
        groupId: '',
        requesterName: '',
        driverId: '',
        assignedGroupId: '',
        eventId: '',
        purpose: '',
        cargoNote: '',
        pickupAddress: '',
        destination: '',
        adminNote: '',
      });
    },
    [showToast, vehicleOptions]
  );

  // Zonder voertuig valt er niets in te plannen, maar de kalender zelf zegt dat
  // niet: die stond er vroeger helemaal niet, en dan leek de planning stuk in
  // plaats van leeg. Ze staat er nu wel, met deze regel erboven die zegt wat er
  // ontbreekt en waar je het zet.
  const noVehicles = vehicleOptions.length === 0;

  return (
    <>
      {noVehicles ? (
        <p className="rounded-[14px] border border-vtk-yellow-dark/40 bg-vtk-yellow/20 px-4 py-3 text-sm font-medium text-vtk-ink">
          Er staat nog geen voertuig klaar, dus een rit kan nog niet ingepland worden. Voeg er een
          toe bij{' '}
          <Link href="/beheer/instellingen" className="underline underline-offset-4">
            Instellingen
          </Link>
          ; de kalender hieronder werkt daarna meteen.
        </p>
      ) : null}

      <TransportCalendar
        view={view}
        anchor={anchor}
        days={days}
        layout={layout}
        focus={focus}
        customRange={customRange}
        nav={nav}
        // De selectie blijft op het rooster staan zolang het formulier
        // openstaat, en volgt de uren die je erin aanpast. Het zijn
        // datetime-local-waarden in Belgische tijd, wat `new Date(...)` in de
        // browser van iemand hier ook zo leest.
        draft={draft ? { startAt: draft.startAt, endAt: draft.endAt } : null}
        vehicles={vehicles}
        blocks={shownBlocks}
        driverColors={driverColors}
        selectedId={openId}
        onSelect={(id) => {
          setDraft(null);
          setOpenEventId(null);
          setOpenId(id);
        }}
        events={eventBars}
        bands={showAvailability ? availability : undefined}
        bandsAs="tracks"
        availability={{ on: showAvailability, onToggle: toggleAvailability }}
        foldNight
        initialPrefs={initialPrefs}
        header={
          // De periode, de navigatie en wat er nog moet gebeuren. In de kop van
          // de kalender en niet erboven, zodat het in volledig scherm blijft
          // staan.
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
              <div>
                <h2 className="text-xl font-semibold tracking-tight text-vtk-ink">{heading.title}</h2>
                <p className="flex flex-wrap items-baseline gap-x-3 text-sm text-vtk-muted">
                  <span>{heading.subtitle}</span>
                  <Link
                    href="/beheer/vervoer"
                    className="font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
                  >
                    Lijst
                  </Link>
                  <Link
                    href="/vervoer/planning"
                    title="De transportplanning zoals leden ze zien"
                    className="font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
                  >
                    Ledenweergave
                  </Link>
                </p>
              </div>
              <CalendarNav {...nav} />
            </div>
            <WeekSummary
              total={view === 'dag' ? null : trips.length}
              toDecide={toDecide.length}
              noDriver={withoutDriver.length}
              clashes={clashing.length}
              onStep={step}
            />
          </div>
        }
        selectedEventId={openEventId}
        onSelectEvent={(id) => {
          setDraft(null);
          setOpenId(null);
          setOpenEventId(id);
        }}
        onMoveBlock={moveBlock}
        onCreateRange={createRange}
        emptyLabel={
          (view === 'dag'
            ? 'Geen ritten op deze dag'
            : view === 'maand'
              ? 'Geen ritten deze maand'
              : view === 'dagen'
                ? 'Geen ritten in deze dagen'
                : view === 'aangepast'
                  ? 'Geen ritten in dit bereik'
                  : 'Geen ritten deze week') +
          (hiddenNote.length > 0 ? ` met deze filters (${hiddenNote.join('; ')}).` : '.')
        }
        toolbarExtra={
          <>
            {/* Ook als knop en niet enkel als sleep: op een touchscreen is
                verticaal vegen scrollen, dus daar valt er niets in te tekenen. */}
            <button
              type="button"
              disabled={noVehicles}
              title={noVehicles ? 'Er staat nog geen voertuig klaar bij Instellingen.' : undefined}
              onClick={() => {
                const start = new Date();
                start.setMinutes(0, 0, 0);
                start.setHours(start.getHours() + 1);
                createRange(start, new Date(start.getTime() + 60 * 60 * 1000));
              }}
              className="rounded-full border border-vtk-navy bg-vtk-navy px-3 py-1.5 text-sm font-semibold text-vtk-on-emphasis transition hover:bg-vtk-ink disabled:cursor-not-allowed disabled:border-vtk-navy/20 disabled:bg-vtk-navy/30"
            >
              Nieuwe rit
            </button>
          </>
        }
        toolbarMenu={
          // De beschikbaarheid staat niet meer in dit paneel: ze heeft een eigen
          // knop in de werkbalk. Daarom gaat ze hier als "uit" mee, anders
          // schreef elke filterwijziging een oude `beschikbaar=1` terug in de URL.
          <TransportFilterBar
            filters={{ ...filters, showAvailability: false }}
            vehicles={vehicles.map((vehicle) => ({
              id: vehicle.id,
              name: vehicle.name,
              icon: vehicleIconName(vehicle),
            }))}
            drivers={drivers.map((driver) => ({ id: driver.id, name: driver.name }))}
            posts={groups}
            driverColors={driverColors}
            groups={{ availability: false }}
          />
        }
      >
        {/* Wat er niet staat, zodat een gefilterde week niet als een lege week
            leest. Dezelfde regel als op /beheer/kalender. */}
        {hiddenNote.length > 0 ? (
          <p className="text-xs font-medium text-vtk-navy">Gefilterd: {hiddenNote.join('; ')}.</p>
        ) : null}

        {/* `tg-hint`: in volledig scherm valt deze uitleg weg. Daar wil je zoveel
            mogelijk kalender, en wie fullscreen aanzet, heeft de legende al
            gelezen.

            De legende tekent de echte blokken (F4.16); wat er hier in woorden
            onder staat, is wat je aan een blok níét kan zien: waar je de kleuren
            en de arceringen instelt, en dat een botsing tijdelijk mag. */}
        <div className="grid gap-2">
          {/* De legende blijft ook in volledig scherm staan: ze verklaart de
              kleuren die je op dat moment bekijkt. Enkel de zin eronder draagt
              `tg-hint` en valt daar weg. */}
          <TransportLegend
            vehicles={vehicles.map((vehicle) => ({ name: vehicle.name, pattern: vehicle.pattern }))}
            showDriver
            showConflict
          />
          {showAvailability ? (
            <AvailabilityLegend bands={availability} driverColors={driverColors} />
          ) : null}
          <p className="tg-hint text-xs text-vtk-muted">
            Kleuren stel je in bij Chauffeurs, arceringen bij Instellingen. Een botsing mag
            tijdelijk: plan gerust in wat mensen vragen en schuif het daarna passend; de tellers boven
            de kalender houden bij wat er nog dubbel staat of op een chauffeur wacht. Klik een rit aan
            om ze te beslissen of aan te passen; "Wie kan er rijden?" zet de chauffeurs daar op
            volgorde van hun beschikbaarheid.
          </p>
        </div>

        {openEvent ? (
          <TripInspector
            title={openEvent.name}
            subtitle={
              openEvent.groupName ? `Evenement · ${openEvent.groupName}` : 'Evenement'
            }
            onClose={() => setOpenEventId(null)}
            anchorId={openEvent.id}
            footer={
              <>
                <Link
                  href={`/beheer/evenementen#${openEvent.id}`}
                  className="font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
                >
                  Alles van dit evenement
                </Link>
                : materiaal, flesserke, transport en de boodschappen naast elkaar.
              </>
            }
          >
            <EventEditForm event={openEvent} onSaved={() => setOpenEventId(null)} />
          </TripInspector>
        ) : null}

        {draft ? (
          <TripInspector
            title="Nieuwe rit"
            subtitle="Wordt meteen ingepland; Logistiek vraagt niets aan zichzelf."
            onClose={() => setDraft(null)}
          >
            <NewTripForm
              initial={draft}
              onRangeChange={(startAt, endAt) =>
                setDraft((current) => (current ? { ...current, startAt, endAt } : current))
              }
              vehicles={vehicleOptions}
              groups={groups}
              handoverNotify={handoverNotify}
              events={eventOptions}
              drivers={drivers}
              onDone={() => {
                setDraft(null);
                router.refresh();
              }}
              onCancel={() => setDraft(null)}
            />
          </TripInspector>
        ) : null}

        {trip ? (
          <TripInspector
            title={trip.title}
            subtitle={
              <>
                {trip.requesterLabel} · {trip.userName}
              </>
            }
            onClose={() => setOpenId(null)}
            anchorId={trip.id}
            footer={
              <>
                <Link
                  href={`/beheer/vervoer?rit=${trip.id}`}
                  className="font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
                >
                  Deze rit in de lijst
                </Link>
                : daar rond je ze af, draai je een beslissing terug en markeer je een betaling.
              </>
            }
          >
            <div className="grid gap-5">
              <div className="flex flex-wrap items-center gap-2">
                <VanStatusBadge status={trip.status} />
                <ChangedByTeamBadge lines={trip.teamChanges} />
                <span className="rounded-full bg-vtk-paper-2 px-2.5 py-0.5 text-xs font-semibold text-vtk-navy">
                  {trip.vehicleName}
                </span>
                {trip.priceLabel ? (
                  <span className="text-xs text-vtk-muted">
                    {trip.priceLabel} · {trip.paid ? 'betaald' : 'nog niet betaald'}
                  </span>
                ) : null}
              </div>

              {/* Botst deze rit, dan is dat het eerste wat je moet weten, en is
                  de andere rit wat je nodig hebt om het op te lossen: een klik
                  brengt je erheen om er een van beide te verschuiven. */}
              {trip.conflictsWith.length > 0 ? (
                <div className="rounded-[12px] border border-vtk-danger-line bg-vtk-danger-soft px-3 py-2 text-sm text-vtk-danger">
                  <p className="font-semibold">
                    Dubbel geboekt met {trip.vehicleName}
                  </p>
                  <ul className="mt-1 grid gap-1">
                    {trip.conflictsWith.map((other) => (
                      <li key={other.id}>
                        <button
                          type="button"
                          onClick={() => setOpenId(other.id)}
                          className="text-left underline underline-offset-4"
                        >
                          {other.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs">
                    Verschuif er een van beide; slepen in de kalender volstaat.
                  </p>
                </div>
              ) : null}

              {/* Wie rijdt en waarmee, bovenaan. Dit stond onderaan, onder de
                  feiten en het bewerkformulier, en dat is precies omgekeerd aan
                  waarvoor je een rit openklikt: de eerste vraag bij het plannen
                  is wie hem doet. Bij een aanvraag die nog beslist moet worden
                  staat hier de beslissing zelf, want dat is dan de eerste vraag. */}
              {/* Wie er kan, op volgorde van zijn beschikbaarheid, met een knop
                  per chauffeur. Boven de keuzelijsten: dit is de vraag waarmee je
                  een rit zonder chauffeur openklikt. Niet bij een voertuig dat de
                  aanvrager zelf meeneemt, en niet bij een afgeronde rit. */}
              {trip.needsDriver && trip.status !== 'COMPLETED' ? (
                <DriverFitList
                  trip={trip}
                  needsVanDriver={trip.needsVanDriver}
                  canAssign={trip.status === 'APPROVED'}
                  drivers={drivers}
                  windows={availability}
                  trips={trips}
                  driverColors={driverColors}
                  loads={driverLoads}
                />
              ) : null}

              <section>
                {trip.status === 'REQUESTED' ? (
                  <TransportDecisionForms
                    bookingId={trip.id}
                    legs={trip.legs}
                    drivers={drivers}
                    pricingIsPerKm={trip.pricingMode === 'PER_KM'}
                    requesterType={trip.requesterType}
                    needsDriver={trip.needsDriver}
                    needsVanDriver={trip.needsVanDriver}
                    sameDayBookings={trip.sameDayBookings}
                    driverNotes={tripDriverNotes}
                  />
                ) : (
                  <TransportControls
                    bookingId={trip.id}
                    vehicleId={trip.vehicleId}
                    driverId={trip.driverId}
                    driver={trip.driver}
                    pricingMode={trip.pricingMode}
                    paid={trip.paid}
                    requesterType={trip.requesterType}
                    drivers={drivers}
                    vehicles={vehicleOptions}
                    groups={groups}
                    assignedGroupId={trip.assignedGroupId}
                    showComplete={false}
                    driverNotes={tripDriverNotes}
                  />
                )}
              </section>

              {/* De feiten die niet in het formulier staan omdat het lid ze
                  invulde en het team ze niet hoort te overschrijven. */}
              <dl className="logistics-fact-grid">
                {/* Het nummer van de chauffeur, bovenaan bij de andere nummers
                    en niet als extra regel bij zijn naam: wie hier belt, belt
                    de aanvrager, de bijrijder of de chauffeur, en dat zijn drie
                    regels van hetzelfde soort. Staat er geen nummer, dan valt de
                    regel weg; zie `driverPhones`. */}
                {tripDriverPhone ? (
                  <div>
                    <dt>Chauffeur bellen</dt>
                    <dd>
                      <PhoneLink number={tripDriverPhone} />
                    </dd>
                  </div>
                ) : null}
                {trip.contactPhone ? (
                  <div>
                    <dt>Aanvrager bellen</dt>
                    <dd>
                      <PhoneLink number={trip.contactPhone} />
                    </dd>
                  </div>
                ) : null}
                {trip.helpersPhone ? (
                  <div>
                    <dt>Bijrijder bellen (oud veld)</dt>
                    <dd>
                      <PhoneLink number={trip.helpersPhone} />
                    </dd>
                  </div>
                ) : null}
                {trip.memberNote ? (
                  <div>
                    <dt>Nota van het lid</dt>
                    <dd>{trip.memberNote}</dd>
                  </div>
                ) : null}
                {trip.notifyEmail ? (
                  <div>
                    <dt>Mail ook naar</dt>
                    <dd className="break-all">{trip.notifyEmail}</dd>
                  </div>
                ) : null}
                {trip.reservationId ? (
                  <div>
                    <dt>Levering voor</dt>
                    <dd>
                      <Link
                        href={`/beheer/aanvragen/${trip.reservationId}`}
                        className="underline underline-offset-2"
                      >
                        de materiaalaanvraag
                      </Link>
                    </dd>
                  </div>
                ) : null}
                {/* Altijd, ook zonder evenement en ook op een gereden rit: de
                    koppeling groepeert enkel en verandert niets aan de afspraak.
                    Tot september 2026 was dit een link die je niet kon wijzigen,
                    en zat de keuzelijst onderaan in "Rit aanpassen", waar ze
                    verdween zodra er binnen twee weken geen evenement was. */}
                <div>
                  <dt>Evenement</dt>
                  <dd>
                    <EventLink
                      target={{ kind: 'transport', id: trip.id }}
                      events={linkableEvents}
                      current={trip.event}
                      looseName={trip.event ? null : trip.eventName}
                      showLabel={false}
                    />
                  </dd>
                </div>
              </dl>

              {/* Deel van een reeks (F6.22): waar deze rit staat, en de uitweg voor de
                  rest. Enkel "vanaf hier": wat eerder reed of al gereden is, blijft. */}
              {trip.series && trip.series.total > 1 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-vtk-navy/10 bg-vtk-paper px-3 py-2 text-sm">
                  <span className="text-vtk-body">
                    Deel van een reeks:{' '}
                    <strong className="font-semibold text-vtk-ink">
                      rit {trip.series.index} van {trip.series.total}
                    </strong>
                  </span>
                  {trip.series.removableFromHere > 0 ? (
                    <ConfirmActionButton
                      label={`Deze en de volgende verwijderen (${trip.series.removableFromHere})`}
                      srLabel={`Deze rit en de volgende van de reeks verwijderen: ${trip.title}`}
                      confirmLabel="Verwijderen"
                      variant="danger"
                      destructive
                      icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
                      dialogTitle="Deze en de volgende ritten verwijderen?"
                      dialogDescription={seriesDeleteDescription(trip.series)}
                      successMessage="Reeks verwijderd."
                      action={() => deleteTripSeriesFromAction(trip.id)}
                    />
                  ) : null}
                </div>
              ) : null}

              {/* V2: wie er meerijdt, met een nummer per persoon. Ook hier te
                  wijzigen: de chauffeur belt het team wanneer er onderweg iets
                  verandert. */}
              <TripHelpers
                bookingId={trip.id}
                helpers={trip.helpers}
                legacyNote={trip.helpersNote}
                canEdit={trip.status === 'REQUESTED' || trip.status === 'APPROVED'}
                postMembers={
                  trip.requesterGroup
                    ? withoutRequester(trip.requesterGroup.name, postMembers[trip.requesterGroup.id], trip.userId)
                    : null
                }
              />
              <div className="empty:hidden">
                <TripShift
                  bookingId={trip.id}
                  trip={{ status: trip.status, startAt: trip.startAt, endAt: trip.endAt }}
                  shifts={trip.shifts}
                  canCreate
                  groupName={trip.requesterGroup?.name ?? null}
                  shiftUrl={shiftUrl}
                />
              </div>

              <section>
                <h3 className="text-sm font-semibold text-vtk-ink">Rit aanpassen</h3>
                <div className="mt-2">
                  <TripEditForm
                    bookingId={trip.id}
                    initial={trip.edit}
                    groups={groups}
                    currentGroup={trip.requesterGroup}
                    reservationId={trip.reservationId}
                    locked={trip.status !== 'REQUESTED' && trip.status !== 'APPROVED'}
                    // De eigen nota's (F4.20) staan onder "Extra info van Logistiek"
                    // (F6.15). Je leest hier wat er met Logistiek gedeeld is en wat
                    // je zelf schreef, nooit de privénota van iemand anders.
                    // Schrijven mag op elke rit: een nota verandert niets aan de rit.
                    notesSlot={<TripNotes bookingId={trip.id} notes={trip.notes} canWrite />}
                    onSaved={() => router.refresh()}
                  />
                </div>
              </section>

              {/* Verwijderen, bij elke rit zonder betaling (R1). Onderaan en niet
                  bij de statusknoppen bovenaan: het is de enige onomkeerbare
                  actie op dit paneel, en je klikt hier de hele dag ritten aan om
                  te schuiven.

                  De beschrijving zegt wát er weg is en wie het merkt: bij een
                  heen-en-terugrit gaan beide helften mee, de historiek van de rit
                  verdwijnt (`UitleenAuditLog` cascadeert), en bij een rit uit een
                  aanvraag krijgt de aanvrager geen bericht. */}
              {trip.canDelete ? (
                <section className="border-t border-vtk-navy/10 pt-4">
                  <ConfirmActionButton
                    label={`Verwijderen: ${trip.title}`}
                    srLabel={`Rit verwijderen: ${trip.title}`}
                    confirmLabel="Verwijderen"
                    variant="danger"
                    destructive
                    icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
                    dialogTitle={
                      trip.deleteCount > 1 ? 'Deze ritten verwijderen?' : 'Deze rit verwijderen?'
                    }
                    dialogDescription={trip.deleteDescription}
                    successMessage="Rit verwijderd."
                    action={() => deleteTransportAction(trip.id)}
                  />
                </section>
              ) : null}

              {trip.history.length > 0 ? <AuditTimeline entries={trip.history} /> : null}
            </div>
          </TripInspector>
        ) : null}
      </TransportCalendar>

      {/* Onder de planning, niet erin: dit is een tweede vraag ("wie kan er
          wanneer") naast de eerste ("wat rijdt er wanneer"), en die twee door
          elkaar in hetzelfde rooster leggen was precies wat onduidelijk was. */}
      <AvailabilityBoard
        days={days}
        windows={availability}
        drivers={drivers
          .filter((driver) => driver.canDriveVan)
          .map((driver) => ({ id: driver.id, name: driver.name }))}
        notes={availabilityNotes}
        driverColors={driverColors}
      />
    </>
  );
}
