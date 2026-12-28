import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Blok Wrapped (28 december 2026): wanneer ze er is, en dat elk cijfer dat van de statistieken is.
 */

const db = vi.hoisted(() => ({
  exams: [] as { date: string; time: string | null }[],
  sessions: [] as Record<string, unknown>[],
  builds: [] as Record<string, unknown>[],
  landmarks: { before: [] as unknown[], after: [] as unknown[] },
  studied: 3600,
  kept: null as unknown,
}));

vi.mock("@vtk/db", () => ({
  prisma: {
    studyExam: { findMany: async () => db.exams },
    studySession: {
      findMany: async () => db.sessions,
      aggregate: async () => ({ _sum: { seconds: db.studied } }),
    },
    studyBuild: {
      findMany: async () => [...db.builds].reverse(),
      count: async () => db.builds.filter((build) => build.completed).length,
    },
    studyProfile: {
      findUnique: async () => ({ theme: "winter", look: null, wrapped: db.kept }),
      upsert: async ({ update }: { update: { wrapped: unknown } }) => (db.kept = update.wrapped),
    },
  },
}));
vi.mock("@/lib/app-api/study", async (original) => ({
  ...(await original<typeof import("@/lib/app-api/study")>()),
  closeAbandonedSessions: async () => [],
  landmarkStates: async (_user: string, _now: Date, before: Date) =>
    before < new Date("2027-01-01") ? db.landmarks.before : db.landmarks.after,
}));

import { STUDY_SECRET_STAND_IN, STUDY_WRAPPED_DAYS } from "@/lib/app-api/contract";
import type { StudySessionRow } from "@/lib/app-api/study";
import { startedBloks } from "@/lib/app-api/studyPeriods";
import { longestFocus, sittingsOf } from "@/lib/app-api/studyStretch";
import { studyWrapped, wrappedRhythm, wrappedSubjects } from "@/lib/app-api/studyWrapped";
import { wrappedReady, wrappedWindow } from "@/lib/app-api/studyWrappedReady";
import { ymdKey } from "@/lib/brussels";

const row = (id: string, from: string, minutes: number, overrides: Partial<StudySessionRow> = {}): StudySessionRow => {
  const startedAt = new Date(from);
  const endedAt = new Date(startedAt.getTime() + minutes * 60_000);
  return {
    id,
    userId: "u1",
    subject: "Analyse",
    subjectHidden: false,
    startedAt,
    endedAt,
    pausedAt: null,
    pausedSeconds: 0,
    lastSeenAt: endedAt,
    seconds: minutes * 60,
    locked: true,
    buildId: `b-${id}`,
    focusSeconds: null,
    breakSeconds: null,
    cycleOffset: 0,
    cycleSkip: 0,
    landmark: null,
    pauses: [],
    ...overrides,
  } as StudySessionRow;
};

beforeEach(() => {
  db.exams = [];
  db.sessions = [];
  db.builds = [];
  db.landmarks = { before: [], after: [] };
  db.studied = 3600;
  db.kept = null;
});

