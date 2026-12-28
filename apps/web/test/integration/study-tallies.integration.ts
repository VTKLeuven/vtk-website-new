/**
 * De databank telt studietijd op (`lib/app-api/studyTallies.ts`); dat moet tot op de seconde
 * hetzelfde zijn als elke sessie ophalen en in Node rekenen, ook rond middernacht, maandag en
 * het begin van de blok. Vraagt een databank: `npm run test:integration -w @vtk/web`.
 */
import { randomUUID } from "node:crypto";

import { prisma } from "@vtk/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dayStart, secondsWithin, STUDY_SESSION_BUILD_INCLUDE, totalsPerDay, weekStart } from "@/lib/app-api/study";
import { studyOverview } from "@/lib/app-api/studyGroups";
import { studyPeriod } from "@/lib/app-api/studyPeriods";
import { ownTallies } from "@/lib/app-api/studyTallies";

const NOW = new Date("2026-12-28T14:23:11.000Z");
const SINCE = dayStart(new Date(NOW.getTime() - 60 * 24 * 60 * 60 * 1000));
const FAR = new Date(8.64e15);
const tag = randomUUID().slice(0, 8);
const ids = [`tally-a-${tag}`, `tally-b-${tag}`];

/** Begin en duur in minuten; de grenzen liggen op 23:00 UTC, middernacht in Brussel. */
const CLOSED: [string, number][] = [
  ["2026-12-13T22:40:00Z", 50], // over het begin van de blok
  ["2026-12-16T09:00:00Z", 95],
  ["2026-12-20T22:50:00Z", 45], // een maandag
  ["2026-12-26T22:30:00Z", 60], // over middernacht
  ["2026-12-27T22:45:00Z", 40], // over middernacht, en over maandag
  ["2026-12-28T08:00:00Z", 30],
];

describe("studietijd opgeteld in de databank", () => {
  beforeAll(async () => {
    await prisma.user.createMany({ data: ids.map((id) => ({ id, name: id, email: `${id}@example.test` })) });
    await prisma.studySession.createMany({
      data: ids.flatMap((userId, index) => [
        ...CLOSED.slice(index).map(([from, minutes]) => {
          const startedAt = new Date(from);
          const endedAt = new Date(startedAt.getTime() + minutes * 60_000);
          return { userId, startedAt, endedAt, lastSeenAt: endedAt, seconds: minutes * 60 - 7, pauses: [] };
        }),
        { userId, startedAt: new Date("2026-12-28T13:50:00Z"), lastSeenAt: NOW, pauses: [] },
      ]),
    });
    await prisma.studyGroup.create({
      data: { name: tag, code: tag.slice(0, 6).toUpperCase(), ownerId: ids[0], members: { create: ids.map((userId) => ({ userId })) } },
    });
  });

  afterAll(async () => {
    await prisma.studyGroup.deleteMany({ where: { ownerId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  });

  const rowsOf = (userId: string) =>
    prisma.studySession.findMany({ where: { userId }, orderBy: { startedAt: "desc" }, include: STUDY_SESSION_BUILD_INCLUDE });

  it("geeft je eigen tijd per dag, vandaag en deze week", async () => {
    for (const id of ids) {
      const rows = await rowsOf(id);
      const tallies = await ownTallies(id, SINCE, NOW);
      const sorted = (totals: Map<string, number>) => [...totals].filter(([, seconds]) => seconds > 0).sort();
      expect(sorted(tallies.totals)).toEqual(sorted(totalsPerDay(rows, NOW)));
      for (const from of [dayStart(NOW), weekStart(NOW)]) {
        expect(tallies.since(from)).toBe(rows.reduce((sum, row) => sum + secondsWithin(row, from, FAR, NOW), 0));
      }
      expect(tallies.open?.id).toBe(rows.find((row) => row.endedAt === null)?.id);
    }
  });

  it("geeft elk groepslid zijn dag, week en periode", async () => {
    const overview = await studyOverview(new Request("https://vtk.be/api/app/v1/studeren"), ids[0], NOW);
    const group = overview.groups.find((entry) => entry.name === tag);
    expect(group?.members).toHaveLength(2);
    for (const member of group?.members ?? []) {
      const rows = await rowsOf(member.userId);
      const since = (from: Date) => rows.reduce((sum, row) => sum + secondsWithin(row, from, FAR, NOW), 0);
      expect(member.todaySeconds).toBe(since(dayStart(NOW)));
      expect(member.weekSeconds).toBe(since(weekStart(NOW)));
      expect(member.periodSeconds).toBe(since(studyPeriod(NOW).from));
    }
  });
});
