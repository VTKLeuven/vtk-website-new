import "server-only";

import { prisma } from "@vtk/db";

import type {
  AppLocale,
  AppStudyExamRecall,
  AppStudyExamRecallAsk,
  AppStudyExamRecallErrorCode,
  AppStudyExamRecallInput,
  AppStudyExamRecallResult,
} from "@/lib/app-api/contract";
import {
  looksLikeExamQuestion,
  STUDY_EXAM_QUESTION_MAX,
  STUDY_EXAM_RECALL_COINS,
  STUDY_EXAM_RECALL_DAYS,
  STUDY_EXAM_RECALL_QUESTIONS,
  STUDY_EXAM_RECALL_REWARDS,
  STUDY_EXAM_RECALL_WAIT,
} from "@/lib/app-api/contract";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import type { NotificationRun } from "@/lib/app-api/notifications";
import { sendPushToUsers, type PushMessage } from "@/lib/app-api/push";
import { brusselsWallClockMinutes, brusselsYMD, parseYMD, shiftYMD, ymdKey } from "@/lib/brussels";
import { BurgieclanError, burgieclanConfig, burgieclanRequest, type BurgieclanConfig } from "@/lib/burgieclan/client";

/**
 * "Wat vroegen ze?" (december 2026): een uur na je examen vraagt de app welke vragen je nog
 * weet, ze komen bij de examenvragen van dat vak op Burgieclan, en je krijgt er bakstenen voor.
 *
 * - **Een vraag gaat nooit verloren.** Ze staat eerst hier (`StudyExamRecall`) en gaat dan naar
 *   Burgieclan. Antwoordt dat niet, dan zegt de app dat ze onderweg is en probeert de worker het
 *   opnieuw (`retryExamRecalls`). Zodra ze daar staat, wissen we ze hier.
 * - **Er komt daar enkel iets bij.** Burgieclan zet ze als een gewone wijziging in het lopende
 *   document, en dezelfde vraag nog eens sturen zet niets dubbel. Daarom mag alles hier herhaald
 *   worden: twee tikken, een antwoord dat verloren ging, de worker die tegelijk loopt.
 * - **Bakstenen pas wanneer ze er staan**, een keer per examen, en enkel voor een examen dat al
 *   in je planning stond voor het gedaan was. Examens vul je zelf in, dus er is ook een grens per
 *   examenperiode. Een vraag insturen kan altijd, ook zonder beloning.
 */

export class StudyExamRecallError extends Error {
  constructor(readonly code: AppStudyExamRecallErrorCode) {
    super(code);
    this.name = "StudyExamRecallError";
  }
}

/** Een examen zonder ingevulde duur; zoals `EXAM_MINUTES` in de app. */
const DEFAULT_MINUTES = 180;
/** Een examen zonder uur is om 18:00 zeker gedaan. */
const END_WITHOUT_TIME = 18 * 60;
/** Een melding die later komt, komt niet meer: dan staat de vraag op Home. */
const PUSH_WINDOW_MS = 6 * 60 * 60_000;
/** Zo lang wacht wie op "Verstuur" tikte; daarna gaat het op de achtergrond voort. */
const ANSWER_WITHIN_MS = 12_000;
const LOOK_WITHIN_MS = 6_000;
/** Minuten tot de volgende poging; de laatste blijft gelden. */
const BACKOFF = [1, 2, 5, 10, 20, 40, 60];
const GIVE_UP_DAYS = 14;
const RETRIES_PER_RUN = 10;

type ExamRow = {
  id: string;
  userId: string;
  subjectLabel: string;
  subject: string | null;
  date: string;
  time: string | null;
  duration: number | null;
  plannedAt: Date;
};

const examSelect = {
  id: true,
  userId: true,
  subjectLabel: true,
  subject: true,
  date: true,
  time: true,
  duration: true,
  plannedAt: true,
} as const;

/** Wanneer dit examen gedaan is. */
export function examEnd(exam: { date: string; time: string | null; duration: number | null }): Date {
  const day = parseYMD(exam.date);
  if (!day) return new Date(8.64e15);
  if (!exam.time) return brusselsWallClockMinutes(day, END_WITHOUT_TIME);
  const [hour, minute] = exam.time.split(":").map(Number);
  return new Date(brusselsWallClockMinutes(day, hour * 60 + minute).getTime() + (exam.duration ?? DEFAULT_MINUTES) * 60_000);
}

