import { describe, expect, it } from "vitest";
import { accessRefusal, banIsActive, FRESH_LOGIN_MS, guestsAllowed, studentLoginAt } from "@/lib/discord/access";

const now = new Date("2027-01-10T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const student = { active: true, deletedAt: null, kulStudent: true, approved: false };
const ban = { endsAt: null, liftedAt: null };
const check = (over: Partial<Parameters<typeof accessRefusal>[0]> = {}) =>
  accessRefusal({ account: student, bans: [], kulLoginAt: ago(1000), now, ...over });

describe("accessRefusal", () => {
  it("laat een student met een verse login toe", () => expect(check()).toBeNull());
  it("weigert een oude of ontbrekende KU Leuven-login", () => {
    expect(check({ kulLoginAt: ago(FRESH_LOGIN_MS + 1) })).toBe("LOGIN_TOO_OLD");
    expect(check({ kulLoginAt: null })).toBe("LOGIN_TOO_OLD");
  });
  it("weigert wie geen student is", () =>
    expect(check({ account: { ...student, kulStudent: false } })).toBe("NOT_STUDENT"));
  it("laat een goedgekeurd account toe zonder studentenlogin", () =>
    expect(check({ account: { ...student, kulStudent: false, approved: true }, kulLoginAt: null })).toBeNull());
  it("laat een ban voorgaan op een goedkeuring", () =>
    expect(check({ account: { ...student, approved: true }, bans: [ban] })).toBe("BANNED"));
  it("weigert een gewist of inactief account", () => {
    expect(check({ account: { ...student, active: false } })).toBe("INACTIVE");
    expect(check({ account: { ...student, deletedAt: now } })).toBe("INACTIVE");
  });
});

describe("guestsAllowed", () => {
  it("geldt enkel op een testomgeving", () => {
    const on = (BETTER_AUTH_URL?: string) => guestsAllowed({ DISCORD_TEST_GUESTS: "true", BETTER_AUTH_URL });
    expect(on("https://dev.vtk.be")).toBe(true);
    for (const url of ["https://vtk.be", "https://www.vtk.be", "https://dev.vtk.be.example.com", "", undefined]) expect(on(url)).toBe(false);
    expect(guestsAllowed({ BETTER_AUTH_URL: "https://dev.vtk.be" })).toBe(false);
  });
  it("laat een gast zonder studentenlogin toe, maar geen geband of inactief account", () => {
    const guest = { ...student, kulStudent: false };
    expect(check({ account: guest, kulLoginAt: null, guests: true })).toBeNull();
    expect(check({ account: guest, bans: [ban], guests: true })).toBe("BANNED");
    expect(check({ account: { ...guest, active: false }, guests: true })).toBe("INACTIVE");
  });
});

describe("banIsActive", () => {
  it("stopt na de einddatum of het opheffen", () => {
    expect(banIsActive(ban, now)).toBe(true);
    expect(banIsActive({ endsAt: ago(1), liftedAt: null }, now)).toBe(false);
    expect(banIsActive({ endsAt: null, liftedAt: ago(1) }, now)).toBe(false);
  });
});

describe("studentLoginAt", () => {
  it("neemt de laatste studentenlogin en negeert een personeelslogin", () => {
    const accounts = [
      { accountId: "r0123456@kuleuven.be", updatedAt: ago(5000) },
      { accountId: "u0123456@kuleuven.be", updatedAt: ago(10) },
    ];
    expect(studentLoginAt(accounts)).toEqual(ago(5000));
    expect(studentLoginAt(accounts.slice(1))).toBeNull();
  });
});
