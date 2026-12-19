import { prisma } from "@vtk/db";

/**
 * Ruimt alles op wat een ticketingtest onder haar eigen groep aanmaakte: de
 * events van die groep met hun bestellingen, tickets, betalingen, terugbetalingen,
 * logboeken en uitgaande berichten, dan de groep, en de testaccounts die erbij
 * hoorden (T1 uit de meeting van december 2026).
 *
 * Zonder dit bleef na elke run een groep `integration-<uuid>` of `scan-<uuid>`
 * in de lokale database staan, met alles eronder.
 *
 * De volgorde volgt de foreign keys: bijna alles wijst met `Restrict` naar het
 * event of de bestelling. Het ticketlogboek en de scanlijnen zijn append-only
 * (een databasetrigger) zolang het event een bestelling heeft; het logboek kan
 * dus pas weg nadat de bestellingen weg zijn. De scanlijnen niet: ze wijzen met
 * `Restrict` naar het ticket, het ticket naar de bestelling, en de trigger laat
 * ze pas los zonder bestelling. Die kring breekt enkel door de triggers voor die
 * ene `DELETE` uit te zetten (`session_replication_role = replica`, enkel binnen
 * de transactie en enkel voor de scanlijnen van deze events). Dat vraagt een
 * superuser, en dat is de database lokaal (`make up`) en in CI.
 *
 * Een account gaat enkel mee wanneer het zijn testadres draagt
 * (`<id>@example.test`, zoals de tests het aanmaken): nooit een echt lid dat
 * toevallig iets kocht op een testevent.
 */
export async function removeTicketGroup(groupId: string, extraUserIds: string[] = []): Promise<void> {
  const events = await prisma.ticketEvent.findMany({
    where: { ownerGroupId: groupId },
    select: { id: true, createdById: true },
  });
  const eventIds = events.map((event) => event.id);
  const orders = await prisma.ticketOrder.findMany({
    where: { eventId: { in: eventIds } },
    select: { id: true, buyerUserId: true },
  });
  const orderIds = orders.map((order) => order.id);
  const candidateUserIds = new Set<string>(extraUserIds);
  for (const event of events) if (event.createdById) candidateUserIds.add(event.createdById);
  for (const order of orders) if (order.buyerUserId) candidateUserIds.add(order.buyerUserId);

  if (eventIds.length > 0) {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.ticketScanLog.deleteMany({ where: { eventId: { in: eventIds } } });
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = origin");
    });
  }
  const payments = await prisma.ticketPayment.findMany({
    where: { orderId: { in: orderIds } },
    select: { id: true },
  });
  await prisma.ticketOutboxMessage.deleteMany({ where: { eventId: { in: eventIds } } });
  await prisma.ticketPaymentWebhook.deleteMany({ where: { paymentId: { in: payments.map((p) => p.id) } } });
  await prisma.ticketRefundItem.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.ticketRefund.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.ticketOrderItemAnswer.deleteMany({ where: { eventId: { in: eventIds } } });
  await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
  await prisma.ticketPayment.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.ticketOrderItem.deleteMany({ where: { eventId: { in: eventIds } } });
  await prisma.ticketOrder.deleteMany({ where: { eventId: { in: eventIds } } });
  // Kan pas nu: de trigger laat het logboek los zodra het event geen bestelling meer heeft.
  await prisma.ticketAuditLog.deleteMany({ where: { eventId: { in: eventIds } } });
  // Poorten, toestellen, tickettypes, potten, vragen en grants hangen met `Cascade`.
  await prisma.ticketEvent.deleteMany({ where: { id: { in: eventIds } } });
  await prisma.group.deleteMany({ where: { id: groupId } });

  const testUsers = [...candidateUserIds].map((id) => ({ id, email: `${id}@example.test` }));
  if (testUsers.length > 0) await prisma.user.deleteMany({ where: { OR: testUsers } });
}
