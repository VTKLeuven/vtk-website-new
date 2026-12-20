'use client';

import { useCallback, useEffect, useId, useMemo, useState, useTransition, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@vtk/ui';
import {
  checkAvailabilityAction,
  createTemplateFromSelectionAction,
  type ActionResult,
} from '@/app/actions/uitleen';
import type { ReservationFormInput } from '@/lib/reservation-form';
import type { RequestTemplate } from '@/lib/uitleen-server';
import { chargesRequester, formatDateTime, formatEuro, parseDateOnly } from '@/lib/uitleen';
import {
  DEFAULT_SOURCE,
  parseCatalogSource,
  type CatalogEntry,
  type CatalogSource,
  type CatalogSourceKey,
} from '@/lib/catalog-entry';
import { depotDaysAhead, depotShortNotice } from '@/lib/depot';
import { DateWithDayPart } from '@/components/day-part-select';
import { EventPicker, type SelectableEvent } from '@/components/event-picker';
import { useFormDraft } from '@/lib/use-form-draft';
import {
  firstMissing,
  focusField,
  type MissingField,
} from '@/lib/required-fields';
import { LastMinuteNotice } from '@/components/last-minute-notice';
import {
  EventRequesterFields,
  type EventReservationValues,
  type RequesterOption,
} from './event-fields';
import { trackReservationSubmitted, trackTemplateLoaded } from '@/lib/analytics-client';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { CatalogEntryCard } from './catalog-entry-card';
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
 * in één "Jouw aanvraag" en één aanvraag terecht.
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
   * bron staat er geen keuze (een externe, het beheer).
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
  const linkedEvent =events?.find((entry) => entry.id === eventLink.eventId) ?? null;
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
        loodsStock: new Map(items.map((item) => [item.id, item.loods?.quantity ?? 0])),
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

  /** Wat er nu gekozen is, als sjabloonlijnen (M5), uit de loods en uit het depot. */
  function selectedLines(): Array<{ itemId: string; quantity: number }> {
    return Object.entries(quantities)
      .filter(([, quantity]) => quantity > 0)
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

  // De loods: sjablonen, beschikbaarheid en conflicten gaan enkel daarover.
  const items = useMemo(
    () => (sources.find((source) => source.key === 'loods')?.categories ?? []).flatMap((category) => category.items),
    [sources]
  );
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
  const loodsCart = items.filter((item) => quantities[item.id]);
  const showCartGroups = multipleSources || lockedDepotLines.length > 0;
  // Kort dag voor het depot (D14): minder dan drie weken tot het afhalen, op de
  // Brusselse kalender.
  const pickupDay = pickupDate ? parseDateOnly(pickupDate) : null;
  const depotShortDays =
    pickupDay && depotShortNotice(pickupDay) ? depotDaysAhead(pickupDay, new Date()) : null;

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

  return (
    <div className="space-y-6">
      {/* Bewust een balk met een keuze en geen automatisch herstel: een formulier
          dat zichzelf invult met iets van vorige week is verwarrender dan een
          leeg formulier. */}
      {draft.found ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-vtk-navy/15 bg-vtk-paper px-4 py-3 text-sm">
          <p className="text-vtk-body">
            <span className="font-semibold text-vtk-ink">
              {en ? 'You had a request in progress' : 'Je had een aanvraag in opbouw'}
            </span>
            {draft.savedAt ? (
              <span className="text-vtk-muted">
                {' '}
                · {en ? 'saved' : 'bewaard'} {formatDateTime(draft.savedAt, locale)}
              </span>
            ) : null}
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={restoreDraft}>
              {en ? 'Continue' : 'Verder werken'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={draft.discard}>
              {en ? 'Discard' : 'Weggooien'}
            </Button>
          </div>
        </div>
      ) : null}

      {/* De keuzelijst met sjablonen, met "nieuw" als laatste optie erin (M5,
          beslissing B2). Bewust geen aparte knop ernaast: wie er een wil maken,
          is dan langs de bestaande gepasseerd waar het antwoord misschien al
          stond. Dat is de hele rem op dertig varianten van "cantus"; rechten
          staan er niet op, iedereen mag er een maken. */}
      {templates.length > 0 || mode === 'member' ? (
        <section className="logistics-template-picker" aria-labelledby="material-template-title">
          <div>
            <p className="logistics-form-kicker">{en ? 'Quick start' : 'Snel starten'}</p>
            <h2 id="material-template-title">
              {en ? 'Use a ready-made equipment list' : 'Gebruik een kant-en-klare materiaallijst'}
            </h2>
            <p>
              {en
                ? 'A template immediately adds its equipment to your request. You can still change every quantity.'
                : 'Een sjabloon voegt het materiaal meteen toe aan je aanvraag. Je kan elk aantal daarna nog aanpassen.'}
            </p>
          </div>
          <label>
            <span>{en ? 'Template' : 'Sjabloon'}</span>
            <select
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
              <option value="">{en ? 'Choose a template...' : 'Kies een sjabloon...'}</option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                  {template.groupName ? ` (${template.groupName})` : ''}
                </option>
              ))}
              <option value="__new__">
                {en
                  ? '+ Save my selection as a new template'
                  : '+ Nieuw sjabloon maken van mijn selectie'}
              </option>
            </select>
          </label>
          {/* Wat het sjabloon deed, meteen hier: wat erbij kwam, in de twee
              groepen van "Jouw aanvraag", en wat niet en waarom. */}
          {appliedTemplate ? (
            <div className="logistics-template-applied" role="status" aria-live="polite">
              <p className="logistics-template-feedback">
                <span aria-hidden>✓</span>
                {templateAddedSomething
                  ? t.templateAdded(appliedTemplate.name, totals.count + depotCount + lockedCount)
                  : t.templateNothingAdded(appliedTemplate.name)}{' '}
                {templateAddedSomething ? (
                  <button
                    type="button"
                    onClick={undoTemplate}
                    className="shrink-0 whitespace-nowrap font-semibold underline underline-offset-2"
                  >
                    {en ? 'Undo' : 'Toch niet'}
                  </button>
                ) : null}
              </p>
              {templateAddedSomething ? (
                <TemplateContents
                  loods={appliedTemplate.addedLines}
                  depot={appliedTemplate.addedDepotLines}
                  locale={locale}
                />
              ) : null}
              {templateNotes.map((text) => (
                <p key={text} className="text-xs leading-5 text-vtk-warn">
                  {text}
                </p>
              ))}
            </div>
          ) : null}

          {newTemplate ? (
            <div className="logistics-template-new">
              <label className="grid gap-1 text-sm">
                <span className="font-medium text-vtk-ink">
                  {en ? 'Name of the template' : 'Naam van het sjabloon'}
                </span>
                <input
                  type="text"
                  value={newTemplate.name}
                  onChange={(field) => setNewTemplate({ name: field.target.value })}
                  placeholder={en ? 'E.g. Cantus' : 'Bv. Cantus'}
                  className="h-10 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink"
                />
                <span className="text-xs text-vtk-muted">
                  {en
                    ? `Saves the ${totals.count + depotCount} items you selected. Everyone can use it afterwards.`
                    : `Bewaart de ${totals.count + depotCount} items die je nu koos. Iedereen kan het daarna gebruiken.`}
                </span>
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={saveTemplate}
                  disabled={templatePending || totals.count + depotCount === 0 || !newTemplate.name.trim()}
                >
                  {templatePending
                    ? en
                      ? 'Saving...'
                      : 'Bewaren...'
                    : en
                      ? 'Save template'
                      : 'Sjabloon bewaren'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setNewTemplate(null)}
                  disabled={templatePending}
                >
                  {en ? 'Cancel' : 'Annuleren'}
                </Button>
              </div>
            </div>
          ) : null}

          {templateNotice ? (
            <p
              role="status"
              aria-live="polite"
              className={`logistics-template-note ${
                templateNotice.kind === 'error' ? 'is-error' : ''
              }`}
            >
              {templateNotice.text}
            </p>
          ) : null}
        </section>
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
      />

      {/* Enkel bij een nieuwe aanvraag: een bestaande koppel je vanuit het beheer,
          waar je ziet wat er al onder het evenement hangt. */}
      {events ? (
        <EventPicker
          events={events}
          eventId={eventLink.eventId}
          createEvent={eventLink.createEvent}
          onChange={chooseEvent}
          locale={locale}
          newEventName={event.eventName}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          {/* Waar het vandaan komt (D15), boven de zoekbalk. */}
          <SourceSwitch
            sources={sourceKeys}
            active={activeSource}
            hrefFor={sourceHref}
            onChoose={chooseSource}
            locale={locale}
          />

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchPlaceholder[activeSource]}
              aria-label={t.searchPlaceholder[activeSource].replace(/\.\.\.$/, '')}
              className="h-10 min-w-[200px] flex-1 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink"
            />
            <select
              value={activeCategory}
              onChange={(e) => setActiveCategory(e.target.value)}
              aria-label={en ? 'Filter by category' : 'Filter op categorie'}
              className="h-10 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink"
            >
              <option value="all">{en ? 'All categories' : 'Alle categorieën'}</option>
              {catalog.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            {filtersActive ? (
              <button
                type="button"
                onClick={clearFilters}
                className="h-10 rounded-lg border border-vtk-navy/15 px-3 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40"
              >
                {en ? 'Clear filters' : 'Filters wissen'}
              </button>
            ) : null}
            {/* Kaarten of lijst (M7). */}
            <div className="ml-auto flex h-10 items-center gap-1 rounded-lg border border-vtk-navy/15 p-1">
              {(
                [
                  ['cards', en ? 'Cards' : 'Kaarten'],
                  ['list', en ? 'List' : 'Lijst'],
                ] as Array<['cards' | 'list', string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => chooseView(value)}
                  aria-pressed={view === value}
                  className={`h-8 rounded-md px-2.5 text-sm font-medium transition ${
                    view === value ? 'bg-vtk-navy text-vtk-on-emphasis' : 'text-vtk-ink hover:bg-vtk-navy/5'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Landing: enkel categorie-tegels; klik een categorie om de materialen te
              zien (drill-down zoals uitleendienst.vlaamsbrabant.be). Zoeken overschrijft
              dit en toont treffers over alle categorieën. */}
          {catalog.length === 0 ? (
            <p className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6 text-sm text-vtk-body">
              {t.emptySource[activeSource]}
            </p>
          ) : !search.trim() && activeCategory === 'all' ? (
            <section aria-label={en ? 'Categories' : 'Categorieën'}>
              <h2 className="mb-3 text-lg font-semibold text-vtk-ink">{en ? 'Choose a category' : 'Kies een categorie'}</h2>
              <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3">
                {catalog.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => setActiveCategory(category.id)}
                    className="rounded-[14px] border border-vtk-navy/10 bg-vtk-surface p-3 text-left transition hover:border-vtk-navy/35 sm:p-4"
                  >
                    <span
                      lang={activeSource === 'depot' && en ? 'nl-BE' : undefined}
                      className="block text-sm font-semibold text-vtk-ink"
                    >
                      {category.name}
                    </span>
                    <span className="mt-0.5 block text-xs text-vtk-muted">{category.items.length} {en ? 'items' : 'items'}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : (
            <>
              {!search.trim() ? (
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-vtk-navy"
                >
                  ← {en ? 'All categories' : 'Alle categorieën'}
                </button>
              ) : null}

          {shownCatalog.length === 0 ? (
            <p className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6 text-sm text-vtk-muted">
              {en ? 'Nothing matches your search.' : 'Niets gevonden voor je zoekopdracht.'}
            </p>
          ) : null}

          {/* @container: het aantal kolommen volgt de breedte van dít blok, niet
              van het venster. Datzelfde formulier wordt ook in de smallere
              beheerkolom gerenderd, en daar liep de +-knop uit de kaart omdat
              sm:/xl: naar het venster keken. */}
          {shownCatalog.map((category) => (
            <section
              key={category.id}
              className="@container rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6"
            >
              <h2
                lang={activeSource === 'depot' && en ? 'nl-BE' : undefined}
                className="text-lg font-semibold tracking-tight text-vtk-ink"
              >
                {category.name}
              </h2>
              <ul
                className={
                  view === 'list'
                    ? 'mt-4 divide-y divide-vtk-navy/10'
                    : 'mt-4 grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-3'
                }
              >
                {category.items.map((item) => {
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
                        showSource={multipleSources}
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
                      showSource={multipleSources}
                    />
                  );
                })}
              </ul>
            </section>
          ))}
            </>
          )}
        </div>

        {/* Het paneel past binnen het scherm en scrollt vanbinnen, met de knoppen
            vast onderaan. `lg:sticky` alleen volstond niet: bij een aanvraag met
            veel verschillende items wordt het paneel zelf hoger dan het venster,
            en dan plakt de bovenkant vast terwijl "Wijzigingen opslaan" onder de
            onderrand blijft hangen. Je moest dan de hele catalogus doorscrollen
            om bij je eigen opslaanknop te raken. */}
        <aside
          className="h-fit rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6 lg:sticky lg:top-6 lg:flex lg:max-h-[calc(100vh-3rem)] lg:flex-col lg:overflow-hidden"
          data-field="items"
          tabIndex={-1}
        >
          <h2 className="text-lg font-semibold tracking-tight text-vtk-ink lg:shrink-0">
            {en ? 'Your request' : 'Jouw aanvraag'}
          </h2>

          {/* Het middenstuk scrollt. `min-h-0` hoort erbij: zonder dat weigert een
              flex-item kleiner te worden dan zijn inhoud en scrollt hier niets. */}
          <div className="lg:-mr-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-3">
            <div className="mt-4 grid gap-3">
              {/* Dagdeel naast de datum: "dinsdagnamiddag" stond tot nu toe in een
                  mail. Het is een afspraak tussen mensen, geen boekingseenheid; de
                  voorraad blijft op hele dagen rekenen. */}
              <DateWithDayPart
                label={en ? 'Collect on' : 'Afhalen op'}
                date={pickupDate}
                onDateChange={setPickupDate}
                dayPart={pickupPart}
                onDayPartChange={setPickupPart}
                dayPartLabel={en ? 'Part of day for collecting' : 'Dagdeel afhalen'}
                locale={locale}
                dataField="pickupDate"
                invalid={missing?.name === 'pickupDate'}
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
                invalid={missing?.name === 'returnDate'}
                required
                errorId={errorId}
              />
              {/* Last minute gaat over de loods; enkel depot zegt "kort dag". */}
              {lastMinuteDays !== undefined && !(loodsCart.length === 0 && depotCart.length > 0) ? (
                <LastMinuteNotice pickupDate={pickupDate} days={lastMinuteDays} locale={locale} />
              ) : null}
              {/* Drie weken op voorhand voor het depot (D14): een waarschuwing,
                  geen blokkade, bij de datum waar ze over gaat. Dezelfde
                  berekening als "Kort dag" in het beheer. */}
              {depotCart.length > 0 && mode === 'member' ? (
                depotShortDays !== null ? (
                  <p
                    role="status"
                    className="rounded-lg border border-vtk-yellow bg-vtk-yellow/20 px-3 py-2 text-xs leading-5 text-vtk-ink"
                  >
                    {t.shortNotice(depotShortDays)}
                  </p>
                ) : !pickupDate ? (
                  <p className="text-xs leading-5 text-vtk-muted">{t.leadTime}</p>
                ) : null
              ) : null}
              <label className="grid gap-1 text-sm">
                <span className="font-medium text-vtk-ink">{en ? 'Extra info (optional)' : 'Extra info (optioneel)'}</span>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  placeholder={en ? 'Anything the team should know' : 'Iets dat het team moet weten'}
                  className="rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 py-2 text-vtk-ink"
                />
              </label>
            </div>

            {/* Eigen scroll, maar enkel op een smal scherm: daar staat het paneel
                onder de catalogus en scrollt de pagina zelf. Op een breed scherm
                scrollt het paneel al, en twee scrollers in elkaar maken het
                slepen van deze lijst een gokspel. */}
            <div className="mt-5 max-h-64 space-y-4 overflow-y-auto border-t border-vtk-navy/10 pt-4 text-sm lg:max-h-none lg:overflow-visible">
              {loodsCart.length > 0 ? (
                <div>
                  {/* Twee groepen zodra er meer dan één bron is (D15): wat uit
                      de loods komt en wat Logistiek bij de provincie bestelt. */}
                  {showCartGroups ? (
                    <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-vtk-muted">{t.cartLoods}</h3>
                  ) : null}
                  <ul className="space-y-2">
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
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-vtk-muted">{t.cartDepot}</h3>
                  {preselected && depotCart.length === 1 && depotCart[0].itemId === preselected.id ? (
                    <p role="status" className="mb-1.5 text-xs text-vtk-muted">
                      <span lang={en ? 'nl-BE' : undefined}>{t.preselected(preselected.name)}</span>
                    </p>
                  ) : null}
                  <ul className="space-y-2">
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
                    <p className="mt-1.5 text-xs leading-5 text-vtk-muted">{lockedDepotNote}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* Vast onderaan: wat je nodig hebt om te beslissen of je mag indienen,
              en de knop zelf. De waarborg hoort daarbij: dat is het bedrag waar je
              ja op zegt, en die mag niet mee de itemlijst in scrollen. */}
          <div className="pt-3 lg:shrink-0 lg:border-t lg:border-vtk-navy/10">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-vtk-muted">Items</dt>
                <dd className="font-medium text-vtk-ink">{totals.count + depotCount + lockedCount}</dd>
              </div>
              {showRentPrices ? (
                <div className="flex justify-between">
                  <dt className="text-vtk-muted">{en ? 'Rental price' : 'Huurprijs'}</dt>
                  <dd className="font-medium text-vtk-ink">{formatEuro(totals.rent)}</dd>
                </div>
              ) : null}
              {charged ? (
                <div className="flex justify-between">
                  <dt className="text-vtk-muted">{en ? 'Deposit' : 'Waarborg'}</dt>
                  <dd className="font-medium text-vtk-ink">{formatEuro(totals.deposit)}</dd>
                </div>
              ) : null}
            </dl>
            {/* De betaalnota gaat over waarborg en betalen; zonder allebei zegt
                ze niets meer tegen een post of werkgroep. */}
            {charged ? (
              <p className="mt-2 text-xs leading-5 text-vtk-muted">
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
              <div className="mt-4 rounded-lg border border-vtk-warn-line bg-vtk-warn-soft px-3 py-2.5 text-sm text-vtk-warn">
                <p className="font-semibold">
                  {en ? 'Not everything is free then' : 'Niet alles is vrij in je periode'}
                </p>
                <ul className="mt-1 space-y-0.5">
                  {conflictLines.map((line) => (
                    <li key={line.item.id}>
                      {line.item.name}: {en ? 'you ask' : 'je vraagt er'} {line.quantity},{' '}
                      {en ? 'free' : 'vrij'} {line.free}
                    </li>
                  ))}
                </ul>
                <label className="mt-2 flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={acceptConflicts}
                    onChange={(e) => setAcceptConflicts(e.target.checked)}
                    data-field="conflicts"
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>
                    {en
                      ? 'Send it anyway. Logistics will contact me to move the dates or find something else.'
                      : 'Toch indienen. Logistiek neemt contact op om de datums te verschuiven of iets anders te zoeken.'}
                  </span>
                </label>
              </div>
            ) : null}

            {error ? (
              <p id={errorId} role="alert" className="mt-4 rounded-lg border border-vtk-danger-line bg-vtk-danger-soft px-3 py-2 text-sm text-vtk-danger">
                {error}
              </p>
            ) : null}

            {/* Indienen staat dicht (S1). De knop verdwijnt in plaats van
                uitgeschakeld te staan: een grijze knop laat je zoeken naar wat
                je nog moet invullen, terwijl er niets in te vullen valt. */}
            {blocked ? (
              <div className="mt-5">{blocked}</div>
            ) : (
              <Button
                type="button"
                size="lg"
                className="mt-5 w-full"
                onClick={submit}
                disabled={pending}
              >
                {pending ? submittingLabel : submitLabel}
              </Button>
            )}
            {onCancel ? (
              <Button
                type="button"
                variant="ghost"
                size="lg"
                className="mt-2 w-full"
                onClick={onCancel}
                disabled={pending}
              >
                {cancelLabel ?? (en ? 'Cancel' : 'Annuleren')}
              </Button>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}

/**
 * Eén lijn in "Jouw aanvraag": naam en aantal, weghalen, en een opmerking bij
 * dít item. "Liefst de zwarte" hoort bij het item en niet onderaan bij de
 * algemene info, waar het team het pas vindt als het al iets anders klaarzette.
 * Een lijn die vastligt (al besteld bij de provincie), heeft geen knoppen.
 */
function CartLine({
  name,
  quantity,
  onRemove,
  note,
  onNote,
  locked = false,
  warning,
  locale,
  theirs = false,
}: {
  name: string;
  quantity: number;
  onRemove?: () => void;
  note?: string;
  onNote?: (value: string) => void;
  locked?: boolean;
  /** Iets wat niet klopt aan deze lijn, in woorden. */
  warning?: string | null;
  locale: 'nl' | 'en';
  /** Een naam uit de catalogus van de provincie, Nederlandstalig. */
  theirs?: boolean;
}) {
  const en = locale === 'en';
  const lang = theirs && en ? 'nl-BE' : undefined;
  return (
    <li>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-vtk-muted">
          <span lang={lang}>{name}</span> × {quantity}
        </span>
        {locked ? (
          <span className="shrink-0 text-xs font-semibold text-vtk-muted">
            {catalogCopy[locale].lockedLabel}
          </span>
        ) : onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`${en ? 'Remove' : 'Verwijderen'}: ${name}`}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-base font-semibold text-vtk-danger transition hover:bg-vtk-danger-soft hover:text-vtk-danger"
          >
            ×
          </button>
        ) : null}
      </div>
      {warning ? <p className="text-xs text-vtk-warn">{warning}</p> : null}
      {!locked && onNote ? (
        <input
          type="text"
          value={note ?? ''}
          onChange={(e) => onNote(e.target.value)}
          placeholder={en ? 'Note (optional)' : 'Opmerking (optioneel)'}
          aria-label={`${en ? 'Note' : 'Opmerking'}: ${name}`}
          className="mt-0.5 h-8 w-full rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-xs text-vtk-ink"
        />
      ) : null}
    </li>
  );
}
