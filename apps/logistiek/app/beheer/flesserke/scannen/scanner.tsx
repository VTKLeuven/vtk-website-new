'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { InfoTip } from '@vtk/ui/info-tip';
import { addScannedStockAction } from '@/app/actions/beheer/flesserke-scan';
import {
  ActionButton,
  AdminHead,
  BackLink,
  CheckRow,
  Field,
  fieldClass,
  FieldGrid,
  Notice,
  Section,
  Stack,
} from '@/components/kit';
import { SaveForm } from '@/components/ui/save-form';
import {
  gtinCheckDigitValid,
  normalizeBarcode,
  searchScanItems,
  type ScanItem,
} from '@/lib/flesserke-barcode';
import { chooseScanEngine, nativeScanFormats, zxingFormats } from '@/lib/flesserke-scanner';

type Item = ScanItem & { quantity: number };

const SCAN_ERRORS = {
  CODE_INVALID: 'Dit is geen streepjescode. Scan opnieuw, of tik de cijfers onder de streepjes in.',
  QUANTITY_INVALID: 'Het aantal moet een geheel getal van minstens 1 zijn.',
  DATE_REQUIRED: 'Vul de vervaldatum in, of vink "Vervalt niet" aan.',
  DATE_INVALID: 'De vervaldatum is ongeldig.',
  CODE_TAKEN: 'Deze code is intussen aan een ander product gekoppeld. Scan ze opnieuw.',
  ITEM_INACTIVE: 'Het product van deze code staat uit de lijst. Zet het eerst terug in Flesserke.',
  NOT_FOUND: 'Dit product bestaat niet meer; kies een ander.',
  NAME_REQUIRED: 'Geef het nieuwe product een naam.',
};

type CameraState = 'off' | 'starting' | 'on' | 'denied' | 'missing' | 'failed';

