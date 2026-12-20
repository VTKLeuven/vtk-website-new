import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getSession } from "@vtk/auth/server";
import { prisma } from "@vtk/db";
import { POST as processMollieWebhook } from "@/app/api/tickets/mollie/webhook/route";
import { createOrderAccessToken, secureTokenHash } from "@/lib/ticketing/crypto";
import {
  commitReservedInventory,
  quantitiesByPool,
  releaseReservedInventory,
  reserveInventory,
  TicketInventoryError,
} from "@/lib/ticketing/inventory";
import {
  createTicketCheckout,
  expirePendingOrder,
  fulfillPaidOrder,
  issueManualTicket,
  ManualTicketError,
} from "@/lib/ticketing/orders";
import { changeTicketType } from "@/lib/ticketing/changeTicketType";
import { processTicketOutbox, TICKET_CANCELLED } from "@/lib/ticketing/outbox";
import {
  completeTicketRefund,
  failTicketRefund,
  requestTicketRefund,
} from "@/lib/ticketing/refunds";
import { voidTicketWithoutRefund } from "@/lib/ticketing/voidTicket";
import { removeTicketGroup } from "./ticketCleanup";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@vtk/auth/server", () => ({ getSession: vi.fn(async () => null) }));

describe("ticketing database invariants", () => {
  const ids = {
    user: randomUUID(),
    group: randomUUID(),
    event: randomUUID(),
    otherEvent: randomUUID(),
    pool: randomUUID(),
    type: randomUUID(),
    rateEvent: randomUUID(),
    ratePool: randomUUID(),
    rateType: randomUUID(),
    rateFreeType: randomUUID(),
    issuedOrder: randomUUID(),
    issuedItem: randomUUID(),
    mollieOrder: randomUUID(),
    mollieItem: randomUUID(),
    molliePayment: randomUUID(),
    // In Mollie a payment's id is both its checkout handle and payment reference.
    molliePaymentRef: `tr_${randomUUID().replace(/-/g, "").slice(0, 10)}`,
  };

  beforeAll(async () => {
    vi.stubEnv("TICKETING_PAYMENT_PROVIDER", "mock");
    vi.stubEnv("TICKETING_PUBLIC_URL", "http://localhost:3000");
    vi.stubEnv("MOLLIE_API_KEY", "test_integration_only");
    await prisma.user.create({
      data: { id: ids.user, name: "Integration Admin", email: `${ids.user}@example.test`, active: true },
    });
    await prisma.group.create({
      data: {
        id: ids.group,
        // Uniek per run, net als de slug hieronder. Met een vaste code botst de
        // tweede run op de unieke index zodra een eerdere run halverwege afbrak
        // en zijn groep liet staan; de test is dan blijvend stuk zonder dat er
        // iets aan de code mankeert.
        code: `integration-${ids.group}`,
        slug: `integration-${ids.group}`,
        nameNl: "Integratie",
        nameEn: "Integration",
      },
    });
    for (const [id, slug] of [[ids.event, "primary"], [ids.otherEvent, "other"]] as const) {
      await prisma.ticketEvent.create({
        data: {
          id,
          ownerGroupId: ids.group,
          slug: `integration-${slug}-${id}`,
          titleNl: `Integratie ${slug}`,
          startsAt: new Date("2027-03-20T19:00:00.000Z"),
          endsAt: new Date("2027-03-21T01:00:00.000Z"),
          createdById: ids.user,
        },
      });
    }
    await prisma.ticketInventoryPool.create({
      data: {
        id: ids.pool,
        eventId: ids.event,
        code: "GENERAL",
        nameNl: "Algemeen",
        capacity: 1,
      },
    });
    await prisma.ticketType.create({
      data: {
        id: ids.type,
        eventId: ids.event,
        inventoryPoolId: ids.pool,
        code: "FREE",
        nameNl: "Gratis",
        unitPriceCents: 0,
      },
    });
    await prisma.ticketEvent.create({
      data: {
        id: ids.rateEvent,
        ownerGroupId: ids.group,
        slug: `integration-rate-${ids.rateEvent}`,
        titleNl: "Integratie limiet",
        startsAt: new Date("2027-05-20T19:00:00.000Z"),
        endsAt: new Date("2027-05-21T01:00:00.000Z"),
        status: "PUBLISHED",
        maxTicketsPerAccount: 8,
        createdById: ids.user,
      },
    });
    await prisma.ticketInventoryPool.create({
      data: {
        id: ids.ratePool,
        eventId: ids.rateEvent,
        code: "RATE",
        nameNl: "Limiet",
        capacity: 30,
      },
    });
    await prisma.ticketType.create({
      data: {
        id: ids.rateType,
        eventId: ids.rateEvent,
        inventoryPoolId: ids.ratePool,
        code: "RATE",
        nameNl: "Limiettest",
        unitPriceCents: 100,
      },
    });
    await prisma.ticketType.create({
      data: {
        id: ids.rateFreeType,
        eventId: ids.rateEvent,
        inventoryPoolId: ids.ratePool,
        code: "FREE_LOGIN",
        nameNl: "Gratis met login",
        unitPriceCents: 0,
      },
    });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    // Alles van deze groep weg, ook de leden die een test hieronder zelf
    // aanmaakte (T1): die kochten op een event van deze groep.
    await removeTicketGroup(ids.group, [ids.user]);
    await prisma.$disconnect();
  });

  it("never reserves the final inventory unit twice", async () => {
    const attempts = await Promise.allSettled([
      prisma.$transaction((tx) => reserveInventory(tx, ids.event, quantitiesByPool([{ inventoryPoolId: ids.pool }]))),
      prisma.$transaction((tx) => reserveInventory(tx, ids.event, quantitiesByPool([{ inventoryPoolId: ids.pool }]))),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: ids.pool } })).toMatchObject({
      reservedCount: 1,
      soldCount: 0,
    });
  });

  it("holds the member and non-member caps of a pool under concurrent checkouts", async () => {
    // Tien plaatsen, waarvan hoogstens 2 voor leden en 1 voor niet-leden.
    const capped = await prisma.ticketInventoryPool.create({
      data: {
        eventId: ids.event,
        code: `CAPPED_${randomUUID().slice(0, 6)}`,
        nameNl: "Met plafond",
        capacity: 10,
        memberCapacity: 2,
        nonMemberCapacity: 1,
      },
    });
    const members = (count: number) =>
      quantitiesByPool(Array.from({ length: count }, () => ({ inventoryPoolId: capped.id, memberSeat: true })));
    const nonMember = quantitiesByPool([{ inventoryPoolId: capped.id, memberSeat: false }]);

    const memberAttempts = await Promise.allSettled([
      prisma.$transaction((tx) => reserveInventory(tx, ids.event, members(2))),
      prisma.$transaction((tx) => reserveInventory(tx, ids.event, members(2))),
    ]);
    expect(memberAttempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    const rejected = memberAttempts.find((attempt) => attempt.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(TicketInventoryError);
    expect((rejected as PromiseRejectedResult).reason.shortage).toBe("MEMBER_SEATS");

    // Het ledenplafond zit vol; een niet-lid kan nog, maar maar één keer.
    await prisma.$transaction((tx) => reserveInventory(tx, ids.event, nonMember));
    await expect(
      prisma.$transaction((tx) => reserveInventory(tx, ids.event, nonMember))
    ).rejects.toMatchObject({ shortage: "NON_MEMBER_SEATS" });

    // Betaald en vervallen schuiven de ledenteller mee.
    await prisma.$transaction((tx) => commitReservedInventory(tx, ids.event, members(2)));
    await prisma.$transaction((tx) => releaseReservedInventory(tx, ids.event, nonMember));
    expect(await prisma.ticketInventoryPool.findUniqueOrThrow({ where: { id: capped.id } })).toMatchObject({
      reservedCount: 0,
      soldCount: 2,
      memberReservedCount: 0,
      memberSoldCount: 2,
    });
  });

  it("serializes the pending-reservation cap for concurrent checkouts", async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 4 }, (_, index) =>
        createTicketCheckout(
          {
            eventId: ids.rateEvent,
            buyerName: `Rate Buyer ${index}`,
            buyerEmail: "rate-limit@example.test",
            locale: "nl",
            termsAccepted: true,
            items: [
              {
                ticketTypeId: ids.rateType,
                attendeeName: `Rate Attendee ${index}`,
                attendeeEmail: "",
                answers: {},
              },
            ],
          },
          "same-integration-fingerprint"
        )
      )
    );
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(3);
    const rejected = attempts.filter((attempt) => attempt.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "TOO_MANY_RESERVATIONS",
    });
  });

  it("does not cap pending reservations per IP fingerprint", async () => {
    // Achter Cloudflare delen veel kopers hetzelfde adres; enkel het
    // e-mailadres telt nog.
    const attempts = await Promise.allSettled(
      Array.from({ length: 5 }, (_, index) =>
        createTicketCheckout(
          {
            eventId: ids.rateEvent,
            buyerName: `Shared IP Buyer ${index}`,
            buyerEmail: `shared-ip-${index}@example.test`,
            locale: "nl",
            termsAccepted: true,
            items: [
              {
                ticketTypeId: ids.rateType,
                attendeeName: `Shared IP Attendee ${index}`,
                attendeeEmail: "",
                answers: {},
              },
            ],
          },
          "shared-edge-fingerprint"
        )
      )
    );
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(5);
  });

  it("starts the selected provider directly when multiple payment methods are enabled", async () => {
    const previous = process.env.TICKETING_PAYMENT_METHODS;
    vi.stubEnv("TICKETING_PAYMENT_METHODS", "mollie,mock");
    try {
      const checkout = await createTicketCheckout({
        eventId: ids.rateEvent,
        buyerName: "Direct Checkout Buyer",
        buyerEmail: "direct-checkout@example.test",
        locale: "nl",
        termsAccepted: true,
        paymentProvider: "mock",
        items: [{ ticketTypeId: ids.rateType, attendeeName: "Direct Attendee", attendeeEmail: "" }],
      }, "direct-checkout-fingerprint");
      expect(new URL(checkout.checkoutUrl).pathname).toBe("/api/tickets/mock/complete");
      const payments = await prisma.ticketPayment.findMany({ where: { orderId: checkout.orderId } });
      expect(payments).toHaveLength(1);
      expect(payments[0]).toMatchObject({ provider: "mock", amountCents: 100 });
    } finally {
      if (previous === undefined) delete process.env.TICKETING_PAYMENT_METHODS;
      else process.env.TICKETING_PAYMENT_METHODS = previous;
    }
  });

  it("rejects a disabled payment provider before reserving inventory or creating an order", async () => {
    const previous = process.env.TICKETING_PAYMENT_METHODS;
    vi.stubEnv("TICKETING_PAYMENT_METHODS", "mock");
    try {
      const before = await prisma.ticketInventoryPool.findUniqueOrThrow({ where: { id: ids.ratePool } });
      await expect(createTicketCheckout({
        eventId: ids.rateEvent,
        buyerName: "Unavailable Provider",
        buyerEmail: "disabled-provider@example.test",
        termsAccepted: true,
        paymentProvider: "bancontact",
        items: [{ ticketTypeId: ids.rateType, attendeeName: "Test Attendee", attendeeEmail: "" }],
      }, "disabled-provider-fingerprint")).rejects.toMatchObject({ code: "PAYMENT_UNAVAILABLE" });
      expect(await prisma.ticketOrder.count({ where: { eventId: ids.rateEvent, buyerEmail: "disabled-provider@example.test" } })).toBe(0);
      const after = await prisma.ticketInventoryPool.findUniqueOrThrow({ where: { id: ids.ratePool } });
      expect(after.reservedCount).toBe(before.reservedCount);
    } finally {
      if (previous === undefined) delete process.env.TICKETING_PAYMENT_METHODS;
      else process.env.TICKETING_PAYMENT_METHODS = previous;
    }
  });

  it("requires an account for a fully free public order", async () => {
    await expect(
      createTicketCheckout(
        {
          eventId: ids.rateEvent,
          buyerName: "Anonymous Free Buyer",
          buyerEmail: "free-anonymous@example.test",
          locale: "nl",
          termsAccepted: true,
          items: [
            {
              ticketTypeId: ids.rateFreeType,
              attendeeName: "Anonymous Attendee",
              attendeeEmail: "",
              answers: {},
            },
          ],
        },
        "anonymous-free-fingerprint"
      )
    ).rejects.toMatchObject({ code: "LOGIN_REQUIRED" });
  });

  it("caps valid free tickets per authenticated user across orders", async () => {
    vi.mocked(getSession).mockResolvedValue({
      user: {
        id: ids.user,
        name: "Integration Admin",
        email: `${ids.user}@example.test`,
        isSuperAdmin: false,
      },
    } as never);
    const items = (count: number, prefix: string) =>
      Array.from({ length: count }, (_, index) => ({
        ticketTypeId: ids.rateFreeType,
        attendeeName: `${prefix} ${index}`,
        attendeeEmail: "",
        answers: {},
      }));
    try {
      await createTicketCheckout(
        {
          eventId: ids.rateEvent,
          buyerName: "Authenticated Free Buyer",
          buyerEmail: `${ids.user}@example.test`,
          locale: "nl",
          termsAccepted: true,
          items: items(5, "First free attendee"),
        },
        "authenticated-free-fingerprint"
      );
      await expect(
        createTicketCheckout(
          {
            eventId: ids.rateEvent,
            buyerName: "Authenticated Free Buyer",
            buyerEmail: `${ids.user}@example.test`,
            locale: "nl",
            termsAccepted: true,
            items: items(4, "Second free attendee"),
          },
          "authenticated-free-fingerprint"
        )
      ).rejects.toMatchObject({ code: "FREE_TICKET_LIMIT" });
    } finally {
      vi.mocked(getSession).mockResolvedValue(null);
    }
  });

  it("closes a ticket type to guests the moment its audience changes", async () => {
    // De doelgroep is na het aanmaken aanpasbaar (het bewerkpaneel op
    // /admin/tickets/<id>/instellingen). Dat mag geen momentopname zijn: de
    // kassa moet de nieuwe waarde zien bij de volgende bestelling.
    const guestOrder = (email: string) =>
      createTicketCheckout(
        {
          eventId: ids.rateEvent,
          buyerName: "Guest Buyer",
          buyerEmail: email,
          locale: "nl",
          termsAccepted: true,
          items: [
            {
              ticketTypeId: ids.rateType,
              attendeeName: "Guest Attendee",
              attendeeEmail: "",
              answers: {},
            },
          ],
        },
        `audience-${email}`
      );

    try {
      await prisma.ticketType.update({
        where: { id: ids.rateType },
        data: { audience: "MEMBERS" },
      });
      await expect(guestOrder("audience-members@example.test")).rejects.toMatchObject({
        code: "LOGIN_REQUIRED",
      });

      await prisma.ticketType.update({
        where: { id: ids.rateType },
        data: { audience: "PUBLIC" },
      });
      const reopened = await guestOrder("audience-public@example.test");
      const order = await prisma.ticketOrder.findUniqueOrThrow({
        where: { id: reopened.orderId },
      });
      expect(order.status).toBe("PENDING_PAYMENT");
      expect(order.buyerUserId).toBeNull();

      // Erelidtickets verraden hun bestaan niet: wie het type toch meestuurt,
      // krijgt hetzelfde antwoord als bij een onbestaand type.
      await prisma.ticketType.update({
        where: { id: ids.rateType },
        data: { audience: "HONORARY" },
      });
      await expect(guestOrder("audience-honorary@example.test")).rejects.toMatchObject({
        code: "INVALID_TICKET_TYPE",
      });
    } finally {
      await prisma.ticketType.update({
        where: { id: ids.rateType },
        data: { audience: "PUBLIC" },
      });
    }
  });

  it("sells the member price only to a member, beside the regular price", async () => {
    const memberOrder = (email: string, memberPrice: boolean) =>
      createTicketCheckout(
        {
          eventId: ids.rateEvent,
          buyerName: "Member Price Buyer",
          buyerEmail: email,
          locale: "nl",
          termsAccepted: true,
          paymentProvider: "mock",
          items: [
            { ticketTypeId: ids.rateType, memberPrice, attendeeName: "Member Attendee", attendeeEmail: "" },
            { ticketTypeId: ids.rateType, attendeeName: "Friend Attendee", attendeeEmail: "" },
          ],
        },
        `member-price-${email}`
      );

    await prisma.ticketType.update({ where: { id: ids.rateType }, data: { memberPriceCents: 60 } });
    try {
      await expect(memberOrder("member-price-guest@example.test", true)).rejects.toMatchObject({
        code: "LOGIN_REQUIRED",
      });

      vi.mocked(getSession).mockResolvedValue({
        user: { id: ids.user, name: "Integration Admin", email: `${ids.user}@example.test`, isSuperAdmin: false },
      } as never);
      await expect(memberOrder("member-price-nonmember@example.test", true)).rejects.toMatchObject({
        code: "MEMBERSHIP_REQUIRED",
      });

      // Een student van de faculteit is lid, zie lib/membership.
      await prisma.user.update({ where: { id: ids.user }, data: { firwStudent: true } });
      const checkout = await memberOrder("member-price-member@example.test", true);
      const order = await prisma.ticketOrder.findUniqueOrThrow({
        where: { id: checkout.orderId },
        include: { items: { orderBy: { unitPriceCents: "asc" } } },
      });
      expect(order.totalCents).toBe(160);
      expect(order.items.map((item) => [item.ticketTypeName, item.unitPriceCents, item.memberPrice])).toEqual([
        ["Limiettest (lid)", 60, true],
        ["Limiettest (niet-lid)", 100, false],
      ]);

      // Een ticket dat al enkel voor leden is, heeft geen ledenprijs naast zich.
      await prisma.ticketType.update({ where: { id: ids.rateType }, data: { audience: "MEMBERS" } });
      await expect(memberOrder("member-price-members-only@example.test", true)).rejects.toMatchObject({
        code: "INVALID_TICKET_TYPE",
      });
    } finally {
      vi.mocked(getSession).mockResolvedValue(null);
      await prisma.user.update({ where: { id: ids.user }, data: { firwStudent: false } });
      await prisma.ticketType.update({
        where: { id: ids.rateType },
        data: { audience: "PUBLIC", memberPriceCents: null },
      });
    }
  });

  it("keeps the non-member seats closed until their own start", async () => {
    const order = (email: string, items: Array<{ memberPrice?: boolean }>) =>
      createTicketCheckout(
        {
          eventId: ids.rateEvent,
          buyerName: "Delay Buyer",
          buyerEmail: email,
          locale: "nl",
          termsAccepted: true,
          paymentProvider: "mock",
          items: items.map((item, index) => ({
            ticketTypeId: ids.rateType,
            memberPrice: item.memberPrice ?? false,
            attendeeName: `Delay Attendee ${index + 1}`,
            attendeeEmail: "",
          })),
        },
        `non-member-delay-${email}`
      );

    // De verkoop loopt al een uur; niet-leden mogen pas na twee uur.
    await prisma.ticketEvent.update({
      where: { id: ids.rateEvent },
      data: { salesStartAt: new Date(Date.now() - 60 * 60_000) },
    });
    await prisma.ticketType.update({
      where: { id: ids.rateType },
      data: { memberPriceCents: 60, nonMemberDelayMinutes: 120 },
    });
    try {
      await expect(order("delay-guest@example.test", [{}])).rejects.toMatchObject({
        code: "INVALID_TICKET_TYPE",
      });

      vi.mocked(getSession).mockResolvedValue({
        user: { id: ids.user, name: "Integration Admin", email: `${ids.user}@example.test`, isSuperAdmin: false },
      } as never);
      await prisma.user.update({ where: { id: ids.user }, data: { firwStudent: true } });
      // Een lid koopt al aan de ledenprijs, maar het ticket voor een vriend
      // (de gewone prijs, een niet-ledenplaats) wacht mee.
      await expect(
        order("delay-member-friend@example.test", [{ memberPrice: true }, {}])
      ).rejects.toMatchObject({ code: "INVALID_TICKET_TYPE" });
      const checkout = await order("delay-member@example.test", [{ memberPrice: true }]);
      const created = await prisma.ticketOrder.findUniqueOrThrow({
        where: { id: checkout.orderId },
        include: { items: true },
      });
      expect(created.items.map((item) => [item.unitPriceCents, item.memberSeat])).toEqual([[60, true]]);

      // Zonder ledenprijs neemt een lid een ledenplaats en wacht het niet. Met een
      // eigen lid: `ids.user` kocht hierboven al zijn ene ticket in de
      // voorverkoop, en sinds de limiet per account (`accountOrderMax`) weigert
      // een tweede bestelling in de voorverkoop terecht met ACCOUNT_TICKET_LIMIT.
      const plainMember = randomUUID();
      await prisma.user.create({
        data: {
          id: plainMember,
          name: "Plain Member",
          email: `${plainMember}@example.test`,
          active: true,
          firwStudent: true,
        },
      });
      vi.mocked(getSession).mockResolvedValue({
        user: { id: plainMember, name: "Plain Member", email: `${plainMember}@example.test`, isSuperAdmin: false },
      } as never);
      await prisma.ticketType.update({ where: { id: ids.rateType }, data: { memberPriceCents: null } });
      await expect(order("delay-member-plain@example.test", [{}])).resolves.toMatchObject({
        orderId: expect.any(String),
      });
    } finally {
      vi.mocked(getSession).mockResolvedValue(null);
      await prisma.user.update({ where: { id: ids.user }, data: { firwStudent: false } });
      await prisma.ticketEvent.update({ where: { id: ids.rateEvent }, data: { salesStartAt: null } });
      await prisma.ticketType.update({
        where: { id: ids.rateType },
        data: { memberPriceCents: null, nonMemberDelayMinutes: null },
      });
    }
  });

  it("sells one ticket at the honorary price per honorary member", async () => {
    // Een eigen account, zoals de test hieronder: `ids.user` heeft op dit event
    // al tickets uit de tests hierboven, en die tellen sinds `maxTicketsPerAccount`
    // mee (per account, over de bestellingen heen). Twee tickets erbij kwamen dan
    // boven het maximum van acht, en de bestelling faalde op ACCOUNT_TICKET_LIMIT
    // in plaats van te tonen wat deze test nagaat.
    const honoraryUser = randomUUID();
    await prisma.user.create({
      data: {
        id: honoraryUser,
        name: "Honorary Buyer",
        email: `${honoraryUser}@example.test`,
        active: true,
      },
    });
    const honoraryOrder = (email: string, flag: "honoraryPrice" | "honoraryFree") =>
      createTicketCheckout(
        {
          eventId: ids.rateEvent,
          buyerName: "Honorary Buyer",
          buyerEmail: email,
          locale: "nl",
          termsAccepted: true,
          paymentProvider: "mock",
          items: [
            { ticketTypeId: ids.rateType, [flag]: true, attendeeName: "Honorary Attendee", attendeeEmail: "" },
            { ticketTypeId: ids.rateType, attendeeName: "Friend Attendee", attendeeEmail: "" },
          ],
        },
        `honorary-price-${email}`
      );

    await prisma.ticketType.update({ where: { id: ids.rateType }, data: { honoraryPriceCents: 40 } });
    vi.mocked(getSession).mockResolvedValue({
      user: { id: honoraryUser, name: "Honorary Buyer", email: `${honoraryUser}@example.test`, isSuperAdmin: false },
    } as never);
    try {
      // Geen erelid: de prijs bestaat voor hem niet.
      await expect(honoraryOrder("honorary-nobody@example.test", "honoraryPrice")).rejects.toMatchObject({
        code: "INVALID_TICKET_TYPE",
      });

      await prisma.user.update({ where: { id: honoraryUser }, data: { honoraryMember: true } });
      const checkout = await honoraryOrder("honorary-first@example.test", "honoraryPrice");
      const order = await prisma.ticketOrder.findUniqueOrThrow({
        where: { id: checkout.orderId },
        include: { items: { orderBy: { unitPriceCents: "asc" } } },
      });
      expect(order.totalCents).toBe(140);
      // Een erelid telt als lid van de kring (`userIsMember`): zijn gewone
      // ticket neemt dan een ledenplaats, zoals bij elk lid op een type zonder
      // ledenprijs (`isMemberSeat`).
      expect(order.items.map((item) => [item.ticketTypeName, item.unitPriceCents, item.honoraryPrice, item.memberSeat])).toEqual([
        ["Limiettest (erelid)", 40, true, true],
        ["Limiettest", 100, false, true],
      ]);

      // Eén per erelid per event, ook onder de oude naam van een shop die nog openstond.
      await expect(honoraryOrder("honorary-second@example.test", "honoraryPrice")).rejects.toMatchObject({
        code: "HONORARY_PRICE_USED",
      });
      await expect(honoraryOrder("honorary-legacy@example.test", "honoraryFree")).rejects.toMatchObject({
        code: "HONORARY_PRICE_USED",
      });
    } finally {
      vi.mocked(getSession).mockResolvedValue(null);
      await prisma.ticketType.update({ where: { id: ids.rateType }, data: { honoraryPriceCents: null } });
    }
  });

  it("sells an honorary member one ticket in total when the event asks for it", async () => {
    // Een eigen erelid: de test hierboven laat bestellingen van `ids.user` op
    // dit event staan, en die zouden hier al als "heeft een ticket" tellen.
    const honoraryUser = randomUUID();
    await prisma.user.create({
      data: {
        id: honoraryUser,
        name: "Honorary One",
        email: `${honoraryUser}@example.test`,
        active: true,
        honoraryMember: true,
      },
    });
    const order = (email: string, count: number) =>
      createTicketCheckout(
        {
          eventId: ids.rateEvent,
          buyerName: "Honorary One",
          buyerEmail: email,
          locale: "nl",
          termsAccepted: true,
          paymentProvider: "mock",
          items: Array.from({ length: count }, (_, index) => ({
            ticketTypeId: ids.rateType,
            attendeeName: `Attendee ${index + 1}`,
            attendeeEmail: "",
          })),
        },
        `honorary-one-${email}`
      );

    vi.mocked(getSession).mockResolvedValue({
      user: { id: honoraryUser, name: "Honorary One", email: `${honoraryUser}@example.test`, isSuperAdmin: false },
    } as never);
    await prisma.ticketEvent.update({ where: { id: ids.rateEvent }, data: { honoraryOneTicket: true } });
    try {
      // Twee in één bestelling kan niet, ook niet aan de gewone prijs.
      await expect(order("honorary-one-pair@example.test", 2)).rejects.toMatchObject({
        code: "HONORARY_TICKET_LIMIT",
      });
      await expect(order("honorary-one-first@example.test", 1)).resolves.toMatchObject({
        orderId: expect.any(String),
      });
      // En een tweede bestelling ook niet: de grens loopt over de bestellingen heen.
      await expect(order("honorary-one-second@example.test", 1)).rejects.toMatchObject({
        code: "HONORARY_TICKET_LIMIT",
      });

      // Zonder het vinkje koopt hetzelfde erelid gewoon bij voor vrienden.
      await prisma.ticketEvent.update({ where: { id: ids.rateEvent }, data: { honoraryOneTicket: false } });
      await expect(order("honorary-one-friends@example.test", 2)).resolves.toMatchObject({
        orderId: expect.any(String),
      });
    } finally {
      vi.mocked(getSession).mockResolvedValue(null);
      await prisma.ticketEvent.update({ where: { id: ids.rateEvent }, data: { honoraryOneTicket: false } });
    }
  });

  it("limits logged-in accounts to one own ticket in presale, lifts it at public sale, and holds max 1 per account", async () => {
    const accountUser = randomUUID();
    const accountEmail = `${accountUser}@example.test`;
    await prisma.user.create({
      data: {
        id: accountUser,
        name: "Single Ticket Account",
        email: accountEmail,
        active: true,
        honoraryMember: true,
      },
    });
    const order = (name: string, email: string, count = 1) =>
      createTicketCheckout(
        {
          eventId: ids.rateEvent,
          buyerName: name,
          buyerEmail: email,
          locale: "nl",
          termsAccepted: true,
          paymentProvider: "mock",
          items: Array.from({ length: count }, () => ({
            ticketTypeId: ids.rateType,
            attendeeName: name,
            attendeeEmail: email,
          })),
        },
        `account-limit-${email}`
      );

    vi.mocked(getSession).mockResolvedValue({
      user: { id: accountUser, name: "Single Ticket Account", email: accountEmail, isSuperAdmin: false },
    } as never);
    // 1. Tijdens voorverkoop mag zelfs op een event met maxTicketsPerOrder=8 maar 1 ticket, en enkel voor jezelf.
    await prisma.ticketEvent.update({
      where: { id: ids.rateEvent },
      data: {
        salesStartAt: new Date(Date.now() + 24 * 3600_000),
        presaleLeadMinutes: 48 * 60,
        maxTicketsPerAccount: 8,
      },
    });
    try {
      await expect(order("Single Ticket Account", accountEmail, 2)).rejects.toMatchObject({
        code: "PRESALE_SELF_ONLY",
      });
      await expect(order("Friend Name", "friend@example.test", 1)).rejects.toMatchObject({
        code: "PRESALE_SELF_ONLY",
      });
      const first = await order("Single Ticket Account", accountEmail, 1);
      await expect(order("Single Ticket Account", accountEmail, 1)).rejects.toMatchObject({
        code: "ACCOUNT_TICKET_LIMIT",
      });

      // 2. Zodra de verkoop voor iedereen open is, valt de grens weg: hetzelfde
      // account koopt weer meerdere tickets, ook voor iemand anders.
      await expirePendingOrder(first.orderId);
      await prisma.ticketEvent.update({
        where: { id: ids.rateEvent },
        data: { salesStartAt: null, presaleLeadMinutes: null },
      });
      const open = await createTicketCheckout(
        {
          eventId: ids.rateEvent,
          buyerName: "Single Ticket Account",
          buyerEmail: accountEmail,
          locale: "nl",
          termsAccepted: true,
          paymentProvider: "mock",
          items: [
            { ticketTypeId: ids.rateType, attendeeName: "Single Ticket Account", attendeeEmail: accountEmail },
            { ticketTypeId: ids.rateType, attendeeName: "Friend Name", attendeeEmail: "friend@example.test" },
          ],
        },
        `account-limit-${accountEmail}`
      );
      await expirePendingOrder(open.orderId);

      // 3. Bij maxTicketsPerAccount=1 in de publieke verkoop: de eerste lukt, een
      // tweede bestelling op hetzelfde account wordt geweigerd.
      await prisma.ticketEvent.update({
        where: { id: ids.rateEvent },
        data: { maxTicketsPerAccount: 1 },
      });
      await expect(order("Single Ticket Account", accountEmail, 1)).resolves.toMatchObject({
        orderId: expect.any(String),
      });
      await expect(order("Single Ticket Account", accountEmail, 1)).rejects.toMatchObject({
        code: "ACCOUNT_TICKET_LIMIT",
      });
    } finally {
      vi.mocked(getSession).mockResolvedValue(null);
      await prisma.ticketEvent.update({
        where: { id: ids.rateEvent },
        data: { salesStartAt: null, presaleLeadMinutes: null, maxTicketsPerAccount: 8 },
      });
    }
  });

  it("fulfills a Mollie webhook once and deduplicates its retry", async () => {
    const accessExpiresAt = new Date("2027-06-20T00:00:00.000Z");
    const access = createOrderAccessToken(ids.mollieOrder, accessExpiresAt);
    await prisma.$transaction(async (tx) => {
      await reserveInventory(tx, ids.rateEvent, quantitiesByPool([{ inventoryPoolId: ids.ratePool }]));
      await tx.ticketOrder.create({
        data: {
          id: ids.mollieOrder,
          eventId: ids.rateEvent,
          reference: `VTK-MOLLIE-${ids.mollieOrder}`,
          accessTokenHash: secureTokenHash(access),
          accessExpiresAt,
          buyerName: "Mollie Buyer",
          buyerEmail: "mollie@example.test",
          subtotalCents: 100,
          totalCents: 100,
          reservationExpiresAt: new Date("2027-05-01T00:00:00.000Z"),
          termsAcceptedAt: new Date(),
          items: {
            create: {
              id: ids.mollieItem,
              ticketTypeId: ids.rateType,
              inventoryPoolId: ids.ratePool,
              ticketTypeCode: "RATE",
              ticketTypeName: "Limiettest",
              unitPriceCents: 100,
              totalCents: 100,
              attendeeName: "Mollie Attendee",
            },
          },
          payments: {
            create: {
              id: ids.molliePayment,
              provider: "mollie",
              providerCheckoutId: ids.molliePaymentRef,
              idempotencyKey: `${ids.mollieOrder}:1`,
              status: "PENDING",
              amountCents: 100,
              currency: "EUR",
            },
          },
        },
      });
    });

    // The webhook re-fetches the authoritative payment from Mollie; stub that
    // network call to return a paid payment for our order.
    const molliePaymentPayload = {
      id: ids.molliePaymentRef,
      status: "paid",
      amount: { currency: "EUR", value: "1.00" },
      amountRefunded: { currency: "EUR", value: "0.00" },
      metadata: { vtk_order_id: ids.mollieOrder, vtk_order_number: ids.mollieOrder },
    };
    // Return a fresh Response per call: the webhook is invoked twice (original +
    // dedup retry), and a single shared Response can only have its body read once.
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () =>
          new Response(JSON.stringify(molliePaymentPayload), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
      );

    // Mollie posts application/x-www-form-urlencoded with only the payment id.
    const webhookRequest = () =>
      new Request("http://localhost/api/tickets/mollie/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ id: ids.molliePaymentRef }).toString(),
      });

    try {
      expect((await processMollieWebhook(webhookRequest())).status).toBe(200);
      expect(await prisma.ticketOrder.findUnique({ where: { id: ids.mollieOrder } })).toMatchObject({
        status: "PAID",
      });
      expect(await prisma.ticketPayment.findUnique({ where: { id: ids.molliePayment } })).toMatchObject({
        status: "SUCCEEDED",
        providerPaymentId: ids.molliePaymentRef,
      });
      expect(await prisma.ticket.count({ where: { orderItemId: ids.mollieItem, status: "VALID" } })).toBe(1);

      const duplicate = await processMollieWebhook(webhookRequest());
      expect(duplicate.status).toBe(200);
      expect(await duplicate.json()).toMatchObject({ received: true, duplicate: true });
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("keeps payment and refund races internally consistent", async () => {
    const refundId = randomUUID();
    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { orderItemId: ids.mollieItem },
    });
    await prisma.$transaction([
      prisma.ticket.update({
        where: { id: ticket.id },
        data: { status: "VOID", voidedAt: new Date() },
      }),
      prisma.ticketRefund.create({
        data: {
          id: refundId,
          orderId: ids.mollieOrder,
          paymentId: ids.molliePayment,
          provider: "mollie",
          idempotencyKey: refundId,
          amountCents: 100,
          currency: "EUR",
          requestedById: ids.user,
          items: { create: { orderItemId: ids.mollieItem, amountCents: 100 } },
        },
      }),
    ]);
    await Promise.allSettled([
      completeTicketRefund(refundId, `re_${refundId}`),
      failTicketRefund(refundId, `re_${refundId}`),
    ]);
    expect(await prisma.ticketRefund.findUnique({ where: { id: refundId } })).toMatchObject({
      status: "SUCCEEDED",
    });
    expect(await prisma.ticket.findUnique({ where: { id: ticket.id } })).toMatchObject({
      status: "REFUNDED",
    });

    const raceOrderId = randomUUID();
    const raceItemId = randomUUID();
    const racePaymentId = randomUUID();
    const accessExpiresAt = new Date("2027-06-20T00:00:00.000Z");
    const access = createOrderAccessToken(raceOrderId, accessExpiresAt);
    const poolBefore = await prisma.ticketInventoryPool.findUniqueOrThrow({ where: { id: ids.ratePool } });
    await prisma.$transaction(async (tx) => {
      await reserveInventory(tx, ids.rateEvent, quantitiesByPool([{ inventoryPoolId: ids.ratePool }]));
      await tx.ticketOrder.create({
        data: {
          id: raceOrderId,
          eventId: ids.rateEvent,
          reference: `VTK-RACE-${raceOrderId}`,
          accessTokenHash: secureTokenHash(access),
          accessExpiresAt,
          buyerName: "Race Buyer",
          buyerEmail: "race@example.test",
          subtotalCents: 100,
          totalCents: 100,
          reservationExpiresAt: new Date("2027-05-01T00:00:00.000Z"),
          termsAcceptedAt: new Date(),
          items: {
            create: {
              id: raceItemId,
              ticketTypeId: ids.rateType,
              inventoryPoolId: ids.ratePool,
              ticketTypeCode: "RATE",
              ticketTypeName: "Limiettest",
              unitPriceCents: 100,
              totalCents: 100,
              attendeeName: "Race Attendee",
            },
          },
          payments: {
            create: {
              id: racePaymentId,
              provider: "mollie",
              providerCheckoutId: `tr_race_${raceOrderId.replace(/-/g, "").slice(0, 10)}`,
              idempotencyKey: `${raceOrderId}:1`,
              status: "PENDING",
              amountCents: 100,
            },
          },
        },
      });
    });
    await Promise.allSettled([
      fulfillPaidOrder({
        orderId: raceOrderId,
        provider: "mollie",
        providerPaymentId: `tr_race_${raceOrderId.replace(/-/g, "").slice(0, 10)}`,
        providerCheckoutId: `tr_race_${raceOrderId.replace(/-/g, "").slice(0, 10)}`,
        amountCents: 100,
        currency: "EUR",
      }),
      expirePendingOrder(raceOrderId),
    ]);
    const raceOrder = await prisma.ticketOrder.findUniqueOrThrow({ where: { id: raceOrderId } });
    expect(["PAID", "EXPIRED"]).toContain(raceOrder.status);
    const poolAfter = await prisma.ticketInventoryPool.findUniqueOrThrow({ where: { id: ids.ratePool } });
    expect(poolAfter.reservedCount).toBe(poolBefore.reservedCount);
    expect(poolAfter.soldCount - poolBefore.soldCount).toBe(raceOrder.status === "PAID" ? 1 : 0);
    expect(await prisma.ticket.count({ where: { orderItemId: raceItemId } })).toBe(
      raceOrder.status === "PAID" ? 1 : 0
    );
  });

  // Maakt de ticket-PDF's aan: op de CI-runner al ~4 s, dicht bij de 5 s van
  // vitest. Een ruimere grens, zodat een trage runner geen valse fout geeft.
  it("issues a free order atomically and supports a complete refund", async () => {
    const expires = new Date("2027-04-20T00:00:00.000Z");
    const access = createOrderAccessToken(ids.issuedOrder, expires);
    await prisma.ticketOrder.create({
      data: {
        id: ids.issuedOrder,
        eventId: ids.event,
        reference: `VTK-INT-${ids.issuedOrder}`,
        accessTokenHash: secureTokenHash(access),
        accessExpiresAt: expires,
        buyerName: "Test Buyer",
        buyerEmail: "buyer@example.test",
        status: "PENDING_PAYMENT",
        subtotalCents: 0,
        totalCents: 0,
        reservationExpiresAt: new Date("2027-03-01T00:00:00.000Z"),
        termsAcceptedAt: new Date(),
        items: {
          create: {
            id: ids.issuedItem,
            ticketTypeId: ids.type,
            inventoryPoolId: ids.pool,
            ticketTypeCode: "FREE",
            ticketTypeName: "Gratis",
            unitPriceCents: 0,
            totalCents: 0,
            attendeeName: "Test Attendee",
            attendeeEmail: "attendee@example.test",
          },
        },
        payments: {
          create: {
            provider: "free",
            idempotencyKey: `${ids.issuedOrder}:1`,
            status: "CREATED",
            amountCents: 0,
          },
        },
      },
    });
    await prisma.ticketEvent.update({
      where: { id: ids.event },
      data: {
        settings: {
          ticketDesign: {
            published: {
              template: "POSTER_ARTWORK",
              backgroundColor: "#F8F8F5",
              accentColor: "#123456",
              textColor: "#0A0F1F",
              revision: 4,
              publishedAt: "2027-01-01T00:00:00.000Z",
            },
          },
        },
      },
    });
    await fulfillPaidOrder({
      orderId: ids.issuedOrder,
      provider: "free",
      providerPaymentId: `free_${ids.issuedOrder}`,
      amountCents: 0,
      currency: "EUR",
    });
    expect(await prisma.ticketOrder.findUnique({ where: { id: ids.issuedOrder } })).toMatchObject({
      status: "PAID",
      totalCents: 0,
    });
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: ids.pool } })).toMatchObject({
      reservedCount: 0,
      soldCount: 1,
    });
    const issuedTicket = await prisma.ticket.findUniqueOrThrow({ where: { orderItemId: ids.issuedItem } });
    expect(issuedTicket).toMatchObject({ status: "VALID", designSnapshot: { template: "POSTER_ARTWORK", revision: 4 } });

    const refund = await requestTicketRefund({
      eventId: ids.event,
      orderId: ids.issuedOrder,
      orderItemIds: [ids.issuedItem],
      requestedById: ids.user,
      reason: "Integration test",
    });
    expect(refund.status).toBe("SUCCEEDED");
    expect(await prisma.ticketOrder.findUnique({ where: { id: ids.issuedOrder } })).toMatchObject({
      status: "REFUNDED",
      refundedCents: 0,
    });
    expect(await prisma.ticket.count({ where: { orderItemId: ids.issuedItem, status: "REFUNDED" } })).toBe(1);
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: ids.pool } })).toMatchObject({
      reservedCount: 0,
      soldCount: 0,
    });

    const message = await prisma.ticketOutboxMessage.findFirstOrThrow({ where: { orderId: ids.issuedOrder } });
    await prisma.ticketOutboxMessage.update({
      where: { id: message.id },
      data: { status: "PROCESSING", lockedAt: new Date(Date.now() - 10 * 60_000), lockedBy: "dead-worker" },
    });
    const processed = await processTicketOutbox(5);
    expect(processed.failed).toBe(0);
    expect(processed.sent).toBeGreaterThanOrEqual(1);
    expect(await prisma.ticketOutboxMessage.findUnique({ where: { id: message.id } })).toMatchObject({
      status: "SENT",
    });
  }, 20_000);

  it("removes one attendee of a multi-ticket order and leaves the others valid", async () => {
    const poolId = randomUUID();
    const typeId = randomUUID();
    const orderId = randomUUID();
    const itemIds = [randomUUID(), randomUUID(), randomUUID()];
    await prisma.ticketInventoryPool.create({
      // De drie plaatsen van de bestelling hieronder staan al gereserveerd,
      // zoals na een checkout.
      data: { id: poolId, eventId: ids.event, code: `VOID-${poolId}`, nameNl: "Intrekken", capacity: 5, reservedCount: 3 },
    });
    await prisma.ticketType.create({
      data: {
        id: typeId,
        eventId: ids.event,
        inventoryPoolId: poolId,
        code: `VOID-${typeId}`,
        nameNl: "Voorverkoop",
        unitPriceCents: 0,
      },
    });
    const expires = new Date("2027-04-20T00:00:00.000Z");
    await prisma.ticketOrder.create({
      data: {
        id: orderId,
        eventId: ids.event,
        reference: `VTK-INT-${orderId}`,
        accessTokenHash: secureTokenHash(createOrderAccessToken(orderId, expires)),
        accessExpiresAt: expires,
        buyerName: "Te Gulle Koper",
        buyerEmail: "buyer@example.test",
        status: "PENDING_PAYMENT",
        subtotalCents: 0,
        totalCents: 0,
        reservationExpiresAt: new Date("2027-03-01T00:00:00.000Z"),
        termsAcceptedAt: new Date(),
        items: {
          create: itemIds.map((id, index) => ({
            id,
            ticketTypeId: typeId,
            inventoryPoolId: poolId,
            ticketTypeCode: `VOID-${typeId}`,
            ticketTypeName: "Voorverkoop",
            unitPriceCents: 0,
            totalCents: 0,
            attendeeName: `Deelnemer ${index}`,
          })),
        },
        payments: {
          create: { provider: "free", idempotencyKey: `${orderId}:1`, status: "CREATED", amountCents: 0 },
        },
      },
    });
    await fulfillPaidOrder({
      orderId,
      provider: "free",
      providerPaymentId: `free_${orderId}`,
      amountCents: 0,
      currency: "EUR",
    });
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: poolId } })).toMatchObject({ soldCount: 3 });

    await voidTicketWithoutRefund({ eventId: ids.event, orderItemId: itemIds[1], actorUserId: ids.user });

    const tickets = await prisma.ticket.findMany({ where: { orderItemId: { in: itemIds } } });
    const statusOf = (itemId: string) => tickets.find((ticket) => ticket.orderItemId === itemId)?.status;
    expect(statusOf(itemIds[0])).toBe("VALID");
    expect(statusOf(itemIds[1])).toBe("VOID");
    expect(statusOf(itemIds[2])).toBe("VALID");
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: poolId } })).toMatchObject({ soldCount: 2 });
    // Geen geld terug: de bestelling blijft betaald, zonder terugbetaling.
    expect(await prisma.ticketOrder.findUnique({ where: { id: orderId } })).toMatchObject({
      status: "PAID",
      refundedCents: 0,
    });
    expect(await prisma.ticketRefund.count({ where: { orderId } })).toBe(0);

    // De mail aan de koper gaat langs de outbox, met de reden erin.
    const cancelMail = await prisma.ticketOutboxMessage.create({
      data: {
        eventId: ids.event,
        orderId,
        type: TICKET_CANCELLED,
        dedupeKey: `ticket-cancelled:${itemIds[1]}`,
        recipient: "buyer@example.test",
        payload: { orderItemId: itemIds[1], reason: "Voor iemand anders gekocht.", refundCents: null },
      },
    });
    const delivered = await processTicketOutbox(10);
    expect(delivered.failed).toBe(0);
    expect(await prisma.ticketOutboxMessage.findUnique({ where: { id: cancelMail.id } })).toMatchObject({
      status: "SENT",
    });

    // Twee keer intrekken geeft de plaats geen tweede keer vrij.
    await expect(
      voidTicketWithoutRefund({ eventId: ids.event, orderItemId: itemIds[1], actorUserId: ids.user })
    ).rejects.toThrow("TICKET_NOT_VALID");
    // Een ingetrokken ticket kan daarna niet meer terugbetaald worden.
    await expect(
      requestTicketRefund({
        eventId: ids.event,
        orderId,
        orderItemIds: [itemIds[1]],
        requestedById: ids.user,
      })
    ).rejects.toThrow("TICKET_NOT_REFUNDABLE");
    // Een ingecheckt ticket blijft staan.
    await prisma.ticket.updateMany({ where: { orderItemId: itemIds[2] }, data: { checkedInAt: new Date() } });
    await expect(
      voidTicketWithoutRefund({ eventId: ids.event, orderItemId: itemIds[2], actorUserId: ids.user })
    ).rejects.toThrow("TICKET_ALREADY_CHECKED_IN");
    // Een ticket van een ander event is hier onvindbaar.
    await expect(
      voidTicketWithoutRefund({ eventId: ids.otherEvent, orderItemId: itemIds[0], actorUserId: ids.user })
    ).rejects.toThrow("ATTENDEE_NOT_FOUND");
  });

  it("rejects cross-event scan references at the foreign key boundary", async () => {
    const foreignGate = await prisma.ticketGate.create({
      data: { eventId: ids.otherEvent, code: "OTHER", name: "Andere ingang" },
    });
    await expect(
      prisma.ticketScanLog.create({
        data: {
          eventId: ids.event,
          gateId: foreignGate.id,
          clientScanId: randomUUID(),
          result: "INVALID",
        },
      })
    ).rejects.toThrow();
  });

  it("rejects cross-order financial and answer references", async () => {
    const otherOrderId = randomUUID();
    const otherPaymentId = randomUUID();
    const expires = new Date("2027-04-20T00:00:00.000Z");
    const access = createOrderAccessToken(otherOrderId, expires);
    await prisma.ticketOrder.create({
      data: {
        id: otherOrderId,
        eventId: ids.otherEvent,
        reference: `VTK-OTHER-${otherOrderId}`,
        accessTokenHash: secureTokenHash(access),
        accessExpiresAt: expires,
        buyerName: "Other Buyer",
        buyerEmail: "other@example.test",
        subtotalCents: 0,
        totalCents: 0,
        reservationExpiresAt: new Date("2027-03-01T00:00:00.000Z"),
        termsAcceptedAt: new Date(),
      },
    });
    await prisma.ticketPayment.create({
      data: {
        id: otherPaymentId,
        orderId: otherOrderId,
        provider: "free",
        idempotencyKey: `${otherOrderId}:1`,
        amountCents: 0,
      },
    });

    await expect(
      prisma.ticketRefund.create({
        data: {
          orderId: ids.issuedOrder,
          paymentId: otherPaymentId,
          provider: "free",
          idempotencyKey: randomUUID(),
          amountCents: 0,
        },
      })
    ).rejects.toThrow();

    const issuedRefund = await prisma.ticketRefund.findFirstOrThrow({
      where: { orderId: ids.issuedOrder },
    });
    await expect(
      prisma.ticketRefundItem.create({
        data: {
          orderId: otherOrderId,
          refundId: issuedRefund.id,
          orderItemId: ids.issuedItem,
          amountCents: 0,
        },
      })
    ).rejects.toThrow();

    const foreignQuestion = await prisma.ticketQuestion.create({
      data: {
        eventId: ids.otherEvent,
        code: `FOREIGN_${randomUUID()}`,
        labelNl: "Andere vraag",
        type: "SHORT_TEXT",
      },
    });
    await expect(
      prisma.ticketOrderItemAnswer.create({
        data: {
          eventId: ids.event,
          orderItemId: ids.issuedItem,
          questionId: foreignQuestion.id,
          questionCode: foreignQuestion.code,
          questionLabel: foreignQuestion.labelNl,
          value: "onmogelijk",
        },
      })
    ).rejects.toThrow();
  });
  /**
   * De twee logboeken zijn append-only, met een trigger in de databank. Die
   * trigger was een tijd strenger dan de site zelf: hij liet enkel `actorUserId`
   * op NULL zetten, terwijl een wisverzoek ook het IP-adres en de metadata
   * leegschrijft en een event zonder één bestelling zijn logboek meeneemt. Een
   * account met één ticketlogregel raakte daardoor niet gewist.
   *
   * Deze test houdt beide kanten vast: wat een wisverzoek nodig heeft mag, en
   * wat er gebeurd is blijft staan.
   */
  it("wist en anonimiseert een logregel, maar laat ze nooit herschrijven", async () => {
    const emptyEventId = randomUUID();
    await prisma.ticketEvent.create({
      data: {
        id: emptyEventId,
        ownerGroupId: ids.group,
        slug: `integration-empty-${emptyEventId}`,
        titleNl: "Integratie zonder bestellingen",
        startsAt: new Date("2027-06-20T19:00:00.000Z"),
        endsAt: new Date("2027-06-21T01:00:00.000Z"),
        createdById: ids.user,
      },
    });

    const log = await prisma.ticketAuditLog.create({
      data: {
        eventId: emptyEventId,
        actorUserId: ids.user,
        action: "EVENT_CREATED",
        entityType: "TicketEvent",
        ipAddress: "10.0.0.1",
        metadata: { who: "integratie" },
      },
    });

    // Een account wissen (lib/privacy/account.ts) en de bewaartermijnen
    // (lib/privacy/retention.ts) schrijven precies deze drie velden leeg.
    await expect(
      prisma.ticketAuditLog.update({
        where: { id: log.id },
        data: { actorUserId: null, ipAddress: null, metadata: { purged: true } },
      })
    ).resolves.toMatchObject({ actorUserId: null, ipAddress: null });

    // Wat er gebeurd is, en met welke inhoud, blijft onaanraakbaar.
    await expect(
      prisma.ticketAuditLog.update({ where: { id: log.id }, data: { action: "EVENT_DELETED" } })
    ).rejects.toThrow(/append-only/);
    await expect(
      prisma.ticketAuditLog.update({
        where: { id: log.id },
        data: { metadata: { who: "iemand anders" } },
      })
    ).rejects.toThrow(/append-only/);

    // Een event waar ooit besteld is, houdt zijn logboek. `ids.event` draagt de
    // bestellingen van de tests hierboven; zonder die bestelling zou deze regel
    // wél mogen verdwijnen, en dan test dit niets.
    expect(await prisma.ticketOrder.count({ where: { eventId: ids.event } })).toBeGreaterThan(0);
    const soldLog = await prisma.ticketAuditLog.create({
      data: { eventId: ids.event, action: "EVENT_CREATED", entityType: "TicketEvent" },
    });
    await expect(prisma.ticketAuditLog.deleteMany({ where: { id: soldLog.id } })).rejects.toThrow(
      /append-only/
    );

    // Een event zonder één bestelling mag weg, en dan gaan het logboek en de
    // scanlijnen mee (`deleteTicketEventAction`).
    const scan = await prisma.ticketScanLog.create({
      data: { eventId: emptyEventId, clientScanId: randomUUID(), result: "ACCEPTED" },
    });
    await expect(
      prisma.ticketScanLog.deleteMany({ where: { id: scan.id } })
    ).resolves.toMatchObject({ count: 1 });
    await expect(prisma.ticketAuditLog.deleteMany({ where: { id: log.id } })).resolves.toMatchObject(
      { count: 1 }
    );
  });

  it("issues a ticket by hand and moves it to another type without touching the money", async () => {
    const poolA = randomUUID();
    const poolB = randomUUID();
    const typeA = randomUUID();
    const typeB = randomUUID();
    await prisma.ticketInventoryPool.createMany({
      data: [
        { id: poolA, eventId: ids.event, code: `MAN-A-${poolA}`, nameNl: "Manueel A", capacity: 2 },
        { id: poolB, eventId: ids.event, code: `MAN-B-${poolB}`, nameNl: "Manueel B", capacity: 1 },
      ],
    });
    await prisma.ticketType.createMany({
      data: [
        { id: typeA, eventId: ids.event, inventoryPoolId: poolA, code: `MAN-A-${typeA}`, nameNl: "Inkom", unitPriceCents: 500 },
        { id: typeB, eventId: ids.event, inventoryPoolId: poolB, code: `MAN-B-${typeB}`, nameNl: "Inkom + drank", unitPriceCents: 1000 },
      ],
    });

    const { orderId } = await issueManualTicket({
      eventId: ids.event,
      ticketTypeId: typeA,
      attendeeName: "Gast",
      attendeeEmail: "Gast@Example.test",
      amountCents: 500,
      actorUserId: ids.user,
      notify: false,
      locale: "nl",
    });
    const order = await prisma.ticketOrder.findUnique({
      where: { id: orderId },
      include: { items: { include: { ticket: true } }, payments: true },
    });
    expect(order).toMatchObject({ status: "PAID", totalCents: 500, buyerEmail: "gast@example.test" });
    expect(order?.payments[0]).toMatchObject({ provider: "manual", status: "SUCCEEDED", amountCents: 500 });
    expect(order?.items[0].ticket?.status).toBe("VALID");
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: poolA } })).toMatchObject({ soldCount: 1, reservedCount: 0 });
    // Zonder "mailen" staat er geen bevestiging klaar.
    expect(await prisma.ticketOutboxMessage.count({ where: { orderId, type: "ORDER_CONFIRMATION" } })).toBe(0);

    const itemId = order!.items[0].id;
    const changed = await changeTicketType({ eventId: ids.event, orderItemId: itemId, ticketTypeId: typeB, actorUserId: ids.user });
    expect(changed).toMatchObject({ fromName: "Inkom", toName: "Inkom + drank" });
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: poolA } })).toMatchObject({ soldCount: 0 });
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: poolB } })).toMatchObject({ soldCount: 1 });
    const item = await prisma.ticketOrderItem.findUnique({ where: { id: itemId }, include: { ticket: true } });
    // Het type wisselt, het geld en de ticketcode niet.
    expect(item).toMatchObject({ ticketTypeId: typeB, inventoryPoolId: poolB, totalCents: 500, ticketTypeName: "Inkom + drank" });
    expect(item?.ticket?.publicCode).toBe(order!.items[0].ticket!.publicCode);

    // Pot B zit nu vol: een tweede ticket daar gaat niet, met de hand niet en via een wissel niet.
    await expect(
      issueManualTicket({
        eventId: ids.event,
        ticketTypeId: typeB,
        attendeeName: "Tweede gast",
        attendeeEmail: "tweede@example.test",
        amountCents: 0,
        actorUserId: ids.user,
        notify: true,
        locale: "nl",
      })
    ).rejects.toBeInstanceOf(ManualTicketError);
    const second = await issueManualTicket({
      eventId: ids.event,
      ticketTypeId: typeA,
      attendeeName: "Tweede gast",
      attendeeEmail: "tweede@example.test",
      amountCents: 0,
      actorUserId: ids.user,
      notify: true,
      locale: "nl",
    });
    expect(await prisma.ticketOutboxMessage.count({ where: { orderId: second.orderId, type: "ORDER_CONFIRMATION" } })).toBe(1);
    const secondItem = await prisma.ticketOrderItem.findFirstOrThrow({ where: { orderId: second.orderId } });
    await expect(
      changeTicketType({ eventId: ids.event, orderItemId: secondItem.id, ticketTypeId: typeB, actorUserId: ids.user })
    ).rejects.toThrow("SOLD_OUT");
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: poolA } })).toMatchObject({ soldCount: 1 });
    expect(await prisma.ticketInventoryPool.findUnique({ where: { id: poolB } })).toMatchObject({ soldCount: 1 });
  });
});
