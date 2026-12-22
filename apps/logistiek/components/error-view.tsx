'use client';

import { useEffect, useState } from 'react';
import { Button } from '@vtk/ui';
import { Notice, TextLink } from '@/components/kit';
import { PageShell } from '@/components/page-shell';

/**
 * Wat er staat wanneer een pagina of een actie onverwacht faalt (R1).
 *
 * Zonder `error.tsx` toonde Next zijn eigen kale foutscherm: wit, in het Engels,
 * zonder kop en zonder weg terug, en in de donkere modus een wit blad. Hier
 * blijven de kop en de footer van de uitleendienst staan, en in het beheer ook
 * de zijbalk; enkel het stuk dat faalde, wordt deze melding.
 *
 * Een opslag die de server nooit bereikte (een pagina van vóór de deploy, geen
 * verbinding) komt hier niet: die vangt `unsentGuard` op als rode toast, met het
 * formulier nog ingevuld. Wat hier landt, is een echte fout op de server.
 *
 * De taal komt van `<html lang>` (de layout zet die uit de taalcookie), pas na
 * het mounten: een foutmelding die net anders hydrateert dan ze server-side
 * rendert, is zelf een tweede fout.
 */
const COPY = {
  nl: {
    title: 'Deze pagina kon niet geladen worden',
    lead: 'Probeer het opnieuw. Blijft het misgaan, mail dan naar it@vtk.be en geef de foutcode hieronder mee.',
    retry: 'Opnieuw proberen',
    home: 'Naar de uitleendienst',
    admin: 'Naar het overzicht',
    code: 'Foutcode',
  },
  en: {
    title: 'This page could not be loaded',
    lead: 'Please try again. If it keeps failing, email it@vtk.be and include the error code below.',
    retry: 'Try again',
    home: 'Back to the equipment service',
    admin: 'To the overview',
    code: 'Error code',
  },
} as const;

function useDocumentLocale(): 'nl' | 'en' {
  const [locale, setLocale] = useState<'nl' | 'en'>('nl');
  useEffect(() => {
    if (document.documentElement.lang.toLowerCase().startsWith('en')) setLocale('en');
  }, []);
  return locale;
}

function digestOf(error: unknown): string | null {
  if (error && typeof error === 'object' && 'digest' in error && typeof error.digest === 'string') {
    return error.digest;
  }
  return null;
}

export function ErrorView({
  error,
  retry,
  variant,
}: {
  error: unknown;
  retry: () => void;
  /** `page` met de donkere paginakop; `admin` als paneel in de beheerkolom. */
  variant: 'page' | 'admin';
}) {
  const t = COPY[useDocumentLocale()];
  const digest = digestOf(error);

  useEffect(() => {
    // Een fout in de browser staat nergens anders; een fout op de server staat
    // al in de serverlog, onder deze digest.
    console.error(error);
  }, [error]);

  const notice = (title?: string) => (
    <Notice
      tone="danger"
      role="alert"
      title={title}
      action={
        <div className="flex flex-wrap items-center gap-4">
          <Button type="button" onClick={() => retry()}>
            {t.retry}
          </Button>
          <TextLink href={variant === 'admin' ? '/beheer' : '/'}>{variant === 'admin' ? t.admin : t.home}</TextLink>
        </div>
      }
    >
      <span>{t.lead}</span>
      {digest ? (
        <span>
          {t.code}: <code className="text-vtk-ink">{digest}</code>
        </span>
      ) : null}
    </Notice>
  );

  if (variant === 'admin') return notice(t.title);
  return <PageShell title={t.title}>{notice()}</PageShell>;
}
