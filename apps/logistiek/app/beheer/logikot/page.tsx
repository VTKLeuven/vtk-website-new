import Link from '@vtk/ui/link';
import { requireManage } from '@/lib/session';
import { weekOf } from '@/lib/material-list';
import {
  LOGIKOT_KIND_LABELS,
  logikotWeek,
  orderDays,
  sumProgress,
  type CheckProgress,
  type LogikotKind,
  type LogikotDay,
} from '@/lib/logikot';
import { formatDateRange, isoWeekNumber, startOfWeek, toDateInputValue } from '@/lib/uitleen';
import {
  logikotUndecided,
  logikotWeekReservations,
  type LogikotRequestView,
} from '@/lib/uitleen-server/logikot';
import {
  AdminHead,
  ButtonLink,
  Chevron,
  FoldGroup,
  Group,
  GroupTitle,
  IconLink,
  Meta,
  PeriodNav,
  Progress,
  Stack,
  Status,
  Tag,
  Tile,
  Toolbar,
  ToolbarGroup,
} from '@/components/kit';
import { WeekDownloadButton } from '@/components/week-download-button';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';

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
type EventGroup = Day['groups'][number];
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

  return (
    <Stack>
      <AdminHead
        title="Logikot"
        note={
          <>
            Week {isoWeekNumber(monday)}, {formatDateRange(monday, sunday)}
            {requests.length > 0
              ? `: ${requests.length} ${requests.length === 1 ? 'afhaling' : 'afhalingen'}`
              : ': geen afhalingen'}
          </>
        }
        actions={
          <PeriodNav
            label="Week kiezen"
            previous={{ href: weekHref(new Date(monday.getTime() - 7 * DAY_MS)), label: 'Vorige week' }}
            current={{ href: weekHref(thisMonday), label: 'Deze week', active: isThisWeek }}
            next={{ href: weekHref(new Date(monday.getTime() + 7 * DAY_MS)), label: 'Volgende week' }}
          />
        }
      />

      {/* Alles in één keer: de bladen van de week om in de browser af te
          drukken, en de PDF van de week (M15) om te downloaden of door te sturen. */}
      <Toolbar>
        <ToolbarGroup>
          {requests.length > 0 ? (
            <ButtonLink
              icon="print"
              href={`/beheer/logikot/print?week=${toDateInputValue(monday)}&afdrukken=1`}
            >
              Week afdrukken
            </ButtonLink>
          ) : null}
          <WeekDownloadButton day={monday} />
        </ToolbarGroup>
        {requests.length > 0 ? <BothChecks progress={progress} /> : null}
      </Toolbar>

      {current.map((day) => (
        <DaySection key={day.key} day={day} undecided={undecided} />
      ))}

      {past.length > 0 ? (
        <FoldGroup
          title="Eerder deze week"
          note={`${past.length} ${past.length === 1 ? 'dag' : 'dagen'}, ${pastCount} ${
            pastCount === 1 ? 'afhaling' : 'afhalingen'
          }`}
        >
          {past.map((day) => (
            <DaySection key={day.key} day={day} undecided={undecided} />
          ))}
        </FoldGroup>
      ) : null}
    </Stack>
  );
}

function requestCount(day: Day): number {
  return day.groups.reduce((sum, group) => sum + group.reservations.length, 0);
}

/** Klaar en mee onder of naast elkaar, naargelang er plaats is. */
function BothChecks({ progress }: { progress: CheckProgress }) {
  return (
    <span className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
      <Progress value={progress.klaar.done} total={progress.klaar.total} label="klaar" />
      <Progress value={progress.mee.done} total={progress.mee.total} label="mee" />
    </span>
  );
}

