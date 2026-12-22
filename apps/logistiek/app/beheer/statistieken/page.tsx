import type { ReactNode } from 'react';
import { requireManage } from '@/lib/session';
import { activeGroups, adminVehicles, getLogistiekSettings } from '@/lib/uitleen-server';
import {
  resolvePeriod,
  transportStats,
  workingYearLabel,
  type StatsPeriodKey,
} from '@/lib/uitleen-stats';
import { currentWorkingYear, FIRST_WORKING_YEAR } from '@vtk/auth';
import { parseDateOnly, toDateInputValue } from '@/lib/uitleen';
import { TransportCharts } from './charts';
import { Disclosure } from '@/components/disclosure';
import {
  ActionButton,
  AdminHead,
  ChipLinks,
  Field,
  Section,
  SegLinks,
  Stack,
  TextLink,
  fieldClass,
} from '@/components/kit';
import { InfoTip } from '@vtk/ui/info-tip';

export const metadata = { title: 'Statistieken' };

/**
 * Wie reed er wanneer, hoelang en voor welke post (T11).
 *
 * Eén scherm en geen tabblad per vraag: de vragen hangen samen ("Onthaal vroeg
 * het meest vervoer" roept meteen "door wie werd dat gereden" op), en het
 * antwoord verschuift telkens je de periode verandert. De filters staan daarom
 * bovenaan en gelden voor alles eronder.
 *
 * De periode staat in de URL, zoals de filters van de planning: een link naar
 * "vorig werkingsjaar, enkel de kar" hoort deelbaar te zijn, en de terugknop
 * hoort te werken.
 *
 * **Wat dit scherm niet is: een afrekening.** Er staan geen bedragen, en de uren
 * zijn het geboekte venster en niet de tijd achter het stuur. Zie
 * `lib/uitleen-stats.ts`.
 */
const PERIODS: Array<{ key: StatsPeriodKey; label: string }> = [
  { key: 'jaar', label: 'Dit werkingsjaar' },
  { key: 'vorigjaar', label: 'Vorig werkingsjaar' },
  { key: 'maand', label: 'Laatste 30 dagen' },
  { key: 'aangepast', label: 'Aangepast' },
];

function isPeriodKey(value: string | undefined): value is StatsPeriodKey {
  return PERIODS.some((period) => period.key === value);
}

