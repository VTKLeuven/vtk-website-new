'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from 'react';
import Link from '@vtk/ui/link';
import { useRouter } from 'next/navigation';
import { InfoTip } from '@vtk/ui/info-tip';
import { ActionButton, AdminHead, BackLink, Field, Notice, Quiet, Stack, fieldClass } from '@/components/kit';
import { addScannedStockAction } from '@/app/actions/beheer/flesserke-scan';
import { SaveForm } from '@/components/ui/save-form';
import { newProductFromName, type NewLeftoverProduct } from '@/lib/collectengo/leftover';
import { gtinCheckDigitValid, normalizeBarcode } from '@/lib/flesserke-barcode';
import {
  burstAdd,
  burstScan,
  formatExpiryShort,
  parseExpiryDigits,
  parseScanQuantity,
  scanStep,
  type KeyBurst,
} from '@/lib/flesserke-scan-entry';
import {
  OrderProducts,
  TargetPicker,
  itemLabel,
  targetLabel,
  type OrderLineView,
  type ScanItemView,
  type ScanTarget,
} from './order-products';
import { ExpiryField, QuantityStepper } from './scan-fields';
import { useBarcodeCamera } from './use-camera';

export type ScannerOrder = {
  id: string;
  reservationNumber: string;
  lines: OrderLineView[];
};

export type ScannerOrderOption = { id: string; label: string };

const SCAN_ERRORS = {
  CODE_INVALID: 'Dit is geen streepjescode. Scan opnieuw, of tik de cijfers onder de streepjes in.',
  QUANTITY_INVALID: 'Het aantal moet een geheel getal van minstens 1 zijn.',
  DATE_REQUIRED: 'Vul de vervaldatum in, of kies "Vervalt niet".',
  DATE_INVALID: 'De vervaldatum is ongeldig. Typ dag, maand en jaar, bv. 150327.',
  CODE_TAKEN: 'Deze code is intussen aan een ander product gekoppeld. Scan ze opnieuw.',
  ITEM_INACTIVE: 'Het product van deze code staat uit de lijst. Zet het eerst terug in Flesserke.',
  NOT_FOUND: 'Dit product bestaat niet meer; kies een ander.',
  NAME_REQUIRED: 'Geef het nieuwe product een naam.',
  ORDER_NOT_FOUND: 'Deze Collect&Go-bestelling bestaat niet meer. Kies een andere, of scan zonder bestelling.',
  LINE_NOT_FOUND: 'De bestelling is intussen bijgewerkt door een nieuwe mail. Herlaad de pagina en kies het product opnieuw.',
};

const EMPTY_PRODUCT: NewLeftoverProduct = { name: '', brand: '', contentAmount: '', contentUnit: '' };

/** Wat er open staat na een scan: één code, met wat er al ingevuld is. */
type Card = {
  code: string;
  /** Telt op bij elke nieuwe kaart: een vers formulier en een nieuwe focus. */
  nonce: number;
  source: 'keyboard' | 'camera';
  quantity: string;
  expiryDigits: string;
  noExpiry: boolean;
  /** Het product uit de bestelling waarlangs de code gekoppeld wordt. */
  lineId: string | null;
  /** Waar een onbekende code aan gekoppeld wordt. */
  target: ScanTarget | null;
  /** Staat het zoeken of het nieuwe product open? */
  picker: 'search' | 'new' | null;
  query: string;
};

/** Een regel in "Toegevoegd in deze sessie". */
type Added = { id: number; label: string; quantity: number; expiry: string | null; linked: boolean };

type FocusTarget = 'scan' | 'expiry' | 'search';

/** Vandaag in Brussel, als `YYYY-MM-DD`. */
function brusselsToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());
}

/** Is er al iets ingevuld dat een andere scan niet stil mag weggooien? */
function cardTouched(card: Card): boolean {
  return (
    card.quantity !== '1' ||
    card.expiryDigits !== '' ||
    card.noExpiry ||
    card.lineId !== null ||
    card.target !== null ||
    card.query !== ''
  );
}