function DaySection({ day, undecided }: { day: Day; undecided: Undecided }) {
  const count = requestCount(day);
  const open = undecided.get(day.key);
  const headingId = `dag-${day.key}`;
  const title = dayTitle.format(day.date);

  return (
    <Group labelledBy={headingId}>
      <GroupTitle
        id={headingId}
        as="h3"
        title={
          <>
            {day.isToday ? (
              <span className="self-center">
                <Tag tone="yellow">Vandaag</Tag>
              </span>
            ) : null}
            <span className={`first-letter:uppercase ${day.isPast ? 'text-vtk-muted' : ''}`}>{title}</span>
          </>
        }
        count={count > 0 ? count : undefined}
        note={count > 0 ? undefined : 'niets af te halen'}
        action={
          count > 0 ? (
            <IconLink
              icon="print"
              href={`/beheer/logikot/print?dag=${day.key}&afdrukken=1`}
              label="Dag afdrukken"
              srLabel={`Dag afdrukken: ${title}`}
            />
          ) : null
        }
      />

      {open ? (
        <p className="kit-meta -mt-1">
          <Meta tone="warn" icon="alert">
            {open.total} {open.total === 1 ? 'aanvraag' : 'aanvragen'} voor deze dag{' '}
            {open.total === 1 ? 'is' : 'zijn'} nog niet beslist en {open.total === 1 ? 'staat' : 'staan'} hier niet
            bij:{' '}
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
          </Meta>
        </p>
      ) : null}

      {day.groups.length > 0 ? (
        <ul className="kit-panel">
          {day.groups.map((group) =>
            group.reservations.length === 1 ? (
              <li key={group.key}>
                <RequestRow request={group.reservations[0]} group={group} />
              </li>
            ) : (
              <EventItem key={group.key} group={group} dayKey={day.key} />
            )
          )}
        </ul>
      ) : null}
    </Group>
  );
}

/** De naam van het evenement, als kop zonder een blok in de link te zetten. */
function EventName({ children }: { children: string }) {
  return (
    <span role="heading" aria-level={4} className="kit-title">
      {children}
    </span>
  );
}

function PlaceMeta({ group }: { group: EventGroup }) {
  return (
    <>
      {group.location ? (
        <Meta icon="pin" label="Plaats">
          {group.location}
        </Meta>
      ) : null}
      {group.eventId ? null : <Meta icon="unlink">Zonder evenement</Meta>}
    </>
  );
}

/**
 * Een evenement met meer dan één aanvraag: een regel die alles samen opent, en
 * eronder de aanvragen, elk met een eigen lijst.
 */
function EventItem({ group, dayKey }: { group: EventGroup; dayKey: string }) {
  const progress = sumProgress(group.reservations.map((request) => request.progress));
  const together = group.eventId ? `/beheer/logikot/evenement/${group.eventId}?dag=${dayKey}` : null;
  const head = (
    <>
      <span className="kit-lead">
        <Tile icon="event" />
      </span>
      <span className="kit-main">
        <span className="kit-title-line">
          <EventName>{group.name}</EventName>
          <Tag>{group.reservations.length} aanvragen</Tag>
        </span>
        <span className="kit-meta">
          <PlaceMeta group={group} />
        </span>
      </span>
      <span className="kit-side">
        <BothChecks progress={progress} />
      </span>
    </>
  );

  return (
    <li>
      <div className="kit-item" data-lead="" data-tools={together ? '' : undefined} data-actions={together ? '' : undefined}>
        {together ? (
          <Link
            href={together}
            className="kit-row"
            data-lead=""
            data-side=""
            data-end=""
            aria-label={`Openen: alle aanvragen van ${group.name} samen`}
          >
            {head}
            <Chevron direction="right" />
          </Link>
        ) : (
          <div className="kit-row" data-lead="" data-side="">
            {head}
          </div>
        )}
        {together ? (
          <span className="kit-item-actions">
            <IconLink
              icon="print"
              href={`/beheer/logikot/print?evenement=${group.eventId}&dag=${dayKey}`}
              label="Afdrukken: alle aanvragen"
              srLabel={`Afdrukken: alle aanvragen van ${group.name}`}
            />
          </span>
        ) : null}
      </div>
      <ul className="border-t border-vtk-navy/10 sm:pl-[72px] [&>*+*]:border-t [&>*+*]:border-vtk-navy/10">
        {group.reservations.map((request) => (
          <li key={request.id}>
            <RequestRow request={request} />
          </li>
        ))}
      </ul>
    </li>
  );
}

