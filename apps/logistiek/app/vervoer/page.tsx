import Link from '@vtk/ui/link';
import { Facts, Section } from '@/components/kit';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';
import { ExternClosed } from '@/components/extern-closed';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { externalRequestsBlocked, getSession, requestsAsExternal } from '@/lib/session';
import { copy, getLocale } from '@/lib/i18n';
import { eventOptions, pricingModeLabel, formatEuro } from '@/lib/uitleen';
import { getLogistiekSettings, requestableVehicles, selectableEvents } from '@/lib/uitleen-server';
import { getPublicCopy } from '@/lib/public-copy';
import { requesterOptions } from '@/app/materiaal/event-values';
import { RequestColumns } from '@/app/materiaal/form-parts';
import { vehicleIconName } from '@/lib/vehicle-icon';
import { VanRequestForm } from './request-form';
import { localizedTitle } from '@/lib/page-title';

export const generateMetadata = localizedTitle({ nl: copy.nl.navVan, en: copy.en.navVan });

export default async function VervoerPage() {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  const t = copy[locale];
  if (!session) {
    return <LoginGate variant="van" returnTo="/vervoer" />;
  }
  const en = locale === 'en';

  // Zelfde regel als bij materiaal (B3/E3): een externe krijgt de evenementen
  // niet te zien, en ze worden hier dus ook niet opgehaald.
  const external = requestsAsExternal(session);
  const [vehicles, content, events, settings] = await Promise.all([
    requestableVehicles(),
    getPublicCopy(locale),
    external ? Promise.resolve([]) : selectableEvents(session.groups.map((g) => g.id)),
    getLogistiekSettings(),
  ]);
  // S1: de tarieven en de bezetting blijven staan, het formulier niet. Zonder
  // die twee zou "mail logistiek@vtk.be" komen zonder dat je weet wat er rijdt.
  const blocked = externalRequestsBlocked(session, settings);

  const goodToKnow: Array<{ icon: IconName; text: string }> = [
    { icon: 'driver' as const, text: content.vanDriverInfo },
    { icon: 'clock' as const, text: content.vanTimingInfo },
    { icon: 'euro' as const, text: content.vanPaymentInfo },
  ].filter((entry) => Boolean(entry.text));

  return (
    <PageShell
      title={
        <>
          {t.pageVanTitle} {t.pageVanAccent}
        </>
      }
      action={
        <Link href="/vervoer/planning" className="logistics-head-button">
          <LogisticsIcon name="planning" className="h-4 w-4" />
          {en ? 'When is a vehicle free?' : 'Wanneer is een voertuig vrij?'}
        </Link>
      }
    >
      <RequestColumns>
        {blocked ? (
          <div className="min-w-0">
            <ExternClosed locale={locale} />
          </div>
        ) : (
          <VanRequestForm
            locale={locale}
            groups={requesterOptions(session.groups, locale)}
            vehicles={vehicles.map((v) => ({
              id: v.id,
              name: en ? v.nameEn : v.nameNl,
              icon: vehicleIconName(v),
            }))}
            draftKey={`vervoer:${session.user.id}`}
            events={external ? undefined : eventOptions(events, locale)}
          />
        )}

        <aside className="grid content-start gap-[22px] self-start">
          {goodToKnow.length > 0 ? (
            <Section title={en ? 'Good to know' : 'Goed om te weten'}>
              <ul className="grid gap-3 text-sm leading-6 text-vtk-body">
                {goodToKnow.map((entry) => (
                  <li key={entry.icon} className="flex gap-2.5">
                    <LogisticsIcon name={entry.icon} className="mt-1 h-4 w-4 shrink-0 text-vtk-muted" />
                    <span>{entry.text}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
          <Section title={en ? 'Rates' : 'Tarieven'}>
            <Facts
              layout="stack"
              items={vehicles.map((v) => ({
                icon: vehicleIconName(v),
                label: en ? v.nameEn : v.nameNl,
                value:
                  v.pricingMode === 'FREE'
                    ? en
                      ? 'Free'
                      : 'Gratis'
                    : `${formatEuro(v.rateCents)} ${pricingModeLabel(v.pricingMode, locale).toLowerCase()}`,
              }))}
            />
          </Section>
        </aside>
      </RequestColumns>
    </PageShell>
  );
}
