import "server-only";

import { prisma } from "@vtk/db";

import { absoluteMediaUrl } from "@/lib/app-api/media";
import { inPlace } from "@/lib/app-api/studyPlots";
import { ruinStates } from "@/lib/app-api/studyRuins";
import { secretBuildingsOf, veilBuilding } from "@/lib/app-api/studySecretBuildings";
import {
  STUDY_KEEPSAKES_MAX,
  STUDY_NOTE_DAYS,
  STUDY_NOTE_FLOWERS,
  STUDY_NOTE_MAX_TEXT,
  currentLandmarkKey,
  isStudyDrawing,
  type AppLocale,
  type AppStudyKeepsakes,
  type AppStudyMemberIsland,
  type AppStudyNote,
  type AppStudyNoteErrorCode,
  type AppStudyNoteKind,
} from "@/lib/app-api/contract";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import type { VisitorNames } from "@/lib/app-api/memberNames";
import type { PushMessage } from "@/lib/app-api/push";
import { closeAbandonedSessions, landmarkStates } from "@/lib/app-api/study";
import { groupMemberIds, visitorNames } from "@/lib/app-api/studyGroups";
import { sendNamedPush } from "@/lib/app-api/studyNamedPush";
import { brusselsYMD, ymdKey } from "@/lib/brussels";

/**
 * Op bezoek (december 2026): een groepsgenoot laat iets achter op je eiland. Een
 * bloem, een tekening op een muur of een briefje aan de deur.
 *
 * Wat een ander op jouw scherm zet, moet begrensd zijn:
 *
 * - enkel wie een groep met je deelt, ook de praesidiumgroep en die met al je vrienden (sinds
 *   december 2026);
 * - de melding volgt enkel `study.visit`, ook uit de praesidiumgroep (sinds 11 december
 *   2026; daarvoor ook `study.praesidium`, en dan kwam bijna niets aan): één persoon die
 *   bewust bij jou langskwam, hoogstens één keer per dag, is iets anders dan zestig man
 *   die pauze vragen;
 * - één per dag van dezelfde persoon (de unieke sleutel op het paar en de dag);
 * - een briefje is één regel, en enkel wie het schreef en wie het kreeg, lezen het;
 * - een tekening (sinds december 2026 zelf getekend, 20 bij 20 zoals een getekende avatar)
 *   ziet iedereen die op bezoek komt (sinds 13 december 2026; daarvoor enkel wie ze maakte
 *   en wie ze kreeg, en zag een ander enkel het muurtje);
 * - een bloem kies je uit `STUDY_NOTE_FLOWERS`, en die keuze mag iedereen zien;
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
  drawing: string | null;
  flower: number | null;
  buildId: string | null;
  createdAt: Date;
  expiresAt: Date;
  from: { name: string; avatarKey: string | null };
};

async function notesOn(
  request: Request,
  toId: string,
  viewerId: string,
  now: Date,
  /** Als de beller ze al opvroeg; anders pas als er iets ligt. */
  names?: Promise<VisitorNames>,
): Promise<AppStudyNote[]> {
  const rows: NoteRow[] = await prisma.studyNote.findMany({
    where: { toId, removedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: "asc" },
    include: { from: { select: { name: true, avatarKey: true } } },
  });
  if (rows.length === 0) return [];
  const [profiles, visitorName] = await Promise.all([
    prisma.studyProfile.findMany({
      where: { userId: { in: [...new Set(rows.map((row) => row.fromId))] } },
      select: { userId: true, avatar: true },
    }),
    names ?? visitorNames([viewerId]),
  ]);
  const avatarOf = new Map(profiles.map((profile) => [profile.userId, profile.avatar]));
  return rows.map((row) => {
    const own = viewerId === row.toId || viewerId === row.fromId;
    return {
      id: row.id,
      kind: row.kind as AppStudyNoteKind,
      text: own ? row.text : null,
      // Een tekening hangt aan een muur: wie langskomt, ziet ze. Een briefje blijft tussen twee.
      drawing: row.kind === "tekening" ? row.drawing : null,
      flower: row.kind === "bloem" ? (row.flower ?? 0) : null,
      from: {
        userId: row.fromId,
        // Wie langskomt, kent niet altijd wie hier iets achterliet; de volledige naam is voor wie het kreeg.
        ...visitorName(viewerId, { id: row.fromId, name: row.from.name }, "Iemand", viewerId === row.toId),
        avatar: avatarOf.get(row.fromId) ?? null,
        avatarUrl: absoluteMediaUrl(request, row.from.avatarKey),
      },
      buildId: row.buildId,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      removable: viewerId === row.toId,
    };
  });
}

/** Wat er nu op je eigen eiland ligt. */
export function studyNotesFor(request: Request, userId: string, now: Date = new Date()): Promise<AppStudyNote[]> {
  return notesOn(request, userId, userId, now);
}

/**
 * Alles wat je ooit kreeg, ook wat al lang van je eiland verdween (29 december 2026): voor je
 * plakboek en je boeket. Een tekening van een oudere app had geen beeld en valt hier weg.
 */
