import "server-only";

import { prisma } from "@vtk/db";

import type {
  AppBoardRow,
  AppLocale,
  AppQuiz,
  AppQuizAnswer,
  AppQuizAnswerResult,
  AppQuizSummary,
} from "@/lib/app-api/contract";

import { correctPosition, optionOrder, questionsFor, QUIZ_SIZE, spelDate } from "./daily";
import { SpelError, spelFriends, type SpelFriend } from "./friends";
import { vraagById, type Vraag } from "./vragen";
import { topicName } from "./topics";

/**
 * De dagelijkse quiz: tien vragen, voor iedereen dezelfde, en één poging per dag.
 *
 * **De server houdt het antwoord bij zich.** De app krijgt de vragen zonder te
 * weten welke mogelijkheid juist is, stuurt per vraag een keuze en hoort pas dan
 * wat juist was. Een antwoord geven kan maar één keer. Zo kan niemand een score
 * opgeven, en ook niet "even kijken" en opnieuw beginnen.
 *
 * Wie even veel juist heeft, wordt gerangschikt op hoelang hij erover deed, van
 * de start tot het laatste antwoord, op de klok van de server.
 */

/** Zoveel seconden toont de app per vraag. De server rekent er niet mee. */
export const QUIZ_SECONDS_PER_QUESTION = 20;
/** Na zoveel tijd sluit een begonnen quiz; wat dan open staat, telt als fout. */
export const QUIZ_OPEN_MS = 60 * 60 * 1000;

/** Nog niet beantwoord. `-1` is "de tijd was op", dat telt als een antwoord. */
const UNANSWERED = -2;

type AttemptRow = {
  userId: string;
  date: string;
  questionIds: string[];
  answers: number[];
  correct: number;
  startedAt: Date;
  finishedAt: Date | null;
};

function vraag(id: string): Vraag {
  const found = vraagById(id);
  // Een vraag wordt nooit verwijderd (zie quizvragen.ts); gebeurt het toch, dan
  // is dat een fout om te zien en geen lege vraag om op te antwoorden.
  if (!found) throw new Error(`Onbekende quizvraag ${id}`);
  return found;
}

/** Hoelang iemand over de quiz deed; `null` zolang hij niet klaar is. */
export function quizSeconds(attempt: Pick<AttemptRow, "startedAt" | "finishedAt">): number | null {
  if (!attempt.finishedAt) return null;
  return Math.max(0, Math.round((attempt.finishedAt.getTime() - attempt.startedAt.getTime()) / 1000));
}

function isClosed(attempt: AttemptRow, now: Date): boolean {
  return !attempt.finishedAt && now.getTime() - attempt.startedAt.getTime() > QUIZ_OPEN_MS;
}

/** Beste eerst: meer juist, dan sneller, dan op naam. */
export function rankQuiz(rows: AppBoardRow[]): AppBoardRow[] {
  return [...rows].sort(
    (a, b) =>
      b.score - a.score ||
      (a.seconds ?? Number.MAX_SAFE_INTEGER) - (b.seconds ?? Number.MAX_SAFE_INTEGER) ||
      a.name.localeCompare(b.name, "nl"),
  );
}

function answerFor(attempt: AttemptRow, index: number, locale: AppLocale): AppQuizAnswer | null {
  const choice = attempt.answers[index];
  if (choice === undefined || choice === UNANSWERED) return null;
  const id = attempt.questionIds[index];
  const answer = correctPosition(attempt.date, id);
  return {
    choice,
    correct: choice === answer,
    answer,
    explanation: vraag(id).why?.[locale] ?? null,
  };
}

/** Een quiz die te lang openstond, sluiten: wat open stond, telt als fout. */
async function closeIfStale(attempt: AttemptRow, now: Date): Promise<AttemptRow> {
  if (!isClosed(attempt, now)) return attempt;
  const answers = attempt.answers.map((choice) => (choice === UNANSWERED ? -1 : choice));
  const finishedAt = new Date(attempt.startedAt.getTime() + QUIZ_OPEN_MS);
  await prisma.spelQuizAttempt.updateMany({
    where: { userId: attempt.userId, date: attempt.date, finishedAt: null },
    data: { answers, finishedAt },
  });
  return { ...attempt, answers, finishedAt };
}

async function boardFor(userId: string, date: string, friends: SpelFriend[]): Promise<AppBoardRow[]> {
  const names = new Map(friends.map((friend) => [friend.userId, friend]));
  const rows = await prisma.spelQuizAttempt.findMany({
    where: { date, userId: { in: [userId, ...names.keys()] }, finishedAt: { not: null } },
    select: { userId: true, correct: true, startedAt: true, finishedAt: true },
  });
  return rankQuiz(
    rows.map((row) => {
      const friend = names.get(row.userId);
      return {
        friendId: friend?.friendId ?? null,
        name: friend?.name ?? "",
        me: row.userId === userId,
        score: row.correct,
        seconds: quizSeconds(row),
      };
    }),
  );
}

function summary(attempt: AttemptRow | null, date: string, board: AppBoardRow[]): AppQuizSummary {
  return {
    date,
    questionCount: attempt?.questionIds.length ?? QUIZ_SIZE,
    mine: attempt
      ? {
          answered: attempt.answers.filter((choice) => choice !== UNANSWERED).length,
          correct: attempt.correct,
          finished: Boolean(attempt.finishedAt),
          seconds: quizSeconds(attempt),
        }
      : null,
    board,
  };
}

