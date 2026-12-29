import type { ReactNode } from 'react';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';
import { Avatar } from '@/components/person-avatar';
import { OWNER_COPY, type Owner } from '@/lib/owner';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { driverColorVar } from '@/lib/driver-colors';
import { IconAnchor } from './actions';

/** Wat er in een kaart of een opengeklapte rij staat: meldingen, feiten, mensen, de route. */

/**
 * Een melding met een icoontegel. Standaard geel: er wacht iets op jou. `info`
 * is een gewone mededeling, `danger` iets wat niet klopt.
 */
export function Notice({
  tone,
  size,
  icon = 'alert',
  title,
  role,
  action,
  children,
}: {
  tone?: 'info' | 'danger' | 'success';
  size?: 'small';
  icon?: IconName;
  title?: ReactNode;
  role?: 'status' | 'alert';
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="kit-alert" data-tone={tone} data-size={size} role={role}>
      <span className="kit-alert-icon" aria-hidden>
        <LogisticsIcon name={icon} className={size === 'small' ? 'h-4 w-4' : 'h-6 w-6'} />
      </span>
      <div className="kit-alert-text">
        {title ? <strong>{title}</strong> : null}
        {/* In één blok: een link midden in de zin blijft zo op zijn regel. */}
        {children ? <div>{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

/** Geen rijen: zeg wat er normaal staat, met hoogstens één knop. */
export function Empty({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <div className="kit-empty">
      <p>{children}</p>
      {action}
    </div>
  );
}

/** Grijze tekst binnen een kaart: "Nog geen nota's." */
export function Quiet({ children }: { children: ReactNode }) {
  return <p className="kit-quiet">{children}</p>;
}

export type Fact = { icon: IconName; label: string; value: ReactNode; note?: ReactNode } | null | false | undefined;

/**
 * De feiten van één ding als `dl`, elk met een icoon. Wat leeg is, laat je weg
 * (`null`), behalve wanneer net dat ertoe doet ("nog geen chauffeur").
 */
export function Facts({ items, layout }: { items: ReadonlyArray<Fact>; layout?: 'stack' }) {
  const shown = items.filter((item): item is Exclude<Fact, null | false | undefined> => Boolean(item));
  if (shown.length === 0) return null;
  return (
    <dl className="kit-facts" data-layout={layout}>
      {shown.map((item) => (
        <div key={item.label} className="kit-fact">
          {/* Het icoon zit in de `dt`: in een groep van een `dl` mogen enkel `dt`
              en `dd` staan (axe: definition-list). */}
          <dt>
            <span className="kit-fact-icon" aria-hidden>
              <LogisticsIcon name={item.icon} className="h-4 w-4" strokeWidth={2} />
            </span>
            {item.label}
          </dt>
          <dd>
            {item.value}
            {item.note ? <small>{item.note}</small> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Eén regel met een icoon, voor vrije tekst die geen kolomkop nodig heeft: de
 * lading, het evenement, de nota van de aanvrager. `label` hoort een
 * screenreader, en het is de tooltip van het icoon.
 */
export function FactLine({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  return (
    <p className="kit-fact">
      <span className="kit-fact-icon" title={label} aria-hidden>
        <LogisticsIcon name={icon} className="h-4 w-4" strokeWidth={2} />
      </span>
      <span>
        <span className="sr-only">{label}: </span>
        {children}
      </span>
    </p>
  );
}

/** Een persoon in een rij: het rondje en de naam. Zonder naam het lege rondje. */
export function Who({
  name,
  color,
  me = false,
  en = false,
  empty,
  emptyMark = '?',
  label,
}: {
  name?: string | null;
  color?: string;
  me?: boolean;
  en?: boolean;
  /** Wat er staat zonder naam: "Nog niemand". */
  empty?: string;
  /** "?" wanneer er nog iemand moet komen, "–" wanneer er niemand nodig is. */
  emptyMark?: '?' | '–';
  /** Voor een schermlezer: "Chauffeur". */
  label?: string;
}) {
  return (
    <span className="kit-who">
      {me ? (
        <Avatar me en={en} />
      ) : name ? (
        <Avatar name={name} color={color} />
      ) : (
        <span className="kit-avatar kit-avatar-empty" aria-hidden>
          {emptyMark}
        </span>
      )}
      <span className="kit-who-name">
        {label ? <span className="sr-only">{label}: </span> : null}
        {name ?? empty}
      </span>
    </span>
  );
}

function dial(number: string): string {
  return `tel:${number.replace(/[^\d+]/g, '')}`;
}

/** Een persoon met wat die hier doet, en knoppen om te bellen of te mailen. */
export function Person({
  name,
  role,
  phone,
  email,
  color,
  en = false,
  actions,
}: {
  name: string;
  role?: ReactNode;
  phone?: string | null;
  email?: string | null;
  color?: string;
  en?: boolean;
  actions?: ReactNode;
}) {
  const first = name.split(' ')[0];
  return (
    <li className="kit-person">
      <Avatar name={name} color={color ?? driverColorVar(name)} />
      <span className="kit-person-text">
        <span className="kit-person-name">{name}</span>
        {role ? <span className="kit-person-role">{role}</span> : null}
      </span>
      <span className="kit-person-actions">
        {phone ? <IconAnchor icon="phone" href={dial(phone)} label={`${en ? 'Call' : 'Bel'} ${first}: ${phone}`} /> : null}
        {email ? <IconAnchor icon="mail" href={`mailto:${email}`} label={`Mail ${first}: ${email}`} /> : null}
        {actions}
      </span>
    </li>
  );
}

export function People({ children }: { children: ReactNode }) {
  return <ul className="kit-people">{children}</ul>;
}

/** Het stuk voor de eerste komma is de naam van de plek, de rest het adres. */
export function splitAddress(address: string): { name: string; rest: string } {
  const [name, ...rest] = address.split(',');
  return { name: name.trim(), rest: rest.join(',').trim() };
}

/** De route in een rij: enkel de namen, open bolletje is vertrek, geel bestemming. */
export function RouteLine({
  pickup,
  destination,
  en = false,
}: {
  pickup: string | null;
  destination: string | null;
  en?: boolean;
}) {
  if (!pickup && !destination) return null;
  return (
    <span className="kit-route">
      {pickup ? (
        <span className="kit-route-line">
          <span className="kit-dot" aria-hidden />
          <span>
            <span className="sr-only">{en ? 'From ' : 'Van '}</span>
            {splitAddress(pickup).name}
          </span>
        </span>
      ) : null}
      {destination ? (
        <span className="kit-route-line">
          <span className="kit-dot kit-dot-end" aria-hidden />
          <span>
            <span className="sr-only">{en ? 'To ' : 'Naar '}</span>
            {splitAddress(destination).name}
          </span>
        </span>
      ) : null}
    </span>
  );
}

/** De route voluit, onder elkaar, met de adressen erbij. */
export function RouteStops({
  pickup,
  destination,
  en = false,
}: {
  pickup: string | null;
  destination: string | null;
  en?: boolean;
}) {
  if (!pickup && !destination) return <Quiet>{en ? 'No address given.' : 'Geen adres opgegeven.'}</Quiet>;
  const stops = [
    pickup ? { ...splitAddress(pickup), end: false, label: en ? 'Loading address: ' : 'Laadadres: ' } : null,
    destination ? { ...splitAddress(destination), end: true, label: en ? 'Destination: ' : 'Bestemming: ' } : null,
  ].filter((stop) => stop !== null);
  return (
    <ol className="kit-timeline">
      {stops.map((stop) => (
        <li key={stop.label}>
          <span className={`kit-dot${stop.end ? ' kit-dot-end' : ''}`} aria-hidden />
          <span>
            <span className="sr-only">{stop.label}</span>
            <span className="kit-place">{stop.name}</span>
            {stop.rest ? <span className="kit-address">{stop.rest}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * De route in Google Maps. Met beide adressen de route, met één ervan enkel die
 * plek; zonder adres is er geen knop.
 */
export function mapsUrl(pickup: string | null, destination: string | null): string | null {
  if (pickup && destination) {
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(pickup)}&destination=${encodeURIComponent(destination)}`;
  }
  const only = destination ?? pickup;
  return only ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(only)}` : null;
}

/**
 * Eén knop naar de kaart, in de kleur van Google Maps zodat je ze herkent als
 * de knop die de kaart-app opent.
 */
export function MapsButton({ pickup, destination }: { pickup: string | null; destination: string | null }) {
  const url = mapsUrl(pickup, destination);
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" className="kit-maps">
      <span className="kit-maps-icon" aria-hidden>
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]">
          <path d="M12 2.6l9.4 9.4-9.4 9.4L2.6 12z" fill="currentColor" />
          <path
            d="M9 14.5v-2.3a1.7 1.7 0 0 1 1.7-1.7H15M13 8.4l2.1 2.1-2.1 2.1"
            fill="none"
            stroke="var(--on-maps)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      Route in Google Maps
    </a>
  );
}

/** De boodschap van Logistiek: geen voetnoot, maar het gele vlak. */
export function LogisticsNote({
  locale = 'nl',
  owner = 'LOGISTIEK',
  children,
}: {
  locale?: LogistiekLocale;
  /** Wie de nota schreef; bij een aanvraag bij het Theokot is dat het Theokot. */
  owner?: Owner;
  children: ReactNode;
}) {
  return (
    <div className="kit-logistics-note">
      <span className="kit-logistics-note-title">
        <LogisticsIcon name="alert" className="h-3.5 w-3.5" strokeWidth={2.8} />
        {OWNER_COPY[owner].name[locale]}
      </span>
      <span>{children}</span>
    </div>
  );
}