describe("wanneer je Wrapped er is", () => {
  const exams = [
    { date: "2027-01-12", time: "09:00" },
    { date: "2027-01-28", time: "14:00" },
  ];

  it("komt na het einde van je laatste examen, en niet ervoor", () => {
    expect(wrappedWindow(exams, new Date("2027-01-28T15:59:00Z"))).toBeNull();
    expect(wrappedWindow(exams, new Date("2027-01-28T16:00:00Z"))).toEqual({
      from: "2026-12-14",
      to: "2027-01-28",
      since: "2027-01-28T16:00:00.000Z",
    });
  });

  it("wacht bij een examen zonder uur tot de avond", () => {
    const day = [exams[0], { date: "2027-01-28", time: null }];
    expect(wrappedWindow(day, new Date("2027-01-28T16:30:00Z"))).toBeNull();
    expect(wrappedWindow(day, new Date("2027-01-28T17:00:00Z"))?.to).toBe("2027-01-28");
  });

  it("wacht met een examen tot het einde van de examenperiode: dat is wellicht niet het laatste", () => {
    const one = [exams[0]];
    expect(wrappedWindow(one, new Date("2027-01-12T20:00:00Z"))).toBeNull();
    expect(wrappedWindow(one, new Date("2027-02-07T12:00:00Z"))).toBeNull();
    expect(wrappedWindow(one, new Date("2027-02-08T12:00:00Z"))).toMatchObject({ from: "2026-12-14", to: "2027-02-07" });
    // In juni ligt een examen soms na het gewone einde: dan telt dat.
    const late = [{ date: "2027-07-06", time: "09:00" }];
    expect(wrappedWindow(late, new Date("2027-07-05T12:00:00Z"))).toBeNull();
    expect(wrappedWindow(late, new Date("2027-07-06T12:00:00Z"))?.to).toBe("2027-07-06");
  });

  it("wacht zolang ze er nog niet is op een examen dat je er nog bij invult", () => {
    const now = new Date("2027-01-28T18:00:00Z");
    expect(wrappedWindow([...exams, { date: "2027-02-02", time: "09:00" }], now)).toBeNull();
  });

  it("blijft eens ze er is, wat je ook nog aan je examens wijzigt", async () => {
    const evening = new Date("2027-01-28T18:00:00Z");
    const ready = await wrappedReady("u1", evening, exams);
    expect(ready?.to).toBe("2027-01-28");
    const more = [...exams, { date: "2027-02-02", time: "09:00" }];
    expect(await wrappedReady("u1", evening, more)).toEqual(ready);
    expect(await wrappedReady("u1", new Date("2027-02-03T12:00:00Z"), more)).toEqual(ready);
    expect(await wrappedReady("u1", evening, [exams[0]])).toEqual(ready);
    expect(await wrappedReady("u1", evening, [])).toEqual(ready);
    // Na haar dagen is ze weg, en de volgende blok krijgt een nieuwe.
    expect(await wrappedReady("u1", new Date("2027-03-20T12:00:00Z"), exams)).toBeNull();
    expect(await wrappedReady("u1", new Date("2027-07-05T12:00:00Z"), exams)).toMatchObject({ from: "2027-05-18" });
  });

  it("onthoudt niets zolang ze er niet is", async () => {
    db.studied = 3599;
    expect(await wrappedReady("u1", new Date("2027-01-29T12:00:00Z"), exams)).toBeNull();
    expect(db.kept).toBeNull();
  });

  it("blijft een tijd terug te vinden, ook als er een nieuwe periode begon, en verdwijnt dan", () => {
    const since = new Date("2027-01-28T16:00:00Z").getTime();
    const later = (days: number) => new Date(since + days * 86_400_000);
    expect(wrappedWindow(exams, later(20))?.to).toBe("2027-01-28");
    expect(wrappedWindow(exams, later(STUDY_WRAPPED_DAYS))?.to).toBe("2027-01-28");
    expect(wrappedWindow(exams, later(STUDY_WRAPPED_DAYS + 1))).toBeNull();
  });

  it("komt zonder examens na de examenperiode, in juni niet pas in augustus", () => {
    expect(wrappedWindow([], new Date("2027-02-07T12:00:00Z"))).toBeNull();
    expect(wrappedWindow([], new Date("2027-02-08T12:00:00Z"))).toMatchObject({ from: "2026-12-14", to: "2027-02-07" });
    expect(wrappedWindow([], new Date("2027-07-04T12:00:00Z"))).toBeNull();
    expect(wrappedWindow([], new Date("2027-07-05T12:00:00Z"))).toMatchObject({ from: "2027-05-18", to: "2027-07-04" });
  });

  it("houdt die van juni terwijl de blok voor de tweede zit loopt, tot haar dagen om zijn", () => {
    const june = ["2027-06-14", "2027-06-28", "2027-08-23", "2027-08-25"].map((date) => ({ date, time: "09:00" }));
    expect(wrappedWindow(june, new Date("2027-08-04T12:00:00Z"))?.to).toBe("2027-06-28");
    expect(wrappedWindow(june, new Date("2027-08-20T12:00:00Z"))).toBeNull();
    expect(wrappedWindow(june, new Date("2027-08-25T12:00:00Z"))).toMatchObject({ from: "2027-08-03", to: "2027-08-25" });
  });

  it("kent de blokken die al begonnen zijn, de nieuwste eerst", () => {
    const bloks = startedBloks(new Date("2027-01-10T12:00:00Z")).map((blok) => ymdKey(blok.from));
    expect(bloks).toEqual(["2026-12-14", "2026-08-03", "2026-05-18"]);
  });

  it("is er niet voor wie geen uur studeerde", async () => {
    const now = new Date("2027-01-29T12:00:00Z");
    for (const seconds of [null, 0, 3599]) {
      db.studied = seconds as number;
      expect(await wrappedReady("u1", now, exams)).toBeNull();
    }
    db.studied = 3600;
    expect(await wrappedReady("u1", now, exams)).not.toBeNull();
  });
});

