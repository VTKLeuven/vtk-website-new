import "server-only";

import type { Prisma } from "@prisma/client";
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
  STUDY_EXAM_RECALL_MIN_MINUTES,
  STUDY_EXAM_RECALL_PER_DAY,
  STUDY_EXAM_RECALL_QUESTIONS,
  STUDY_EXAM_RECALL_REWARDS,
  STUDY_EXAM_RECALL_WAIT,
} from "@/lib/app-api/contract";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import type { NotificationRun } from "@/lib/app-api/notifications";
import { sendPushToUsers, type PushMessage } from "@/lib/app-api/push";
import { storableText } from "@/lib/app-api/storableText";
import { examRecallSwitchedOn } from "@/lib/app-api/studyExamRecallSwitch";
import { brusselsMinutesOfDay, brusselsWallClockMinutes, brusselsYMD, parseYMD, shiftYMD, ymdKey } from "@/lib/brussels";
import { BurgieclanError, burgieclanConfig, burgieclanRequest, type BurgieclanConfig } from "@/lib/burgieclan/client";

/**
 * "Wat vroegen ze?" (december 2026): een uur na je examen vraagt de app welke vragen je nog
 * weet, ze komen bij de examenvragen van dat vak op Burgieclan, en je krijgt er bakstenen voor.
 *
 * - **Staat standaard uit.** IT zet het aan onder Admin › IT (`studyExamRecallSwitch.ts`).
 * - **Een vraag gaat nooit verloren.** Ze staat eerst hier (`StudyExamRecall`) en gaat dan naar
 *   Burgieclan. Antwoordt dat niet, dan zegt de app dat ze onderweg is en probeert de worker het
 *   opnieuw (`retryExamRecalls`). Zodra ze daar staat, wissen we ze hier.
 * - **Er komt daar enkel iets bij.** Burgieclan zet ze als een gewone wijziging in het lopende
 *   document, en dezelfde vraag nog eens sturen zet niets dubbel. Daarom mag alles hier herhaald
 *   worden: twee tikken, een antwoord dat verloren ging, de worker die tegelijk loopt.
 * - **Bakstenen pas wanneer ze er staan**, een keer per examen. Examens vul je zelf in, dus er
 *   zijn grenzen (`rewardable`, en het aantal per dag en per periode). Of een examen meetelt,
 *   ligt vast bij het insturen (`eligible`), zodat de app nooit iets belooft dat niet komt. Een
 *   vraag insturen kan altijd, ook zonder beloning.
 * - **Een examen is een examen op een dag.** Verplaats je het, dan is de nieuwe dag een nieuw
 *   examen; wis je het en zet je het terug, dan is het nog hetzelfde (`ledger`).
 */

/** Staat het aan, en is er een Burgieclan om de vragen naartoe te brengen? */
export async function examRecallAvailable(): Promise<boolean> {
  return burgieclanConfig() !== null && (await examRecallSwitchedOn());
}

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
/** Zonder ingevulde duur kan je vanaf dan beginnen: misschien was je vroeger klaar. */
const EARLY_MINUTES = 90;
/** Tussen deze uren geen melding; ze komt dan 's morgens. */
const QUIET_FROM = 23 * 60;
const QUIET_UNTIL = 8 * 60;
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
  recallSkippedAt: Date | null;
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
  recallSkippedAt: true,
} as const;

type Moment = { date: string; time: string | null; duration: number | null };

/** Een aantal minuten na middernacht op de dag van het examen. */
function onDay(exam: { date: string }, minutes: number): Date {
  const day = parseYMD(exam.date);
  return day ? brusselsWallClockMinutes(day, minutes) : new Date(8.64e15);
}

/** Wanneer dit examen begint; zonder uur kan dat van bij het begin van de dag. */
function examStart(exam: Moment): Date {
  const [hour, minute] = (exam.time ?? "00:00").split(":").map(Number);
  return onDay(exam, hour * 60 + minute);
}

/** Wanneer dit examen gedaan is. */
export function examEnd(exam: Moment): Date {
  if (!exam.time) return onDay(exam, END_WITHOUT_TIME);
  return new Date(examStart(exam).getTime() + (exam.duration ?? DEFAULT_MINUTES) * 60_000);
}

/** Vanaf wanneer je mag insturen. */
function opensAt(exam: Moment): Date {
  if (!exam.time || exam.duration !== null) return examEnd(exam);
  return new Date(examStart(exam).getTime() + EARLY_MINUTES * 60_000);
}

/** Vanaf wanneer de app het vraagt. */
export function askAt(exam: Moment): Date {
  return new Date(examEnd(exam).getTime() + STUDY_EXAM_RECALL_WAIT * 60_000);
}

