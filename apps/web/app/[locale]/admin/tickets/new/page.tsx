import Link from "@/components/ui/Link";
import { notFound } from "next/navigation";
import { prisma } from "@vtk/db";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { hasLocale } from "@/lib/locale";
import { getAuthorizationPreview, requireSession } from "@/lib/session";
import { hasPermission } from "@vtk/auth";
import {
  canCreateTicketEventForGroup,
  canSessionCreateTicketEventForGroup,
  hasLiveTicketManageAll,
} from "@/lib/ticketing/authorization";
import { slugify } from "@/lib/ticketing/slug";
import { TicketEventCreate } from "@/components/ticketing/admin/TicketEventCreate";
import { getTicketVenues } from "@/lib/ticketing/venues";
import { listTicketBannerCategories } from "@/lib/ticketing/bannerCategories";
import { publicUrl } from "@/lib/storage";
import { listTicketEventTemplates } from "@/lib/ticketing/templateStore";
import { listAccountingCodes } from "@/lib/accounting/server";
import { utcToLocalDateTime } from "@/lib/ticketing/time";
import { ticketBase, type AdminLocale } from "@/components/ticketing/admin/format";

export default async function NewTicketEventPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ calendarEvent?: string; sjabloon?: string }>;
}) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: AdminLocale = localeParam;
  const session = await requireSession();
  const preview = await getAuthorizationPreview();
  const canManageAll = preview
    ? hasPermission(session, "tickets.manageAll")
    : await hasLiveTicketManageAll(session.user.id, session.user.isSuperAdmin);

  const allGroups = canManageAll
    ? await prisma.group.findMany({ orderBy: { orderInPraesidium: "asc" } })
    : await prisma.group.findMany({
        where: { id: { in: session.groups.map((group) => group.id) } },
        orderBy: { orderInPraesidium: "asc" },
      });
  // Enkel wanneer de keuze beperkt is: wie alles beheert, krijgt elke post, en
  // dan hoefde die check per post niet gedaan (en weggegooid) te worden.
  const groups = canManageAll
    ? allGroups
    : (
        await Promise.all(
          allGroups.map(async (group) => ({
            group,
            allowed: preview
              ? canSessionCreateTicketEventForGroup(session, group.id)
              : await canCreateTicketEventForGroup(session.user.id, group.id, session.user.isSuperAdmin),
          })),
        )
      )
        .filter((entry) => entry.allowed)
        .map((entry) => entry.group);
  // Standaard de eigen post: wie een verkoop aanmaakt, doet dat bijna altijd
  // voor de post waar hij zelf in zit, en die groep wordt Eventbeheerder (de
  // leads krijgen MANAGER bij het aanmaken). Zonder dit stond de keuze op de
  // eerste post in de praesidiumvolgorde, en wie alles beheert, maakte zo
  // ongemerkt verkopen aan voor een andere post. Eerst een praesidiumpost, dan
  // een werkgroep of jaarwerking; `session.groups` is al dit werkingsjaar.
  const ownGroups = [...session.groups].sort(
    (a, b) => Number(b.type === "PRAESIDIUM") - Number(a.type === "PRAESIDIUM"),
  );
  const defaultOwnerGroupId =
    ownGroups.find((own) => groups.some((group) => group.id === own.id))?.id ?? undefined;
  const calendarEvents = groups.length
    ? await prisma.calendarEvent.findMany({
        where: {
          // Ook een event dat al tickets heeft: een event kan meerdere
          // ticketpagina's hebben (een eerstejaarsuur, de waves van Galabal).
          groupId: { in: groups.map((group) => group.id) },
        },
        orderBy: { start: "desc" },
        take: 100,
      })
    : [];
  // Kwam je hier via "Tickets verkopen voor dit evenement", dan is het
  // kalenderevent al gekozen en erft dit ticketevent er zijn gegevens van.
  const query = await searchParams;
  const requestedCalendarEventId = query.calendarEvent;
  const linkedCalendarEvent = requestedCalendarEventId
    ? (calendarEvents.find((e) => e.id === requestedCalendarEventId) ?? null)
    : null;
  const base = ticketBase(locale);
  const [templates, bannerCategories, accountingCodes, presaleGroups, venues] = await Promise.all([
    listTicketEventTemplates(),
    listTicketBannerCategories(),
    listAccountingCodes(),
    // Zelfde lijst als op de instellingen: elke actieve groep mag in de
    // voorverkoop, los van wie het event beheert.
    prisma.group.findMany({
      where: { active: true },
      select: { id: true, nameNl: true, nameEn: true, type: true },
      orderBy: [{ type: "asc" }, { orderInPraesidium: "asc" }, { nameNl: "asc" }],
    }),
    getTicketVenues(),
  ]);
  const canManageTemplates = hasPermission(session, "tickets.templates");

  return (
    <div className="ticket-admin-page">
      <div className="ticket-admin-page-head">
        <div>
          <Link className="ticket-admin-back" href={`${base}/admin/tickets`}>
            <ArrowLeft aria-hidden="true" size={14} />
            {locale === "nl" ? "Ticketbeheer" : "Ticket management"}
          </Link>
          <h1>{locale === "nl" ? "Nieuw ticketevent" : "New ticket event"}</h1>
          <p>
            {locale === "nl"
              ? "Maak de verkoopomgeving aan. Kies een sjabloon voor een evenement dat terugkomt, of begin met een leeg formulier."
              : "Create the sales environment. Pick a template for a recurring event, or start from an empty form."}
          </p>
        </div>
      </div>
      {groups.length === 0 ? (
        <div className="ticket-admin-alert" data-tone="danger">
          <ShieldAlert aria-hidden="true" size={18} />
          <span>
            {locale === "nl"
              ? "Je hebt voor geen enkele groep toestemming om een ticketevent aan te maken."
              : "You do not have permission to create a ticket event for any group."}
          </span>
        </div>
      ) : (
        <TicketEventCreate
          templates={templates}
          initialTemplateSlug={
            query.sjabloon && templates.some((template) => template.slug === query.sjabloon)
              ? query.sjabloon
              : null
          }
          today={utcToLocalDateTime(new Date()).slice(0, 10)}
          groups={groups}
          presaleGroups={presaleGroups}
          calendarEvents={calendarEvents}
          linkedCalendarEvent={linkedCalendarEvent}
          linkedImageUrl={publicUrl(linkedCalendarEvent?.imageKey)}
          bannerCategories={bannerCategories}
          accountingCodes={accountingCodes}
          venues={venues.map(({ name, aliases, address }) => ({ name, aliases, address }))}
          baseEvent={
            linkedCalendarEvent
              ? { ownerGroupId: linkedCalendarEvent.groupId, slug: slugify(linkedCalendarEvent.titleNl) }
              : undefined
          }
          defaultOwnerGroupId={defaultOwnerGroupId}
          canManageTemplates={canManageTemplates}
          locale={locale}
        />
      )}
    </div>
  );
}
