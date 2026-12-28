import type { AppStudyPeriod } from "@/lib/app-api/contract";
import { brusselsWallClockMinutes, brusselsYMD, shiftYMD, ymdKey, type YMD } from "@/lib/brussels";

/**
 * De periode naast "deze week": sinds het begin van de blok, of daarbuiten sinds
 * het begin van het semester. De grenzen volgen ruwweg de academische kalender
 * van KU Leuven (de lessen van het eerste semester starten half september, de
 * blok voor januari half december, het tweede semester begin februari, de blok
 * voor juni half mei, de tweede zit begin augustus). Ze hoeven niet op de dag
 * juist te zijn: het is een competitie, geen rapport. Verschuift de kalender, pas
 * dan deze tabel aan.
 */
const STUDY_PERIOD_STARTS: { month: number; day: number; kind: AppStudyPeriod["kind"] }[] = [
  { month: 2, day: 8, kind: "semester" },
  { month: 5, day: 18, kind: "blok" },
  { month: 8, day: 3, kind: "blok" },
  { month: 9, day: 14, kind: "semester" },
  { month: 12, day: 14, kind: "blok" },
];

export function studyPeriod(now: Date): { period: AppStudyPeriod; from: Date } {
  const today = brusselsYMD(now);
  const todayKey = ymdKey(today);
  let best: { ymd: YMD; kind: AppStudyPeriod["kind"] } | null = null;
  for (const year of [today.year - 1, today.year]) {
    for (const start of STUDY_PERIOD_STARTS) {
      const ymd: YMD = { year, month: start.month, day: start.day };
      if (ymdKey(ymd) > todayKey) continue;
      if (!best || ymdKey(ymd) > ymdKey(best.ymd)) best = { ymd, kind: start.kind };
    }
  }
  // Er is altijd een start in het jaar ervoor; dit is enkel voor de typecheck.
  const chosen = best ?? { ymd: today, kind: "semester" as const };
  return {
    period: { kind: chosen.kind, from: ymdKey(chosen.ymd) },
    from: brusselsWallClockMinutes(chosen.ymd, 0),
  };
}

/**
 * Na de examens van juni begint er pas in augustus een nieuwe periode. Wie zijn examens niet
 * invulde, wacht daar niet op: tegen deze dag is de examenperiode voorbij.
 */
const JUNE_EXAMS_UNTIL = { month: 7, day: 4 };

/** Een blok met haar examenperiode, elke dag inbegrepen. */
export type StudyBlok = {
  from: YMD;
  /** De laatste dag voor de volgende periode: examens tot dan horen bij deze blok. */
  to: YMD;
  /** Wanneer de examens voorbij zijn voor wie ze niet invulde. */
  examsUntil: YMD;
};

/** De blokken die al begonnen zijn, de nieuwste eerst; ver genoeg terug voor een Wrapped. */
export function startedBloks(now: Date): StudyBlok[] {
  const today = brusselsYMD(now);
  const starts = [today.year - 1, today.year, today.year + 1].flatMap((year) =>
    STUDY_PERIOD_STARTS.map(({ month, day, kind }) => ({ kind, ymd: { year, month, day } })),
  );
  return starts
    .flatMap(({ kind, ymd }, index) => {
      const next = starts[index + 1];
      if (kind !== "blok" || !next || ymdKey(ymd) > ymdKey(today)) return [];
      const to = shiftYMD(next.ymd, -1);
      const june = { year: ymd.year, ...JUNE_EXAMS_UNTIL };
      return [{ from: ymd, to, examsUntil: ymd.month === 5 ? june : to }];
    })
    .reverse();
}
