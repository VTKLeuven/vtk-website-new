import { copy, type LogistiekLocale } from '@/lib/i18n';

/**
 * Wat er in de plaats van een aanvraagformulier staat voor wie het niet mag
 * indienen. Eén paneel op materiaal, transport en flesserke (U9), met twee
 * redenen die bewust verschillen:
 *
 * - `notYetOpen`: materiaal en transport, zolang externen nog niets mogen
 *   indienen (S1, `externalRequestsBlocked` in lib/session.ts). Dat is een
 *   instelling en kan later open gaan.
 * - `internalOnly`: flesserke, dat altijd enkel voor de eigen werking is. "Nog
 *   niet open" zou daar een belofte doen die er niet is.
 *
 * Beide zeggen wie wel mag (een post, werkgroep of jaarwerking dit
 * werkingsjaar) en wat je doet als dat voor jou niet klopt.
 *
 * Bewust een paneel op de gewone pagina en geen aparte foutpagina: de catalogus
 * en de voertuigen blijven eronder staan. Wie ziet wát er is, weet waarvoor hij
 * mailt; wie een leeg scherm krijgt, mailt niet.
 */
export function ExternClosed({
  locale,
  reason = 'notYetOpen',
}: {
  locale: LogistiekLocale;
  reason?: 'notYetOpen' | 'internalOnly' | 'depotOnly';
}) {
  const t = copy[locale];
  // `depotOnly`: het depot van de provincie (D14), net als flesserke enkel voor
  // de eigen werking, maar met een eigen zin: die van flesserke noemt flesserke.
  const [title, lead, action] =
    reason === 'internalOnly'
      ? [t.internalOnlyTitle, t.internalOnlyLead, t.internalOnlyAction]
      : reason === 'depotOnly'
        ? [t.internalOnlyTitle, t.depotOnlyLead, t.internalOnlyAction]
        : [t.externClosedTitle, t.externClosedLead, t.externClosedAction];
  const [before, after] = action.split('logistiek@vtk.be');
  return (
    <section className="grid gap-2 rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6 sm:p-7">
      <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">{title}</h2>
      <p className="max-w-2xl leading-7 text-vtk-body">{lead}</p>
      <p className="max-w-2xl leading-7 text-vtk-body">
        {before}
        <a
          href="mailto:logistiek@vtk.be"
          className="font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
        >
          logistiek@vtk.be
        </a>
        {after}
      </p>
    </section>
  );
}