type TextField = HTMLInputElement | HTMLTextAreaElement;
const TEXT_INPUTS = new Set(['text', 'search', 'number', 'tel', 'email', 'url', '']);

function typingField(target: EventTarget | null): TextField | null {
  if (target instanceof HTMLTextAreaElement) return target;
  if (target instanceof HTMLInputElement && TEXT_INPUTS.has(target.type)) return target;
  return null;
}

/**
 * Zet een veld terug op wat er stond voor een scanner erin tikte. Via de
 * native setter en een `input`-event, zodat React de wijziging ziet zoals bij
 * typen.
 */
function restoreField(field: TextField, value: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set;
  setter?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

function finePointer(): boolean {
  return typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia('(pointer: fine)').matches;
}

/**
 * De scanner (M2, M31). Eén veld met de focus erop: een USB- of
 * bluetoothscanner typt de code en een Enter, net als wie ze met de hand
 * intikt. De camera is een extra (`use-camera.ts`) en blijft lopen.
 *
 * Snel genoeg om twintig blikjes na een evenement weg te zetten:
 * - dezelfde code nog eens scannen telt er één bij, ook met de camera, en ook
 *   wanneer de scanner in het datumveld tikt (`burstScan` herkent dat aan het
 *   tempo en zet het veld terug);
 * - de vervaldatum is zes cijfers, met "Zelfde als vorige" en "Vervalt niet";
 * - Enter voegt toe, en daarna staat alles klaar voor de volgende scan.
 *
 * Met een Collect&Go-bestelling erbij (`?bestelling=`) kies je bij een onbekende
 * code uit de producten van die bestelling in plaats van uit de hele catalogus.
 */
export function FlesserkeScanner({
  items,
  barcodes,
  orders,
  order,
}: {
  items: ScanItemView[];
  barcodes: Record<string, string>;
  orders: ScannerOrderOption[];
  order: ScannerOrder | null;
}) {
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const [known, setKnown] = useState<Record<string, string>>(barcodes);
  const [entry, setEntry] = useState('');
  const [entryError, setEntryError] = useState<string | null>(null);
  const [card, setCardState] = useState<Card | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [lastExpiry, setLastExpiry] = useState<string | null>(null);
  const [added, setAdded] = useState<Added[]>([]);
  const [announce, setAnnounce] = useState('');
  const [bumped, setBumped] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{ target: FocusTarget; n: number } | null>(null);

  const scanInput = useRef<HTMLInputElement>(null);
  const expiryInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const cardSection = useRef<HTMLElement>(null);
  const cardRef = useRef<Card | null>(null);
  const nonce = useRef(0);
  const bumpTimer = useRef(0);

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const knownItem = card && known[card.code] ? (byId.get(known[card.code]) ?? null) : null;
  const checkDigit = card ? gtinCheckDigitValid(card.code) : null;
  const today = brusselsToday();

  /** Alle wijzigingen aan de kaart gaan hierlangs: twee scans vlak na elkaar zien elk de vorige. */
  const setCard = useCallback((next: Card | null | ((current: Card | null) => Card | null)) => {
    const value = typeof next === 'function' ? next(cardRef.current) : next;
    cardRef.current = value;
    setCardState(value);
  }, []);
  const patchCard = useCallback(
    (patch: Partial<Card>) => setCard((current) => (current ? { ...current, ...patch } : current)),
    [setCard]
  );

  const requestFocus = useCallback((target: FocusTarget) => {
    setFocusRequest((previous) => ({ target, n: (previous?.n ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    if (!focusRequest) return;
    const element =
      focusRequest.target === 'expiry'
        ? expiryInput.current
        : focusRequest.target === 'search'
          ? searchInput.current
          : scanInput.current;
    element?.focus();
  }, [focusRequest]);

  // Op een telefoon staat de kaart onder het scanveld (en onder de camera): breng
  // ze in beeld, zo weinig mogelijk, zodat de camera erboven zichtbaar blijft.
  const openNonce = card?.nonce ?? null;
  useEffect(() => {
    if (openNonce === null || !window.matchMedia?.('(max-width: 1023px)').matches) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    cardSection.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, [openNonce]);

  // Na het opslaan herlaadt de server de codes (ook die van een net aangemaakt
  // product); wat hier al lokaal gekoppeld werd, blijft staan.
  useEffect(() => {
    setKnown((map) => ({ ...barcodes, ...map }));
  }, [barcodes]);

  // Een andere bestelling gekozen: een product van de vorige bestaat niet meer.
  const orderLineIds = useMemo(() => new Set(order?.lines.map((line) => line.id) ?? []), [order]);
  useEffect(() => {
    const current = cardRef.current;
    if (current?.lineId && !orderLineIds.has(current.lineId)) {
      setCard({ ...current, lineId: null, target: null, picker: order ? null : 'search' });
    }
  }, [orderLineIds, order, setCard]);

  const openCode = useCallback(
    (code: string, source: Card['source']) => {
      nonce.current += 1;
      const isKnown = Boolean(known[code] && byId.has(known[code]));
      setCard({
        code,
        nonce: nonce.current,
        source,
        quantity: '1',
        expiryDigits: '',
        noExpiry: false,
        lineId: null,
        target: null,
        picker: isKnown || order ? null : 'search',
        query: '',
      });
      setBlocked(null);
      setAnnounce(isKnown ? `${itemLabel(byId.get(known[code])!)} gescand.` : `Onbekende code ${code}.`);
      // Met de camera niets in focus: een toetsenbord dat opengaat, dekt het beeld toe.
      if (source === 'camera') return;
      if (isKnown) requestFocus('expiry');
      else if (order) requestFocus('scan');
      else requestFocus('search');
    },
    [byId, known, order, requestFocus, setCard]
  );

  /** Elke code, uit het scanveld, uit een ander veld of uit de camera. */
  const onCode = useCallback(
    (raw: string, source: Card['source']) => {
      const code = normalizeBarcode(raw);
      if (!code) {
        setEntryError(SCAN_ERRORS.CODE_INVALID);
        return;
      }
      setEntryError(null);
      setEntry('');
      const current = cardRef.current;
      const step = scanStep(
        current
          ? { code: current.code, quantity: parseScanQuantity(current.quantity) ?? 1, touched: cardTouched(current) }
          : null,
        code
      );
      if (step.kind === 'increment') {
        patchCard({ quantity: String(step.quantity) });
        setAnnounce(`Nog een gescand: ${step.quantity} stuks.`);
        setBumped(true);
        window.clearTimeout(bumpTimer.current);
        bumpTimer.current = window.setTimeout(() => setBumped(false), 700);
        return;
      }
      if (step.kind === 'blocked') {
        setBlocked(code);
        setAnnounce(`Andere code gescand: ${code}. Voeg eerst dit product toe, of annuleer het.`);
        return;
      }
      openCode(code, source);
    },
    [openCode, patchCard]
  );

  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  const camera = useBarcodeCamera(useCallback((code: string) => onCodeRef.current(code, 'camera'), []));

  // Een scanner die tikt terwijl de focus in een ander veld staat (het datumveld,
  // het aantal, het zoekveld) of op een knop: herkennen aan het tempo, het veld
  // terugzetten en de code behandelen alsof ze in het scanveld kwam.
  useEffect(() => {
    let burst: KeyBurst | null = null;
    let origin: { field: TextField; value: string } | null = null;
    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing) return;
      if (event.target === scanInput.current) {
        burst = null;
        origin = null;
        return;
      }
      if (event.key === 'Enter') {
        const code = burstScan(burst, event.timeStamp);
        const from = origin;
        burst = null;
        origin = null;
        if (!code) return;
        event.preventDefault();
        event.stopPropagation();
        if (from) restoreField(from.field, from.value);
        onCodeRef.current(code, 'keyboard');
        return;
      }
      if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
        burst = null;
        origin = null;
        return;
      }
      const next = burstAdd(burst, event.key, event.timeStamp);
      if (next.chars.length === 1) {
        // Het eerste teken van een mogelijke scan: onthoud wat er in het veld stond.
        const field = typingField(event.target);
        origin = field ? { field, value: field.value } : null;
      }
      burst = next;
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  useEffect(() => () => window.clearTimeout(bumpTimer.current), []);

  function onScan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onCode(entry, 'keyboard');
  }

  function cancel() {
    setCard(null);
    setBlocked(null);
    if (camera.camera !== 'on') requestFocus('scan');
  }

  function chooseOrder(id: string) {
    startNavigation(() => {
      router.replace(id ? `/beheer/flesserke/scannen?bestelling=${encodeURIComponent(id)}` : '/beheer/flesserke/scannen', {
        scroll: false,
      });
    });
  }

  function chooseLine(line: OrderLineView) {
    const target: ScanTarget =
      line.target.kind === 'new' ? { ...line.target } : { kind: 'existing', itemId: line.target.itemId };
    patchCard({ lineId: line.id, target, picker: target.kind === 'new' ? 'new' : null, query: '' });
    if (finePointer() && cardRef.current?.source !== 'camera') requestFocus('expiry');
  }

  function openPicker(mode: 'search' | 'new', keepLine: boolean) {
    const current = cardRef.current;
    if (!current) return;
    const line = keepLine ? order?.lines.find((candidate) => candidate.id === current.lineId) : undefined;
    const prefill = line ? newProductFromName(line.productName) : EMPTY_PRODUCT;
    patchCard({
      lineId: keepLine ? current.lineId : null,
      picker: mode,
      target: mode === 'new' ? { kind: 'new', ...(current.target?.kind === 'new' ? current.target : prefill) } : null,
      query: '',
    });
    if (mode === 'search') requestFocus('search');
  }

  function onAdded() {
    const done = cardRef.current;
    if (done) {
      const doneKnown = known[done.code] ? byId.get(known[done.code]) : undefined;
      const parsed = parseExpiryDigits(done.expiryDigits, today);
      const expiry = done.noExpiry || parsed.status !== 'valid' ? null : parsed.iso;
      const label = doneKnown ? itemLabel(doneKnown) : done.target ? targetLabel(done.target, byId) : done.code;
      setAdded((list) =>
        [
          {
            id: done.nonce,
            label,
            quantity: parseScanQuantity(done.quantity) ?? 1,
            expiry,
            linked: !doneKnown,
          },
          ...list,
        ].slice(0, 30)
      );
      if (expiry) setLastExpiry(expiry);
      const linkedItem = !doneKnown && done.target?.kind === 'existing' ? done.target.itemId : null;
      if (linkedItem) setKnown((map) => ({ ...map, [done.code]: linkedItem }));
    }
    setBlocked(null);
    setCard(null);
    if (camera.camera === 'on') {
      // Klaar voor het volgende blik voor de camera, zonder toetsenbord ervoor.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    } else {
      requestFocus('scan');
    }
  }

  const cameraMessage =
    camera.camera === 'denied'
      ? 'Geen toegang tot de camera. Sta de camera toe in je browser, of gebruik een scanner of tik de code in.'
      : camera.camera === 'missing'
        ? 'Geen camera gevonden. Gebruik een scanner of tik de code in.'
        : camera.camera === 'failed'
          ? 'De camera starten lukte niet. Gebruik een scanner of tik de code in.'
          : null;

  const ready = Boolean(card && (knownItem || card.target));
  const chosenLine = card?.lineId ? order?.lines.find((line) => line.id === card.lineId) : undefined;

  return (
    <Stack>
      <AdminHead
        back={<BackLink href="/beheer/flesserke">Flesserke</BackLink>}
        title="Voorraad scannen"
        note="Scan een product, of tik de cijfers onder de streepjes in en druk op Enter."
        info={
          <InfoTip label="Hoe scannen werkt">
            <p>Een USB- of bluetoothscanner typt de code vanzelf in het veld en drukt op Enter. De camera kan ook.</p>
            <p>Dezelfde code nog eens scannen telt er één bij.</p>
            <p>Een code die we nog niet kennen, koppel je één keer aan een product; de volgende scan herkent ze.</p>
          </InfoTip>
        }
      />

      <div className="grid gap-[22px] lg:grid-cols-[minmax(20rem,2fr)_minmax(0,3fr)] lg:items-start">
        <div className="contents lg:grid lg:gap-[22px]">
          <section className="kit-card order-1">
            <Field
              label="Overschot van een Collect&Go-bestelling"
              hint={
                <span id="scan-order-hint">
                  {navigating ? (
                    'Bestelling laden...'
                  ) : order ? (
                    <>
                      Een onbekende code koppel je aan een van de {order.lines.length} producten van bestelling{' '}
                      {order.reservationNumber}.{' '}
                      <Link
                        href={`/beheer/collectengo/${order.id}`}
                        className="font-medium text-vtk-ink underline underline-offset-2"
                      >
                        Bestelling bekijken
                      </Link>
                    </>
                  ) : orders.length > 0 ? (
                    'Kies de bestelling van het evenement: dan staan haar producten klaar bij een onbekende code.'
                  ) : (
                    'Er is geen Collect&Go-bestelling van de laatste 60 dagen.'
                  )}
                </span>
              }
            >
              <select
                value={order?.id ?? ''}
                onChange={(event) => chooseOrder(event.target.value)}
                aria-describedby="scan-order-hint"
                className={fieldClass}
              >
                <option value="">Geen: kies uit de hele catalogus</option>
                {orders.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>

            <form onSubmit={onScan} className="mt-4 flex flex-wrap items-end gap-3">
              <div className="w-full sm:w-auto sm:min-w-56 sm:flex-1">
                <Field label="Streepjescode">
                  <input
                    ref={scanInput}
                    autoFocus
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    spellCheck={false}
                    value={entry}
                    onChange={(e) => setEntry(e.target.value)}
                    aria-invalid={entryError ? true : undefined}
                    aria-describedby={entryError ? 'scan-error' : undefined}
                    className={`${fieldClass} !text-base tabular-nums tracking-wide`}
                  />
                </Field>
              </div>
              <span className="flex min-h-11 flex-wrap items-center gap-2">
                <ActionButton type="submit" icon="search">
                  Zoeken
                </ActionButton>
                {camera.supported ? (
                  camera.camera === 'on' || camera.camera === 'starting' ? (
                    <ActionButton variant="light" icon="close" onClick={camera.stop}>
                      Camera stoppen
                    </ActionButton>
                  ) : (
                    <ActionButton variant="light" icon="scan" onClick={() => void camera.start()}>
                      Camera gebruiken
                    </ActionButton>
                  )
                ) : null}
              </span>
            </form>
            {entryError ? (
              <p id="scan-error" role="alert" className="mt-3 text-sm font-medium text-vtk-danger">
                {entryError}
              </p>
            ) : null}
            {cameraMessage ? (
              <p role="alert" className="mt-3 text-sm font-medium text-vtk-danger">
                {cameraMessage}
              </p>
            ) : null}
            {/* Altijd in de pagina: een live region die pas verschijnt, leest een screenreader niet altijd voor. */}
            <p role="status" className="mt-3 text-sm text-vtk-muted empty:hidden">
              {camera.camera === 'starting'
                ? 'Wacht op toegang tot de camera. Vraagt je browser het, sta het dan toe.'
                : camera.camera === 'on'
                  ? 'De camera loopt. Houd de streepjescodes een voor een in beeld; hetzelfde product nog eens telt er één bij.'
                  : ''}
            </p>
            <p role="status" className="sr-only">
              {announce}
            </p>
            {camera.camera === 'on' || camera.camera === 'starting' ? (
              <video
                ref={camera.video}
                muted
                playsInline
                aria-label="Camerabeeld om een streepjescode te scannen"
                className="mt-4 aspect-video w-full max-w-md rounded-[14px] bg-vtk-paper object-cover"
              />
            ) : null}
          </section>

          {added.length > 0 ? (
            <section aria-labelledby="scan-added-title" className="kit-card order-3">
              <h3 id="scan-added-title" className="kit-card-title">
                Toegevoegd in deze sessie ({added.length})
              </h3>
              <ol className="mt-2 divide-y divide-vtk-navy/10">
                {added.map((row) => (
                  <li key={row.id} className="grid gap-x-4 gap-y-0.5 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
                    <span className="min-w-0 text-vtk-ink">
                      <span className="font-semibold tabular-nums">{row.quantity} ×</span> {row.label}
                      {row.linked ? <span className="ml-2 text-xs text-vtk-muted">nieuwe code</span> : null}
                    </span>
                    <span className="tabular-nums text-vtk-muted">
                      {row.expiry ? `vervalt ${formatExpiryShort(row.expiry)}` : 'vervalt niet'}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>

        <div className="order-2 grid gap-[22px]">
          {card ? (
            <section ref={cardSection} aria-labelledby="scan-card-title" className="kit-card scroll-mt-24 scroll-mb-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h3 id="scan-card-title" className="kit-card-title">
                  {knownItem ? itemLabel(knownItem) : 'Onbekende code'}
                </h3>
                <span className="text-sm tabular-nums text-vtk-muted">Code {card.code}</span>
              </div>
              {checkDigit === false ? (
                <div className="mt-3">
                  <Notice size="small">Het controlecijfer van deze code klopt niet. Is ze goed ingetikt?</Notice>
                </div>
              ) : null}
              {blocked ? (
                <div className="mt-3">
                  <Notice
                    size="small"
                    role="alert"
                    action={
                      <ActionButton variant="light" size="small" onClick={() => openCode(blocked, card.source)}>
                        Dit annuleren en {blocked} openen
                      </ActionButton>
                    }
                  >
                    Je scande een andere code ({blocked}). Voeg eerst dit product toe, of annuleer het.
                  </Notice>
                </div>
              ) : null}

              {knownItem ? (
                <p className="mt-1 text-sm text-vtk-body">Nu {knownItem.quantity} in voorraad.</p>
              ) : (
                <div className="mt-3 grid gap-4">
                  {order ? (
                    <>
                      <p className="text-sm text-vtk-body">
                        Deze code kennen we nog niet. Welk product uit bestelling {order.reservationNumber} is het?
                      </p>
                      <OrderProducts lines={order.lines} itemsById={byId} chosenLineId={card.lineId} onChoose={chooseLine} />
                      {card.picker === null ? (
                        <p className="text-sm text-vtk-body">
                          Niet in de bestelling?{' '}
                          <button
                            type="button"
                            onClick={() => openPicker('search', false)}
                            className="font-medium text-vtk-ink underline underline-offset-2"
                          >
                            Zoek in de hele catalogus
                          </button>{' '}
                          of{' '}
                          <button
                            type="button"
                            onClick={() => openPicker('new', false)}
                            className="font-medium text-vtk-ink underline underline-offset-2"
                          >
                            maak een nieuw product
                          </button>
                          .
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-sm text-vtk-body">
                      Deze code kennen we nog niet. Kies het product waar ze bij hoort, of maak een nieuw product aan.
                    </p>
                  )}

                  {card.target && card.picker === null ? (
                    <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-vtk-navy/15 px-4 py-3 text-sm">
                      <p className="min-w-0 flex-1 text-vtk-body">
                        De code wordt gekoppeld aan{' '}
                        <span className="font-semibold text-vtk-ink">{targetLabel(card.target, byId)}</span>
                        {chosenLine ? ` (${chosenLine.productName})` : ''}.
                      </p>
                      <ActionButton variant="light" size="small" onClick={() => openPicker('search', true)}>
                        Ander product
                      </ActionButton>
                    </div>
                  ) : null}

                  {card.picker !== null ? (
                    <div className="grid gap-2">
                      {chosenLine ? (
                        <p className="text-sm text-vtk-body">
                          Waar komt <span className="font-medium text-vtk-ink">{chosenLine.productName}</span> terecht?
                        </p>
                      ) : null}
                      <TargetPicker
                        mode={card.picker}
                        onMode={(mode) => patchCard({ picker: mode })}
                        items={items}
                        query={card.query}
                        onQuery={(query) => patchCard({ query })}
                        target={card.target}
                        onTarget={(target) => {
                          patchCard({ target });
                          if (target?.kind === 'existing' && finePointer() && card.source !== 'camera') {
                            requestFocus('expiry');
                          }
                        }}
                        prefill={chosenLine ? newProductFromName(chosenLine.productName) : EMPTY_PRODUCT}
                        searchRef={searchInput}
                      />
                    </div>
                  ) : null}
                </div>
              )}

              {ready ? (
                <SaveForm
                  key={card.nonce}
                  action={addScannedStockAction}
                  submitLabel="Toevoegen aan voorraad"
                  savingLabel="Toevoegen..."
                  savedMessage="Toegevoegd aan de voorraad."
                  errorMessages={SCAN_ERRORS}
                  resetOnSuccess={false}
                  onSuccess={onAdded}
                  className="mt-5 grid gap-5 border-t border-vtk-navy/10 pt-5"
                >
                  <input type="hidden" name="code" value={card.code} />
                  <input type="hidden" name="quantity" value={card.quantity} />
                  {order ? <input type="hidden" name="orderId" value={order.id} /> : null}
                  {!knownItem && card.lineId ? <input type="hidden" name="lineId" value={card.lineId} /> : null}
                  {!knownItem && card.target?.kind === 'existing' ? (
                    <input type="hidden" name="itemId" value={card.target.itemId} />
                  ) : null}
                  {!knownItem && card.target?.kind === 'new' ? (
                    <>
                      <input type="hidden" name="newName" value={card.target.name} />
                      <input type="hidden" name="newBrand" value={card.target.brand} />
                      <input type="hidden" name="newContentAmount" value={card.target.contentAmount} />
                      <input type="hidden" name="newContentUnit" value={card.target.contentUnit} />
                    </>
                  ) : null}
                  <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
                    <QuantityStepper value={card.quantity} onChange={(quantity) => patchCard({ quantity })} bumped={bumped} />
                    <div className="min-w-[16rem] flex-1">
                      <ExpiryField
                        digits={card.expiryDigits}
                        noExpiry={card.noExpiry}
                        lastIso={lastExpiry}
                        today={today}
                        onDigits={(expiryDigits) => patchCard({ expiryDigits })}
                        onNoExpiry={(noExpiry) => patchCard({ noExpiry })}
                        inputRef={expiryInput}
                      />
                    </div>
                  </div>
                </SaveForm>
              ) : null}

              <div className="mt-4">
                <ActionButton variant="light" size="small" icon="close" onClick={cancel}>
                  Annuleren
                </ActionButton>
              </div>
            </section>
          ) : (
            <div className="hidden lg:block">
              <div className="kit-empty">
                <Quiet>Scan een product. Het aantal en de vervaldatum vul je hier in; Enter voegt toe.</Quiet>
              </div>
            </div>
          )}
        </div>
      </div>
    </Stack>
  );
}
