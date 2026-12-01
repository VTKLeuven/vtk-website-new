/**
 * Hoeveel shiften een shift waard is voor het statuut van vaste medewerker.
 *
 * Het Intern Reglement van VTK: "Voor lange shiften (meer dan 2 uur) geldt dat
 * elk voltooid blok van twee uur meetelt als één shift voor het statuut van
 * vaste medewerker." Een shift van vier uur telt dus voor twee, een van zes uur
 * voor drie; een shift van drie uur heeft maar één voltooid blok en telt voor
 * één, net als elke shift van twee uur of korter.
 *
 * Dezelfde regel voor elke plek die shiften telt: de rail op /shift,
 * /shift/history, de ranglijst in het beheer, de voorverkoop voor vaste
 * medewerkers, de app en de MCP. Het andere deel van die regel (geen
 * overdracht: op 15 juli begint iedereen op nul) zit in de query van elke
 * telling, niet hier. Bonnetjes en afgenomen shiften volgen deze regel niet:
 * een afname haalt er één af, en de beloning staat op de shift zelf.
 *
 * Een kapotte rij (geen geldige tijden, einde voor of op het begin) telt voor
 * één: een fout in de data mag iemands telling nooit doen dalen.
 *
 * Zie "Titels voor shiften" in `docs/design-decisions.md`.
 */

const BLOCK_MS = 2 * 60 * 60 * 1000;

export type CountableShift = { startTime: Date; endTime: Date };

/** Het aantal shiften dat deze ene shift meetelt: 1, of één per voltooid blok van twee uur. */
export function countedShifts(shift: CountableShift): number {
  const duration = shift.endTime.getTime() - shift.startTime.getTime();
  if (!Number.isFinite(duration) || duration <= 0) return 1;
  return Math.max(1, Math.floor(duration / BLOCK_MS));
}

/** De som van {@link countedShifts} over een lijst shiften. */
export function sumCountedShifts(shifts: Iterable<CountableShift>): number {
  let total = 0;
  for (const shift of shifts) total += countedShifts(shift);
  return total;
}
