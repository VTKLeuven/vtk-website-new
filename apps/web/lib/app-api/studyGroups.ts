import "server-only";

import { Prisma } from "@prisma/client";

import { prisma } from "@vtk/db";
import { pick } from "@vtk/i18n";

import { absoluteMediaUrl } from "@/lib/app-api/media";
import {
  STUDY_AVATAR_DRAWN,
  appLocaleFrom,
  currentLandmarkKey,
  stopwatchBuilding,
  type AppLocale,
  type AppStudyDay,
  type AppStudyGroup,
  type AppStudyMemberState,
  type AppStudyOverview,
  type AppStudyPeriod,
  type AppStudyPost,
  type AppStudySession,
} from "@/lib/app-api/contract";
import {
  STUDY_MAX_SECONDS,
  activeBuild,
  awaitsAnswer,
  closeAbandonedSessions,
  closesAt,
  countsOnBoard,
  dayStart,
  freeDaysOf,
  isLive,
  landmarkStates,
  netSeconds,
  pomodoroPosition,
  secondsWithin,
  streakFrom,
  studyLockRequiredFrom,
  weekStart,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { birdsOf, birdsSince, type BirdSession } from "@/lib/app-api/studyBirds";
import { lockedBuildingsFor, lockedBuildingsOf } from "@/lib/app-api/studyLocks";
import { shortNameAmong, type VisitorNames } from "@/lib/app-api/memberNames";
import { openPausesOf } from "@/lib/app-api/studyPauses";
import { secretBuildingsOf, veilBuilding } from "@/lib/app-api/studySecretBuildings";
import { readStudyLook, wornStudyDrawing } from "@/lib/app-api/studyCity";
import { partnersAmong } from "@/lib/app-api/studyEasterEggs";
import { isAppRequest } from "@/lib/app-api/usage";
import { SETTLED, ownTallies, settledSeconds, straddling } from "@/lib/app-api/studyTallies";
import { brusselsWallClockMinutes, brusselsYMD, shiftYMD, ymdKey, type YMD } from "@/lib/brussels";
import { currentWorkingYear, formatWorkingYear, workingYearStart } from "@/lib/workingYear";

/**
 * Studiegroepen: wie er met wie vergelijkt.
 *
 * **Een groep is de enige plek waar je tijd zichtbaar is.** Er is geen ranglijst
 * per opleiding en geen VTK-brede lijst; die zouden vooral meten wie geen leven
 * heeft, en niemand gaf zich daarvoor op. Stap je uit een groep, dan ben je uit
 * die lijst weg. Zie `docs/design-decisions.md`.
 *
 * **De code is de hele toegangscontrole**, en dat is bewust: dit is een blokgroep
 * onder vrienden en geen kluis. Hij is wel lang genoeg om niet te raden te zijn
 * en geschreven in tekens die je niet verkeerd overtikt.
 *
 * **De uitzondering is de praesidiumgroep** (november 2026). Wie op een post van
 * het huidige praesidium staat, zit daar vanzelf in, zonder code, met een
 * competitie per persoon en per post. Ze staat niet in de databank als
 * `StudyGroup`: de leden zijn de posten van het werkingsjaar, min wie uitstapte
 * (`StudyProfile.praesidiumLeftYear`). Zo volgt ze het praesidium zonder dat er
 * iets gesynchroniseerd moet worden. Zie "Samen blokken" in
 * `docs/design-decisions.md`.
 *
 * **En de groep "Vrienden"** (26 december 2026): jij en al je vrienden uit de app
 * (`PlanningFriendship`), ook vanzelf en ook niet in de databank. Ze is voor iedereen een
 * andere, dus wat een gedeelde groep vraagt, kan er niet: een code, een doel, pauze vragen.
 * Wie eruit stapt (`StudyProfile.friendsGroupLeftAt`), verdwijnt ook uit die van zijn vrienden.
 */

/** Het id van de praesidiumgroep is dit plus het werkingsjaar. */
export const PRAESIDIUM_GROUP_PREFIX = "praesidium-";

function isPraesidiumGroupId(groupId: string): boolean {
  return groupId.startsWith(PRAESIDIUM_GROUP_PREFIX);
}

/** Het id van de groep met al je vrienden: voor iedereen hetzelfde id, met andere mensen erin. */
export const FRIENDS_GROUP_ID = "vrienden";

export type StudyGroupKind = NonNullable<AppStudyGroup["kind"]>;

/** Geen I, O, 0 of 1: dat zijn de tekens die mensen fout overnemen van een scherm. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;
const MAX_GROUPS_PER_USER = 10;
const MAX_MEMBERS = 50;
const NAME_MIN = 2;
const NAME_MAX = 40;
/** Hoeveel dagen geschiedenis het weekoverzicht en de reeks nodig hebben. */
const HISTORY_DAYS = 400;

export class StudyGroupError extends Error {
  constructor(
    public readonly code:
      | "NOT_FOUND"
      | "GROUP_FULL"
      | "TOO_MANY_GROUPS"
      | "INVALID_NAME"
      | "NOT_OWNER"
      | "NOT_A_MEMBER",
  ) {
    super(code);
    this.name = "StudyGroupError";
  }
}

function randomCode(): string {
  let code = "";
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Wat iemand intikt is zelden wat er in de databank staat: kleine letters,
 * spaties, een streepje in het midden. Dat halen we eraf.
 *
 * Er wordt bewust **niets gegokt**. Een getypte O of 1 staat niet in het
 * alfabet, dus is het een vergissing, en er is geen teken waar ze duidelijk voor
 * bedoeld was. Zo'n code geeft dan gewoon "niet gevonden", en dat is eerlijker
 * dan iemand stilletjes in de verkeerde groep zetten.
 */
export function normaliseCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, CODE_LENGTH);
}

function cleanName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < NAME_MIN || name.length > NAME_MAX) throw new StudyGroupError("INVALID_NAME");
  return name;
}

