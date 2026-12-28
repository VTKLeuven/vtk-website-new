import "server-only";

import { prisma } from "@vtk/db";

import { STUDY_NEW_YEAR_HAT, studyLookKey, type AppStudyOverview } from "@/lib/app-api/contract";
import { overlapping, runSpans, STUDY_SESSION_BUILD_INCLUDE, type StudySessionRow } from "@/lib/app-api/study";
import { STUDY_SWITCH_GRACE_MS } from "@/lib/app-api/studyStretch";
import { brusselsWallClockMinutes, brusselsYMD } from "@/lib/brussels";

/**
 * Wie op 1 januari om middernacht zat te blokken, krijgt een hoedje voor zijn figuur dat niet te
 * koop is (28 december 2026).
 *
 * **Er draait om middernacht niets.** Of je het verdiende, volgt uit je rijen in `StudySession`,
 * op het moment dat de app erom vraagt; een server die net dan herstart, of een app die pas de dag
 * erna weer opengaat, verandert dus niets aan de uitkomst.
 *
 * Wat "zat te blokken" betekent (`studiedIntoNewYear`):
 * - je teller liep om 0:00 in Brussel. De pauze die een pomodoro zelf neemt, telt als lopen;
 * - of je pauzeerde in het halfuur ervoor en ging erna in hetzelfde gebouw verder: wie buiten naar
 *   het vuurwerk gaat kijken, verliest het niet;
 * - of je wisselde net dan van gebouw (`STUDY_SWITCH_GRACE_MS`).
 * Een teller die nog loopt, telt maar tot het laatste levensteken. Wie zonder netwerk zat of nog
 * moet zeggen of hij vergat te stoppen, weet het dus zodra de app weer van zich laat horen, en wat
 * hij zonder netwerk deed, komt binnen met het moment waarop hij het deed (`actionMoment`). Wat de
 * site vanzelf afsloot, telt tot waar ze het als studietijd telt.
 *
 * **Achteraf tijd bijzetten verdient het niet**: die rijen heten `edit`. En wie het verdiende, houdt
 * het als hij die avond later inkort of weggooit (`keepNewYearHat`).
 */

/** De sleutel zoals hij in `granted` en in een figuur staat: `head.vuurwerkhoed`. */
export const NEW_YEAR_HAT_KEY = studyLookKey("head", STUDY_NEW_YEAR_HAT);
/** Van jou; de rij komt er zodra je het cadeau opent, of je die avond aanpast. */
const OWNED = `look:${NEW_YEAR_HAT_KEY}`;
/** Van jou, maar nog in het papier: je paste die avond aan voor je het cadeau zag. */
export const NEW_YEAR_WRAPPED = `gift:${NEW_YEAR_HAT_KEY}`;

const PAUSE_BEFORE_MS = 30 * 60_000;
/** Zo lang laat het overzicht het cadeau zien; daarna is het nog altijd van jou, in de kiezer van je figuur. */
const GIFT_DAYS = 60;

/** Middernacht in Brussel waarop het jaar van `now` begon. */
export function newYearOf(now: Date): { year: number; midnight: Date } {
  const { year } = brusselsYMD(now);
  return { year, midnight: brusselsWallClockMinutes({ year, month: 1, day: 1 }, 0) };
}

/** Of deze rijen (van één persoon) laten zien dat hij om `midnight` zat te blokken; zie hierboven. */
export function studiedIntoNewYear(rows: StudySessionRow[], midnight: Date, now: Date): boolean {
  const at = midnight.getTime();
  const spans = rows
    .filter((row) => row.endedReason !== "edit")
    .flatMap((row) => {
      const known = row.endedAt ? now : new Date(Math.min(now.getTime(), row.lastSeenAt.getTime()));
      return known <= row.startedAt ? [] : runSpans(row, known).map(([from, to]) => ({ from, to, build: row.buildId ?? row.id }));
    });
  if (spans.some((span) => span.from <= at && span.to > at)) return true;
  return spans.some(
    (before) =>
      before.to <= at &&
      at - before.to <= PAUSE_BEFORE_MS &&
      spans.some(
        (after) => after.from > at && (after.build === before.build || after.from - before.to <= STUDY_SWITCH_GRACE_MS),
      ),
  );
}

