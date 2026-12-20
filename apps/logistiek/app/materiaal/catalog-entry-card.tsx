'use client';

import Link from '@vtk/ui/link';
import { formatEuro } from '@/lib/uitleen';
import { entryMax, type CatalogEntry, type CatalogPhoto } from '@/lib/catalog-entry';
import { CategoryThumb } from '@/components/category-thumb';
import { LogisticsIcon } from '@/components/logistics-icon';
import { QuantityInput } from '@/components/quantity-input';
import { SetContents } from '@/components/set-contents';
import { catalogCopy } from './catalog-copy';

/**
 * Een foto van de catalogus. Een foto van een andere site (de provincie) laadt
 * zonder referrer, zodat hun server niet ziet vanop welke pagina ze komt.
 */
export function CatalogPhotoImg({
  photo,
  size,
  alt = '',
  className,
  lazy = true,
}: {
  photo: CatalogPhoto;
  size: 'thumb' | 'full';
  alt?: string;
  className?: string;
  lazy?: boolean;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={size === 'thumb' ? photo.thumbSrc : photo.src}
      alt={alt}
      width={size === 'thumb' ? 400 : 1200}
      height={size === 'thumb' ? 300 : 675}
      loading={lazy ? 'lazy' : undefined}
      decoding="async"
      referrerPolicy={photo.external ? 'no-referrer' : undefined}
      className={className}
    />
  );
}

/** "Depot": zodat je ziet dat het niet uit onze loods komt. Woord en icoon, niet enkel een kleur. */
export function DepotMarker({ locale }: { locale: 'nl' | 'en' }) {
  const t = catalogCopy[locale];
  return (
    <span
      title={t.depotMarkerLong}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-vtk-navy/20 bg-vtk-surface px-2 py-0.5 text-[11px] font-semibold text-vtk-navy"
    >
      <LogisticsIcon name="building" className="h-3 w-3" />
      {t.depotMarker}
      <span className="sr-only">: {t.depotMarkerLong}</span>
    </span>
  );
}

function SetMarker() {
  return (
    <span className="rounded-full bg-vtk-yellow/25 px-2 py-0.5 text-[11px] font-semibold text-vtk-ink">Set</span>
  );
}

export type CatalogEntryCardProps = {
  entry: CatalogEntry;
  view: 'cards' | 'list';
  quantity: number;
  onQuantity: (next: number) => void;
  locale: 'nl' | 'en';
  /** De categorie, voor de tekening wanneer er geen foto is. */
  categoryName: string;
  /** Betaalt deze aanvrager waarborg (enkel een externe, R4)? */
  charged: boolean;
  /** Vrij in de gekozen periode; enkel voor de loods, wij kennen die van de provincie niet. */
  available?: number;
  /** Wat het team als alternatief aanduidde en nu vrij is (enkel bij `available === 0`). */
  alternatives?: Array<{ id: string; name: string }>;
  onAddAlternative?: (id: string) => void;
  /** De lijn ligt vast (al besteld bij de provincie): geen knoppen. */
  locked?: boolean;
  /** Het merkteken "Depot" tonen: enkel wanneer er meer dan één bron is. */
  showSource: boolean;
  /**
   * Het detailvenster in een nieuw tabblad openen. Voor de editor van een
   * sjabloon in het beheer: die staat niet in de URL, en een gewone klik zou
   * hem met alles wat er al gekozen was, sluiten.
   */
  detailInNewTab?: boolean;
};

/**
 * Een item van de catalogus als kaart of als lijstrij, voor elke bron dezelfde
 * (D15): foto, naam, de knoppen min en plus en het aantal, en een link naar het
 * detailvenster. Wat een bron niet heeft, valt weg: een artikel van de
 * provincie heeft geen voorraad en geen waarborg, wel een maximum per aanvraag.
 */
