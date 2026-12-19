import Link from '@vtk/ui/link';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { getLocale } from '@/lib/i18n';
import { getSession } from '@/lib/session';
import {
  availabilityDefaultWeek,
  formatDateRange,
  isoWeekNumber,
  parseDateOnly,
  startOfWeek,
  toDateInputValue,
} from '@/lib/uitleen';
import {
  availabilityCountInRange,
  availabilityForDriver,
  availabilityNoteForWeek,
  isDriver,
  isVanDriver,
  tripPreferenceForWeek,
  tripsForDriver,
} from '@/lib/uitleen-server';
import { availabilityWeekBounds } from '@/lib/availability-day';
import { AvailabilityEditor } from './availability-editor';
import { localizedTitle } from '@/lib/page-title';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * "Wanneer kan ik rijden" (V1).
 *
 * Bij `/ritten` en niet in het beheer: een chauffeur heeft geen
 * `logistiek.manage`, en dit is precies wat hij zonder beheerrechten moet kunnen.
 * Het team ziet het resultaat als lichte band in de transportplanning.
 * Enkel karchauffeurs geven hun beschikbaarheid door.
 */
export const generateMetadata = localizedTitle({ nl: 'Wanneer kan ik rijden?', en: 'When can I drive?' });

export default async function BeschikbaarheidPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const [{ week }, session, locale] = await Promise.all([searchParams, getSession(), getLocale()]);
  if (!session) return <LoginGate variant="trips" returnTo="/ritten/beschikbaarheid" />;
  const en = locale === 'en';

  const requested = week ? parseDateOnly(week) : null;
  const monday = requested ? startOfWeek(requested) : availabilityDefaultWeek();

  // Vanaf het begin van deze week, ook wat al voorbij is: een venster van
  // maandagochtend verdween anders maandagmiddag uit de week waarin het stond.
  // Vorige week enkel geteld, voor de knop die ze overneemt.
  const now = new Date();
  const { weekStart, weekEnd } = availabilityWeekBounds(monday);
  const previousWeek = availabilityWeekBounds(new Date(monday.getTime() - 7 * DAY_MS));
  const [driver, vanDriver, windows, note, previousWeekCount, trips, tripsWanted] = await Promise.all([
    isDriver(session.user.id),
    isVanDriver(session.user.id),
    availabilityForDriver(session.user.id, weekStart < now ? weekStart : now),
    availabilityNoteForWeek(session.user.id, monday),
    availabilityCountInRange(session.user.id, previousWeek.weekStart, previousWeek.weekEnd),
    tripsForDriver(session.user.id),
    tripPreferenceForWeek(session.user.id, monday),
  ]);

  const days = Array.from({ length: 7 }, (_, index) =>
    new Date(monday.getTime() + index * DAY_MS).toISOString()
  );
  const hrefFor = (target: Date) => `/ritten/beschikbaarheid?week=${toDateInputValue(target)}`;

  return (
    <PageShell
      kicker={
        <Link href="/ritten" className="hover:underline">
          ← {en ? 'Back to my trips' : 'Terug naar mijn ritten'}
        </Link>
      }
      title={en ? 'When can I drive?' : 'Wanneer kan ik rijden?'}
      compact
    >
      {!driver ? (
        <p className="rounded-[16px] border border-vtk-navy/10 bg-vtk-surface px-5 py-4 text-sm leading-7 text-vtk-body">
          {en ? 'You are not a driver for Logistics. Would you like to drive? Mail ' : 'Je bent geen chauffeur bij Logistiek. Wil je rijden? Mail '}
          <a
            href="mailto:logistiek@vtk.be"
            className="font-medium text-vtk-navy underline underline-offset-4"
          >
            logistiek@vtk.be
          </a>
          .
        </p>
      ) : !vanDriver ? (
        <p className="rounded-[16px] border border-vtk-navy/10 bg-vtk-surface px-5 py-4 text-sm leading-7 text-vtk-body">
          {en
            ? 'Only van drivers submit their availability. If you drive a car, you do not need to submit availability and will be contacted directly by Logistics.'
            : 'Enkel karchauffeurs geven hun beschikbaarheid door. Rijd je met de auto, dan hoef je niets door te geven en word je rechtstreeks gecontacteerd door Logistiek.'}
        </p>
      ) : (
        <AvailabilityEditor
          locale={locale}
          weekLabel={`${en ? 'Week' : 'Week'} ${isoWeekNumber(monday)}`}
          weekRange={formatDateRange(monday, new Date(monday.getTime() + 6 * DAY_MS), locale)}
          weekValue={toDateInputValue(monday)}
          note={note ?? ''}
          previousHref={hrefFor(new Date(monday.getTime() - 7 * DAY_MS))}
          nextHref={hrefFor(new Date(monday.getTime() + 7 * DAY_MS))}
          backHref="/ritten"
          previousWeekCount={previousWeekCount}
          tripsWanted={tripsWanted}
          days={days}
          windows={windows.map((window) => ({
            id: window.id,
            startAt: window.startAt.toISOString(),
            endAt: window.endAt.toISOString(),
            kind: window.kind,
            note: window.note,
          }))}
          // Je ritten van deze week als stip in de vakjes: wie al dinsdag van
          // twee tot vijf rijdt, ziet dat terwijl hij de week intekent.
          trips={trips
            .filter((trip) => trip.startAt < weekEnd && trip.endAt > weekStart)
            .map((trip) => ({ startAt: trip.startAt.toISOString(), endAt: trip.endAt.toISOString() }))}
        />
      )}
    </PageShell>
  );
}
