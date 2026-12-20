"use client";

import { useUnsentGuard } from "@/components/ui/unsentGuard";
import Link from "@/components/ui/Link";
import {
  submitTicketEventFormAction,
  type TicketEventFormActionState,
} from "@/app/actions/tickets";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  ImageIcon,
  Info,
  LoaderCircle,
  Plus,
  Save,
  Ticket,
} from "lucide-react";
import { useActionState, useMemo, useState } from "react";
import { toDatetimeLocal, type AdminLocale } from "./format";
import { AddressPicker } from "./AddressPicker";
import { findVenue } from "@/lib/ticketing/venueMatch";
import { SearchPicker, type SearchPickerOption } from "@/components/admin/SearchPicker";
import type { CalendarOptionEvent } from "@/lib/ticketing/calendarOptions";
import { PresaleFields, type PresaleGroupOption } from "./PresaleFields";
import { SettingsPanel } from "./SettingsPanel";
import { TicketSetupEditor } from "./TicketSetupEditor";
import {
  BilingualGroup,
  BilingualInput,
  BilingualTextarea,
} from "@/components/admin/BilingualField";
import { TicketBannerField } from "./TicketBannerField";
import {
  blankTicketTemplateType,
  defaultTicketPool,
  type TicketEventTemplate,
  type TicketTemplateType,
} from "@/lib/ticketing/templates";
import type { TicketBannerCategory } from "@/lib/ticketing/bannerCategories";
import type { AccountingCodeOption } from "@/lib/accounting/codes";
import { AccountingCodePicker } from "@/components/admin/AccountingCodePicker";

const initialState: TicketEventFormActionState = { status: "idle" };

const formErrorMessages: Record<string, { nl: string; en: string }> = {
  GROUP_REQUIRED: { nl: "Kies een verantwoordelijke groep.", en: "Choose a responsible group." },
  FORBIDDEN: { nl: "Je hebt geen toegang om dit ticketevent te wijzigen.", en: "You cannot change this ticket event." },
  INVALID_CALENDAR_EVENT: { nl: "Het gekozen kalenderevent hoort niet bij deze groep.", en: "The selected calendar event does not belong to this group." },
  TITLE_REQUIRED: { nl: "Vul een Nederlandse titel in.", en: "Enter a Dutch title." },
  INVALID_EVENT_DATES: { nl: "De eindtijd moet na de starttijd liggen.", en: "The end time must be after the start time." },
  INVALID_SALES_DATES: { nl: "Het einde van de verkoop moet na de start liggen.", en: "Sales must end after they start." },
  PRESALE_NEEDS_SALES_START: { nl: "Vul een start verkoop in: de voorverkoop is een duur daarvoor.", en: "Set a sales start: the presale is a duration before it." },
  PRESALE_NEEDS_AUDIENCE: { nl: "Kies wie er in de voorverkoop mag: het praesidium of minstens één groep.", en: "Choose who may buy during the presale: the praesidium or at least one group." },
  INVALID_PRESALELEADVALUE: { nl: "De voorverkoop moet een geheel aantal uren of dagen zijn, hoogstens een jaar.", en: "The presale must be a whole number of hours or days, at most a year." },
  INVALID_SLUG: { nl: "Vul een geldige URL-naam in.", en: "Enter a valid URL slug." },
  SLUG_ALREADY_EXISTS: { nl: "Deze URL-naam is al in gebruik.", en: "This URL slug is already in use." },
  TICKET_TYPE_REQUIRED_TO_PUBLISH: { nl: "Voeg een actief tickettype toe voordat je publiceert.", en: "Add an active ticket type before publishing." },
  LABEL_REQUIRED: { nl: "Er staan al andere tickets van dit event op de eventpagina: geef deze tickets een naam voor hun tab.", en: "Other tickets of this event are already on the event page: give these tickets a name for their tab." },
  INVALID_LABELNL: { nl: "De naam op de eventpagina mag hoogstens 80 tekens lang zijn.", en: "The name on the event page can be at most 80 characters." },
  INVALID_LABELEN: { nl: "De Engelse naam op de eventpagina mag hoogstens 80 tekens lang zijn.", en: "The English name on the event page can be at most 80 characters." },
  INVALID_BANNER: { nl: "De banner is niet opgeslagen: kies een foto of een thema met een standaardbanner.", en: "The banner was not saved: choose a photo or a theme with a default banner." },
  ACCOUNTING_CODE_REQUIRED: { nl: "Kies een boekhoudcode: ze gaat mee in de betaalinfo bij Mollie en Bancontact.", en: "Choose an accounting code: it goes into the payment details at Mollie and Bancontact." },
  INVALID_ACCOUNTING_CODE: { nl: "Die boekhoudcode bestaat niet meer. Kies een andere.", en: "That accounting code no longer exists. Choose another one." },
  REVENUE_CODE_REQUIRED: { nl: "Een ticketverkoop krijgt een opbrengstcode, een code die met 7 begint. Kies er een bij Boekhoudcode.", en: "A ticket sale gets a revenue code, one that starts with 7. Choose one under Accounting code." },
  NO_TICKET_TYPES: { nl: "Vink minstens één ticket aan: zonder ticket valt er niets te verkopen.", en: "Tick at least one ticket: without a ticket there is nothing to sell." },
  INVALID_TICKET_TYPES: { nl: "Een van de tickets klopt niet. Controleer de naam en of de ledenprijs lager ligt dan de gewone prijs.", en: "One of the tickets is not valid. Check the name and whether the member price is below the regular price." },
  INVALID_MAXTICKETSPERORDER: { nl: "Het maximum per bestelling ligt tussen 1 en 50.", en: "The maximum per order is between 1 and 50." },
};

function formErrorMessage(state: TicketEventFormActionState, locale: AdminLocale): string {
  // De lezing van de tickets zegt zelf welke rij en wat eraan schort ("Tickettype
  // 2: de code BIER staat al op een ander ticket."); dat is preciezer dan een
  // algemene melding. Die zin bestaat enkel in het Nederlands.
  if (state.detail && locale === "nl") return state.detail;
  const code = state.code;
  if (code && formErrorMessages[code]) return formErrorMessages[code][locale];
  return locale === "nl"
    ? "Controleer de ingevulde gegevens en probeer opnieuw."
    : "Check the entered information and try again.";
}