const KIND_ICONS: Record<LogikotKind, IconName> = { loods: 'material', depot: 'building', flesserke: 'bottle' };

/**
 * Eén aanvraag: de hele rij opent de lijst om aan te tikken. Met `group` staat
 * ze op zichzelf en draagt ze de naam van het evenement; onder een evenement met
 * meer aanvragen volstaat wie het vroeg.
 */
function RequestRow({ request, group }: { request: LogikotRequestView; group?: EventGroup }) {
  const pickedUp = request.pickedUpLabel !== null;
  return (
    <div className="kit-item" data-lead={group ? '' : undefined} data-tools="" data-actions="">
      <Link
        href={`/beheer/logikot/${request.id}`}
        className="kit-row"
        data-lead={group ? '' : undefined}
        data-mid=""
        data-side=""
        data-end=""
      >
        {group ? (
          <span className="kit-lead">
            <Tile icon={pickedUp ? 'check' : request.delivery ? 'van' : 'box'} tone={pickedUp ? 'quiet' : undefined} />
          </span>
        ) : null}
        <span className="kit-main">
          <span className="kit-title-line">
            {group ? (
              <>
                <EventName>{group.name}</EventName>
                <Tag srPrefix="voor ">{request.requester}</Tag>
              </>
            ) : (
              <span className="kit-title">{request.requester}</span>
            )}
          </span>
          <span className="kit-meta">
            {request.pickupPartLabel ? (
              <Meta strong icon="clock">
                {request.pickupPartLabel}
              </Meta>
            ) : null}
            <Meta icon="person" label="Aanvrager">
              {request.userName}
            </Meta>
            {group ? <PlaceMeta group={group} /> : null}
            {request.delivery ? <Meta icon="van">Levering</Meta> : null}
          </span>
        </span>
        <span className="kit-mid">
          <Contents request={request} />
        </span>
        <span className="kit-side">
          {pickedUp ? <Status tone="done">{request.pickedUpLabel}</Status> : <BothChecks progress={request.progress} />}
        </span>
        <Chevron direction="right" />
      </Link>
      <span className="kit-item-actions">
        <IconLink
          icon="print"
          href={`/beheer/aanvragen/${request.id}/print`}
          label="Afdrukken"
          srLabel={`Afdrukken: ${request.eventName}, ${request.requester}`}
        />
      </span>
    </div>
  );
}

/** Wat er mee moet, per plek waar het ligt. */
function Contents({ request }: { request: LogikotRequestView }) {
  if (request.sections.length === 0) {
    return <span className="text-vtk-muted">Er gaat niets mee: elke lijn is niet toegekend.</span>;
  }
  return (
    <span className="grid gap-1.5">
      {request.sections.map((section) => (
        <span key={section.kind} className="grid gap-0.5">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-vtk-muted">
            <LogisticsIcon name={KIND_ICONS[section.kind]} className="h-3.5 w-3.5" />
            {LOGIKOT_KIND_LABELS[section.kind]}
          </span>
          <span className="grid gap-0.5">
            {section.lines.map((line) => (
              <span key={line.id} className={line.mee.done ? 'text-vtk-muted' : undefined}>
                <span className="font-semibold tabular-nums text-vtk-ink">{line.quantity}×</span> {line.name}
                {line.mee.done || line.klaar.done ? (
                  <span className="ml-1.5 whitespace-nowrap text-xs font-semibold text-vtk-success">
                    <LogisticsIcon name="check" className="mr-0.5 inline h-3 w-3 align-[-1px]" strokeWidth={2.6} />
                    {line.mee.done ? 'mee' : 'klaar'}
                  </span>
                ) : null}
              </span>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}