export default async function StatistiekenPage({
  searchParams,
}: {
  searchParams: Promise<{
    periode?: string;
    van?: string;
    tot?: string;
    voertuig?: string;
    post?: string;
  }>;
}) {
  await requireManage();
  const query = await searchParams;

  const vehicleIds = (query.voertuig ?? '').split(',').filter(Boolean);
  const groupIds = (query.post ?? '').split(',').filter(Boolean);
  const period = resolvePeriod(isPeriodKey(query.periode) ? query.periode : 'jaar', {
    from: query.van ? parseDateOnly(query.van) : null,
    to: query.tot ? parseDateOnly(query.tot) : null,
  });

  const settings = await getLogistiekSettings();
  const [stats, vehicles, groups] = await Promise.all([
    transportStats({
      from: period.from,
      to: period.to,
      vehicleIds,
      groupIds,
      maxTripHours: settings.statsMaxTripHours,
    }),
    adminVehicles(),
    activeGroups(),
  ]);

  /** Dezelfde URL met één ding anders; de rest van de keuze blijft staan. */
  const hrefWith = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams();
    const current: Record<string, string | null> = {
      periode: period.key === 'jaar' ? null : period.key,
      van: query.van ?? null,
      tot: query.tot ?? null,
      voertuig: vehicleIds.join(',') || null,
      post: groupIds.join(',') || null,
      ...changes,
    };
    for (const [key, value] of Object.entries(current)) if (value) params.set(key, value);
    const search = params.toString();
    return search ? `/beheer/statistieken?${search}` : '/beheer/statistieken';
  };

  const toggleHref = (key: 'voertuig' | 'post', ids: string[], id: string) => {
    const next = ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id];
    return hrefWith({ [key]: next.join(',') || null });
  };

  const chosenGroups = groups.filter((group) => groupIds.includes(group.id));

  const thisYear = currentWorkingYear();
  const previousYear = thisYear - 1;
  // In het eerste werkingsjaar is er geen vorig jaar: die chip was dan een
  // tweede "Werkingsjaar 26-27" die naar precies hetzelfde scherm leidde.
  const periods = PERIODS.filter((option) => option.key !== 'vorigjaar' || thisYear > FIRST_WORKING_YEAR);

  return (
    <Stack>
      <AdminHead
        title="Statistieken"
        note={`${period.label}, ${stats.totals.trips} ${stats.totals.trips === 1 ? 'rit' : 'ritten'}`}
        info={
          <InfoTip label="Wat er meetelt">
            <p>De uren zijn het geboekte venster van een rit, niet de tijd achter het stuur.</p>
            <p>
              Een rit langer dan {stats.maxTripHours} uur telt niet mee, want zo lang rijdt niemand
              {stats.totals.tooLong === 1
                ? '; dat is er 1 in deze periode, en die staat onderaan met "telt niet mee"'
                : stats.totals.tooLong > 1
                  ? `; dat zijn er ${stats.totals.tooLong} in deze periode, en ze staan onderaan met "telt niet mee"`
                  : ''}
              .
            </p>
            <p>
              <TextLink href="/beheer/instellingen">Grens aanpassen</TextLink>
            </p>
          </InfoTip>
        }
      />

      <Section>
        <div className="grid gap-4">
          <FilterRow label="Periode">
            <SegLinks
              label="Periode"
              active={period.key}
              items={periods.map((option) => ({
                key: option.key,
                href: hrefWith({ periode: option.key === 'jaar' ? null : option.key }),
                label:
                  option.key === 'jaar'
                    ? `Werkingsjaar ${workingYearLabel(thisYear)}`
                    : option.key === 'vorigjaar'
                      ? `Werkingsjaar ${workingYearLabel(previousYear)}`
                      : option.label,
              }))}
            />
            {period.key === 'aangepast' ? (
              // Een gewoon formulier met een GET: het zet twee datums in de
              // querystring, en daar hoort geen server action bij.
              <form method="get" className="mt-3 flex flex-wrap items-end gap-3">
                <input type="hidden" name="periode" value="aangepast" />
                {vehicleIds.length > 0 ? (
                  <input type="hidden" name="voertuig" value={vehicleIds.join(',')} />
                ) : null}
                {groupIds.length > 0 ? (
                  <input type="hidden" name="post" value={groupIds.join(',')} />
                ) : null}
                <Field label="Van">
                  <input
                    type="date"
                    name="van"
                    defaultValue={query.van ?? toDateInputValue(period.from)}
                    data-size="small"
                    className={fieldClass}
                  />
                </Field>
                <Field label="Tot en met">
                  <input
                    type="date"
                    name="tot"
                    defaultValue={query.tot ?? toDateInputValue(new Date(period.to.getTime() - 86_400_000))}
                    data-size="small"
                    className={fieldClass}
                  />
                </Field>
                <ActionButton type="submit" size="small">
                  Toon
                </ActionButton>
              </form>
            ) : null}
          </FilterRow>

          <FilterRow label="Voertuig" note={vehicleIds.length === 0 ? 'alle' : undefined}>
            <ChipLinks
              options={vehicles.map((vehicle) => ({
                id: vehicle.id,
                name: vehicle.nameNl,
                href: toggleHref('voertuig', vehicleIds, vehicle.id),
                active: vehicleIds.includes(vehicle.id),
              }))}
            />
          </FilterRow>

          {/* Twintig posten en werkgroepen als chips waren op een telefoon een
              half scherm (M4). Dicht, met in de kop wat er gekozen is; open
              zodra er iets gekozen is, want dan wil je het zien. */}
          <Disclosure
            variant="plain"
            open={groupIds.length > 0}
            title="Post of werkgroep"
            summary={
              chosenGroups.length === 0
                ? 'Alle posten en werkgroepen'
                : chosenGroups.map((group) => group.nameNl).join(', ')
            }
          >
            <ChipLinks
              options={groups.map((group) => ({
                id: group.id,
                name: group.nameNl,
                href: toggleHref('post', groupIds, group.id),
                active: groupIds.includes(group.id),
              }))}
            />
          </Disclosure>
        </div>
      </Section>

      <TransportCharts stats={stats} periodLabel={period.label} />
    </Stack>
  );
}

function FilterRow({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5 border-b border-vtk-navy/10 pb-4">
      <p className="text-sm font-semibold text-vtk-ink">
        {label}
        {note ? <span className="ml-1.5 font-normal text-vtk-muted">{note}</span> : null}
      </p>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