/** Vanaf wanneer de app het vraagt. */
export function askAt(exam: { date: string; time: string | null; duration: number | null }): Date {
  return new Date(examEnd(exam).getTime() + STUDY_EXAM_RECALL_WAIT * 60_000);
}

function closed(exam: { date: string }, now: Date): boolean {
  return exam.date < ymdKey(shiftYMD(brusselsYMD(now), -STUDY_EXAM_RECALL_DAYS));
}

/** De examenperiode van een dag, zoals bij Burgieclan: oktober tot februari, tot juli, en de herexamens. */
export function examPeriod(date: string): string {
  const [year, month] = date.split("-").map(Number);
  if (month >= 10) return `${year + 1}-1`;
  return `${year}-${month <= 2 ? 1 : month <= 7 ? 2 : 3}`;
}

/** De id van het vak op Burgieclan, of null bij een vak dat iemand zelf intypte. */
function courseOf(exam: { subject: string | null }): number | null {
  const match = /^course:([1-9]\d{0,8})$/.exec(exam.subject ?? "");
  return match ? Number(match[1]) : null;
}

function toAsk(exam: ExamRow, coins: number): AppStudyExamRecallAsk {
  return { id: exam.id, subject: exam.subjectLabel, date: exam.date, time: exam.time, coins };
}

/** Of er nog een beloning is voor dit examen. */
async function coinsFor(exam: ExamRow): Promise<number> {
  if (exam.plannedAt >= examEnd(exam)) return 0;
  const rewarded = await prisma.studyExamRecall.count({
    where: { userId: exam.userId, period: examPeriod(exam.date), coins: { gt: 0 } },
  });
  return rewarded < STUDY_EXAM_RECALL_REWARDS ? STUDY_EXAM_RECALL_COINS : 0;
}

/** Voor Home: je examens van de voorbije week waarover je nog niets instuurde, het laatste eerst. */
export async function examRecallsFor(userId: string, now: Date = new Date()): Promise<AppStudyExamRecallAsk[]> {
  if (!burgieclanConfig()) return [];
  const today = brusselsYMD(now);
  const exams = await prisma.studyExam.findMany({
    where: { userId, date: { gte: ymdKey(shiftYMD(today, -STUDY_EXAM_RECALL_DAYS)), lte: ymdKey(today) } },
    select: examSelect,
  });
  const due = exams.filter((exam) => askAt(exam) <= now);
  if (due.length === 0) return [];
  const sent = await prisma.studyExamRecall.findMany({
    where: { userId, date: { in: due.map((exam) => exam.date) } },
    select: { examId: true, courseId: true, date: true },
  });
  const open = due
    .filter((exam) => !sent.some((row) => row.examId === exam.id || (row.date === exam.date && row.courseId === courseOf(exam))))
    .sort((a, b) => examEnd(b).getTime() - examEnd(a).getTime());
  return Promise.all(open.map(async (exam) => toAsk(exam, await coinsFor(exam))));
}

async function ownExam(userId: string, examId: string): Promise<ExamRow> {
  const exam = await prisma.studyExam.findUnique({ where: { id: examId }, select: examSelect });
  if (!exam || exam.userId !== userId || !burgieclanConfig()) throw new StudyExamRecallError("NOT_FOUND");
  return exam;
}

function pageUrl(config: BurgieclanConfig, locale: AppLocale, courseId: number, id: number | null): string | null {
  return id === null ? null : `${config.siteUrl}/${locale}/course/${courseId}/exams/${id}`;
}

type RawExisting = { exam: { id: number } | null; questions: string[]; total: number };
type RawAdded = { exam: { id: number }; added: number; known: number };

const questionsPath = (courseId: number) => `/api/vtk_app/courses/${courseId}/exam-questions`;

