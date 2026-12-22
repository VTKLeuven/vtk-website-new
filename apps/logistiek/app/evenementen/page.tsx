import { LoginGate } from '@/components/login-gate';
import {
  ButtonLink,
  DateTile,
  Empty,
  FoldGroup,
  Group,
  GroupTitle,
  Meta,
  Panel,
  Row,
  Stack,
  Tag,
  Tile,
} from '@/components/kit';
import { PageShell } from '@/components/page-shell';
import { getSession } from '@/lib/session';
import { monthTitle, shortDay, tileDay } from '@/lib/kit-dates';
import { eventRequestLines, formatBrusselsTime, toBrusselsDateValue } from '@/lib/uitleen';
import { memberEvents } from '@/lib/uitleen-server';
import { getLocale, copy } from '@/lib/i18n';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { localizedTitle } from '@/lib/page-title';

export const generateMetadata = localizedTitle({ nl: copy.nl.navEvents, en: copy.en.navEvents });

/** Hoeveel regels per evenement in de lijst; de rest staat op de detailpagina. */
const SHOWN_LINES = 3;

type MemberEvent = Awaited<ReturnType<typeof memberEvents>>[number];

/** Wat de tegel nog niet zegt: "20:00 tot 23:00", of de einddag wanneer het langer duurt. */
function when(event: MemberEvent & { startAt: Date }, locale: LogistiekLocale): string | null {
  const until = locale === 'en' ? 'to' : 'tot';
  const start = event.startTimeKnown ? formatBrusselsTime(event.startAt, locale) : null;
  if (!event.endAt) return start;
  if (toBrusselsDateValue(event.startAt) !== toBrusselsDateValue(event.endAt)) {
    const first = shortDay(event.startAt, locale);
    return `${start ? `${first}, ${start}` : first} ${until} ${shortDay(event.endAt, locale)}`;
  }
  return start ? `${start} ${until} ${formatBrusselsTime(event.endAt, locale)}` : null;
}

/**
 * De evenementen van je post of werkgroep (N5).
 *
 * /beheer/evenementen bestond al voor Logistiek, maar een postverantwoordelijke
 * had geen enkel scherm waar alles van één evenement samen stond: hij zag drie
 * losse aanvragen onder "Mijn aanvragen" en moest zelf onthouden dat ze bij
 * elkaar hoorden.
 *
 * Per evenement staat elke aanvraag op een eigen regel, met moment en stand
 * (F6.13); "2× transport" zei niet wanneer, met welk voertuig of of het al
 * goedgekeurd was, en telde een heen- en terugrit als twee.
 */
