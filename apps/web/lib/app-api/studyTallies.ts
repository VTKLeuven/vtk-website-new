import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import { totalsPerDay, secondsWithin, type StudySessionRow } from "@/lib/app-api/study";
import { ymdKey, brusselsYMD } from "@/lib/brussels";

/**
 * Studietijd optellen in de databank in plaats van in Node (28 december 2026).
 *
 * Elk levensteken antwoordt met het volledige overzicht, dus elke telefoon die open ligt,
 * vraagt het om de minuut. Tot dan haalde dat telkens elke sessie van elk groepslid sinds het
 * begin van de blok op, met al haar kolommen: duizenden rijen, honderden milliseconden
 * rekentijd op de ene thread waar heel de site op draait, en elke dag van de blok meer. Alles
 * wat intussen binnenkwam (de ranglijsten van Spelen, de homepage) stond daarachter te wachten.
 *
 * **Een afgesloten rij die helemaal binnen de grenzen valt, telt voor precies haar `seconds`**
 * (`secondsWithin`). Die telt de databank op. Enkel wat rekenwerk vraagt, komt nog als rij naar
 * hier: wat nog loopt, wat over een grens (middernacht, maandag, het begin van de blok) heen
 * liep, en een rij zonder vastgelegde tijd. Dat zijn er een handvol, hoe lang de blok ook duurt.
 *
 * **De volgorde telt: eerst de rijen, dan de som.** Sluit een sessie tussen de twee vragen in,
 * dan staat ze als open rij in de eerste en slaat de som haar over (`skip`). Omgekeerd zou ze
 * in geen van beide staan, en viel iemands tijd even weg.
 */

/**
 * Zo ver voor een grens kan een rij begonnen zijn die er nog overheen loopt. Ruim: een pauze
 * van drie uur sluit een sessie al. Zonder die ondergrens leest de databank bij elke vraag de
 * hele geschiedenis van iedereen.
 */
const LONGEST_ROW_MS = 7 * 24 * 60 * 60 * 1000;

/** Een rij die voor `at` begon en erna stopte. */
export function straddling(at: Date): Prisma.StudySessionWhereInput {
  return { startedAt: { gte: new Date(at.getTime() - LONGEST_ROW_MS), lt: at }, endedAt: { gt: at } };
}

/** Een afgesloten rij met haar tijd erbij: die telt voor `seconds`, zonder rekenwerk. */
export const SETTLED = { endedAt: { not: null }, seconds: { not: null } } satisfies Prisma.StudySessionWhereInput;

/** Wat meetelt in een ranglijst (`countsOnBoard`), als voorwaarde voor de databank. */
function countedWhere(lockFrom: Date | null): Prisma.StudySessionWhereInput {
  return lockFrom === null ? {} : { OR: [{ locked: true }, { startedAt: { lt: lockFrom } }] };
}

/** Per lid de som van zijn afgesloten rijen die in `[from, to)` begonnen, en ten laatste op `endBy` stopten. */
export async function settledSeconds(
  userIds: string[],
  range: { from: Date; to: Date; endBy?: Date },
  lockFrom: Date | null,
  skip: string[] = [],
): Promise<Map<string, number>> {
  if (userIds.length === 0 || range.from >= range.to) return new Map();
  const rows = await prisma.studySession.groupBy({
    by: ["userId"],
    where: {
      userId: { in: userIds },
      startedAt: { gte: range.from, lt: range.to },
      endedAt: range.endBy ? { lte: range.endBy } : { not: null },
      seconds: { not: null },
      ...(skip.length > 0 ? { id: { notIn: skip } } : {}),
      ...countedWhere(lockFrom),
    },
    _sum: { seconds: true },
  });
  return new Map(rows.map((row) => [row.userId, row._sum.seconds ?? 0]));
}

export type OwnTallies = {
  /** De sessie die nu openstaat, met haar gebouw, of `null`. */
  open: StudySessionRow | null;
  /** Totaal per Brusselse kalenderdag, zoals `totalsPerDay` over al deze rijen. */
  totals: Map<string, number>;
  /** De tijd sinds een middernacht in Brussel. */
  since: (midnight: Date) => number;
};

type OwnRow = StudySessionRow & { building: string | null; mode: string | null; minutes: number | null };

const FAR_FUTURE = new Date(8.64e15);

/** Je eigen tijd per dag sinds `from` (een middernacht), voor je reeks, je week en vandaag. */
export async function ownTallies(userId: string, from: Date, now: Date): Promise<OwnTallies> {
  // `timestamptz AT TIME ZONE` geeft de klok in Brussel, met de juiste zomertijd.
  const startDay = Prisma.sql`(s."startedAt" AT TIME ZONE 'Europe/Brussels')::date`;
  const endDay = Prisma.sql`(s."endedAt" AT TIME ZONE 'Europe/Brussels')::date`;

  const rows = await prisma.$queryRaw<OwnRow[]>`
    SELECT s.*, b."building", b."mode", b."minutes"
    FROM "StudySession" s
    LEFT JOIN "StudyBuild" b ON b."id" = s."buildId"
    WHERE s."userId" = ${userId}
      AND (
        s."endedAt" IS NULL
        OR (s."startedAt" >= ${from} AND s."seconds" IS NULL)
        OR (s."endedAt" > ${from} AND ${startDay} <> ${endDay})
      )
    ORDER BY s."startedAt" DESC
  `;
  const special: StudySessionRow[] = rows.map(({ building, mode, minutes, ...session }) => ({
    ...session,
    build: building !== null && mode !== null ? { building, mode, minutes } : null,
  }));

  const days = await prisma.$queryRaw<{ day: string; seconds: number }[]>`
    SELECT to_char(${startDay}, 'YYYY-MM-DD') AS "day", SUM(s."seconds")::int AS "seconds"
    FROM "StudySession" s
    WHERE s."userId" = ${userId}
      AND s."startedAt" >= ${from}
      AND s."endedAt" IS NOT NULL
      AND s."seconds" > 0
      AND ${startDay} = ${endDay}
      AND s."id" <> ALL(${special.map((session) => session.id)})
    GROUP BY 1
  `;

  const totals = totalsPerDay(special, now);
  for (const { day, seconds } of days) totals.set(day, (totals.get(day) ?? 0) + seconds);

  return {
    open: special.find((session) => session.endedAt === null) ?? null,
    totals,
    since: (midnight) => {
      const key = ymdKey(brusselsYMD(midnight));
      return (
        days.reduce((total, entry) => (entry.day >= key ? total + entry.seconds : total), 0) +
        special.reduce((total, session) => total + secondsWithin(session, midnight, FAR_FUTURE, now), 0)
      );
    },
  };
}
