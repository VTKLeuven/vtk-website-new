import "server-only";

import { prisma } from "@vtk/db";
import { normalizeRNumber } from "@/lib/theokotPickupQuery";
import { createPublicTicketId, createTicketCredential, secureTokenHash } from "./crypto";
import { withOrderLock } from "./transactions";
import { TICKET_TRANSFERRED, type TicketTransferredPayload } from "./outbox";
import {
  TRANSFER_MAX_FAILED_PER_HOUR,
  nextHolderId,
  recipientRefusal,
  transferRefusal,
  type TransferErrorCode,
} from "./transferRules";

const HOUR = 60 * 60 * 1000;
const REFUSED = "TICKET_TRANSFER_REFUSED";

export type TransferResult = { ok: true } | { ok: false; code: TransferErrorCode };

/**
 * Draagt een ticket over naar het account met dit r-nummer.
 *
 * **Geen opzoeking.** Wie overdraagt, geeft een volledig r-nummer, en hoort
 * enkel of de overdracht lukte; nooit een naam voor het gebeurd is. Zo kan
 * niemand met deze knop uitzoeken wie achter een r-nummer zit. Een r-nummer
 * zonder account telt als mislukte poging, en daarvan mag je er
 * `TRANSFER_MAX_FAILED_PER_HOUR` per uur doen.
 *
 * **Het oude ticket vervalt.** De publieke code en de QR worden vernieuwd: wat
 * de vorige houder nog heeft (de doorgestuurde mail, de pdf, een wallet-pas,
 * de code om met de hand in te tikken aan de scanner) werkt niet meer. De
 * nieuwe houder krijgt het ticket opnieuw gemaild.
 *
 * De deelnemer op het ticket wordt de nieuwe houder (naam, e-mailadres, en het
 * r-nummer bij een event met inchecken op studentenkaart). De bestelling, de
 * betaling en de koper blijven ongewijzigd.
 */
export async function transferTicket(input: {
  ticketId: string;
  rawRNumber: string;
  actorUserId: string;
  now?: Date;
}): Promise<TransferResult> {
  const now = input.now ?? new Date();
  const ticket = await prisma.ticket.findUnique({
    where: { id: input.ticketId },
    select: { id: true, eventId: true, orderItem: { select: { orderId: true } } },
  });
  if (!ticket) return { ok: false, code: "NOT_YOURS" };

  const failed = await prisma.ticketAuditLog.count({
    where: { actorUserId: input.actorUserId, action: REFUSED, createdAt: { gte: new Date(now.getTime() - HOUR) } },
  });
  if (failed >= TRANSFER_MAX_FAILED_PER_HOUR) return { ok: false, code: "TOO_MANY_ATTEMPTS" };

  const rNumber = normalizeRNumber(input.rawRNumber);
  if (!rNumber) return { ok: false, code: "INVALID_R_NUMBER" };

  return withOrderLock(ticket.orderItem.orderId, async (tx) => {
    const current = await tx.ticket.findUnique({
      where: { id: ticket.id },
      include: {
        event: { select: { id: true, status: true, endsAt: true, cardCheckIn: true } },
        orderItem: {
          select: {
            id: true,
            orderId: true,
            rNumber: true,
            honoraryPrice: true,
            attendeeName: true,
            order: { select: { status: true, buyerUserId: true } },
          },
        },
      },
    });
    if (!current) return { ok: false, code: "NOT_YOURS" } as const;
    const refundPending = await tx.ticketRefundItem.count({
      where: { orderItemId: current.orderItemId, refund: { status: "PENDING" } },
    });
    const refusal = transferRefusal({
      actorUserId: input.actorUserId,
      holderUserId: current.holderUserId,
      buyerUserId: current.orderItem.order.buyerUserId,
      ticketStatus: current.status,
      checkedInAt: current.checkedInAt,
      orderStatus: current.orderItem.order.status,
      eventStatus: current.event.status,
      eventEndsAt: current.event.endsAt,
      honoraryPrice: current.orderItem.honoraryPrice,
      refundPending: refundPending > 0,
      now,
    });
    if (refusal) return { ok: false, code: refusal } as const;

    const recipient = await tx.user.findFirst({
      where: { rNumber: { equals: rNumber, mode: "insensitive" } },
      select: { id: true, name: true, email: true, rNumber: true },
    });
    const recipientProblem = recipientRefusal(input.actorUserId, recipient?.id ?? null);
    if (recipientProblem || !recipient) {
      if (recipientProblem === "RECIPIENT_NOT_FOUND") {
        await tx.ticketAuditLog.create({
          data: {
            eventId: current.eventId,
            actorUserId: input.actorUserId,
            action: REFUSED,
            entityType: "Ticket",
            entityId: current.id,
            metadata: { reason: recipientProblem },
          },
        });
      }
      return { ok: false, code: recipientProblem ?? "RECIPIENT_NOT_FOUND" } as const;
    }

    // Bij inchecken op studentenkaart landt een gescande kaart op het
    // r-nummer van het ticket, en dat kan per event maar aan één ticket hangen.
    const cardRNumber =
      current.event.cardCheckIn && current.orderItem.rNumber ? recipient.rNumber?.toLowerCase() ?? null : null;
    if (current.event.cardCheckIn && current.orderItem.rNumber && cardRNumber) {
      const taken = await tx.ticketOrderItem.count({
        where: { eventId: current.eventId, rNumber: cardRNumber, id: { not: current.orderItemId } },
      });
      if (taken > 0) return { ok: false, code: "RECIPIENT_HAS_CARD_TICKET" } as const;
    }

    const publicCode = createPublicTicketId();
    const credentialVersion = current.credentialVersion + 1;
    await tx.ticket.update({
      where: { id: current.id },
      data: {
        holderUserId: nextHolderId(recipient.id, current.orderItem.order.buyerUserId),
        publicCode,
        credentialVersion,
        credentialHash: secureTokenHash(createTicketCredential(publicCode, credentialVersion)),
      },
    });
    await tx.ticketOrderItem.update({
      where: { id: current.orderItemId },
      data: {
        attendeeName: recipient.name,
        attendeeEmail: recipient.email,
        ...(current.event.cardCheckIn && current.orderItem.rNumber ? { rNumber: cardRNumber } : {}),
      },
    });

    const actor = await tx.user.findUnique({ where: { id: input.actorUserId }, select: { name: true } });
    const payload: TicketTransferredPayload = {
      orderItemId: current.orderItemId,
      fromName: actor?.name ?? current.orderItem.attendeeName,
    };
    await tx.ticketOutboxMessage.create({
      data: {
        eventId: current.eventId,
        orderId: current.orderItem.orderId,
        type: TICKET_TRANSFERRED,
        dedupeKey: `ticket-transferred:${current.id}:${credentialVersion}`,
        recipient: recipient.email,
        payload,
      },
    });
    await tx.ticketAuditLog.create({
      data: {
        eventId: current.eventId,
        actorUserId: input.actorUserId,
        action: "TICKET_TRANSFERRED",
        entityType: "Ticket",
        entityId: current.id,
        metadata: {
          orderId: current.orderItem.orderId,
          orderItemId: current.orderItemId,
          fromUserId: input.actorUserId,
          toUserId: recipient.id,
          previousPublicCode: current.publicCode,
        },
      },
    });
    return { ok: true } as const;
  });
}
