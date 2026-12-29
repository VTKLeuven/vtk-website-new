'use client';

import Link from '@vtk/ui/link';
import { formatEuro } from '@/lib/uitleen';
import { entryMax, type CatalogEntry, type CatalogPhoto } from '@/lib/catalog-entry';
import { CategoryIcon, CategoryThumb } from '@/components/category-thumb';
import { TheokotDrawing, TheokotThumb } from '@/components/theokot-drawing';
import { OWNER_COPY } from '@/lib/owner';
import { Meta, MetaLine, QuantityStepper, Row, Tag, Tile } from '@/components/kit';
import { SetContents } from '@/components/set-contents';
import { catalogCopy } from './catalog-copy';
import { CUTOUT_GROUND, CUTOUT_PHOTO } from './cutout-photo';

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
    <Tag icon="building" title={t.depotMarkerLong}>
      {t.depotMarker}
      <span className="sr-only">: {t.depotMarkerLong}</span>
    </Tag>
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
  /**
   * Het merkteken "Depot" tonen: enkel waar de twee bronnen door elkaar staan.
   * In de catalogus zegt de schakelaar erboven het al, en dan stond het op elke
   * kaart.
   */
  showSource?: boolean;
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
  showSource = false,
  detailInNewTab = false,
}: CatalogEntryCardProps) {
  const en = locale === 'en';
  const t = catalogCopy[locale];
  // Meer vragen dan er in deze periode vrij is, mag: dan wordt het een conflict
  // dat Logistiek kan oplossen door te schuiven. Meer dan er bestaat, kan nooit.
  const max = entryMax(entry);
  const short = available !== undefined && quantity > available;
  const team = OWNER_COPY[entry.source === 'theokot' ? 'THEOKOT' : 'LOGISTIEK'].name;
  // De namen in het depot komen Nederlandstalig uit de catalogus van de provincie.
  const lang = entry.depot && en ? 'nl-BE' : undefined;
  const photo = entry.photos[0];
  const newTab = detailInNewTab ? ({ target: '_blank', rel: 'noopener' } as const) : {};

  const title = (
    <Link
      href={entry.href}
      lang={lang}
      className="hover:underline hover:decoration-vtk-yellow hover:decoration-2 hover:underline-offset-4"
      {...newTab}
    >
      {entry.name}
      {detailInNewTab ? <span className="sr-only"> {t.opensNewTab}</span> : null}
    </Link>
  );
  const tags = (
    <>
      {entry.loods?.isSet ? <Tag icon="box">Set</Tag> : null}
      {showSource && entry.depot ? <DepotMarker locale={locale} /> : null}
    </>
  );
  // Geen voorraad bij het depot: die kennen we niet. Wel wat de provincie per
  // klant uitleent.
  const stock = entry.loods ? (
    <Meta
      icon={available === 0 ? 'alert' : 'check'}
      strong
      tone={available === 0 ? 'danger' : undefined}
      title={
        available !== undefined
          ? en
            ? 'Available for your dates'
            : 'Beschikbaar in je periode'
          : en
            ? 'Stock'
            : 'Voorraad'
      }
    >
      {available !== undefined ? available : entry.loods.quantity}{' '}
      {available !== undefined ? (en ? 'free' : 'vrij') : en ? 'in stock' : 'in voorraad'}
    </Meta>
  ) : entry.max !== null ? (
    <Meta icon="hash" title={t.maximum}>
      {t.perTime(entry.max)}
    </Meta>
  ) : null;
  // R4/S2: enkel een externe betaalt waarborg. Bij een post of werkgroep staat er
  // dus geen bedrag, ook niet hier bij het kiezen: het zou geld beloven dat nooit
  // van hand wisselt. Zie `chargesRequester` in lib/uitleen.ts.
  const deposit =
    charged && entry.loods ? (
      <Meta icon="euro">
        {entry.loods.depositCents > 0
          ? `${formatEuro(entry.loods.depositCents)} ${en ? 'deposit' : 'waarborg'}`
          : en
            ? 'No deposit'
            : 'Geen waarborg'}
      </Meta>
    ) : null;
  const stepper = (
    <QuantityStepper value={quantity} max={max} onChange={onQuantity} name={entry.name} en={en} disabled={locked} />
  );

  // Alternatieven tonen we pas wanneer het gevraagde item écht niet kan in deze
  // periode: anders staat er bij elk item een suggestie die niemand nodig heeft.
  const offersOther = available === 0 && alternatives.length > 0 && onAddAlternative;
  const remarks =
    short || offersOther || locked ? (
      <div className="grid gap-1.5 text-[12.5px] leading-snug">
        {short ? (
          <p className="rounded-lg bg-vtk-warn-soft px-2.5 py-1.5 text-vtk-warn">
            {en
              ? `You are asking for ${quantity}, but only ${available} are free then. ${team.en} will look at it.`
              : `Je vraagt er ${quantity}, maar in die periode zijn er maar ${available} vrij. ${entry.source === 'theokot' ? 'Het ' : ''}${team.nl} bekijkt het.`}
          </p>
        ) : null}
        {offersOther ? (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-vtk-body">
            {en ? 'Also possible:' : 'Ook mogelijk:'}
            {alternatives.map((alt) => (
              <button
                key={alt.id}
                type="button"
                onClick={() => onAddAlternative(alt.id)}
                className="inline-flex min-h-7 items-center rounded-full border border-vtk-navy/20 px-2.5 font-semibold text-vtk-ink hover:border-vtk-navy"
              >
                {alt.name}
              </button>
            ))}
          </p>
        ) : null}
        {locked ? <p className="text-vtk-muted">{t.lockedOrdered}</p> : null}
      </div>
    ) : null;

  // Lijstweergave (M7): één rij per item. Dezelfde knoppen en dezelfde grenzen
  // als op de kaart; enkel de omhulling verschilt.
  if (view === 'list') {
    return (
      <Row
        lead={
          <Tile>
            {photo ? (
              <CatalogPhotoImg photo={photo} size="thumb" />
            ) : entry.source === 'theokot' ? (
              <TheokotDrawing name={entry.name} categoryName={categoryName} />
            ) : (
              <CategoryIcon categoryName={categoryName} />
            )}
          </Tile>
        }
        title={title}
        tags={tags}
        meta={
          entry.subtitle || deposit ? (
            <>
              {entry.subtitle ? <span lang={lang}>{entry.subtitle}</span> : null}
              {deposit}
            </>
          ) : null
        }
        side={
          <>
            {stock}
            <span className="ml-auto inline-flex">{stepper}</span>
          </>
        }
        below={remarks}
      />
    );
  }

  return (
    <li
      className={`flex flex-col overflow-hidden rounded-[16px] border bg-vtk-surface transition-colors ${
        quantity > 0 ? 'border-vtk-navy' : 'border-vtk-navy/10'
      }`}
    >
      {/* Dezelfde bestemming als de titel eronder (U3): een tweede link zonder
          tekst zou in de tabvolgorde en voor een screenreader een raadsel zijn.
          Voor de muis blijft de foto klikbaar. */}
      <Link
        href={entry.href}
        aria-hidden="true"
        tabIndex={-1}
        className={`block aspect-[4/3] w-full overflow-hidden ${entry.depot && photo ? CUTOUT_GROUND : 'bg-vtk-paper-2'}`}
        {...newTab}
      >
        {photo ? (
          <CatalogPhotoImg
            photo={photo}
            size="thumb"
            className={entry.depot ? `h-full ${CUTOUT_PHOTO} p-2.5` : 'h-full w-full object-cover'}
          />
        ) : entry.source === 'theokot' ? (
          <TheokotThumb name={entry.name} categoryName={categoryName} />
        ) : (
          <CategoryThumb categoryName={categoryName} />
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-1.5 p-3.5">
        <div className="kit-title-line">
          <p className="kit-title">{title}</p>
          {tags}
        </div>
        {entry.subtitle ? (
          <p lang={lang} className="text-[13px] text-vtk-body">
            {entry.subtitle}
          </p>
        ) : null}
        {entry.description ? (
          <p lang={lang} className="line-clamp-2 text-[13px] leading-snug text-vtk-muted">
            {entry.description}
          </p>
        ) : null}
        {entry.loods ? <SetContents contents={entry.loods.setContents} locale={locale} /> : null}
        {remarks}
        {/* Altijd onderaan de kaart, ongeacht de lengte van de beschrijving. */}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          {stock || deposit ? (
            <MetaLine>
              {stock}
              {deposit}
            </MetaLine>
          ) : null}
          <span className="ml-auto inline-flex">{stepper}</span>
        </div>
      </div>
    </li>
  );
}
