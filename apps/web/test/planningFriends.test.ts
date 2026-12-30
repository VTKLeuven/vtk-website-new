import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  planningFriendship: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  planningFriendLesson: { findMany: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), create: vi.fn() },
  planningFriendRequest: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  user: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
}));
vi.mock("@vtk/db", () => ({ prisma: db }));
const push = vi.hoisted(() => ({ sendPushToUsers: vi.fn(), usersWantingTopic: vi.fn() }));
vi.mock("@/lib/app-api/push", () => ({ sendPushToUsers: push.sendPushToUsers }));
vi.mock("@/lib/app-api/notificationPrefs", () => ({ usersWantingTopic: push.usersWantingTopic }));
const groups = vi.hoisted(() => ({ groupMemberIds: vi.fn() }));
vi.mock("@/lib/app-api/studyGroups", () => ({
  groupMemberIds: groups.groupMemberIds,
  StudyGroupError: class StudyGroupError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));

import type { AppFriendSession } from "@/lib/app-api/contract";
import { askGroupMember } from "@/lib/app-api/studyFriends";
import {
  createFriendRefToken,
  createFriendToken,
  createPassToken,
  verifyFriendRefToken,
  verifyFriendToken,
  verifyPassToken,
} from "@/lib/app-api/tokens";
import {
  addFriend,
  answerFriendRequest,
  applyFriendOperation,
  friendLessons,
  FriendNotFound,
  friendTimetable,
  LessonNotFound,
  matchingSessions,
  searchFriendCandidates,
  sendFriendRequest,
  weekdayOf,
  withdrawFriendRequest,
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
  push.usersWantingTopic.mockImplementation(async (ids: string[]) => ids);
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

describe("zoeken op naam en verzoeken", () => {
  it("een zoekresultaat is geen vriendencode, en omgekeerd", () => {
    expect(verifyFriendRefToken(createFriendRefToken("ada", soon()))).toEqual({ ok: true, userId: "ada" });
    expect(verifyFriendToken(createFriendRefToken("ada", soon()))).toEqual({ ok: false, reason: "PASS_INVALID" });
    expect(verifyFriendRefToken(createFriendToken("ada", soon()))).toEqual({ ok: false, reason: "PASS_INVALID" });
  });

  it("zoekt niets met minder dan drie letters", async () => {
    expect(await searchFriendCandidates("bob", " a d ")).toEqual([]);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("zegt hoe je tot elk resultaat staat, zonder account-id", async () => {
    db.user.findMany.mockResolvedValue([
      { id: "ada", name: "Ada Peeters" },
      { id: "cas", name: "Cas Peeters" },
      { id: "dirk", name: "Dirk Peeters" },
      { id: "eva", name: "Eva Peeters" },
    ]);
    db.planningFriendship.findMany.mockResolvedValue([{ userAId: "ada", userBId: "bob" }]);
    db.planningFriendRequest.findMany.mockResolvedValue([
      { id: "r1", fromId: "bob", toId: "cas" },
      { id: "r2", fromId: "dirk", toId: "bob" },
    ]);
    const results = await searchFriendCandidates("bob", "peeters");
    expect(results.map(({ name, status, requestId }) => ({ name, status, requestId }))).toEqual([
      { name: "Ada Peeters", status: "friend", requestId: undefined },
      { name: "Cas Peeters", status: "sent", requestId: undefined },
      { name: "Dirk Peeters", status: "received", requestId: "r2" },
      { name: "Eva Peeters", status: "none", requestId: undefined },
    ]);
    expect(JSON.stringify(results)).not.toContain('"eva"');
    expect(verifyFriendRefToken(results[3].ref)).toEqual({ ok: true, userId: "eva" });
  });

  it("een verzoek maakt nog geen vrienden, en meldt het de ander", async () => {
    db.user.findFirst.mockResolvedValue({ name: "Ada" });
    db.user.findUnique.mockResolvedValue({ name: "Bob" });
    db.planningFriendship.findUnique.mockResolvedValue(null);
    db.planningFriendRequest.findUnique.mockResolvedValue(null);
    db.planningFriendship.count.mockResolvedValue(0);
    db.planningFriendRequest.count.mockResolvedValue(0);
    expect(await sendFriendRequest("bob", createFriendRefToken("ada", soon()))).toBeNull();
    expect(db.planningFriendRequest.create).toHaveBeenCalledWith({ data: expect.objectContaining({ fromId: "bob", toId: "ada" }) });
    expect(db.planningFriendship.upsert).not.toHaveBeenCalled();
    expect(push.sendPushToUsers).toHaveBeenCalledWith(["ada"], expect.any(Function));
  });

  it("vroeg de ander jou al, dan zijn jullie meteen vrienden", async () => {
    db.user.findFirst.mockResolvedValue({ name: "Ada" });
    db.user.findUnique.mockResolvedValue({ name: "Bob" });
    db.planningFriendship.findUnique.mockResolvedValue(null);
    db.planningFriendRequest.findUnique.mockResolvedValueOnce({ id: "r1" });
    db.planningFriendship.count.mockResolvedValue(0);
    db.planningFriendship.upsert.mockResolvedValue({ id: "f1" });
    expect(await sendFriendRequest("bob", createFriendRefToken("ada", soon()))).toEqual({ id: "f1", name: "Ada" });
    expect(db.planningFriendRequest.create).not.toHaveBeenCalled();
    expect(db.planningFriendRequest.deleteMany).toHaveBeenCalled();
  });

  it("weigert je eigen naam, een verlopen resultaat en te veel open verzoeken", async () => {
    await expect(sendFriendRequest("ada", createFriendRefToken("ada", soon()))).rejects.toMatchObject({ code: "OWN_CODE" });
    await expect(sendFriendRequest("bob", createFriendRefToken("ada", new Date(Date.now() - 1000)))).rejects.toMatchObject({
      code: "CODE_EXPIRED",
    });
    await expect(sendFriendRequest("bob", createFriendToken("ada", soon()))).rejects.toMatchObject({ code: "CODE_INVALID" });
    db.user.findFirst.mockResolvedValue({ name: "Ada" });
    db.user.findUnique.mockResolvedValue({ name: "Bob" });
    db.planningFriendship.findUnique.mockResolvedValue(null);
    db.planningFriendRequest.findUnique.mockResolvedValue(null);
    db.planningFriendship.count.mockResolvedValue(0);
    db.planningFriendRequest.count.mockResolvedValue(30);
    await expect(sendFriendRequest("bob", createFriendRefToken("ada", soon()))).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(db.planningFriendRequest.create).not.toHaveBeenCalled();
  });

  it("enkel de ontvanger aanvaardt, en dan zijn jullie vrienden", async () => {
    db.planningFriendRequest.findFirst.mockResolvedValue(null);
    await expect(answerFriendRequest("eve", "r1", true)).rejects.toMatchObject({ code: "REQUEST_NOT_FOUND" });
    expect(db.planningFriendRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: "r1", toId: "eve", declinedAt: null }) }),
    );

    db.planningFriendRequest.findFirst.mockResolvedValue({ fromId: "bob", from: { name: "Bob" } });
    db.planningFriendship.findUnique.mockResolvedValue(null);
    db.planningFriendship.count.mockResolvedValue(0);
    db.planningFriendship.upsert.mockResolvedValue({ id: "f1" });
    db.user.findUnique.mockResolvedValue({ name: "Ada" });
    expect(await answerFriendRequest("ada", "r1", true)).toEqual({ id: "f1", name: "Bob" });
    expect(db.planningFriendship.upsert.mock.calls[0][0].create).toEqual({ userAId: "ada", userBId: "bob" });
    expect(push.sendPushToUsers).toHaveBeenCalledWith(["bob"], expect.any(Function));
  });

  it("weigeren maakt geen vrienden en zegt de afzender niets", async () => {
    db.planningFriendRequest.findFirst.mockResolvedValue({ fromId: "bob", from: { name: "Bob" } });
    expect(await answerFriendRequest("ada", "r1", false)).toBeNull();
    expect(db.planningFriendRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "r1", toId: "ada" }, data: { declinedAt: expect.any(Date) } }),
    );
    expect(db.planningFriendship.upsert).not.toHaveBeenCalled();
    expect(push.sendPushToUsers).not.toHaveBeenCalled();
  });

  it("intrekken kan enkel voor je eigen verzoek", async () => {
    db.planningFriendRequest.deleteMany.mockResolvedValue({ count: 0 });
    await expect(withdrawFriendRequest("eve", "r1")).rejects.toMatchObject({ code: "REQUEST_NOT_FOUND" });
    expect(db.planningFriendRequest.deleteMany).toHaveBeenCalledWith({ where: { id: "r1", fromId: "eve" } });
  });
});

