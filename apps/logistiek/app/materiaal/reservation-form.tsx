'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@vtk/ui';
import {
  checkAvailabilityAction,
  createTemplateFromSelectionAction,
  type ActionResult,
} from '@/app/actions/uitleen';
import type { ReservationFormInput } from '@/lib/reservation-form';
import type { RequestTemplate } from '@/lib/uitleen-server';
import { chargesRequester, formatEuro, parseDateOnly } from '@/lib/uitleen';
import {
  DEFAULT_SOURCE,
  parseCatalogSource,
  type CatalogEntry,
  type CatalogSource,
  type CatalogSourceKey,
} from '@/lib/catalog-entry';
import { depotDaysAhead, depotShortNotice } from '@/lib/depot';
import { shortDay, shortPeriod } from '@/lib/kit-dates';
import { CategoryIcon } from '@/components/category-thumb';
import { TheokotDrawing } from '@/components/theokot-drawing';
import { DateWithDayPart } from '@/components/day-part-select';
import { EventPicker, type SelectableEvent } from '@/components/event-picker';
import {
  ActionButton,
  CheckRow,
  Empty,
  Field,
  fieldClass,
  FieldGrid,
  FormActions,
  Group,
  GroupTitle,
  Notice,
  Panel,
  Quiet,
  SearchField,
  Section,
  SegButtons,
  SelectPill,
  Tile,
  Toolbar,
  ToolbarGroup,
} from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { useFormDraft } from '@/lib/use-form-draft';
import {
  firstMissing,
  focusField,
  type MissingField,
} from '@/lib/required-fields';
import { LastMinuteNotice } from '@/components/last-minute-notice';
import {
  DeliveryFields,
  EventRequesterFields,
  type EventReservationValues,
  type RequesterOption,
} from './event-fields';
import { trackReservationSubmitted, trackTemplateLoaded } from '@/lib/analytics-client';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { CatalogEntryCard } from './catalog-entry-card';
import {
  CartLine,
  DraftNotice,
  FormError,
  openSummary,
  RequestColumns,
  RequestMain,
  RequestSummary,
  SummaryBar,
} from './form-parts';
import { SourceSwitch } from './source-switch';
import { catalogCopy } from './catalog-copy';
import { TemplateContents } from './template-contents';
import { applyTemplateToCart, undoAppliedTemplate, type AppliedTemplate } from '@/lib/request-template';

/** Waar de kijkvoorkeur voor de catalogus blijft staan (M7). */
const CATALOGUE_VIEW_KEY = 'vtk-logistiek-catalogusweergave';

export type ReservationFormInitial = {
  event: EventReservationValues;
  pickupDate: string;
  pickupPart?: string;
  returnPart?: string;
  returnDate: string;
  note: string;
  quantities: Record<string, number>;
  /** Opmerking per gekozen item, op itemId. */
  lineNotes?: Record<string, string>;
  flesserkeQuantities?: Record<string, number>;
  /**
   * Artikels uit het depot van de provincie (D15), op `ProvincieItem.id`, met
   * hun opmerking. Een lijn die al besteld is, staat niet hier maar in
   * `lockedDepotLines`: die verandert niet met dit formulier.
   */
  depotQuantities?: Record<string, number>;
  depotLineNotes?: Record<string, string>;
  /**
   * De naam van wat al op de aanvraag staat, voor een artikel dat intussen uit
   * de catalogus van de provincie verdween: anders staat het onzichtbaar in je
   * aanvraag en kan je het niet weghalen.
   */
  depotNames?: Record<string, string>;
};

/** Een depotlijn die vastligt: zichtbaar in "Jouw aanvraag", maar zonder knoppen. */
export type LockedDepotLine = { itemId: string; name: string; quantity: number };

/**
 * Gedeeld aanvraagformulier voor aanmaken en bewerken. De ouder levert de
 * begintoestand en de submit-actie; het formulier stelt de payload samen.
 *
 * Eén catalogus met meer dan één bron (D15): de loods en het depot van de
 * provincie. Boven de zoekbalk kies je de bron (`?bron=depot`); elk item, uit
 * welke bron ook, is dezelfde kaart (`CatalogEntryCard`), en wat je kiest, komt
 * in één "Jouw aanvraag" terecht. De loods en het depot worden één aanvraag; wat
 * van het Theokot is, wordt er bij het indienen een aparte van, waarover het
 * Theokot beslist (`createReservationAction`).
 */
