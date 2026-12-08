import "server-only";

import { prisma } from "@vtk/db";

import { absoluteMediaUrl } from "@/lib/app-api/media";
import {
  STUDY_NOTE_DAYS,
  STUDY_NOTE_MAX_TEXT,
  currentLandmarkKey,
  type AppLocale,
  type AppStudyMemberIsland,
  type AppStudyNote,
  type AppStudyNoteErrorCode,
  type AppStudyNoteKind,
} from "@/lib/app-api/contract";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import { sendPushToUsers, type PushMessage } from "@/lib/app-api/push";
import { closeAbandonedSessions, landmarkStates } from "@/lib/app-api/study";
import { groupMemberIds } from "@/lib/app-api/studyGroups";
import { brusselsYMD, ymdKey } from "@/lib/brussels";

/**
 * Op bezoek (december 2026): een groepsgenoot laat iets achter op je eiland. Een
 * bloem, een tekening op een muur of een briefje aan de deur.
 *
 * Wat een ander op jouw scherm zet, moet begrensd zijn:
 *
 * - enkel wie een groep met je deelt, ook de praesidiumgroep (sinds december 2026); daar
 *   zit je vanzelf in met zestig man, dus een melding komt er enkel voor wie
 *   `study.praesidium` aanzette;
 * - één per dag van dezelfde persoon (de unieke sleutel op het paar en de dag);
 * - een briefje is één regel, en enkel wie het schreef en wie het kreeg, lezen het;
 * - het verdwijnt vanzelf na een paar dagen (`STUDY_NOTE_DAYS`), en wie het kreeg,
 *   haalt het altijd weg.
 */

export class StudyNoteError extends Error {
  constructor(readonly code: AppStudyNoteErrorCode) {
    super(code);
    this.name = "StudyNoteError";
  }
}

/** Op een gebouw van een groepsgenoot zie je zoveel, niet zijn hele jaar. */
const VISIT_BUILDS = 24;

type NoteRow = {
  id: string;
  fromId: string;
  toId: string;
  kind: string;
  text: string | null;
  buildId: string | null;
  createdAt: Date;
  expiresAt: Date;
  from: { name: string; avatarKey: string | null };
};

async function notesOn(request: Request, toId: string, viewerId: string, now: Date): Promise<AppStudyNote[]> {
  const rows: NoteRow[] = await prisma.studyNote.findMany({
    where: { toId, removedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: "asc" },
    include: { from: { select: { name: true, avatarKey: true } } },
  });
  const profiles = await prisma.studyProfile.findMany({
    where: { userId: { in: [...new Set(rows.map((row) => row.fromId))] } },
    select: { userId: true, avatar: true },
  });
  const avatarOf = new Map(profiles.map((profile) => [profile.userId, profile.avatar]));
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as AppStudyNoteKind,
    text: viewerId === row.toId || viewerId === row.fromId ? row.text : null,
    from: {
      userId: row.fromId,
      name: firstName(row.from.name),
      avatar: avatarOf.get(row.fromId) ?? null,
      avatarUrl: absoluteMediaUrl(request, row.from.avatarKey),
    },
    buildId: row.buildId,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    removable: viewerId === row.toId,
  }));
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "Iemand";
}

/** Wat er nu op je eigen eiland ligt. */
export function studyNotesFor(request: Request, userId: string, now: Date = new Date()): Promise<AppStudyNote[]> {
  return notesOn(request, userId, userId, now);
}

/** Beide zitten in deze gewone groep; anders bestaat de ander hier niet. */
/** Een gewone groep of de praesidiumgroep (sinds december 2026), waar jullie allebei in zitten. */
async function requireFriend(userId: string, groupId: string, memberId: string, locale: AppLocale): Promise<{ praesidium: boolean }> {
  const group = await groupMemberIds(userId, groupId, locale);
  if ((group.kind !== "friends" && group.kind !== "praesidium") || !group.members.includes(memberId)) {
    throw new StudyNoteError("NOT_FOUND");
  }
  return { praesidium: group.kind === "praesidium" };
}

