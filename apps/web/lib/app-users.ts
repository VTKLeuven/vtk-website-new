import { prisma } from "@vtk/db";
import { STUDY_SESSION_BUILD_INCLUDE, netSeconds } from "@/lib/app-api/study";
import { currentStudyYear, currentWorkingYear } from "@/lib/workingYear";

/**
 * Wie heeft de VTK-app, en wie niet (Admin › Website › App › Wie heeft de app).
 *
 * "De app hebben" betekent hier: ooit ingelogd in de app. Een installatie zonder
 * login (`AppInstall.userId` leeg) is van niemand bekend en telt dus nergens.
 * Twee bronnen samen:
 *
 * - `AppInstall`: sinds de gebruiksrapporten van 24 november 2026. Een
 *   installatie houdt haar laatste `userId`, ook na uitloggen.
 * - `AppPushDevice`: een pushtoken, ook van voor die update. Wie de app eerder
 *   had en die update nog niet opende, staat enkel hier.
 *
 * Bewust enkel of iemand de app heeft, op welk toestel en wanneer laatst, en
 * hoeveel er in "Samen blokken" al is gestudeerd. Wat iemand verder in de app
 * deed (schermen, bestellingen) blijft enkel in de totalen van de statistieken.
 * Zie docs/app-gebruik.md.
 */

/**
 * `buiten` is elk account met de app dat dit werkingsjaar in geen enkele
 * praesidiumpost zit: de vraag "hoeveel studenten hebben de app, buiten
 * onszelf?". `andere-faculteit` is elk account met de app dat volgens KU Leuven
 * niet aan de faculteit Ingenieurswetenschappen studeert (`User.firwStudent`
 * uit), dus studenten die niet tot de kring horen maar de app wel hebben.
 */
export type AppUserPopulation = "praesidium" | "leden" | "alle" | "buiten" | "andere-faculteit";
/**
 * Wat de KU Leuven-login over de faculteit zei. `firw`: Ingenieurswetenschappen;
 * `elders`: gecontroleerd en een andere faculteit (of geen student);
 * `onbekend`: nooit gecontroleerd (`firwStudentChangedAt` leeg), want sinds die
 * kolom bestaat nog geen KU Leuven-login met userinfo. Dat is "niet gevraagd",
 * niet "nee".
 */
export type AppUserFaculty = "firw" | "elders" | "onbekend";
export type AppUserStatus = "alle" | "met" | "zonder";
/** `nieuw`: wie de app het laatst kreeg, eerst. */
export type AppUserSort = "naam" | "nieuw";

export type AppUsage = {
  platforms: Array<"ios" | "android">;
  firstSeenAt: Date;
  lastSeenAt: Date;
  /** Meldingen aan op minstens één toestel; null zolang het nergens gevraagd is. */
  pushEnabled: boolean | null;
  appVersion: string | null;
};

export type AppStudyUsage = {
  /** Netto seconden over alle sessies, inclusief wat op dit moment loopt. */
  seconds: number;
};

export type AppUserRow = {
  userId: string;
  name: string;
  email: string;
  rNumber: string | null;
  /** De praesidiumposten van dit werkingsjaar; leeg = niet in het praesidium. */
  posts: string[];
  faculty: AppUserFaculty;
  app: AppUsage | null;
  /** Studiesessies in "Samen blokken"; null = nog nooit een sessie gestart. */
  study: AppStudyUsage | null;
};

export type AppUserTotals = {
  total: number;
  withApp: number;
  ios: number;
  android: number;
  /** Met de app, maar de laatste 30 dagen niet meer geopend. */
  dormant: number;
  /** Met de app en dit werkingsjaar in geen enkele praesidiumpost. */
  outsidePraesidium: number;
  /** Met de app, maar de faculteit is nooit door KU Leuven bevestigd of ontkend. */
  facultyUnknown: number;
};

export function parsePopulation(raw: string | undefined): AppUserPopulation {
  return raw === "leden" || raw === "alle" || raw === "buiten" || raw === "andere-faculteit" ? raw : "praesidium";
}

/** De groepen die vertrekken van elk account met de app, niet van een ledenlijst. */
export function isEveryAccount(population: AppUserPopulation): boolean {
  return population === "alle" || population === "buiten" || population === "andere-faculteit";
}

export function facultyOf(user: { firwStudent: boolean; firwStudentChangedAt: Date | null }): AppUserFaculty {
  if (user.firwStudent) return "firw";
  return user.firwStudentChangedAt ? "elders" : "onbekend";
}

/** Zonder keuze: bij elk account met de app de nieuwste eerst, anders op naam. */
export function parseSort(raw: string | undefined, population: AppUserPopulation): AppUserSort {
  if (raw === "naam" || raw === "nieuw") return raw;
  return isEveryAccount(population) ? "nieuw" : "naam";
}