export async function createStudyGroup(userId: string, rawName: string): Promise<string> {
  const name = cleanName(rawName);

  const mine = await prisma.studyGroupMember.count({ where: { userId } });
  if (mine >= MAX_GROUPS_PER_USER) throw new StudyGroupError("TOO_MANY_GROUPS");

  // Botsingen zijn zeldzaam maar niet onmogelijk; vijf pogingen is ruim.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = randomCode();
    const taken = await prisma.studyGroup.count({ where: { code } });
    if (taken > 0) continue;

    const group = await prisma.studyGroup.create({
      data: {
        name,
        code,
        ownerId: userId,
        members: { create: { userId, role: "owner" } },
      },
      select: { id: true },
    });
    return group.id;
  }

  throw new Error("STUDY_CODE_EXHAUSTED");
}

export async function joinStudyGroup(userId: string, rawCode: string): Promise<string> {
  const code = normaliseCode(rawCode);
  if (code.length !== CODE_LENGTH) throw new StudyGroupError("NOT_FOUND");

  const group = await prisma.studyGroup.findUnique({
    where: { code },
    select: { id: true, _count: { select: { members: true } } },
  });
  if (!group) throw new StudyGroupError("NOT_FOUND");

  const existing = await prisma.studyGroupMember.count({ where: { groupId: group.id, userId } });
  // Twee keer dezelfde code invoeren hoort niets te doen, niet te falen.
  if (existing > 0) return group.id;

  if (group._count.members >= MAX_MEMBERS) throw new StudyGroupError("GROUP_FULL");

  const mine = await prisma.studyGroupMember.count({ where: { userId } });
  if (mine >= MAX_GROUPS_PER_USER) throw new StudyGroupError("TOO_MANY_GROUPS");

  await prisma.studyGroupMember.create({ data: { groupId: group.id, userId } });
  return group.id;
}

/**
 * Uit een groep stappen, of iemand eruit zetten.
 *
 * De eigenaar die vertrekt geeft de groep door aan wie er het langst in zit; zo
 * blijft er altijd iemand die kan hernoemen en het doel kan zetten. Vertrekt de
 * laatste, dan verdwijnt de groep. Een lege groep met een code die nog
 * rondslingert is niets dan een val voor wie hem later gebruikt.
 */
export async function leaveStudyGroup(
  userId: string,
  groupId: string,
  targetUserId?: string,
): Promise<void> {
  if (isPraesidiumGroupId(groupId)) {
    await leavePraesidiumGroup(userId, groupId, targetUserId);
    return;
  }
  if (groupId === FRIENDS_GROUP_ID) {
    await leaveFriendsGroup(userId, targetUserId);
    return;
  }

  const group = await prisma.studyGroup.findUnique({
    where: { id: groupId },
    select: {
      id: true,
      ownerId: true,
      members: { select: { userId: true, joinedAt: true }, orderBy: { joinedAt: "asc" } },
    },
  });
  if (!group) throw new StudyGroupError("NOT_FOUND");
  if (!group.members.some((member) => member.userId === userId)) {
    throw new StudyGroupError("NOT_A_MEMBER");
  }

  const victim = targetUserId ?? userId;
  if (victim !== userId && group.ownerId !== userId) throw new StudyGroupError("NOT_OWNER");
  if (!group.members.some((member) => member.userId === victim)) {
    throw new StudyGroupError("NOT_A_MEMBER");
  }

  await prisma.studyGroupMember.deleteMany({ where: { groupId, userId: victim } });

  const rest = group.members.filter((member) => member.userId !== victim);
  if (rest.length === 0) {
    await prisma.studyGroup.delete({ where: { id: groupId } });
    return;
  }

  if (group.ownerId === victim) {
    await prisma.studyGroup.update({
      where: { id: groupId },
      data: { ownerId: rest[0].userId },
    });
    await prisma.studyGroupMember.updateMany({
      where: { groupId, userId: rest[0].userId },
      data: { role: "owner" },
    });
  }
}

export async function updateStudyGroup(
  userId: string,
  groupId: string,
  changes: { name?: string; weeklyGoalMinutes?: number | null },
): Promise<void> {
  // De praesidiumgroep en die met je vrienden hebben geen eigenaar: niemand hernoemt ze of zet een doel.
  if (isPraesidiumGroupId(groupId) || groupId === FRIENDS_GROUP_ID) throw new StudyGroupError("NOT_OWNER");

  const group = await prisma.studyGroup.findUnique({
    where: { id: groupId },
    select: { ownerId: true },
  });
  if (!group) throw new StudyGroupError("NOT_FOUND");
  if (group.ownerId !== userId) throw new StudyGroupError("NOT_OWNER");

  await prisma.studyGroup.update({
    where: { id: groupId },
    data: {
      ...(changes.name === undefined ? {} : { name: cleanName(changes.name) }),
      ...(changes.weeklyGoalMinutes === undefined
        ? {}
        : {
            weeklyGoalMinutes:
              changes.weeklyGoalMinutes === null
                ? null
                : Math.max(60, Math.min(1_000_000, Math.round(changes.weeklyGoalMinutes))),
          }),
    },
  });
}

// -----------------------------------------------------------------------------
// De praesidiumgroep
// -----------------------------------------------------------------------------

type PraesidiumPostRow = { slug: string; name: string };

type PraesidiumGroup = {
  state: "member" | "left" | null;
  /** De groep zoals `groupStates` ze nodig heeft, enkel wanneer `state` "member" is. */
  row: GroupRow | null;
  /** Per lid zijn posten, in de volgorde van het praesidium. */
  postsOf: Map<string, PraesidiumPostRow[]>;
};

/**
 * De praesidiumgroep van dit werkingsjaar, zoals dit lid ze ziet. Wie niet op een
 * post staat, ziet ze niet (`state: null`); wie uitstapte, ziet enkel dat hij
 * kan terugkomen.
 */
