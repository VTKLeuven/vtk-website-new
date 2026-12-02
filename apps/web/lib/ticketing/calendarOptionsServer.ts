import "server-only";

import { prisma } from "@vtk/db";
import { sortByNearness, type CalendarOptionEvent } from "@/lib/ticketing/calendarOptions";

/**
 * De kalenderevents van deze posten voor de keuzelijst in het ticketformulier,
 * dichtstbij eerst. Enkel wat de lijst toont: titel en uren, geen beschrijving
 * of affiche, want alles hier gaat mee naar de browser.
 *
 * Ook een event dat al tickets heeft: een event kan meerdere ticketpagina's
 * hebben (een eerstejaarsuur, de waves van Galabal). Het gekoppelde event komt
 * er altijd bij, ook als het buiten de laatste 300 valt.
 */
export async function loadCalendarOptions(
  groupIds: string[],
  linkedId?: string | null,
  now = new Date(),
): Promise<CalendarOptionEvent[]> {
  if (groupIds.length === 0) return [];
  const select = { id: true, titleNl: true, titleEn: true, start: true, end: true } as const;
  const events = await prisma.calendarEvent.findMany({
    where: { groupId: { in: groupIds } },
    select,
    orderBy: { start: "desc" },
    take: 300,
  });
  if (linkedId && !events.some((event) => event.id === linkedId)) {
    const linked = await prisma.calendarEvent.findFirst({
      where: { id: linkedId, groupId: { in: groupIds } },
      select,
    });
    if (linked) events.push(linked);
  }
  return sortByNearness(events, now);
}