export function CatalogEntryCard({
  entry,
  view,
  quantity,
  onQuantity,
  locale,
  categoryName,
  charged,
  available,
  alternatives = [],
  onAddAlternative,
  locked = false,
  showSource,
  detailInNewTab = false,
}: CatalogEntryCardProps) {
  const en = locale === 'en';
  const t = catalogCopy[locale];
  const max = entryMax(entry);
  // Meer vragen dan er in deze periode vrij is, mag: dan wordt het een conflict
  // dat Logistiek kan oplossen door te schuiven. Meer dan er bestaat, kan nooit.
  const atMax = quantity >= max;
  const short = available !== undefined && quantity > available;
  // De namen in het depot komen Nederlandstalig uit de catalogus van de provincie.
  const lang = entry.depot && en ? 'nl-BE' : undefined;
  const marker = showSource && entry.depot ? <DepotMarker locale={locale} /> : null;
  const photo = entry.photos[0];
  const newTab = detailInNewTab ? ({ target: '_blank', rel: 'noopener' } as const) : {};
  const newTabNote = detailInNewTab ? <span className="sr-only"> {t.opensNewTab}</span> : null;

  const fewer = (size: 'h-8 w-8' | 'h-9 w-9') => (
    <button
      type="button"
      onClick={() => onQuantity(quantity - 1)}
      disabled={locked || quantity <= 0}
      aria-label={`${en ? 'Fewer' : 'Minder'}: ${entry.name}`}
      className={`grid ${size} shrink-0 place-items-center rounded-full border border-vtk-navy/25 text-lg font-medium text-vtk-navy transition hover:bg-vtk-navy/5 disabled:opacity-30`}
    >
      −
    </button>
  );
  const more = (size: 'h-8 w-8' | 'h-9 w-9') => (
    <button
      type="button"
      onClick={() => onQuantity(quantity + 1)}
      disabled={locked || atMax}
      aria-label={`${en ? 'More' : 'Meer'}: ${entry.name}`}
      className={`grid ${size} shrink-0 place-items-center rounded-full bg-vtk-navy text-lg font-medium text-vtk-on-emphasis transition hover:bg-vtk-ink disabled:opacity-30`}
    >
      +
    </button>
  );
  const input = (
    <QuantityInput
      value={quantity}
      max={max}
      onChange={onQuantity}
      label={`${en ? 'Number' : 'Aantal'}: ${entry.name}`}
      disabled={locked}
    />
  );

  // Lijstweergave (M7): één rij per item, zonder foto. Dezelfde knoppen en
  // dezelfde grenzen als op de kaart; enkel de omhulling verschilt.
  if (view === 'list') {
    return (
      <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
        {/* Een vaste ondergrens voor de naam: anders krimpt ze op een smal
            scherm tot niets en loopt een lang woord over het maximum ernaast.
            Nu schuiven het aantal en de knoppen naar een tweede regel. */}
        <span className="min-w-0 flex-[1_1_12rem]">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link href={entry.href} lang={lang} className="font-medium text-vtk-ink hover:underline" {...newTab}>
              {entry.name}
              {newTabNote}
            </Link>
            {entry.loods?.isSet ? <SetMarker /> : null}
            {marker}
            {short ? (
              <span className="text-xs text-vtk-warn">
                {en ? `only ${available} free then` : `maar ${available} vrij in die periode`}
              </span>
            ) : null}
          </span>
          {entry.subtitle ? (
            <span lang={lang} className="block text-xs text-vtk-muted">
              {entry.subtitle}
            </span>
          ) : null}
        </span>
        {entry.loods ? (
          <span
            className={`shrink-0 text-sm tabular-nums ${
              available === 0 ? 'font-semibold text-vtk-danger' : 'text-vtk-muted'
            }`}
          >
            {available !== undefined ? available : entry.loods.quantity} {en ? 'free' : 'vrij'}
          </span>
        ) : (
          <span className="shrink-0 text-sm text-vtk-muted">
            {entry.max !== null ? t.perTime(entry.max) : t.noMaximum}
          </span>
        )}
        <span className="flex shrink-0 items-center gap-2">
          {fewer('h-8 w-8')}
          {input}
          {more('h-8 w-8')}
        </span>
      </li>
    );
  }

  return (
    <li className="flex flex-col overflow-hidden rounded-[14px] border border-vtk-navy/10 bg-vtk-surface">
      {/* Dezelfde bestemming als de titel eronder (U3): een tweede link zonder
          tekst zou in de tabvolgorde en voor een screenreader een raadsel zijn.
          Voor de muis blijft de foto klikbaar. */}
      <Link
        href={entry.href}
        aria-hidden="true"
        tabIndex={-1}
        className="block aspect-[4/3] w-full bg-vtk-paper-2"
        {...newTab}
      >
        {photo ? (
          <CatalogPhotoImg photo={photo} size="thumb" className="h-full w-full object-cover" />
        ) : (
          <CategoryThumb categoryName={categoryName} />
        )}
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <p className="flex flex-wrap items-center gap-2 font-medium text-vtk-ink">
          <Link href={entry.href} lang={lang} className="hover:underline" {...newTab}>
            {entry.name}
            {newTabNote}
          </Link>
          {entry.loods?.isSet ? <SetMarker /> : null}
          {marker}
        </p>
        {entry.subtitle ? (
          <p lang={lang} className="mt-0.5 text-sm text-vtk-muted">
            {entry.subtitle}
          </p>
        ) : null}
        {entry.description ? (
          <p lang={lang} className="mt-1 line-clamp-2 text-sm text-vtk-muted">
            {entry.description}
          </p>
        ) : null}
        {entry.loods ? <SetContents contents={entry.loods.setContents} locale={locale} /> : null}
        <dl
          className={`mt-3 grid gap-3 border-t border-vtk-navy/10 pt-3 text-xs ${
            charged && entry.loods ? 'grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {/* R4/S2: enkel een externe betaalt waarborg. Bij een post of
              werkgroep staat er dus geen bedrag, ook niet hier bij het kiezen:
              het zou geld beloven dat nooit van hand wisselt. Zie
              `chargesRequester` in lib/uitleen.ts. */}
          {charged && entry.loods ? (
            <div>
              <dt className="font-semibold text-vtk-muted">{en ? 'Deposit' : 'Waarborg'}</dt>
              <dd className="mt-0.5 text-vtk-ink">
                {entry.loods.depositCents > 0 ? formatEuro(entry.loods.depositCents) : en ? 'None' : 'Geen'}
              </dd>
            </div>
          ) : null}
          {entry.loods ? (
            <div>
              <dt className="font-semibold text-vtk-muted">
                {available !== undefined
                  ? en
                    ? 'Available for your dates'
                    : 'Beschikbaar in je periode'
                  : en
                    ? 'Stock'
                    : 'Voorraad'}
              </dt>
              <dd className={`mt-0.5 font-semibold ${available === 0 ? 'text-vtk-danger' : 'text-vtk-ink'}`}>
                {available !== undefined ? available : entry.loods.quantity}
              </dd>
            </div>
          ) : (
            // Geen voorraad bij het depot: die kennen we niet. Wel wat de
            // provincie per klant uitleent.
            <div>
              <dt className="font-semibold text-vtk-muted">{t.maximum}</dt>
              <dd className="mt-0.5 font-semibold text-vtk-ink">
                {entry.max !== null ? t.perTime(entry.max) : t.noMaximum}
              </dd>
            </div>
          )}
        </dl>
        {short ? (
          <p className="mt-1.5 rounded-lg bg-vtk-warn-soft px-2 py-1 text-xs text-vtk-warn">
            {en
              ? `You are asking for ${quantity}, but only ${available} are free then. Logistics will look at it.`
              : `Je vraagt er ${quantity}, maar in die periode zijn er maar ${available} vrij. Logistiek bekijkt het.`}
          </p>
        ) : null}
        {/* Alternatieven tonen we pas wanneer het gevraagde item écht niet kan
            in deze periode: anders staat er bij elk item een suggestie die
            niemand nodig heeft. */}
        {available === 0 && alternatives.length > 0 && onAddAlternative ? (
          <p className="mt-1.5 text-xs text-vtk-body">
            {alternatives.map((alt, index) => (
              <span key={alt.id}>
                {index === 0 ? (en ? 'Also possible: ' : 'Ook mogelijk: ') : ', '}
                <button
                  type="button"
                  onClick={() => onAddAlternative(alt.id)}
                  className="font-semibold text-vtk-navy underline underline-offset-2"
                >
                  {alt.name}
                </button>
              </span>
            ))}
          </p>
        ) : null}
        {locked ? <p className="mt-1.5 text-xs text-vtk-muted">{t.lockedOrdered}</p> : null}
        {/* Altijd onderaan de kaart, ongeacht de lengte van de beschrijving. */}
        <div className="mt-auto flex items-center justify-between gap-2 pt-4">
          {fewer('h-9 w-9')}
          {input}
          {more('h-9 w-9')}
        </div>
      </div>
    </li>
  );
}