async function praesidiumGroupFor(
  userId: string,
  locale: AppLocale,
  year: number = currentWorkingYear(),
): Promise<PraesidiumGroup> {
  const none: PraesidiumGroup = { state: null, row: null, postsOf: new Map() };
  // De meeste leden staan op geen post: vraag dat eerst, voor het hele praesidium opgehaald wordt.
  const onPost = await prisma.groupMembership.count({
    where: { userId, year, group: { type: "PRAESIDIUM" }, user: { deletedAt: null } },
  });
  if (onPost === 0) return none;
  const memberships = await prisma.groupMembership.findMany({
    where: { year, group: { type: "PRAESIDIUM" }, user: { deletedAt: null } },
    orderBy: [{ group: { orderInPraesidium: "asc" } }, { displayOrder: "asc" }],
    select: {
      userId: true,
      group: { select: { slug: true, nameNl: true, nameEn: true } },
    },
  });

  const everyone = [...new Set(memberships.map((membership) => membership.userId))];
  const left = new Set(
    (
      await prisma.studyProfile.findMany({
        where: { userId: { in: everyone }, praesidiumLeftYear: year },
        select: { userId: true },
      })
    ).map((profile) => profile.userId),
  );
  if (left.has(userId)) return { ...none, state: "left" };

  const postsOf = new Map<string, PraesidiumPostRow[]>();
  for (const membership of memberships) {
    if (left.has(membership.userId)) continue;
    const post = {
      slug: membership.group.slug,
      name: pick(membership.group.nameNl, membership.group.nameEn, locale),
    };
    const list = postsOf.get(membership.userId);
    if (!list) postsOf.set(membership.userId, [post]);
    else if (!list.some((other) => other.slug === post.slug)) list.push(post);
  }

  return {
    state: "member",
    postsOf,
    row: {
      id: `${PRAESIDIUM_GROUP_PREFIX}${year}`,
      name: `Praesidium ${formatWorkingYear(year)}`,
      code: "",
      ownerId: null,
      weeklyGoalMinutes: null,
      members: [...postsOf.keys()].map((memberId) => ({ userId: memberId })),
    },
  };
}

// -----------------------------------------------------------------------------
// De groep met al je vrienden
// -----------------------------------------------------------------------------

/**
 * Kent wie dit vraagt de groep met al je vrienden? Een oudere app of burgieclan toont er
 * "Vraag pauze" bij, een lege code om te delen en een doel, en dat kan daar allemaal niet. Zo'n
 * versie krijgt de groep dus niet, tot ze bijgewerkt is. De app stuurt sinds die groep er is haar
 * taal mee bij het overzicht; burgieclan deed dat altijd al, en zegt het met `vrienden=1`.
 */
function knowsFriendsGroup(request: Request): boolean {
  const query = new URL(request.url).searchParams;
  return query.get("vrienden") === "1" || (isAppRequest(request) && query.has("locale"));
}

/** `since`: je eerste vriendschap met wie erin zit, zoals een gewone groep bestaat sinds ze gemaakt werd. */
type FriendsGroup = { state: "member"; row: GroupRow; since: Date } | { state: "left" | null; row: null };

/**
 * Jij en al je vrienden, zoals dit lid ze ziet. Zonder vrienden (of als ze er allemaal uit
 * stapten) is er geen groep: een ranglijst met enkel jezelf zegt niets. Wie zelf uitstapte,
 * ziet enkel dat hij kan terugkomen.
 */
async function friendsGroupFor(userId: string, locale: AppLocale): Promise<FriendsGroup> {
  const friendships = await prisma.planningFriendship.findMany({
    where: { OR: [{ userAId: userId }, { userBId: userId }] },
    orderBy: { createdAt: "asc" },
    select: {
      createdAt: true,
      userA: { select: { id: true, deletedAt: true } },
      userB: { select: { id: true, deletedAt: true } },
    },
  });
  // De oudste vriendschap eerst.
  const friends = friendships
    .map(({ createdAt, userA, userB }) => ({ createdAt, ...(userA.id === userId ? userB : userA) }))
    .filter((friend) => friend.deletedAt === null);
  if (friends.length === 0) return { state: null, row: null };

  const left = new Set(
    (
      await prisma.studyProfile.findMany({
        where: { userId: { in: [userId, ...friends.map((friend) => friend.id)] }, friendsGroupLeftAt: { not: null } },
        select: { userId: true },
      })
    ).map((profile) => profile.userId),
  );
  if (left.has(userId)) return { state: "left", row: null };
  const present = friends.filter((friend) => !left.has(friend.id));
  if (present.length === 0) return { state: null, row: null };

  return {
    state: "member",
    since: present[0].createdAt,
    row: {
      id: FRIENDS_GROUP_ID,
      name: locale === "en" ? "Friends" : "Vrienden",
      code: "",
      ownerId: null,
      weeklyGoalMinutes: null,
      members: [userId, ...present.map((friend) => friend.id)].map((memberId) => ({ userId: memberId })),
    },
  };
}

/**
 * Uit de groep met je vrienden stappen: je ziet hun tijd niet meer en zij de jouwe niet, maar
 * jullie blijven vrienden. Een ander eruit halen kan niet; dat is iemand als vriend verwijderen.
 */
async function leaveFriendsGroup(userId: string, targetUserId?: string): Promise<void> {
  if (targetUserId && targetUserId !== userId) throw new StudyGroupError("NOT_OWNER");
  const now = new Date();
  await prisma.studyProfile.upsert({
    where: { userId },
    create: { userId, friendsGroupLeftAt: now },
    update: { friendsGroupLeftAt: now },
  });
}

/** Terug in de groep met je vrienden, na eruit gestapt te zijn. */
export async function rejoinFriendsGroup(userId: string): Promise<void> {
  await prisma.studyProfile.updateMany({ where: { userId }, data: { friendsGroupLeftAt: null } });
}

/**
 * De groepen van dit lid met hun leden: eerst de gewone, dan die met al zijn vrienden, en de
 * praesidiumgroep als laatste, met daar per lid zijn posten. Voor wat over alle groepen heen
 * gaat, zoals de examens op Home.
 */
