"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { logAudit } from "@/lib/audit";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { requirePermission } from "@/lib/session";
import { geocodeAddress } from "@/lib/ticketing/geocode";
import { normalizeVenueName } from "@/lib/ticketing/venueMatch";
import {
  MAX_VENUE_ALIASES,
  TICKET_VENUES_SETTING_KEY,
  parseTicketVenues,
  type TicketVenue,
} from "@/lib/ticketing/venues";

async function storedVenues(): Promise<TicketVenue[]> {
  const setting = await prisma.setting.findUnique({
    where: { key: TICKET_VENUES_SETTING_KEY },
    select: { value: true },
  });
  return parseTicketVenues(setting?.value);
}

async function writeVenues(venues: TicketVenue[]) {
  const value = venues.map(({ name, aliases, address, latitude, longitude }) => ({
    name,
    aliases,
    address,
    latitude,
    longitude,
  })) satisfies Prisma.InputJsonArray;
  await prisma.setting.upsert({
    where: { key: TICKET_VENUES_SETTING_KEY },
    update: { value },
    create: { key: TICKET_VENUES_SETTING_KEY, value },
  });
}

/** De lijst, en elk event dat er een adres uit haalt: de ticketpagina's tonen
 * het adres van de vaste locatie. */
function revalidateVenues() {
  revalidatePath("/admin/tickets/locaties");
  revalidatePath("/en/admin/tickets/locaties");
  revalidatePath("/tickets", "layout");
  revalidatePath("/en/tickets", "layout");
}

function coordinate(formData: FormData, field: string, bound: number): number | null {
  const parsed = Number.parseFloat(String(formData.get(field) ?? ""));
  return Number.isFinite(parsed) && Math.abs(parsed) <= bound ? parsed : null;
}

export async function saveTicketVenueAction(_previous: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("tickets.manageAll");

  const originalName = String(formData.get("originalName") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  if (!name || name.length > 120 || !normalizeVenueName(name)) return saveError("INVALID_NAME");

  // Eén per regel of met komma's gescheiden, zoals iemand ze opsomt.
  const aliases = [
    ...new Set(
      String(formData.get("aliases") ?? "")
        .split(/[\n,]/)
        .map((alias) => alias.trim())
        .filter((alias) => alias && normalizeVenueName(alias) && normalizeVenueName(alias) !== normalizeVenueName(name))
    ),
  ];
  if (aliases.length > MAX_VENUE_ALIASES || aliases.some((alias) => alias.length > 120)) {
    return saveError("TOO_MANY_ALIASES");
  }

  const address = String(formData.get("locationAddress") ?? "").trim();
  if (!address || address.length > 300) return saveError("ADDRESS_REQUIRED");
  // Een gekozen suggestie heeft al coördinaten; een getypt adres zoeken we nog
  // op. Zonder coördinaten heeft een vaste locatie geen zin: die zijn er net
  // voor de walletpas.
  let latitude = coordinate(formData, "locationLatitude", 90);
  let longitude = coordinate(formData, "locationLongitude", 180);
  if (latitude === null || longitude === null) {
    const found = await geocodeAddress(address);
    if (!found) return saveError("ADDRESS_NOT_FOUND");
    latitude = found.latitude;
    longitude = found.longitude;
  }

  const venues = await storedVenues();
  const others = venues.filter((venue) => venue.name !== originalName);
  if (originalName && others.length === venues.length) return saveError("VENUE_GONE");
  const taken = new Set(others.flatMap((venue) => [venue.name, ...venue.aliases].map(normalizeVenueName)));
  if ([name, ...aliases].some((value) => taken.has(normalizeVenueName(value)))) return saveError("DUPLICATE_VENUE");

  const venue: TicketVenue = { name, aliases, address, latitude, longitude };
  // Een bewerkte locatie houdt haar plaats in de lijst.
  const next = originalName ? venues.map((existing) => (existing.name === originalName ? venue : existing)) : [...venues, venue];
  await writeVenues(next);
  await logAudit({
    action: originalName ? "update" : "create",
    entity: "ticketVenue",
    target: name,
    summary: originalName && originalName !== name ? `hernoemd van ${originalName}; ${address}` : address,
  });
  revalidateVenues();
  return saveOk();
}

export async function deleteTicketVenueAction(formData: FormData): Promise<SaveState> {
  await requirePermission("tickets.manageAll");
  const name = String(formData.get("name") ?? "").trim();
  const venues = await storedVenues();
  const next = venues.filter((venue) => venue.name !== name);
  if (next.length === venues.length) return saveError("VENUE_GONE");
  await writeVenues(next);
  await logAudit({ action: "delete", entity: "ticketVenue", target: name });
  revalidateVenues();
  return saveOk();
}
