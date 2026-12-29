import { ExternClosed } from '@/components/extern-closed';
import { Empty, Notice } from '@/components/kit';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { externalRequestsBlocked, getSession, requestsAsExternal } from '@/lib/session';
import {
  depotCatalogue,
  getCatalog,
  getLogistiekSettings,
  requestTemplates,
  selectableEvents,
} from '@/lib/uitleen-server';
import { catalogSourceHref, loodsCatalogToEntries, parseCatalogSource, type CatalogSource } from '@/lib/catalog-entry';
import { catalogCopy } from './catalog-copy';
import { eventOptions } from '@/lib/uitleen';
import { copy, getLocale } from '@/lib/i18n';
import { getPublicCopy } from '@/lib/public-copy';
import { requesterOptions } from './event-values';
import { MaterialRequestForm } from './request-form';
import { localizedTitle } from '@/lib/page-title';

export const generateMetadata = localizedTitle({ nl: copy.nl.navMaterial, en: copy.en.navMaterial });

/**
 * De catalogus en het aanvraagformulier. Boven de zoekbalk kies je de bron
 * (D15): de loods (standaard), het depot van de provincie (`?bron=depot`) of het
 * materiaal van het Theokot (`?bron=theokot`).
 * `?artikel=<nummer bij de provincie>` zet dat artikel meteen in de aanvraag:
 * zo komen de knop op het tabblad "Bij de provincie" van een item en het
 * detailvenster van een artikel uit het depot hier terecht.
 */
export default async function MateriaalPage({
  searchParams,
}: {
  searchParams: Promise<{ bron?: string | string[]; artikel?: string | string[] }>;
}) {
  const [session, locale, query] = await Promise.all([getSession(), getLocale(), searchParams]);
  const t = copy[locale];
  const source = parseCatalogSource(query.bron);
  const artikel = typeof query.artikel === 'string' && query.artikel.trim() ? query.artikel.trim() : null;
  if (!session) {
    return <LoginGate variant="material" returnTo={catalogSourceHref(source, artikel)} />;
  }

  // Een externe (geen enkele groep) ziet geen evenementen en geen sjablonen
  // (B3/E3): hij kan er toch niet aan koppelen, en de namen van de evenementen
  // zijn werking van de kring. Ze worden hier al niet opgehaald, zodat ze ook
  // niet in de HTML van de pagina belanden.
  const external = requestsAsExternal(session);
  const settings = await getLogistiekSettings();

  // Zolang externen niets mogen indienen, zien ze ook de catalogus niet (F6.23).
  // Dat keert "kijken mag" (S1) om voor het materiaal: de hele inventaris
  // tonen aan wie er niets mee kan, is werking van de kring die niet bij een
  // buitenstaander hoeft te belanden. De catalogus wordt dus niet eens
  // opgehaald; wat niet opgehaald wordt, staat ook niet in de HTML. Vervoer en
  // het bezettingsoverzicht blijven zoals ze waren.
  if (externalRequestsBlocked(session, settings)) {
    return (
      <PageShell
        title={
          <>
            {t.pageMaterialTitle} {t.pageMaterialAccent}
          </>
        }
      >
        <ExternClosed locale={locale} />
      </PageShell>
    );
  }

  // Het depot van de provincie is er enkel voor posten, werkgroepen en
  // jaarwerkingen (D14), en dat van het Theokot ook: een externe krijgt die
  // bronnen niet, en de catalogus wordt voor hem ook niet opgehaald.
  const [catalog, depot, theokot, content, templates, events] = await Promise.all([
    getCatalog(),
    external ? Promise.resolve([]) : depotCatalogue(),
    external ? Promise.resolve([]) : getCatalog('THEOKOT'),
    getPublicCopy(locale),
    external ? Promise.resolve([]) : requestTemplates(),
    external ? Promise.resolve([]) : selectableEvents(session.groups.map((g) => g.id)),
  ]);
  const sources: CatalogSource[] = [
    { key: 'loods', categories: loodsCatalogToEntries(catalog) },
    ...(external
      ? []
      : [
          { key: 'depot' as const, categories: depot },
          { key: 'theokot' as const, categories: loodsCatalogToEntries(theokot, 'theokot') },
        ]),
  ];
  const preselectedCategory = artikel
    ? depot.find((category) => category.items.some((item) => item.depot?.rentMagicId === artikel))
    : undefined;
  const preselectedEntry = preselectedCategory?.items.find((item) => item.depot?.rentMagicId === artikel);

  return (
    <PageShell
      title={
        <>
          {t.pageMaterialTitle} {t.pageMaterialAccent}
        </>
      }
    >
      {/* Een externe die een link naar een andere bron volgde: zeggen waarom hij de
          loods ziet, in plaats van stil van bron te wisselen. */}
      {external && source !== 'loods' ? (
        <div className="mb-[22px]">
          <Notice tone="info" icon={source === 'depot' ? 'building' : 'cup'}>
            {source === 'depot' ? catalogCopy[locale].externDepot : catalogCopy[locale].externTheokot}
          </Notice>
        </div>
      ) : null}
      {catalog.length === 0 && depot.length === 0 && theokot.length === 0 ? (
        <Empty>
          {locale === 'en' ? 'The catalogue is still empty. Check back later, or email ' : 'De catalogus is nog leeg. Kom later terug, of mail '}
          <a href="mailto:logistiek@vtk.be" className="kit-link">
            logistiek@vtk.be
          </a>
          .
        </Empty>
      ) : (
        <MaterialRequestForm
          sources={sources}
          preselected={preselectedEntry ? { id: preselectedEntry.id, name: preselectedEntry.name } : null}
          initialCategory={preselectedCategory ? { depot: preselectedCategory.id } : undefined}
          groups={requesterOptions(session.groups, locale)}
          locale={locale}
          showRentPrices={settings.showRentPrices}
          lastMinuteDays={settings.lastMinuteDays}
          paymentNote={content.materialPaymentNote}
          userId={session.user.id}
          templates={templates}
          events={external ? undefined : eventOptions(events, locale)}
        />
      )}
    </PageShell>
  );
}
