import Link from "@/components/ui/Link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin } from "lucide-react";
import { prisma } from "@vtk/db";
import { deleteTicketVenueAction } from "@/app/actions/ticketVenues";
import { AdminEmptyState } from "@/components/ticketing/admin/AdminEmptyState";
import { VenueForm } from "@/components/ticketing/admin/VenueForm";
import { ticketBase, type AdminLocale } from "@/components/ticketing/admin/format";
import { DeleteIconButton } from "@/components/ui/DeleteIconButton";
import { IconLink } from "@/components/ui/IconButton";
import { PencilIcon } from "@/components/ui/icons";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { findVenue } from "@/lib/ticketing/venueMatch";
import { getTicketVenues } from "@/lib/ticketing/venues";

/**
 * De vaste locaties van de kring. Een event dat zo heet, krijgt dat adres en
 * die coördinaten, zodat de walletpas vanzelf op het vergrendelscherm komt bij
 * aankomst. Zie docs/design-decisions.md, "Vaste locaties".
 */
export default async function TicketVenuesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ bewerk?: string }>;
}) {
  const [{ locale: localeParam }, { bewerk }] = await Promise.all([params, searchParams]);
  if (!hasLocale(localeParam)) notFound();
  const locale: AdminLocale = localeParam;
  const nl = locale === "nl";
  await requirePermission("tickets.manageAll");

  const now = new Date();
  const [venues, upcoming] = await Promise.all([
    getTicketVenues(),
    // Voor de bevestiging bij verwijderen: welke komende events hun adres uit
    // deze lijst halen (geen eigen adres, en een naam die herkend wordt).
    prisma.ticketEvent.findMany({
      where: { endsAt: { gte: now }, OR: [{ locationAddress: null }, { locationAddress: "" }] },
      select: { location: true },
    }),
  ]);
  const usage = new Map<string, number>();
  for (const event of upcoming) {
    const venue = findVenue(event.location, venues);
    if (venue) usage.set(venue.name, (usage.get(venue.name) ?? 0) + 1);
  }

  const base = ticketBase(locale);
  const listHref = `${base}/admin/tickets/locaties`;
  const editing = bewerk ? (venues.find((venue) => venue.name === bewerk) ?? null) : null;

  return (
    <div className="ticket-admin-page">
      <div className="ticket-admin-page-head">
        <div>
          <Link href={`${base}/admin/tickets`} className="ticket-admin-back">
            <ArrowLeft aria-hidden="true" size={15} />
            {nl ? "Terug naar tickets" : "Back to tickets"}
          </Link>
          <h1>{nl ? "Vaste locaties" : "Venues"}</h1>
          <p>
            {nl
              ? "Heet de locatie van een event zoals een van deze plekken, dan krijgt het event dat adres zonder dat iemand het intypt. De walletpas komt daarmee vanzelf op het vergrendelscherm van wie ter plaatse aankomt. Een eigen adres bij een event gaat altijd voor."
              : "When an event's location is named like one of these places, the event gets that address without anyone typing it. The wallet pass then surfaces on the lock screen of anyone arriving. An event's own address always wins."}
          </p>
        </div>
      </div>

      <section className="ticket-admin-section" aria-labelledby="venue-form-heading">
        <div className="ticket-admin-section-head">
          <h2 id="venue-form-heading">
            {editing ? (nl ? `Locatie bewerken: ${editing.name}` : `Edit venue: ${editing.name}`) : nl ? "Nieuwe locatie" : "New venue"}
          </h2>
          {editing ? (
            <Link className="ticket-admin-button" href={listHref}>
              {nl ? "Annuleren" : "Cancel"}
            </Link>
          ) : null}
        </div>
        <VenueForm venue={editing} listHref={listHref} locale={locale} />
      </section>

      <section className="ticket-admin-section" aria-labelledby="venue-list-heading">
        <div className="ticket-admin-section-head">
          <h2 id="venue-list-heading">{nl ? "Locaties" : "Venues"}</h2>
        </div>
        {venues.length === 0 ? (
          <AdminEmptyState
            icon={MapPin}
            title={nl ? "Nog geen vaste locaties" : "No venues yet"}
            description={
              nl
                ? "Voeg de plekken toe waar het vaakst iets te doen is, zoals De Waaiberg of Theokot."
                : "Add the places that host the most events, such as De Waaiberg or Theokot."
            }
          />
        ) : (
          <div className="ticket-admin-table-wrap">
            <table className="ticket-admin-table">
              <thead>
                <tr>
                  <th>{nl ? "Naam" : "Name"}</th>
                  <th data-priority="low">{nl ? "Ook herkend als" : "Also known as"}</th>
                  <th>{nl ? "Adres" : "Address"}</th>
                  <th>
                    <span className="sr-only">{nl ? "Acties" : "Actions"}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {venues.map((venue) => {
                  const count = usage.get(venue.name) ?? 0;
                  return (
                    <tr key={venue.name} aria-current={editing?.name === venue.name ? "true" : undefined}>
                      <td>
                        <strong>{venue.name}</strong>
                      </td>
                      <td data-priority="low" data-wrap="true">
                        {venue.aliases.length > 0 ? venue.aliases.join(", ") : <span className="ticket-admin-row-meta">-</span>}
                      </td>
                      <td data-wrap="true">{venue.address}</td>
                      <td>
                        <div className="ticket-admin-row-actions">
                          <IconLink
                            href={`${listHref}?bewerk=${encodeURIComponent(venue.name)}`}
                            label={nl ? "Bewerken" : "Edit"}
                            srLabel={nl ? `Bewerken: ${venue.name}` : `Edit: ${venue.name}`}
                          >
                            <PencilIcon />
                          </IconLink>
                          <DeleteIconButton
                            action={deleteTicketVenueAction}
                            fields={{ name: venue.name }}
                            label={nl ? "Verwijderen" : "Delete"}
                            srLabel={nl ? `Verwijderen: ${venue.name}` : `Delete: ${venue.name}`}
                            title={nl ? `${venue.name} verwijderen?` : `Delete ${venue.name}?`}
                            description={
                              count > 0
                                ? nl
                                  ? `${count === 1 ? "Eén komend event haalt" : `${count} komende events halen`} hun adres uit deze locatie. Zonder eigen adres verliezen ze het adres op de ticketpagina en het vergrendelscherm voor hun walletpas. De events zelf en hun naam blijven staan.`
                                  : `${count === 1 ? "One upcoming event takes" : `${count} upcoming events take`} their address from this venue. Without an address of their own they lose the address on the ticket page and the lock screen for their wallet pass. The events and their names stay.`
                                : nl
                                  ? "Geen enkel komend event haalt zijn adres uit deze locatie. Events die al voorbij zijn, veranderen niet zichtbaar; hun walletpassen staan al op de telefoons."
                                  : "No upcoming event takes its address from this venue. Past events do not visibly change; their wallet passes are already on people's phones."
                            }
                            confirmLabel={nl ? "Verwijderen" : "Delete"}
                            cancelLabel={nl ? "Annuleren" : "Cancel"}
                            successMessage={nl ? `${venue.name} verwijderd.` : `${venue.name} deleted.`}
                            errorMessages={{
                              VENUE_GONE: nl ? "Deze locatie was al verwijderd." : "This venue was already deleted.",
                            }}
                            errorFallback={nl ? "De locatie kon niet verwijderd worden." : "The venue could not be deleted."}
                          />
                        </div>
                      </td>
                    </tr>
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