/** Wanneer de melding vertrekt: als de app het vraagt, maar niet 's nachts. */
export function pushAt(exam: Moment): Date {
  const ask = askAt(exam);
  const minutes = brusselsMinutesOfDay(ask);
  if (minutes >= QUIET_UNTIL && minutes < QUIET_FROM) return ask;
  return brusselsWallClockMinutes(shiftYMD(brusselsYMD(ask), minutes >= QUIET_FROM ? 1 : 0), QUIET_UNTIL);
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

/** Een echt examen, voor zover we dat kunnen weten: het stond er al voor het begon, en duurt even. */
function rewardable(exam: ExamRow): boolean {
  return exam.plannedAt < examStart(exam) && (exam.duration ?? DEFAULT_MINUTES) >= STUDY_EXAM_RECALL_MIN_MINUTES;
}

/** Na het wachten geweigerd of opgegeven: niet meer onderweg, en de vragen staan nog hier. */
const refused = (row: { nextAttemptAt: Date | null; questions: unknown }) => row.nextAttemptAt === null && texts(row.questions).length > 0;

/**
 * Welke inzending bij welk examen hoort, en wat een examen nog kan opleveren.
 *
 * Een inzending hoort bij het examen op die dag. Wiste iemand het examen en zette hij het terug,
 * dan heeft het een nieuwe id; het krijgt dan de inzending die over is van dezelfde dag en
 * hetzelfde vak, zodat het niet opnieuw betaald wordt.
 */
async function ledger(db: Prisma.TransactionClient, userId: string, dates: string[]) {
  const [exams, rows] = await Promise.all([
    db.studyExam.findMany({ where: { userId, date: { in: dates } }, select: examSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    db.studyExamRecall.findMany({ where: { userId, period: { in: dates.map(examPeriod) } }, orderBy: { createdAt: "asc" } }),
  ]);
  const byExam = new Map(exams.map((exam) => [exam.id, rows.filter((row) => row.examId === exam.id && row.date === exam.date)]));
  const orphans = rows.filter((row) => !exams.some((exam) => exam.id === row.examId && exam.date === row.date));
  // Een inzending van een examen dat enkel verhuisde, blijft van dat examen en is geen wees.
  const moved = new Set(
    orphans.length === 0
      ? []
      : (await db.studyExam.findMany({ where: { id: { in: orphans.map((row) => row.examId) } }, select: { id: true } })).map((exam) => exam.id),
  );
  for (const exam of exams) {
    if (byExam.get(exam.id)!.length > 0) continue;
    const course = courseOf(exam);
    const at = orphans.findIndex((row) => row.date === exam.date && !moved.has(row.examId) && (course === null || row.courseId === course));
    if (at >= 0) byExam.set(exam.id, orphans.splice(at, 1));
  }

  const rowsOf = (exam: { id: string }) => byExam.get(exam.id) ?? [];
  return {
    exams,
    rowsOf,
    /** Wat dit examen nog oplevert; `promised` zijn examens waarvoor we het net ook al zeiden. */
    coins(exam: ExamRow, promised: ExamRow[] = []): number {
      const own = rowsOf(exam).find((row) => row.eligible);
      if (own) return own.coins > 0 ? 0 : STUDY_EXAM_RECALL_COINS;
      if (!rewardable(exam)) return 0;
      const taken = [...rows.filter((row) => row.eligible), ...promised.map(({ date }) => ({ date, period: examPeriod(date) }))];
      const free =
        taken.filter((other) => other.date === exam.date).length < STUDY_EXAM_RECALL_PER_DAY &&
        taken.filter((other) => other.period === examPeriod(exam.date)).length < STUDY_EXAM_RECALL_REWARDS;
      return free ? STUDY_EXAM_RECALL_COINS : 0;
    },
  };
}

const toAsk = (exam: ExamRow, coins: number): AppStudyExamRecallAsk => ({
  id: exam.id,
  subject: exam.subjectLabel,
  date: exam.date,
  time: exam.time,
  coins,
});

/**
 * Voor Home: je examens van de voorbije week waarover je nog niets instuurde, het laatste eerst.
 * Daarbij ook wat er na het wachten niet meer bij kon, want dat beloofden we te zeggen.
 */
export async function examRecallsFor(userId: string, now: Date = new Date()): Promise<AppStudyExamRecallAsk[]> {
  if (!(await examRecallAvailable())) return [];
  const today = brusselsYMD(now);
  const recent = await prisma.studyExam.findMany({
    where: { userId, recallSkippedAt: null, date: { gte: ymdKey(shiftYMD(today, -STUDY_EXAM_RECALL_DAYS - GIVE_UP_DAYS)), lte: ymdKey(today) } },
    select: examSelect,
  });
  // Wie vroeger klaar kan zijn, mag er al aan beginnen; de melding wacht wel.
  const due = recent
    .filter((exam) => (exam.time && exam.duration === null ? opensAt(exam) : askAt(exam)) <= now)
    .sort((a, b) => examEnd(b).getTime() - examEnd(a).getTime());
  if (due.length === 0) return [];
  const book = await ledger(prisma, userId, [...new Set(due.map((exam) => exam.date))]);
  const promised: ExamRow[] = [];
  return due.flatMap((exam) => {
    const rows = book.rowsOf(exam);
    if (rows.some(refused)) return [{ ...toAsk(exam, 0), refused: true as const }];
    if (rows.length > 0 || closed(exam, now)) return [];
    const coins = book.coins(exam, promised);
    if (coins > 0) promised.push(exam);
    return [toAsk(exam, coins)];
  });
}

/** "Ik weet niets meer", of het bericht dat het niet lukte weggetikt: niets meer vragen. */
export async function skipExamRecall(userId: string, examId: string, now: Date = new Date()): Promise<void> {
  await ownExam(userId, examId);
  await prisma.studyExam.update({ where: { id: examId }, data: { recallSkippedAt: now } });
}

async function ownExam(userId: string, examId: string): Promise<ExamRow> {
  const exam = await prisma.studyExam.findUnique({ where: { id: examId }, select: examSelect });
  if (!exam || exam.userId !== userId || !(await examRecallAvailable())) throw new StudyExamRecallError("NOT_FOUND");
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
  const book = await ledger(prisma, userId, [exam.date]);
  const rows = book.rowsOf(exam);
  const courseId = chosenCourse ?? courseOf(exam) ?? rows.at(-1)?.courseId ?? null;
  const early = opensAt(exam) > now;

  let others: AppStudyExamRecall["others"] = null;
  let found: number | null = null;
  if (courseId !== null && !closed(exam, now) && !early) {
    const raw = await within(
      LOOK_WITHIN_MS,
      burgieclanRequest<RawExisting>(config, userId, "GET", `${questionsPath(courseId)}?date=${exam.date}`),
    ).catch(() => null);
    if (raw && Array.isArray(raw.questions)) {
      others = { questions: raw.questions, total: raw.total ?? raw.questions.length };
      found = raw.exam?.id ?? null;
    }
  }

  const state: AppStudyExamRecall["state"] = early
    ? "early"
    : rows.some((row) => row.nextAttemptAt)
      ? "waiting"
      : rows.some(refused)
        ? "refused"
        : rows.some((row) => row.delivered > 0)
          ? "sent"
          : closed(exam, now)
            ? "closed"
            : "open";
  return {
    exam: toAsk(exam, state === "refused" || state === "closed" ? 0 : book.coins(exam)),
    state,
    courseId,
    earned: rows.reduce((sum, row) => sum + row.coins, 0),
    others,
    url: courseId === null ? null : pageUrl(config, locale, courseId, found ?? rows.find((row) => row.courseId === courseId)?.burgieclanId ?? null),
  };
}

/** Wat iemand intypte, zonder lege velden en zonder twee keer dezelfde. */
function cleanQuestions(input: string[]): string[] {
  const seen = new Set<string>();
  const questions: string[] = [];
  for (const raw of input) {
    const text = storableText(raw).trim();
    if (!text) continue;
    if (text.length > STUDY_EXAM_QUESTION_MAX) throw new StudyExamRecallError("TOO_LONG");
    if (!looksLikeExamQuestion(text)) throw new StudyExamRecallError("NO_QUESTION");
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
  if (opensAt(exam) > now) throw new StudyExamRecallError("EARLY");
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
    await prisma.studyExamRecall.updateMany({ where: { id }, data: { questions: [], nextAttemptAt: null } });
    throw new StudyExamRecallError(outcome);
  }

  const [row, profile] = await Promise.all([
    prisma.studyExamRecall.findUnique({ where: { id }, select: { coins: true, eligible: true, burgieclanId: true } }),
    prisma.studyProfile.findUnique({ where: { userId }, select: { coins: true } }),
  ]);
  return {
    state: outcome === "sent" ? "sent" : "waiting",
    count: questions.length,
    coins: row?.coins ?? 0,
    coming: outcome === "later" && row?.eligible && row.coins === 0 ? STUDY_EXAM_RECALL_COINS : 0,
    balance: profile?.coins ?? 0,
    url: pageUrl(burgieclanConfig()!, locale, courseId, row?.burgieclanId ?? null),
  };
}

/** De rij van dit lid: wie ze vasthoudt, beslist als enige over zijn bakstenen. */
const lockProfile = (tx: Prisma.TransactionClient, userId: string) =>
  tx.studyProfile.upsert({ where: { userId }, update: { coins: { increment: 0 } }, create: { userId } });

/** Zet de vragen in de rij van dit examen, bij wat er nog onderweg was, en beslist of ze meetelt. */
async function keep(exam: ExamRow, courseId: number, questions: string[], now: Date): Promise<string> {
  const nextAttemptAt = new Date(now.getTime() + BACKOFF[0] * 60_000);
  return prisma.$transaction(async (tx) => {
    // Ook voor twee tikken tegelijk: de tweede wacht hier en voegt daarna toe.
    await lockProfile(tx, exam.userId);
    const book = await ledger(tx, exam.userId, [exam.date]);
    const rows = book.rowsOf(exam);
    const strays = rows.filter((row) => row.examId !== exam.id).map((row) => row.id);
    if (strays.length > 0) await tx.studyExamRecall.updateMany({ where: { id: { in: strays } }, data: { examId: exam.id } });
    await tx.studyExam.updateMany({ where: { id: exam.id }, data: { recallSkippedAt: null } });

    const row = rows.find((entry) => entry.courseId === courseId);
    const eligible = rows.some((entry) => entry.eligible) ? (row?.eligible ?? false) : book.coins(exam) > 0;
    if (!row) {
      const created = await tx.studyExamRecall.create({
        data: { userId: exam.userId, examId: exam.id, courseId, date: exam.date, period: examPeriod(exam.date), questions, eligible, nextAttemptAt },
        select: { id: true },
      });
      return created.id;
    }
    await tx.studyExamRecall.update({
      where: { id: row.id },
      data: {
        questions: [...new Set([...texts(row.questions), ...questions])],
        revision: { increment: 1 },
        nextAttemptAt,
        attempts: 0,
        eligible,
      },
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
  await settle(row.id, row.userId, row.revision, questions.length, answer!.exam.id);
  return "sent";
}

/** Ze staan bij Burgieclan: hier weg, en een keer de bakstenen. */
async function settle(id: string, userId: string, revision: number, count: number, burgieclanId: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockProfile(tx, userId);
    // Kwam er intussen iets bij, dan blijft de rij klaarstaan voor de volgende bezorging.
    await tx.studyExamRecall.updateMany({
      where: { id, revision, nextAttemptAt: { not: null } },
      data: { questions: [], nextAttemptAt: null, attempts: 0, delivered: { increment: count }, burgieclanId },
    });
    await tx.studyExamRecall.updateMany({ where: { id, delivered: 0 }, data: { delivered: count, burgieclanId } });
    const { count: paid } = await tx.studyExamRecall.updateMany({ where: { id, eligible: true, coins: 0 }, data: { coins: STUDY_EXAM_RECALL_COINS } });
    if (paid === 1) await tx.studyProfile.update({ where: { userId }, data: { coins: { increment: STUDY_EXAM_RECALL_COINS } } });
  });
}

/** Het lukt niet meer. De vragen blijven hier, Home zegt het (`refused`), en het examen telt niet mee. */
async function giveUp(id: string): Promise<void> {
  await prisma.studyExamRecall.updateMany({ where: { id }, data: { nextAttemptAt: null } });
  await prisma.studyExamRecall.updateMany({ where: { id, coins: 0 }, data: { eligible: false } });
}

/** De worker, elke minuut: wat nog onderweg is, opnieuw proberen. Ook als IT het intussen uitzette. */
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
      await giveUp(row.id);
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
      await giveUp(row.id);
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

/** De melding, een uur na het einde (`pushAt`). Wie toen al instuurde of niets meer wist, krijgt ze niet. */
export async function sendExamRecallPush(now: Date = new Date()): Promise<NotificationRun> {
  const run = { users: 0, devices: 0 };
  if (!(await examRecallAvailable())) return run;
  const today = brusselsYMD(now);
  const exams = await prisma.studyExam.findMany({
    where: { recallPushedAt: null, recallSkippedAt: null, date: { in: [-2, -1, 0].map((days) => ymdKey(shiftYMD(today, days))) } },
    select: examSelect,
  });
  for (const exam of exams) {
    const at = pushAt(exam).getTime();
    if (at > now.getTime() || at < now.getTime() - PUSH_WINDOW_MS) continue;
    const { count } = await prisma.studyExam.updateMany({
      where: { id: exam.id, recallPushedAt: null },
      data: { recallPushedAt: now },
    });
    if (count === 0) continue;
    if ((await ledger(prisma, exam.userId, [exam.date])).rowsOf(exam).length > 0) continue;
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
