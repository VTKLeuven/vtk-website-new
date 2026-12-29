import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Examens in Samen blokken (december 2026): een kopie van de blokkalender, succes wensen
 * één keer per examen tot het begint, en enkel bij wie zijn examens deelt.
 */

const db = vi.hoisted(() => ({
  examFindMany: vi.fn(),
  examFindUnique: vi.fn(),
  examCreate: vi.fn((args: unknown) => ({ op: "create", args })),
  examUpdate: vi.fn((args: unknown) => ({ op: "update", args })),
  examDeleteMany: vi.fn((args: unknown) => ({ op: "deleteMany", args })),
  wishCreate: vi.fn(),
  profileFindMany: vi.fn<(...args: unknown[]) => Promise<{ userId: string }[]>>(async () => []),
  profileFindUnique: vi.fn<(...args: unknown[]) => Promise<{ shareExams: boolean } | null>>(async () => null),
  transaction: vi.fn(async (ops: unknown[]) => ops),
  push: vi.fn<(...args: unknown[]) => Promise<{ sent: number; removed: number; failed: number }>>(async () => ({ sent: 1, removed: 0, failed: 0 })),
  groups: vi.fn(async () => [{ id: "g1", name: "Bibbers", kind: "friends", members: ["u1", "u2"], postsOf: new Map() }]),
}));

vi.mock("@vtk/db", () => ({
  prisma: {
    studyExam: {
      findMany: (...args: unknown[]) => db.examFindMany(...args),
      findUnique: (...args: unknown[]) => db.examFindUnique(...args),
      create: db.examCreate,
      update: db.examUpdate,
      deleteMany: db.examDeleteMany,
    },
    studyExamRecall: { findMany: vi.fn(async () => []) },
    studyExamWish: { create: (...args: unknown[]) => db.wishCreate(...args) },
    studyProfile: {
      findMany: (...args: unknown[]) => db.profileFindMany(...args),
      findUnique: (...args: unknown[]) => db.profileFindUnique(...args),
    },
    user: { findUnique: vi.fn(async () => ({ name: "Daan Peeters" })) },
    $transaction: (ops: unknown[]) => db.transaction(ops),
  },
}));
vi.mock("@/lib/app-api/notificationPrefs", () => ({ usersWantingTopic: vi.fn(async (ids: string[]) => ids) }));
vi.mock("@/lib/app-api/push", () => ({ sendPushToUsers: (...args: unknown[]) => db.push(...args) }));
vi.mock("@/lib/app-api/studyGroups", () => ({
  memberGroupsOf: () => db.groups(),
  groupMemberIds: vi.fn(),
  visitorNames: async () => (_viewer: string, person: { name?: string | null }, fallback: string) => ({
    name: person.name?.split(" ")[0] ?? fallback,
    fullName: person.name ?? null,
  }),
}));
vi.mock("@/lib/app-api/studyCity", () => ({ readStudyLook: vi.fn(), wornStudyDrawing: vi.fn() }));
vi.mock("@/lib/app-api/media", () => ({ absoluteMediaUrl: vi.fn() }));

import { examStarted, luckMessage, mirrorExams, StudyExamError, wishLuck } from "@/lib/app-api/studyExams";

// Maandag 11 januari 2027, 10:00 in Brussel.
const NOW = new Date("2027-01-11T09:00:00.000Z");
const exam = (overrides: Record<string, unknown> = {}) => ({
  id: "e1",
  userId: "u2",
  subjectLabel: "Mechanica",
  date: "2027-01-11",
  time: "13:00",
  ...overrides,
});

describe("mirrorExams", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maakt nieuwe examens, past verschoven aan en ruimt verwijderde op", async () => {
    db.examFindMany.mockResolvedValue([
      { id: "r1", externalId: "a", subjectLabel: "Analyse I", date: "2027-01-14", time: "08:30", subject: "course:1", duration: null },
      { id: "r2", externalId: "b", subjectLabel: "Chemie", date: "2027-01-20", time: null, subject: "course:3", duration: null },
    ]);
    await mirrorExams("u1", [
      { id: "a", subject: "course:1", subjectLabel: "Analyse I", date: "2027-01-15", time: "08:30" },
      { id: "c", subject: "name:Fysica", subjectLabel: "", date: "2027-01-22", time: "9:00", duration: 90 },
      { id: "d", subject: "course:2", subjectLabel: "Kapot", date: "geen datum", time: null },
    ]);
    expect(db.examDeleteMany).toHaveBeenCalledWith({ where: { id: { in: ["r2"] } } });
    expect(db.examUpdate).toHaveBeenCalledWith({
      where: { id: "r1" },
      // Een andere dag: het examen telt vanaf nu, en de vraag erna mag opnieuw komen.
      data: {
        subjectLabel: "Analyse I", date: "2027-01-15", time: "08:30", subject: "course:1", duration: null,
        plannedAt: expect.any(Date), recallPushedAt: null, recallSkippedAt: null,
      },
    });
    // Een vak dat iemand zelf intypte, heet naar zijn naam; een onleesbaar uur valt weg.
    expect(db.examCreate).toHaveBeenCalledWith({
      data: { userId: "u1", externalId: "c", subjectLabel: "Fysica", date: "2027-01-22", time: null, subject: "name:Fysica", duration: 90 },
    });
    expect(db.examCreate).toHaveBeenCalledTimes(1);
  });

  it("schrijft niets wanneer alles al gelijk is", async () => {
    db.examFindMany.mockResolvedValue([{ id: "r1", externalId: "a", subjectLabel: "Analyse I", date: "2027-01-14", time: null, subject: "course:1", duration: null }]);
    await mirrorExams("u1", [{ id: "a", subject: "course:1", subjectLabel: "Analyse I", date: "2027-01-14", time: null }]);
    expect(db.transaction).not.toHaveBeenCalled();
  });
});

