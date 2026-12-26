import { beforeEach, describe, expect, it, vi } from "vitest";

/** Het algemene klassement van Spelen (26 december 2026, intake #58 en #69). */
const { scores, users, profile } = vi.hoisted(() => ({ scores: vi.fn(), users: vi.fn(), profile: vi.fn() }));
vi.mock("@vtk/db", () => ({
  prisma: {
    spelScore: { findMany: (...args: unknown[]) => scores(...args) },
    spelProfile: { findUnique: (...args: unknown[]) => profile(...args) },
    user: { findMany: (...args: unknown[]) => users(...args) },
  },
}));
vi.mock("@/lib/spel/friends", () => ({
  SpelError: class SpelError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
  spelFriends: vi.fn(async () => [{ friendId: "v1", userId: "u2", name: "Lotte Peeters" }]),
}));
vi.mock("@/lib/spel/lineupSetting", async () => {
  const { DEFAULT_LINEUP } = await import("@/lib/spel/lineup");
  return { getSpelLineup: vi.fn(async () => DEFAULT_LINEUP) };
});

import { APP_GAMES } from "@/lib/app-api/contract";
import { everyoneBoard, publicName, rankEveryone } from "@/lib/spel/everyone";

const HIGH = APP_GAMES.find((game) => game.order === "high")!.key;
const entry = (userId: string, score: number, seconds: number | null = null, at = 0) => ({ userId, score, seconds, at });

describe("het algemene klassement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    profile.mockResolvedValue(null);
    users.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      where.id.in.map((id) => ({ id, name: `Jan ${id.toUpperCase()} Maes` })),
    );
  });

  it("toont van een onbekende enkel de voornaam en één letter", () => {
    expect(publicName("Martijn Van Elsacker")).toBe("Martijn V.");
    expect(publicName("  Cher ")).toBe("Cher");
  });

  it("zet de beste eerst, dan de snelste, dan wie er het eerst was", () => {
    const rows = [entry("a", 5, 40), entry("b", 9), entry("c", 5, 20), entry("d", 9, null, -1)];
    expect(rankEveryone(rows, "high").map((row) => row.userId)).toEqual(["d", "b", "c", "a"]);
    expect(rankEveryone(rows, "low").map((row) => row.userId)).toEqual(["c", "a", "d", "b"]);
  });

  it("geeft dertig regels, en je eigen plaats als je daar niet bij staat", async () => {
    scores.mockResolvedValue(
      Array.from({ length: 40 }, (_, index) => ({ userId: `u${index + 1}`, score: 100 - index, achievedAt: new Date(0) })),
    );
    const board = await everyoneBoard("u35", HIGH);
    expect(board.rows).toHaveLength(30);
    expect(board.players).toBe(40);
    expect(board.mine).toMatchObject({ rank: 35, row: { me: true, score: 66 } });
    expect(board.rows[0]).toMatchObject({ friendId: null, name: "Jan U.", me: false });
    // Een vriend staat er met de naam uit je eigen ranglijst.
    expect(board.rows[1]).toMatchObject({ friendId: "v1", name: "Lotte Peeters" });
    // Geen account-id naar buiten.
    expect(JSON.stringify(board)).not.toContain("u35");

    const top = await everyoneBoard("u3", HIGH);
    expect(top.mine).toBeNull();
    expect(top.rows[2].me).toBe(true);
  });

  it("vraagt enkel wie zich niet verborg, en zegt of jij dat deed", async () => {
    scores.mockResolvedValue([]);
    profile.mockResolvedValue({ hiddenFromEveryone: true });
    expect(await everyoneBoard("u1", HIGH)).toMatchObject({ rows: [], players: 0, mine: null, hidden: true });
    expect(scores.mock.calls[0][0]).toMatchObject({
      where: { user: { deletedAt: null, NOT: { spelProfile: { is: { hiddenFromEveryone: true } } } } },
    });
  });

  it("kent geen onbekend spel", async () => {
    await expect(everyoneBoard("u1", "bestaatniet")).rejects.toMatchObject({ code: "UNKNOWN_GAME" });
  });
});