export async function memberGroupsOf(
  userId: string,
  locale: AppLocale,
): Promise<{ id: string; name: string; kind: StudyGroupKind; members: string[]; postsOf: Map<string, PraesidiumPostRow[]> }[]> {
  const [rows, friends, praesidium] = await Promise.all([
    prisma.studyGroupMember.findMany({
      where: { userId },
      orderBy: { joinedAt: "asc" },
      select: { group: { select: { id: true, name: true, members: { select: { userId: true } } } } },
    }),
    friendsGroupFor(userId, locale),
    praesidiumGroupFor(userId, locale),
  ]);
  const automatic = (row: GroupRow, kind: StudyGroupKind, postsOf = new Map<string, PraesidiumPostRow[]>()) => ({
    id: row.id,
    name: row.name,
    kind,
    members: row.members.map((member) => member.userId),
    postsOf,
  });
  return [
    ...rows.map(({ group }) => ({
      id: group.id,
      name: group.name,
      kind: "friends" as const,
      members: group.members.map((member) => member.userId),
      postsOf: new Map<string, PraesidiumPostRow[]>(),
    })),
    ...(friends.row ? [automatic(friends.row, "allFriends")] : []),
    ...(praesidium.row ? [automatic(praesidium.row, "praesidium", praesidium.postsOf)] : []),
  ];
}

/** Of dit lid nu in de praesidiumgroep zit. */
export async function inPraesidiumGroup(userId: string): Promise<boolean> {
  return (await praesidiumGroupFor(userId, "nl")).state === "member";
}

/**
 * Wie met dit lid in de praesidiumgroep zit, hijzelf erbij: op een post van dit werkingsjaar
 * en niet uitgestapt. Leeg voor wie er zelf niet in zit. Spelen telt hen als vrienden van
 * elkaar (`lib/spel/friends.ts`), dus wie uit de groep stapt, valt ook daar weg.
 */
export async function praesidiumGroupMembers(
  userId: string,
  year: number = currentWorkingYear(),
): Promise<{ id: string; name: string }[]> {
  // De meeste spelers staan op geen post; voor hen hoeft het hele praesidium er niet bij.
  const onPost = await prisma.groupMembership.count({
    where: { userId, year, group: { type: "PRAESIDIUM" }, user: { deletedAt: null } },
  });
  if (onPost === 0) return [];
  const users = await everyoneInPraesidiumGroup(year);
  return users.has(userId) ? [...users.values()] : [];
}

/** Iedereen op een post van dat werkingsjaar, min wie uit de praesidiumgroep stapte. */
async function everyoneInPraesidiumGroup(year: number): Promise<Map<string, { id: string; name: string }>> {
  const memberships = await prisma.groupMembership.findMany({
    where: { year, group: { type: "PRAESIDIUM" }, user: { deletedAt: null } },
    select: { user: { select: { id: true, name: true } } },
  });
  const users = new Map(memberships.map((membership) => [membership.user.id, membership.user]));
  if (users.size === 0) return users;
  const left = await prisma.studyProfile.findMany({
    where: { userId: { in: [...users.keys()] }, praesidiumLeftYear: year },
    select: { userId: true },
  });
  for (const profile of left) users.delete(profile.userId);
  return users;
}

/**
 * Per lid wie er op zijn eiland mag komen: iedereen uit zijn groepen (`memberGroupsOf`), dus ook
 * uit die met al zijn vrienden en de praesidiumgroep, zonder hemzelf. Voor veel leden tegelijk in
 * evenveel vragen als voor één: een vraag om pauze gaat naar een hele groep.
 */
export async function visitorsOf(userIds: string[]): Promise<Map<string, Set<string>>> {
  const visitors = new Map(userIds.map((userId) => [userId, new Set<string>()]));
  if (visitors.size === 0) return visitors;
  const ids = [...visitors.keys()];
  const year = currentWorkingYear();
  const [groups, friendships, onPost] = await Promise.all([
    prisma.studyGroup.findMany({
      where: { members: { some: { userId: { in: ids } } } },
      select: { members: { select: { userId: true } } },
    }),
    prisma.planningFriendship.findMany({
      where: {
        OR: [{ userAId: { in: ids } }, { userBId: { in: ids } }],
        userA: { deletedAt: null },
        userB: { deletedAt: null },
      },
      select: { userAId: true, userBId: true },
    }),
    // De meeste leden staan op geen post; voor hen hoeft het hele praesidium er niet bij.
    prisma.groupMembership.count({ where: { userId: { in: ids }, year, group: { type: "PRAESIDIUM" }, user: { deletedAt: null } } }),
  ]);
  const [leftFriends, praesidium] = await Promise.all([
    prisma.studyProfile.findMany({
      where: {
        userId: { in: [...new Set(friendships.flatMap((friendship) => [friendship.userAId, friendship.userBId]))] },
        friendsGroupLeftAt: { not: null },
      },
      select: { userId: true },
    }),
    onPost > 0 ? everyoneInPraesidiumGroup(year) : new Map<string, unknown>(),
  ]);

  const together = (members: string[]) => {
    for (const member of members) {
      const own = visitors.get(member);
      if (own) for (const other of members) if (other !== member) own.add(other);
    }
  };
  for (const group of groups) together(group.members.map((member) => member.userId));
  const left = new Set(leftFriends.map((profile) => profile.userId));
  for (const { userAId, userBId } of friendships) if (!left.has(userAId) && !left.has(userBId)) together([userAId, userBId]);
  together([...praesidium.keys()]);
  return visitors;
}

/** Hoe deze leden hun groepsgenoten en vrienden te zien krijgen; de regel staat in `memberNames.ts`. */
export async function visitorNames(viewerIds: string[]): Promise<VisitorNames> {
  const visitors = await visitorsOf(viewerIds);
  const everyone = [...new Set([...visitors.values()].flatMap((ids) => [...ids]))];
  const people = await prisma.user.findMany({
    where: { id: { in: everyone }, deletedAt: null },
    select: { id: true, name: true },
  });
  const personById = new Map(people.map((person) => [person.id, person]));
  return (viewerId, person, fallback, known = false) => {
    const ids = visitors.get(viewerId) ?? new Set<string>();
    const others = [...ids].flatMap((id) => personById.get(id) ?? []);
    const mayKnow = known || person.id === viewerId || ids.has(person.id);
    return {
      name: shortNameAmong(person, others, fallback),
      fullName: (mayKnow && person.name?.trim().replace(/\s+/g, " ")) || null,
    };
  };
}

/**
 * Uit de praesidiumgroep stappen. Er is niemand die een ander eruit kan zetten,
 * want er is geen eigenaar. Wie uitstapt, blijft eruit tot hij terugkomt
 * (`rejoinPraesidiumGroup`) of tot het volgende werkingsjaar.
 */
