import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@vtk/db";
import {
  STUDY_EXAM_RECALL_COINS as COINS,
  STUDY_EXAM_RECALL_PER_DAY,
  STUDY_EXAM_RECALL_REWARDS,
  type AppPlanningExam,
} from "@/lib/app-api/contract";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/session", () => ({
  requireMember: async () => ({ user: { id: session.userId } }),
  requireSession: async () => ({ user: { id: session.userId } }),
}));
vi.mock("@/lib/app-api/push", () => ({
  sendPushToUsers: vi.fn(async (ids: string[]) => ({ sent: ids.length, removed: 0, failed: 0 })),
}));

/** Burgieclan, met net dat ene dat telt: een tekst staat er een keer. */
const burgieclan = vi.hoisted(() => ({
  configured: true,
  /** Wat er in de plaats van een antwoord gebeurt. */
  fail: null as null | (() => never),
  /** Een poort die een aanvraag ophoudt tot de test hem opent. */
  gate: null as null | Promise<void>,
  stored: [] as string[],
  calls: [] as { userId: string; method: string; path: string; body: unknown }[],
}));
vi.mock("@/lib/burgieclan/client", async (original) => {
  const real = await original<typeof import("@/lib/burgieclan/client")>();
  return {
    ...real,
    burgieclanConfig: () =>
      burgieclan.configured ? { apiUrl: "http://bc.test", siteUrl: "http://bc.test", secret: "x".repeat(32), clientId: null } : null,
    burgieclanRequest: async (_config: unknown, userId: string, method: string, path: string, body?: { questions: string[] }) => {
      burgieclan.calls.push({ userId, method, path, body });
      if (burgieclan.gate) await burgieclan.gate;
      if (burgieclan.fail) burgieclan.fail();
      if (method === "GET") {
        return { exam: burgieclan.stored.length ? { id: 7 } : null, questions: [...burgieclan.stored], total: burgieclan.stored.length };
      }
      const fresh = body!.questions.filter((text) => !burgieclan.stored.includes(text));
      burgieclan.stored.push(...fresh);
      return { exam: { id: 7 }, added: fresh.length, known: body!.questions.length - fresh.length };
    },
  };
});

const { sendPushToUsers } = await import("@/lib/app-api/push");
const { BurgieclanError, BurgieclanUnreachableError } = await import("@/lib/burgieclan/client");
const { mirrorExams, examsSoon } = await import("@/lib/app-api/studyExams");
const { setNotificationPreference } = await import("@/lib/app-api/notificationPrefs");
const { examRecall, examRecallsFor, retryExamRecalls, sendExamRecall, sendExamRecallPush, skipExamRecall } = await import(
  "@/lib/app-api/studyExamRecall"
);
const { STUDY_EXAM_RECALL_SETTING, switchExamRecall } = await import("@/lib/app-api/studyExamRecallSwitch");
const { GET: getSettings } = await import("@/app/api/app/v1/mijn/meldingen/route");