export default async function EvenementenPage() {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) return <LoginGate variant="reservations" returnTo="/evenementen" />;
  const en = locale === 'en';

  const events = await memberEvents(
    session.user.id,
    session.groups.map((group) => group.id)
  );

  const today = toBrusselsDateValue(new Date());
  const hasDate = (event: MemberEvent): event is MemberEvent & { startAt: Date } => event.startAt !== null;
  const dated = events.filter(hasDate);
  const isPast = (event: MemberEvent & { startAt: Date }) => toBrusselsDateValue(event.endAt ?? event.startAt) < today;
  // De query geeft het laatste eerst; wat komt, lees je in de andere richting.
  const coming = dated.filter((event) => !isPast(event)).sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const past = dated.filter(isPast);
  const undated = events.filter((event) => !hasDate(event));

  const byMonth = (list: Array<MemberEvent & { startAt: Date }>) => {
    const months = new Map<string, Array<MemberEvent & { startAt: Date }>>();
    for (const event of list) {
      const title = monthTitle(event.startAt, locale);
      months.set(title, [...(months.get(title) ?? []), event]);
    }
    return [...months];
  };

  const row = (event: MemberEvent, isOver = false) => {
    // Het depot van de provincie telt mee als materiaal: anders staat er "nog
    // niets aangevraagd" bij wie enkel daar iets vroeg.
    const reservations = event.reservations.map((reservation) => ({
      ...reservation,
      lines: [...reservation.lines, ...reservation.depotLines],
    }));
    const requests = eventRequestLines({ ...event, reservations }, locale);
    // `eventRequestLines` geeft eerst het materiaal, dan flesserke, dan de ritten.
    const material = reservations.filter((reservation) => reservation.lines.length > 0).length;
    const drinks = reservations.filter((reservation) => reservation.flesserkeLines.length > 0).length;
    const moment = hasDate(event) ? when(event, locale) : null;
    return (
      <Row
        key={event.id}
        href={`/evenementen/${event.id}`}
        lead={
          event.startAt ? (
            <DateTile
              day={tileDay(event.startAt, locale)}
              today={!isOver && toBrusselsDateValue(event.startAt) === today}
              past={isOver}
            />
          ) : (
            <Tile icon="event" tone="quiet" />
          )
        }
        title={event.name}
        tags={event.group ? <Tag srPrefix={en ? 'of ' : 'van '}>{en ? event.group.nameEn : event.group.nameNl}</Tag> : null}
        meta={
          <>
            {moment ? (
              <Meta icon="clock" strong label={en ? 'When' : 'Wanneer'}>
                {moment}
              </Meta>
            ) : null}
            <Meta icon="pin" label={en ? 'Where' : 'Locatie'}>
              {event.location || (en ? 'no location yet' : 'nog geen locatie')}
            </Meta>
          </>
        }
        middle={
          <span className="grid gap-1">
            {requests.length === 0 ? (
              <span className="text-vtk-muted">{en ? 'Nothing requested yet' : 'Nog niets aangevraagd'}</span>
            ) : (
              requests.slice(0, SHOWN_LINES).map((line, index) => (
                <Meta
                  key={`${index}-${line}`}
                  icon={index < material ? 'material' : index < material + drinks ? 'bottle' : 'van'}
                >
                  {line}
                </Meta>
              ))
            )}
            {requests.length > SHOWN_LINES ? (
              <span className="text-[13px] text-vtk-muted">
                {en ? `and ${requests.length - SHOWN_LINES} more` : `en ${requests.length - SHOWN_LINES} meer`}
              </span>
            ) : null}
          </span>
        }
        dim={isOver}
      />
    );
  };

  return (
    <PageShell title={en ? 'My events' : 'Mijn evenementen'}>
      <Stack>
        {events.length === 0 ? (
          <Empty
            action={
              <ButtonLink href="/materiaal" size="small" icon="material">
                {copy[locale].homeMaterial}
              </ButtonLink>
            }
          >
            {en
              ? 'No events yet. You create one while requesting equipment or transport, under "Part of an event?".'
              : 'Nog geen evenementen. Je maakt er een aan bij het aanvragen van materiaal of transport, onder "Hoort dit bij een evenement?".'}
          </Empty>
        ) : null}

        {byMonth(coming).map(([title, list]) => (
          <Group key={title} labelledBy={`maand-${title.replace(' ', '-')}`}>
            <GroupTitle id={`maand-${title.replace(' ', '-')}`} title={title} />
            <Panel>{list.map((event) => row(event))}</Panel>
          </Group>
        ))}

        {undated.length > 0 ? (
          <Group labelledBy="zonder-datum">
            <GroupTitle
              id="zonder-datum"
              title={en ? 'No date yet' : 'Nog geen datum'}
              note={en ? 'open one to fill it in' : 'open er een om ze in te vullen'}
            />
            <Panel>{undated.map((event) => row(event))}</Panel>
          </Group>
        ) : null}

        {past.length > 0 ? (
          <FoldGroup title={en ? 'Past' : 'Voorbij'} count={past.length} open={coming.length + undated.length === 0}>
            {byMonth(past).map(([title, list]) => (
              <div key={title} className="kit-group">
                <h3 className="kit-month-title">{title}</h3>
                <Panel>{list.map((event) => row(event, true))}</Panel>
              </div>
            ))}
          </FoldGroup>
        ) : null}
      </Stack>
    </PageShell>
  );
}
