import { ExternClosed } from '@/components/extern-closed';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { getSession } from '@/lib/session';
import { getLocale, copy } from '@/lib/i18n';
import { emptyEventValues, requesterOptions } from '@/app/materiaal/event-values';
import { depotCatalogue, selectableEvents } from '@/lib/uitleen-server';
import { eventOptions } from '@/lib/uitleen';
import { brandAndModel } from '@/lib/provincie/parse';
import { localizedTitle } from '@/lib/page-title';
import { DepotForm } from './request-form';
import { depotCopy } from './copy';

export const generateMetadata = localizedTitle({ nl: copy.nl.navDepot, en: copy.en.navDepot });

/**
 * Het depot van de provincie (D14): materiaal uit de uitleendienst van de
 * provincie Vlaams-Brabant, aangevraagd zoals materiaal van VTK maar op een
 * eigen pagina, zodat duidelijk is wat vanwaar komt. Logistiek bestelt het
 * daarna zelf bij de provincie; zie docs/provincie-uitleendienst.md.
 *
 * `?artikel=<nummer>` (het nummer bij de provincie) zet dat artikel meteen in
 * de aanvraag: zo komt de knop op het tabblad "Bij de provincie" van een item.
 */
export default async function DepotPage({ searchParams }: { searchParams: Promise<{ artikel?: string | string[] }> }) {
  const [session, locale, query] = await Promise.all([getSession(), getLocale(), searchParams]);
  const artikel = typeof query.artikel === 'string' ? query.artikel : null;
  if (!session) {
    return (
      <LoginGate variant="depot" returnTo={artikel ? `/depot?artikel=${encodeURIComponent(artikel)}` : '/depot'} />
    );
  }
  const t = depotCopy[locale];
  const title = (
    <>
      {t.title} {t.titleAccent}
    </>
  );

  // Zoals flesserke: voor posten, werkgroepen en jaarwerkingen. Een externe kan
  // het depot rechtstreeks bij de provincie aanvragen, niet via VTK.
  if (session.groups.length === 0) {
    return (
      <PageShell title={title}>
        <ExternClosed locale={locale} reason="depotOnly" />
      </PageShell>
    );
  }

  const [catalogue, events] = await Promise.all([
    depotCatalogue(),
    selectableEvents(session.groups.map((g) => g.id)),
  ]);
  const groups = requesterOptions(session.groups, locale);
  const preselected = artikel ? (catalogue.find((item) => item.rentMagicId === artikel) ?? null) : null;

  return (
    <PageShell title={title} intro={t.intro}>
      <p className="mb-6 max-w-2xl text-sm leading-6 text-vtk-body">{t.leadTime}</p>
      {catalogue.length === 0 ? (
        <p className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-7 text-vtk-body">{t.empty}</p>
      ) : (
        <DepotForm
          // Een ander artikel uit de URL is een nieuw formulier, geen bijgewerkt.
          key={preselected?.id ?? 'depot'}
          items={catalogue.map((item) => ({
            id: item.id,
            rentMagicId: item.rentMagicId,
            name: item.name,
            model: brandAndModel(item),
            categoryName: item.categoryName,
            warehouses: item.warehouses,
            maxPerCustomer: item.maxPerCustomer,
            imageUrl: item.imageUrl,
            itemUrl: item.itemUrl,
          }))}
          groups={groups}
          locale={locale}
          events={eventOptions(events, locale)}
          draftKey={`depot:${session.user.id}`}
          initial={{
            event: emptyEventValues(groups),
            quantities: preselected ? { [preselected.id]: 1 } : {},
          }}
          preselectedName={preselected?.name ?? null}
        />
      )}
    </PageShell>
  );
}
