import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getSession } from "@vtk/auth/server";
import { prisma } from "@vtk/db";
import { issueManualTicket } from "@/lib/ticketing/orders";
import { listTicketsForCurrentUser } from "@/lib/ticketing/queries";
import { processTicketOutbox, TICKET_TRANSFERRED } from "@/lib/ticketing/outbox";
import { transferTicket } from "@/lib/ticketing/transfer";
import { TRANSFER_MAX_FAILED_PER_HOUR } from "@/lib/ticketing/transferRules";

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@vtk/auth/server", () => ({ getSession: vi.fn(async () => null) }));

function signIn(userId: string) {
  vi.mocked(getSession).mockResolvedValue({ user: { id: userId, isSuperAdmin: false } } as never);
}

/**
 * Een ticket overdragen (lib/ticketing/transfer.ts): de koper geeft het weg met
 * een r-nummer, ziet het daarna niet meer, en de oude code werkt niet meer.
 */
describe("ticket transfer", () => {
  const suffix = randomUUID().slice(0, 8);
  const ids = {
    buyer: randomUUID(),
    friend: randomUUID(),
    stranger: randomUUID(),
    group: randomUUID(),
    event: randomUUID(),
    pool: randomUUID(),
    type: randomUUID(),
  };
  // Uniek per run: r-nummers zijn uniek over alle accounts heen.
  const digits = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));
  const friendR = `r${digits()}`;
  const strangerR = `r${digits()}`;

  beforeAll(async () => {
    vi.stubEnv("TICKETING_PUBLIC_URL", "http://localhost:3000");
    await prisma.user.createMany({
      data: [
        { id: ids.buyer, name: "Koper", email: `koper-${suffix}@example.test`, active: true },
        { id: ids.friend, name: "Vriend", email: `vriend-${suffix}@example.test`, active: true, rNumber: friendR },
        { id: ids.stranger, name: "Ander", email: `ander-${suffix}@example.test`, active: true, rNumber: strangerR },
      ],
    });
    await prisma.group.create({
      data: { id: ids.group, code: `transfer-${ids.group}`, slug: `transfer-${ids.group}`, nameNl: "Overdracht", nameEn: "Transfer" },
    });
    await prisma.ticketEvent.create({
      data: {
        id: ids.event,
        ownerGroupId: ids.group,
        slug: `transfer-${ids.event}`,
        titleNl: "Overdrachtscantus",
        status: "PUBLISHED",
        startsAt: new Date("2027-03-20T19:00:00.000Z"),
        endsAt: new Date("2027-03-21T01:00:00.000Z"),
        createdById: ids.buyer,
      },
    });
    await prisma.ticketInventoryPool.create({
      data: { id: ids.pool, eventId: ids.event, code: "GENERAL", nameNl: "Algemeen", capacity: 10 },
    });
    await prisma.ticketType.create({
      data: { id: ids.type, eventId: ids.event, inventoryPoolId: ids.pool, code: "INKOM", nameNl: "Inkom", unitPriceCents: 500 },
    });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  });

  async function boughtTicket(attendee: string) {
    const { orderId } = await issueManualTicket({
      eventId: ids.event,
      ticketTypeId: ids.type,
      attendeeName: attendee,
      attendeeEmail: `koper-${suffix}@example.test`,
      amountCents: 500,
      actorUserId: ids.buyer,
      notify: false,
      locale: "nl",
    });
    await prisma.ticketOrder.update({ where: { id: orderId }, data: { buyerUserId: ids.buyer } });
    const ticket = await prisma.ticket.findFirstOrThrow({ where: { orderItem: { orderId } } });
    return { orderId, ticket };
  }

  it("moves the ticket to the friend, renews its code and mails the new holder", async () => {
    const { orderId, ticket } = await boughtTicket("Koper");

    expect(await transferTicket({ ticketId: ticket.id, rawRNumber: ` ${friendR.toUpperCase()} `, actorUserId: ids.buyer })).toEqual({ ok: true });

    const after = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id }, include: { orderItem: true } });
    expect(after.holderUserId).toBe(ids.friend);
    expect(after.publicCode).not.toBe(ticket.publicCode);
    expect(after.credentialVersion).toBe(ticket.credentialVersion + 1);
    expect(after.credentialHash).not.toBe(ticket.credentialHash);
    expect(after.orderItem).toMatchObject({ attendeeName: "Vriend", attendeeEmail: `vriend-${suffix}@example.test` });
    // De bestelling blijft van de koper.
    expect(await prisma.ticketOrder.findUnique({ where: { id: orderId } })).toMatchObject({ buyerUserId: ids.buyer });

    const mail = await prisma.ticketOutboxMessage.findFirstOrThrow({ where: { orderId, type: TICKET_TRANSFERRED } });
    expect(mail.recipient).toBe(`vriend-${suffix}@example.test`);
    const delivered = await processTicketOutbox(20);
    expect(delivered.failed).toBe(0);
    expect(await prisma.ticketOutboxMessage.findUnique({ where: { id: mail.id } })).toMatchObject({ status: "SENT" });

    // De koper ziet de bestelling niet meer (alle tickets weg), de vriend wel.
    signIn(ids.buyer);
    expect((await listTicketsForCurrentUser()).some((order) => order.id === orderId)).toBe(false);
    signIn(ids.friend);
    const friendOrders = await listTicketsForCurrentUser();
    const seen = friendOrders.find((order) => order.id === orderId);
    expect(seen).toMatchObject({ viewerRole: "holder", buyerEmail: "", totalCents: 500 });
    expect(seen?.tickets.map((t) => t.id)).toEqual([ticket.id]);
    expect(seen?.tickets[0].canTransfer).toBe(true);

    // De koper kan het niet terugnemen; de vriend kan het teruggeven, en dan is de kolom weer leeg.
    expect(await transferTicket({ ticketId: ticket.id, rawRNumber: friendR, actorUserId: ids.buyer })).toEqual({ ok: false, code: "NOT_YOURS" });
    expect(await transferTicket({ ticketId: ticket.id, rawRNumber: friendR, actorUserId: ids.friend })).toEqual({ ok: false, code: "SELF" });
    await prisma.user.update({ where: { id: ids.buyer }, data: { rNumber: `r${digits()}` } });
    const buyerR = (await prisma.user.findUniqueOrThrow({ where: { id: ids.buyer } })).rNumber!;
    expect(await transferTicket({ ticketId: ticket.id, rawRNumber: buyerR, actorUserId: ids.friend })).toEqual({ ok: true });
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).holderUserId).toBeNull();
  }, 30_000);

  it("shows the buyer the tickets they kept, and how many they gave away", async () => {
    const first = await boughtTicket("Koper");
    // Een tweede ticket in een aparte bestelling; de telling geldt per bestelling.
    await transferTicket({ ticketId: first.ticket.id, rawRNumber: strangerR, actorUserId: ids.buyer });
    const second = await boughtTicket("Koper");
    signIn(ids.buyer);
    const orders = await listTicketsForCurrentUser();
    expect(orders.find((order) => order.id === second.orderId)).toMatchObject({ transferredAway: 0, viewerRole: "buyer" });
    expect(orders.some((order) => order.id === first.orderId)).toBe(false);
  });

  it("refuses unknown r-numbers, and stops after too many of them", async () => {
    const { ticket } = await boughtTicket("Koper");
    expect(await transferTicket({ ticketId: ticket.id, rawRNumber: "geen nummer", actorUserId: ids.buyer })).toEqual({ ok: false, code: "INVALID_R_NUMBER" });
    for (let attempt = 0; attempt < TRANSFER_MAX_FAILED_PER_HOUR; attempt += 1) {
      const result = await transferTicket({ ticketId: ticket.id, rawRNumber: "r0000000", actorUserId: ids.buyer });
      expect(result).toEqual({ ok: false, code: "RECIPIENT_NOT_FOUND" });
    }
    expect(await transferTicket({ ticketId: ticket.id, rawRNumber: friendR, actorUserId: ids.buyer })).toEqual({ ok: false, code: "TOO_MANY_ATTEMPTS" });
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).holderUserId).toBeNull();
  });
});