describe("examStarted", () => {
  it("is begonnen vanaf het uur, en de hele dag open zonder uur", () => {
    expect(examStarted({ date: "2027-01-11", time: "13:00" }, NOW)).toBe(false);
    expect(examStarted({ date: "2027-01-11", time: "09:30" }, NOW)).toBe(true);
    expect(examStarted({ date: "2027-01-11", time: null }, NOW)).toBe(false);
    expect(examStarted({ date: "2027-01-10", time: null }, NOW)).toBe(true);
    expect(examStarted({ date: "2027-01-12", time: "08:00" }, NOW)).toBe(false);
  });
});

describe("luckMessage", () => {
  it("zegt vandaag of morgen, met het klavertje", () => {
    expect(luckMessage("Daan", { subjectLabel: "Analyse I", date: "2027-01-12", time: "08:30" }, null, "nl", NOW)).toEqual({
      title: "Daan wenst je succes 🍀",
      body: "Voor Analyse I morgen om 8:30.",
      path: "/?naar=voorjou",
    });
    expect(luckMessage("Daan", { subjectLabel: "Chemie", date: "2027-01-22", time: null }, null, "en", NOW).body).toBe(
      "For Chemie on January 22.",
    );
  });

  it("toont een eigen berichtje zoals het geschreven is", () => {
    expect(luckMessage("Marie", exam(), "Smijt ze plat!", "nl", NOW)).toEqual({ title: "Marie 🍀", body: "Smijt ze plat!", path: "/?naar=voorjou" });
  });
});

describe("wishLuck", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.profileFindUnique.mockResolvedValue(null);
  });

  it("stuurt het standaardbericht naar een groepsgenoot", async () => {
    db.examFindUnique.mockResolvedValue(exam());
    await expect(wishLuck("u1", { examId: "e1" }, "nl", NOW)).resolves.toEqual({ sent: true });
    expect(db.wishCreate.mock.calls[0][0]).toMatchObject({ data: { examId: "e1", fromId: "u1", message: null } });
    expect(db.push).toHaveBeenCalledWith(["u2"], expect.any(Function));
    const message = db.push.mock.calls[0][1] as (locale: "nl" | "en") => { title: string };
    expect(message("nl").title).toBe("Daan wenst je succes 🍀");
  });

  it("bewaart een eigen berichtje, zonder witruimte errond", async () => {
    db.examFindUnique.mockResolvedValue(exam());
    await wishLuck("u1", { examId: "e1", message: "  Je kan dit!  " }, "nl", NOW);
    expect(db.wishCreate.mock.calls[0][0]).toMatchObject({ data: { message: "Je kan dit!" } });
  });

  it("weigert je eigen examen, een vreemde, wie niet deelt en een examen dat al begon", async () => {
    db.examFindUnique.mockResolvedValue(exam({ userId: "u1" }));
    await expect(wishLuck("u1", { examId: "e1" }, "nl", NOW)).rejects.toMatchObject({ code: "OWN_EXAM" });

    db.examFindUnique.mockResolvedValue(exam({ userId: "u9" }));
    await expect(wishLuck("u1", { examId: "e1" }, "nl", NOW)).rejects.toMatchObject({ code: "NOT_FOUND" });

    db.examFindUnique.mockResolvedValue(exam());
    db.profileFindUnique.mockResolvedValue({ shareExams: false });
    await expect(wishLuck("u1", { examId: "e1" }, "nl", NOW)).rejects.toMatchObject({ code: "NOT_FOUND" });

    db.profileFindUnique.mockResolvedValue(null);
    db.examFindUnique.mockResolvedValue(exam({ time: "09:00" }));
    await expect(wishLuck("u1", { examId: "e1" }, "nl", NOW)).rejects.toBeInstanceOf(StudyExamError);
    expect(db.wishCreate).not.toHaveBeenCalled();
  });

  it("wenst maar één keer per examen", async () => {
    db.examFindUnique.mockResolvedValue(exam());
    db.wishCreate.mockRejectedValueOnce(Object.assign(new Error("dubbel"), { code: "P2002" }));
    await expect(wishLuck("u1", { examId: "e1" }, "nl", NOW)).rejects.toMatchObject({ code: "ALREADY_WISHED" });
    expect(db.push).not.toHaveBeenCalled();
  });
});
