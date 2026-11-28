import { InteractiveRow } from "@/components/ticketing/admin/InteractiveRow";
import Link from "@/components/ui/Link";
import { notFound } from "next/navigation";
import { prisma } from "@vtk/db";
import { hasPermission } from "@vtk/auth";
import { ArrowRight, BarChart3, FileText, Filter, LayoutTemplate, Plus, Search, Tickets, MapPin } from "lucide-react";
import { hasLocale } from "@/lib/locale";
import { getAuthorizationPreview, requireSession } from "@/lib/session";
import { hasLiveTicketManageAll } from "@/lib/ticketing/authorization";
import { AdminEmptyState } from "@/components/ticketing/admin/AdminEmptyState";
import { PrivateBadge, StatusBadge } from "@/components/ticketing/admin/StatusBadge";
import {
  formatDateTime,
  formatNumber,
  statusLabel,
  ticketBase,
  type AdminLocale,
} from "@/components/ticketing/admin/format";

const EVENT_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "SALES_PAUSED",
  "SALES_CLOSED",
  "CANCELLED",
  "ARCHIVED",
] as const;

export default async function TicketAdminOverview({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; status?: string; timing?: string }>;
}) {
  const [{ locale: localeParam }, filters] = await Promise.all([params, searchParams]);
  if (!hasLocale(localeParam)) notFound();
  const locale: AdminLocale = localeParam;
  const session = await requireSession();
  const preview = await getAuthorizationPreview();
  const canManageAll = preview
    ? hasPermission(session, "tickets.manageAll")
    : await hasLiveTicketManageAll(session.user.id, session.user.isSuperAdmin);
  // De posten van dit werkingsjaar staan al in de sessie; een tweede query naar
  // `GroupMembership` leverde hier enkel een kans op dat de twee uiteenlopen.
  const allGroupIds = session.groups.map((group) => group.id);
  const leadGroupIds = session.groups
    .filter((group) => group.role === "LEAD")
    .map((group) => group.id);
  // Een knop tonen mag op de sessie-snapshot varen; de server action checkt het
  // recht live opnieuw. Lid zijn van een post volstaat: of `tickets.create`
  // enkel voor de verantwoordelijke geldt, bepaalt de post met de `kind` van
  // haar rolgrant, niet deze pagina.
  const canCreate =
    canManageAll || (hasPermission(session, "tickets.create") && allGroupIds.length > 0);
  const canManageTemplates = hasPermission(session, "tickets.templates");

  const events = await prisma.ticketEvent.findMany({
    where: canManageAll
      ? undefined
      : {
          OR: [
            ...(preview ? [] : [{ userGrants: { some: { userId: session.user.id } } }]),
            {
              groupGrants: {
                some: { groupId: { in: allGroupIds }, scope: "ALL_MEMBERS" },
              },
            },
            {
              groupGrants: {
                some: { groupId: { in: leadGroupIds }, scope: "LEADS_ONLY" },
              },
            },
          ],
        },
    include: {
      ownerGroup: true,
      inventoryPools: { select: { capacity: true, soldCount: true } },
      _count: { select: { orders: true, tickets: true } },
    },
    orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }],
    take: 500,
  });

  const now = new Date();
  const query = filters.q?.trim().toLocaleLowerCase(locale === "nl" ? "nl-BE" : "en-BE") ?? "";
  const selectedStatus = EVENT_STATUSES.includes(filters.status as (typeof EVENT_STATUSES)[number])
    ? filters.status
    : "";
  // Standaard enkel wat nog moet komen of nu loopt: een afgelopen event is
  // afgehandeld, en na een paar maanden duwde de lijst van oude events de
  // lopende verkoop onder de vouw. Wie terug wil kijken, kiest "Afgelopen" of
  // "Alle evenementen". Een event telt als afgelopen zodra het voorbij is
  // (`endsAt`), niet zodra het begint: tijdens de cantus zelf staat ze er nog.
  const selectedTiming = ["upcoming", "past", "all"].includes(filters.timing ?? "")
    ? filters.timing!
    : "upcoming";
  const visibleEvents = events.filter((event) => {
    const searchable = [
      event.titleNl,
      event.titleEn,
      event.slug,
      event.location,
      event.ownerGroup.nameNl,
      event.ownerGroup.nameEn,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase(locale === "nl" ? "nl-BE" : "en-BE");
    if (query && !searchable.includes(query)) return false;
    if (selectedStatus && event.status !== selectedStatus) return false;
    if (selectedTiming === "upcoming" && event.endsAt < now) return false;
    if (selectedTiming === "past" && event.endsAt >= now) return false;
    return true;
  });
  // Hoeveel er wegvalt enkel door de standaardperiode, zodat de lijst zegt dat
  // er meer is in plaats van stil te verbergen.
  const hiddenPast =
    selectedTiming === "upcoming"
      ? events.filter((event) => event.endsAt < now).length
      : 0;
  const showAllHref = `${ticketBase(locale)}/admin/tickets?${new URLSearchParams({
    ...(filters.q ? { q: filters.q } : {}),
    ...(selectedStatus ? { status: selectedStatus } : {}),
    timing: "all",
  })}`;

  const base = ticketBase(locale);

  return (
    <div className="ticket-admin-page">
      <div className="ticket-admin-page-head">
        <div>
          <h1>{locale === "nl" ? "Tickets" : "Tickets"}</h1>
          <p>
            {locale === "nl"
              ? "Verkoop, deelnemers en toegang per evenement."
              : "Sales, attendees and access for each event."}
          </p>
        </div>
        <div className="ticket-admin-actions">
          {events.length > 0 ? (
            <Link className="ticket-admin-button" href={`${base}/admin/tickets/statistieken`}>
              <BarChart3 aria-hidden="true" size={16} />
              {locale === "nl" ? "Statistieken" : "Statistics"}
            </Link>
          ) : null}
          {canManageTemplates ? (
            <Link className="ticket-admin-button" href={`${base}/admin/tickets/sjablonen`}>
              <LayoutTemplate aria-hidden="true" size={16} />
              {locale === "nl" ? "Sjablonen" : "Templates"}
            </Link>
          ) : null}
          {canManageAll ? (
            <Link className="ticket-admin-button" href={`${base}/admin/tickets/locaties`}>
              <MapPin aria-hidden="true" size={16} />
              {locale === "nl" ? "Locaties" : "Venues"}
            </Link>
          ) : null}
          {canManageAll ? (
            <Link className="ticket-admin-button" href={`${base}/admin/tickets/voorwaarden`}>
              <FileText aria-hidden="true" size={16} />
              {locale === "nl" ? "Voorwaarden" : "Terms"}
            </Link>
          ) : null}
          {canCreate ? (
            <Link className="ticket-admin-button" data-variant="primary" href={`${base}/admin/tickets/new`}>
              <Plus aria-hidden="true" size={16} />
              {locale === "nl" ? "Nieuw event" : "New event"}
            </Link>
          ) : null}
        </div>
      </div>

      <section className="ticket-admin-section" aria-labelledby="ticket-events-heading">
        <div className="ticket-admin-section-head">
          <div>
            <h2 id="ticket-events-heading">{locale === "nl" ? "Evenementen" : "Events"}</h2>
            <p>
              {locale === "nl"
                ? `${visibleEvents.length} van ${events.length} evenementen`
                : `${visibleEvents.length} of ${events.length} events`}
              {hiddenPast > 0 ? (
                <>
                  {" · "}
                  <Link className="ticket-admin-setup-link" href={showAllHref}>
                    {locale === "nl"
                      ? `${hiddenPast} afgelopen ${hiddenPast === 1 ? "evenement" : "evenementen"} tonen`
                      : `Show ${hiddenPast} past ${hiddenPast === 1 ? "event" : "events"}`}
                  </Link>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <form className="ticket-admin-filterbar" method="get">
          <div className="ticket-admin-field ticket-admin-filter-search">
            <label htmlFor="ticket-event-search">{locale === "nl" ? "Zoeken" : "Search"}</label>
            <div className="ticket-admin-input-icon">
              <Search aria-hidden="true" size={16} />
              <input
                id="ticket-event-search"
                name="q"
                type="search"
                defaultValue={filters.q ?? ""}
                placeholder={locale === "nl" ? "Naam, groep of locatie" : "Name, group or location"}
              />
            </div>
          </div>
          <div className="ticket-admin-field">
            <label htmlFor="ticket-event-status">Status</label>
            <select id="ticket-event-status" name="status" defaultValue={selectedStatus}>
              <option value="">{locale === "nl" ? "Alle statussen" : "All statuses"}</option>
              {EVENT_STATUSES.map((status) => (
                <option key={status} value={status}>{statusLabel(status, locale)}</option>
              ))}
            </select>
          </div>
          <div className="ticket-admin-field">
            <label htmlFor="ticket-event-timing">{locale === "nl" ? "Periode" : "Period"}</label>
            <select id="ticket-event-timing" name="timing" defaultValue={selectedTiming}>
              <option value="upcoming">{locale === "nl" ? "Aankomend en lopend" : "Upcoming and ongoing"}</option>
              <option value="past">{locale === "nl" ? "Afgelopen" : "Past"}</option>
              <option value="all">{locale === "nl" ? "Alle evenementen" : "All events"}</option>
            </select>
          </div>
          <button className="ticket-admin-button" type="submit">
            <Filter aria-hidden="true" size={15} />
            {locale === "nl" ? "Filter" : "Filter"}
          </button>
        </form>

        {visibleEvents.length === 0 ? (
          <AdminEmptyState
            icon={Tickets}
            title={locale === "nl" ? "Geen evenementen gevonden" : "No events found"}
            description={
              events.length === 0
                ? locale === "nl"
                  ? "Er zijn nog geen ticketevents waarvoor je toegang hebt."
                  : "There are no ticket events you can access yet."
                : locale === "nl"
                  ? "Pas je zoekopdracht of filters aan."
                  : "Adjust your search or filters."
            }
            action={
              canCreate && events.length === 0 ? (
                <Link className="ticket-admin-button" data-variant="primary" href={`${base}/admin/tickets/new`}>
                  <Plus aria-hidden="true" size={16} />
                  {locale === "nl" ? "Event aanmaken" : "Create event"}
                </Link>
              ) : hiddenPast > 0 ? (
                <Link className="ticket-admin-button" href={showAllHref}>
                  {locale === "nl" ? "Ook afgelopen evenementen tonen" : "Also show past events"}
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="ticket-admin-table-wrap">
            <table className="ticket-admin-table ticket-admin-event-table">
              <thead>
                <tr>
                  <th>{locale === "nl" ? "Evenement" : "Event"}</th>
                  <th data-priority="low">{locale === "nl" ? "Groep" : "Group"}</th>
                  <th>Start</th>
                  <th>Status</th>
                  <th data-priority="low">{locale === "nl" ? "Verkoop" : "Sales"}</th>
                  <th><span className="sr-only">{locale === "nl" ? "Openen" : "Open"}</span></th>
                </tr>
              </thead>
              <tbody>
                {visibleEvents.map((event) => {
                  const capacity = event.inventoryPools.reduce((sum, pool) => sum + pool.capacity, 0);
                  const sold = event.inventoryPools.reduce((sum, pool) => sum + pool.soldCount, 0);
                  return (
                    <InteractiveRow key={event.id}>
                      <td data-wrap="true">
                        <strong>{locale === "en" && event.titleEn ? event.titleEn : event.titleNl}</strong>
                        <div className="ticket-admin-row-meta ticket-admin-code">/{event.slug}</div>
                      </td>
                      <td data-priority="low">{locale === "en" ? event.ownerGroup.nameEn : event.ownerGroup.nameNl}</td>
                      <td data-wrap="true">{formatDateTime(event.startsAt, locale)}</td>
                      <td>
                        <span className="ticket-admin-badges">
                          <StatusBadge status={event.status} locale={locale} />
                          {event.isPrivate ? <PrivateBadge locale={locale} /> : null}
                        </span>
                      </td>
                      <td data-priority="low">
                        <strong>{formatNumber(sold, locale)}</strong>
                        <div className="ticket-admin-row-meta">
                          {capacity > 0 ? `${formatNumber(capacity, locale)} ${locale === "nl" ? "plaatsen" : "spots"}` : `${event._count.orders} ${locale === "nl" ? "orders" : "orders"}`}
                        </div>
                      </td>
                      <td>
                        <Link
                          className="ticket-admin-icon-button"
                          href={`${base}/admin/tickets/${event.id}`}
                          aria-label={`${locale === "nl" ? "Open" : "Open"} ${event.titleNl}`}
                          title={locale === "nl" ? "Open event" : "Open event"}
                        >
                          <ArrowRight aria-hidden="true" size={17} />
                        </Link>
                      </td>
                    </InteractiveRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
