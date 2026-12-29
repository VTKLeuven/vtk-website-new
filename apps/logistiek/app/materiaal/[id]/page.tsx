import { notFound } from 'next/navigation';
import {
  BackLink,
  ButtonLink,
  Facts,
  Group,
  GroupTitle,
  Panel,
  Row,
  Section,
  Tag,
  type Fact,
} from '@/components/kit';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { ExternClosed } from '@/components/extern-closed';
import { canManageOwner, externalRequestsBlocked, getSession, requestsAsExternal } from '@/lib/session';
import { getLocale, copy } from '@/lib/i18n';
import { formatEuro, ITEM_CONDITION_LABELS } from '@/lib/uitleen';
import { frequentlyRequestedWith, getLogistiekSettings, itemDetail, itemTeamDetails } from '@/lib/uitleen-server';
import { catalogSourceHref, loodsItemToCatalogEntry } from '@/lib/catalog-entry';
import { OWNER_COPY } from '@/lib/owner';
import { CatalogEntryBody } from '../catalog-entry-detail';
import { RequestColumns } from '../form-parts';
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
  const theokot = item.owner === 'THEOKOT';
  // Materiaal van het Theokot is enkel voor posten, werkgroepen en jaarwerkingen:
  // een externe krijgt het niet in de catalogus, en dus ook niet via een link.
  if (theokot && requestsAsExternal(session)) notFound();
  const catalogue = catalogSourceHref(theokot ? 'theokot' : 'loods');

  // Enkel voor het team dat het item beheert: waar het ligt en wat er over de staat genoteerd staat.
  // Voor een gewoon lid wordt dit niet eens opgehaald.
  const [related, team, provincie] = await Promise.all([
    frequentlyRequestedWith(item.id),
    canManageOwner(session, item.owner) ? itemTeamDetails(item.id) : Promise.resolve(null),
    provincieAlternativesFor(item.id, locale),
  ]);
  // Dezelfde vorm als een artikel uit het depot (D15), zodat beide
  // detailvensters dezelfde blokken tonen.
  const entry = loodsItemToCatalogEntry(
    { ...item, photoKeys: item.photos.map((photo) => photo.key), alternativeIds: [] },
    theokot ? 'theokot' : 'loods'
  );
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

  const teamFacts: Fact[] = team
    ? [
        {
          icon: 'pin',
          label: 'Locatie',
          value: [team.locationShelf, team.locationRack].filter(Boolean).join(', ') || 'Niet ingevuld',
        },
        {
          icon: 'checklist',
          label: 'Staat',
          value:
            team.units.length > 0
              ? `${team.units.filter((unit) => unit.condition !== 'KAPOT').length} bruikbaar van ${team.units.length}`
              : (ITEM_CONDITION_LABELS[team.condition] ?? team.condition),
          note: team.units.length === 0 ? team.conditionNote : null,
        },
        // Houdt dit item exemplaren bij, dan hoort hier per exemplaar te staan wat
        // eraan scheelt; "Werkt" op de rij zegt niets over die ene kapotte box.
        ...team.units
          .filter((unit) => unit.condition !== 'WERKT')
          .map((unit) => ({
            icon: 'alert' as const,
            label: unit.label,
            value: ITEM_CONDITION_LABELS[unit.condition] ?? unit.condition,
            note: unit.conditionNote,
          })),
      ]
    : [];

  return (
    <PageShell
      kicker={<BackLink href={catalogue}>{en ? 'Back to catalogue' : 'Terug naar de catalogus'}</BackLink>}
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
        <RequestColumns>
          <CatalogEntryBody
            entry={entry}
            categoryName={item.category?.name ?? null}
            locale={locale}
            markers={
              <>
                {theokot ? <Tag icon="cup">Theokot</Tag> : null}
                {item.isSet ? <Tag icon="box">Set</Tag> : null}
              </>
            }
          >
            {item.isSet && item.setContents.length > 0 ? (
              <Section title={en ? 'What is in the set' : 'Wat zit er in de set'}>
                <ul className="divide-y divide-vtk-navy/10 text-sm">
                  {item.setContents.map((content) => (
                    <li key={content.label} className="flex items-baseline gap-3 py-2 first:pt-0 last:pb-0">
                      <span className="w-9 shrink-0 text-right font-semibold text-vtk-ink tabular-nums">
                        {content.quantity}×
                      </span>
                      <span className="min-w-0 text-vtk-ink">{content.label}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {related.length > 0 ? (
              <Group>
                <GroupTitle title={en ? 'Often requested together' : 'Vaak samen aangevraagd'} />
                <Panel>
                  {related.map((rel) => (
                    <Row key={rel.id} href={`/materiaal/${rel.id}`} title={rel.name} />
                  ))}
                </Panel>
              </Group>
            ) : null}
          </CatalogEntryBody>

          <aside className="grid content-start gap-[22px] self-start">
            <Section>
              <div className="grid gap-4">
                <Facts
                  layout="stack"
                  items={[
                    { icon: 'box', label: en ? 'In stock' : 'In voorraad', value: item.quantity },
                    // R4/S2: enkel een externe betaalt waarborg; voor een post of
                    // werkgroep zou hier een bedrag staan dat nooit gevraagd wordt.
                    // Zie `chargesRequester` in lib/uitleen.ts.
                    chargedHere && {
                      icon: 'euro',
                      label: en ? 'Deposit' : 'Waarborg',
                      value: item.depositCents > 0 ? formatEuro(item.depositCents) : en ? 'None' : 'Geen',
                    },
                  ]}
                />
                <div className="grid">
                  <ButtonLink href={catalogue}>{en ? 'To the catalogue' : 'Naar de catalogus'}</ButtonLink>
                </div>
                <p className="kit-quiet">
                  {en
                    ? 'You request it from the catalogue; availability is checked for your dates.'
                    : 'Je vraagt het aan vanuit de catalogus; daar zie je ook of het vrij is in jouw periode.'}
                </p>
              </div>
            </Section>
            {team ? (
              <Section title={`Enkel voor ${theokot ? 'het ' : ''}${OWNER_COPY[item.owner].name.nl}`}>
                <Facts layout="stack" items={teamFacts} />
              </Section>
            ) : null}
          </aside>
        </RequestColumns>
      )}
    </PageShell>
  );
}
