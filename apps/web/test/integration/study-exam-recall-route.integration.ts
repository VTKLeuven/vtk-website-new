import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@vtk/db";
import { STUDY_EXAM_RECALL_COINS as COINS, type AppPlanningExam } from "@/lib/app-api/contract";

/** Wie er ingelogd is; leeg is niemand. */
const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/session", () => ({
  requireMember: async () => {
    if (!session.userId) throw new Error("UNAUTHENTICATED");
    return { user: { id: session.userId } };
  },
}));
vi.mock("@/lib/app-api/push", () => ({
  sendPushToUsers: vi.fn(async (ids: string[]) => ({ sent: ids.length, removed: 0, failed: 0 })),
}));

/** Burgieclan neemt alles aan en onthoudt wat het kreeg. */
const burgieclan = vi.hoisted(() => ({ received: [] as string[] }));
vi.mock("@/lib/burgieclan/client", async (original) => ({
  ...(await original<typeof import("@/lib/burgieclan/client")>()),
  burgieclanConfig: () => ({ apiUrl: "http://bc.test", siteUrl: "http://bc.test", secret: "x".repeat(32), clientId: null }),
  burgieclanRequest: async (_config: unknown, _userId: string, method: string, _path: string, body?: { questions: string[] }) => {
    if (method === "GET") return { exam: null, questions: [], total: 0 };
    burgieclan.received.push(...body!.questions);
    return { exam: { id: 7 }, added: body!.questions.length, known: 0 };
  },
}));

const { sendPushToUsers } = await import("@/lib/app-api/push");
const { mirrorExams } = await import("@/lib/app-api/studyExams");
const { examRecallsFor, sendExamRecall, sendExamRecallPush } = await import("@/lib/app-api/studyExamRecall");
const { GET, POST } = await import("@/app/api/app/v1/studeren/examens/vragen/[id]/route");
const { STUDY_EXAM_RECALL_SETTING, switchExamRecall } = await import("@/lib/app-api/studyExamRecallSwitch");