/** "Wat vroegen ze?" tegen een echte databank, met Burgieclan nagespeeld. */
describe("wat vroegen ze", () => {
  const tag = randomUUID().slice(0, 8);
  const users: string[] = [];
  let ann = "";
  let bob = "";
  /** Maandag 11 januari 2027 in Brussel. */
  const at = (hhmm: string, day = "2027-01-11") => new Date(`${day}T${hhmm}:00+01:00`);
  const exam = (id: string, extra: Partial<AppPlanningExam> = {}): AppPlanningExam => ({
    id: `${tag}-${id}`,
    subject: "course:12",
    subjectLabel: "Mechanica",
    date: "2027-01-11",
    time: "09:00",
    duration: 180,
    ...extra,
  });
  const Q1 = "Leid de bewegingsvergelijking van een slinger af";
  const Q2 = "Bewijs dat $\\sum F = m a$ geldt";

  /** Zet een examen in de planning, al sinds `planned`. */
  async function plan(userId: string, exams: AppPlanningExam[], planned = at("08:00", "2027-01-02")): Promise<string[]> {
    await mirrorExams(userId, exams);
    await prisma.studyExam.updateMany({ where: { userId }, data: { plannedAt: planned } });
    const rows = await prisma.studyExam.findMany({ where: { userId } });
    return exams.map((entry) => rows.find((row) => row.externalId === entry.id)!.id);
  }
  const balance = async (userId: string) => (await prisma.studyProfile.findUnique({ where: { userId } }))?.coins ?? 0;

  beforeAll(async () => {
    for (const name of ["Ann Aerts", "Bob Bral"]) {
      const user = await prisma.user.create({ data: { name, email: `${name[0]}-${tag}@example.test` }, select: { id: true } });
      users.push(user.id);
    }
    [ann, bob] = users;
  });
  beforeEach(async () => {
    await switchExamRecall(true);
    vi.mocked(sendPushToUsers).mockClear();
    Object.assign(burgieclan, { configured: true, fail: null, gate: null, stored: [], calls: [] });
    const where = { userId: { in: users } };
    await prisma.studyExamRecall.deleteMany({ where });
    await prisma.studyExam.deleteMany({ where });
    await prisma.studyProfile.deleteMany({ where });
    await prisma.appNotificationPreference.deleteMany({ where });
  });
  afterAll(async () => {
    await prisma.setting.deleteMany({ where: { key: STUDY_EXAM_RECALL_SETTING } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("staat uit tot IT het aanzet, en dan werkt het meteen", async () => {
    const [id] = await plan(ann, [exam("a")]);
    session.userId = ann;
    const topics = async () =>
      ((await (await getSettings(new Request("http://x/api/app/v1/mijn/meldingen"))).json()) as { topics: { topic: string }[] }).topics.map(
        (entry) => entry.topic,
      );

    // Nooit aangeraakt, uitgezet, of iets dat geen `true` is: alle drie uit.
    await prisma.setting.deleteMany({ where: { key: STUDY_EXAM_RECALL_SETTING } });
    for (const value of [null, { on: false }, { on: "true" }, "on"]) {
      if (value !== null) {
        await prisma.setting.upsert({ where: { key: STUDY_EXAM_RECALL_SETTING }, create: { key: STUDY_EXAM_RECALL_SETTING, value }, update: { value } });
      }
      expect(await examRecallsFor(ann, at("13:30"))).toEqual([]);
      expect((await examsSoon(new Request("http://x"), ann, "nl", at("13:30"))).recall ?? []).toEqual([]);
      expect(await sendExamRecallPush(at("13:01"))).toEqual({ users: 0, devices: 0 });
      await expect(examRecall(ann, id, "nl", null, at("13:30"))).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:30"))).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await topics()).not.toContain("study.recall");
    }
    expect(burgieclan.calls).toEqual([]);
    expect(await balance(ann)).toBe(0);

    await switchExamRecall(true);
    expect(await examRecallsFor(ann, at("13:30"))).toMatchObject([{ id, coins: COINS }]);
    expect(await topics()).toContain("study.recall");
    await sendExamRecallPush(at("13:01"));
    expect(sendPushToUsers).toHaveBeenCalledTimes(1);
  });

  it("brengt na het uitzetten nog weg wat al ingestuurd was", async () => {
    const [id] = await plan(ann, [exam("a")]);
    burgieclan.fail = () => {
      throw new BurgieclanUnreachableError("weg");
    };
    expect((await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:30"))).state).toBe("waiting");

    await switchExamRecall(false);
    burgieclan.fail = null;
    expect(await retryExamRecalls(at("13:40"))).toEqual({ sent: 1, waiting: 0 });
    expect(burgieclan.stored).toEqual([Q1]);
    expect(await balance(ann)).toBe(COINS);
  });

  it("vraagt het een uur na het einde, een keer, en enkel aan wie dat wil", async () => {
    const [id] = await plan(ann, [exam("a")]);
    await plan(bob, [exam("b")]);
    await setNotificationPreference(bob, "study.recall", false);

    await sendExamRecallPush(at("12:59"));
    expect(sendPushToUsers).not.toHaveBeenCalled();
    expect(await examRecallsFor(ann, at("12:59"))).toEqual([]);

    // Twee workers tegelijk: een bericht.
    await Promise.all([sendExamRecallPush(at("13:00")), sendExamRecallPush(at("13:00"))]);
    await sendExamRecallPush(at("13:01"));
    expect(sendPushToUsers).toHaveBeenCalledTimes(1);
    const [ids, message] = vi.mocked(sendPushToUsers).mock.calls[0] as [string[], (locale: "nl" | "en") => unknown];
    expect(ids).toEqual([ann]);
    expect(message("nl")).toEqual({ title: "Wat vroegen ze?", body: "Welke vragen van Mechanica weet je nog?", path: `/examenvragen/${id}` });
    expect(message("en")).toMatchObject({ title: "What did they ask?" });
    expect(await examRecallsFor(ann, at("13:00"))).toEqual([
      { id, subject: "Mechanica", date: "2027-01-11", time: "09:00", coins: COINS },
    ]);
  });

  it("houdt rekening met de duur, en zonder uur met de avond", async () => {
    await plan(ann, [exam("kort", { duration: 60, subject: "course:1" }), exam("zonder", { time: null, subject: "course:2" })]);
    expect((await examRecallsFor(ann, at("11:00"))).length).toBe(1);
    expect((await examRecallsFor(ann, at("18:59"))).length).toBe(1);
    expect((await examRecallsFor(ann, at("19:00"))).length).toBe(2);
    // Een laat examen: de vraag komt na middernacht op Home, de melding de ochtend erna.
    await plan(bob, [exam("laat", { time: "19:30", duration: 240 })]);
    await sendExamRecallPush(at("00:30", "2027-01-12"));
    await sendExamRecallPush(at("07:59", "2027-01-12"));
    expect(vi.mocked(sendPushToUsers).mock.calls.map(([ids]) => ids)).not.toContainEqual([bob]);
    expect((await examRecallsFor(bob, at("00:30", "2027-01-12"))).length).toBe(1);
    await sendExamRecallPush(at("08:00", "2027-01-12"));
    expect(vi.mocked(sendPushToUsers).mock.calls.map(([ids]) => ids)).toContainEqual([bob]);
  });

  it("zet ze op Burgieclan en geeft een keer bakstenen, ook bij twee tikken tegelijk", async () => {
    const [id] = await plan(ann, [exam("a")]);
    const input = { questions: [Q1, "", Q2, `  ${Q1.toUpperCase()} `] };
    const results = await Promise.all([1, 2, 3].map(() => sendExamRecall(ann, id, input, "nl", at("13:00"))));
    for (const result of results) {
      expect(result).toEqual({ state: "sent", count: 2, coins: COINS, coming: 0, balance: COINS, url: "http://bc.test/nl/course/12/exams/7" });
    }
    expect(burgieclan.stored).toEqual([Q1, Q2]);
    expect(await balance(ann)).toBe(COINS);
    // De tekst staat hier niet meer, en de vraag komt niet terug.
    const row = await prisma.studyExamRecall.findFirstOrThrow({ where: { userId: ann } });
    expect(row).toMatchObject({ questions: [], nextAttemptAt: null, burgieclanId: 7, coins: COINS });
    expect(await examRecallsFor(ann, at("14:00"))).toEqual([]);
    await sendExamRecallPush(at("13:30"));
    expect(sendPushToUsers).not.toHaveBeenCalled();
    // Later nog eentje: dat mag, zonder nieuwe bakstenen.
    const more = await sendExamRecall(ann, id, { questions: ["Wat is het massamiddelpunt?"] }, "nl", at("15:00"));
    expect(more).toMatchObject({ state: "sent", count: 1, coins: COINS, balance: COINS });
    expect(burgieclan.stored).toHaveLength(3);
    expect(await examRecall(ann, id, "nl", null, at("15:00"))).toMatchObject({ state: "sent", earned: COINS, exam: { coins: 0 } });
  });

  it("twee studenten van hetzelfde examen zien elkaars vragen en krijgen elk hun bakstenen", async () => {
    const [a] = await plan(ann, [exam("a")]);
    const [b] = await plan(bob, [exam("b")]);
    await Promise.all([
      sendExamRecall(ann, a, { questions: [Q1] }, "nl", at("13:00")),
      sendExamRecall(bob, b, { questions: [Q1, Q2] }, "nl", at("13:00")),
    ]);
    expect([...burgieclan.stored].sort()).toEqual([Q1, Q2].sort());
    expect([await balance(ann), await balance(bob)]).toEqual([COINS, COINS]);
    expect((await examRecall(ann, a, "nl", null, at("13:05"))).others).toEqual({ questions: burgieclan.stored, total: 2 });
    // Andermans examen bestaat niet voor jou.
    await expect(examRecall(ann, b, "nl", null, at("13:00"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(sendExamRecall(ann, b, { questions: [Q1] }, "nl", at("13:00"))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("houdt de vragen bij als Burgieclan weg is, en geeft de bakstenen pas als ze er staan", async () => {
    const [id] = await plan(ann, [exam("a")]);
    burgieclan.fail = () => {
      throw new BurgieclanUnreachableError(new Error("ECONNREFUSED"));
    };
    expect(await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"))).toEqual({
      state: "waiting", count: 1, coins: 0, coming: COINS, balance: 0, url: null,
    });
    // Intussen nog een vraag erbij: ze gaan samen.
    await sendExamRecall(ann, id, { questions: [Q2] }, "nl", at("13:00"));
    expect(await examRecall(ann, id, "nl", null, at("13:00"))).toMatchObject({ state: "waiting", earned: 0, others: null });
    expect(await examRecallsFor(ann, at("13:00"))).toEqual([]);

    expect(await retryExamRecalls(at("13:00"))).toEqual({ sent: 0, waiting: 0 });
    expect(await retryExamRecalls(at("13:01"))).toEqual({ sent: 0, waiting: 1 });
    expect(await retryExamRecalls(at("13:02"))).toEqual({ sent: 0, waiting: 0 });
    burgieclan.fail = () => {
      throw new BurgieclanError(503, "Exam reconstructions are switched off.");
    };
    expect(await retryExamRecalls(at("13:03"))).toEqual({ sent: 0, waiting: 1 });
    burgieclan.fail = null;
    const runs = await Promise.all([retryExamRecalls(at("13:30")), retryExamRecalls(at("13:30"))]);
    expect(runs.reduce((sum, run) => sum + run.sent, 0)).toBe(1);
    expect(burgieclan.stored).toEqual([Q1, Q2]);
    expect(await balance(ann)).toBe(COINS);
    expect(await examRecall(ann, id, "nl", null, at("13:31"))).toMatchObject({ state: "sent", earned: COINS });
  });

  it("verliest geen vraag die binnenkomt terwijl de vorige onderweg is", async () => {
    const [id] = await plan(ann, [exam("a")]);
    let open = () => {};
    burgieclan.gate = new Promise((resolve) => (open = resolve));
    const first = sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"));
    await vi.waitFor(() => expect(burgieclan.calls.length).toBe(1));
    const second = sendExamRecall(ann, id, { questions: [Q2] }, "nl", at("13:00"));
    await vi.waitFor(() => expect(burgieclan.calls.length).toBe(2));
    burgieclan.gate = null;
    open();
    await Promise.all([first, second]);
    await retryExamRecalls(at("14:00"));
    expect(burgieclan.stored).toEqual([Q1, Q2]);
    expect(await balance(ann)).toBe(COINS);
    expect((await prisma.studyExamRecall.findFirstOrThrow({ where: { userId: ann } })).questions).toEqual([]);
  });

  it("zegt het meteen als het nooit zal lukken, en vergeet de rij", async () => {
    const [id] = await plan(ann, [exam("a")]);
    for (const [status, code] of [[409, "LOCKED"], [404, "NO_COURSE"]] as const) {
      burgieclan.fail = () => {
        throw new BurgieclanError(status, null);
      };
      await expect(sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"))).rejects.toMatchObject({ code });
    }
    expect(await prisma.studyExamRecall.count({ where: { userId: ann } })).toBe(0);
    expect((await examRecallsFor(ann, at("13:00"))).length).toBe(1);
  });

  it("aanvaardt geen onzin, geen lopend en geen oud examen", async () => {
    const [id] = await plan(ann, [exam("a")]);
    for (const questions of [[""], ["test"], ["aaaa aaaa aaaa"], ["weet niet"], ["ik weet niets meer"], [Q1, "??"]]) {
      await expect(sendExamRecall(ann, id, { questions }, "nl", at("13:00"))).rejects.toMatchObject({ code: "NO_QUESTION" });
    }
    // Te lang wordt gezegd en niet stil afgekapt.
    await expect(sendExamRecall(ann, id, { questions: [`${Q1} ${"x".repeat(2000)}`] }, "nl", at("13:00"))).rejects.toMatchObject({ code: "TOO_LONG" });
    expect(burgieclan.stored).toEqual([]);
    await expect(sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("11:59"))).rejects.toMatchObject({ code: "EARLY" });
    expect(await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("12:00"))).toMatchObject({ state: "sent" });
    const [old] = await plan(bob, [exam("b")]);
    expect((await examRecallsFor(bob, at("12:00", "2027-01-18"))).length).toBe(1);
    expect(await examRecallsFor(bob, at("12:00", "2027-01-19"))).toEqual([]);
    await expect(sendExamRecall(bob, old, { questions: [Q1] }, "nl", at("12:00", "2027-01-19"))).rejects.toMatchObject({ code: "CLOSED" });
  });

  it("geeft niets voor een examen dat pas na afloop in de planning kwam, maar neemt de vraag wel", async () => {
    const [id] = await plan(ann, [exam("a")], at("12:30"));
    expect((await examRecallsFor(ann, at("13:00")))[0].coins).toBe(0);
    expect(await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"))).toMatchObject({ state: "sent", coins: 0, balance: 0 });
    expect(burgieclan.stored).toEqual([Q1]);
  });

  it("verplaatst een examen het moment, dan telt het vanaf nu", async () => {
    const [id] = await plan(ann, [exam("a", { date: "2027-01-20" })], at("08:00", "2026-12-01"));
    await mirrorExams(ann, [exam("a", { date: "2027-01-20", time: "14:00" })]);
    expect((await prisma.studyExam.findUniqueOrThrow({ where: { id } })).plannedAt).toEqual(at("08:00", "2026-12-01"));
    await mirrorExams(ann, [exam("a", { date: "2026-12-01" })]);
    const moved = await prisma.studyExam.findUniqueOrThrow({ where: { id } });
    expect(moved.plannedAt.getTime()).toBeGreaterThan(at("08:00", "2026-12-01").getTime());
  });

  it("beloont hoogstens twee examens per dag en tien per periode, ook als ze tegelijk komen, en belooft niet meer", async () => {
    // Zes dagen na elkaar, drie examens per dag.
    const days = Array.from({ length: 6 }, (_, i) => `2027-01-${11 + i}`);
    const ids = await plan(ann, days.flatMap((date) => [1, 2, 3].map((n) => exam(`${date}-${n}`, { date, subject: `course:${n}` }))));
    const now = at("13:00", "2027-01-16");
    const asks = await examRecallsFor(ann, now);
    expect(asks).toHaveLength(18);
    expect(asks.filter((ask) => ask.coins > 0)).toHaveLength(STUDY_EXAM_RECALL_REWARDS);
    for (const date of days) expect(asks.filter((ask) => ask.date === date && ask.coins > 0).length).toBeLessThanOrEqual(STUDY_EXAM_RECALL_PER_DAY);
    for (const day of days) {
      const today = ids.slice(days.indexOf(day) * 3, days.indexOf(day) * 3 + 3);
      await Promise.all(today.map((id) => sendExamRecall(ann, id, { questions: [Q1] }, "nl", now)));
    }
    expect(await balance(ann)).toBe(STUDY_EXAM_RECALL_REWARDS * COINS);
    expect(await prisma.studyExamRecall.count({ where: { userId: ann, delivered: { gt: 0 } } })).toBe(ids.length);
    expect(await prisma.studyExamRecall.count({ where: { userId: ann, date: days[0], coins: { gt: 0 } } })).toBe(STUDY_EXAM_RECALL_PER_DAY);
  });

  it("beloont geen examen dat na het begin in de planning kwam of te kort duurde", async () => {
    const minute = Array.from({ length: 12 }, (_, i) => exam(`m${i}`, { duration: 1, time: "09:00", subject: `course:${i + 1}` }));
    const ids = await plan(ann, minute);
    expect((await examRecallsFor(ann, at("13:00"))).map((ask) => ask.coins)).toEqual(Array(12).fill(0));
    for (const id of ids) expect(await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"))).toMatchObject({ state: "sent", coins: 0, coming: 0 });
    expect(await balance(ann)).toBe(0);

    for (const [extra, planned, coins] of [
      [{ duration: 29 }, at("08:00"), 0],
      [{ duration: 30 }, at("08:59"), COINS],
      [{ duration: 30 }, at("09:00"), 0],
      [{ duration: null }, at("08:59"), COINS],
      // Zonder uur weten we niet wanneer het begon: dan moet het er de dag voordien al staan.
      [{ time: null, duration: null }, at("00:01"), 0],
      [{ time: null, duration: null }, at("23:59", "2027-01-10"), COINS],
    ] as const) {
      await prisma.studyExamRecall.deleteMany({ where: { userId: bob } });
      const [id] = await plan(bob, [exam("b", extra)], planned);
      expect((await examRecall(bob, id, "nl", null, at("20:00"))).exam.coins, JSON.stringify(extra)).toBe(coins);
      expect((await sendExamRecall(bob, id, { questions: [Q1] }, "nl", at("20:00"))).coins, JSON.stringify(extra)).toBe(coins);
    }
  });

  it("geeft twee examens van hetzelfde vak op een dag elk hun regel, melding en beloning", async () => {
    const [theory, exercises] = await plan(ann, [exam("theorie", { duration: 60 }), exam("oefeningen", { time: "10:30", duration: 60 })]);
    await sendExamRecallPush(at("11:00"));
    await sendExamRecall(ann, theory, { questions: [Q1] }, "nl", at("11:05"));
    await sendExamRecallPush(at("12:30"));
    expect(vi.mocked(sendPushToUsers)).toHaveBeenCalledTimes(2);
    expect((await examRecallsFor(ann, at("12:30"))).map((ask) => [ask.id, ask.coins])).toEqual([[exercises, COINS]]);
    expect(await examRecall(ann, exercises, "nl", null, at("12:30"))).toMatchObject({ state: "open", earned: 0 });
    expect(await sendExamRecall(ann, exercises, { questions: [Q2] }, "nl", at("12:30"))).toMatchObject({ coins: COINS, balance: 2 * COINS });
    expect(await examRecallsFor(ann, at("12:30"))).toEqual([]);
    // Allebei wissen en terugzetten: geen nieuwe vraag en geen nieuwe bakstenen.
    await mirrorExams(ann, []);
    const again = await plan(ann, [exam("t2", { duration: 60 }), exam("o2", { time: "10:30", duration: 60 })]);
    expect(await examRecallsFor(ann, at("13:00"))).toEqual([]);
    for (const id of again) await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"));
    expect(await balance(ann)).toBe(2 * COINS);
  });

  it("behandelt een examen dat na het insturen verhuist als een nieuw examen", async () => {
    const [id] = await plan(ann, [exam("a")]);
    await sendExamRecallPush(at("13:00"));
    await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:05"));
    await skipExamRecall(ann, id);
    // De herkansing op dezelfde regel: tot dan "nog bezig", daarna melding, regel, scherm en beloning.
    const later = "2027-02-01";
    await mirrorExams(ann, [exam("a", { date: later })]);
    expect(await examRecall(ann, id, "nl", null, at("13:10"))).toMatchObject({ state: "early", earned: 0, exam: { coins: COINS } });
    await sendExamRecallPush(at("13:00", later));
    expect(sendPushToUsers).toHaveBeenCalledTimes(2);
    expect((await examRecallsFor(ann, at("13:00", later))).map((ask) => [ask.id, ask.coins])).toEqual([[id, COINS]]);
    expect(await examRecall(ann, id, "nl", null, at("13:00", later))).toMatchObject({ state: "open", earned: 0, exam: { coins: COINS } });
    expect(await sendExamRecall(ann, id, { questions: [Q2] }, "nl", at("13:00", later))).toMatchObject({ state: "sent", coins: COINS, balance: 2 * COINS });
    expect(await examRecallsFor(ann, at("13:30", later))).toEqual([]);
  });

  it("vraagt niets meer aan wie niets meer weet, zonder bakstenen", async () => {
    const [id] = await plan(ann, [exam("a")]);
    await expect(skipExamRecall(bob, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Langs de route, zoals de app en Burgieclan het doen.
    const { DELETE } = await import("@/app/api/app/v1/studeren/examens/vragen/[id]/route");
    const skip = async (userId: string) => {
      session.userId = userId;
      return (await DELETE(new Request(`https://vtk.test/api/app/v1/studeren/examens/vragen/${id}`, { method: "DELETE" }), { params: Promise.resolve({ id }) })).status;
    };
    expect([await skip(bob), await skip(ann)]).toEqual([404, 200]);
    await sendExamRecallPush(at("13:00"));
    expect(sendPushToUsers).not.toHaveBeenCalled();
    expect(await examRecallsFor(ann, at("13:00"))).toEqual([]);
    expect(await balance(ann)).toBe(0);
    // Toch nog iets gevonden: dat mag.
    expect(await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"))).toMatchObject({ state: "sent", coins: COINS });
  });

  it("laat wie vroeger klaar is beginnen als er geen duur bij staat, en stuurt de melding pas na het einde", async () => {
    const [open, timed] = await plan(ann, [exam("a", { duration: null }), exam("b", { duration: 180, subject: "course:13" })]);
    await expect(sendExamRecall(ann, open, { questions: [Q1] }, "nl", at("10:29"))).rejects.toMatchObject({ code: "EARLY" });
    expect(await examRecallsFor(ann, at("10:29"))).toEqual([]);
    expect((await examRecallsFor(ann, at("10:30"))).map((ask) => ask.id)).toEqual([open]);
    await sendExamRecallPush(at("12:59"));
    expect(sendPushToUsers).not.toHaveBeenCalled();
    expect(await sendExamRecall(ann, open, { questions: [Q1] }, "nl", at("10:30"))).toMatchObject({ state: "sent", coins: COINS });
    await expect(sendExamRecall(ann, timed, { questions: [Q1] }, "nl", at("10:30"))).rejects.toMatchObject({ code: "EARLY" });
  });

  it("bewaart geen NUL-teken en geen halve emoji, ook niet als Burgieclan weg is", async () => {
    const [id] = await plan(ann, [exam("a", { subjectLabel: "Mecha\u0000nica \ud83c" })]);
    expect((await examRecallsFor(ann, at("13:00")))[0].subject).toBe("Mechanica ");
    burgieclan.fail = () => {
      throw new BurgieclanUnreachableError(new Error("ECONNREFUSED"));
    };
    await sendExamRecall(ann, id, { questions: ["Wat is\u0000 entropie \ud83c?", "Leg uit \u{1F389}"] }, "nl", at("13:00"));
    expect((await prisma.studyExamRecall.findFirstOrThrow({ where: { userId: ann } })).questions).toEqual(["Wat is entropie ?", "Leg uit \u{1F389}"]);
  });

  it("zegt het op Home als het na het wachten niet meer kan, en geeft de plaats vrij voor een ander examen", async () => {
    const [a, b, c] = await plan(ann, ["a", "b", "c"].map((name, i) => exam(name, { subject: `course:${i + 1}` })));
    burgieclan.fail = () => {
      throw new BurgieclanUnreachableError(new Error("ECONNREFUSED"));
    };
    for (const id of [a, b]) expect((await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"))).coming).toBe(COINS);
    // Twee examens van die dag kregen de belofte; het derde krijgt ze niet.
    expect((await examRecallsFor(ann, at("13:00"))).map((ask) => [ask.id, ask.coins])).toEqual([[c, 0]]);
    burgieclan.fail = () => {
      throw new BurgieclanError(409, null);
    };
    await retryExamRecalls(at("13:10"));
    burgieclan.fail = null;
    const asks = await examRecallsFor(ann, at("13:10"));
    expect(asks.filter((ask) => ask.refused).map((ask) => [ask.id, ask.coins]).sort()).toEqual([[a, 0], [b, 0]].sort());
    expect(asks.find((ask) => ask.id === c)).toMatchObject({ coins: COINS });
    expect(await examRecall(ann, a, "nl", null, at("13:10"))).toMatchObject({ state: "refused", earned: 0, exam: { coins: 0 } });
    expect(await balance(ann)).toBe(0);
    // Een week later staat het er nog, tot je het wegtikt.
    expect((await examRecallsFor(ann, at("13:10", "2027-01-20"))).map((ask) => ask.refused)).toEqual([true, true]);
    for (const id of [a, b]) await skipExamRecall(ann, id);
    expect((await examRecallsFor(ann, at("13:10"))).map((ask) => ask.id)).toEqual([c]);
  });

  it("zegt het ook als Burgieclan veertien dagen onbereikbaar blijft", async () => {
    const [id] = await plan(ann, [exam("a")]);
    burgieclan.fail = () => {
      throw new BurgieclanUnreachableError(new Error("ECONNREFUSED"));
    };
    await sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"));
    await prisma.studyExamRecall.updateMany({ where: { userId: ann }, data: { createdAt: at("13:00") } });
    await retryExamRecalls(at("13:01", "2027-01-25"));
    expect(await examRecallsFor(ann, at("13:02", "2027-01-25"))).toMatchObject([{ id, refused: true, coins: 0 }]);
    expect(await retryExamRecalls(at("13:00", "2027-01-26"))).toEqual({ sent: 0, waiting: 0 });
  });

  it("laat je een vak kiezen bij een zelf ingetypte naam, en betaalt dat examen een keer", async () => {
    const [id] = await plan(ann, [exam("a", { subject: "name:Mechanica", subjectLabel: "Mechanica" })]);
    expect(await examRecall(ann, id, "nl", null, at("13:00"))).toMatchObject({ courseId: null, others: null, state: "open" });
    await expect(sendExamRecall(ann, id, { questions: [Q1] }, "nl", at("13:00"))).rejects.toMatchObject({ code: "NO_COURSE" });
    expect(await examRecall(ann, id, "nl", 44, at("13:00"))).toMatchObject({ courseId: 44 });
    await sendExamRecall(ann, id, { questions: [Q1], courseId: 44 }, "nl", at("13:00"));
    await sendExamRecall(ann, id, { questions: [Q1], courseId: 45 }, "nl", at("13:00"));
    expect(burgieclan.calls.filter((call) => call.method === "POST").map((call) => call.path)).toEqual([
      "/api/vtk_app/courses/44/exam-questions",
      "/api/vtk_app/courses/45/exam-questions",
    ]);
    expect(await balance(ann)).toBe(COINS);
    expect(await examRecallsFor(ann, at("13:00"))).toEqual([]);
  });

  it("zwijgt als Burgieclan niet gekoppeld is, en staat in het antwoord voor Home", async () => {
    const [id] = await plan(ann, [exam("a")]);
    const request = new Request("https://vtk.test/api/app/v1/studeren/examens");
    expect((await examsSoon(request, ann, "nl", at("13:00"))).recall).toEqual([
      { id, subject: "Mechanica", date: "2027-01-11", time: "09:00", coins: COINS },
    ]);
    burgieclan.configured = false;
    expect((await examsSoon(request, ann, "nl", at("13:00"))).recall).toEqual([]);
    await sendExamRecallPush(at("13:00"));
    expect(sendPushToUsers).not.toHaveBeenCalled();
  });
});