export async function studyKeepsakes(request: Request, userId: string): Promise<AppStudyKeepsakes> {
  const rows = await prisma.studyNote.findMany({
    where: { toId: userId, removedAt: null, OR: [{ kind: { not: "tekening" } }, { drawing: { not: null } }] },
    orderBy: { createdAt: "desc" },
    take: STUDY_KEEPSAKES_MAX,
    include: { from: { select: { name: true, avatarKey: true, studyProfile: { select: { avatar: true } } } } },
  });
  if (rows.length === 0) return { notes: [] };
  const visitorName = await visitorNames([userId]);
  return {
    notes: rows.map((row) => ({
      id: row.id,
      kind: row.kind as AppStudyNoteKind,
      text: row.text,
      drawing: row.drawing,
      flower: row.kind === "bloem" ? (row.flower ?? 0) : null,
      from: {
        userId: row.fromId,
        ...visitorName(userId, { id: row.fromId, name: row.from.name }, "Iemand", true),
        avatar: row.from.studyProfile?.avatar ?? null,
        avatarUrl: absoluteMediaUrl(request, row.from.avatarKey),
      },
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/** Een groep waar jullie allebei in zitten, ook de praesidiumgroep of die met al je vrienden; anders bestaat de ander hier niet. */
async function requireFriend(userId: string, groupId: string, memberId: string, locale: AppLocale): Promise<void> {
  const group = await groupMemberIds(userId, groupId, locale);
  if (!group.members.includes(memberId)) throw new StudyNoteError("NOT_FOUND");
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
  const names = visitorNames([userId]);
  const [person, profile, builds, landmarks, notes, left, secret, visitorName] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: memberId }, select: { name: true } }),
    prisma.studyProfile.findUnique({ where: { userId: memberId }, select: { theme: true, landmark: true } }),
    prisma.studyBuild.findMany({
      where: { userId: memberId, endedAt: { not: null }, clearedAt: null },
      orderBy: { startedAt: "desc" },
      take: VISIT_BUILDS,
      select: {
        id: true,
        userId: true,
        building: true,
        completed: true,
        startedAt: true,
        endedAt: true,
        placeAt: true,
        seconds: true,
        ruinCarts: true,
      },
    }),
    landmarkStates(memberId, now),
    notesOn(request, memberId, userId, now, names),
    prisma.studyNote.findFirst({ where: { fromId: userId, toId: memberId, date: today }, select: { id: true } }),
    secretBuildingsOf(userId),
    names,
  ]);
  const ruins = await ruinStates(request, builds.filter((build) => !build.completed), userId, now, names);
  // Wat die persoon nu bouwt, zolang het niet af is: op bezoek zie je hoever het staat.
  const chosen = profile?.landmark ? currentLandmarkKey(profile.landmark) : null;
  const building = chosen ? landmarks.find((landmark) => landmark.key === chosen && !landmark.completed) : undefined;
  return {
    userId: memberId,
    ...visitorName(userId, { id: memberId, name: person.name }, "Iemand"),
    theme: profile?.theme ?? "gewoon",
    // Een verborgen gebouw ziet enkel wie het kent.
    builds: inPlace(builds.reverse()).map(({ id, building, completed, seconds }) => ({
      id,
      building: memberId === userId ? building : veilBuilding(building, secret),
      completed,
      ...(completed ? {} : { seconds: seconds ?? 0, ruin: ruins.get(id) }),
    })),
    landmarks: landmarks.filter((landmark) => landmark.seconds > 0 || landmark.key === building?.key),
    landmark: building?.key ?? null,
    notes,
    leftToday: left !== null,
  };
}

/** In de taal van de app van wie het krijgt, niet van wie het achterliet. Een tik opent de bezoekjes op Mijn Leuven. */
export function visitMessage(kind: AppStudyNoteKind, sender: string, text: string | null, locale: AppLocale): PushMessage {
  const path = "/studies/leuven?bezoek=1";
  const en = locale === "en";
  const title = en ? `${sender} came by` : `${sender} was op bezoek`;
  if (kind === "briefje") return { title, body: en ? `A note on your door: "${text}"` : `Briefje aan je deur: "${text}"`, path };
  if (kind === "tekening")
    return { title, body: en ? "There's a drawing on a wall of your island." : "Er staat een tekening op een muur van je eiland.", path };
  return { title, body: en ? "There's a flower on your island." : "Er staat een bloem op je eiland.", path };
}

/** Een blad in één kleur: daar staat niets op. */
function isBlankDrawing(drawing: string): boolean {
  return [...drawing].every((char) => char === drawing[0]);
}

/** Eén regel, zonder witruimte rond of dubbel. */
export function cleanNoteText(raw: string | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim().slice(0, STUDY_NOTE_MAX_TEXT);
}

export async function leaveStudyNote(
  userId: string,
  groupId: string,
  memberId: string,
  input: { kind: AppStudyNoteKind; text?: string; drawing?: string; flower?: number },
  locale: AppLocale,
  now: Date = new Date(),
): Promise<{ id: string }> {
  if (memberId === userId) throw new StudyNoteError("SELF");
  await requireFriend(userId, groupId, memberId, locale);
  const text = input.kind === "briefje" ? cleanNoteText(input.text) : null;
  if (input.kind === "briefje" && !text) throw new StudyNoteError("EMPTY_TEXT");
  // Een tekening van een oudere app komt zonder; die blijft het muurtje met het hart.
  const drawing = input.kind === "tekening" && input.drawing !== undefined ? input.drawing : null;
  if (drawing !== null && (!isStudyDrawing(drawing) || isBlankDrawing(drawing)))
    throw new StudyNoteError("BAD_DRAWING");
  const flower =
    input.kind === "bloem" ? Math.min(Math.max(Math.trunc(input.flower ?? 0), 0), STUDY_NOTE_FLOWERS - 1) : null;

  const [newest, sender] = await Promise.all([
    prisma.studyBuild.findFirst({
      where: { userId: memberId, endedAt: { not: null }, clearedAt: null },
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
        drawing,
        flower,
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

  // Ook uit de praesidiumgroep enkel `study.visit`, en niet `study.praesidium` (zie boven).
  const wanting = await usersWantingTopic([memberId], "study.visit");
  await sendNamedPush(wanting, { id: userId, name: sender?.name }, "Iemand", (name, receiverLocale) =>
    visitMessage(input.kind, name, text, receiverLocale),
  );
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