type TicketEventFormValue = {
  id?: string;
  calendarEventId?: string | null;
  onEventPage?: boolean;
  labelNl?: string | null;
  labelEn?: string | null;
  ownTimes?: boolean;
  ownerGroupId?: string;
  accountingCodeId?: string | null;
  /** De code die Beheer goedkeurde in /admin/inkomsten/ticketverkopen (WEBSITE-96). */
  accountingCodeApprovedId?: string | null;
  slug?: string;
  titleNl?: string;
  titleEn?: string | null;
  descriptionNl?: string | null;
  descriptionEn?: string | null;
  location?: string | null;
  locationAddress?: string | null;
  locationLatitude?: number | null;
  locationLongitude?: number | null;
  startsAt?: Date;
  endsAt?: Date;
  salesStartAt?: Date | null;
  salesEndAt?: Date | null;
  presaleLeadMinutes?: number | null;
  presalePraesidium?: boolean;
  presaleHelpers?: boolean;
  presaleHonorary?: boolean;
  presaleGroupIds?: readonly string[];
  status?: string;
  maxTicketsPerAccount?: number;
  oneTicketPerOrder?: boolean;
  requireLogin?: boolean;
  honoraryOneTicket?: boolean;
  cardCheckIn?: boolean;
  openScanning?: boolean;
  contactEmail?: string | null;
  confirmationMessageNl?: string | null;
  confirmationMessageEn?: string | null;
  imageKey?: string | null;
  imageFocusX?: number;
  imageFocusY?: number;
  imageCategoryId?: string | null;
};

/** Korte datum voor de statusregel in een dichte kop; leeg wordt een streepje. */
function formatShortDate(value: Date | null | undefined, locale: AdminLocale): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat(locale === "nl" ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    day: "numeric",
    month: "short",
  }).format(new Date(value));
}

/** "2880" wordt "2 dagen": hele dagen als dat opgaat, anders uren. */
function describeLead(minutes: number, locale: AdminLocale): string {
  if (minutes % 1_440 === 0) {
    const days = minutes / 1_440;
    return `${days} ${locale === "nl" ? (days === 1 ? "dag" : "dagen") : days === 1 ? "day" : "days"}`;
  }
  const hours = Math.round(minutes / 60);
  return `${hours} ${locale === "nl" ? "uur" : hours === 1 ? "hour" : "hours"}`;
}

type GroupOption = { id: string; nameNl: string; nameEn: string };

/**
 * Het ticket waarmee een leeg formulier opent. Dezelfde rij als die van een
 * sjabloon, zodat je ook zonder sjabloon meteen een ledenprijs, een tweede
 * ticket of een ticket enkel voor leden kan zetten.
 */
function firstTicketRow(locale: AdminLocale): TicketTemplateType {
  return {
    ...blankTicketTemplateType(1),
    code: "STANDARD",
    nameNl: locale === "nl" ? "Standaardticket" : "Standard ticket",
  };
}
type CalendarOption = CalendarOptionEvent;

/**
 * De kalenderevents als keuzes voor `SearchPicker`, in de volgorde van de
 * server (dichtstbij eerst, `lib/ticketing/calendarOptions.ts`). De datum staat
 * met het jaar erbij als hint: daarop zoeken werkt dan ook ("dec", "2025").
 */
function calendarPickerOptions(events: CalendarOption[], locale: AdminLocale): SearchPickerOption[] {
  const nl = locale === "nl";
  const date = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const now = Date.now();
  return [
    { value: "", label: nl ? "Niet gekoppeld" : "Not linked", muted: true },
    ...events.map((calendarEvent) => {
      const start = new Date(calendarEvent.start);
      const end = new Date(calendarEvent.end);
      const running = start.getTime() <= now && now <= end.getTime();
      return {
        value: calendarEvent.id,
        label: !nl && calendarEvent.titleEn ? calendarEvent.titleEn : calendarEvent.titleNl,
        hint: running ? `${date.format(start)} · ${nl ? "nu bezig" : "happening now"}` : date.format(start),
      };
    }),
  ];
}

/** Een vaste locatie van /admin/tickets/locaties, voor de keuzelijst en de uitleg
 * bij het adres. De coördinaten hoeven niet naar de browser. */
export type VenueOption = { name: string; aliases: string[]; address: string };

/** Het gekoppelde kalenderevent waar dit ticketevent zijn gegevens van erft. */
export type LinkedCalendarEvent = {
  id: string;
  titleNl: string;
  titleEn: string | null;
  location: string | null;
  start: Date;
  end: Date;
};

/**
 * Toont wat het ticketevent overneemt van zijn kalenderevent, in plaats van
 * dezelfde velden een tweede keer te laten intikken. Eén bron van waarheid: pas
 * je de datum aan in de kalender, dan verschuift de ticketverkoop mee, en kan
 * /tickets nooit een andere datum tonen dan /kalender.
 */
