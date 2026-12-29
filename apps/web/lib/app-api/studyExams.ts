import "server-only";

import { prisma } from "@vtk/db";

import type {
  AppLocale,
  AppPlanningExam,
  AppStudyExam,
  AppStudyExamWishErrorCode,
  AppStudyExamWishResult,
  AppStudyExamsSoon,
  AppStudyGroupExams,
  AppStudyPerson,
} from "@/lib/app-api/contract";
import { STUDY_AVATAR_DRAWN, STUDY_EXAMS_AHEAD_DAYS, STUDY_EXAMS_BACK_DAYS, STUDY_EXAM_MESSAGE_MAX } from "@/lib/app-api/contract";
import { absoluteMediaUrl } from "@/lib/app-api/media";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import type { PushMessage } from "@/lib/app-api/push";
import { readStudyLook, wornStudyDrawing } from "@/lib/app-api/studyCity";
import { askAt, examRecallsFor } from "@/lib/app-api/studyExamRecall";
import { storableText } from "@/lib/app-api/storableText";
import { groupMemberIds, memberGroupsOf, visitorNames } from "@/lib/app-api/studyGroups";
import { sendNamedPush } from "@/lib/app-api/studyNamedPush";
import { wrappedReady } from "@/lib/app-api/studyWrappedReady";
import { brusselsMinutesOfDay, brusselsYMD, parseYMD, shiftYMD, ymdKey } from "@/lib/brussels";

/**
 * Examens in Samen blokken (december 2026, op vraag van een lid: "zodat mensen weten
 * wanneer je examens hebt en je succes kunnen wensen").
 *
 * Je examens vul je in je blokkalender in (Kalender › Planning › Blok), en die staat op
 * Burgieclan. Om ze aan een groep van vijftien of het praesidium van tachtig te tonen, zou
 * vtk.be per lid Burgieclan moeten vragen; daarom houdt vtk.be een kopie bij (`StudyExam`),
 * telkens iemands planning langs vtk.be komt (`mirrorExams`, vanuit `runPlanning`). Home
 * laadt die planning al voor je lessen, dus de kopie volgt vanzelf wie de app gebruikt.
 * Wat je enkel op de site van Burgieclan wijzigt, komt pas mee bij je volgende planning.
 *
 * - Je groepen zien enkel het vak, de dag en het uur, en enkel zolang `shareExams` aan
 *   staat (standaard wel; uit te zetten onder Planning › Blok).
 * - Succes wensen kan één keer per examen per persoon, tot het examen begint, met het
 *   standaardbericht of een eigen berichtje van hoogstens `STUDY_EXAM_MESSAGE_MAX` tekens.
 *   De melding volgt `study.luck`, ook uit de praesidiumgroep: het is één persoon die
 *   iets voor jou doet, zoals een bezoek.
 * - Een examendag telt als vrije dag voor je reeks (`freeDaysOf` in `study.ts`).
 */