type DetectedBarcode = { rawValue: string };
type BarcodeDetectorLike = { detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]> };
type BarcodeDetectorCtor = {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

function barcodeDetector(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector ?? null;
}

/** Wat `BarcodeDetector` hier leest, of `null` zonder (bruikbare) `BarcodeDetector`. */
async function nativeFormats(): Promise<string[] | null> {
  const Detector = barcodeDetector();
  if (!Detector) return null;
  try {
    return Detector.getSupportedFormats ? await Detector.getSupportedFormats() : null;
  } catch {
    return null;
  }
}

/** Een lopende lezer: stop houdt de lus tegen, niet de camera. */
type ScanLoop = { stop: () => void };

function itemLabel(item: ScanItem): string {
  return [item.brand, item.name, item.content].filter(Boolean).join(' ');
}

/**
 * De scanner (M2). Eén veld met de focus erop: een USB- of bluetoothscanner
 * typt de code en een Enter, net als wie ze met de hand intikt. Dat werkt op
 * elke browser, ook zonder camera.
 *
 * De camera is een extra. Leest de browser zelf streepjes (`BarcodeDetector`,
 * Chrome op Android), dan doet die het; anders (Safari op een iPhone) leest
 * `@zxing/browser` hetzelfde camerabeeld (D9). zxing wordt pas geladen wanneer
 * iemand zonder `BarcodeDetector` de camera aanzet, zodat een Android-gsm en de
 * rest van de site het nooit downloaden. Na een scan gebeurt in beide gevallen
 * hetzelfde: camera uit, code opzoeken.
 */
export function FlesserkeScanner({ items, barcodes }: { items: Item[]; barcodes: Record<string, string> }) {
  const [known, setKnown] = useState<Record<string, string>>(barcodes);
  const [entry, setEntry] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [entryError, setEntryError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [noExpiry, setNoExpiry] = useState(false);
  const [camera, setCamera] = useState<CameraState>('off');
  const [cameraSupported, setCameraSupported] = useState(false);

  const scanInput = useRef<HTMLInputElement>(null);
  const quantityInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const scanLoop = useRef<ScanLoop | null>(null);
  // Elke start en elke stop telt op: een start die nog op de camera of op zxing
  // wacht en intussen gestopt werd, ruimt zichzelf op in plaats van verder te gaan.
  const session = useRef(0);

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const knownItem = code && known[code] ? (byId.get(known[code]) ?? null) : null;
  const chosenItem = knownItem ?? (chosenId ? (byId.get(chosenId) ?? null) : null);
  const results = useMemo(() => searchScanItems(items, query), [items, query]);
  const checkDigit = code ? gtinCheckDigitValid(code) : null;

  // Na het opslaan herlaadt de server de codes (ook die van een net aangemaakt
  // product); wat hier al lokaal gekoppeld werd, blijft staan.
  useEffect(() => {
    setKnown((map) => ({ ...barcodes, ...map }));
  }, [barcodes]);

  useEffect(() => {
    // Pas na het laden: de server weet niet welke browser er kijkt.
    // Elke browser met een camera-API: zonder `BarcodeDetector` leest zxing.
    setCameraSupported(Boolean(navigator.mediaDevices?.getUserMedia));
  }, []);

  const stopCamera = useCallback(() => {
    session.current += 1;
    scanLoop.current?.stop();
    scanLoop.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setCamera((state) => (state === 'on' || state === 'starting' ? 'off' : state));
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const lookUp = useCallback(
    (raw: string) => {
      const normalized = normalizeBarcode(raw);
      if (!normalized) {
        setEntryError(SCAN_ERRORS.CODE_INVALID);
        return;
      }
      setEntryError(null);
      setCode(normalized);
      setChosenId(null);
      setCreating(false);
      setQuery('');
      setNoExpiry(false);
      setEntry('');
    },
    []
  );

  // Na een scan meteen verder: bij een gekend product naar het aantal, anders naar het zoekveld.
  useEffect(() => {
    if (!code) return;
    if (chosenItem) quantityInput.current?.focus();
    else if (!creating) searchInput.current?.focus();
  }, [code, chosenItem, creating]);

  function onScan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    lookUp(entry);
  }

  function reset() {
    setCode(null);
    setChosenId(null);
    setCreating(false);
    setQuery('');
    setNoExpiry(false);
    window.setTimeout(() => scanInput.current?.focus(), 0);
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera('failed');
      return;
    }
    const id = ++session.current;
    const current = () => session.current === id;
    setCamera('starting');
    let media: MediaStream | null = null;
    try {
      const formats = await nativeFormats();
      const engine = chooseScanEngine(formats, true);
      // zxing laden terwijl de browser om toegang tot de camera vraagt.
      const zxing = engine === 'zxing' ? import('@zxing/browser') : null;
      zxing?.catch(() => undefined);
      media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (!current()) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      setCamera('on');
      const element = video.current;
      if (!element) return;
      element.srcObject = media;
      await element.play();
      if (!current()) return;

      const found = (raw: string) => {
        if (!current()) return;
        stopCamera();
        lookUp(raw);
      };

      const Detector = barcodeDetector();
      if (engine === 'native' && Detector) {
        const detector = new Detector({ formats: nativeScanFormats(formats) });
        let timer = 0;
        let stopped = false;
        scanLoop.current = {
          stop: () => {
            stopped = true;
            window.clearTimeout(timer);
          },
        };
        const tick = async () => {
          if (stopped) return;
          try {
            const hits = await detector.detect(element);
            if (hits[0]?.rawValue) {
              found(hits[0].rawValue);
              return;
            }
          } catch {
            // Een frame dat nog niet klaar is; de volgende probeert opnieuw.
          }
          if (!stopped) timer = window.setTimeout(tick, 250);
        };
        void tick();
        return;
      }

      if (!zxing) throw new Error('Geen lezer voor de camera');
      const { BrowserMultiFormatReader, BarcodeFormat } = await zxing;
      if (!current()) return;
      const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 200 });
      reader.possibleFormats = zxingFormats(BarcodeFormat);
      // `scan` leest het beeld dat al speelt; de camera blijft van ons, zodat
      // stoppen en opruimen hetzelfde gaan als bij `BarcodeDetector`.
      scanLoop.current = reader.scan(
        element,
        (result) => {
          if (result) found(result.getText());
        },
        (error) => {
          // Enkel een onverwachte fout stopt de lus van zxing zelf.
          if (error && current()) {
            stopCamera();
            setCamera('failed');
          }
        }
      );
    } catch (error) {
      if (!current()) return;
      media?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      scanLoop.current = null;
      const name = error instanceof DOMException ? error.name : '';
      setCamera(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'failed');
    }
  }

  const cameraMessage =
    camera === 'denied'
      ? 'Geen toegang tot de camera. Sta de camera toe in je browser, of gebruik een scanner of tik de code in.'
      : camera === 'missing'
        ? 'Geen camera gevonden. Gebruik een scanner of tik de code in.'
        : camera === 'failed'
          ? 'De camera starten lukte niet. Gebruik een scanner of tik de code in.'
          : null;

  return (
    <Stack>
      <AdminHead
        back={<BackLink href="/beheer/flesserke">Flesserke</BackLink>}
        title="Voorraad scannen"
        note="Scan een product, of tik de cijfers onder de streepjes in en druk op Enter."
        info={
          <InfoTip label="Hoe scannen werkt">
            <p>Een USB- of bluetoothscanner typt de code vanzelf in het veld en drukt op Enter.</p>
            <p>
              Daarna vul je het aantal en de vervaldatum in. Een code die we nog niet kennen, koppel je één keer aan
              een product; de volgende scan herkent ze.
            </p>
          </InfoTip>
        }
      />

      <Section>
        <form onSubmit={onScan} className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-auto sm:min-w-64 sm:max-w-md sm:flex-1">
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
            {cameraSupported ? (
              camera === 'on' || camera === 'starting' ? (
                <ActionButton variant="light" icon="close" onClick={stopCamera}>
                  Camera stoppen
                </ActionButton>
              ) : (
                <ActionButton variant="light" icon="scan" onClick={startCamera}>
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
          {camera === 'starting'
            ? 'Wacht op toegang tot de camera. Vraagt je browser het, sta het dan toe.'
            : camera === 'on'
              ? 'De camera loopt. Houd de streepjescode in beeld.'
              : ''}
        </p>
        {camera === 'on' || camera === 'starting' ? (
          <video
            ref={video}
            muted
            playsInline
            aria-label="Camerabeeld om een streepjescode te scannen"
            className="mt-4 aspect-video w-full max-w-md rounded-[14px] bg-vtk-paper object-cover"
          />
        ) : null}
      </Section>

      {code ? (
        <div aria-live="polite">
          <Section
            title={knownItem ? itemLabel(knownItem) : 'Onbekende code'}
            note={
              knownItem
                ? `Nu ${knownItem.quantity} in voorraad.`
                : 'Kies het product waar ze bij hoort, of maak een nieuw product aan.'
            }
            action={<span className="text-sm tabular-nums text-vtk-muted">Code {code}</span>}
          >
            <div className="grid gap-5">
              {checkDigit === false ? (
                <Notice size="small">Het controlecijfer van deze code klopt niet. Is ze goed ingetikt?</Notice>
              ) : null}

              {knownItem ? null : !creating ? (
                <div className="grid gap-3">
                  <div className="sm:max-w-md">
                    <Field label="Zoek een product">
                      <input
                        ref={searchInput}
                        type="search"
                        value={query}
                        onChange={(e) => {
                          setQuery(e.target.value);
                          setChosenId(null);
                        }}
                        placeholder="Bv. cola"
                        className={fieldClass}
                      />
                    </Field>
                  </div>
                  {results.length > 0 ? (
                    <fieldset>
                      <legend className="sr-only">Kies het product</legend>
                      <ul className="divide-y divide-vtk-navy/10 sm:max-w-md">
                        {results.map((item) => (
                          <li key={item.id}>
                            <label
                              className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-2 text-sm hover:bg-vtk-surface-2 ${
                                chosenId === item.id ? 'font-semibold text-vtk-ink' : 'text-vtk-body'
                              }`}
                            >
                              <span className="flex items-center gap-2.5">
                                <input
                                  type="radio"
                                  name="scan-product"
                                  checked={chosenId === item.id}
                                  onChange={() => setChosenId(item.id)}
                                  className="h-4 w-4 accent-vtk-navy"
                                />
                                {itemLabel(item)}
                              </span>
                              <span className="shrink-0 tabular-nums text-vtk-muted">{item.quantity} st.</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </fieldset>
                  ) : query.trim() ? (
                    <p className="text-sm text-vtk-muted">Geen product gevonden met &quot;{query.trim()}&quot;.</p>
                  ) : null}
                  <div>
                    <ActionButton variant="light" size="small" icon="plus" onClick={() => setCreating(true)}>
                      Nieuw product
                    </ActionButton>
                  </div>
                </div>
              ) : (
                <div>
                  <ActionButton variant="light" size="small" icon="back" onClick={() => setCreating(false)}>
                    Toch een bestaand product kiezen
                  </ActionButton>
                </div>
              )}

              {chosenItem || creating ? (
                <SaveForm
                  key={`${code}-${chosenItem?.id ?? 'nieuw'}`}
                  action={addScannedStockAction}
                  submitLabel="Toevoegen aan voorraad"
                  savingLabel="Toevoegen..."
                  savedMessage="Toegevoegd aan de voorraad."
                  errorMessages={SCAN_ERRORS}
                  onSuccess={() => {
                    if (!knownItem && chosenItem) setKnown((map) => ({ ...map, [code]: chosenItem.id }));
                    reset();
                  }}
                  className="grid gap-4"
                >
                  <input type="hidden" name="code" value={code} />
                  {chosenItem ? <input type="hidden" name="itemId" value={chosenItem.id} /> : null}
                  {creating && !chosenItem ? (
                    <FieldGrid>
                      <Field label="Naam van het product">
                        <input
                          type="text"
                          name="newName"
                          required
                          autoFocus
                          placeholder="Bv. Cola 1,5 L"
                          className={fieldClass}
                        />
                      </Field>
                      <Field label="Merk" optional="optioneel">
                        <input type="text" name="newBrand" placeholder="Bv. Coca-Cola" className={fieldClass} />
                      </Field>
                    </FieldGrid>
                  ) : null}
                  {!knownItem && chosenItem ? (
                    <p className="text-sm text-vtk-body">
                      De code wordt gekoppeld aan{' '}
                      <span className="font-semibold text-vtk-ink">{itemLabel(chosenItem)}</span>.
                    </p>
                  ) : null}
                  <div className="grid gap-4 sm:grid-cols-[8rem_12rem_minmax(0,1fr)] sm:items-end">
                    <Field label="Aantal">
                      <input
                        ref={quantityInput}
                        type="number"
                        name="quantity"
                        min={1}
                        step={1}
                        defaultValue={1}
                        required
                        className={fieldClass}
                      />
                    </Field>
                    <Field label="Vervaldatum">
                      <input
                        type="date"
                        name="expiryDate"
                        required={!noExpiry}
                        disabled={noExpiry}
                        className={fieldClass}
                      />
                    </Field>
                    <CheckRow
                      name="noExpiry"
                      checked={noExpiry}
                      onChange={(e) => setNoExpiry(e.target.checked)}
                      label="Vervalt niet (borden, bekers, kuisgerief)"
                    />
                  </div>
                </SaveForm>
              ) : null}

              <div className="border-t border-vtk-navy/10 pt-4">
                <ActionButton variant="light" size="small" icon="scan" onClick={reset}>
                  Andere code scannen
                </ActionButton>
              </div>
            </div>
          </Section>
        </div>
      ) : null}
    </Stack>
  );
}
