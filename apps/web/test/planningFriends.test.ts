import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  planningFriendship: { findFirst: vi.fn(), findUnique: vi.fn(), count: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  planningFriendLesson: { findMany: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), create: vi.fn() },
  user: { findUnique: vi.fn() },
}));
vi.mock("@vtk/db", () => ({ prisma: db }));

import type { AppFriendSession } from "@/lib/app-api/contract";
import { createFriendToken, createPassToken, verifyFriendToken, verifyPassToken } from "@/lib/app-api/tokens";
import {
  addFriend,
  applyFriendOperation,
  friendLessons,
  FriendNotFound,
  friendTimetable,
  LessonNotFound,
  matchingSessions,
  weekdayOf,
} from "@/lib/burgieclan/friends";

const soon = () => new Date(Date.now() + 60_000);

function session(over: Partial<AppFriendSession> = {}): AppFriendSession {
  return {
    uid: "a",
    date: "2026-12-01",
    start: "10:30",
    end: "12:30",
    startMin: 630,
    endMin: 750,
    course: "Analyse 1: Oefenzitting",
    code: "H01A0A",
    subject: "course:1",
    type: "oefenzitting",
    location: "200C 00.06",
    people: null,
    ...over,
  };
}

const friendship = { id: "f1", userAId: "ada", userBId: "bob", userA: { id: "ada", name: "Ada" }, userB: { id: "bob", name: "Bob" } };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("de vriendencode", () => {
  it("is geen pas en omgekeerd", () => {
    expect(verifyFriendToken(createFriendToken("ada", soon()))).toEqual({ ok: true, userId: "ada" });
    expect(verifyFriendToken(createPassToken("ada", soon()))).toEqual({ ok: false, reason: "PASS_INVALID" });
    expect(verifyPassToken(createFriendToken("ada", soon()))).toEqual({ ok: false, reason: "PASS_INVALID" });
  });

  it("weigert een verlopen code en je eigen code", async () => {
    await expect(addFriend("bob", createFriendToken("ada", new Date(Date.now() - 1000)))).rejects.toMatchObject({ code: "CODE_EXPIRED" });
    await expect(addFriend("ada", createFriendToken("ada", soon()))).rejects.toMatchObject({ code: "OWN_CODE" });
    expect(db.planningFriendship.upsert).not.toHaveBeenCalled();
  });

  it("maakt één vriendschap, wie ook scant", async () => {
    db.user.findUnique.mockResolvedValue({ name: "Iemand" });
    db.planningFriendship.findUnique.mockResolvedValue(null);
    db.planningFriendship.count.mockResolvedValue(0);
    db.planningFriendship.upsert.mockResolvedValue({ id: "f1" });
    await addFriend("bob", createFriendToken("ada", soon()));
    await addFriend("ada", createFriendToken("bob", soon()));
    for (const [call] of db.planningFriendship.upsert.mock.calls) {
      expect(call.create).toEqual({ userAId: "ada", userBId: "bob" });
    }
  });
});

describe("het rooster van een vriend", () => {
  it("haalt niets op zonder vriendschap", async () => {
    db.planningFriendship.findFirst.mockResolvedValue(null);
    const load = vi.fn();
    await expect(friendTimetable("eve", "f1", load)).rejects.toBeInstanceOf(FriendNotFound);
    expect(load).not.toHaveBeenCalled();
  });

  it("laat verborgen lessen weg", async () => {
    db.planningFriendship.findFirst.mockResolvedValue(friendship);
    const load = vi.fn().mockResolvedValue({
      subscribed: true,
      sessions: [
        { session: session(), hidden: false },
        { session: session({ uid: "b" }), hidden: true },
      ],
    });
    const result = await friendTimetable("ada", "f1", load);
    expect(load).toHaveBeenCalledWith("bob");
    expect(result.sessions.map((s) => s.uid)).toEqual(["a"]);
  });

  it("laat een verborgen les ook niet toevoegen", async () => {
    db.planningFriendship.findFirst.mockResolvedValue(friendship);
    const load = vi.fn().mockResolvedValue({ subscribed: true, sessions: [{ session: session(), hidden: true }] });
    await expect(
      applyFriendOperation("ada", { op: "addFriendLesson", friendId: "f1", uid: "a", weekly: false }, load),
    ).rejects.toBeInstanceOf(LessonNotFound);
    expect(db.planningFriendLesson.create).not.toHaveBeenCalled();
  });
});

describe("een les van een vriend", () => {
  const lesson = {
    uid: "a",
    weekly: true,
    course: "Analyse 1: Oefenzitting",
    weekday: weekdayOf("2026-12-01"),
    start: "10:30",
    location: "200C 00.06",
  };

  it("volgt elke week, ook in een ander lokaal, en neemt één groep per dag", () => {
    const sessions = [
      session(),
      session({ uid: "b", date: "2026-12-08", location: "200A 01.01" }),
      session({ uid: "c", date: "2026-12-15", location: "200A 01.01" }),
      session({ uid: "d", date: "2026-12-15" }),
      session({ uid: "e", date: "2026-12-16" }),
      session({ uid: "f", date: "2026-12-08", start: "14:00" }),
    ];
    expect(matchingSessions(sessions, lesson).map((s) => s.uid)).toEqual(["a", "b", "d"]);
    expect(matchingSessions(sessions, { ...lesson, weekly: false }).map((s) => s.uid)).toEqual(["a"]);
  });

  const row = (over: object = {}) => ({
    id: "l1",
    friendshipId: "f1",
    ...lesson,
    skipped: [] as string[],
    snapshot: [session(), session({ uid: "b", date: "2026-12-08" })],
    refreshedAt: new Date(0),
    friendship,
    ...over,
  });

  it("blijft staan wanneer Burgieclan niet antwoordt of de vriend ontkoppelde", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    db.planningFriendLesson.findMany.mockResolvedValue([row()]);
    const down = await friendLessons("ada", vi.fn().mockRejectedValue(new Error("weg")));
    expect(down[0].sessions).toHaveLength(2);
    const unlinked = await friendLessons("ada", vi.fn().mockResolvedValue({ subscribed: false, sessions: [] }));
    expect(unlinked[0].sessions).toHaveLength(2);
    expect(db.planningFriendLesson.updateMany).not.toHaveBeenCalled();
  });

  it("neemt een ander lokaal over en laat een overgeslagen week weg", async () => {
    db.planningFriendLesson.findMany.mockResolvedValue([row({ skipped: ["b"] })]);
    const load = vi.fn().mockResolvedValue({
      subscribed: true,
      sessions: [
        { session: session({ location: "200M 00.07" }), hidden: false },
        { session: session({ uid: "b", date: "2026-12-08" }), hidden: false },
      ],
    });
    const [result] = await friendLessons("ada", load);
    expect(result.friendName).toBe("Bob");
    expect(result.sessions.map((s) => [s.uid, s.location])).toEqual([["a", "200M 00.07"]]);
  });

  it("vraagt niets op zolang de stand vers is", async () => {
    db.planningFriendLesson.findMany.mockResolvedValue([row({ refreshedAt: new Date() })]);
    const load = vi.fn();
    await friendLessons("ada", load);
    expect(load).not.toHaveBeenCalled();
  });
});