async function leavePraesidiumGroup(userId: string, groupId: string, targetUserId?: string) {
  if (targetUserId && targetUserId !== userId) throw new StudyGroupError("NOT_OWNER");
  const year = currentWorkingYear();
  if (groupId !== `${PRAESIDIUM_GROUP_PREFIX}${year}`) throw new StudyGroupError("NOT_FOUND");
  const onPost = await prisma.groupMembership.count({
    where: { userId, year, group: { type: "PRAESIDIUM" } },
  });
  if (onPost === 0) throw new StudyGroupError("NOT_A_MEMBER");
  await prisma.studyProfile.upsert({
    where: { userId },
    create: { userId, praesidiumLeftYear: year },
    update: { praesidiumLeftYear: year },
  });
}

/** Terug in de praesidiumgroep, na eruit gestapt te zijn. */
export async function rejoinPraesidiumGroup(userId: string): Promise<void> {
  const year = currentWorkingYear();
  const onPost = await prisma.groupMembership.count({
    where: { userId, year, group: { type: "PRAESIDIUM" } },
  });
  if (onPost === 0) throw new StudyGroupError("NOT_A_MEMBER");
  await prisma.studyProfile.updateMany({
    where: { userId, praesidiumLeftYear: year },
    data: { praesidiumLeftYear: null },
  });
}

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

// -----------------------------------------------------------------------------
// Het overzicht dat de app in één keer ophaalt
// -----------------------------------------------------------------------------

/**
 * Alles wat het studeerscherm nodig heeft, in één antwoord.
 *
 * Bewust niet opgesplitst in "mijn cijfers" en "mijn groepen": het is één scherm,
 * en twee aanvragen zouden betekenen dat de helft ervan al staat terwijl de andere
 * helft nog laadt. Groepen zijn klein genoeg om ze meteen mee te sturen.
 */
export async function studyOverview(
  request: Request,
  userId: string,
  now: Date = new Date(),
): Promise<AppStudyOverview> {
  await closeAbandonedSessions(userId, now);

  const since = new Date(dayStart(now).getTime() - HISTORY_DAYS * 24 * 60 * 60 * 1000);
  const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
  const [mine, memberships, profile, freeDays, exams, landmarks, lockedBuildings, secretBuildings, friends, praesidium] =
    await Promise.all([
      ownTallies(userId, since, now),
      prisma.studyGroupMember.findMany({
        where: { userId },
        orderBy: { joinedAt: "asc" },
        select: {
          group: {
            select: {
              id: true,
              name: true,
              code: true,
              ownerId: true,
              weeklyGoalMinutes: true,
              members: { select: { userId: true }, orderBy: { joinedAt: "asc" } },
            },
          },
        },
      }),
      prisma.studyProfile.findUnique({ where: { userId } }),
      freeDaysOf(userId),
      prisma.studyExam.findMany({ where: { userId }, select: { date: true }, orderBy: { date: "asc" } }),
      landmarkStates(userId, now),
      lockedBuildingsOf(userId),
      secretBuildingsOf(userId),
      knowsFriendsGroup(request) ? friendsGroupFor(userId, locale) : null,
      praesidiumGroupFor(userId, locale),
    ]);
  // Je examendagen staan al in `freeDays` (`freeDaysOf`); hier apart, om ze "examen" te noemen.
  const examDays = [...new Set(exams.map((exam) => exam.date))];

  const dailyGoalMinutes = profile?.dailyGoalMinutes ?? 240;
  const { open, totals } = mine;

  const { period, from: periodFrom } = studyPeriod(now);
  // Je eigen groepen blijven vooraan staan; daarna die met al je vrienden, en dan het praesidium.
  const rows = [
    ...memberships.map((row) => ({ ...row.group, kind: "friends" as const })),
    ...(friends?.row ? [{ ...friends.row, kind: "allFriends" as const }] : []),
    ...(praesidium.row ? [{ ...praesidium.row, kind: "praesidium" as const }] : []),
  ];
  const [build, groups, subjects] = await Promise.all([
    open ? activeBuild(open, now) : null,
    groupStates(request, userId, rows, now, periodFrom, praesidium.postsOf, secretBuildings),
    // De lijst die het lid zelf beheert, en tot dan wat het laatst intikte.
    profile?.subjectsSetAt ? profile.subjects : recentSubjects(userId, since),
  ]);

  const session: AppStudySession | null = open
    ? {
        id: open.id,
        subject: open.subject,
        subjectHidden: open.subjectHidden,
        startedAt: open.startedAt.toISOString(),
        seconds: netSeconds(open, now),
        paused: open.pausedAt !== null,
        pausedAt: open.pausedAt?.toISOString() ?? null,
        maxSeconds: STUDY_MAX_SECONDS,
        locked: open.locked,
        closesAt: closesAt(open, now).toISOString(),
        awaySince: awaitsAnswer(open, now) ? open.lastSeenAt.toISOString() : null,
        build,
      }
    : null;

  const week: AppStudyDay[] = [];
  for (let back = 6; back >= 0; back -= 1) {
    const day = shiftYMD(brusselsYMD(now), -back);
    const key = ymdKey(day);
    const seconds = totals.get(key) ?? 0;
    week.push({ date: key, seconds, goalMet: seconds >= dailyGoalMinutes * 60 });
  }

  return {
    now: now.toISOString(),
    session,
    todaySeconds: mine.since(dayStart(now)),
    weekSeconds: mine.since(weekStart(now)),
    streak: streakFrom(totals, dailyGoalMinutes * 60, now, freeDays),
    dailyGoalMinutes,
    week,
    subjects,
    groups,
    period,
    praesidiumGroup: praesidium.state,
    friendsGroup: friends?.state ?? null,
    lockRequiredFrom: studyLockRequiredFrom()?.toISOString() ?? null,
    coins: profile?.coins ?? 0,
    avatar: profile?.avatar ?? null,
    theme: profile?.theme ?? "gewoon",
    look: readStudyLook(profile?.look),
    weeklyGoalMinutes: profile?.weeklyGoalMinutes ?? null,
    freeDays: [...freeDays].filter((date) => date >= week[0].date).sort(),
    examDays: examDays.filter((date) => date >= week[0].date),
    landmark: landmarks.find((landmark) => landmark.key === currentLandmarkKey(profile?.landmark) && !landmark.completed)?.key ?? null,
    landmarks,
    lockedBuildings,
    ...(secretBuildings.length > 0 ? { secretBuildings } : {}),
  };
}

