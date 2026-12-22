import type { ReactNode } from 'react';
import { LogisticsIcon } from '@/components/logistics-icon';

const VARIANTS = {
  card: {
    box: 'rounded-card border border-vtk-navy/10 bg-vtk-surface',
    summary: 'rounded-card px-[22px] py-4',
    title: 'kit-card-title',
    body: 'px-[22px] pb-[22px]',
  },
  row: {
    box: 'rounded-card border border-vtk-navy/10 bg-vtk-paper/50',
    summary: 'rounded-card px-4 py-3',
    title: 'font-semibold text-vtk-ink',
    body: 'px-4 pb-4',
  },
  plain: {
    box: '',
    summary: 'rounded-control py-1',
    title: 'text-sm font-semibold text-vtk-ink',
    body: 'pt-2',
  },
} as const;

/**
 * Een blok dat dichtklapt, met een kop die zegt wat erin zit (M4 uit de audit
 * van november 2026).
 *
 * Zoals `AdminDisclosure` op vtk.be: standaard dicht, de kop met de naam en een
 * korte samenvatting blijft staan, de velden komen pas na een klik. Open was de
 * pagina met instellingen op een telefoon zes schermen formulieren, waarin je
 * het ene veld dat je zocht niet meer terugvond.
 *
 * Een native `<details>`: het werkt zonder JavaScript, en een formulier erin
 * blijft een gewoon formulier. Zet de verzendknop mee in het blok, zodat een
 * veld dat de browser afkeurt nooit in een dichtgeklapt blok verstopt zit.
 *
 * `card` is een blok op de pagina, `row` een item binnen een kaart: een kaart in
 * een kaart is wat de huisstijl vermijdt. `plain` is een tussenkop binnen een
 * kaart die zelf een lijst van rijen draagt, zonder rand eromheen.
 */
export function Disclosure({
  title,
  summary,
  open = false,
  variant = 'card',
  children,
}: {
  title: ReactNode;
  /** Eén regel met wat er nu ingesteld is, zodat je niet hoeft open te klikken om het te weten. */
  summary?: ReactNode;
  /** Open bij het laden: wat leeg is of wat je net aanmaakte. */
  open?: boolean;
  variant?: 'card' | 'row' | 'plain';
  children: ReactNode;
}) {
  const style = VARIANTS[variant];
  const Heading = variant === 'card' ? 'h2' : 'h3';
  return (
    <details open={open} className={`group ${style.box}`}>
      <summary
        className={`flex min-h-control cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden ${style.summary}`}
      >
        <span className="min-w-0 flex-1">
          <Heading className={style.title}>{title}</Heading>
          {summary ? <span className="mt-0.5 block text-sm text-vtk-muted">{summary}</span> : null}
        </span>
        <span className="kit-chevron group-open:bg-vtk-navy group-open:text-vtk-on-emphasis" aria-hidden>
          <LogisticsIcon name="chevron" className="h-5 w-5 group-open:rotate-180" />
        </span>
      </summary>
      <div className={style.body}>{children}</div>
    </details>
  );
}
