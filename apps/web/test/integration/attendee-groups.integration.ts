import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { attendeeGroupsFor } from "@/lib/ticketing/attendeeAccounts";

/** Elk adres van een account telt voor de groep van een deelnemer. */
describe("attendee groups by email", () => {
  const suffix = randomUUID().slice(0, 8);
  const id = randomUUID();
  const login = `login-${suffix}@example.test`;
  const personal = `Prive-${suffix}@example.test`;
  const google = `google-${suffix}@example.test`;

  beforeAll(async () => {
    await prisma.user.create({
      data: { id, name: "Lid", email: login, personalEmail: personal, googleEmail: google, firwStudent: true },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id } });
  });

  it("finds the account by login, personal and linked vtk.be address", async () => {
    const items = [login, personal.toLowerCase(), google, `onbekend-${suffix}@example.test`].map((attendeeEmail) => ({
      attendeeName: "Iemand",
      attendeeEmail,
      rNumber: null,
      honoraryPrice: false,
      order: { buyerUserId: null, buyerName: "Koper" },
    }));
    expect(await attendeeGroupsFor(items)).toEqual(["MEMBER", "MEMBER", "MEMBER", "NON_MEMBER"]);
  });
});