describe("een groepsgenoot als vriend vragen", () => {
  beforeEach(() => {
    groups.groupMemberIds.mockResolvedValue({ kind: "friends", name: "Kot", members: ["ada", "bob"] });
    db.user.findFirst.mockResolvedValue({ name: "Ada" });
    db.user.findUnique.mockResolvedValue({ name: "Bob" });
    db.planningFriendship.findUnique.mockResolvedValue(null);
    db.planningFriendship.findMany.mockResolvedValue([]);
    db.planningFriendship.count.mockResolvedValue(0);
    db.planningFriendRequest.findUnique.mockResolvedValue(null);
    db.planningFriendRequest.findMany.mockResolvedValue([]);
    db.planningFriendRequest.count.mockResolvedValue(0);
  });

  it("stuurt een verzoek aan wie in je groep zit", async () => {
    expect(await askGroupMember("bob", "g1", "ada", "nl")).not.toHaveProperty("added");
    expect(groups.groupMemberIds).toHaveBeenCalledWith("bob", "g1", "nl");
    expect(db.planningFriendRequest.create).toHaveBeenCalledWith({ data: expect.objectContaining({ fromId: "bob", toId: "ada" }) });
    expect(push.sendPushToUsers).toHaveBeenCalledWith(["ada"], expect.any(Function));
  });

  it("maakt meteen vrienden als die jou al vroeg", async () => {
    db.planningFriendRequest.findUnique.mockResolvedValueOnce({ id: "r1" });
    db.planningFriendship.upsert.mockResolvedValue({ id: "f1" });
    expect(await askGroupMember("bob", "g1", "ada", "nl")).toMatchObject({ added: { id: "f1", name: "Ada" } });
  });

  it("kent niemand buiten de groep, en jezelf niet", async () => {
    await expect(askGroupMember("bob", "g1", "eve", "nl")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(askGroupMember("bob", "g1", "bob", "nl")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.planningFriendRequest.create).not.toHaveBeenCalled();
  });
});