function InheritedFromCalendar({
  event,
  ownTimes,
  locale,
}: {
  event: LinkedCalendarEvent;
  /** Deze verkoop heeft eigen uren; die staan dan bij "Planning en verkoop". */
  ownTimes: boolean;
  locale: AdminLocale;
}) {
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const fmt = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="ticket-admin-inherited">
      <div className="ticket-admin-inherited-head">
        <strong>{nl ? "Overgenomen van het kalenderevent" : "Inherited from the calendar event"}</strong>
        <Link href={`${base}/admin/kalender/${event.id}`}>
          {nl ? "Aanpassen in de kalender" : "Edit in the calendar"}
        </Link>
      </div>
      <dl className="ticket-admin-inherited-list">
        <div>
          <dt>{nl ? "Titel" : "Title"}</dt>
          <dd>{nl ? event.titleNl : (event.titleEn ?? event.titleNl)}</dd>
        </div>
        <div>
          <dt>{nl ? "Wanneer" : "When"}</dt>
          <dd>
            {ownTimes
              ? nl
                ? "Eigen uren, zie Planning en verkoop"
                : "Own times, see Schedule and sales"
              : `${fmt.format(event.start)} – ${fmt.format(event.end)}`}
          </dd>
        </div>
        <div>
          <dt>{nl ? "Locatie" : "Location"}</dt>
          <dd>{event.location || (nl ? "Nog te bevestigen" : "To be confirmed")}</dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * De boekhoudcode van de verkoop. Verplicht: ze gaat vooraan in de betaalinfo
 * bij Mollie en Bancontact, en zonder code moet de penning elke betaling
 * opzoeken. Een event van voor de boekhoudcodes staat op "Kies een
 * boekhoudcode", zodat opslaan er een vraagt. Wat al onder welke code verkocht
 * is, staat bij de statistieken en niet hier: dit is de basisinformatie.
 */
function AccountingCodeField({
  codes,
  value,
  approved = null,
  locale,
}: {
  codes: AccountingCodeOption[];
  value: string | null;
  /**
   * Of Beheer de bewaarde code goedkeurde; `null` bij een nieuwe verkoop, die
   * dan ook geen geladen code meestuurt.
   */
  approved?: boolean | null;
  locale: AdminLocale;
}) {
  const nl = locale === "nl";
  return (
    <div className="ticket-admin-field" data-span="2">
      <label htmlFor="ticket-accounting-code">{nl ? "Boekhoudcode" : "Accounting code"}</label>
      {/* De code waarmee het formulier laadde: de server schrijft de keuze enkel
          wanneer ze daarvan verschilt, zodat een formulier dat al openstond een
          verbetering van Beheer niet terugzet (`ticketCodeToWrite`). De sleutel
          laat de keuze meeschuiven wanneer de bewaarde code na het opslaan een
          andere blijkt; anders stond de oude er nog en ging die de volgende
          keer als wijziging mee. */}
      {approved !== null ? <input type="hidden" name="accountingCodeIdLoaded" value={value ?? ""} /> : null}
      <AccountingCodePicker
        accepts="revenue"
        key={value ?? ""}
        id="ticket-accounting-code"
        name="accountingCodeId"
        codes={codes}
        defaultValue={value}
        required
        locale={locale}
      />
      <span className="ticket-admin-help">
        {codes.length === 0
          ? nl
            ? "Er zijn nog geen boekhoudcodes. Vraag de penning er een aan te maken bij Boekhoudcodes."
            : "There are no accounting codes yet. Ask the treasurer to add one under Accounting codes."
          : nl
            ? "Staat samen met de naam van het event vooraan in de betaalinfo bij Mollie en Bancontact, zodat de penning elke betaling kan boeken. Wijzig je de code later, dan geldt de nieuwe voor nieuwe bestellingen; wat al verkocht is, blijft onder de oude staan (zie Statistieken)."
            : "Goes with the event name at the start of the payment details at Mollie and Bancontact, so the treasurer can book every payment. If you change the code later, the new one applies to new orders; what has been sold stays under the old one (see Statistics)."}
        {/* Beheer kijkt elke code na; een andere code kiezen zet de verkoop
            daar terug bij Na te kijken. Zie docs/inkomsten.md, "Ticketverkopen". */}
        {value && approved !== null ? (
          <>
            {" "}
            {approved
              ? nl
                ? "Beheer keurde deze code goed; kies je een andere, dan kijkt Beheer ze opnieuw na."
                : "The treasurer approved this code; if you choose another, the treasurer checks it again."
              : nl
                ? "Beheer kijkt deze code nog na."
                : "The treasurer has yet to check this code."}
          </>
        ) : null}
      </span>
    </div>
  );
}

export function TicketEventForm({
  event = {},
  groups,
  presaleGroups = [],
  calendarEvents,
  hasActiveTicketType = false,
  template = null,
  linkedCalendarEvent,
  bannerCategories = [],
  linkedImageUrl = null,
  accountingCodes,
  venues = [],
  locale,
}: {
  event?: TicketEventFormValue;
  groups: GroupOption[];
  /** De groepen die naast het praesidium in de voorverkoop kunnen. */
  presaleGroups?: PresaleGroupOption[];
  calendarEvents: CalendarOption[];
  hasActiveTicketType?: boolean;
  /**
   * Het sjabloon waaruit dit event ontstaat; enkel bij aanmaken. De velden zijn
   * dan voorgevuld en het paneel "Eerste ticket" toont de tickets van het
   * sjabloon, elk nog aanpasbaar.
   */
  template?: TicketEventTemplate | null;
  /**
   * Gezet wanneer dit ticketevent aan een kalenderevent hangt. Titel,
   * beschrijving, locatie en datums worden dan niet gevraagd maar overgenomen.
   */
  linkedCalendarEvent?: LinkedCalendarEvent | null;
  /** De kalenderthema's met een standaardbanner, voor de keuze van de banner. */
  bannerCategories?: TicketBannerCategory[];
  /** De foto van het gekoppelde kalenderevent, als die er is. */
  linkedImageUrl?: string | null;
  /** De keuzelijst van /admin/boekhoudcodes. */
  accountingCodes: AccountingCodeOption[];
  venues?: VenueOption[];
  locale: AdminLocale;
}) {
  const isEdit = Boolean(event.id);
  // Gecontroleerd, zodat de uitleg bij het adres meteen zegt welke vaste
  // locatie (en dus welk adres) deze naam oplevert.
  const [locationName, setLocationName] = useState(event.location ?? "");
  const venue = findVenue(linkedCalendarEvent ? linkedCalendarEvent.location : locationName, venues);
  // Gecontroleerd, omdat de voorverkoop eronder de uitkomst toont: "48 uur
  // eerder" zegt pas iets samen met de datum waar het van afgetrokken wordt.
  const [salesStart, setSalesStart] = useState(toDatetimeLocal(event.salesStartAt));
  // Welk kalenderevent gekozen is, en of deze verkoop er eigen uren naast heeft:
  // beide bepalen welke velden er verder nog gevraagd worden.
  const [calendarId, setCalendarId] = useState(event.calendarEventId ?? linkedCalendarEvent?.id ?? "");
  const calendarOptions = useMemo(() => calendarPickerOptions(calendarEvents, locale), [calendarEvents, locale]);
  const [ownTimes, setOwnTimes] = useState(event.ownTimes ?? false);
  // Gekoppeld van buiten dit formulier (de knop "Koppelen" in de waarschuwing
  // erboven, `TicketCalendarLinkHint`): dan volgen de keuzelijst en de eigen
  // uren. Zonder dit bleef de lijst op "Niet gekoppeld" staan, en koppelde
  // "Wijzigingen opslaan" de verkoop meteen weer los.
  const [syncedLink, setSyncedLink] = useState(event.calendarEventId ?? null);
  if ((event.calendarEventId ?? null) !== syncedLink) {
    setSyncedLink(event.calendarEventId ?? null);
    setCalendarId(event.calendarEventId ?? "");
    setOwnTimes(event.ownTimes ?? false);
  }
  // Het grootste formulier van de tickets: een opslag die de server niet haalt
  // (een deploy terwijl dit openstond, of geen verbinding), laat alles staan.
  const unsent = useUnsentGuard();
  const [state, formAction, pending] = useActionState(
    unsent.state(submitTicketEventFormAction),
    initialState
  );

  /**
   * Een verplicht veld in een dichtgeklapt venster blokkeert het opslaan zonder
   * dat de gebruiker iets ziet: de browser weigert te versturen omdat ze een
   * ongeldig veld niet in beeld kan brengen. Daarom het venster eromheen openen
   * voor de melding verschijnt. In de capture-fase, want `invalid` bubbelt niet.
   */
  function revealInvalidField(event_: React.InvalidEvent<HTMLFormElement>) {
    const field = event_.target as HTMLElement | null;
    const panel = field?.closest("details");
    if (panel && !panel.open) panel.open = true;
  }

  const nl = locale === "nl";
  const basicsStatus = [event.titleNl, event.slug ? `/${event.slug}` : null]
    .filter(Boolean)
    .join(" · ");
  const salesStatus = event.salesStartAt || event.salesEndAt
    ? `${nl ? "Verkoop" : "Sales"} ${formatShortDate(event.salesStartAt, locale)} – ${formatShortDate(event.salesEndAt, locale)}`
    : nl
      ? "Geen verkoopvenster ingesteld"
      : "No sales window set";
  const bannerStatus = event.imageKey
    ? nl
      ? "Eigen foto"
      : "Own photo"
    : event.imageCategoryId
      ? `${nl ? "Standaardbanner" : "Default banner"}: ${
          bannerCategories.find((category) => category.id === event.imageCategoryId)?.[nl ? "nameNl" : "nameEn"] ?? ""
        }`
      : linkedCalendarEvent
        ? linkedImageUrl
          ? nl
            ? "Van het kalenderevent"
            : "From the calendar event"
          : nl
            ? "Geen banner: het kalenderevent heeft geen foto"
            : "No banner: the calendar event has no photo"
        : nl
          ? "Geen banner"
          : "No banner";
  const presaleStatus = event.presaleLeadMinutes
    ? ` · ${nl ? "voorverkoop" : "presale"} ${describeLead(event.presaleLeadMinutes, locale)}`
    : "";

  return (
    <form action={formAction} className="ticket-admin-form" onInvalidCapture={revealInvalidField}>
      <input type="hidden" name="locale" value={locale} />
      {event.id ? <input type="hidden" name="eventId" value={event.id} /> : null}
      {template && !isEdit ? <input type="hidden" name="templateSlug" value={template.slug} /> : null}

      <BilingualGroup locale={locale} showBar={false} className="contents">
      <SettingsPanel
        title={locale === "nl" ? "Basisinformatie" : "Basic information"}
        status={isEdit ? basicsStatus : undefined}
        icon={<Info aria-hidden="true" size={17} />}
        defaultOpen
      >
        <p className="ticket-admin-help">
          {locale === "nl"
            ? "De informatie die kopers in de ticketshop zien."
            : "The information buyers see in the ticket shop."}
        </p>
        {linkedCalendarEvent ? (
          <InheritedFromCalendar event={linkedCalendarEvent} ownTimes={ownTimes} locale={locale} />
        ) : null}
        <div className="ticket-admin-form-grid">
          {linkedCalendarEvent ? null : (
            <div data-span="2">
              <BilingualInput
                label={nl ? "Titel" : "Title"}
                nameNl="titleNl"
                nameEn="titleEn"
                defaultValueNl={event.titleNl ?? ""}
                defaultValueEn={event.titleEn ?? ""}
                requiredNl
                idPrefix="ticket-title"
                showBar
              />
            </div>
          )}
          <div className="ticket-admin-field">
            <label htmlFor="ticket-slug">URL-naam</label>
            <input
              id="ticket-slug"
              name="slug"
              defaultValue={event.slug ?? ""}
              placeholder="galabal-2027"
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              required
            />
            <span className="ticket-admin-help">
              {locale === "nl" ? "Kleine letters, cijfers en koppeltekens." : "Lowercase letters, numbers and hyphens."}
            </span>
          </div>
          <div className="ticket-admin-field">
            <label htmlFor="ticket-owner-group">
              {locale === "nl" ? "Verantwoordelijke groep" : "Responsible group"}
            </label>
            <select
              id="ticket-owner-group"
              name="ownerGroupId"
              defaultValue={event.ownerGroupId ?? groups[0]?.id ?? ""}
              disabled={isEdit}
              required
            >
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {locale === "en" ? group.nameEn : group.nameNl}
                </option>
              ))}
            </select>
          </div>
          <AccountingCodeField
            codes={accountingCodes}
            value={event.accountingCodeId ?? null}
            approved={isEdit ? Boolean(event.accountingCodeId) && event.accountingCodeApprovedId === event.accountingCodeId : null}
            locale={locale}
          />
          {/* Ook bij bewerken te kiezen: een verkoop die al bestond voor ze
              bij een event mocht, moet er achteraf aan kunnen hangen. Een event
              kan meerdere ticketpagina's hebben. */}
          <div className="ticket-admin-field">
            <label htmlFor="ticket-calendar-event">
              {locale === "nl" ? "Gekoppeld kalenderevent" : "Linked calendar event"}
            </label>
            <SearchPicker
              id="ticket-calendar-event"
              name="calendarEventId"
              options={calendarOptions}
              value={calendarId}
              onChange={setCalendarId}
              placeholder={nl ? "Niet gekoppeld" : "Not linked"}
              searchPlaceholder={nl ? "Zoek een evenement of datum" : "Search an event or date"}
              ariaLabel={nl ? "Gekoppeld kalenderevent" : "Linked calendar event"}
              emptyText={(query) => (nl ? `Geen evenement dat past bij "${query}".` : `No event matches "${query}".`)}
            />
          </div>
          {calendarId ? (
            <fieldset className="ticket-admin-field ticket-admin-placement" data-span="2">
              <legend>{nl ? "Op de eventpagina" : "On the event page"}</legend>
              <label className="ticket-admin-check" htmlFor="ticket-on-event-page">
                <input
                  id="ticket-on-event-page"
                  type="checkbox"
                  name="onEventPage"
                  value="true"
                  // Nieuw vanuit een kalenderevent: meteen op de eventpagina.
                  // Een bestaande verkoop houdt wat ze had.
                  defaultChecked={event.onEventPage ?? !isEdit}
                />
                {nl ? "De tickets op de eventpagina tonen" : "Show the tickets on the event page"}
              </label>
              <span className="ticket-admin-help">
                {nl
                  ? `Dan staan de tickets in het paneel van de eventpagina, en toont /tickets/${event.slug || "…"} diezelfde pagina met deze tickets gekozen. Uit: een eigen ticketpagina, met een knop op de eventpagina.`
                  : `The tickets then sit in the panel of the event page, and /tickets/${event.slug || "…"} shows that same page with these tickets selected. Off: a separate ticket page, with a button on the event page.`}
              </span>
              <BilingualInput
                label={nl ? "Naam op de eventpagina" : "Name on the event page"}
                nameNl="labelNl"
                nameEn="labelEn"
                defaultValueNl={event.labelNl ?? ""}
                defaultValueEn={event.labelEn ?? ""}
                placeholderNl={nl ? "Volledige 12u" : "Full 12 hours"}
                placeholderEn="Full 12 hours"
                maxLength={80}
                idPrefix="ticket-label"
                showBar
              />
              <span className="ticket-admin-help">
                {nl
                  ? "De tab van deze tickets wanneer er meer dan één ticketpagina op het event staat, zoals \"Wave 1\" of \"Eerstejaars\". Dan is ze verplicht; met één ticketpagina mag ze leeg blijven."
                  : "The tab of these tickets when the event has more than one ticket page, such as \"Wave 1\" or \"First years\". Required then; with one ticket page it may stay empty."}
              </span>
              <label className="ticket-admin-check" htmlFor="ticket-own-times">
                <input
                  id="ticket-own-times"
                  type="checkbox"
                  name="ownTimes"
                  value="true"
                  checked={ownTimes}
                  onChange={(changed) => setOwnTimes(changed.target.checked)}
                />
                {nl ? "Eigen uren" : "Own times"}
              </label>
              <span className="ticket-admin-help">
                {nl
                  ? "Voor tickets die niet op het uur van het event beginnen, zoals een eerstejaarsuur vooraf of een wave. Het uur komt dan in de bevestigingsmail en op het ticket. Titel, beschrijving en locatie blijven van het event."
                  : "For tickets that do not start at the event's time, such as a first-year hour beforehand or a wave. That time then goes in the confirmation email and on the ticket. Title, description and location stay the event's."}
              </span>
            </fieldset>
          ) : null}
          {linkedCalendarEvent ? null : (
            <div className="ticket-admin-field">
              <label htmlFor="ticket-location">{locale === "nl" ? "Locatie" : "Location"}</label>
              <input
                id="ticket-location"
                name="location"
                value={locationName}
                onChange={(changed) => setLocationName(changed.target.value)}
                list={venues.length > 0 ? "ticket-venue-options" : undefined}
                autoComplete="off"
              />
              {venues.length > 0 ? (
                <datalist id="ticket-venue-options">
                  {venues.map((option) => (
                    <option key={option.name} value={option.name}>
                      {option.address}
                    </option>
                  ))}
                </datalist>
              ) : null}
              <small>
                {locale === "nl"
                  ? "De naam die bezoekers zien. Kies een vaste locatie uit de lijst, dan krijgt het event ook haar adres; een vrije naam mag ook."
                  : "The name buyers see. Pick a venue from the list and the event gets its address too; a free-form name is fine."}
              </small>
            </div>
          )}
          <div className="ticket-admin-field">
            <label htmlFor="ticket-contact-email">{locale === "nl" ? "Contact e-mail" : "Contact email"}</label>
            <input
              id="ticket-contact-email"
              name="contactEmail"
              type="email"
              defaultValue={event.contactEmail ?? ""}
            />
          </div>
        </div>
      </SettingsPanel>

      <SettingsPanel
        title={nl ? "Banner" : "Banner"}
        status={isEdit ? bannerStatus : nl ? "Optioneel · foto in de shop, op /tickets en in het nieuws" : "Optional · photo in the shop, on /tickets and in the news"}
        icon={<ImageIcon aria-hidden="true" size={17} />}
      >
        <p className="ticket-admin-help">
          {nl
            ? "De foto bovenaan de ticketshop, op /tickets, in het nieuws op de homepage en in de bevestigingsmail."
            : "The photo at the top of the ticket shop, on /tickets, in the news on the homepage and in the confirmation email."}
        </p>
        <div className="ticket-admin-form-grid">
          <TicketBannerField
            eventId={event.id}
            locale={locale}
            defaultKey={event.imageKey}
            defaultFocus={
              event.imageKey ? { x: event.imageFocusX ?? 0.5, y: event.imageFocusY ?? 0.5 } : null
            }
            defaultCategoryId={event.imageCategoryId}
            categories={bannerCategories}
            linked={Boolean(linkedCalendarEvent)}
            linkedImageUrl={linkedImageUrl}
          />
        </div>
      </SettingsPanel>

      <SettingsPanel
        title={locale === "nl" ? "Planning en verkoop" : "Schedule and sales"}
        status={isEdit ? `${salesStatus}${presaleStatus}` : undefined}
        icon={<CalendarRange aria-hidden="true" size={17} />}
      >
        <p className="ticket-admin-help">
          {locale === "nl"
            ? "Datums worden geïnterpreteerd in Europe/Brussels."
            : "Dates are interpreted in Europe/Brussels."}
        </p>
        <div className="ticket-admin-form-grid">
          {/* Een gekoppelde verkoop volgt de uren van het kalenderevent, tenzij
              ze eigen uren heeft; dan staan ze hier, voorgevuld met die van het
              event. */}
          {!calendarId || ownTimes ? (
            <>
              <div className="ticket-admin-field">
                <label htmlFor="ticket-starts-at">
                  {calendarId
                    ? locale === "nl" ? "Start van deze tickets" : "Start of these tickets"
                    : locale === "nl" ? "Start evenement" : "Event start"}
                </label>
                <input
                  id="ticket-starts-at"
                  name="startsAt"
                  type="datetime-local"
                  defaultValue={toDatetimeLocal(event.startsAt ?? linkedCalendarEvent?.start)}
                  required
                />
              </div>
              <div className="ticket-admin-field">
                <label htmlFor="ticket-ends-at">
                  {calendarId
                    ? locale === "nl" ? "Einde van deze tickets" : "End of these tickets"
                    : locale === "nl" ? "Einde evenement" : "Event end"}
                </label>
                <input
                  id="ticket-ends-at"
                  name="endsAt"
                  type="datetime-local"
                  defaultValue={toDatetimeLocal(event.endsAt ?? linkedCalendarEvent?.end)}
                  required
                />
              </div>
            </>
          ) : null}
          <div className="ticket-admin-field">
            <label htmlFor="ticket-sales-start">{locale === "nl" ? "Start verkoop" : "Sales start"}</label>
            <input
              id="ticket-sales-start"
              name="salesStartAt"
              type="datetime-local"
              value={salesStart}
              onChange={(changed) => setSalesStart(changed.target.value)}
            />
          </div>
          <div className="ticket-admin-field">
            <label htmlFor="ticket-sales-end">{locale === "nl" ? "Einde verkoop" : "Sales end"}</label>
            <input
              id="ticket-sales-end"
              name="salesEndAt"
              type="datetime-local"
              defaultValue={toDatetimeLocal(event.salesEndAt)}
            />
          </div>
          <PresaleFields
            salesStartLocal={salesStart}
            leadMinutes={event.presaleLeadMinutes}
            praesidium={event.presalePraesidium ?? true}
            helpers={event.presaleHelpers ?? true}
            honorary={event.presaleHonorary ?? true}
            groupIds={event.presaleGroupIds}
            groups={presaleGroups}
            locale={locale}
          />
          {isEdit ? (
            <div className="ticket-admin-field">
              <label htmlFor="ticket-status">Status</label>
              <select id="ticket-status" name="status" defaultValue={event.status ?? "DRAFT"}>
                <option value="DRAFT">{locale === "nl" ? "Concept" : "Draft"}</option>
                <option value="PUBLISHED" disabled={!hasActiveTicketType}>
                  {locale === "nl" ? "Gepubliceerd" : "Published"}
                </option>
                <option value="SALES_PAUSED">{locale === "nl" ? "Verkoop gepauzeerd" : "Sales paused"}</option>
                <option value="SALES_CLOSED">{locale === "nl" ? "Verkoop gesloten" : "Sales closed"}</option>
                <option value="CANCELLED">{locale === "nl" ? "Geannuleerd" : "Cancelled"}</option>
                <option value="ARCHIVED">{locale === "nl" ? "Gearchiveerd" : "Archived"}</option>
              </select>
              <span className="ticket-admin-help">
                {hasActiveTicketType ? (
                  locale === "nl" ? (
                    "Er is een actief tickettype; dit event kan gepubliceerd worden."
                  ) : (
                    "An active ticket type exists; this event can be published."
                  )
                ) : (
                  <>
                    {locale === "nl"
                      ? "Voeg eerst een tickettype met prijs toe. "
                      : "First add a ticket type with a price. "}
                    <a href="#tickettype-aanmaken">
                      {locale === "nl" ? "Tickettype en prijs instellen" : "Set ticket type and price"}
                    </a>
                  </>
                )}
              </span>
            </div>
          ) : (
            <div className="ticket-admin-field">
              <span className="ticket-admin-label">Status</span>
              <span className="ticket-admin-readonly">{locale === "nl" ? "Concept" : "Draft"}</span>
            </div>
          )}
          {/* Bij aanmaken staat dit bij de tickets, naast het maximum per ticket
              waar het mee samenwerkt. Daarna hier, want de tickets van een
              bestaand event staan in een eigen blok. */}
          {isEdit ? (
            <div className="ticket-admin-field">
              <label htmlFor="ticket-max-account">
                {locale === "nl"
                  ? "Max. tickets per account, alle tickets samen"
                  : "Max. tickets per account, all tickets together"}
              </label>
              <input
                id="ticket-max-account"
                name="maxTicketsPerAccount"
                type="number"
                min="1"
                max="50"
                defaultValue={event.maxTicketsPerAccount ?? 8}
                required
              />
              <span className="ticket-admin-help">
                {locale === "nl"
                  ? "Maximum per ingelogd account voor dit event, over alle bestellingen heen. Voor uitgelogde kopers geldt dit per bestelling."
                  : "Maximum per signed-in account for this event, across all orders. For guest buyers this applies per order."}
              </span>
            </div>
          ) : null}
          <div className="ticket-admin-field" data-span="2">
            <label className="ticket-admin-check" htmlFor="ticket-one-per-order">
              <input type="hidden" name="oneTicketPerOrder" value="false" />
              <input
                id="ticket-one-per-order"
                type="checkbox"
                name="oneTicketPerOrder"
                value="true"
                defaultChecked={event.oneTicketPerOrder ?? false}
              />
              {nl
                ? "Max. 1 ticket per bestelling"
                : "Max. 1 ticket per order"}
            </label>
            <span className="ticket-admin-help">
              {nl
                ? "Voor drukke ticketdrops: elke bestelling bevat hoogstens één ticket, zodat iedereen evenveel kans krijgt. Wie nog ruimte heeft binnen het maximum per account, kan daarna opnieuw bestellen."
                : "For busy ticket drops: each order can contain at most one ticket so everyone gets a fair chance. Buyers with room left in their account limit can place another order afterwards."}
            </span>
          </div>
          <div className="ticket-admin-field" data-span="2">
            <label className="ticket-admin-check" htmlFor="ticket-require-login">
              <input type="hidden" name="requireLogin" value="false" />
              <input
                id="ticket-require-login"
                type="checkbox"
                name="requireLogin"
                value="true"
                defaultChecked={event.requireLogin ?? false}
              />
              {nl
                ? "Inloggen verplicht om te kopen"
                : "Require sign-in to buy"}
            </label>
            <span className="ticket-admin-help">
              {nl
                ? "Blokkeert uitgelogd bestellen, ook voor publieke tickets. Handig wanneer het maximum per account voor elke koper moet gelden."
                : "Blocks guest checkout, even for public tickets. Useful when the per-account limit must apply to every buyer."}
            </span>
          </div>
          <div className="ticket-admin-field" data-span="2">
            <label className="ticket-admin-check" htmlFor="ticket-card-checkin">
              <input type="hidden" name="cardCheckIn" value="false" />
              <input
                id="ticket-card-checkin"
                type="checkbox"
                name="cardCheckIn"
                value="true"
                defaultChecked={event.cardCheckIn ?? false}
              />
              {locale === "nl"
                ? "Aanmelden met de studentenkaart aan de deur"
                : "Check in with a student card at the door"}
            </label>
            <span className="ticket-admin-help">
              {locale === "nl"
                ? "Voor een cantus of een ander event waar het snel moet gaan. Het KU Leuven-nummer van de ingelogde koper komt op zijn ticket te staan; wie voor meerdere mensen bestelt, vult de rest aan op de deelnemerspagina. De QR blijft voor iedereen werken."
                : "For a cantus or another event where the queue has to move. The KU Leuven number of the logged-in buyer is stored on their ticket; anyone ordering for several people fills in the rest on the attendees page. The QR keeps working for everyone."}
            </span>
          </div>
          <div className="ticket-admin-field" data-span="2">
            <label className="ticket-admin-check" htmlFor="ticket-honorary-one">
              <input type="hidden" name="honoraryOneTicket" value="false" />
              <input
                id="ticket-honorary-one"
                type="checkbox"
                name="honoraryOneTicket"
                value="true"
                defaultChecked={event.honoraryOneTicket ?? false}
              />
              {nl ? "Ereleden kopen hoogstens één ticket" : "Honorary members buy at most one ticket"}
            </label>
            <span className="ticket-admin-help">
              {nl
                ? "Eén ticket per erelid voor dit event, over alle tickettypes en bestellingen heen en aan welke prijs ook. Zonder dit vinkje krijgt een erelid één ticket aan de ereledenprijs en koopt het daarnaast tickets voor anderen aan de gewone prijs."
                : "One ticket per honorary member for this event, across all ticket types and orders and at any price. Without this, an honorary member gets one ticket at the honorary price and can buy more for others at the regular price."}
            </span>
          </div>
          {/* Enkel bij aanmaken: daarna staat deze keuze bij Toegang, naast de
              toekenningen waar ze over beslist. Een sjabloon zette ze vroeger
              stil, en een leeg formulier kon haar niet kiezen; een gastenlijst
              lag dan open tot iemand eraan dacht. */}
          {!isEdit ? (
            <div className="ticket-admin-field" data-span="2">
              <label className="ticket-admin-check" htmlFor="ticket-open-scanning">
                <input type="hidden" name="openScanning" value="false" />
                <input
                  id="ticket-open-scanning"
                  type="checkbox"
                  name="openScanning"
                  value="true"
                  defaultChecked={event.openScanning ?? true}
                />
                {nl ? "Elke praesidiumpost mag scannen" : "Every praesidium post may scan"}
              </label>
              <span className="ticket-admin-help">
                {nl
                  ? "Wie kan scannen, ziet de namen van alle deelnemers. Vink uit voor een gastenlijst die niet bij iedereen hoort te liggen; dan scant enkel wie je na het aanmaken toegang geeft bij Toegang."
                  : "Anyone who can scan sees every attendee's name. Untick for a guest list that should not be widely visible; then only those you grant access under Access after creating can scan."}
              </span>
            </div>
          ) : null}
        </div>
      </SettingsPanel>

      <SettingsPanel
        title={locale === "nl" ? "Beschrijving en adres" : "Description and address"}
        status={locale === "nl" ? "Optioneel · extra informatie voor bezoekers" : "Optional · extra visitor information"}
      >
        <div className="ticket-admin-form-grid">
          {/* Het adres hoort bij het ticketevent, niet bij het kalenderevent:
              het bestaat enkel om de geofence op de walletpas te voeden. Het
              blijft dus ook staan wanneer titel, locatie en beschrijving van de
              kalender overgenomen worden; anders was het veld onbereikbaar voor
              precies de events die aan de kalender hangen. */}
          <AddressPicker
            defaultAddress={event.locationAddress}
            defaultLatitude={event.locationLatitude}
            defaultLongitude={event.locationLongitude}
            locale={locale}
            emptyHint={
              venue
                ? nl
                  ? `Leeg gelaten krijgt dit event het adres van de vaste locatie ${venue.name}: ${venue.address}. Vul enkel iets in voor een andere plek.`
                  : `Left empty, this event gets the address of the venue ${venue.name}: ${venue.address}. Only fill this in for a different place.`
                : undefined
            }
          />
          {linkedCalendarEvent ? null : (
            <div data-span="2">
              <BilingualTextarea
                label={nl ? "Beschrijving" : "Description"}
                nameNl="descriptionNl"
                nameEn="descriptionEn"
                defaultValueNl={event.descriptionNl ?? ""}
                defaultValueEn={event.descriptionEn ?? ""}
                rows={4}
                idPrefix="ticket-description"
                showBar
              />
            </div>
          )}
        </div>
      </SettingsPanel>

      {/* Alleen bij aanmaken. Voorheen vroeg dit formulier enkel een capaciteit,
          waarmee je een voorraadpot kreeg maar nog geen verkoopbaar ticket. Daarna
          kwam er één ticket bij met een naam en een prijs, en kon je pas na het
          aanmaken een tweede ticket of een ledenprijs zetten, terwijl een sjabloon
          dat wel meteen kon. Nu zijn het met en zonder sjabloon dezelfde rijen;
          het sjabloon vult ze enkel in. */}
      {!isEdit ? (
        <section className="ticket-admin-section">
          <div className="ticket-admin-section-head">
            <div className="ticket-admin-section-heading">
              <span className="ticket-admin-section-icon"><Ticket aria-hidden="true" size={17} /></span>
              <div>
                <h2>
                  {template
                    ? nl
                      ? "Tickets en plaatsen uit het sjabloon"
                      : "Tickets and places from the template"
                    : nl
                      ? "Tickets en plaatsen"
                      : "Tickets and places"}
                </h2>
                <p>
                  {template
                    ? nl
                      ? "Dit wordt aangemaakt. Pas gerust een naam, een prijs of het aantal aan; wat hier staat, wordt verkocht."
                      : "This is what gets created. Adjust a name, a price or the number; what is here is what will be sold."
                    : nl
                      ? "Wat kopers kunnen kiezen, en hoeveel er zijn. Alles blijft na het aanmaken aanpasbaar."
                      : "What buyers can pick, and how many there are. Everything stays editable after creating."}
                </p>
              </div>
            </div>
          </div>
          <TicketSetupEditor
            typesName="ticketTypesData"
            poolsName="poolsData"
            initialTypes={template?.types ?? [firstTicketRow(locale)]}
            initialPools={template?.pools ?? [defaultTicketPool(100)]}
            orderMax={{ name: "maxTicketsPerAccount", defaultValue: event.maxTicketsPerAccount ?? 8 }}
            fromTemplate={Boolean(template)}
            locale={locale}
          />
          {template && (template.questions.length > 0 || template.design) ? (
            <p className="ticket-admin-help">
              {nl
                ? `Het sjabloon brengt ook ${[
                    template.questions.length > 0
                      ? `${template.questions.length} deelnemersvra${template.questions.length === 1 ? "ag" : "gen"}`
                      : null,
                    template.design ? "het ticketontwerp" : null,
                  ]
                    .filter(Boolean)
                    .join(" en ")} mee. Die pas je aan na het aanmaken, in de instellingen.`
                : `The template also brings ${[
                    template.questions.length > 0
                      ? `${template.questions.length} attendee question(s)`
                      : null,
                    template.design ? "the ticket design" : null,
                  ]
                    .filter(Boolean)
                    .join(" and ")}. You adjust those after creating, in the settings.`}
            </p>
          ) : null}
        </section>
      ) : null}

      <SettingsPanel
        title={locale === "nl" ? "Bevestigingsbericht en voorwaarden" : "Confirmation message and terms"}
        status={
          event.confirmationMessageNl || event.confirmationMessageEn
            ? nl
              ? "Er staat een bevestigingsbericht klaar"
              : "A confirmation message is set"
            : nl
              ? "Optioneel · tekst voor kopers na aankoop"
              : "Optional · text for buyers after purchase"
        }
      >
        <p className="ticket-admin-help">{locale === "nl" ? "Het bevestigingsbericht is een extra mededeling die kopers te zien krijgen op het scherm zodra hun bestelling betaald is, én die meegestuurd wordt in de bevestigingsmail met hun tickets (bijv. praktische afspraken, wat mee te brengen of richtlijnen voor de ingang). Laat leeg als je niets wilt toevoegen." : "The confirmation message is an additional note shown to buyers on the order screen once paid, and included in the ticket confirmation email (e.g. practical instructions or what to bring). Leave empty if you have nothing to add."}</p>
        <div className="ticket-admin-form-grid">
          <div className="ticket-admin-field">
            <span className="ticket-admin-help">
              <Link
                href={`${locale === "en" ? "/en" : ""}/tickets/voorwaarden`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {locale === "nl" ? "Algemene voorwaarden bekijken" : "View general terms"}
              </Link>
            </span>
          </div>
          <div data-span="2">
            <BilingualTextarea
              label={
                locale === "nl"
                  ? "Bevestigingsbericht na betaling en in e-mail"
                  : "Confirmation message after payment and in email"
              }
              nameNl="confirmationMessageNl"
              nameEn="confirmationMessageEn"
              defaultValueNl={event.confirmationMessageNl ?? ""}
              defaultValueEn={event.confirmationMessageEn ?? ""}
              placeholderNl="Bijv. 'Vergeet je studentenkaart en identiteitskaart niet mee te nemen naar de ingang.'"
              placeholderEn="E.g. 'Please bring your student ID and identity card to the entrance.'"
              rows={3}
              idPrefix="ticket-confirmation"
              showBar
            />
          </div>
        </div>
      </SettingsPanel>
      </BilingualGroup>

      {state.status === "error" ? (
        <div className="ticket-admin-alert" data-tone="danger" role="alert">
          <AlertTriangle aria-hidden="true" size={17} />
          <span>
            {formErrorMessage(state, locale)}
            {state.code === "TICKET_TYPE_REQUIRED_TO_PUBLISH" && isEdit ? (
              <a className="ticket-admin-alert-link" href="#tickettype-aanmaken">
                {locale === "nl" ? "Tickettype en prijs instellen" : "Set ticket type and price"}
              </a>
            ) : null}
          </span>
        </div>
      ) : state.status === "success" ? (
        <div className="ticket-admin-alert" data-tone="success" role="status">
          <CheckCircle2 aria-hidden="true" size={17} />
          <span>{locale === "nl" ? "De wijzigingen zijn opgeslagen." : "Changes saved."}</span>
        </div>
      ) : null}

      <div className="ticket-admin-actions">
        <button className="ticket-admin-button" data-variant="primary" type="submit" disabled={pending}>
          {pending ? (
            <LoaderCircle className="is-spinning" aria-hidden="true" size={16} />
          ) : isEdit ? (
            <Save aria-hidden="true" size={16} />
          ) : (
            <Plus aria-hidden="true" size={16} />
          )}
          {pending
            ? locale === "nl"
              ? "Opslaan..."
              : "Saving..."
            : isEdit
            ? locale === "nl"
              ? "Wijzigingen opslaan"
              : "Save changes"
            : locale === "nl"
              ? "Ticketevent aanmaken"
              : "Create ticket event"}
        </button>
      </div>
    </form>
  );
}