const FAR_FUTURE = new Date(8.64e15);

/** De vakken die dit lid eerder intikte, meest recent eerst. */
async function recentSubjects(userId: string, since: Date): Promise<string[]> {
  const rows = await prisma.studySession.groupBy({
    by: ["subject"],
    where: { userId, subject: { not: null }, startedAt: { gte: since } },
    _max: { startedAt: true },
    orderBy: { _max: { startedAt: "desc" } },
  });
  const seen: string[] = [];
  for (const row of rows) {
    const subject = row.subject?.trim();
    if (!subject) continue;
    if (seen.some((other) => other.toLowerCase() === subject.toLowerCase())) continue;
    seen.push(subject);
    if (seen.length >= 8) break;
  }
  return seen;
}

type GroupRow = {
  id: string;
  name: string;
  code: string;
  ownerId: string | null;
  weeklyGoalMinutes: number | null;
  members: { userId: string }[];
};

async function groupStates(
  request: Request,
  userId: string,
  groups: (GroupRow & { kind: StudyGroupKind })[],
  now: Date,
  periodFrom: Date,
  postsOf: Map<string, PraesidiumPostRow[]>,
  /** De verborgen gebouwen die de kijker kent; een ander ziet hij als een gewoon gebouw. */
  secretBuildings: readonly string[],
): Promise<AppStudyGroup[]> {
  if (groups.length === 0) return [];

  const everyone = [...new Set(groups.flatMap((group) => group.members.map((m) => m.userId)))];

  // Eén vraag voor alle groepen samen. Per groep vragen zou betekenen dat wie in
  // vijf groepen zit vijf keer dezelfde rijen ophaalt.
  const [people, times, profiles, drawn, lockedOf, partnerOf, pauses] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: everyone } },
      select: { id: true, name: true, avatarKey: true },
    }),
    memberTimes(everyone, now, periodFrom),
    // De figuur in dezelfde vraag: wie er een heeft, staat op de groepsfoto, ook met zijn foto als
    // avatar. Het dagdoel is voor de zwaluw: wie het zijne als eerste haalde.
    prisma.studyProfile.findMany({
      where: { userId: { in: everyone } },
      select: { userId: true, avatar: true, look: true, dailyGoalMinutes: true },
    }),
    // De tekeningen zijn groot, en enkel wie er een als avatar draagt, heeft ze hier nodig.
    prisma.studyProfile.findMany({
      where: { userId: { in: everyone }, avatar: STUDY_AVATAR_DRAWN },
      select: { userId: true, avatar: true, drawings: true, drawingSlot: true },
    }),
    lockedBuildingsFor(everyone),
    // Koppels uit de admin, voor de groepsfoto van het praesidium.
    groups.some((group) => group.kind === "praesidium") ? partnersAmong(everyone) : Promise.resolve(new Map<string, string>()),
    // Een lopende vraag om pauze per groep, met wie eraan komt.
    openPausesOf(groups, now, userId, () => visitorNames([userId])),
  ]);
  const profileOf = new Map(profiles.map((profile) => [profile.userId, profile]));
  const drawingOf = new Map(drawn.map((profile) => [profile.userId, wornStudyDrawing(profile)]));
  const goalOf = dailyGoals(everyone, profiles);
  const personById = new Map(people.map((person) => [person.id, person]));

  // Wat over de persoon gaat en niet over de groep, één keer: wie met jou in drie groepen zit,
  // stond hier drie keer uit te rekenen.
  const stateOf = new Map(
    everyone.map((memberId) => {
      const person = personById.get(memberId);
      const profile = profileOf.get(memberId);
      const { open, buildSeconds, week, today, period } = times.get(memberId)!;
      const live = open ? isLive(open, now) : false;
      // De pauze van een pomodoro is ook pauze; die volgt uit de klok.
      const position = open ? pomodoroPosition(open, now) : null;
      const resting =
        Boolean(open?.pausedAt) || (position !== null && !open?.manualBreaks && position >= (open?.focusSeconds ?? 0));
      const building = live ? buildingOf(open, buildSeconds, (lockedOf.get(memberId) ?? []).map((entry) => entry.key)) : null;

      const state = {
        userId: memberId,
        name: person?.name ?? "Onbekend",
        avatarUrl: absoluteMediaUrl(request, person?.avatarKey ?? null),
        avatar: profile?.avatar ?? null,
        ...(profile?.look ? { look: readStudyLook(profile.look) } : {}),
        ...(profile?.avatar === STUDY_AVATAR_DRAWN ? { drawing: drawingOf.get(memberId) ?? null } : {}),
        building: memberId === userId ? building : veilBuilding(building, secretBuildings),
        studying: live && !resting,
        paused: live && resting,
        // Wie zijn vak verbergt, verbergt het voor iedereen behalve zichzelf.
        subject:
          open && (!open.subjectHidden || memberId === userId) ? (open.subject ?? null) : null,
        liveSeconds: live && open ? netSeconds(open, now) : null,
        locked: live && Boolean(open?.locked),
        startedAt: live && open ? open.startedAt.toISOString() : null,
        weekSeconds: week,
        todaySeconds: today,
        periodSeconds: period,
        isYou: memberId === userId,
      } satisfies AppStudyMemberState;
      return [memberId, state] as const;
    }),
  );

  return groups.map((group) => {
    const inGroup = new Set(group.members.map((member) => member.userId));
    // De haan en de uil: wie meetelt in de ranglijst, telt ook hier.
    const birds =
      group.members.length > 1
        ? birdsOf(
            group.members.flatMap(({ userId: memberId }) => times.get(memberId)!.birds),
            now,
            goalOf,
          )
        : undefined;
    const members: AppStudyMemberState[] = group.members.map(({ userId: memberId }) => ({
      ...stateOf.get(memberId)!,
      post:
        group.kind === "praesidium"
          ? (postsOf.get(memberId) ?? []).map((post) => post.name).join(" · ") || null
          : undefined,
      // Een easter egg: op de groepsfoto van het praesidium hand in hand met deze persoon.
      ...(group.kind === "praesidium" && inGroup.has(partnerOf.get(memberId) ?? "")
        ? { holdsHandWith: partnerOf.get(memberId)! }
        : {}),
    }));

    // Wie nu bezig is staat bovenaan (dat is waar de zaal over gaat), daarna op
    // de week. Bij gelijke tijd op naam, zodat de volgorde niet danst.
    members.sort((a, b) => {
      const aActive = a.studying || a.paused;
      const bActive = b.studying || b.paused;
      if (aActive !== bActive) return aActive ? -1 : 1;
      if (a.weekSeconds !== b.weekSeconds) return b.weekSeconds - a.weekSeconds;
      return a.name.localeCompare(b.name, "nl");
    });

    return {
      id: group.id,
      name: group.name,
      kind: group.kind,
      code: group.code,
      memberCount: group.members.length,
      liveCount: members.filter((member) => member.studying || member.paused).length,
      isOwner: group.ownerId === userId,
      weeklyGoalMinutes: group.weeklyGoalMinutes,
      weekSeconds: members.reduce((total, member) => total + member.weekSeconds, 0),
      members,
      ...(group.kind === "praesidium" ? { posts: postCompetition(members, postsOf) } : {}),
      ...(birds ? { birds } : {}),
      breakRequest: pauses.get(group.id) ?? null,
    };
  });
}

