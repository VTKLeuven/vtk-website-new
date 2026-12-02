/**
 * De keuzelijst "Gekoppeld kalenderevent" in het ticketformulier: wat het
 * dichtst bij vandaag ligt, staat bovenaan.
 *
 * Wie een verkoop aan een event hangt, zoekt bijna altijd iets van deze of
 * volgende week, of het event van gisteren waar de verkoop nog aan moest. Een
 * lijst van ver in de toekomst naar ver in het verleden zette dat ergens in het
 * midden. Puur en zonder prisma, zodat de volgorde testbaar is.
 */

export type CalendarOptionEvent = {
  id: string;
  titleNl: string;
  titleEn: string | null;
  start: Date;
  end: Date;
};

/** Hoe ver een event van `now` ligt, in ms; 0 terwijl het loopt. */
export function distanceFromNow(event: { start: Date; end: Date }, now: Date): number {
  const t = now.getTime();
  const start = new Date(event.start).getTime();
  const end = new Date(event.end).getTime();
  if (start <= t && t <= end) return 0;
  return start > t ? start - t : t - end;
}

/**
 * Dichtstbij eerst. Bij een gelijke afstand komt wat nog moet komen voor wat
 * voorbij is, en daarna gaat het op titel, zodat de volgorde vast ligt.
 */
export function sortByNearness<T extends { start: Date; end: Date; titleNl: string }>(events: readonly T[], now: Date): T[] {
  return [...events].sort((a, b) => {
    const diff = distanceFromNow(a, now) - distanceFromNow(b, now);
    if (diff !== 0) return diff;
    const aPast = new Date(a.end).getTime() < now.getTime();
    const bPast = new Date(b.end).getTime() < now.getTime();
    if (aPast !== bPast) return aPast ? 1 : -1;
    return a.titleNl.localeCompare(b.titleNl, "nl-BE");
  });
}