/** `GET /studeren/examens/vragen/:id`. */
export async function examRecall(
  userId: string,
  examId: string,
  locale: AppLocale,
  chosenCourse: number | null = null,
  now: Date = new Date(),
): Promise<AppStudyExamRecall> {
  const exam = await ownExam(userId, examId);
  const config = burgieclanConfig()!;
  const row = await prisma.studyExamRecall.findFirst({
    where: { userId, OR: [{ examId }, { date: exam.date, courseId: courseOf(exam) ?? -1 }] },
    orderBy: { createdAt: "desc" },
  });
  const courseId = chosenCourse ?? courseOf(exam) ?? row?.courseId ?? null;

  let others: AppStudyExamRecall["others"] = null;
  let found: number | null = null;
  if (courseId !== null && !closed(exam, now) && examEnd(exam) <= now) {
    const raw = await within(
      LOOK_WITHIN_MS,
      burgieclanRequest<RawExisting>(config, userId, "GET", `${questionsPath(courseId)}?date=${exam.date}`),
    ).catch(() => null);
    if (raw && Array.isArray(raw.questions)) {
      others = { questions: raw.questions, total: raw.total ?? raw.questions.length };
      found = raw.exam?.id ?? null;
    }
  }

  const state: AppStudyExamRecall["state"] =
    examEnd(exam) > now
      ? "early"
      : row?.nextAttemptAt
        ? "waiting"
        : row && row.delivered > 0
          ? "sent"
          : closed(exam, now)
            ? "closed"
            : "open";
  return {
    exam: toAsk(exam, row && row.coins > 0 ? 0 : await coinsFor(exam)),
    state,
    courseId,
    earned: row?.coins ?? 0,
    others,
    url: courseId === null ? null : pageUrl(config, locale, courseId, found ?? (row?.courseId === courseId ? row.burgieclanId : null)),
  };
}

/** Wat iemand intypte, zonder lege velden en zonder twee keer dezelfde. */
function cleanQuestions(input: string[]): string[] {
  const seen = new Set<string>();
  const questions: string[] = [];
  for (const raw of input) {
    const text = raw.trim();
    if (!text) continue;
    if (text.length > STUDY_EXAM_QUESTION_MAX || !looksLikeExamQuestion(text)) throw new StudyExamRecallError("NO_QUESTION");
    const key = text.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    questions.push(text);
  }
  if (questions.length === 0 || questions.length > STUDY_EXAM_RECALL_QUESTIONS) throw new StudyExamRecallError("NO_QUESTION");
  return questions;
}

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** `POST /studeren/examens/vragen/:id`. */
export async function sendExamRecall(
  userId: string,
  examId: string,
  input: AppStudyExamRecallInput,
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyExamRecallResult> {
  const exam = await ownExam(userId, examId);
  if (examEnd(exam) > now) throw new StudyExamRecallError("EARLY");
  if (closed(exam, now)) throw new StudyExamRecallError("CLOSED");
  const courseId = courseOf(exam) ?? input.courseId ?? null;
  if (courseId === null) throw new StudyExamRecallError("NO_COURSE");
  const questions = cleanQuestions(input.questions);

  const id = await keep(exam, courseId, questions, now);
  // Wie wacht, wacht hoogstens even; de bezorging zelf loopt door en werkt de rij bij.
  const outcome = await within(ANSWER_WITHIN_MS, deliver(id)).catch((error: unknown): Outcome => {
    if (!(error instanceof TooSlow)) console.error("[studyExamRecall] bezorgen mislukt", error);
    return "later";
  });
  if (outcome !== "sent" && outcome !== "later") {
    // Dat zal nooit lukken: zeg het nu, en vergeet het (de tekst staat nog in de app).
    await prisma.studyExamRecall.deleteMany({ where: { id, delivered: 0 } });
    throw new StudyExamRecallError(outcome);
  }

  const [row, profile] = await Promise.all([
    prisma.studyExamRecall.findUnique({ where: { id }, select: { coins: true, burgieclanId: true } }),
    prisma.studyProfile.findUnique({ where: { userId }, select: { coins: true } }),
  ]);
  return {
    state: outcome === "sent" ? "sent" : "waiting",
    count: questions.length,
    coins: row?.coins ?? 0,
    balance: profile?.coins ?? 0,
    url: pageUrl(burgieclanConfig()!, locale, courseId, row?.burgieclanId ?? null),
  };
}

/** Zet de vragen in de rij van dit examen, bij wat er nog onderweg was. */
async function keep(exam: ExamRow, courseId: number, questions: string[], now: Date): Promise<string> {
  const key = { userId: exam.userId, courseId, date: exam.date };
  const nextAttemptAt = new Date(now.getTime() + BACKOFF[0] * 60_000);
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.studyExamRecall.createMany({
      data: [{ ...key, examId: exam.id, period: examPeriod(exam.date), questions, eligible: exam.plannedAt < examEnd(exam), nextAttemptAt }],
      skipDuplicates: true,
    });
    if (count === 1) return (await tx.studyExamRecall.findUniqueOrThrow({ where: { userId_courseId_date: key }, select: { id: true } })).id;
    // De `update` sluit de rij af, dus wie tegelijk stuurt, wacht hier en voegt daarna toe.
    const row = await tx.studyExamRecall.update({
      where: { userId_courseId_date: key },
      data: { revision: { increment: 1 }, nextAttemptAt, attempts: 0 },
      select: { id: true, questions: true },
    });
    await tx.studyExamRecall.update({
      where: { id: row.id },
      data: { questions: [...new Set([...texts(row.questions), ...questions])] },
    });
    return row.id;
  });
}