/** De tijd van één lid in de zaal. */
type MemberTimes = {
  /** Zijn sessie die nu openstaat. */
  open: SessionWithBuild | null;
  /** Wat hij al aan het gebouw van die sessie werkte, eerdere rijen erbij. */
  buildSeconds: number;
  week: number;
  today: number;
  period: number;
  birds: BirdSession[];
};

/** Wat we van een afgesloten rij nodig hebben; met de pauzes erbij, voor de specht (`longestRun`). */
const SETTLED_ROW = {
  id: true,
  userId: true,
  subject: true,
  subjectHidden: true,
  startedAt: true,
  endedAt: true,
  pausedAt: true,
  pausedSeconds: true,
  pauses: true,
  lastSeenAt: true,
  seconds: true,
  locked: true,
  buildId: true,
  focusSeconds: true,
  breakSeconds: true,
  cycleOffset: true,
  cycleSkip: true,
  manualBreaks: true,
  landmark: true,
  endedReason: true,
} satisfies Prisma.StudySessionSelect;

/**
 * De tijden van iedereen in de zaal. De databank telt op wat al een dag of twee afgesloten is
 * (`studyTallies.ts`); de rijen van gisteren en vandaag komen mee voor de haan en de uil, en
 * voluit komt enkel wat nog loopt of over een grens heen liep.
 */
async function memberTimes(everyone: string[], now: Date, periodFrom: Date): Promise<Map<string, MemberTimes>> {
  const weekFrom = weekStart(now);
  const todayFrom = dayStart(now);
  // De haan en de uil kijken terug tot gisteren, ook op een maandag.
  const recentFrom = birdsSince(now);
  const lockFrom = studyLockRequiredFrom();
  const since = periodFrom < recentFrom ? periodFrom : recentFrom;

  const full: SessionWithBuild[] = await prisma.studySession.findMany({
    where: {
      userId: { in: everyone },
      OR: [
        { endedAt: null },
        { seconds: null, startedAt: { gte: since } },
        straddling(periodFrom),
        straddling(weekFrom),
        straddling(todayFrom),
      ],
    },
    orderBy: { startedAt: "desc" },
    include: { build: { select: { id: true, building: true, mode: true, startedAt: true } } },
  });
  const known = new Set(full.map((session) => session.id));
  const unsettled = full.filter((session) => session.endedAt === null || session.seconds === null);
  const skip = unsettled.map((session) => session.id);
  // Een stopwatch groeit met alles wat er al aan gewerkt werd, ook van voor `recentFrom`.
  const oldBuilds = full.flatMap((session) =>
    session.endedAt === null && session.build?.mode === "stopwatch" && session.build.startedAt < recentFrom ? [session.build.id] : [],
  );
  const [recent, period, week, older] = await Promise.all([
    prisma.studySession.findMany({
      where: { userId: { in: everyone }, startedAt: { gte: recentFrom }, ...SETTLED },
      orderBy: { startedAt: "desc" },
      select: SETTLED_ROW,
    }),
    settledSeconds(everyone, { from: periodFrom, to: recentFrom }, lockFrom, skip),
    settledSeconds(everyone, { from: weekFrom, to: recentFrom }, lockFrom, skip),
    oldBuilds.length > 0
      ? prisma.studySession.groupBy({
          by: ["buildId"],
          where: { buildId: { in: oldBuilds }, startedAt: { lt: recentFrom }, id: { notIn: [...known] }, ...SETTLED },
          _sum: { seconds: true },
        })
      : [],
  ]);
  const olderOf = new Map(older.map((row) => [row.buildId, row._sum.seconds ?? 0]));

  type Known = (typeof recent)[number] | SessionWithBuild;
  const byUser = new Map<string, Known[]>(everyone.map((id) => [id, []]));
  // Nieuwste eerst, over de twee vragen heen: bij een gelijke stand wint wie eerst staat.
  const all: Known[] = [...full, ...recent.filter((session) => !known.has(session.id))];
  all.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  for (const session of all) byUser.get(session.userId)?.push(session);

  /** De tijd sinds `from` die niet al in de som van de databank zit. */
  const within = (session: Known, from: Date): number => {
    const settled = session.endedAt !== null && session.seconds !== null;
    if (settled && session.startedAt >= from) return session.startedAt < recentFrom ? 0 : (session.seconds ?? 0);
    // Een korte rij die voor de grens begon, stopte er ook voor; anders stond ze in `full`.
    return "build" in session ? secondsWithin(session, from, FAR_FUTURE, now) : 0;
  };
  const netOf = (session: Known) => ("build" in session ? netSeconds(session, now) : (session.seconds ?? 0));

  return new Map(
    everyone.map((memberId) => {
      const theirs = byUser.get(memberId) ?? [];
      // Wie nu zit, zie je altijd; in de totalen telt enkel wat mag meetellen.
      const counted = theirs.filter((session) => countsOnBoard(session, lockFrom));
      const open = theirs.find((session): session is SessionWithBuild => session.endedAt === null) ?? null;
      const sum = (from: Date) => counted.reduce((total, session) => total + within(session, from), 0);
      const buildSeconds = open?.buildId
        ? theirs.reduce((total, session) => (session.buildId === open.buildId ? total + netOf(session) : total), 0) +
          (olderOf.get(open.buildId) ?? 0)
        : 0;
      return [
        memberId,
        {
          open,
          buildSeconds,
          week: sum(weekFrom) + (week.get(memberId) ?? 0),
          today: sum(todayFrom),
          period: sum(periodFrom) + (period.get(memberId) ?? 0),
          birds: toBirdSessions(counted, null, now),
        },
      ];
    }),
  );
}

