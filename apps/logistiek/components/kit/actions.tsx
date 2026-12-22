import type { ComponentProps, ReactNode } from 'react';
import Link from '@vtk/ui/link';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';

/**
 * Knoppen en links die eruitzien als een knop.
 *
 * - De ene belangrijke actie van een scherm: `Button` uit `@vtk/ui`, of
 *   `ButtonLink` wanneer ze naar een andere pagina gaat.
 * - Een actie per rij: een ronde icoonknop. `label` is de tooltip; geef met
 *   `srLabel` de rij mee ("Afdrukken: Kerstcantus"), anders hoort een
 *   schermlezer twintig keer hetzelfde.
 * - Iets toevoegen op de plek waar het terechtkomt: `AddButton`.
 */

type RoundProps = {
  icon: IconName;
  label: string;
  srLabel?: string;
  tone?: 'danger';
  size?: 'small';
};

function RoundIcon({ icon, size }: { icon: IconName; size?: 'small' }) {
  return <LogisticsIcon name={icon} className={size === 'small' ? 'h-3.5 w-3.5' : 'h-4 w-4'} strokeWidth={2} />;
}

export function IconButton({
  icon,
  label,
  srLabel,
  tone,
  size,
  ...button
}: RoundProps & Omit<ComponentProps<'button'>, 'aria-label' | 'title' | 'className' | 'children'>) {
  return (
    <button
      type="button"
      {...button}
      className="kit-round"
      data-tone={tone}
      data-size={size}
      title={label}
      aria-label={srLabel ?? label}
    >
      <RoundIcon icon={icon} size={size} />
    </button>
  );
}

export function IconLink({ icon, label, srLabel, tone, size, href }: RoundProps & { href: string }) {
  return (
    <Link
      href={href}
      className="kit-round"
      data-tone={tone}
      data-size={size}
      title={label}
      aria-label={srLabel ?? label}
    >
      <RoundIcon icon={icon} size={size} />
    </Link>
  );
}

/** Voor een download, een telefoonnummer, een mailadres of een andere site. */
export function IconAnchor({
  icon,
  label,
  srLabel,
  tone,
  size,
  ...anchor
}: RoundProps & Omit<ComponentProps<'a'>, 'aria-label' | 'title' | 'className' | 'children'>) {
  return (
    <a
      {...anchor}
      className="kit-round"
      data-tone={tone}
      data-size={size}
      title={label}
      aria-label={srLabel ?? label}
    >
      <RoundIcon icon={icon} size={size} />
    </a>
  );
}

/** Icoonknoppen naast elkaar. */
export function RoundGroup({ children }: { children: ReactNode }) {
  return <span className="kit-round-group">{children}</span>;
}

type ButtonLook = { variant?: 'light' | 'yellow' | 'danger'; size?: 'small'; icon?: IconName };

export function ButtonLink({
  href,
  variant,
  size,
  icon,
  children,
  ...link
}: ButtonLook & { href: string; children: ReactNode } & Omit<ComponentProps<typeof Link>, 'href' | 'className'>) {
  return (
    <Link href={href} className="kit-button" data-variant={variant} data-size={size} {...link}>
      {icon ? <LogisticsIcon name={icon} className="h-4 w-4" strokeWidth={2} /> : null}
      {children}
    </Link>
  );
}

/** Een gewone `<a>` als knop: een download of een andere site. */
export function ButtonAnchor({
  variant,
  size,
  icon,
  children,
  ...anchor
}: ButtonLook & Omit<ComponentProps<'a'>, 'className'>) {
  return (
    <a className="kit-button" data-variant={variant} data-size={size} {...anchor}>
      {icon ? <LogisticsIcon name={icon} className="h-4 w-4" strokeWidth={2} /> : null}
      {children}
    </a>
  );
}

/** Een knop met een icoon, in dezelfde vorm als `ButtonLink`. */
export function ActionButton({
  variant,
  size,
  icon,
  children,
  ...button
}: ButtonLook & Omit<ComponentProps<'button'>, 'className'>) {
  return (
    <button type="button" className="kit-button" data-variant={variant} data-size={size} {...button}>
      {icon ? <LogisticsIcon name={icon} className="h-4 w-4" strokeWidth={2} /> : null}
      {children}
    </button>
  );
}

/** "+ Bijrijder", "+ Nota": een gestippelde pil op de plek waar het komt. */
export function AddButton({ children, ...button }: Omit<ComponentProps<'button'>, 'className'>) {
  return (
    <button type="button" className="kit-add" {...button}>
      <LogisticsIcon name="plus" className="h-3.5 w-3.5" strokeWidth={2.4} />
      {children}
    </button>
  );
}

/** Een tekstlink met de gele streep, naast een groepskop. */
export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="kit-link">
      {children}
    </Link>
  );
}