type Outcome = "sent" | "later" | "NO_COURSE" | "LOCKED" | "NO_QUESTION";

/** Brengt een rij naar Burgieclan. Mag twee keer tegelijk: daar komt niets dubbel. */
async function deliver(id: string): Promise<Outcome> {
  const row = await prisma.studyExamRecall.findUnique({ where: { id } });
  const config = burgieclanConfig();
  if (!row || !config) return "later";
  const questions = texts(row.questions);
  // Een ander was ons voor en alles staat er al.
  if (questions.length === 0) return row.delivered > 0 ? "sent" : "later";

  let answer: RawAdded | null = null;
  try {
    // In stukken: wie nog eens stuurde terwijl het vorige onderweg was, heeft er samen meer.
    for (let from = 0; from < questions.length; from += STUDY_EXAM_RECALL_QUESTIONS) {
      answer = await burgieclanRequest<RawAdded>(config, row.userId, "POST", questionsPath(row.courseId), {
        date: row.date,
        questions: questions.slice(from, from + STUDY_EXAM_RECALL_QUESTIONS),
      });
      if (!answer?.exam?.id || !(answer.added + answer.known > 0)) return "later";
    }
  } catch (error) {
    if (error instanceof BurgieclanError) {
      if (error.status === 404) return "NO_COURSE";
      if (error.status === 409) return "LOCKED";
      if (error.status === 422) return "NO_QUESTION";
    }
    // Onbereikbaar, een foutpagina in plaats van JSON, te veel aanvragen: later opnieuw.
    console.warn("[studyExamRecall] Burgieclan nam de vragen nu niet aan", error instanceof Error ? error.message : error);
    return "later";
  }
  await settle(row.id, row.revision, questions.length, answer!.exam.id);
  return "sent";
}

/** Ze staan bij Burgieclan: hier weg, en een keer de bakstenen. */
async function settle(id: string, revision: number, count: number, burgieclanId: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Kwam er intussen iets bij, dan blijft de rij klaarstaan voor de volgende bezorging.
    await tx.studyExamRecall.updateMany({
      where: { id, revision, nextAttemptAt: { not: null } },
      data: { questions: [], nextAttemptAt: null, attempts: 0, delivered: { increment: count }, burgieclanId },
    });
    await tx.studyExamRecall.updateMany({ where: { id, delivered: 0 }, data: { delivered: count, burgieclanId } });

    const { userId } = await tx.studyExamRecall.findUniqueOrThrow({ where: { id }, select: { userId: true } });
    // Het profiel eerst: die rij sluit af voor elke andere beloning van dit lid.
    await tx.studyProfile.upsert({ where: { userId }, update: { coins: { increment: 0 } }, create: { userId } });
    const row = await tx.studyExamRecall.findUniqueOrThrow({ where: { id } });
    if (!row.eligible || row.coins > 0) return;
    const [samePeriod, sameExam] = await Promise.all([
      tx.studyExamRecall.count({ where: { userId, period: row.period, coins: { gt: 0 } } }),
      tx.studyExamRecall.count({ where: { userId, examId: row.examId, coins: { gt: 0 } } }),
    ]);
    if (samePeriod >= STUDY_EXAM_RECALL_REWARDS || sameExam > 0) return;
    await tx.studyExamRecall.update({ where: { id }, data: { coins: STUDY_EXAM_RECALL_COINS } });
    await tx.studyProfile.update({ where: { userId }, data: { coins: { increment: STUDY_EXAM_RECALL_COINS } } });
  });
}

