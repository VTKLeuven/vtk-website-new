import "server-only";

import { cache } from "react";
import { z } from "zod";
import { prisma } from "@vtk/db";
import type { VenueLike } from "./venueMatch";

/**
 * De vaste locaties van de kring (De Waaiberg, Theokot, ...), beheerd op
 * /admin/tickets/locaties. Een event dat zo heet, krijgt dat adres en die
 * coördinaten; zie `resolveEventAddress` en docs/design-decisions.md.
 */
export const TICKET_VENUES_SETTING_KEY = "tickets.venues";

export const MAX_VENUE_ALIASES = 10;

const venueSchema = z.object({
  name: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1).max(120)).max(MAX_VENUE_ALIASES).default([]),
  address: z.string().trim().min(1).max(300),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
});

export type TicketVenue = z.output<typeof venueSchema> & VenueLike;

/** Een rij die niet (meer) klopt, valt weg in plaats van de hele lijst mee te
 * nemen: een event zonder adres werkt nog, een pagina die gooit niet. */
export function parseTicketVenues(value: unknown): TicketVenue[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    const parsed = venueSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Eén query per request, hoeveel tickets of passen er ook om vragen. */
export const getTicketVenues = cache(async function getTicketVenues(): Promise<TicketVenue[]> {
  const setting = await prisma.setting.findUnique({
    where: { key: TICKET_VENUES_SETTING_KEY },
    select: { value: true },
  });
  return parseTicketVenues(setting?.value).sort((a, b) => a.name.localeCompare(b.name, "nl-BE"));
});