export function parseStatus(raw: string | undefined): AppUserStatus {
  return raw === "met" || raw === "zonder" ? raw : "alle";
}

const DAY = 86_400_000;

/** Telt hoeveel van een groep de app heeft. Pure functie: zie de test. */
export function appUserTotals(rows: AppUserRow[], now: Date): AppUserTotals {
  const since = now.getTime() - 30 * DAY;
  let withApp = 0;
  let ios = 0;
  let android = 0;
  let dormant = 0;
  let outsidePraesidium = 0;
  let facultyUnknown = 0;
  for (const row of rows) {
    if (!row.app) continue;
    withApp += 1;
    if (row.posts.length === 0) outsidePraesidium += 1;
    if (row.faculty === "onbekend") facultyUnknown += 1;
    if (row.app.platforms.includes("ios")) ios += 1;
    if (row.app.platforms.includes("android")) android += 1;
    if (row.app.lastSeenAt.getTime() < since) dormant += 1;
  }
  return { total: rows.length, withApp, ios, android, dormant, outsidePraesidium, facultyUnknown };
}

/**
 * Filtert op status en zoekterm, en sorteert: zonder app eerst wanneer je beide
 * ziet (dat is wie je wil aanspreken), daarna op naam. Met `nieuw` staat wie de
 * app het laatst kreeg bovenaan (de vroegste installatie van die persoon), en
 * wie ze niet heeft onderaan.
 */
export function filterAppUsers(
  rows: AppUserRow[],
  status: AppUserStatus,
  query: string,
  sort: AppUserSort = "naam",
): AppUserRow[] {
  const needle = query.trim().toLocaleLowerCase("nl-BE");
  return rows
    .filter((row) => (status === "met" ? row.app !== null : status === "zonder" ? row.app === null : true))
    .filter((row) => {
      if (!needle) return true;
      return [row.name, row.email, row.rNumber ?? "", ...row.posts].some((value) =>
        value.toLocaleLowerCase("nl-BE").includes(needle),
      );
    })
    .sort((a, b) => {
      if (sort === "nieuw") {
        if ((a.app === null) !== (b.app === null)) return a.app === null ? 1 : -1;
        const diff = (b.app?.firstSeenAt.getTime() ?? 0) - (a.app?.firstSeenAt.getTime() ?? 0);
        if (diff !== 0) return diff;
      } else if (status === "alle" && (a.app === null) !== (b.app === null)) {
        return a.app === null ? -1 : 1;
      }
      return a.name.localeCompare(b.name, "nl-BE", { sensitivity: "base" });
    });
}

