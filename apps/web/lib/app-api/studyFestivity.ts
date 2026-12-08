import { prisma } from "@vtk/db";
import { brusselsWallClockMinutes, brusselsYMD } from "@/lib/brussels";
import {
  STUDY_ISLAND_SCENES,
  type AppLocale,
  type AppStudyFestivity,
  type AppStudyIslandScene,
} from "@/lib/app-api/contract";

/**
 * Wat er vandaag op het eiland van samen blokken staat (december 2026): de jobfair, de
 * 24 urenloop of het galabal, wanneer het bestuur dat evenement in de admin aanduidde
 * (`CalendarEvent.islandScene`).
 *
 * Het staat er vanaf middernacht in Brussel op de dag dat het begint, tot het einde van
 * het evenement. Zo staat de zaal van het galabal er overdag al, en loopt de 24 urenloop
 * door tot de laatste ronde. Enkel een gepubliceerd evenement telt.
 */

export type FestivityRow = {
  id: string;
  slug: string;
  titleNl: string;
  titleEn: string | null;
  start: Date;
  end: Date;
  islandScene: string | null;
};

const isScene = (value: string | null): value is AppStudyIslandScene =>
  value !== null && (STUDY_ISLAND_SCENES as readonly string[]).includes(value);

/** Middernacht in Brussel op de dag van `at`. */
export function brusselsMidnight(at: Date): Date {
  return brusselsWallClockMinutes(brusselsYMD(at), 0);
}

/** Het eerste evenement dat nu op het eiland hoort, of `null`. */
export function pickFestivity(rows: FestivityRow[], now: Date, locale: AppLocale): AppStudyFestivity | null {
  const current = rows
    .filter((row) => isScene(row.islandScene))
    .filter((row) => brusselsMidnight(row.start) <= now && now < row.end)
    .sort((a, b) => a.start.getTime() - b.start.getTime())[0];
  if (!current || !isScene(current.islandScene)) return null;
  return {
    scene: current.islandScene,
    eventId: current.id,
    slug: current.slug,
    title: locale === "en" ? current.titleEn || current.titleNl : current.titleNl,
    from: brusselsMidnight(current.start).toISOString(),
    until: current.end.toISOString(),
  };
}

export async function loadFestivity(now: Date, locale: AppLocale): Promise<AppStudyFestivity | null> {
  // Wat vóór morgen begint en nog niet voorbij is; `pickFestivity` legt de grens op middernacht.
  const tomorrow = new Date(brusselsMidnight(now).getTime() + 36 * 3600 * 1000);
  const rows = await prisma.calendarEvent.findMany({
    where: {
      publishedAt: { not: null },
      islandScene: { in: [...STUDY_ISLAND_SCENES] },
      start: { lt: tomorrow },
      end: { gt: now },
    },
    select: { id: true, slug: true, titleNl: true, titleEn: true, start: true, end: true, islandScene: true },
    orderBy: { start: "asc" },
    take: 5,
  });
  return pickFestivity(rows, now, locale);
}