/** De worker, elke minuut: wat nog onderweg is, opnieuw proberen. */
export async function retryExamRecalls(now: Date = new Date()): Promise<{ sent: number; waiting: number }> {
  if (!burgieclanConfig()) return { sent: 0, waiting: 0 };
  const due = await prisma.studyExamRecall.findMany({
    where: { nextAttemptAt: { lte: now } },
    select: { id: true, attempts: true, nextAttemptAt: true, createdAt: true },
    orderBy: { nextAttemptAt: "asc" },
    take: RETRIES_PER_RUN,
  });
  const run = { sent: 0, waiting: 0 };
  for (const row of due) {
    const attempts = row.attempts + 1;
    const tooOld = now.getTime() - row.createdAt.getTime() > GIVE_UP_DAYS * 864e5;
    const next = tooOld ? null : new Date(now.getTime() + BACKOFF[Math.min(attempts, BACKOFF.length - 1)] * 60_000);
    // Eerst claimen, zoals bij de meldingen: loopt de worker dubbel, dan wint er een.
    const { count } = await prisma.studyExamRecall.updateMany({
      where: { id: row.id, nextAttemptAt: row.nextAttemptAt },
      data: { attempts, nextAttemptAt: next },
    });
    if (count === 0) continue;
    if (tooOld) {
      console.error(`[studyExamRecall] ${row.id} raakt al ${GIVE_UP_DAYS} dagen niet op Burgieclan; gestopt`);
      continue;
    }
    const outcome = await deliver(row.id);
    if (outcome === "sent") run.sent += 1;
    else if (outcome === "later") {
      run.waiting += 1;
      // Is Burgieclan weg, dan is het dat ook voor de volgende; die komen de beurt hierna.
      break;
    } else {
      console.error(`[studyExamRecall] Burgieclan weigert ${row.id}: ${outcome}; de vragen blijven bewaard`);
      await prisma.studyExamRecall.updateMany({ where: { id: row.id }, data: { nextAttemptAt: null } });
    }
  }
  return run;
}

export function recallMessage(exam: { id: string; subjectLabel: string }, locale: AppLocale): PushMessage {
  const en = locale === "en";
  return {
    title: en ? "What did they ask?" : "Wat vroegen ze?",
    body: en
      ? `Which questions from ${exam.subjectLabel} do you still remember?`
      : `Welke vragen van ${exam.subjectLabel} weet je nog?`,
    path: `/examenvragen/${exam.id}`,
  };
}

/** De melding, een uur na het einde. Wie toen al instuurde, krijgt ze niet. */
export async function sendExamRecallPush(now: Date = new Date()): Promise<NotificationRun> {
  const run = { users: 0, devices: 0 };
  if (!burgieclanConfig()) return run;
  const today = brusselsYMD(now);
  const exams = await prisma.studyExam.findMany({
    where: { recallPushedAt: null, date: { in: [ymdKey(shiftYMD(today, -1)), ymdKey(today)] } },
    select: examSelect,
  });
  for (const exam of exams) {
    const ask = askAt(exam).getTime();
    if (ask > now.getTime() || ask < now.getTime() - PUSH_WINDOW_MS) continue;
    const { count } = await prisma.studyExam.updateMany({
      where: { id: exam.id, recallPushedAt: null },
      data: { recallPushedAt: now },
    });
    if (count === 0) continue;
    const already = await prisma.studyExamRecall.count({
      where: { userId: exam.userId, OR: [{ examId: exam.id }, { date: exam.date, courseId: courseOf(exam) ?? -1 }] },
    });
    if (already > 0) continue;
    const wanting = await usersWantingTopic([exam.userId], "study.recall");
    if (wanting.length === 0) continue;
    const outcome = await sendPushToUsers(wanting, (locale) => recallMessage(exam, locale));
    run.users += 1;
    run.devices += outcome.sent;
  }
  return run;
}

class TooSlow extends Error {}

async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TooSlow()), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    // Komt het toch nog met een fout, dan hoort daar niemand meer naar.
    work.catch(() => undefined);
  }
}