describe("nachtuil of vroege vogel", () => {
  const hours = (values: Record<number, number>) => Array.from({ length: 24 }, (_, hour) => values[hour] ?? 0);

  it("volgt uit je echte uren", () => {
    expect(wrappedRhythm(hours({ 14: 80, 22: 10, 1: 10 })).rhythm).toBe("uil");
    expect(wrappedRhythm(hours({ 7: 20, 14: 80 })).rhythm).toBe("haan");
    expect(wrappedRhythm(hours({ 8: 10, 14: 80, 22: 10 })).rhythm).toBe("dag");
  });

  it("deelt niets door nul", () => {
    expect(wrappedRhythm(hours({}))).toEqual({ rhythm: "dag", lateSeconds: 0, earlySeconds: 0 });
  });
});

describe("de cijfers", () => {
  const now = new Date("2027-01-29T12:00:00Z");

  it("noemen enkel een vak als je meeste tijd daar echt naartoe ging", () => {
    const [named, more, nameless] = [
      row("a", "2027-01-10T09:00:00Z", 60),
      row("b", "2027-01-11T09:00:00Z", 30, { subject: "Mechanica" }),
      row("c", "2027-01-12T09:00:00Z", 45, { subject: null }),
    ];
    expect(wrappedSubjects([named, more, nameless], now)).toEqual([{ name: "Analyse", seconds: 3600 }, { name: "Mechanica", seconds: 1800 }]);
    expect(wrappedSubjects([named, more, nameless, row("d", "2027-01-13T09:00:00Z", 30, { subject: " " })], now)).toEqual([]);
    expect(wrappedSubjects([nameless], now)).toEqual([]);
  });

  it("zijn die van je statistieken, geknipt op de blok", async () => {
    db.exams = [{ date: "2027-01-12", time: "09:00" }, { date: "2027-01-28", time: "14:00" }];
    // De eerste keer begon de dag voor de blok: enkel wat na middernacht liep, telt.
    db.sessions = [
      row("0", "2026-12-13T22:00:00Z", 120),
      row("1", "2026-12-20T13:00:00Z", 90, { subject: "Mechanica" }),
      row("2", "2026-12-20T14:32:00Z", 60, { subject: "mechanica" }),
      row("3", "2027-01-05T08:00:00Z", 30, { subject: null }),
    ];
    db.builds = [
      { id: "b1", building: "triflexkot", startedAt: new Date("2026-12-20T13:00:00Z"), placeAt: null, seconds: 5400, completed: true, coins: 5, sessions: [] },
      { id: "b2", building: "hal", startedAt: new Date("2027-01-05T08:00:00Z"), placeAt: new Date("2026-12-19T08:00:00Z"), seconds: 1800, completed: false, coins: 0, sessions: [] },
    ];
    db.landmarks.before = [{ key: "bib", seconds: 100, completed: false }, { key: "imec", seconds: 50, completed: false }];
    db.landmarks.after = [{ key: "bib", seconds: 900, completed: false }, { key: "imec", seconds: 50, completed: false }];

    const wrapped = (await studyWrapped("u1", now))!;
    expect(wrapped.seconds).toBe((60 + 90 + 60 + 30) * 60);
    // 14 en 20 december en 5 januari, per dag in Brussel zoals in je statistieken.
    expect(wrapped.days).toBe(3);
    expect(wrapped.hours.reduce((total, value) => total + value, 0)).toBe(wrapped.seconds);
    // Binnen vier minuten verder: het stuk loopt door, zoals in `longestFocus`.
    expect(wrapped.longestSeconds).toBe(150 * 60);
    expect(wrapped.longestSeconds).toBe(longestFocus(sittingsOf(db.sessions as StudySessionRow[]), now));
    expect(wrapped.subjects).toEqual([{ name: "mechanica", seconds: 9000 }, { name: "Analyse", seconds: 3600 }]);
    expect(wrapped.built).toBe(1);
    expect(wrapped.builds.map((build) => build.id)).toEqual(["b2", "b1"]);
    // Een verborgen gebouw komt niet op een beeld dat je deelt.
    expect(wrapped.builds[1].building).toBe(STUDY_SECRET_STAND_IN);
    expect(wrapped.landmarks.map((landmark) => landmark.key)).toEqual(["bib"]);
    expect(wrapped.theme).toBe("winter");
  });
});