async function earned(userId: string, now: Date): Promise<boolean> {
  const { midnight } = newYearOf(now);
  const around = PAUSE_BEFORE_MS + STUDY_SWITCH_GRACE_MS;
  const near = await prisma.studySession.findMany({
    where: { userId, ...overlapping(new Date(midnight.getTime() - around), new Date(midnight.getTime() + around)) },
    include: STUDY_SESSION_BUILD_INCLUDE,
  });
  if (near.length === 0) return false;
  // Na een lange pauze kan het vervolg een rij verder staan, in hetzelfde gebouw.
  const builds = near.flatMap((row) => (row.buildId ? [row.buildId] : []));
  const same = builds.length
    ? await prisma.studySession.findMany({
        where: { userId, buildId: { in: builds }, id: { notIn: near.map((row) => row.id) } },
        include: STUDY_SESSION_BUILD_INCLUDE,
      })
    : [];
  return studiedIntoNewYear([...near, ...same], midnight, now);
}

async function hatRows(userId: string) {
  const rows = await prisma.studyItem.findMany({
    where: { userId, item: { in: [OWNED, NEW_YEAR_WRAPPED] } },
    select: { item: true },
  });
  const items = rows.map((row) => row.item);
  return { owned: items.includes(OWNED), wrapped: items.includes(NEW_YEAR_WRAPPED) };
}

/** `[head.vuurwerkhoed]` als het van jou is, geopend of niet; voor `granted` in de winkel. */
export async function newYearHatOf(userId: string, now: Date = new Date()): Promise<string[]> {
  const { owned } = await hatRows(userId);
  return owned || (await earned(userId, now)) ? [NEW_YEAR_HAT_KEY] : [];
}

/** Het cadeau dat nog dicht is, voor het overzicht van Blokken. Buiten januari en februari kost dit niets. */
export async function newYearGift(userId: string, now: Date): Promise<NonNullable<AppStudyOverview["gift"]> | null> {
  const { year, midnight } = newYearOf(now);
  if (now.getTime() - midnight.getTime() > GIFT_DAYS * 24 * 60 * 60_000) return null;
  const { owned, wrapped } = await hatRows(userId);
  const closed = wrapped || (!owned && (await earned(userId, now)));
  return closed ? { item: NEW_YEAR_HAT_KEY, year } : null;
}

/** Het cadeau openen: vanaf nu staat het nergens meer als nieuw. `false` als er geen voor je is. */
export async function openNewYearGift(userId: string, now: Date = new Date()): Promise<boolean> {
  const { owned, wrapped } = await hatRows(userId);
  if (!owned) {
    if (!(await earned(userId, now))) return false;
    await prisma.studyItem.createMany({ data: [{ userId, item: OWNED, price: 0 }], skipDuplicates: true });
  }
  if (wrapped) await prisma.studyItem.deleteMany({ where: { userId, item: NEW_YEAR_WRAPPED } });
  return true;
}

/**
 * Voor je een vorige keer aanpast of weggooit: wat je die nacht verdiende, ligt eerst vast. De
 * aanpassing kan het dan niet meer afnemen, en het cadeau blijft dicht tot je het opent.
 */
export async function keepNewYearHat(userId: string, now: Date): Promise<void> {
  if ((await hatRows(userId)).owned || !(await earned(userId, now))) return;
  await prisma.studyItem.createMany({
    data: [OWNED, NEW_YEAR_WRAPPED].map((item) => ({ userId, item, price: 0 })),
    skipDuplicates: true,
  });
}
