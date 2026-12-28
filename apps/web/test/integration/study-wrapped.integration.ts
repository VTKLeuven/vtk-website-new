/**
 * Blok Wrapped tegen een echte databank: het venster na je laatste examen, en dezelfde cijfers als
 * de statistieken en het eiland. Draaien: `npm run test:integration -w @vtk/web`.
 */
import { randomUUID } from "node:crypto";

import { prisma } from "@vtk/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { STUDY_SECRET_STAND_IN } from "@/lib/app-api/contract";
import { editStudySitting } from "@/lib/app-api/studySittings";
import { studyStats } from "@/lib/app-api/studyStats";
import { studyWrapped } from "@/lib/app-api/studyWrapped";
import { wrappedReady } from "@/lib/app-api/studyWrappedReady";

const tag = randomUUID().slice(0, 8);
const [id, idle] = [`wrapped-a-${tag}`, `wrapped-b-${tag}`];

/** Begin, duur in minuten, gebouw, af of niet, vak. */
const SITTINGS: [string, number, string, boolean, string | null][] = [
  ["2026-12-10T10:00:00Z", 60, "kot", true, "Voor de blok"],
  ["2026-12-20T22:00:00Z", 90, "alma3", true, "Analyse"],
  ["2027-01-05T22:30:00Z", 60, "cba", false, "Analyse"],
  ["2027-01-05T08:00:00Z", 30, "fonske", true, "Mechanica"],
  ["2027-02-03T10:00:00Z", 60, "kot", true, "Na de blok"],
];

describe("Blok Wrapped in de databank", () => {
  beforeAll(async () => {
    await prisma.user.createMany({ data: [id, idle].map((user) => ({ id: user, name: user, email: `${user}@example.test` })) });
    for (const [from, minutes, building, completed, subject] of SITTINGS) {
      const startedAt = new Date(from);
      const endedAt = new Date(startedAt.getTime() + minutes * 60_000);
      const seconds = minutes * 60;
      const build = await prisma.studyBuild.create({ data: { userId: id, building, mode: "timer", startedAt, endedAt, seconds, completed } });
      await prisma.studySession.create({ data: { userId: id, buildId: build.id, startedAt, endedAt, lastSeenAt: endedAt, seconds, subject, pauses: [] } });
    }
    await prisma.studyExam.createMany({
      data: [id, idle].flatMap((userId) => [
        { userId, externalId: `${userId}-1`, subjectLabel: "Analyse", date: "2027-01-15", time: "09:00" },
        { userId, externalId: `${userId}-2`, subjectLabel: "Mechanica", date: "2027-01-28", time: "14:00" },
      ]),
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [id, idle] } } });
  });

  it("komt er pas na het einde van je laatste examen, en gaat na zes weken weg", async () => {
    expect(await wrappedReady(id, new Date("2027-01-28T15:59:00Z"))).toBeNull();
    expect(await wrappedReady(id, new Date("2027-01-28T16:01:00Z"))).toMatchObject({ from: "2026-12-14", to: "2027-01-28" });
    expect(await wrappedReady(id, new Date("2027-03-20T12:00:00Z"))).toBeNull();
  });

  it("telt enkel wat in de blok viel", async () => {
    const wrapped = await studyWrapped(id, new Date("2027-02-04T12:00:00Z"));
    expect(wrapped).toMatchObject({
      seconds: 180 * 60,
      // 20 en 21 december, 5 en 6 januari: tijd na middernacht telt voor de nieuwe dag, zoals in de statistieken.
      days: 4,
      longestSeconds: 90 * 60,
      rhythm: "uil",
      built: 2,
      subjects: [
        { name: "Analyse", seconds: 150 * 60 },
        { name: "Mechanica", seconds: 30 * 60 },
      ],
    });
    expect(wrapped?.builds.map((build) => [build.building, build.completed])).toEqual(expect.arrayContaining([["alma3", true], ["cba", false], ["fonske", true]]));
    expect(wrapped?.builds).toHaveLength(3);
    expect(wrapped?.hours.reduce((total, seconds) => total + seconds, 0)).toBe(180 * 60);
  });

  it("is er niet voor wie niet studeerde", async () => {
    expect(await studyWrapped(idle, new Date("2027-02-01T12:00:00Z"))).toBeNull();
  });
});

/**
 * Vanuit wat een student ziet: Wrapped en zijn statistieken naast elkaar, met alles wat een teller
 * echt meemaakt (een pauze, een nacht over 4:00, een keer die hij achteraf aanpaste), en examens die
 * nog verschuiven.
 */