/** De sessies waar de vogels naar kijken: enkel wat meetelt in de ranglijst. */
export function toBirdSessions(sessions: StudySessionRow[], lockFrom: Date | null, now: Date): BirdSession[] {
  return sessions
    .filter((session) => countsOnBoard(session, lockFrom))
    .map((session) => ({
      userId: session.userId,
      buildId: session.buildId,
      startedAt: session.startedAt,
      // Een vergeten teller die nog niet gesloten is, stopte bij zijn laatste teken.
      endedAt: session.endedAt ?? (isLive(session, now) ? null : session.lastSeenAt),
      seconds: netSeconds(session, now),
      row: session,
    }));
}

/** Het dagdoel van elk lid in seconden, voor de zwaluw; zonder profiel geldt de standaard. */
export function dailyGoals(
  members: string[],
  profiles: { userId: string; dailyGoalMinutes: number }[],
): Map<string, number> {
  const goals = new Map(members.map((id) => [id, 240 * 60]));
  for (const row of profiles) goals.set(row.userId, row.dailyGoalMinutes * 60);
  return goals;
}

type SessionWithBuild = StudySessionRow & { build: { id: string; building: string; mode: string; startedAt: Date } | null };

/** Waar iemand nu aan bouwt. Bij een stopwatch hangt dat af van hoelang hij al bezig is. */
function buildingOf(open: SessionWithBuild | null, seconds: number, locked: string[]): string | null {
  if (!open?.build) return null;
  return open.build.mode === "stopwatch" ? stopwatchBuilding(seconds, open.build.id, locked) : open.build.building;
}

/** Wie er in een groep zit waar dit lid zelf in zit; anders bestaat ze niet voor hem. */
export async function groupMemberIds(
  userId: string,
  groupId: string,
  locale: AppLocale,
): Promise<{ kind: StudyGroupKind; name: string; members: string[] }> {
  if (groupId === FRIENDS_GROUP_ID) {
    const { row } = await friendsGroupFor(userId, locale);
    if (!row) throw new StudyGroupError("NOT_FOUND");
    return { kind: "allFriends", name: row.name, members: row.members.map((member) => member.userId) };
  }
  if (isPraesidiumGroupId(groupId)) {
    const { row } = await praesidiumGroupFor(userId, locale);
    if (row?.id !== groupId) throw new StudyGroupError("NOT_FOUND");
    return { kind: "praesidium", name: row.name, members: row.members.map((member) => member.userId) };
  }
  const group = await prisma.studyGroup.findUnique({
    where: { id: groupId },
    select: { name: true, members: { select: { userId: true } } },
  });
  if (!group?.members.some((member) => member.userId === userId)) throw new StudyGroupError("NOT_FOUND");
  return { kind: "friends", name: group.name, members: group.members.map((member) => member.userId) };
}

/** Een groep waar dit lid in zit, met sinds wanneer ze bestaat, voor de stand van toen. */
export async function groupForHistory(
  userId: string,
  groupId: string,
  locale: AppLocale,
): Promise<{ since: Date; members: string[]; postsOf: Map<string, PraesidiumPostRow[]> }> {
  if (isPraesidiumGroupId(groupId)) {
    const { row, postsOf } = await praesidiumGroupFor(userId, locale);
    if (row?.id !== groupId) throw new StudyGroupError("NOT_FOUND");
    const year = Number(groupId.slice(PRAESIDIUM_GROUP_PREFIX.length));
    return { since: workingYearStart(year), members: [...postsOf.keys()], postsOf };
  }
  if (groupId === FRIENDS_GROUP_ID) {
    const friends = await friendsGroupFor(userId, locale);
    if (friends.state !== "member") throw new StudyGroupError("NOT_FOUND");
    return { since: friends.since, members: friends.row.members.map((member) => member.userId), postsOf: new Map() };
  }
  const { members } = await groupMemberIds(userId, groupId, locale);
  const group = await prisma.studyGroup.findUniqueOrThrow({ where: { id: groupId }, select: { createdAt: true } });
  return { since: group.createdAt, members, postsOf: new Map() };
}

/**
 * De competitie per post: het gemiddelde per lid, deze week en in de periode.
 * Wie op twee posten staat, telt voor allebei mee.
 */
function postCompetition(
  members: AppStudyMemberState[],
  postsOf: Map<string, PraesidiumPostRow[]>,
): AppStudyPost[] {
  const totals = new Map<string, { name: string; count: number; week: number; period: number }>();
  for (const member of members) {
    for (const post of postsOf.get(member.userId) ?? []) {
      const entry = totals.get(post.slug) ?? { name: post.name, count: 0, week: 0, period: 0 };
      entry.count += 1;
      entry.week += member.weekSeconds;
      entry.period += member.periodSeconds ?? 0;
      totals.set(post.slug, entry);
    }
  }
  return [...totals.entries()]
    .map(([slug, entry]) => ({
      slug,
      name: entry.name,
      memberCount: entry.count,
      weekAverageSeconds: Math.round(entry.week / entry.count),
      periodAverageSeconds: Math.round(entry.period / entry.count),
    }))
    .sort((a, b) => b.weekAverageSeconds - a.weekAverageSeconds || a.name.localeCompare(b.name, "nl"));
}
