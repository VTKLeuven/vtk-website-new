/**
 * Blok Wrapped tegen een echte databank: het venster na je laatste examen, en dezelfde cijfers als
 * de statistieken en het eiland. Draaien: `npm run test:integration -w @vtk/web`.
 */
import { randomUUID } from "node:crypto";

import { prisma } from "@vtk/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
      // 20 december, en 5 januari één keer: de nacht hoort bij de avond ervoor.
      days: 2,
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