export async function studyMemberIsland(
  request: Request,
  userId: string,
  groupId: string,
  memberId: string,
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyMemberIsland> {
  await requireFriend(userId, groupId, memberId, locale);
  await closeAbandonedSessions(memberId, now);
  const today = ymdKey(brusselsYMD(now));
  const [person, profile, builds, landmarks, notes, left] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: memberId }, select: { name: true } }),
    prisma.studyProfile.findUnique({ where: { userId: memberId }, select: { theme: true, landmark: true } }),
    prisma.studyBuild.findMany({
      where: { userId: memberId, endedAt: { not: null } },
      orderBy: { startedAt: "desc" },
      take: VISIT_BUILDS,
      select: { id: true, building: true, completed: true },
    }),
    landmarkStates(memberId, now),
    notesOn(request, memberId, userId, now),
    prisma.studyNote.findFirst({ where: { fromId: userId, toId: memberId, date: today }, select: { id: true } }),
  ]);
  // Wat die persoon nu bouwt, zolang het niet af is: op bezoek zie je hoever het staat.
  const chosen = profile?.landmark ? currentLandmarkKey(profile.landmark) : null;
  const building = chosen ? landmarks.find((landmark) => landmark.key === chosen && !landmark.completed) : undefined;
  return {
    userId: memberId,
    name: firstName(person.name),
    theme: profile?.theme ?? "gewoon",
    builds: builds.reverse(),
    landmarks: landmarks.filter((landmark) => landmark.seconds > 0 || landmark.key === building?.key),
    landmark: building?.key ?? null,
    notes,
    leftToday: left !== null,
  };
}

function visitMessage(kind: AppStudyNoteKind, sender: string, text: string | null): PushMessage {
  const path = "/leuven";
  if (kind === "briefje") return { title: `${sender} was op bezoek`, body: `Briefje aan je deur: "${text}"`, path };
  if (kind === "tekening") return { title: `${sender} was op bezoek`, body: "Er staat een tekening op een muur van je eiland.", path };
  return { title: `${sender} was op bezoek`, body: "Er staat een bloem op je eiland.", path };
}

/** Eén regel, zonder witruimte rond of dubbel. */
export function cleanNoteText(raw: string | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim().slice(0, STUDY_NOTE_MAX_TEXT);
}

export async function leaveStudyNote(
  userId: string,
  groupId: string,
  memberId: string,
  input: { kind: AppStudyNoteKind; text?: string },
  locale: AppLocale,
  now: Date = new Date(),
): Promise<{ id: string }> {
  if (memberId === userId) throw new StudyNoteError("SELF");
  const { praesidium } = await requireFriend(userId, groupId, memberId, locale);
  const text = input.kind === "briefje" ? cleanNoteText(input.text) : null;
  if (input.kind === "briefje" && !text) throw new StudyNoteError("EMPTY_TEXT");

  const [newest, sender] = await Promise.all([
    prisma.studyBuild.findFirst({
      where: { userId: memberId, endedAt: { not: null } },
      orderBy: { startedAt: "desc" },
      select: { id: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);

  let id: string;
  try {
    ({ id } = await prisma.studyNote.create({
      data: {
        fromId: userId,
        toId: memberId,
        groupId,
        kind: input.kind,
        text,
        buildId: newest?.id ?? null,
        date: ymdKey(brusselsYMD(now)),
        expiresAt: new Date(now.getTime() + STUDY_NOTE_DAYS[input.kind] * 24 * 60 * 60 * 1000),
      },
      select: { id: true },
    }));
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw new StudyNoteError("ALREADY_TODAY");
    throw error;
  }

  // Uit de praesidiumgroep enkel een melding voor wie dat zelf aanzette, zoals bij porren (`studyNudges.ts`).
  const asked = praesidium ? await usersWantingTopic([memberId], "study.praesidium") : [memberId];
  const wanting = await usersWantingTopic(asked, "study.visit");
  await sendPushToUsers(wanting, visitMessage(input.kind, firstName(sender?.name ?? ""), text));
  return { id };
}

/** Enkel wie het kreeg, haalt het weg. */
export async function removeStudyNote(userId: string, id: string, now: Date = new Date()): Promise<void> {
  const { count } = await prisma.studyNote.updateMany({
    where: { id, toId: userId, removedAt: null },
    data: { removedAt: now },
  });
  if (count === 0) throw new StudyNoteError("NOT_FOUND");
}
