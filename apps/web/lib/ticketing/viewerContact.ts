import "server-only";

import { prisma } from "@vtk/db";
import { ticketViewerContact, type TicketViewerContact } from "./contactEmail";

/**
 * Het voorkeursadres van de ingelogde bezoeker, voor de ticketshop. Een aparte
 * lezing omdat de sessie enkel de login-mail draagt.
 */
export async function getTicketViewerContact(session: {
  user: { id: string; email: string };
}): Promise<TicketViewerContact> {
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { email: true, personalEmail: true, emailPreference: true },
  });
  return ticketViewerContact(session.user.email, user ?? null);
}