export function ReservationForm({
  sources,
  groups,
  locale,
  initial,
  submitLabel,
  submittingLabel,
  onSubmit,
  onCancel,
  cancelLabel,
  showRentPrices = false,
  paymentNote,
  lastMinuteDays,
  mode = 'member',
  draftKey,
  templates = [],
  events,
  blocked,
  lockedDepotLines = [],
  lockedDepotNote,
  initialCategory,
  preselected,
}: {
  /**
   * De bronnen, in de volgorde van de keuze; de eerste is de loods. Met één
   * bron staat er geen keuze (een externe, het beheer, een aanvraag bij het
   * Theokot die je bewerkt).
   */
  sources: CatalogSource[];
  groups: RequesterOption[];
  locale: 'nl' | 'en';
  initial: ReservationFormInitial;
  submitLabel: string;
  submittingLabel: string;
  /**
   * `UNSENT` wanneer de action de server nooit bereikte (`unsentGuard.run`): de
   * melding staat dan al, en het formulier blijft gewoon staan.
   */
  onSubmit: (payload: ReservationFormInput) => Promise<ActionResult | typeof UNSENT>;
  onCancel?: () => void;
  cancelLabel?: string;
  showRentPrices?: boolean;
  /** Beheerbare waarborg-/betaalnota (getPublicCopy); valt terug op de vaste zin. */
  paymentNote?: string;
  /**
   * Termijn voor de last-minute-waarschuwing. Weggelaten in team-modus: het team
   * bepaalt die termijn zelf en hoeft er niet aan herinnerd te worden.
   */
  lastMinuteDays?: number;
  mode?: 'member' | 'team';
  /**
   * Sleutel om een half ingevulde aanvraag lokaal te bewaren, uniek per lid.
   * Weglaten bij het bewerken van een bestaande aanvraag: die heeft de server als
   * bron, en een concept eroverheen zou stil oude waarden terugzetten.
   */
  draftKey?: string;
  /** Vaste sets die het formulier in één klik invullen (M17). */
  templates?: RequestTemplate[];
  /** Evenementen om deze aanvraag onder te hangen (A8). */
  events?: SelectableEvent[];
  /**
   * Staat indienen dicht (S1: externen kunnen nog niets aanvragen), dan komt
   * deze uitleg in de plaats van de indienknop en verdwijnt die knop.
   *
   * De catalogus zelf blijft staan: die is het halve antwoord op "wat heeft
   * Logistiek?", en die wegnemen laat iemand met een lege pagina achter in
   * plaats van met een mailadres.
   */
  blocked?: ReactNode;
  /** Depotlijnen die dit formulier niet wijzigt (al besteld, of in het beheer). */
  lockedDepotLines?: LockedDepotLine[];
  /** Waarom ze vastliggen; staat onder hun groep in "Jouw aanvraag". */
  lockedDepotNote?: string;
  /** De categorie die per bron open staat bij het laden (bv. die van `?artikel=`). */
  initialCategory?: Partial<Record<CatalogSourceKey, string>>;
  /** Het artikel uit het depot dat via `?artikel=` meekwam, voor de melding in "Jouw aanvraag". */
  preselected?: { id: string; name: string } | null;
}) {
  const en = locale === 'en';
  const errorId = useId();
  const [event, setEvent] = useState<EventReservationValues>(initial.event);
  const [pickupDate, setPickupDate] = useState(initial.pickupDate);
  const [pickupPart, setPickupPart] = useState(initial.pickupPart ?? '');
  const [returnPart, setReturnPart] = useState(initial.returnPart ?? '');
  const [returnDate, setReturnDate] = useState(initial.returnDate);
  const [note, setNote] = useState(initial.note);
  const [quantities, setQuantities] = useState<Record<string, number>>(initial.quantities);
  const [lineNotes, setLineNotes] = useState<Record<string, string>>(initial.lineNotes ?? {});
  const [depotQuantities, setDepotQuantities] = useState<Record<string, number>>(initial.depotQuantities ?? {});
  const [depotLineNotes, setDepotLineNotes] = useState<Record<string, string>>(initial.depotLineNotes ?? {});
  const [availability, setAvailability] = useState<Record<string, number> | null>(null);
  const [acceptConflicts, setAcceptConflicts] = useState(false);
  const [eventLink, setEventLink] = useState({ eventId: '', createEvent: false });

  /**
   * Rekent de uitleendienst deze aanvrager iets aan? Enkel een externe (R4).
   *
   * Het formulier leidt het aanvragertype af uit de gekozen groep, net zoals de
   * server dat bij het indienen opnieuw doet (`deriveMemberRequester`). Wisselt
   * iemand van post naar "extern", dan verschijnt de waarborg mee.
   */
  const charged = chargesRequester(event.requesterType);

  /**
   * Een gekozen evenement vult de naam in plaats van dat je ze opnieuw typt: ze
   * staat dan twee keer in het formulier en gaat scheef zodra er één van de twee
   * aangepast wordt. Loskoppelen geeft het veld weer vrij, met de naam die er
   * stond als vertrekpunt.
   */
  const linkedEvent = events?.find((entry) => entry.id === eventLink.eventId) ?? null;
  function chooseEvent(next: { eventId: string; createEvent: boolean }) {
    setEventLink(next);
    const picked = events?.find((entry) => entry.id === next.eventId);
    if (picked) setEvent((current) => ({ ...current, eventName: picked.name }));
  }

  const [error, setError] = useState<string | null>(null);
  /** Het eerste verplichte veld dat nog leeg is (R7). */
  const [missing, setMissing] = useState<MissingField | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const t = catalogCopy[locale];

  // De bron staat in de URL (`?bron=depot`, D15): te delen, en ze overleeft een
  // herlaadbeurt. Wisselen gebeurt met `history.pushState`, dat Next.js
  // doorgeeft aan `useSearchParams`: geen nieuwe render op de server, dus wat
  // er in "Jouw aanvraag" staat, blijft gewoon staan, en de knop Terug wisselt
  // terug.
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const sourceKeys = useMemo(() => sources.map((source) => source.key), [sources]);
  const requestedSource = parseCatalogSource(searchParams?.get('bron'));
  const activeSource: CatalogSourceKey = sourceKeys.includes(requestedSource)
    ? requestedSource
    : (sourceKeys[0] ?? DEFAULT_SOURCE);
  const catalog = useMemo(
    () => sources.find((source) => source.key === activeSource)?.categories ?? [],
    [sources, activeSource]
  );
  const sourceHref = useCallback(
    (source: CatalogSourceKey) => {
      const params = new URLSearchParams(searchParams?.toString() ?? '');
      // `artikel` zet enkel bij het laden iets in de aanvraag; meenemen zou het
      // bij een herlaadbeurt opnieuw doen.
      params.delete('artikel');
      if (source === DEFAULT_SOURCE) params.delete('bron');
      else params.set('bron', source);
      const query = params.toString();
      return query ? `${pathname}?${query}` : pathname;
    },
    [searchParams, pathname]
  );
  function chooseSource(source: CatalogSourceKey) {
    window.history.pushState(null, '', sourceHref(source));
  }

  const [search, setSearch] = useState('');
  // Per bron de open categorie: de categorieën van de loods en die van de
  // provincie hebben niets met elkaar te maken.
  const [categoryBySource, setCategoryBySource] = useState<Partial<Record<CatalogSourceKey, string>>>(
    initialCategory ?? {}
  );
  const activeCategory = categoryBySource[activeSource] ?? 'all';
  const setActiveCategory = useCallback(
    (category: string) => setCategoryBySource((current) => ({ ...current, [activeSource]: category })),
    [activeSource]
  );
  // Kaarten of een compacte lijst (M7). Wie weet wat hij wil, hoeft niet langs
  // honderd foto's te scrollen. De voorkeur blijft plakken per browser; ze in de
  // URL of de databank zetten zou betekenen dat een gedeelde link of een
  // collega ze meeneemt, en dit is een kijkvoorkeur van deze persoon.
  const [view, setView] = useState<'cards' | 'list'>('cards');
  useEffect(() => {
    // In een effect en niet als beginwaarde: op de server bestaat localStorage
    // niet, en een andere eerste render dan de server geeft een hydratiefout.
    const saved = window.localStorage.getItem(CATALOGUE_VIEW_KEY);
    if (saved === 'list' || saved === 'cards') setView(saved);
  }, []);
  function chooseView(next: 'cards' | 'list') {
    setView(next);
    window.localStorage.setItem(CATALOGUE_VIEW_KEY, next);
  }
  // Wat het laatst toegepaste sjabloon effectief toevoegde, per item en per
  // artikel uit het depot. Nodig om het weer weg te kunnen halen (M4): het
  // aantal dat erbij kwam kan lager zijn dan wat in het sjabloon stond, want we
  // knippen af op de voorraad en op het maximum van de provincie.
  const [appliedTemplate, setAppliedTemplate] = useState<AppliedTemplate | null>(null);
  const [newTemplate, setNewTemplate] = useState<{ name: string } | null>(null);
  const [templatePending, startTemplateTransition] = useTransition();
  // Eigen melding, geen toast: de ledenkant van de app heeft geen
  // ToastProvider (die staat enkel rond /beheer), en de uitkomst hoort hier
  // toch bij de knop te staan waar ze vandaan komt.
  const [templateNotice, setTemplateNotice] = useState<
    { kind: 'ok' | 'error'; text: string } | null
  >(null);

  /**
   * Een sjabloon vult de aantallen in en verdwijnt daarna uit beeld: wat er nu
   * staat is een gewone aanvraag. Bewust optellen bij wat er al staat in plaats
   * van te vervangen; wie eerst iets koos en dan een sjabloon neemt, is dat anders
   * kwijt zonder waarschuwing.
   *
   * Depotlijnen (D15) gaan naar de groep "Uit het depot (provincie)", afgetopt op
   * het maximum van de provincie; een verdwenen artikel wordt overgeslagen, en
   * wie extern aanvraagt, krijgt er geen (D14). De melding zegt het allemaal
   * (`applyTemplateToCart`).
   */
  function applyTemplate(templateId: string) {
    const template = templates.find((entry) => entry.id === templateId);
    if (!template) return;
    trackTemplateLoaded(template.name);
    const { cart, applied } = applyTemplateToCart(
      template,
      { quantities, depotQuantities },
      {
        loodsStock: new Map(loodsItems.map((item) => [item.id, item.loods?.quantity ?? 0])),
        depotMax: new Map(depotItems.map((item) => [item.id, item.max])),
        depotAllowed: depotAvailable,
      }
    );
    setQuantities(cart.quantities);
    setDepotQuantities(cart.depotQuantities);
    setAppliedTemplate(applied);
  }

  /** Het laatst toegepaste sjabloon weer weghalen (M4), zonder de rest te raken, ook niet in het depot. */
  function undoTemplate() {
    const applied = appliedTemplate;
    if (!applied) return;
    const cart = undoAppliedTemplate({ quantities, depotQuantities }, applied);
    setQuantities(cart.quantities);
    setDepotQuantities(cart.depotQuantities);
    setAppliedTemplate(null);
  }

  /**
   * Wat er nu gekozen is, als sjabloonlijnen (M5), uit de loods en uit het depot.
   * Sjablonen zijn van Logistiek: wat van het Theokot is, gaat er niet in.
   */
  function selectedLines(): Array<{ itemId: string; quantity: number }> {
    return Object.entries(quantities)
      .filter(([itemId, quantity]) => quantity > 0 && !theokotIds.has(itemId))
      .map(([itemId, quantity]) => ({ itemId, quantity }));
  }
  function selectedDepotLines(): Array<{ itemId: string; quantity: number }> {
    return depotCart.map((line) => ({ itemId: line.itemId, quantity: line.quantity }));
  }

  function saveTemplate() {
    const name = newTemplate?.name.trim() ?? '';
    setTemplateNotice(null);
    startTemplateTransition(async () => {
      const result = await unsentGuard.run(() => createTemplateFromSelectionAction({
        name,
        groupId: event.groupId || null,
        lines: selectedLines(),
        depotLines: selectedDepotLines(),
      }));
      if (result === UNSENT) return;
      if (!result.ok) {
        setTemplateNotice({ kind: 'error', text: result.error });
        return;
      }
      setTemplateNotice({ kind: 'ok', text: result.message ?? 'Sjabloon bewaard.' });
      setNewTemplate(null);
      // Zodat het nieuwe sjabloon meteen in de keuzelijst staat.
      router.refresh();
    });
  }

  // Alles wat het invullen van een aanvraag kost; de zoekterm en de gekozen
  // categorie horen er niet bij, dat is navigatie en geen invoer.
  const draftValue = useMemo(
    () => ({
      event,
      pickupDate,
      returnDate,
      pickupPart,
      returnPart,
      note,
      quantities,
      lineNotes,
      depotQuantities,
      depotLineNotes,
    }),
    [event, pickupDate, returnDate, pickupPart, returnPart, note, quantities, lineNotes, depotQuantities, depotLineNotes]
  );
  const draft = useFormDraft<typeof draftValue>(
    draftKey ?? null,
    draftValue,
    Boolean(draftKey),
    (value) =>
      value.event.eventName.trim() === '' &&
      value.pickupDate === '' &&
      value.returnDate === '' &&
      Object.keys(value.quantities).length === 0 &&
      Object.keys(value.depotQuantities ?? {}).length === 0
  );

  function restoreDraft() {
    const saved = draft.restore();
    if (!saved) return;
    setEvent(saved.event);
    setPickupDate(saved.pickupDate);
    setReturnDate(saved.returnDate);
    setPickupPart(saved.pickupPart ?? '');
    setReturnPart(saved.returnPart ?? '');
    setNote(saved.note);
    setQuantities(saved.quantities);
    setLineNotes(saved.lineNotes ?? {});
    // Een concept van voor het depot in /materiaal stond (D15) heeft er geen.
    setDepotQuantities(saved.depotQuantities ?? {});
    setDepotLineNotes(saved.depotLineNotes ?? {});
  }

  // De loods: sjablonen gaan enkel daarover.
  const loodsItems = useMemo(
    () => (sources.find((source) => source.key === 'loods')?.categories ?? []).flatMap((category) => category.items),
    [sources]
  );
  const theokotItems = useMemo(
    () => (sources.find((source) => source.key === 'theokot')?.categories ?? []).flatMap((category) => category.items),
    [sources]
  );
  const theokotIds = useMemo(() => new Set(theokotItems.map((item) => item.id)), [theokotItems]);
  // Alles met een eigen voorraad, van Logistiek of van het Theokot: dezelfde
  // aantallen, dezelfde beschikbaarheid en dezelfde conflicten.
  const items = useMemo(() => [...loodsItems, ...theokotItems], [loodsItems, theokotItems]);
  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  // Het depot van de provincie (D15).
  const depotItems = useMemo(
    () => (sources.find((source) => source.key === 'depot')?.categories ?? []).flatMap((category) => category.items),
    [sources]
  );
  const depotById = useMemo(() => new Map(depotItems.map((item) => [item.id, item])), [depotItems]);
  const lockedById = useMemo(
    () => new Map(lockedDepotLines.map((line) => [line.itemId, line])),
    [lockedDepotLines]
  );
  const multipleSources = sources.length > 1;
  // Uit het depot aanvragen mag enkel wie bij een post, werkgroep of
  // jaarwerking hoort (D14): wie het niet als bron krijgt of extern aanvraagt,
  // krijgt de depotlijnen van een sjabloon niet.
  const depotAvailable = sourceKeys.includes('depot') && event.requesterType !== 'EXTERN';

  const shownCatalog = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matches = (item: CatalogEntry) =>
      item.name.toLowerCase().includes(needle) ||
      (item.description ?? '').toLowerCase().includes(needle) ||
      (item.subtitle ?? '').toLowerCase().includes(needle) ||
      (item.depot?.rentMagicId ?? '').toLowerCase().includes(needle);
    return catalog
      .filter((category) => activeCategory === 'all' || category.id === activeCategory)
      .map((category) => ({
        ...category,
        items: needle ? category.items.filter(matches) : category.items,
      }))
      .filter((category) => category.items.length > 0);
  }, [catalog, search, activeCategory]);

  // Eén knop terug naar de categorie-landing; anders moet je de zoekterm
  // wissen én de categorie terugzetten om weer een overzicht te krijgen.
  const filtersActive = search.trim() !== '' || activeCategory !== 'all';
  const clearFilters = useCallback(() => {
    setSearch('');
    setActiveCategory('all');
  }, [setActiveCategory]);

  const setQuantity = useCallback((itemId: string, quantity: number) => {
    setQuantities((prev) => {
      const next = { ...prev };
      if (quantity <= 0) delete next[itemId];
      else next[itemId] = quantity;
      return next;
    });
  }, []);

  const setDepotQuantity = useCallback((itemId: string, quantity: number) => {
    setDepotQuantities((prev) => {
      const next = { ...prev };
      if (quantity <= 0) delete next[itemId];
      else next[itemId] = quantity;
      return next;
    });
  }, []);

  /**
   * Wat er uit het depot in "Jouw aanvraag" staat, op naam. Een artikel dat
   * intussen uit de catalogus van de provincie verdween, staat er met de naam
   * van op de aanvraag, zodat je het kan weghalen.
   */
  const depotCart = useMemo(
    () =>
      Object.entries(depotQuantities)
        .filter(([itemId, quantity]) => quantity > 0 && !lockedById.has(itemId))
        .map(([itemId, quantity]) => {
          const entry = depotById.get(itemId) ?? null;
          return {
            itemId,
            quantity,
            entry,
            name: entry?.name ?? initial.depotNames?.[itemId] ?? itemId,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'nl')),
    [depotQuantities, depotById, lockedById, initial.depotNames]
  );
  const depotCount = depotCart.reduce((sum, line) => sum + line.quantity, 0);
  const lockedCount = lockedDepotLines.reduce((sum, line) => sum + line.quantity, 0);

  // De melding na een sjabloon (M17, D15): wat niet of minder bijkwam, en waarom.
  const templateAddedSomething = Boolean(
    appliedTemplate && appliedTemplate.addedLines.length + appliedTemplate.addedDepotLines.length > 0
  );
  const templateNotes = useMemo(() => {
    if (!appliedTemplate) return [];
    const of = <T extends { source: 'loods' | 'depot' }>(rows: T[], source: 'loods' | 'depot') =>
      rows.filter((row) => row.source === source);
    const skippedLoods = of(appliedTemplate.skipped, 'loods').map((row) => row.name);
    const skippedDepot = of(appliedTemplate.skipped, 'depot').map((row) => row.name);
    const cappedLoods = of(appliedTemplate.capped, 'loods');
    const cappedDepot = of(appliedTemplate.capped, 'depot');
    return [
      skippedLoods.length ? t.templateSkippedLoods(skippedLoods) : null,
      skippedDepot.length ? t.templateSkippedDepot(skippedDepot) : null,
      cappedLoods.length ? t.templateCappedLoods(cappedLoods) : null,
      cappedDepot.length ? t.templateCappedDepot(cappedDepot) : null,
      appliedTemplate.depotLeftOut.length ? t.templateDepotLeftOut(appliedTemplate.depotLeftOut.length) : null,
    ].filter((note): note is string => Boolean(note));
  }, [appliedTemplate, t]);

  useEffect(() => {
    if (!pickupDate || !returnDate) {
      setAvailability(null);
      return;
    }
    let cancelled = false;
    // Een zachte hint op de achtergrond: lukt ze niet (een pagina van vóór de
    // deploy, geen verbinding), dan staat er gewoon geen beschikbaarheid, en
    // zeker geen foutpagina of rode melding over iets waar niemand op klikte.
    checkAvailabilityAction({ pickupDate, returnDate })
      .then((result) => {
        if (cancelled || !result.ok) return;
        setAvailability(Object.fromEntries(result.availability.map((a) => [a.itemId, a.available])));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pickupDate, returnDate]);

  /**
   * Wat er niet past in de gevraagde periode. Afgeleid en nooit bewaard: zodra
   * een andere aanvraag geannuleerd wordt, verdwijnt het conflict vanzelf.
   */
  const conflictLines = useMemo(() => {
    if (!availability) return [];
    return items
      .map((item) => ({ item, quantity: quantities[item.id] ?? 0, free: availability[item.id] ?? 0 }))
      .filter((line) => line.quantity > 0 && line.quantity > line.free);
  }, [items, quantities, availability]);

  const totals = useMemo(() => {
    let deposit = 0;
    let rent = 0;
    let count = 0;
    for (const item of items) {
      const quantity = quantities[item.id] ?? 0;
      deposit += (item.loods?.depositCents ?? 0) * quantity;
      rent += (item.loods?.priceCents ?? 0) * quantity;
      count += quantity;
    }
    return { deposit, rent, count };
  }, [items, quantities]);

  // Wat er uit de loods in "Jouw aanvraag" staat, in de volgorde van de catalogus.
  const loodsCart = loodsItems.filter((item) => quantities[item.id]);
  const theokotCart = theokotItems.filter((item) => quantities[item.id]);
  // Enkel iets van het Theokot: dan gaat er niets naar Logistiek, dus ook geen
  // levering en geen termijn van Logistiek.
  const onlyTheokot =
    sourceKeys.every((key) => key === 'theokot') ||
    (theokotCart.length > 0 && loodsCart.length === 0 && depotCart.length === 0 && lockedDepotLines.length === 0);
  const templateCount = loodsCart.reduce((sum, item) => sum + (quantities[item.id] ?? 0), 0) + depotCount;
  /** Wie een conflict bekijkt: het team van wie de items zijn. */
  const conflictTeams = {
    logistiek: conflictLines.some((line) => line.item.source !== 'theokot'),
    theokot: conflictLines.some((line) => line.item.source === 'theokot'),
  };
  const showCartGroups = multipleSources || lockedDepotLines.length > 0;
  // Kort dag voor het depot (D14): minder dan drie weken tot het afhalen, op de
  // Brusselse kalender.
  const pickupDay = pickupDate ? parseDateOnly(pickupDate) : null;
  const depotShortDays =
    pickupDay && depotShortNotice(pickupDay) ? depotDaysAhead(pickupDay, new Date()) : null;

  /** Wie het aangewezen veld invult, hoeft de rode rand niet tot de volgende poging te zien. */
  function clearMissing(name: string) {
    if (missing?.name !== name) return;
    setMissing(null);
    setError(null);
  }

  function submit() {
    setError(null);
    // Eerst zeggen wat er ontbreekt (R7): een uitgeschakelde knop zegt dat je
    // niet verder kan, niet waarom.
    const missingField = firstMissing([
      {
        name: 'eventName',
        ok: Boolean(event.eventName.trim()),
        message: en ? 'Name the activity.' : 'Geef je activiteit een naam.',
      },
      {
        name: 'pickupDate',
        ok: Boolean(pickupDate),
        message: en ? 'Pick a collection date.' : 'Kies een afhaaldatum.',
      },
      {
        name: 'returnDate',
        ok: Boolean(returnDate),
        message: en ? 'Pick a return date.' : 'Kies een terugbrengdatum.',
      },
      {
        name: 'items',
        ok: totals.count + depotCount + lockedCount > 0,
        message: en ? 'Pick at least one item.' : 'Kies minstens één stuk materiaal.',
      },
      {
        name: 'conflicts',
        ok: conflictLines.length === 0 || acceptConflicts,
        message: en
          ? 'Confirm that you are submitting despite the conflict.'
          : 'Bevestig dat je toch indient ondanks het conflict.',
      },
    ]);
    setMissing(missingField);
    if (missingField) {
      setError(missingField.message);
      focusField(missingField.name);
      return;
    }
    startTransition(async () => {
      const result = await onSubmit({
        ...event,
        pickupDate,
        returnDate,
        pickupPart,
        returnPart,
        eventId: eventLink.eventId || null,
        createEvent: eventLink.createEvent,
        note,
        lines: Object.entries(quantities).map(([itemId, quantity]) => ({
          itemId,
          quantity,
          note: lineNotes[itemId],
        })),
        // Wat vastligt, stuurt het formulier niet mee: de server houdt het zoals
        // het is.
        depotLines: depotCart.map((line) => ({
          itemId: line.itemId,
          quantity: line.quantity,
          note: depotLineNotes[line.itemId],
        })),
      });
      if (result === UNSENT) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      trackReservationSubmitted({
        type: event.requesterType ?? 'INTERN',
        itemCount: totals.count + depotCount,
      });
      draft.clear();
    });
  }

  const itemCount = totals.count + depotCount + lockedCount;
  const returnDay = returnDate ? parseDateOnly(returnDate) : null;
  const period = pickupDay
    ? returnDay
      ? shortPeriod(pickupDay, returnDay, locale, { dateOnly: true })
      : shortDay(pickupDay, locale, { dateOnly: true })
    : null;
  const searching = search.trim() !== '';
  const theirLang = activeSource === 'depot' && en ? 'nl-BE' : undefined;
  const whatId = useId();
  const summaryRef = useRef<HTMLElement>(null);

  return (
    <RequestColumns>
      <RequestMain onEdit={clearMissing}>
        {draft.found ? (
          <DraftNotice
            title={en ? 'You had a request in progress' : 'Je had een aanvraag in opbouw'}
            savedAt={draft.savedAt}
            onRestore={restoreDraft}
            onDiscard={draft.discard}
            locale={locale}
          />
        ) : null}

        <EventRequesterFields
          value={event}
          onChange={setEvent}
          groups={groups}
          locale={locale}
          mode={mode}
          linkedEventName={linkedEvent?.name ?? null}
          missing={missing}
          errorId={errorId}
          // Enkel bij een nieuwe aanvraag: een bestaande koppel je vanuit het
          // beheer, waar je ziet wat er al onder het evenement hangt.
          eventPicker={
            events ? (
              <EventPicker
                events={events}
                eventId={eventLink.eventId}
                createEvent={eventLink.createEvent}
                onChange={chooseEvent}
                locale={locale}
                newEventName={event.eventName}
              />
            ) : null
          }
        />

        <Section title={en ? 'When?' : 'Wanneer?'}>
          <div className="grid gap-4">
            {/* Dagdeel naast de datum: "dinsdagnamiddag" stond tot nu toe in een
                mail. Het is een afspraak tussen mensen, geen boekingseenheid; de
                voorraad blijft op hele dagen rekenen. */}
            <FieldGrid>
              <DateWithDayPart
                label={en ? 'Collect on' : 'Afhalen op'}
                date={pickupDate}
                onDateChange={setPickupDate}
                dayPart={pickupPart}
                onDayPartChange={setPickupPart}
                dayPartLabel={en ? 'Part of day for collecting' : 'Dagdeel afhalen'}
                locale={locale}
                dataField="pickupDate"
                error={missing?.name === 'pickupDate' ? missing.message : null}
                required
                errorId={errorId}
              />
              <DateWithDayPart
                label={en ? 'Return on' : 'Terugbrengen op'}
                date={returnDate}
                min={pickupDate}
                onDateChange={setReturnDate}
                dayPart={returnPart}
                onDayPartChange={setReturnPart}
                dayPartLabel={en ? 'Part of day for returning' : 'Dagdeel terugbrengen'}
                locale={locale}
                dataField="returnDate"
                error={missing?.name === 'returnDate' ? missing.message : null}
                required
                errorId={errorId}
              />
            </FieldGrid>
            {/* Last minute gaat over de loods; enkel depot zegt "kort dag". */}
            {lastMinuteDays !== undefined && !onlyTheokot && !(loodsCart.length === 0 && depotCart.length > 0) ? (
              <LastMinuteNotice pickupDate={pickupDate} days={lastMinuteDays} locale={locale} />
            ) : null}
            {/* Leveren doet Logistiek, met hun wagen en voor hun materiaal. */}
            {onlyTheokot ? null : <DeliveryFields value={event} onChange={setEvent} locale={locale} />}
            {!onlyTheokot && event.delivery && theokotCart.length > 0 ? (
              <p className="text-[13px] text-vtk-muted">{t.theokotNoDelivery}</p>
            ) : null}
          </div>
        </Section>

        <section aria-labelledby={whatId} className="grid min-w-0 gap-3.5">
          <GroupTitle
            id={whatId}
            title={<span className="text-[17px]">{en ? 'What do you need?' : 'Wat heb je nodig?'}</span>}
            action={
              // De keuzelijst met sjablonen, met "nieuw" als laatste optie erin (M5,
              // beslissing B2). Bewust geen aparte knop ernaast: wie er een wil
              // maken, is dan langs de bestaande gepasseerd waar het antwoord
              // misschien al stond. Dat is de hele rem op dertig varianten van
              // "cantus"; rechten staan er niet op, iedereen mag er een maken.
              sourceKeys.includes('loods') && (templates.length > 0 || mode === 'member') ? (
                <SelectPill
                  label={en ? 'Template' : 'Sjabloon'}
                  value=""
                  onChange={(event) => {
                    const chosen = event.target.value;
                    event.target.value = '';
                    if (chosen === '__new__') {
                      setNewTemplate({ name: '' });
                      return;
                    }
                    applyTemplate(chosen);
                  }}
                >
                  <option value="">{en ? 'Start from a template...' : 'Vertrek van een sjabloon...'}</option>
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                      {template.groupName ? ` (${template.groupName})` : ''}
                    </option>
                  ))}
                  <option value="__new__">
                    {en ? '+ Save my selection as a new template' : '+ Nieuw sjabloon maken van mijn selectie'}
                  </option>
                </SelectPill>
              ) : null
            }
          />

          {/* Wat het sjabloon deed, meteen hier: wat erbij kwam, in de twee
              groepen van "Jouw aanvraag", en wat niet en waarom. */}
          {appliedTemplate ? (
            <Notice
              role="status"
              tone={templateAddedSomething ? 'success' : 'info'}
              icon={templateAddedSomething ? 'check' : 'template'}
              title={
                templateAddedSomething
                  ? t.templateAdded(appliedTemplate.name, itemCount)
                  : t.templateNothingAdded(appliedTemplate.name)
              }
              action={
                templateAddedSomething ? (
                  <ActionButton size="small" variant="light" icon="undo" onClick={undoTemplate}>
                    {en ? 'Undo' : 'Toch niet'}
                  </ActionButton>
                ) : null
              }
            >
              {templateAddedSomething ? (
                <TemplateContents
                  loods={appliedTemplate.addedLines}
                  depot={appliedTemplate.addedDepotLines}
                  locale={locale}
                  className="mt-1.5"
                />
              ) : null}
              {templateNotes.map((text) => (
                <p key={text} className="mt-1 text-vtk-warn">
                  {text}
                </p>
              ))}
            </Notice>
          ) : null}

          {newTemplate ? (
            <Section as="h3" title={en ? 'New template' : 'Nieuw sjabloon'}>
              <div className="grid gap-4">
                <Field
                  label={en ? 'Name of the template' : 'Naam van het sjabloon'}
                  hint={
                    templateCount === 0
                      ? en
                        ? 'First pick what belongs in it below.'
                        : 'Kies hieronder eerst wat erin hoort.'
                      : en
                        ? `Saves the ${templateCount} items you selected. Everyone can use it afterwards.`
                        : `Bewaart de ${templateCount} items die je nu koos. Iedereen kan het daarna gebruiken.`
                  }
                >
                  <input
                    type="text"
                    value={newTemplate.name}
                    onChange={(field) => setNewTemplate({ name: field.target.value })}
                    placeholder={en ? 'E.g. Cantus' : 'Bv. Cantus'}
                    className={fieldClass}
                  />
                </Field>
                <FormActions>
                  <ActionButton
                    onClick={saveTemplate}
                    disabled={templatePending || templateCount === 0 || !newTemplate.name.trim()}
                  >
                    {templatePending
                      ? en
                        ? 'Saving...'
                        : 'Bewaren...'
                      : en
                        ? 'Save template'
                        : 'Sjabloon bewaren'}
                  </ActionButton>
                  <ActionButton variant="light" onClick={() => setNewTemplate(null)} disabled={templatePending}>
                    {en ? 'Cancel' : 'Annuleren'}
                  </ActionButton>
                </FormActions>
              </div>
            </Section>
          ) : null}

          {templateNotice ? (
            <Notice
              role="status"
              size="small"
              tone={templateNotice.kind === 'error' ? 'danger' : 'success'}
              icon={templateNotice.kind === 'error' ? 'alert' : 'check'}
            >
              {templateNotice.text}
            </Notice>
          ) : null}

          {/* Waar het vandaan komt (D15), boven de zoekbalk. */}
          <SourceSwitch
            sources={sourceKeys}
            active={activeSource}
            hrefFor={sourceHref}
            onChoose={chooseSource}
            locale={locale}
          />

          <Toolbar>
            <SearchField
              label={t.searchPlaceholder[activeSource].replace(/\.\.\.$/, '')}
              placeholder={t.searchPlaceholder[activeSource]}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <ToolbarGroup>
              <SelectPill
                label={en ? 'Filter by category' : 'Filter op categorie'}
                value={activeCategory}
                onChange={(e) => setActiveCategory(e.target.value)}
              >
                <option value="all">{en ? 'All categories' : 'Alle categorieën'}</option>
                {catalog.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </SelectPill>
              {/* Kaarten of lijst (M7). */}
              <SegButtons
                size="small"
                label={en ? 'View' : 'Weergave'}
                items={[
                  { key: 'cards', label: en ? 'Cards' : 'Kaarten' },
                  { key: 'list', label: en ? 'List' : 'Lijst' },
                ]}
                active={view}
                onChange={chooseView}
              />
            </ToolbarGroup>
          </Toolbar>

          {/* Landing: enkel categorie-tegels; klik een categorie om de materialen te
              zien (drill-down zoals uitleendienst.vlaamsbrabant.be). Zoeken overschrijft
              dit en toont treffers over alle categorieën. */}
          {catalog.length === 0 ? (
            <Empty>{t.emptySource[activeSource]}</Empty>
          ) : !filtersActive ? (
            <section aria-label={en ? 'Categories' : 'Categorieën'}>
              <h3 className="sr-only">{en ? 'Choose a category' : 'Kies een categorie'}</h3>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,230px),1fr))] gap-2.5">
                {catalog.map((category) => (
                  <li key={category.id} className="grid">
                    <button
                      type="button"
                      onClick={() => setActiveCategory(category.id)}
                      className="kit-choice pr-3!"
                    >
                      <Tile>
                        {activeSource === 'theokot' ? (
                          <TheokotDrawing name={category.name} />
                        ) : (
                          <CategoryIcon categoryName={category.name} />
                        )}
                      </Tile>
                      <span className="min-w-0">
                        <span lang={theirLang} className="kit-choice-title hyphens-auto [overflow-wrap:anywhere]">
                          {category.name}
                        </span>
                        <span className="kit-choice-note">
                          {category.items.length} {category.items.length === 1 ? 'item' : 'items'}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <div className="grid min-w-0 gap-[22px]">
              <button
                type="button"
                onClick={clearFilters}
                className="kit-back"
              >
                <LogisticsIcon name={searching ? 'close' : 'back'} className="h-4 w-4" strokeWidth={2} />
                {searching
                  ? en
                    ? 'Clear search'
                    : 'Zoekopdracht wissen'
                  : en
                    ? 'All categories'
                    : 'Alle categorieën'}
              </button>

              {shownCatalog.length === 0 ? (
                <Empty>{en ? 'Nothing matches your search.' : 'Niets gevonden voor je zoekopdracht.'}</Empty>
              ) : null}

              {shownCatalog.map((category) => {
                const cards = category.items.map((item) => {
                  // Elke bron dezelfde kaart (D15); enkel waar het aantal
                  // staat en wat er over de voorraad te zeggen valt, verschilt.
                  if (item.source === 'depot') {
                    const locked = lockedById.get(item.id);
                    return (
                      <CatalogEntryCard
                        key={item.id}
                        entry={item}
                        view={view}
                        quantity={locked ? locked.quantity : (depotQuantities[item.id] ?? 0)}
                        onQuantity={(next) => setDepotQuantity(item.id, next)}
                        locale={locale}
                        categoryName={category.name}
                        charged={charged}
                        locked={Boolean(locked)}
                      />
                    );
                  }
                  const available = availability?.[item.id];
                  return (
                    <CatalogEntryCard
                      key={item.id}
                      entry={item}
                      view={view}
                      quantity={quantities[item.id] ?? 0}
                      onQuantity={(next) => setQuantity(item.id, next)}
                      locale={locale}
                      categoryName={category.name}
                      charged={charged}
                      available={available}
                      alternatives={
                        available === 0
                          ? (item.loods?.alternativeIds ?? [])
                              .map((id) => itemsById.get(id))
                              .filter(
                                (alt): alt is CatalogEntry =>
                                  Boolean(alt) && (availability?.[alt!.id] ?? alt!.loods?.quantity ?? 0) > 0
                              )
                              .map((alt) => ({ id: alt.id, name: alt.name }))
                          : []
                      }
                      onAddAlternative={(id) => setQuantity(id, (quantities[id] ?? 0) + 1)}
                    />
                  );
                });
                return (
                  <Group key={category.id}>
                    <GroupTitle
                      as="h3"
                      title={<span lang={theirLang}>{category.name}</span>}
                      count={category.items.length}
                    />
                    {view === 'list' ? (
                      <Panel>{cards}</Panel>
                    ) : (
                      <ul className="grid gap-3 @[310px]/form:grid-cols-2 @2xl/form:grid-cols-[repeat(auto-fill,minmax(230px,1fr))]">
                        {cards}
                      </ul>
                    )}
                  </Group>
                );
              })}
            </div>
          )}
        </section>

        <SummaryBar
          count={itemCount}
          period={period}
          onOpen={() => openSummary(summaryRef.current)}
          locale={locale}
        />
      </RequestMain>

      <RequestSummary
        ref={summaryRef}
        count={itemCount}
        period={period}
        locale={locale}
        footer={
          <>
            {/* Wat je nodig hebt om te beslissen of je mag indienen, en de knop zelf. De
                waarborg hoort daarbij: dat is het bedrag waar je ja op zegt, en die
                mag niet mee de itemlijst in scrollen. */}
            {showRentPrices || charged ? (
              <dl className="grid gap-1 text-sm">
                {showRentPrices ? (
                  <div className="flex justify-between gap-3">
                    <dt className="text-vtk-muted">{en ? 'Rental price' : 'Huurprijs'}</dt>
                    <dd className="font-semibold text-vtk-ink tabular-nums">{formatEuro(totals.rent)}</dd>
                  </div>
                ) : null}
                {charged ? (
                  <div className="flex justify-between gap-3">
                    <dt className="text-vtk-muted">{en ? 'Deposit' : 'Waarborg'}</dt>
                    <dd className="font-semibold text-vtk-ink tabular-nums">{formatEuro(totals.deposit)}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}
            {/* De betaalnota gaat over waarborg en betalen; zonder allebei zegt
                ze niets meer tegen een post of werkgroep. */}
            {charged ? (
              <p className="text-xs leading-5 text-vtk-muted">
                {paymentNote ??
                  (en
                    ? 'Your deposit is returned when everything comes back in good condition.'
                    : 'De waarborg krijg je terug wanneer alles in orde terugkomt.')}
              </p>
            ) : null}
            {/* Indienen mag, maar niet per ongeluk: wie meer vraagt dan er vrij is,
                zegt hier expliciet dat hij dat weet. Zonder die stap belandt het
                conflict bij Logistiek zonder dat de aanvrager het doorhad. */}
            {conflictLines.length > 0 ? (
              <Notice size="small" title={en ? 'Not everything is free then' : 'Niet alles is vrij in je periode'}>
                <ul>
                  {conflictLines.map((line) => (
                    <li key={line.item.id}>
                      {line.item.name}: {en ? 'you ask' : 'je vraagt er'} {line.quantity},{' '}
                      {en ? 'free' : 'vrij'} {line.free}
                    </li>
                  ))}
                </ul>
                <div className="mt-2">
                  <CheckRow
                    checked={acceptConflicts}
                    onChange={(e) => setAcceptConflicts(e.target.checked)}
                    data-field="conflicts"
                    label={
                      en
                        ? `Send it anyway. ${conflictTeams.theokot ? (conflictTeams.logistiek ? 'Logistics and Theokot' : 'Theokot') : 'Logistics'} will contact me to move the dates or find something else.`
                        : `Toch indienen. ${
                            conflictTeams.theokot
                              ? conflictTeams.logistiek
                                ? 'Logistiek en het Theokot nemen'
                                : 'Het Theokot neemt'
                              : 'Logistiek neemt'
                          } contact op om de datums te verschuiven of iets anders te zoeken.`
                    }
                  />
                </div>
              </Notice>
            ) : null}

            {theokotCart.length > 0 && !onlyTheokot ? (
              <p className="text-xs leading-5 text-vtk-muted">{t.theokotAndMore}</p>
            ) : null}

            <FormError id={errorId}>{error}</FormError>

            {/* Indienen staat dicht (S1). De knop verdwijnt in plaats van
                uitgeschakeld te staan: een grijze knop laat je zoeken naar wat
                je nog moet invullen, terwijl er niets in te vullen valt. */}
            {blocked ?? (
              <Button type="button" size="lg" className="w-full" onClick={submit} disabled={pending}>
                {pending ? submittingLabel : submitLabel}
              </Button>
            )}
            {onCancel ? (
              <Button type="button" variant="ghost" size="lg" className="w-full" onClick={onCancel} disabled={pending}>
                {cancelLabel ?? (en ? 'Cancel' : 'Annuleren')}
              </Button>
            ) : null}
          </>
        }
      >
        {itemCount === 0 ? (
          <Quiet>
            {en ? 'Nothing yet. What you add appears here.' : 'Nog niets. Wat je toevoegt, staat meteen hier.'}
          </Quiet>
        ) : null}
        {loodsCart.length > 0 ? (
          <div>
            {/* Twee groepen zodra er meer dan één bron is (D15): wat uit
                de loods komt en wat Logistiek bij de provincie bestelt. */}
            {showCartGroups ? (
              <h3 className="text-[12.5px] font-semibold text-vtk-muted">{t.cartLoods}</h3>
            ) : null}
            <ul className="divide-y divide-vtk-navy/10">
              {loodsCart.map((item) => (
                <CartLine
                  key={item.id}
                  name={item.name}
                  quantity={quantities[item.id] ?? 0}
                  onRemove={() => setQuantity(item.id, 0)}
                  note={lineNotes[item.id] ?? ''}
                  onNote={(value) => setLineNotes((prev) => ({ ...prev, [item.id]: value }))}
                  locale={locale}
                />
              ))}
            </ul>
          </div>
        ) : null}
        {depotCart.length > 0 || lockedDepotLines.length > 0 ? (
          <div className="grid gap-1">
            <h3 className="text-[12.5px] font-semibold text-vtk-muted">{t.cartDepot}</h3>
            {preselected && depotCart.length === 1 && depotCart[0].itemId === preselected.id ? (
              <p role="status" className="kit-quiet">
                <span lang={en ? 'nl-BE' : undefined}>{t.preselected(preselected.name)}</span>
              </p>
            ) : null}
            <ul className="divide-y divide-vtk-navy/10">
              {lockedDepotLines.map((line) => (
                <CartLine key={line.itemId} name={line.name} quantity={line.quantity} locked locale={locale} theirs />
              ))}
              {depotCart.map((line) => (
                <CartLine
                  key={line.itemId}
                  name={line.name}
                  quantity={line.quantity}
                  onRemove={() => setDepotQuantity(line.itemId, 0)}
                  note={depotLineNotes[line.itemId] ?? ''}
                  onNote={(value) => setDepotLineNotes((prev) => ({ ...prev, [line.itemId]: value }))}
                  warning={line.entry ? null : t.notInCatalogue}
                  locale={locale}
                  theirs
                />
              ))}
            </ul>
            {lockedDepotLines.length > 0 && lockedDepotNote ? (
              <p className="text-xs leading-5 text-vtk-muted">{lockedDepotNote}</p>
            ) : null}
            {/* Drie weken op voorhand voor het depot (D14): een waarschuwing,
                geen blokkade. Dezelfde berekening als "Kort dag" in het beheer. */}
            {depotCart.length > 0 && mode === 'member' ? (
              depotShortDays !== null ? (
                <Notice size="small" icon="clock" role="status">
                  {t.shortNotice(depotShortDays)}
                </Notice>
              ) : !pickupDate ? (
                <p className="text-xs leading-5 text-vtk-muted">{t.leadTime}</p>
              ) : null
            ) : null}
          </div>
        ) : null}
        {theokotCart.length > 0 ? (
          <div className="grid gap-1">
            {showCartGroups ? (
              <h3 className="text-[12.5px] font-semibold text-vtk-muted">{t.cartTheokot}</h3>
            ) : null}
            <ul className="divide-y divide-vtk-navy/10">
              {theokotCart.map((item) => (
                <CartLine
                  key={item.id}
                  name={item.name}
                  quantity={quantities[item.id] ?? 0}
                  onRemove={() => setQuantity(item.id, 0)}
                  note={lineNotes[item.id] ?? ''}
                  onNote={(value) => setLineNotes((prev) => ({ ...prev, [item.id]: value }))}
                  locale={locale}
                />
              ))}
            </ul>
            {showCartGroups && mode === 'member' ? (
              <p className="text-xs leading-5 text-vtk-muted">{onlyTheokot ? t.theokotOnly : t.theokotSeparate}</p>
            ) : null}
          </div>
        ) : null}
        <Field label="Extra info" optional={en ? 'optional' : 'optioneel'}>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder={en ? 'Anything the team should know' : 'Iets dat het team moet weten'}
            className={fieldClass}
          />
        </Field>
      </RequestSummary>
    </RequestColumns>
  );
}