/** "Wat vroegen ze?" van buitenaf: de route zelf, en wie er bakstenen uit probeert te halen. */
describe("wat vroegen ze, van buitenaf", () => {
  const tag = randomUUID().slice(0, 8);
  const Q1 = "Leid de bewegingsvergelijking van een slinger af";
  const Q2 = "Bewijs de stelling van Steiner voor een schijf";
  const DAY = 86_400_000;
  let ann = "";
  let bob = "";

  const at = (hhmm: string, day = "2027-01-11", zone = "+01:00") => new Date(`${day}T${hhmm}:00${zone}`);
  const exam = (id: string, extra: Partial<AppPlanningExam> = {}): AppPlanningExam => ({
    id: `${tag}-${id}`,
    subject: "course:12",
    subjectLabel: "Mechanica",
    date: "2027-01-11",
    time: "09:00",
    duration: 180,
    ...extra,
  });
  /** Zet examens in de planning, al sinds `planned`, en geeft hun id in dezelfde volgorde. */
  async function plan(userId: string, exams: AppPlanningExam[], planned = at("08:00", "2027-01-02")): Promise<string[]> {
    await mirrorExams(userId, exams);
    await prisma.studyExam.updateMany({ where: { userId }, data: { plannedAt: planned } });
    const rows = await prisma.studyExam.findMany({ where: { userId } });
    return exams.map((entry) => rows.find((row) => row.externalId === entry.id)!.id);
  }
  const balance = async (userId: string) => (await prisma.studyProfile.findUnique({ where: { userId } }))?.coins ?? 0;
  const url = (id: string) => `https://vtk.test/api/app/v1/studeren/examens/vragen/${id}`;
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  async function post(id: string, body: unknown) {
    const response = await POST(
      new Request(url(id), { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }),
      params(id),
    );
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  }

  beforeAll(async () => {
    await switchExamRecall(true);
    const [a, b] = await Promise.all(
      ["Ann Aerts", "Bob Bral"].map((name) =>
        prisma.user.create({ data: { name, email: `${name[0]}-${tag}@example.test` }, select: { id: true } }),
      ),
    );
    [ann, bob] = [a.id, b.id];
  });
  beforeEach(async () => {
    session.userId = "";
    burgieclan.received = [];
    vi.mocked(sendPushToUsers).mockClear();
    const where = { userId: { in: [ann, bob] } };
    await prisma.studyExamRecall.deleteMany({ where });
    await prisma.studyExam.deleteMany({ where });
    await prisma.studyProfile.deleteMany({ where });
  });
  afterAll(async () => {
    await prisma.setting.deleteMany({ where: { key: STUDY_EXAM_RECALL_SETTING } });
    await prisma.user.deleteMany({ where: { id: { in: [ann, bob] } } });
  });

  it("laat niemand binnen zonder login, en niemand bij andermans examen", async () => {
    const [id] = await plan(ann, [exam("a")]);
    expect((await GET(new Request(url(id)), params(id))).status).toBe(401);
    expect(await post(id, { questions: [Q1] })).toMatchObject({ status: 401, body: { error: "UNAUTHENTICATED" } });
    session.userId = bob;
    expect((await GET(new Request(url(id)), params(id))).status).toBe(404);
    expect(await post(id, { questions: [Q1] })).toMatchObject({ status: 404, body: { error: "NOT_FOUND" } });
    expect(burgieclan.received).toEqual([]);
  });

  it("beslist zelf hoeveel bakstenen het zijn, wat de aanvraag ook zegt", async () => {
    const date = new Date(Date.now() - 2 * DAY).toISOString().slice(0, 10);
    const [id] = await plan(ann, [exam("a", { date })], new Date(Date.now() - 9 * DAY));
    session.userId = ann;
    const greedy = { questions: [Q1], coins: 9999, balance: 9999, earned: 9999, eligible: true };
    expect(await post(id, greedy)).toMatchObject({ status: 200, body: { state: "sent", coins: COINS, balance: COINS } });
    expect(await post(id, greedy)).toMatchObject({ status: 200, body: { coins: COINS, balance: COINS } });
    expect(await balance(ann)).toBe(COINS);
  });

  it("weigert een aanvraag die niet klopt met een code die de app kent", async () => {
    const date = new Date(Date.now() - 2 * DAY).toISOString().slice(0, 10);
    const [id] = await plan(ann, [exam("a", { date })]);
    session.userId = ann;
    for (const body of ["{", {}, { questions: "tekst" }, { questions: [] }, { questions: [Q1], courseId: "12" }, { questions: Array(40).fill(Q1) }]) {
      expect(await post(id, body)).toMatchObject({ status: 400, body: { error: "INVALID_REQUEST" } });
    }
    expect(await post(id, { questions: ["x".repeat(100_000)] })).toMatchObject({ status: 413 });
    expect(await post(id, { questions: [" ", "test"] })).toMatchObject({ status: 400, body: { error: "NO_QUESTION" } });
    expect(burgieclan.received).toEqual([]);
    expect(await balance(ann)).toBe(0);
  });

  it("betaalt niet opnieuw als je het examen wist en weer toevoegt", async () => {
    const [first] = await plan(ann, [exam("a")]);
    await sendExamRecall(ann, first, { questions: [Q1] }, "nl", at("13:00"));
    await mirrorExams(ann, []);
    const [again] = await plan(ann, [exam("opnieuw")]);
    expect(again).not.toBe(first);
    expect(await sendExamRecall(ann, again, { questions: [Q2] }, "nl", at("13:30"))).toMatchObject({ state: "sent", balance: COINS });
    expect(await balance(ann)).toBe(COINS);
  });

  it("vraagt niets over een geschrapt examen, en bij uitstel opnieuw op de nieuwe dag", async () => {
    const [id] = await plan(ann, [exam("uitstel")]);
    await plan(bob, [exam("geschrapt")]);
    await mirrorExams(bob, []);
    await sendExamRecallPush(at("13:00"));
    expect(vi.mocked(sendPushToUsers).mock.calls.map(([ids]) => ids)).toEqual([[ann]]);

    await mirrorExams(ann, [exam("uitstel", { date: "2027-01-14", time: "14:00" })]);
    expect(await examRecallsFor(ann, at("13:30"))).toEqual([]);
    await sendExamRecallPush(at("17:59", "2027-01-14"));
    expect(sendPushToUsers).toHaveBeenCalledTimes(1);
    await sendExamRecallPush(at("18:00", "2027-01-14"));
    expect(sendPushToUsers).toHaveBeenCalledTimes(2);
    expect((await examRecallsFor(ann, at("18:00", "2027-01-14"))).map((ask) => ask.id)).toEqual([id]);
  });

  it("rekent in Brusselse tijd, ook op de dag van het zomeruur en voorbij middernacht", async () => {
    const [morning, night] = await plan(ann, [
      exam("ochtend", { date: "2027-03-28", duration: 120 }),
      exam("nacht", { date: "2027-03-28", time: "22:00", duration: 180, subject: "course:13" }),
    ]);
    const summer = (hhmm: string, day = "2027-03-28") => at(hhmm, day, "+02:00");
    expect(await examRecallsFor(ann, summer("11:59"))).toEqual([]);
    expect((await examRecallsFor(ann, summer("12:00"))).map((ask) => ask.id)).toEqual([morning]);
    expect((await examRecallsFor(ann, summer("01:59", "2027-03-29"))).map((ask) => ask.id)).toEqual([morning]);
    expect((await examRecallsFor(ann, summer("02:00", "2027-03-29"))).map((ask) => ask.id)).toEqual([night, morning]);
  });

  it("bewaart HTML, een emoji en wiskundige letters letterlijk", async () => {
    const [id] = await plan(ann, [exam("a")]);
    const questions = ["Wat doet <script>alert(1)</script> in <b>HTML</b>?", "Bereken de afgeleide van \u{1D453}(\u{1D465})", "Leg entropie uit \u{1F389}"];
    await sendExamRecall(ann, id, { questions }, "nl", at("13:00"));
    expect(burgieclan.received).toEqual(questions);
  });
});