function quizPayload(attempt: AttemptRow | null, date: string, board: AppBoardRow[], locale: AppLocale): AppQuiz {
  return {
    ...summary(attempt, date, board),
    secondsPerQuestion: QUIZ_SECONDS_PER_QUESTION,
    questions: attempt
      ? attempt.questionIds.map((id, index) => {
          const found = vraag(id);
          const texts = found[locale];
          return {
            index,
            topic: topicName(found.topic, locale),
            question: texts[0],
            options: optionOrder(attempt.date, id).map((original) => texts[original + 1]),
          };
        })
      : null,
    answers: attempt ? attempt.questionIds.map((_, index) => answerFor(attempt, index, locale)) : [],
  };
}

async function findAttempt(userId: string, date: string, now: Date): Promise<AttemptRow | null> {
  const row = await prisma.spelQuizAttempt.findUnique({ where: { userId_date: { userId, date } } });
  return row ? closeIfStale(row, now) : null;
}

/** Voor het overzicht: hoe jij en je vrienden het vandaag deden. */
export async function quizSummary(userId: string, friends: SpelFriend[], now = new Date()): Promise<AppQuizSummary> {
  const date = spelDate(now);
  const attempt = await findAttempt(userId, date, now);
  return summary(attempt, date, await boardFor(userId, date, friends));
}

/** `GET /spel/quiz`: de stand, en de vragen als je al begon. */
export async function getQuiz(userId: string, locale: AppLocale, now = new Date()): Promise<AppQuiz> {
  const date = spelDate(now);
  const [attempt, friends] = await Promise.all([findAttempt(userId, date, now), spelFriends(userId)]);
  return quizPayload(attempt, date, await boardFor(userId, date, friends), locale);
}

/** `POST /spel/quiz`: beginnen. Twee keer beginnen geeft dezelfde quiz terug. */
export async function startQuiz(userId: string, locale: AppLocale, now = new Date()): Promise<AppQuiz> {
  const date = spelDate(now);
  // Wie vandaag al begon, bepaalt de quiz van vandaag. Verandert de keuze van de
  // vragen (een nieuwe versie van de site midden op de dag), dan blijft iedereen
  // toch dezelfde tien vergelijken.
  const earlier = await prisma.spelQuizAttempt.findFirst({
    where: { date },
    orderBy: { startedAt: "asc" },
    select: { questionIds: true },
  });
  const questionIds = earlier?.questionIds.length ? earlier.questionIds : questionsFor(date).map((found) => found.id);
  const row = await prisma.spelQuizAttempt.upsert({
    where: { userId_date: { userId, date } },
    create: { userId, date, questionIds, answers: questionIds.map(() => UNANSWERED), startedAt: now },
    update: {},
  });
  const attempt = await closeIfStale(row, now);
  return quizPayload(attempt, date, await boardFor(userId, date, await spelFriends(userId)), locale);
}

/**
 * `POST /spel/quiz/antwoord`. `date` is de dag van de quiz waarmee je begon: wie
 * om 23.58 u begint, mag na middernacht nog afmaken.
 */
export async function answerQuiz(
  userId: string,
  locale: AppLocale,
  input: { date: string; index: number; choice: number },
  now = new Date(),
): Promise<AppQuizAnswerResult> {
  const found = await prisma.spelQuizAttempt.findUnique({
    where: { userId_date: { userId, date: input.date } },
  });
  if (!found) throw new SpelError("QUIZ_NOT_STARTED");
  if (isClosed(found, now) || found.finishedAt) {
    await closeIfStale(found, now);
    throw new SpelError("QUIZ_CLOSED");
  }
  if (input.index >= found.questionIds.length) throw new SpelError("QUIZ_NOT_STARTED");
  if (found.answers[input.index] !== UNANSWERED) throw new SpelError("ALREADY_ANSWERED");

  const id = found.questionIds[input.index];
  const correct = input.choice === correctPosition(found.date, id);
  const answers = found.answers.map((choice, index) => (index === input.index ? input.choice : choice));
  const done = answers.every((choice) => choice !== UNANSWERED);

  // Enkel als er intussen niets veranderde: twee keer tegelijk antwoorden op
  // dezelfde vraag telt maar één keer.
  const { count } = await prisma.spelQuizAttempt.updateMany({
    where: { userId, date: found.date, answers: { equals: found.answers }, finishedAt: null },
    data: {
      answers,
      correct: found.correct + (correct ? 1 : 0),
      finishedAt: done ? now : null,
    },
  });
  if (count === 0) throw new SpelError("ALREADY_ANSWERED");

  const attempt: AttemptRow = {
    ...found,
    answers,
    correct: found.correct + (correct ? 1 : 0),
    finishedAt: done ? now : null,
  };
  const board = await boardFor(userId, found.date, await spelFriends(userId));
  const answer = answerFor(attempt, input.index, locale) as AppQuizAnswer;
  return { ...answer, index: input.index, quiz: quizPayload(attempt, found.date, board, locale) };
}