describe("Blok Wrapped naast je statistieken", () => {
  const student = `wrapped-c-${tag}`;
  const evening = new Date("2027-01-28T20:00:00Z");

  const sit = async (from: string, until: string, options: { building?: string; pause?: [string, string]; subject?: string; completed?: boolean; clearedAt?: Date } = {}) => {
    const [startedAt, endedAt] = [new Date(from), new Date(until)];
    const pauses = options.pause ? [options.pause.map((moment) => new Date(moment).getTime())] : [];
    const pausedSeconds = pauses.reduce((total, [start, end]) => total + (end - start) / 1000, 0);
    const seconds = (endedAt.getTime() - startedAt.getTime()) / 1000 - pausedSeconds;
    const { building = "cba", subject = "Analyse", completed = true, clearedAt = null } = options;
    const build = await prisma.studyBuild.create({ data: { userId: student, building, mode: "timer", startedAt, endedAt, seconds, completed, clearedAt } });
    await prisma.studySession.create({ data: { userId: student, buildId: build.id, startedAt, endedAt, lastSeenAt: endedAt, seconds, pausedSeconds, pauses, subject } });
    return build.id;
  };

  beforeAll(async () => {
    await prisma.user.create({ data: { id: student, name: student, email: `${student}@example.test` } });
    await prisma.studyExam.createMany({
      data: ["2027-01-15", "2027-01-28"].map((date, index) => ({ userId: student, externalId: `${student}-${index}`, subjectLabel: "Analyse", date, time: "09:00" })),
    });
    // Een voormiddag met een halfuur pauze: 2,5 uur, en het langste stuk is anderhalf uur.
    await sit("2027-01-04T08:00:00Z", "2027-01-04T11:00:00Z", { pause: ["2027-01-04T09:00:00Z", "2027-01-04T09:30:00Z"] });
    // Een nacht van 23:30 tot 5:00 in Brussel, over middernacht en over 4:00.
    await sit("2027-01-06T22:30:00Z", "2027-01-07T04:00:00Z", { subject: "Mechanica", building: "triflexkot" });
    const shorter = await sit("2027-01-10T09:00:00Z", "2027-01-10T11:00:00Z");
    const longer = await sit("2027-01-12T13:00:00Z", "2027-01-12T14:00:00Z");
    await sit("2027-01-14T13:00:00Z", "2027-01-14T13:20:00Z", { completed: false, clearedAt: evening });
    await editStudySitting(student, shorter, { startedAt: new Date("2027-01-10T09:00:00Z"), endedAt: new Date("2027-01-10T10:00:00Z") }, evening);
    await editStudySitting(student, longer, { startedAt: new Date("2027-01-12T13:00:00Z"), endedAt: new Date("2027-01-12T15:30:00Z") }, evening);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: student } });
  });

  it("geeft dezelfde uren, hetzelfde langste stuk en dezelfde verdeling", async () => {
    const [wrapped, stats] = [await studyWrapped(student, evening), await studyStats(student, "maand", 0, evening)];
    // 2u30 + 5u30 + 1u + 2u30 + 20 min, met de hand geteld.
    expect(wrapped?.seconds).toBe((150 + 330 + 60 + 150 + 20) * 60);
    expect(wrapped?.longestSeconds).toBe(330 * 60);
    expect(wrapped?.seconds).toBe(stats.seconds);
    expect(wrapped?.longestSeconds).toBe(stats.longestSeconds);
    expect(wrapped?.hours).toEqual(stats.hours);
    expect(wrapped?.subjects).toEqual(stats.subjects);
    expect(wrapped?.days).toBe(stats.days.filter((day) => day.seconds > 0).length);
  });

  it("legt de nacht tot 4:00 bij de nachtuil, en telt elke dag zoals de statistieken", async () => {
    const wrapped = await studyWrapped(student, evening);
    expect(wrapped).toMatchObject({ rhythm: "uil", lateSeconds: 270 * 60, earlySeconds: 60 * 60 });
    // 4, 6, 7, 10, 12 en 14 januari.
    expect(wrapped?.days).toBe(6);
  });

  it("toont geen verborgen gebouw en geen geruimde ruïne", async () => {
    const wrapped = await studyWrapped(student, evening);
    expect(wrapped?.built).toBe(4);
    expect(wrapped?.builds.map((build) => build.building).sort()).toEqual(["cba", "cba", "cba", STUDY_SECRET_STAND_IN].sort());
  });

  it("blijft staan zoals ze is als je examens daarna nog wijzigen", async () => {
    const ready = await wrappedReady(student, evening);
    expect(ready).toMatchObject({ to: "2027-01-28", since: "2027-01-28T11:00:00.000Z" });
    const second = { userId: student, externalId: `${student}-2`, subjectLabel: "Mechanica", date: "2027-02-01", time: null };
    await prisma.studyExam.create({ data: second });
    expect(await studyWrapped(student, evening)).toMatchObject({ to: "2027-01-28" });
    await prisma.studyExam.deleteMany({ where: { userId: student } });
    expect(await wrappedReady(student, evening)).toEqual(ready);
  });

  it("wacht op een examen dat verschuift zolang ze er nog niet is, en met een examen tot februari", async () => {
    await prisma.studyProfile.deleteMany({ where: { userId: student } });
    await prisma.studyExam.createMany({
      data: ["2027-01-28", "2027-02-01"].map((date, index) => ({ userId: student, externalId: `${student}-l${index}`, subjectLabel: "Analyse", date, time: "09:00" })),
    });
    expect(await studyWrapped(student, evening)).toBeNull();
    await prisma.studyExam.deleteMany({ where: { userId: student, date: "2027-02-01" } });
    expect(await studyWrapped(student, evening)).toBeNull();
    expect(await wrappedReady(student, new Date("2027-02-08T12:00:00Z"))).toMatchObject({ to: "2027-02-07" });
  });

  it("laat het vak weg als de meeste tijd naar geen vak ging", async () => {
    const later = new Date("2027-02-08T12:00:00Z");
    const subjects = async () => (await studyWrapped(student, later))?.subjects;
    // 5u30 zonder vak naast 6u20 Analyse: dan is Analyse nog altijd het meeste.
    await prisma.studySession.updateMany({ where: { userId: student, subject: "Mechanica" }, data: { subject: null } });
    expect(await subjects()).toEqual([{ name: "Analyse", seconds: 380 * 60 }]);
    await prisma.studySession.updateMany({ where: { userId: student, startedAt: new Date("2027-01-10T09:00:00Z") }, data: { subject: null } });
    expect(await subjects()).toEqual([]);
  });
});
