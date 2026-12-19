/**
 * Eén grens voor "vervalt binnenkort" in het flesserke (M11): binnen een maand,
 * of al vervallen. Het rode cijfer in de lijst, de filterchip en de regel op het
 * beheeroverzicht lezen allemaal deze functie, zodat ze nooit een ander aantal
 * tonen. Puur en zonder `server-only`: de lijst in het beheer rekent in de
 * browser.
 *
 * Een kalendermaand en geen dertig dagen: "binnen een maand" is hoe het team
 * het zegt. Op 31 januari valt de grens op de laatste dag van februari, en niet
 * op 3 maart zoals een kale `setUTCMonth` zou geven.
 */
export function expiryLimit(now: Date = new Date()): Date {
  const limit = new Date(now.getTime());
  const day = limit.getUTCDate();
  limit.setUTCDate(1);
  limit.setUTCMonth(limit.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(limit.getUTCFullYear(), limit.getUTCMonth() + 1, 0)).getUTCDate();
  limit.setUTCDate(Math.min(day, lastDay));
  return limit;
}

/** Vervalt dit binnen een maand (of is het al vervallen)? Geen datum: nee. */
export function expiresWithinMonth(date: Date | null, now: Date = new Date()): boolean {
  if (!date) return false;
  return date.getTime() <= expiryLimit(now).getTime();
}
