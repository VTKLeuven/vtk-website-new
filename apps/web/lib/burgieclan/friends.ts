import "server-only";

import { randomBytes } from "node:crypto";

import type { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import type {
  AppFriend,
  AppFriendCandidate,
  AppFriendError,
  AppFriendRequest,
  AppFriends,
  AppFriendInvite,
  AppFriendLink,
  AppFriendSession,
  AppFriendTimetable,
  AppPlanningFriendLesson,
  AppPlanningOperation,
  AppPlanningSession,
} from "@/lib/app-api/contract";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import { sendPushToUsers } from "@/lib/app-api/push";
import { createFriendRefToken, verifyFriendRefToken, verifyFriendToken } from "@/lib/app-api/tokens";
import { siteUrl } from "@/lib/seo";

/**
 * Vrienden in de planning van de app: wie wiens lessenrooster ziet, en de lessen
 * van een vriend die iemand in zijn eigen planning zette. Dezelfde vriendschap zet
 * jullie ook in elkaars groep "Vrienden" van Blokken (`lib/app-api/studyGroups.ts`).
 *
 * Het rooster zelf staat bij Burgieclan en wordt telkens namens de eigenaar
 * opgehaald. **Dit bestand is het slot ervoor**: elke aanvraag begint bij een
 * vriendschap van het ingelogde lid, nooit bij een account-id van buitenaf. Een
 * vriend ziet enkel de lessen die de eigenaar niet verborg, zonder wat hij
 * afvinkte, zijn deadlines of zijn privé items.
 */

const MAX_FRIENDS = 100;
const MAX_LESSONS = 60;
/** Zo lang geldt een bewaarde les zonder opnieuw te kijken; Burgieclan synchroniseert zelf ook per uur. */
const FRESH_MS = 60 * 60 * 1000;
/** De eigen planning wacht niet langer dan dit op het rooster van een vriend. */
const REFRESH_TIMEOUT_MS = 8_000;

export type Timetable = {
  subscribed: boolean;
  sessions: { session: AppFriendSession; hidden: boolean }[];
};
/** Haalt het rooster van een account op; `loadTimetable` in `planning.ts`. */
export type LoadTimetable = (userId: string) => Promise<Timetable>;

/** Geen vriend, of onbestaand: dezelfde fout, zodat een id niets verraadt. */
export class FriendNotFound extends Error {}
export class LessonNotFound extends Error {}
export class TooManyFriendLessons extends Error {}
export class FriendCodeError extends Error {
  constructor(readonly code: AppFriendError) {
    super(code);
  }
}

/** Enkel deze velden: een nieuw veld op een les wordt nooit vanzelf gedeeld. */
export function toFriendSession(session: AppPlanningSession): AppFriendSession {
  return {
    uid: session.uid,
    date: session.date,
    start: session.start,
    end: session.end,
    startMin: session.startMin,
    endMin: session.endMin,
    course: session.course,
    code: session.code,
    subject: session.subject,
    type: session.type,
    location: session.location,
    people: session.people,
  };
}

// ── Vriendschappen ───────────────────────────────────────────────────────────

const friendInclude = {
  userA: { select: { id: true, name: true } },
  userB: { select: { id: true, name: true } },
} satisfies Prisma.PlanningFriendshipInclude;

type FriendshipRow = Prisma.PlanningFriendshipGetPayload<{ include: typeof friendInclude }>;

const otherOf = (row: FriendshipRow, userId: string) => (row.userAId === userId ? row.userB : row.userA);
const mine = (userId: string) => ({ OR: [{ userAId: userId }, { userBId: userId }] });

export async function listFriends(userId: string): Promise<AppFriend[]> {
  const rows = await prisma.planningFriendship.findMany({ where: mine(userId), include: friendInclude });
  return rows
    .map((row) => ({ id: row.id, name: otherOf(row, userId).name }))
    .sort((a, b) => a.name.localeCompare(b.name, "nl"));
}

// ── De link voor in een groepschat ───────────────────────────────────────────

/** Zo lang werkt een link; lang genoeg voor wie zijn groepschat pas in het weekend leest. */
const LINK_DAYS = 14;
const LINK_CODE = /^[A-Za-z0-9_-]{16}$/;

export const friendLinkUrl = (code: string) => `${siteUrl()}/vriend/${code}`;

/** Je huidige link, of `null`: er wordt er geen gemaakt voor je erom vraagt. */
export async function friendLink(userId: string, now = new Date()): Promise<AppFriendLink | null> {
  const row = await prisma.planningFriendLink.findUnique({ where: { userId } });
  if (!row || row.expiresAt <= now) return null;
  return { url: friendLinkUrl(row.code), expiresAt: row.expiresAt.toISOString() };
}

/** Een nieuwe link. De vorige werkt vanaf nu niet meer. */
export async function createFriendLink(userId: string, now = new Date()): Promise<AppFriendLink> {
  const code = randomBytes(12).toString("base64url");
  const expiresAt = new Date(now.getTime() + LINK_DAYS * 24 * 60 * 60 * 1000);
  await prisma.planningFriendLink.upsert({
    where: { userId },
    update: { code, expiresAt, createdAt: now },
    create: { userId, code, expiresAt },
  });
  return { url: friendLinkUrl(code), expiresAt: expiresAt.toISOString() };
}

async function linkOwner(code: string, now = new Date()): Promise<string> {
  const row = LINK_CODE.test(code)
    ? await prisma.planningFriendLink.findUnique({ where: { code }, select: { userId: true, expiresAt: true } })
    : null;
  if (!row) throw new FriendCodeError("CODE_INVALID");
  if (row.expiresAt <= now) throw new FriendCodeError("CODE_EXPIRED");
  return row.userId;
}

/**
 * Van wie een link is. Je ziet dat voor je bevestigt: wie vrienden wordt, deelt ook
 * zijn eigen lessenrooster, en dat mag niet gebeuren door enkel een link te openen.
 */
export async function friendInvite(userId: string | null, code: string): Promise<AppFriendInvite> {
  const ownerId = await linkOwner(code);
  if (ownerId === userId) throw new FriendCodeError("OWN_CODE");
  const owner = await prisma.user.findUnique({ where: { id: ownerId }, select: { name: true } });
  if (!owner) throw new FriendCodeError("CODE_INVALID");
  const friends = userId
    ? await prisma.planningFriendship.count({ where: { AND: [mine(userId), mine(ownerId)] } })
    : 0;
  return { name: owner.name, alreadyFriends: friends > 0 };
}

async function friendIdFrom(code: string): Promise<string> {
  if (LINK_CODE.test(code.trim())) return linkOwner(code.trim());
  const verified = verifyFriendToken(code);
  if (!verified.ok) throw new FriendCodeError(verified.reason === "PASS_EXPIRED" ? "CODE_EXPIRED" : "CODE_INVALID");
  return verified.userId;
}

/** Iemands QR-code gescand of zijn link bevestigd: vanaf nu zien jullie elkaars rooster. Twee keer mag. */
export async function addFriend(userId: string, code: string): Promise<AppFriend> {
  const friendId = await friendIdFrom(code);
  if (friendId === userId) throw new FriendCodeError("OWN_CODE");
  const friend = await prisma.user.findUnique({ where: { id: friendId }, select: { name: true } });
  if (!friend) throw new FriendCodeError("CODE_INVALID");
  return befriend(userId, friendId, friend.name);
}

/**
 * Maakt twee leden vrienden (of geeft de vriendschap die er al is). Verzoeken tussen
 * hen hebben dan geen zin meer en gaan weg, in beide richtingen.
 */
async function befriend(userId: string, friendId: string, friendName: string): Promise<AppFriend> {
  const [userAId, userBId] = [userId, friendId].sort();
  const pair = { userAId_userBId: { userAId, userBId } };
  const existing = await prisma.planningFriendship.findUnique({ where: pair, select: { id: true } });
  if (!existing && (await prisma.planningFriendship.count({ where: mine(userId) })) >= MAX_FRIENDS) {
    throw new FriendCodeError("TOO_MANY_FRIENDS");
  }
  // Een upsert: twee vrienden die elkaar tegelijk scannen, maken er samen één.
  const row = existing ?? (await prisma.planningFriendship.upsert({ where: pair, create: { userAId, userBId }, update: {} }));
  await prisma.planningFriendRequest.deleteMany({ where: between(userId, friendId) });
  return { id: row.id, name: friendName };
}

const between = (a: string, b: string) => ({
  OR: [
    { fromId: a, toId: b },
    { fromId: b, toId: a },
  ],
});

// ── Zoeken op naam en verzoeken ──────────────────────────────────────────────
//
// Wie je niet naast je hebt en niet in een groepschat zit, zoek je op naam. Dat
// maakt nog geen vrienden: de ander moet aanvaarden, want vrienden zien elkaars
// lessen met uur en lokaal. Een account-id gaat daarbij nooit naar de app; een
// zoekresultaat draagt een ondertekende `ref` die na een uur vervalt.

/** Minstens zoveel letters, anders is een zoekopdracht een lijst van iedereen. */
export const FRIEND_SEARCH_MIN = 3;
const SEARCH_LIMIT = 20;
const REF_TTL_MS = 60 * 60 * 1000;
/** Zoveel verzoeken mogen tegelijk openstaan, zodat niemand iedereen kan bestoken. */
const MAX_OPEN_REQUESTS = 30;

const searchable = { active: true, deletedAt: null, onboardedAt: { not: null } } satisfies Prisma.UserWhereInput;

/** Hoe je tot een ander lid staat; bij `received` staat ook het verzoek dat op je wacht. */
type Standing = Pick<AppFriendCandidate, "status" | "requestId">;

/** Hoe je tot elk van deze leden staat. Een verzoek dat je weigerde, telt niet als `received`. */
export async function friendStandings(userId: string, ids: string[]): Promise<Map<string, Standing>> {
  const [friendships, requests] = await Promise.all([
    prisma.planningFriendship.findMany({
      where: { AND: [mine(userId), { OR: [{ userAId: { in: ids } }, { userBId: { in: ids } }] }] },
      select: { userAId: true, userBId: true },
    }),
    prisma.planningFriendRequest.findMany({
      where: {
        OR: [
          { fromId: userId, toId: { in: ids } },
          { toId: userId, fromId: { in: ids }, declinedAt: null },
        ],
      },
      select: { id: true, fromId: true, toId: true },
    }),
  ]);
  const friends = new Set(friendships.map((row) => (row.userAId === userId ? row.userBId : row.userAId)));
  const sent = new Set(requests.filter((row) => row.fromId === userId).map((row) => row.toId));
  const received = new Map(requests.filter((row) => row.toId === userId).map((row) => [row.fromId, row.id]));
  return new Map(
    ids.map((id): [string, Standing] => {
      if (friends.has(id)) return [id, { status: "friend" }];
      const requestId = received.get(id);
      if (requestId) return [id, { status: "received", requestId }];
      return [id, { status: sent.has(id) ? "sent" : "none" }];
    }),
  );
}

/** Leden waarvan elk woord van de zoekopdracht in de naam staat, met hoe je tot hen staat. */
export async function searchFriendCandidates(
  userId: string,
  query: string,
  now = new Date(),
): Promise<AppFriendCandidate[]> {
  const words = query.trim().split(/\s+/).filter(Boolean).slice(0, 4);
  if (words.join("").length < FRIEND_SEARCH_MIN) return [];
  const users = await prisma.user.findMany({
    where: {
      ...searchable,
      id: { not: userId },
      AND: words.map((word) => ({ name: { contains: word, mode: "insensitive" as const } })),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: SEARCH_LIMIT,
  });
  if (users.length === 0) return [];

  const standings = await friendStandings(userId, users.map((user) => user.id));
  const expiresAt = new Date(now.getTime() + REF_TTL_MS);
  return users.map((user): AppFriendCandidate => ({
    ref: createFriendRefToken(user.id, expiresAt),
    name: user.name,
    ...standings.get(user.id)!,
  }));
}

/** Je verzoeken: wat op jouw antwoord wacht, en wat jij stuurde. */
export async function listFriendRequests(
  userId: string,
): Promise<{ incoming: AppFriendRequest[]; outgoing: AppFriendRequest[] }> {
  const [incoming, outgoing] = await Promise.all([
    prisma.planningFriendRequest.findMany({
      where: { toId: userId, declinedAt: null, from: { deletedAt: null } },
      select: { id: true, createdAt: true, from: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.planningFriendRequest.findMany({
      where: { fromId: userId, to: { deletedAt: null } },
      select: { id: true, createdAt: true, to: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return {
    incoming: incoming.map((row) => ({ id: row.id, name: row.from.name, createdAt: row.createdAt.toISOString() })),
    outgoing: outgoing.map((row) => ({ id: row.id, name: row.to.name, createdAt: row.createdAt.toISOString() })),
  };
}

/** Wat elke route onder `/vrienden` teruggeeft: je vrienden en je verzoeken. */
export async function friendsPayload(userId: string, added?: AppFriend): Promise<AppFriends> {
  const [friends, requests] = await Promise.all([listFriends(userId), listFriendRequests(userId)]);
  return { friends, ...requests, ...(added ? { added } : {}) };
}

/** Een verzoek sturen aan wie je bij het zoeken vond (`ref`); zie `requestFriend`. */
export async function sendFriendRequest(userId: string, ref: string, now = new Date()): Promise<AppFriend | null> {
  const verified = verifyFriendRefToken(ref, now);
  if (!verified.ok) throw new FriendCodeError(verified.reason === "PASS_EXPIRED" ? "CODE_EXPIRED" : "CODE_INVALID");
  return requestFriend(userId, verified.userId, now);
}

/** Mag dit lid een verzoek krijgen? Dezelfde regel als `searchable`, op een rij die je al hebt. */
export function canBeAsked(user: { active: boolean; deletedAt: Date | null; onboardedAt: Date | null }): boolean {
  return user.active && user.deletedAt === null && user.onboardedAt !== null;
}

/**
 * Een verzoek sturen. Vroeg de ander jou al (ook als je dat weigerde), dan zijn jullie
 * meteen vrienden en geeft dit die vriend terug; anders `null`. **De aanroeper bewijst dat
 * je dit account mag kennen**: met een `ref` uit het zoeken, of omdat het in je groep zit
 * (`askGroupMember` in `lib/app-api/studyFriends.ts`).
 */
export async function requestFriend(userId: string, targetId: string, now = new Date()): Promise<AppFriend | null> {
  if (targetId === userId) throw new FriendCodeError("OWN_CODE");
  const [target, me] = await Promise.all([
    prisma.user.findFirst({ where: { id: targetId, ...searchable }, select: { name: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);
  if (!target || !me) throw new FriendCodeError("CODE_INVALID");

  const [userAId, userBId] = [userId, targetId].sort();
  const friendship = await prisma.planningFriendship.findUnique({
    where: { userAId_userBId: { userAId, userBId } },
    select: { id: true },
  });
  if (friendship) return { id: friendship.id, name: target.name };

  const reverse = await prisma.planningFriendRequest.findUnique({
    where: { fromId_toId: { fromId: targetId, toId: userId } },
    select: { id: true },
  });
  if (reverse) {
    const added = await befriend(userId, targetId, target.name);
    await notifyAccepted(targetId, me.name);
    return added;
  }

  const existing = await prisma.planningFriendRequest.findUnique({
    where: { fromId_toId: { fromId: userId, toId: targetId } },
    select: { id: true },
  });
  if (existing) return null;
  if ((await prisma.planningFriendship.count({ where: mine(userId) })) >= MAX_FRIENDS) {
    throw new FriendCodeError("TOO_MANY_FRIENDS");
  }
  if ((await prisma.planningFriendRequest.count({ where: { fromId: userId } })) >= MAX_OPEN_REQUESTS) {
    throw new FriendCodeError("TOO_MANY_REQUESTS");
  }
  try {
    await prisma.planningFriendRequest.create({ data: { fromId: userId, toId: targetId, createdAt: now } });
  } catch (error) {
    // Twee keer tegelijk gedrukt: het verzoek staat er al, en één melding volstaat.
    if ((error as { code?: string }).code === "P2002") return null;
    throw error;
  }
  const wanting = await usersWantingTopic([targetId], "friend.request");
  await sendPushToUsers(wanting, (locale) =>
    locale === "en"
      ? { title: `${me.name} wants to be your friend`, body: "Accept to see each other's classes and study time.", path: "/vrienden" }
      : { title: `${me.name} wil je vriend worden`, body: "Aanvaard om elkaars lessen en studietijd te zien.", path: "/vrienden" },
  );
  return null;
}

async function notifyAccepted(userId: string, friendName: string): Promise<void> {
  const wanting = await usersWantingTopic([userId], "friend.request");
  await sendPushToUsers(wanting, (locale) =>
    locale === "en"
      ? { title: `${friendName} is now your friend`, body: "You now see each other's classes and study time.", path: "/vrienden" }
      : { title: `${friendName} is nu je vriend`, body: "Jullie zien nu elkaars lessen en studietijd.", path: "/vrienden" },
  );
}

/** Een verzoek aan jou aanvaarden (dan zijn jullie vrienden) of weigeren. */
export async function answerFriendRequest(
  userId: string,
  requestId: string,
  accept: boolean,
  now = new Date(),
): Promise<AppFriend | null> {
  const row = await prisma.planningFriendRequest.findFirst({
    where: { id: requestId, toId: userId, declinedAt: null, from: { deletedAt: null } },
    select: { fromId: true, from: { select: { name: true } } },
  });
  if (!row) throw new FriendCodeError("REQUEST_NOT_FOUND");
  if (!accept) {
    await prisma.planningFriendRequest.updateMany({ where: { id: requestId, toId: userId }, data: { declinedAt: now } });
    return null;
  }
  const added = await befriend(userId, row.fromId, row.from.name);
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  if (me) await notifyAccepted(row.fromId, me.name);
  return added;
}

/** Je eigen verzoek intrekken. */
export async function withdrawFriendRequest(userId: string, requestId: string): Promise<void> {
  const { count } = await prisma.planningFriendRequest.deleteMany({ where: { id: requestId, fromId: userId } });
  if (count === 0) throw new FriendCodeError("REQUEST_NOT_FOUND");
}

/** Stopt het in beide richtingen; de lessen die jullie van elkaar overnamen, gaan mee weg. */
export async function removeFriend(userId: string, friendshipId: string): Promise<void> {
  const { count } = await prisma.planningFriendship.deleteMany({ where: { id: friendshipId, ...mine(userId) } });
  if (count === 0) throw new FriendNotFound();
}

async function requireFriend(userId: string, friendshipId: string) {
  const row = await prisma.planningFriendship.findFirst({
    where: { id: friendshipId, ...mine(userId) },
    include: friendInclude,
  });
  if (!row) throw new FriendNotFound();
  return otherOf(row, userId);
}

export async function friendTimetable(
  userId: string,
  friendshipId: string,
  load: LoadTimetable,
): Promise<AppFriendTimetable> {
  const friend = await requireFriend(userId, friendshipId);
  const timetable = await load(friend.id);
  return {
    id: friendshipId,
    subscribed: timetable.subscribed,
    sessions: timetable.sessions.filter((entry) => !entry.hidden).map((entry) => entry.session),
  };
}

// ── Lessen van een vriend in je eigen planning ───────────────────────────────

export type FriendOperation = Extract<AppPlanningOperation, { op: "addFriendLesson" | "removeFriendLesson" }>;

export function isFriendOperation(operation: AppPlanningOperation): operation is FriendOperation {
  return operation.op === "addFriendLesson" || operation.op === "removeFriendLesson";
}

/** 0 = maandag, in UTC gerekend zodat geen tijdzone de dag verschuift. */
export function weekdayOf(date: string): number {
  return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
}

export type LessonSelector = {
  uid: string;
  weekly: boolean;
  course: string;
  weekday: number;
  start: string;
  location: string | null;
};

/**
 * Welke lessen uit een rooster bij een bewaarde les horen. Wekelijks is hetzelfde
 * vak op dezelfde dag en hetzelfde uur; het lokaal telt enkel om te kiezen wanneer
 * twee groepen tegelijk vallen, want een lokaal verandert al eens.
 */
export function matchingSessions(sessions: AppFriendSession[], lesson: LessonSelector): AppFriendSession[] {
  if (!lesson.weekly) return sessions.filter((session) => session.uid === lesson.uid);
  const byDate = new Map<string, AppFriendSession[]>();
  for (const session of sessions) {
    if (
      session.course !== lesson.course ||
      session.start !== lesson.start ||
      weekdayOf(session.date) !== lesson.weekday
    ) {
      continue;
    }
    byDate.set(session.date, [...(byDate.get(session.date) ?? []), session]);
  }
  return [...byDate.values()].map(
    (day) =>
      day.find((session) => session.uid === lesson.uid) ??
      day.find((session) => session.location === lesson.location) ??
      day[0],
  );
}

export async function applyFriendOperation(
  userId: string,
  operation: FriendOperation,
  load: LoadTimetable,
): Promise<void> {
  if (operation.op === "removeFriendLesson") {
    const row = await prisma.planningFriendLesson.findFirst({ where: { id: operation.id, userId } });
    if (!row) throw new LessonNotFound();
    if (operation.uid !== null && row.weekly) {
      if (row.skipped.includes(operation.uid)) return;
      await prisma.planningFriendLesson.update({
        where: { id: row.id },
        data: { skipped: { push: operation.uid } },
      });
    } else {
      await prisma.planningFriendLesson.deleteMany({ where: { id: row.id, userId } });
    }
    return;
  }

  const friend = await requireFriend(userId, operation.friendId);
  const timetable = await load(friend.id);
  const found = timetable.sessions.find((entry) => entry.session.uid === operation.uid && !entry.hidden);
  if (!found) throw new LessonNotFound();

  const { session } = found;
  const lesson: LessonSelector = {
    uid: session.uid,
    weekly: operation.weekly,
    course: session.course,
    weekday: weekdayOf(session.date),
    start: session.start,
    location: session.location,
  };
  const existing = await prisma.planningFriendLesson.findFirst({
    where: {
      userId,
      friendshipId: operation.friendId,
      weekly: operation.weekly,
      ...(operation.weekly
        ? { course: lesson.course, weekday: lesson.weekday, start: lesson.start }
        : { uid: lesson.uid }),
    },
    select: { id: true, skipped: true },
  });
  if (existing) {
    // Opnieuw toevoegen: een week die je eruit haalde, staat er dan weer in.
    await prisma.planningFriendLesson.update({
      where: { id: existing.id },
      data: { skipped: existing.skipped.filter((uid) => uid !== operation.uid) },
    });
    return;
  }
  if ((await prisma.planningFriendLesson.count({ where: { userId } })) >= MAX_LESSONS) throw new TooManyFriendLessons();
  await prisma.planningFriendLesson.create({
    data: {
      friendshipId: operation.friendId,
      userId,
      ...lesson,
      snapshot: matchingSessions(timetable.sessions.map((entry) => entry.session), lesson),
      refreshedAt: new Date(),
    },
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("TIMEOUT")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * De lessen van vrienden in deze planning. Ouder dan een uur: opnieuw uit het
 * rooster van die vriend, zodat een ander lokaal of een geschrapte les meekomt.
 * Lukt dat niet, of ontkoppelde de vriend zijn rooster, dan blijft de laatste
 * stand staan: een les mag niet stil uit iemands planning vallen. Ook een les die
 * de vriend intussen zelf verborg, blijft; ze gaat nog altijd door.
 */
export async function friendLessons(userId: string, load: LoadTimetable): Promise<AppPlanningFriendLesson[]> {
  const rows = await prisma.planningFriendLesson.findMany({
    where: { userId },
    include: { friendship: { include: friendInclude } },
    orderBy: { createdAt: "asc" },
  });
  const now = Date.now();
  const stale = rows.filter((row) => now - row.refreshedAt.getTime() > FRESH_MS);
  const timetables = new Map<string, Timetable>();
  await Promise.all(
    [...new Set(stale.map((row) => otherOf(row.friendship, userId).id))].map(async (friendId) => {
      try {
        timetables.set(friendId, await withTimeout(load(friendId), REFRESH_TIMEOUT_MS));
      } catch (error) {
        console.warn("[planning] het rooster van een vriend kon niet ververst worden", error);
      }
    }),
  );

  return Promise.all(
    rows.map(async (row) => {
      const friend = otherOf(row.friendship, userId);
      let sessions = row.snapshot as unknown as AppFriendSession[];
      const timetable = stale.includes(row) ? timetables.get(friend.id) : undefined;
      if (timetable?.subscribed) {
        sessions = matchingSessions(timetable.sessions.map((entry) => entry.session), row);
        // `updateMany`: is de rij intussen verwijderd, dan is dat geen fout.
        await prisma.planningFriendLesson.updateMany({
          where: { id: row.id },
          data: { snapshot: sessions, refreshedAt: new Date() },
        });
      }
      return {
        id: row.id,
        friendId: row.friendshipId,
        friendName: friend.name,
        weekly: row.weekly,
        sessions: sessions.filter((session) => !row.skipped.includes(session.uid)),
      };
    }),
  );
}