export class StudyExamError extends Error {
  constructor(readonly code: AppStudyExamWishErrorCode) {
    super(code);
    this.name = "StudyExamError";
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Zet de kopie van iemands examens gelijk met wat Burgieclan net gaf. */
export async function mirrorExams(userId: string, exams: AppPlanningExam[]): Promise<void> {
  const clean = new Map<string, { subjectLabel: string; date: string; time: string | null; subject: string; duration: number | null }>();
  for (const exam of exams) {
    if (!exam.id || !DATE.test(exam.date) || !parseYMD(exam.date)) continue;
    clean.set(exam.id.slice(0, 100), {
      subjectLabel: storableText((exam.subjectLabel || exam.subject.replace(/^(course|name):/, "")).trim().slice(0, 200)) || "Examen",
      date: exam.date,
      time: exam.time && TIME.test(exam.time) ? exam.time : null,
      subject: storableText(exam.subject.slice(0, 300)),
      duration: exam.duration ?? null,
    });
  }
  const stored = await prisma.studyExam.findMany({
    where: { userId },
    select: { id: true, externalId: true, subjectLabel: true, date: true, time: true, subject: true, duration: true },
  });
  const byExternal = new Map(stored.map((row) => [row.externalId, row]));
  const gone = stored.filter((row) => !clean.has(row.externalId)).map((row) => row.id);
  const writes = [];
  if (gone.length > 0) writes.push(prisma.studyExam.deleteMany({ where: { id: { in: gone } } }));
  for (const [externalId, exam] of clean) {
    const row = byExternal.get(externalId);
    if (!row) writes.push(prisma.studyExam.create({ data: { userId, externalId, ...exam } }));
    else if ((Object.keys(exam) as (keyof typeof exam)[]).some((key) => row[key] !== exam[key])) {
      // Een andere dag is een ander examen: dan telt het vanaf nu, en komt "Wat vroegen ze?"
      // opnieuw (`studyExamRecall.ts`). Een later uur op dezelfde dag: enkel de melding opnieuw.
      const moved =
        row.date !== exam.date
          ? { plannedAt: new Date(), recallPushedAt: null, recallSkippedAt: null }
          : askAt(exam) > new Date()
            ? { recallPushedAt: null }
            : {};
      writes.push(prisma.studyExam.update({ where: { id: row.id }, data: { ...exam, ...moved } }));
    }
  }
  if (writes.length === 0) return;
  try {
    await prisma.$transaction(writes);
  } catch (error) {
    // Twee keer tegelijk de planning geladen: de andere zette ze al gelijk.
    if ((error as { code?: string }).code !== "P2002") throw error;
  }
}

/** Wie van deze mensen zijn examens niet deelt. Zonder profiel deel je ze (de standaard). */
async function hiddenAmong(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows = await prisma.studyProfile.findMany({
    where: { userId: { in: userIds }, shareExams: false },
    select: { userId: true },
  });
  return new Set(rows.map((row) => row.userId));
}

async function sharesExams(userId: string): Promise<boolean> {
  const profile = await prisma.studyProfile.findUnique({ where: { userId }, select: { shareExams: true } });
  return profile?.shareExams ?? true;
}

/** Of een examen al begon: een dag ervoor, of vandaag na het uur. Zonder uur kan het de hele dag. */
export function examStarted(exam: { date: string; time: string | null }, now: Date): boolean {
  const today = ymdKey(brusselsYMD(now));
  if (exam.date !== today) return exam.date < today;
  if (!exam.time) return false;
  const [hour, minute] = exam.time.split(":").map(Number);
  return brusselsMinutesOfDay(now) >= hour * 60 + minute;
}

type ExamRow = {
  id: string;
  userId: string;
  subjectLabel: string;
  date: string;
  time: string | null;
  wishes: { fromId: string }[];
};

const examSelect = {
  id: true,
  userId: true,
  subjectLabel: true,
  date: true,
  time: true,
  wishes: { select: { fromId: true } },
} as const;

function toExam(row: ExamRow, viewerId: string): AppStudyExam {
  const own = row.userId === viewerId;
  return {
    id: row.id,
    userId: row.userId,
    subject: row.subjectLabel,
    date: row.date,
    time: row.time,
    wished: !own && row.wishes.some((wish) => wish.fromId === viewerId),
    ...(own ? { wishes: row.wishes.length } : {}),
  };
}

/** Op dag en uur; een examen zonder uur achteraan zijn dag. */
function byMoment(a: { date: string; time: string | null }, b: { date: string; time: string | null }): number {
  return a.date.localeCompare(b.date) || (a.time ?? "99:99").localeCompare(b.time ?? "99:99");
}

/** `GET /studeren/groepen/:id/examens`. */
export async function groupExams(
  userId: string,
  groupId: string,
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyGroupExams> {
  const group = await groupMemberIds(userId, groupId, locale);
  const today = brusselsYMD(now);
  const hidden = await hiddenAmong(group.members);
  const rows = await prisma.studyExam.findMany({
    where: {
      userId: { in: group.members.filter((id) => !hidden.has(id)) },
      date: { gte: ymdKey(shiftYMD(today, -STUDY_EXAMS_BACK_DAYS)), lte: ymdKey(shiftYMD(today, STUDY_EXAMS_AHEAD_DAYS)) },
    },
    select: examSelect,
  });
  return {
    today: ymdKey(today),
    exams: rows.sort(byMoment).map((row) => toExam(row, userId)),
    shareExams: !hidden.has(userId),
  };
}

/** `GET /studeren/examens`: vandaag en morgen, voor Home. */
export async function examsSoon(
  request: Request,
  userId: string,
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyExamsSoon> {
  const today = brusselsYMD(now);
  const days = [ymdKey(today), ymdKey(shiftYMD(today, 1))];
  const groups = await memberGroupsOf(userId, locale);
  // Wie in twee groepen met je zit, staat er één keer, bij de eerste (de praesidiumgroep als laatste).
  const groupOf = new Map<string, string>();
  for (const group of groups) {
    for (const member of group.members) if (member !== userId && !groupOf.has(member)) groupOf.set(member, group.name);
  }
  const hidden = await hiddenAmong([...groupOf.keys(), userId]);
  const others = [...groupOf.keys()].filter((id) => !hidden.has(id));

  const [theirs, mine, recall, wrapped] = await Promise.all([
    prisma.studyExam.findMany({ where: { userId: { in: others }, date: { in: days } }, select: examSelect }),
    prisma.studyExam.findMany({
      where: { userId, date: { in: days } },
      select: {
        ...examSelect,
        wishes: {
          select: { fromId: true, message: true, createdAt: true, from: { select: { name: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    examRecallsFor(userId, now),
    wrappedReady(userId, now),
  ]);
  const open = theirs.filter((row) => !examStarted(row, now)).sort(byMoment);
  const [people, visitorName] = await Promise.all([
    personsOf(request, [...new Set(open.map((row) => row.userId))]),
    open.length > 0 || mine.some((row) => row.wishes.length > 0) ? visitorNames([userId]) : null,
  ]);

  return {
    today: days[0],
    others: open.flatMap((row) => {
      const person = people.get(row.userId);
      if (!person) return [];
      const shortName = visitorName?.(userId, { id: person.userId, name: person.name }, "Iemand uit je groep").name;
      return [{ ...toExam(row, userId), person, ...(shortName ? { shortName } : {}), groupName: groupOf.get(row.userId) ?? "" }];
    }),
    mine: mine.sort(byMoment).map((row) => ({
      ...toExam(row, userId),
      from: visitorName
        ? row.wishes.map((wish) => ({
            userId: wish.fromId,
            ...visitorName(userId, { id: wish.fromId, name: wish.from.name }, "Iemand uit je groep", true),
            message: wish.message,
            at: wish.createdAt.toISOString(),
          }))
        : [],
    })),
    shareExams: !hidden.has(userId),
    recall,
    wrapped,
  };
}

/** Wat de app nodig heeft om iemands avatar te tekenen, zoals in een groep. */
async function personsOf(request: Request, userIds: string[]): Promise<Map<string, AppStudyPerson>> {
  if (userIds.length === 0) return new Map();
  const [users, profiles] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, avatarKey: true } }),
    prisma.studyProfile.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, avatar: true, look: true, drawings: true, drawingSlot: true },
    }),
  ]);
  const profileOf = new Map(profiles.map((profile) => [profile.userId, profile]));
  return new Map(
    users.map((user) => {
      const profile = profileOf.get(user.id);
      return [
        user.id,
        {
          userId: user.id,
          name: user.name,
          avatarUrl: absoluteMediaUrl(request, user.avatarKey ?? null),
          avatar: profile?.avatar ?? null,
          ...(profile?.look ? { look: readStudyLook(profile.look) } : {}),
          ...(profile?.avatar === STUDY_AVATAR_DRAWN ? { drawing: wornStudyDrawing(profile) } : {}),
        },
      ];
    }),
  );
}

/** "8:30" in plaats van "08:30", zoals de rest van de app. */
function shortTime(time: string): string {
  return time.replace(/^0(\d)/, "$1");
}

const MONTHS_NL = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** De melding bij een wens: het standaardbericht, of het berichtje zelf. */
/** Een tik opent Home bij "Voor jou", waar staat wie je succes wenste. */
const LUCK_PATH = "/?naar=voorjou";

export function luckMessage(
  sender: string,
  exam: { subjectLabel: string; date: string; time: string | null },
  message: string | null,
  locale: AppLocale,
  now: Date,
): PushMessage {
  const en = locale === "en";
  const today = brusselsYMD(now);
  const day = parseYMD(exam.date);
  const when =
    exam.date === ymdKey(today)
      ? en ? "today" : "vandaag"
      : exam.date === ymdKey(shiftYMD(today, 1))
        ? en ? "tomorrow" : "morgen"
        : day
          ? en ? `on ${MONTHS_EN[day.month - 1]} ${day.day}` : `op ${day.day} ${MONTHS_NL[day.month - 1]}`
          : "";
  const at = exam.time ? (en ? ` at ${shortTime(exam.time)}` : ` om ${shortTime(exam.time)}`) : "";
  if (message) return { title: `${sender} 🍀`, body: message, path: LUCK_PATH };
  return {
    title: en ? `${sender} wishes you good luck 🍀` : `${sender} wenst je succes 🍀`,
    body: en ? `For ${exam.subjectLabel} ${when}${at}.` : `Voor ${exam.subjectLabel} ${when}${at}.`,
    path: LUCK_PATH,
  };
}

/** `POST /studeren/examens/succes`. */
export async function wishLuck(
  userId: string,
  input: { examId: string; message?: string | null },
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyExamWishResult> {
  const exam = await prisma.studyExam.findUnique({
    where: { id: input.examId },
    select: { id: true, userId: true, subjectLabel: true, date: true, time: true },
  });
  if (!exam) throw new StudyExamError("NOT_FOUND");
  if (exam.userId === userId) throw new StudyExamError("OWN_EXAM");
  // Enkel van een groepsgenoot die zijn examens deelt: anders bestaat het voor jou niet.
  const groups = await memberGroupsOf(userId, locale);
  if (!groups.some((group) => group.members.includes(exam.userId))) throw new StudyExamError("NOT_FOUND");
  if (!(await sharesExams(exam.userId))) throw new StudyExamError("NOT_FOUND");
  if (examStarted(exam, now)) throw new StudyExamError("EXAM_OVER");

  const message = input.message?.trim().slice(0, STUDY_EXAM_MESSAGE_MAX) || null;
  try {
    await prisma.studyExamWish.create({ data: { examId: exam.id, fromId: userId, message, createdAt: now } });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw new StudyExamError("ALREADY_WISHED");
    throw error;
  }

  const sender = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  const wanting = await usersWantingTopic([exam.userId], "study.luck");
  const outcome = await sendNamedPush(wanting, { id: userId, name: sender?.name }, "Iemand uit je groep", (name, receiverLocale) =>
    luckMessage(name, exam, message, receiverLocale, now),
  );
  return { sent: outcome.sent > 0 };
}

/** `PUT /studeren/examens`: of je groepen je examens zien. */
export async function setShareExams(userId: string, share: boolean): Promise<void> {
  await prisma.studyProfile.upsert({ where: { userId }, update: { shareExams: share }, create: { userId, shareExams: share } });
}
