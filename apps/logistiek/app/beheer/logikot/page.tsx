import Link from '@vtk/ui/link';
import { requireManage } from '@/lib/session';
import { weekOf } from '@/lib/material-list';
import {
  isComplete,
  LOGIKOT_KIND_LABELS,
  logikotWeek,
  orderDays,
  sumProgress,
  type CheckProgress,
  type LogikotDay,
  type Progress,
} from '@/lib/logikot';
import { formatDateRange, isoWeekNumber, startOfWeek, toDateInputValue } from '@/lib/uitleen';
import {
  logikotUndecided,
  logikotWeekReservations,
  type LogikotRequestView,
} from '@/lib/uitleen-server/logikot';
import { WeekDownloadButton } from '@/components/week-download-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import { IconLink } from '@/components/ui/icon-link';

export const metadata = { title: 'Logikot' };

/**
 * Logikot (M28): wat er deze week de loods uit moet, per dag en per evenement,
 * met loods, depot en flesserke samen. Van hieruit open je de digitale lijst
 * om aan te tikken, of druk je het blad af: per aanvraag, per dag of de hele
 * week. Zie `docs/design-decisions.md`, "Logikot".
 *
 * Enkel wat beslist is (goedgekeurd of al afgehaald), zoals de afdruk per dag:
 * wat nog niet goedgekeurd is, zet je niet klaar. Dat staat er wel als stille
 * teller bij de dag, met een link naar waar het beslist wordt.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const dayTitle = new Intl.DateTimeFormat('nl-BE', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

function weekHref(monday: Date) {
  return `/beheer/logikot?week=${toDateInputValue(monday)}`;
}

type Day = LogikotDay<LogikotRequestView>;
type Undecided = Map<string, { total: number; flesserkeOnly: number }>;

export default async function LogikotPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  await requireManage();
  const { week } = await searchParams;
  const { monday, sunday, nextMonday } = weekOf(week);
  const [requests, undecided] = await Promise.all([
    logikotWeekReservations(monday, nextMonday),
    logikotUndecided(monday, nextMonday),
  ]);
  const days = logikotWeek(monday, requests);
  const { current, past } = orderDays(days);
  const thisMonday = startOfWeek();
  const isThisWeek = monday.getTime() === thisMonday.getTime();
  const progress = sumProgress(requests.map((request) => request.progress));
  const pastCount = past.reduce((sum, day) => sum + requestCount(day), 0);

  const navLink =
    'inline-flex min-h-10 items-center rounded-full border border-vtk-navy/15 px-3 py-1.5 font-medium text-vtk-ink transition hover:border-vtk-navy/40';
  const navCurrent =
    'inline-flex min-h-10 items-center rounded-full border border-vtk-navy bg-vtk-navy px-3 py-1.5 font-semibold text-vtk-on-emphasis';

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-vtk-ink">Logikot, week {isoWeekNumber(monday)}</h2>
          <p className="text-sm text-vtk-muted">
            {formatDateRange(monday, sunday)}
            {requests.length > 0 ? (
              <>
                {' · '}
                {requests.length} {requests.length === 1 ? 'afhaling' : 'afhalingen'} ·{' '}
                <ProgressText progress={progress} />
              </>
            ) : null}
          </p>
        </div>
        <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Week kiezen">
          <Link href={weekHref(new Date(monday.getTime() - 7 * DAY_MS))} className={navLink}>
            ← Vorige
          </Link>
          <Link
            href={weekHref(thisMonday)}
            aria-current={isThisWeek ? 'true' : undefined}
            className={isThisWeek ? navCurrent : navLink}
          >
            Deze week
          </Link>
          <Link href={weekHref(new Date(monday.getTime() + 7 * DAY_MS))} className={navLink}>
            Volgende →
          </Link>
        </nav>
      </div>

      {/* Alles in één keer: de bladen van de week om in de browser af te
          drukken, en de PDF van de week (M15) om te downloaden of door te sturen. */}
      <div className="flex flex-wrap items-center gap-3">
        {requests.length > 0 ? (
          <Link
            href={`/beheer/logikot/print?week=${toDateInputValue(monday)}&afdrukken=1`}
            className="inline-flex min-h-10 items-center gap-2 rounded-full bg-vtk-navy px-4 py-2 text-sm font-semibold text-vtk-on-emphasis transition hover:bg-vtk-ink"
          >
            <LogisticsIcon name="print" className="h-4 w-4" />
            Week afdrukken
          </Link>
        ) : null}
        <WeekDownloadButton day={monday} />
      </div>

      {current.map((day) => (
        <DaySection key={day.key} day={day} undecided={undecided} />
      ))}

      {past.length > 0 ? (
        <details className="group border-t border-vtk-navy/15 pt-3">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-vtk-muted [&::-webkit-details-marker]:hidden">
            <LogisticsIcon name="chevron" className="h-4 w-4 -rotate-90 transition-transform group-open:rotate-0 motion-reduce:transition-none" />
            Eerder deze week: {past.length} {past.length === 1 ? 'dag' : 'dagen'},{' '}
            {pastCount} {pastCount === 1 ? 'afhaling' : 'afhalingen'}
          </summary>
          <div className="mt-4 grid gap-6">
            {past.map((day) => (
              <DaySection key={day.key} day={day} undecided={undecided} />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function requestCount(day: Day): number {
  return day.groups.reduce((sum, group) => sum + group.reservations.length, 0);
}

function ProgressText({ progress }: { progress: CheckProgress }) {
  return (
    <span className="tabular-nums">
      {progress.klaar.done}/{progress.klaar.total} klaar · {progress.mee.done}/{progress.mee.total} mee
    </span>
  );
}

function DaySection({ day, undecided }: { day: Day; undecided: Undecided }) {
  const count = requestCount(day);
  const open = undecided.get(day.key);
  const headingId = `dag-${day.key}`;
  const progress = sumProgress(day.groups.flatMap((group) => group.reservations.map((request) => request.progress)));

  return (
    <section aria-labelledby={headingId} className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-vtk-navy/15 pb-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3
            id={headingId}
            className={`flex items-center gap-2 font-semibold text-vtk-ink ${day.isToday ? 'text-lg' : 'text-base'} ${
              day.isPast ? 'text-vtk-muted' : ''
            }`}
          >
            {day.isToday ? (
              <span className="rounded-full bg-vtk-yellow px-2 py-0.5 text-xs font-semibold text-vtk-on-yellow">
                Vandaag
              </span>
            ) : null}
            <span className="first-letter:uppercase">{dayTitle.format(day.date)}</span>
          </h3>
          {count > 0 ? (
            <p className="text-sm text-vtk-muted">
              {count} {count === 1 ? 'afhaling' : 'afhalingen'} · <ProgressText progress={progress} />
            </p>
          ) : (
            <p className="text-sm text-vtk-muted">Niets af te halen.</p>
          )}
        </div>
        {count > 0 ? (
          <Link
            href={`/beheer/logikot/print?dag=${day.key}&afdrukken=1`}
            className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
          >
            <LogisticsIcon name="print" className="h-4 w-4" />
            Dag afdrukken
          </Link>
        ) : null}
      </div>

      {open ? (
        <p className="grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-2 text-sm text-vtk-warn">
          <LogisticsIcon name="alert" className="mt-0.5 h-4 w-4" />
          <span>
            {open.total} {open.total === 1 ? 'aanvraag voor deze dag is' : 'aanvragen voor deze dag zijn'} nog niet
            beslist en {open.total === 1 ? 'staat' : 'staan'} hier niet bij:{' '}
            {open.total > open.flesserkeOnly ? (
              <Link href="/beheer/aanvragen" className="font-semibold underline underline-offset-4">
                Materiaalaanvragen
              </Link>
            ) : null}
            {open.total > open.flesserkeOnly && open.flesserkeOnly > 0 ? ', ' : null}
            {open.flesserkeOnly > 0 ? (
              <Link href="/beheer/flesserke/aanvragen" className="font-semibold underline underline-offset-4">
                Flesserke-aanvragen
              </Link>
            ) : null}
          </span>
        </p>
      ) : null}

      {day.groups.length > 0 ? (
        <ul className="grid items-start gap-3 2xl:grid-cols-2">
          {day.groups.map((group) => (
            <li key={group.key} className="rounded-[16px] border border-vtk-navy/15 bg-vtk-surface">
              <div className="flex items-start justify-between gap-3 border-b border-vtk-navy/10 px-4 py-3">
                <div className="min-w-0">
                  <h4 className="font-semibold text-vtk-ink">{group.name}</h4>
                  <p className="text-xs text-vtk-muted">
                    {[group.location, group.eventId ? null : 'zonder evenement', group.reservations.length > 1 ? `${group.reservations.length} aanvragen` : null]
                      .filter(Boolean)
                      .join(' · ') || 'geen locatie'}
                  </p>
                </div>
                {group.eventId && group.reservations.length > 1 ? (
                  <div className="flex shrink-0 gap-1.5">
                    <IconLink
                      href={`/beheer/logikot/evenement/${group.eventId}?dag=${day.key}`}
                      label="Openen: alle aanvragen samen"
                      srLabel={`Openen: alle aanvragen van ${group.name} samen`}
                    >
                      <LogisticsIcon name="checklist" className="h-[18px] w-[18px]" />
                    </IconLink>
                    <IconLink
                      href={`/beheer/logikot/print?evenement=${group.eventId}&dag=${day.key}`}
                      label="Afdrukken: alle aanvragen"
                      srLabel={`Afdrukken: alle aanvragen van ${group.name}`}
                    >
                      <LogisticsIcon name="print" className="h-[18px] w-[18px]" />
                    </IconLink>
                  </div>
                ) : null}
              </div>
              <ul className="divide-y divide-vtk-navy/10">
                {group.reservations.map((request) => (
                  <RequestItem key={request.id} request={request} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function ProgressBadge({ label, progress }: { label: string; progress: Progress }) {
  const complete = isComplete(progress);
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums ${
        complete ? 'font-semibold text-vtk-ink' : 'text-vtk-muted'
      }`}
    >
      {complete ? <LogisticsIcon name="check" className="h-3.5 w-3.5 text-vtk-success" /> : null}
      {progress.done}/{progress.total} {label}
    </span>
  );
}

function RequestItem({ request }: { request: LogikotRequestView }) {
  const pickedUp = request.pickedUpLabel !== null;
  return (
    <li className="grid gap-2 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/beheer/logikot/${request.id}`}
            className="font-semibold text-vtk-ink underline decoration-vtk-yellow underline-offset-4"
          >
            {request.requester}
          </Link>
          <span className="text-sm text-vtk-muted">
            {' '}
            · {request.userName}
            {request.pickupPartLabel ? ` · ${request.pickupPartLabel}` : ''}
          </span>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            {pickedUp ? (
              <span className="inline-flex items-center gap-1 font-semibold text-vtk-success">
                <LogisticsIcon name="check" className="h-3.5 w-3.5" />
                {request.pickedUpLabel}
              </span>
            ) : (
              <>
                <ProgressBadge label="klaar" progress={request.progress.klaar} />
                <ProgressBadge label="mee" progress={request.progress.mee} />
              </>
            )}
            {request.delivery ? <span className="text-vtk-muted">Levering</span> : null}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <IconLink
            href={`/beheer/logikot/${request.id}`}
            label="Openen: klaarzetten en meegeven"
            srLabel={`Openen: ${request.eventName}, ${request.requester}`}
          >
            <LogisticsIcon name="checklist" className="h-[18px] w-[18px]" />
          </IconLink>
          <IconLink
            href={`/beheer/aanvragen/${request.id}/print`}
            label="Afdrukken"
            srLabel={`Afdrukken: ${request.eventName}, ${request.requester}`}
          >
            <LogisticsIcon name="print" className="h-[18px] w-[18px]" />
          </IconLink>
        </div>
      </div>

      {request.sections.length === 0 ? (
        <p className="text-sm text-vtk-muted">Er gaat niets mee: elke lijn is niet toegekend.</p>
      ) : (
        <div className="grid gap-x-6 gap-y-2 sm:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))]">
          {request.sections.map((section) => (
            <div key={section.kind} className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-vtk-muted">
                {LOGIKOT_KIND_LABELS[section.kind]}
              </p>
              <ul className="mt-0.5 grid gap-0.5 text-sm">
                {section.lines.map((line) => (
                  <li key={line.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-2">
                    <span className="text-right font-semibold tabular-nums text-vtk-ink">{line.quantity}×</span>
                    <span className={line.mee.done ? 'text-vtk-muted' : 'text-vtk-body'}>
                      {line.name}
                      {line.mee.done ? (
                        <span className="ml-1 whitespace-nowrap text-xs">
                          <LogisticsIcon name="check" className="inline h-3 w-3 align-[-1px]" /> mee
                        </span>
                      ) : line.klaar.done ? (
                        <span className="ml-1 whitespace-nowrap text-xs text-vtk-muted">klaar</span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </li>
  );
}