/** Per account: of en hoe het de app heeft, uit de installaties en de pushtokens samen. */
async function appUsageByUser(userIds: string[] | null): Promise<Map<string, AppUsage>> {
  if (userIds !== null && userIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<
    Array<{
      userId: string;
      platforms: string[];
      firstSeenAt: Date;
      lastSeenAt: Date;
      pushEnabled: boolean | null;
      appVersion: string | null;
    }>
  >`
    SELECT "userId",
           array_agg(DISTINCT platform) AS platforms,
           min(first) AS "firstSeenAt",
           max(last) AS "lastSeenAt",
           bool_or(push) AS "pushEnabled",
           (array_agg(version ORDER BY last DESC) FILTER (WHERE version IS NOT NULL))[1] AS "appVersion"
    FROM (
      SELECT "userId", platform::text AS platform, "firstSeenAt" AS first, "lastSeenAt" AS last,
             "pushEnabled" AS push, "appVersion" AS version
      FROM "AppInstall"
      WHERE "userId" IS NOT NULL
      UNION ALL
      SELECT "userId", platform::text, "createdAt", "lastSeenAt", true, "appVersion"
      FROM "AppPushDevice"
    ) devices
    WHERE ${userIds === null} OR "userId" = ANY(${userIds ?? []}::text[])
    GROUP BY "userId"
  `;
  return new Map(
    rows.map((row) => [
      row.userId,
      {
        platforms: (["ios", "android"] as const).filter((platform) => row.platforms.includes(platform)),
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        pushEnabled: row.pushEnabled,
        appVersion: row.appVersion,
      },
    ]),
  );
}

/**
 * Per account: de studietijd in "Samen blokken", in seconden. Wat al af is staat
 * vast in `seconds`; wat nu loopt rekenen we bij met `netSeconds`, zodat het
 * beheer dezelfde tijd ziet als het lid zelf. Geen sessies = geen entry.
 */
async function studyUsageByUser(userIds: string[], now: Date): Promise<Map<string, AppStudyUsage>> {
  if (userIds.length === 0) return new Map();
  const [settled, open] = await Promise.all([
    prisma.$queryRaw<Array<{ userId: string; seconds: number }>>`
      SELECT "userId", COALESCE(SUM("seconds"), 0)::int AS seconds
      FROM "StudySession"
      WHERE "userId" = ANY(${userIds}::text[])
      GROUP BY "userId"
    `,
    prisma.studySession.findMany({ where: { userId: { in: userIds }, endedAt: null }, include: STUDY_SESSION_BUILD_INCLUDE }),
  ]);
  const usage = new Map<string, AppStudyUsage>();
  for (const row of settled) usage.set(row.userId, { seconds: row.seconds });
  for (const session of open) {
    const entry = usage.get(session.userId) ?? { seconds: 0 };
    entry.seconds += netSeconds(session, now);
    usage.set(session.userId, entry);
  }
  return usage;
}

/**
 * Studietijd zoals de app ze toont (`formatSpan` in vtk-app): "45 min", "2u" of
 * "2u 45". Het uur heet `u` in het Nederlands en `h` in het Engels. Uren blijven
 * uren, ook boven de dag: een groot bouwwerk van 100 uur is geen "4 dagen".
 */
export function formatStudySeconds(seconds: number, nl: boolean): string {
  const minutes = Math.max(0, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const h = nl ? "u" : "h";
  return rest === 0 ? `${hours}${h}` : `${hours}${h} ${String(rest).padStart(2, "0")}`;
}

const PERSON = {
  id: true,
  name: true,
  email: true,
  rNumber: true,
  firwStudent: true,
  firwStudentChangedAt: true,
} as const;

type Person = {
  id: string;
  name: string;
  email: string;
  rNumber: string | null;
  firwStudent: boolean;
  firwStudentChangedAt: Date | null;
};

/**
 * De groep met per persoon de app. `alle` is elk account dat de app heeft: wie
 * ze niet heeft, is daar elk account op de site, en zo'n lijst zegt niets.
 * `buiten` is daarvan wie dit werkingsjaar niet in het praesidium zit,
 * `andere-faculteit` wie volgens KU Leuven niet aan de faculteit studeert. Wie
 * nooit gecontroleerd werd, staat daar ook bij, met `faculty: "onbekend"`.
 *
 * De praesidiumposten komen bij elke groep mee, ook bij de leden en bij elk
 * account: zo zie je overal wie van het praesidium is, en telt
 * `outsidePraesidium` de rest.
 */
export async function loadAppUsers(population: AppUserPopulation, locale: "nl" | "en", now = new Date()): Promise<AppUserRow[]> {
  const people = new Map<string, Person & { posts: string[] }>();

  if (population === "praesidium") {
    const memberships = await prisma.groupMembership.findMany({
      where: { year: currentWorkingYear(now), group: { type: "PRAESIDIUM" } },
      select: {
        user: { select: PERSON },
        group: { select: { nameNl: true, nameEn: true, orderInPraesidium: true } },
      },
      orderBy: { group: { orderInPraesidium: "asc" } },
    });
    for (const { user, group } of memberships) {
      const entry = people.get(user.id) ?? { ...user, posts: [] };
      const post = locale === "nl" ? group.nameNl : group.nameEn;
      if (!entry.posts.includes(post)) entry.posts.push(post);
      people.set(user.id, entry);
    }
  } else if (population === "leden") {
    const memberships = await prisma.membership.findMany({
      where: { year: currentStudyYear(now), activatedAt: { not: null } },
      select: { user: { select: PERSON } },
    });
    for (const { user } of memberships) people.set(user.id, { ...user, posts: [] });
  }

  const everyAccount = isEveryAccount(population);
  const usage = await appUsageByUser(everyAccount ? null : [...people.keys()]);

  if (everyAccount) {
    const users = await prisma.user.findMany({
      where: {
        id: { in: [...usage.keys()] },
        ...(population === "andere-faculteit" ? { firwStudent: false } : {}),
      },
      select: PERSON,
    });
    for (const user of users) people.set(user.id, { ...user, posts: [] });
  }

  if (population !== "praesidium" && people.size > 0) {
    const memberships = await prisma.groupMembership.findMany({
      where: { year: currentWorkingYear(now), group: { type: "PRAESIDIUM" }, userId: { in: [...people.keys()] } },
      select: { userId: true, group: { select: { nameNl: true, nameEn: true } } },
      orderBy: { group: { orderInPraesidium: "asc" } },
    });
    for (const { userId, group } of memberships) {
      const entry = people.get(userId);
      const post = locale === "nl" ? group.nameNl : group.nameEn;
      if (entry && !entry.posts.includes(post)) entry.posts.push(post);
    }
  }

  if (population === "buiten") {
    for (const [id, person] of people) if (person.posts.length > 0) people.delete(id);
  }

  const study = await studyUsageByUser([...people.keys()], now);

  return [...people.values()].map((person) => ({
    userId: person.id,
    name: person.name,
    email: person.email,
    rNumber: person.rNumber,
    posts: person.posts,
    faculty: facultyOf(person),
    app: usage.get(person.id) ?? null,
    study: study.get(person.id) ?? null,
  }));
}
