import { notFound } from 'next/navigation';
import Link from '@vtk/ui/link';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { ExternClosed } from '@/components/extern-closed';
import { canManage, externalRequestsBlocked, getSession, requestsAsExternal } from '@/lib/session';
import { getLocale, copy } from '@/lib/i18n';
import { formatEuro, ITEM_CONDITION_LABELS } from '@/lib/uitleen';
import { frequentlyRequestedWith, getLogistiekSettings, itemDetail, itemTeamDetails } from '@/lib/uitleen-server';
import { ItemGallery } from './item-gallery';
import { PROVINCIE_TAB, ProvincieTab } from './provincie-tab';
import { provincieCopy } from './provincie-copy';
import { provincieAlternativesFor } from '@/lib/provincie/server';
import { brusselsToday } from '@/lib/provincie/availability';
import { localizedTitle } from '@/lib/page-title';

export const generateMetadata = localizedTitle({ nl: copy.nl.navMaterial, en: copy.en.navMaterial });

export default async function ItemDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) {
    return <LoginGate variant="item" returnTo={`/materiaal/${id}`} />;
  }
  const en = locale === 'en';

  // Een externe ziet het materiaal niet zolang indienen dicht is (F6.23): ook een
  // rechtstreekse link naar een item mag er niet omheen.
  if (externalRequestsBlocked(session, await getLogistiekSettings())) {
    return (
      <PageShell title={en ? 'Equipment' : 'Materiaal'}>
        <ExternClosed locale={locale} />
      </PageShell>
    );
  }

  const item = await itemDetail(id);
  if (!item) notFound();

  // Enkel voor Logistiek: waar het ligt en wat er over de staat genoteerd staat.
  // Voor een gewoon lid wordt dit niet eens opgehaald.
  const [related, team, provincie] = await Promise.all([
    frequentlyRequestedWith(item.id),
    canManage(session) ? itemTeamDetails(item.id) : Promise.resolve(null),
    provincieAlternativesFor(item.id),
  ]);
  const photos = [...(item.photoKey ? [item.photoKey] : []), ...item.photos.map((photo) => photo.key)];
  // Wie namens een post of werkgroep aanvraagt, betaalt geen waarborg. Dit
  // scherm kent de aanvraag nog niet, dus het volgt dezelfde regel als het
  // formulier: bij geen enkele groep hoort een externe aanvraag.
  const chargedHere = requestsAsExternal(session);

  // Twee tabbladen (D11): ons item, en hetzelfde bij de provincie wanneer het
  // team een artikel koppelde dat nog in hun catalogus staat. Zonder zo'n
  // artikel geen tabbalk, en `?tab=provincie` toont dan gewoon ons item.
  const t = provincieCopy[locale];
  const showProvincie = provincie.length > 0 && query.tab === PROVINCIE_TAB;
  const base = `/materiaal/${item.id}`;
  const tabs =
    provincie.length > 0
      ? {
          label: t.tabsLabel,
          items: [
            { href: base, label: t.tabVtk, current: !showProvincie },
            { href: `${base}?tab=${PROVINCIE_TAB}`, label: t.tabProvincie, current: showProvincie },
          ],
        }
      : undefined;

  return (
    <PageShell
      kicker={
        <Link href="/materiaal" className="hover:underline">
          ← {en ? 'Back to catalogue' : 'Terug naar de catalogus'}
        </Link>
      }
      title={item.name}
      tabs={tabs}
    >
      {showProvincie ? (
        <ProvincieTab
          alternatives={provincie}
          locale={locale}
          today={brusselsToday(new Date())}
          canRequest={!requestsAsExternal(session)}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-6">
            <section className="overflow-hidden rounded-[18px] border border-vtk-navy/10 bg-vtk-surface">
              <ItemGallery name={item.name} keys={photos} categoryName={item.category?.name} />
              <div className="p-6">
                <div className="flex flex-wrap items-center gap-2">
                  {item.category ? (
                    <span className="rounded-full bg-vtk-paper-2 px-2.5 py-0.5 text-xs font-medium text-vtk-navy">
                      {item.category.name}
                    </span>
                  ) : null}
                  {item.isSet ? (
                    <span className="rounded-full bg-vtk-yellow/25 px-2.5 py-0.5 text-xs font-semibold text-vtk-ink">
                      Set
                    </span>
                  ) : null}
                </div>
                {item.description ? <p className="mt-3 leading-7 text-vtk-body">{item.description}</p> : null}
              </div>
            </section>

            {item.properties.length > 0 ? (
              <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
                <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">
                  {en ? 'Properties' : 'Eigenschappen'}
                </h2>
                <dl className="mt-3 divide-y divide-vtk-navy/10">
                  {item.properties.map((property) => (
                    <div key={property.id} className="grid gap-1 py-2.5 sm:grid-cols-2">
                      <dt className="text-sm text-vtk-muted">{property.label}</dt>
                      <dd className="text-sm font-medium text-vtk-ink">{property.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}

            {item.downloads.length > 0 ? (
              <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
                <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">{en ? 'Downloads' : 'Downloads'}</h2>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {item.downloads.map((download) => (
                    <li key={download.id}>
                      <a
                        href={`/api/media/${download.key.split('/').map(encodeURIComponent).join('/')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between rounded-[14px] border border-vtk-navy/10 px-4 py-3 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/30"
                      >
                        <span>{download.label}</span>
                        <span aria-hidden>↓</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {item.isSet && item.setContents.length > 0 ? (
              <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
                <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">
                  {en ? 'What is in the set' : 'Wat zit er in de set'}
                </h2>
                <ul className="mt-3 divide-y divide-vtk-navy/10">
                  {item.setContents.map((content) => (
                    <li key={content.label} className="flex items-center justify-between gap-4 py-2 text-sm">
                      <span className="text-vtk-ink">{content.label}</span>
                      <span className="text-vtk-muted">{content.quantity}×</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {related.length > 0 ? (
              <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
                <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">
                  {en ? 'Often requested together' : 'Vaak samen aangevraagd'}
                </h2>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {related.map((rel) => (
                    <li key={rel.id}>
                      <Link
                        href={`/materiaal/${rel.id}`}
                        className="flex items-center justify-between gap-3 rounded-[14px] border border-vtk-navy/10 px-4 py-2.5 text-sm transition hover:border-vtk-navy/25"
                      >
                        <span className="text-vtk-ink">{rel.name}</span>
                        <span aria-hidden className="text-vtk-muted">
                          →
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>

          <aside className="h-fit rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-vtk-muted">{en ? 'In stock' : 'In voorraad'}</dt>
                <dd className="font-medium text-vtk-ink">{item.quantity}</dd>
              </div>
              {/* R4/S2: enkel een externe betaalt waarborg; voor een post of
                werkgroep zou hier een bedrag staan dat nooit gevraagd wordt.
                Zie `chargesRequester` in lib/uitleen.ts. */}
              {chargedHere ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-vtk-muted">{en ? 'Deposit' : 'Waarborg'}</dt>
                  <dd className="font-medium text-vtk-ink">
                    {item.depositCents > 0 ? formatEuro(item.depositCents) : en ? 'None' : 'Geen'}
                  </dd>
                </div>
              ) : null}
            </dl>
            {team ? (
              <div className="mt-4 rounded-[14px] border border-dashed border-vtk-navy/25 bg-vtk-paper/60 p-4">
                <p className="text-xs font-semibold text-vtk-muted">Enkel voor Logistiek</p>
                <dl className="mt-2 space-y-1.5 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-vtk-muted">Locatie</dt>
                    <dd className="text-right font-medium text-vtk-ink">
                      {[team.locationShelf, team.locationRack].filter(Boolean).join(' · ') || 'Niet ingevuld'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-vtk-muted">Staat</dt>
                    <dd className="text-right font-medium text-vtk-ink">
                      {team.units.length > 0
                        ? `${team.units.filter((unit) => unit.condition !== 'KAPOT').length} bruikbaar van ${team.units.length}`
                        : (ITEM_CONDITION_LABELS[team.condition] ?? team.condition)}
                    </dd>
                  </div>
                  {/* Houdt dit item exemplaren bij, dan hoort hier per exemplaar te
                    staan wat eraan scheelt; "Werkt" op de rij zegt niets over die
                    ene kapotte box. */}
                  {team.units
                    .filter((unit) => unit.condition !== 'WERKT')
                    .map((unit) => (
                      <div key={unit.label} className="flex justify-between gap-4">
                        <dt className="text-vtk-muted">{unit.label}</dt>
                        <dd className="text-right text-vtk-body">
                          {ITEM_CONDITION_LABELS[unit.condition] ?? unit.condition}
                          {unit.conditionNote ? ` · ${unit.conditionNote}` : ''}
                        </dd>
                      </div>
                    ))}
                  {team.conditionNote && team.units.length === 0 ? (
                    <div className="pt-1 text-vtk-body">{team.conditionNote}</div>
                  ) : null}
                </dl>
              </div>
            ) : null}

            <p className="mt-4 text-sm leading-6 text-vtk-muted">
              {en
                ? 'Add this and other items to a request from the catalogue; availability is checked for your dates.'
                : 'Voeg dit en ander materiaal toe aan een aanvraag vanuit de catalogus; de beschikbaarheid wordt voor jouw periode gecheckt.'}
            </p>
            <Link
              href="/materiaal"
              className="mt-5 inline-flex w-full items-center justify-center rounded-full bg-vtk-ink px-5 py-2.5 text-sm font-semibold text-vtk-on-emphasis transition hover:bg-vtk-navy"
            >
              {en ? 'To the catalogue' : 'Naar de catalogus'}
            </Link>
          </aside>
        </div>
      )}
    </PageShell>
  );
}
