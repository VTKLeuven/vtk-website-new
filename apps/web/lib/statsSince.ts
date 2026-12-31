/**
 * Vanaf wanneer statistieken tellen. Wat ervoor gebeurde, waren testen, en die
 * trokken elk gemiddelde scheef. Het zijn vaste datums en geen regel per jaar:
 * een later werkingsjaar begint gewoon op 15 juli, en 26-27 blijft ook volgend
 * jaar beginnen waar het echt begon.
 */

/** 13 december 2026, middernacht in Brussel: de VTK-app staat publiek in de stores. */
export const BLOKKEN_STATS_SINCE = new Date("2026-12-13T00:00:00+01:00");

/** 20 september 2026, middernacht in Brussel: het academiejaar begint. In de zomer waren het testverkopen. */
export const THEOKOT_STATS_SINCE = new Date("2026-09-20T00:00:00+02:00");

/** Het begin van een periode, maar nooit voor `since`. `null` is "alles". */
export function statsFrom(from: Date | null, since: Date): Date {
  return from && from > since ? from : since;
}
